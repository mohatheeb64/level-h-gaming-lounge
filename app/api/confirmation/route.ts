import { createHmac } from 'node:crypto';
import { body, guard, json, hash, dbError } from '@/lib/api';
import { tokenSchema } from '@/lib/validation';
import { normalizeBookingPhone } from '@/lib/booking-phone';
import { service, configured } from '@/lib/supabase';

// The global cap also bounds attempts if a client forges a forwarding header.
async function guardPhone(req: Request, phone: string) {
    const secret = process.env.RATE_LIMIT_SECRET;
    if (!configured() || !secret) return json({ error: 'Online service is not configured.' }, 503);
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    const db = service();
    for (const [scope, value, limit] of [
        ['phone_lookup_ip', ip, 5], ['phone_lookup_global', 'global', 30], ['phone_lookup_number', phone, 3]
    ] as const) {
        const key = createHmac('sha256', secret).update(scope + ':' + value).digest('hex');
        const { data, error } = await db.rpc('consume_rate_limit', { p_key: key, p_scope: scope, p_limit: limit });
        if (error) return json({ error: 'Service temporarily unavailable.' }, 503);
        if (!data) return json({ error: 'Too many requests. Try again in a minute.' }, 429);
    }
    return null;
}
export async function POST(req: Request) {
    try {
        const raw = await body(req);
        if (!raw || typeof raw !== 'object') return json({ error: 'Invalid request.' }, 400);
        if ('phone' in raw) {
            const phone = normalizeBookingPhone(raw.phone);
            if (!phone) return json({ error: 'Enter a valid phone number.' }, 400);
            const g = await guardPhone(req, phone);
            if (g) return g;
            const { data, error } = await service().rpc('lookup_bookings_by_phone', { p_phone: phone });
            return error ? json({ error: 'Unable to find bookings right now.' }, 503) : json({ bookings: data ?? [] });
        }
        // Existing private links continue to work; no new links are displayed.
        const g = await guard(req, 'confirmation', 30);
        if (g) return g;
        const p = tokenSchema.safeParse(raw.token);
        if (!p.success) return json({ error: 'Invalid private booking link.' }, 400);
        const { data, error } = await service().rpc('lookup_booking', { p_hash: hash(p.data) });
        return error ? dbError(error) : data ? json({ booking: data }) : json({ error: 'Booking not found.' }, 404);
    } catch {
        return json({ error: 'Invalid request or service unavailable.' }, 400);
    }
}
