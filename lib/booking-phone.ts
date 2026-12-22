// Keep in sync with public.normalize_booking_phone in migration 013.
export function normalizeBookingPhone(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (!/^\+?[0-9 ()-]{7,24}$/.test(text)) return null;
    let digits = text.replace(/[^0-9]/g, '');
    if (/^0[0-9]{9}$/.test(digits)) digits = '94' + digits.slice(1);
    else if (/^00[0-9]{7,15}$/.test(digits)) digits = digits.slice(2);
    return /^[0-9]{7,15}$/.test(digits) ? digits : null;
}
export function phoneLookupLabel(status: string): string {
    return status === 'active' ? 'In progress' : status === 'cancelled' ? 'Cancelled' : 'Reserved';
}
