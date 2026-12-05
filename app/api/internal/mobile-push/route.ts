import { NextResponse } from 'next/server';
import { service } from '@/lib/supabase';
import { parseDevice, pushPayload, retryDelay } from '@/lib/mobile-push-domain';
import { pushSettings, verifyDispatch, sendMobilePush, pushErrorStatus } from '@/lib/mobile-push-server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
type Job = { id: string; lease_token: string; device_id: string; event_kind: 'session_end'|'new_booking'; event_id: string; console_id: number; attempts: number; endpoint: string; p256dh: string; auth_key: string };
export async function POST(req: Request) {
    const cfg = pushSettings();
    if (!cfg) return reply({ error: 'Push not configured' }, 503);
    if (!verifyDispatch(req.headers.get('x-levelh-timestamp') || '', req.headers.get('x-levelh-signature') || '', cfg.secret)) return reply({ error: 'Unauthorized' }, 401);
    try {
        const db = service();
        const { data, error } = await db.rpc('mobile_push_claim', { p_limit: 8 });
        if (error) return reply({ error: 'Queue unavailable' }, 503);
        const jobs = (data || []) as Job[];
        const results = await Promise.allSettled(jobs.map(async job => {
            const finish = async (state: string, next?: string) => {
                const result = await db.from('mobile_push_outbox').update({ state, lease_token: null, ...(next ? { next_attempt: next } : {}) }).eq('id', job.id).eq('lease_token', job.lease_token);
                if (result.error) throw new Error('Queue update failed');
            };
            // Check the subscription still exists before sending, including admin revocation.
            const { data: device, error: deviceError } = await db.from('mobile_push_devices').select('id').eq('id', job.device_id).eq('endpoint',job.endpoint).eq('p256dh',job.p256dh).eq('auth_key',job.auth_key).maybeSingle();
            if (deviceError) throw new Error('Device query failed');
            const sub = parseDevice({ endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth_key } });
            if (!device || !sub) { await finish('failed'); return 'failed'; }
            try { await sendMobilePush(sub, pushPayload(job.event_kind, job.console_id, job.event_id)); }
            catch (e) {
                const status = pushErrorStatus(e);
                if (status === 404 || status === 410) {
                    const removed = await db.from('mobile_push_devices').delete().eq('id',job.device_id).eq('endpoint',job.endpoint).eq('p256dh',job.p256dh).eq('auth_key',job.auth_key);
                    if (removed.error) throw new Error('Device cleanup failed');
                    return 'expired';
                }
                if (job.attempts >= 5 || (status >= 400 && status < 500 && status !== 429 && status !== 408)) { await finish('failed'); return 'failed'; }
                await finish('pending', new Date(Date.now()+1000*retryDelay(job.attempts)).toISOString()); return 'retry';
            }
            await finish('sent'); return 'sent';
        }));
        return reply({ claimed: jobs.length, sent: results.filter(r => r.status === 'fulfilled' && r.value === 'sent').length, errors: results.filter(r => r.status === 'rejected').length });
    } catch { return reply({ error: 'Dispatcher unavailable' }, 503); }
}
