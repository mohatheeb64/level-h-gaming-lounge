import 'server-only';
import { configured, service } from './supabase';
import type { CafeClosure } from './closure-domain';
export async function readCafeClosure(): Promise<{ closure: CafeClosure | null; available: boolean }> {
    if (!configured()) return { closure: null, available: false };
    try {
        const { data, error } = await service().from('cafe_closure').select('start_at,end_at,reason').eq('id',1).maybeSingle();
        if (error) return { closure: null, available: false };
        return { closure: data as CafeClosure | null, available: true };
    } catch { return { closure: null, available: false }; }
}
