// VERSION y ASSETS se generan a partir de los archivos públicos de producción.
const prefix = 'plandeando-static-';
const current = prefix + VERSION;

self.addEventListener('install', event => {
  const requests = Object.entries(ASSETS).map(([path, integrity]) =>
    new Request(path, { credentials: 'omit', cache: 'no-store', redirect: 'error', integrity }));
  event.waitUntil(caches.open(current).then(cache => cache.addAll(requests)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== current) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'activate') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      request.headers.has('authorization') || request.headers.has('range') ||
      /^\/(api|uploads)(\/|$)/i.test(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(() =>
      caches.match('/offline.html', { cacheName: current })));
  } else if (!url.search && Object.hasOwn(ASSETS, url.pathname)) {
    event.respondWith(caches.match(request, { cacheName: current }).then(hit => hit || fetch(request)));
  }
});
