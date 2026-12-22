// 128 bits of cryptographically secure randomness, represented as 22 URL-safe characters.
// Legacy 64-character hexadecimal tokens remain valid without any database changes.
export const bookingAccessPattern = /^(?:[a-f0-9]{64}|[A-Za-z0-9_-]{21}[AQgw])$/;
export function createBookingAccessToken(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function bookingNameLabel(name: string): string {
    return (name.trim().split(/\s+/)[0] || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '') || 'guest';
}
export function bookingAccessFragment(name: string, token: string): string {
    if (!bookingAccessPattern.test(token)) throw Error('Invalid private access code.');
    return `${bookingNameLabel(name)}~${token}`;
}
// A name is only a friendly label, never part of authentication.
export function extractBookingAccessToken(input: string): string | null {
    const text = input.trim();
    if (text.length > 512) return null;
    const hash = text.lastIndexOf('#');
    const fragment = hash < 0 ? text : text.slice(hash + 1);
    if (bookingAccessPattern.test(fragment)) return fragment;
    const match = /^[a-z0-9][a-z0-9-]{0,23}~(.+)$/.exec(fragment);
    return match && bookingAccessPattern.test(match[1]) ? match[1] : null;
}
