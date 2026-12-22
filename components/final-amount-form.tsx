'use client';
import { useState } from 'react';
import { markPaidWithFinalAmount } from '@/app/admin/final-amount-actions';
import { Submit } from '@/components/admin-live';
import { parseFinalAmount } from '@/lib/final-amount';
import { money } from '@/lib/domain';

export function FinalAmountForm({ sessionId, amount }: { sessionId: string; amount: number }) {
  const current = Number(amount).toFixed(2);
  const [value, setValue] = useState(current);
  const parsed = parseFinalAmount(value);
  const cents = parsed === null ? null : Math.round(Number(parsed) * 100);
  const originalCents = Math.round(Number(current) * 100);
  const valid = cents !== null && cents <= originalCents;
  return <form action={markPaidWithFinalAmount} style={{ width: '190px', maxWidth: '100%', display: 'grid', gap: '6px' }}>
    <input type="hidden" name="session_id" value={sessionId}/>
    <input type="hidden" name="expected_amount" value={current}/>
    <small>Current bill: {money(Number(current))}</small>
    <label>Final amount (LKR)
      <input name="final_amount" type="number" inputMode="decimal" min="0" max={current} step="0.01" value={value} onChange={e=>setValue(e.target.value)} required aria-invalid={!valid}/>
    </label>
    {valid && cents !== null ? <small className="success" aria-live="polite">Discount: {money((originalCents-cents)/100)}</small> : <small className="error" role="status">Enter an amount from 0 to {current}.</small>}
    <Submit kind="small" disabled={!valid}>Mark paid{valid && cents !== null ? ` · ${money(cents/100)}` : ''}</Submit>
  </form>;
}
