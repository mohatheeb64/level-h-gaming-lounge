'use server';
import { revalidatePath } from 'next/cache';
import { requireAdmin, service } from '@/lib/supabase';
export type Conflict = { reference: string; customer_name: string | null; start_at: string; end_at: string | null; status: string; console_id: number; room: boolean };
export type ClosureResult = { message: string; count: number; conflicts: Conflict[]; ok: boolean };
const localDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export async function manageClosure(_previous: ClosureResult, form: FormData): Promise<ClosureResult> {
    await requireAdmin();
    const value = (k: string) => String(form.get(k) || '').trim();
    const mode = value('mode');
    const result = (message: string, ok = false): ClosureResult => ({ message, count: 0, conflicts: [], ok });
    if (!['preview','save','reopen'].includes(mode)) return result('Choose a closure action.');
    const start = mode === 'reopen' || value('start_mode') === 'now' ? null : value('start');
    const end = mode === 'reopen' || value('end_mode') === 'manual' ? null : value('end');
    const reason = mode === 'reopen' ? '' : value('reason');
    if ((start !== null && !localDate.test(start)) || (end !== null && !localDate.test(end)) || (mode !== 'reopen' && (!reason || reason.length > 300))) return result('Enter a valid closure period and a public reason (1–300 characters).');
    const { data, error } = await service().rpc('manage_cafe_closure', { p_mode: mode, p_start: start, p_end: end, p_reason: reason });
    if (error?.message.includes('TOURNAMENT_UNAVAILABLE')) return result('An upcoming or active tournament overlaps this closure. Cancel the tournament and contact participants before saving the closure.');
    if (error) return result(error.message.includes('INVALID_CLOSURE') || error.code === '22007' || error.code === '22008' ? 'Choose a future start (or Close now) and a reopening time after the start.' : 'Could not manage the closure. Check the v2.5 migration and try again.');
    if (data?.count > 0) return { message: `Closure not saved: ${data.count} affected reservation(s) or active session(s). Contact customers, cancel future bookings or end active sessions as appropriate, then try again.`, count: data.count, conflicts: data.conflicts || [], ok: false };
    if (data?.saved) {
        revalidatePath('/admin'); revalidatePath('/'); revalidatePath('/book');
        return result(mode === 'reopen' ? 'Closure removed. Normal opening hours apply.' : 'Closure saved. New overlapping bookings are blocked.', true);
    }
    return result('No overlapping reservations found. You can save the closure; conflicts will be checked again at that moment.', true);
}
