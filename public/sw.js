// Second Voice service worker.
//  - push: shows the family's alert / check-in notifications (free Web Push)
//  - notificationclick: opens the alert in the Family app
//  - offline: pages open without internet after one visit (network first,
//    falling back to the cached copy); API calls are never cached.
const CACHE = 'sv-v4'; // bump to drop every older copy
const SHELL = ['/app', '/family', '/'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (e.request.mode === 'navigate') {
    // Pages: fresh when online, cached shell when offline.
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          // Only clean addresses: a ?text= (shared SMS) or ?code= (invite) stays out of the cache.
          if (res.ok && !url.search) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE);
          const shell = url.pathname.startsWith('/family') ? '/family' : url.pathname.startsWith('/app') ? '/app' : '/';
          return (await cache.match(e.request)) || (await cache.match(shell)) || (await cache.match('/app')) || Response.error();
        }),
    );
    return;
  }

  // Built files have hashed names: cache first, they never change. JSON (eval results,
  // demo transcripts) changes between deploys, so it is never served from this cache.
  if (url.pathname.startsWith('/assets/') || /\.(svg|png|webmanifest)$/.test(url.pathname)) {
    e.respondWith(
      caches.match(e.request).then(
        (hit) =>
          hit ||
          fetch(e.request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(e.request, copy));
            }
            return res;
          }),
      ),
    );
  }
});

self.addEventListener('push', (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = { title: 'Second Voice', body: e.data?.text() || '' };
  }
  const urgent = /^(al_|help-)/.test(data.tag || '');
  e.waitUntil(
    self.registration.showNotification(data.title || 'Second Voice', {
      body: data.body || '',
      tag: data.tag || 'second-voice',
      data: { url: data.url || '/family' },
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      vibrate: urgent ? [300, 120, 300, 120, 300] : [150],
      requireInteraction: urgent, // stays on screen until the family member acts
      renotify: true,
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || '/family', location.origin).href;
  e.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const fam = wins.find((w) => new URL(w.url).pathname.startsWith('/family'));
      if (fam) {
        await fam.focus();
        return fam.navigate(target).catch(() => fam.postMessage({ type: 'open', url: target }));
      }
      return self.clients.openWindow(target);
    })(),
  );
});
