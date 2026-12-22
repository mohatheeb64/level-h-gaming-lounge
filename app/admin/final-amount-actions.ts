'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireAdmin, service } from '@/lib/supabase';
import { uuid } from '@/lib/validation';
import { parseFinalAmount } from '@/lib/final-amount';

function result(kind: 'error' | 'success', message: string): never {
  redirect('/admin?' + kind + '=' + encodeURIComponent(message) + '#bookings');
}
export async function markPaidWithFinalAmount(form: FormData) {
  const { user } = await requireAdmin();
  const db = service();
  const { data: profile, error: profileError } = await db.from('admin_profiles').select('role').eq('id', user.id).maybeSingle();
  if (profileError || profile?.role !== 'admin') result('error', 'Only an administrator can adjust the final amount.');
  const id = uuid.safeParse(form.get('session_id'));
  const amount = parseFinalAmount(form.get('final_amount'));
  const expected = parseFinalAmount(form.get('expected_amount'));
  if (!id.success || amount === null || expected === null) result('error', 'Enter a valid non-negative amount with up to two decimal places.');
  const { error } = await db.rpc('adjust_and_mark_paid', { p_id: id.data, p_amount: amount, p_expected_amount: expected, p_actor: user.id });
  if (error) {
    const messages: Record<string,string> = {
      FINAL_AMOUNT_FORBIDDEN: 'Only an administrator can adjust the final amount.',
      FINAL_AMOUNT_INVALID: 'Only completed, unpaid bookings can be settled. Refresh and check the booking.',
      FINAL_AMOUNT_STALE: 'This amount has changed. Review the current amount and try again.',
      FINAL_AMOUNT_RANGE: 'Enter an amount between zero and the current bill.',
    };
    result('error', messages[error.message] || 'Could not record payment. Check the v2.9.1 migration and try again.');
  }
  revalidatePath('/admin');
  revalidatePath('/admin/reports');
  result('success', 'Payment recorded: LKR ' + Number(amount).toFixed(2) + '.');
}
