import { body, guard, json, hash, dbError } from '@/lib/api';
import { tokenSchema } from '@/lib/validation';
import { service } from '@/lib/supabase';
export async function POST(req: Request) { try {
    const g = await guard(req, 'confirmation', 30);
    if (g)
        return g;
    const p = tokenSchema.safeParse((await body(req)).token);
    if (!p.success)
        return json({ error: 'Invalid private booking link.' }, 400);
    const { data, error } = await service().rpc('lookup_booking', { p_hash: hash(p.data) });
    return error ? dbError(error) : data ? json({ booking: data }) : json({ error: 'Booking not found.' }, 404);
}
catch {
    return json({ error: 'Invalid request or service unavailable.' }, 400);
} }
