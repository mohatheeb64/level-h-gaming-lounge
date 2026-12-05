/* Notifications only: deliberately do not intercept fetches or cache admin data. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => {
    event.waitUntil((async () => {
        let data = {};
        try { data = event.data ? event.data.json() : {}; } catch { /* generic alert */ }
        const title = typeof data.title === 'string' ? data.title.slice(0, 100) : 'Level H — New alert';
        const body = typeof data.body === 'string' ? data.body.slice(0, 200) : 'Open management for details.';
        await self.registration.showNotification(title, {
            body, icon: '/mobile/icon-192.png', badge: '/mobile/badge-96.png',
            tag: typeof data.tag === 'string' ? data.tag.slice(0, 140) : 'levelh-alert',
            renotify: false, silent: false,
            data: { url: '/admin#consoles' }
        });
    })());
});
self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil((async () => {
        const target = new URL('/admin#consoles', self.location.origin).href;
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of windows) {
            if (new URL(client.url).origin === self.location.origin && new URL(client.url).pathname.startsWith('/admin')) {
                try { await client.navigate(target); return await client.focus(); } catch { /* open a new window below */ }
            }
        }
        return self.clients.openWindow(target);
    })());
});
