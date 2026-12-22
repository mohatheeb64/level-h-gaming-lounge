import { readCafeClosure } from '@/lib/closure-server';
import { closureState } from '@/lib/closure-domain';
import { guard, json } from '@/lib/api';
import { service } from '@/lib/supabase';
export async function GET(req: Request) { try {
    const g = await guard(req, 'status', 120);
    if (g)
        return g;
    const { data, error } = await service().rpc('console_snapshot');
    const { closure, available } = await readCafeClosure();
    if (error || !available) return json({ error: 'Status unavailable.' }, 503);
    const closed = closureState(closure) === 'closed';
    return json({ stations: closed ? [1,2].map(id => ({id,status:'closed'})) : data });
}
catch {
    return json({ error: 'Status unavailable.' }, 503);
} }
