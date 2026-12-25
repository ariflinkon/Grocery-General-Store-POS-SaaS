/* Keeps the shop's screens and pictures on the device. Bills and stock are in IndexedDB, not here. */
// The site has other apps beside this one, and they all share one store of caches.
const SHELL = 'mudi-shell-__ID__';
const PICTURES = 'mudi-pictures';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
    e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('mudi-shell-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);
    if (e.request.method !== 'GET' || url.origin !== location.origin) return;
    if (/\/(uploads|brand|brand-mark|fonts)\//.test(url.pathname)) {
        // The last picture at once, a newer one for next time.
        e.respondWith(caches.open(PICTURES).then(async (c) => {
            const kept = await c.match(e.request);
            const fresh = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; });
            if (kept) { fresh.catch(() => {}); return kept; }
            return fresh;
        }));
        return;
    }
    if (!url.pathname.startsWith(new URL('./', location.href).pathname) || url.pathname.endsWith('admin.html')) return;
    if (e.request.mode === 'navigate') {
        e.respondWith(fetch(e.request).catch(() => caches.match('index.html', { cacheName: SHELL })));
        return;
    }
    e.respondWith(caches.match(e.request, { ignoreSearch: true, cacheName: SHELL }).then((kept) => kept || fetch(e.request)));
});
self.addEventListener('push', (e) => {
    const m = e.data ? e.data.json() : {};
    e.waitUntil(self.registration.showNotification(m.title || '', { body: m.body || '', data: m.link || 'notices', lang: 'bn' }));
});
self.addEventListener('notificationclick', (e) => {
    e.notification.close();
    const to = new URL('./index.html#/' + e.notification.data, location.href).href;
    e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => {
        const open = all.find((c) => !c.url.includes('admin.html'));
        return open ? open.focus().then((c) => c.navigate(to)) : self.clients.openWindow(to);
    }));
});
