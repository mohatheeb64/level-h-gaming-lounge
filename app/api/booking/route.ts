import { body, guard, json, hash, dbError } from '@/lib/api';
import { bookingSchema, tokenSchema } from '@/lib/validation';
import { service } from '@/lib/supabase';
export async function POST(req: Request) { try {
    const g = await guard(req, 'booking', 10);
    if (g)
        return g;
    const raw = await body(req);
    const p = bookingSchema.safeParse(raw);
    const t = tokenSchema.safeParse(raw.token);
    if (!p.success || !t.success)
        return json({ error: 'Check all booking details.' }, 400);
    const { date, time, duration, joysticks, name, phone, room, promo, expectedPromo } = p.data;
    const token = t.data;
    const args = { p_date: date, p_time: time, p_duration: duration, p_name: name, p_phone: phone, p_token_hash: hash(token) };
    const { data, error } = promo ? await service().rpc('reserve_with_promo',{...args,p_joysticks:joysticks,p_room:room,p_code:promo,p_expected:expectedPromo}) : room ? await service().rpc('reserve_room', args) : await service().rpc('reserve_booking', { ...args, p_joysticks: joysticks });
    return error ? dbError(error) : json({ booking: data, token }, 201);
}
catch {
    return json({ error: 'Invalid request or service unavailable.' }, 400);
} }
