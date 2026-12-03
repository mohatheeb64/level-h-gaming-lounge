import { guard, json } from '@/lib/api';
import { service } from '@/lib/supabase';
export async function GET(req: Request) { try {
    const g = await guard(req, 'status', 120);
    if (g)
        return g;
    const { data, error } = await service().rpc('console_snapshot');
    return error ? json({ error: 'Status unavailable.' }, 503) : json({ stations: data });
}
catch {
    return json({ error: 'Status unavailable.' }, 503);
} }
