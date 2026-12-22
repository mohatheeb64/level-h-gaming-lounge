export type DeviceSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };
// Android Chrome uses FCM. Do not allow arbitrary endpoints to avoid server-side request forgery.
export function parseDevice(value: unknown): DeviceSubscription | null {
    if (!value || typeof value !== 'object') return null;
    const s = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    if (typeof s.endpoint !== 'string' || s.endpoint.length > 2048 || !s.keys) return null;
    if (typeof s.keys.p256dh !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(s.keys.p256dh)) return null;
    if (typeof s.keys.auth !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(s.keys.auth)) return null;
    try {
        const u = new URL(s.endpoint);
        if (u.protocol !== 'https:' || u.hostname !== 'fcm.googleapis.com' || u.port || u.username || u.password || u.hash || u.search || !/^\/fcm\/send\/[A-Za-z0-9_:\-]+$/.test(u.pathname)) return null;
    } catch { return null; }
    return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}
export function pushPayload(kind: 'session_end' | 'new_booking' | 'test', consoleId: number, eventId: string) {
    const station = consoleId === 0 ? "Entire room" : `PS5 ${consoleId}`;
    return { title: kind === 'test' ? 'Level H — Test alert' : kind === 'session_end' ? `${station} — Session ended` : `${station} — New booking`,
        body: kind === 'test' ? 'Mobile notifications are working.' : kind === 'session_end' ? 'Time is up. Open management to check payment.' : 'A new online reservation was received. Open management for details.',
        tag: `levelh-${kind}-${eventId}`, url: '/admin#consoles' };
}
export function retryDelay(attempt: number) { return Math.min(120, 15 * 2 ** Math.max(0, attempt - 1)); }
