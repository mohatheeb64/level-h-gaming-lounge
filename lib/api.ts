import 'server-only';
import { createHmac, createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { service, configured } from './supabase';
export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
export async function body(req: Request) { if (!req.headers.get('content-type')?.includes('application/json'))
    throw Error('Invalid request'); const origin = req.headers.get('origin'); if (origin && origin !== new URL(req.url).origin && new URL(origin).host !== req.headers.get('host'))
    throw Error('Invalid origin'); const reader = req.body?.getReader(); if (!reader)
    throw Error('Invalid request'); const decoder = new TextDecoder(); let text = '', size = 0; while (true) {
    const { done, value } = await reader.read();
    if (done)
        break;
    size += value.byteLength;
    if (size > 12000) {
        await reader.cancel();
        throw Error('Request too large');
    }
    text += decoder.decode(value, { stream: true });
} return JSON.parse(text + decoder.decode()); }
export async function guard(req: Request, scope: string, limit: number) { if (!configured() || !process.env.RATE_LIMIT_SECRET)
    return json({ error: 'Online service is not configured.' }, 503); const ip = req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || 'unknown'; const key = createHmac('sha256', process.env.RATE_LIMIT_SECRET).update(ip).digest('hex'); const { data, error } = await service().rpc('consume_rate_limit', { p_key: key, p_scope: scope, p_limit: limit }); if (error)
    return json({ error: 'Service temporarily unavailable.' }, 503); if (!data)
    return json({ error: 'Too many requests. Try again in a minute.' }, 429); return null; }
export function dbError(error: {
    message: string;
}) { const allowed = ['TIME_UNAVAILABLE', 'INVALID_SLOT', 'HOURS_NOT_CONFIGURED', 'OUTSIDE_HOURS', 'INVALID_CUSTOMER', 'INVALID_PACKAGE', 'NOT_FOUND']; const messages: Record<string, string> = { TIME_UNAVAILABLE: 'Both consoles are unavailable for the entire selected period.', INVALID_SLOT: 'Choose a valid future date, time and duration.', HOURS_NOT_CONFIGURED: 'Online bookings are not open yet. Contact the café.', OUTSIDE_HOURS: 'The selected period is outside opening hours.', INVALID_CUSTOMER: 'Check your name and phone number.', INVALID_PACKAGE: 'Choose 1, 2 or 4 players and 30 minutes or 1 hour.', NOT_FOUND: 'Booking not found.' }; const key = allowed.find(x => error.message.includes(x)); return key ? json({ error: messages[key] }, key === 'TIME_UNAVAILABLE' ? 409 : key === 'NOT_FOUND' ? 404 : 400) : json({ error: 'Unable to complete the request. Please try again.' }, 503); }
