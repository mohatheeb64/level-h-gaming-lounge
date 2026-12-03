import { body, guard, json, dbError } from '@/lib/api';
import { slotSchema } from '@/lib/validation';
import { service } from '@/lib/supabase';
export async function POST(req: Request) { try {
    const g = await guard(req, 'availability', 120);
    if (g)
        return g;
    const p = slotSchema.safeParse(await body(req));
    if (!p.success)
        return json({ error: 'Choose a valid time and duration.' }, 400);
    const { date, time, duration } = p.data;
    const { data, error } = await service().rpc('check_availability', { p_date: date, p_time: time, p_duration: duration });
    return error ? dbError(error) : json({ available: data });
}
catch {
    return json({ error: 'Invalid request or service unavailable.' }, 400);
} }
