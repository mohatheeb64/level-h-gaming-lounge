// Use decimal strings for the RPC; never round or coerce a blank input to zero.
export function parseFinalAmount(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const amount = value.trim();
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(amount)) return null;
  return amount;
}
