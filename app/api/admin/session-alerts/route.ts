import { NextResponse } from 'next/server';
import { authClient, configured } from '@/lib/supabase';

export const dynamic = 'force-dynamic';
function reply(body: unknown, status = 200) {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
export async function GET() {
    try {
        if (!configured()) return reply({ error: 'Database unavailable' }, 503);
        const db = await authClient();
        const { data: { user }, error: authError } = await db.auth.getUser();
        if (authError || !user) return reply({ error: 'Sign in again' }, 401);
        const { data: admin, error: profileError } = await db.from('admin_profiles').select('id').eq('id', user.id).maybeSingle();
        if (profileError) return reply({ error: 'Could not verify administrator' }, 503);
        if (!admin) return reply({ error: 'Administrator access required' }, 403);
        // This uses the signed-in user's RLS-protected client, never a service key.
        const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const { data, error } = await db.from('gaming_sessions').select('id,console_id,ended_at,bookings(room_booking_id)').gte('ended_at', since).order('ended_at', { ascending: false }).limit(100);
        if (error) return reply({ error: 'Could not read completed sessions' }, 503);
        const completions = (data ?? []).map(row => {
            const booking = row.bookings as unknown as {room_booking_id: string | null} | null;
            return { id: row.id, ended_at: row.ended_at, console_id: booking?.room_booking_id ? 0 : row.console_id };
        });
        return reply({ completions });
    } catch {
        return reply({ error: 'Session alerts temporarily unavailable' }, 503);
    }
}
