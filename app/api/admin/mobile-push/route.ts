import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { authClient, configured, service } from '@/lib/supabase';
import { parseDevice, pushPayload } from '@/lib/mobile-push-domain';
import { pushSettings, sendMobilePush, pushErrorStatus } from '@/lib/mobile-push-server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
async function adminId() {
    if (!configured()) return null;
    const db = await authClient();
    const { data: { user }, error } = await db.auth.getUser();
    if (error || !user) return null;
    const { data: admin } = await db.from('admin_profiles').select('id').eq('id', user.id).maybeSingle();
    return admin ? user.id : null;
}
export async function GET() {
    try {
        if (!await adminId()) return reply({ error: 'Administrator sign-in required.' }, 403);
        const cfg = pushSettings();
        return cfg ? reply({ publicKey: cfg.publicKey }) : reply({ error: 'Mobile push keys have not been configured.' }, 503);
    } catch { return reply({ error: 'Mobile push unavailable.' }, 503); }
}
export async function POST(req: Request) {
    try {
        const origin = req.headers.get('origin');
        // Browser same-origin POST only; never accept a cross-site form submission.
        if (!origin || (origin !== new URL(req.url).origin && origin !== 'https://level-h-gaming-lounge-hlb5.netlify.app')) return reply({ error: 'Invalid request origin.' }, 403);
        const user = await adminId();
        if (!user) return reply({ error: 'Administrator sign-in required.' }, 403);
        const cfg = pushSettings();
        if (!cfg) return reply({ error: 'Mobile push keys have not been configured.' }, 503);
        const raw = await req.text();
        if (raw.length > 5000) return reply({ error: 'Request too large.' }, 413);
        const body = JSON.parse(raw);
        const sub = parseDevice(body.subscription);
        if (!sub || !['enable','disable','test','status'].includes(body.op)) return reply({ error: 'Use Chrome on Android with a valid notification subscription.' }, 400);
        const db = service();
        const limited = await db.rpc('consume_rate_limit', { p_key: 'mobile-push:' + user, p_scope: 'mobile-push', p_limit: 30 });
        if (limited.error) return reply({ error: 'Could not verify rate limit.' }, 503);
        if (!limited.data) return reply({ error: 'Too many requests; try again shortly.' }, 429);
        const match = () => db.from('mobile_push_devices').select('id').eq('endpoint', sub.endpoint).eq('admin_id', user).eq('p256dh', sub.keys.p256dh).eq('auth_key', sub.keys.auth).maybeSingle();
        if (body.op === 'enable') {
            const { error } = await db.from('mobile_push_devices').upsert({ admin_id: user, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth_key: sub.keys.auth, registered_at: new Date().toISOString() }, { onConflict: 'endpoint' });
            if (error) return reply({ error: 'Could not save device. Check the mobile migration.' }, 503);
            return reply({ enabled: true });
        }
        const { data, error } = await match();
        if (error) return reply({ error: 'Could not check device.' }, 503);
        if (body.op === 'status') return reply({ enabled: !!data });
        if (body.op === 'disable') {
            if (data) {
                const deleted = await db.from('mobile_push_devices').delete().eq('id', data.id).eq('admin_id', user);
                if (deleted.error) return reply({ error: 'Could not disable device. Try again.' }, 503);
            }
            return reply({ enabled: false });
        }
        if (!data) return reply({ error: 'Enable this device first.' }, 409);
        try { await sendMobilePush(sub, pushPayload('test', 1, randomUUID())); }
        catch (e) {
            const status = pushErrorStatus(e);
            if (status === 404 || status === 410) await db.from('mobile_push_devices').delete().eq('id',data.id).eq('admin_id',user);
            return reply({ error: 'Push provider rejected the test. Re-enable notifications and check the VAPID keys.' }, 502);
        }
        return reply({ sent: true });
    } catch { return reply({ error: 'Mobile push request failed.' }, 503); }
}
