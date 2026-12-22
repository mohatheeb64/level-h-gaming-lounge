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
    const { date, time, duration, promo, room } = p.data;
    const { data, error } = await service().rpc('check_controller_availability', { p_date: date, p_time: time, p_duration: duration });
    if (error) return dbError(error);
    if (!promo) return json({...data,promoPercent:0});
    const quote = await service().rpc('quote_promo',{p_code:promo,p_date:date,p_time:time,p_duration:duration,p_room:room});
    return quote.error ? dbError(quote.error) : json({...data,promoPercent:Number(quote.data)});
}
catch {
    return json({ error: 'Invalid request or service unavailable.' }, 400);
} }
