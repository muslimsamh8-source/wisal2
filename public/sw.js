const CACHE_NAME = 'wisal-shell-v9';
const BASE_URL = self.registration.scope;

async function cacheAppShell(cache, request, response) {
  if (!response || !response.ok) return;
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return;
  const html = await response.clone().text();
  // Never preserve a GitHub Pages placeholder as the offline app shell.
  if (!html.includes('id="root"') || !html.includes('type="module"')) return;
  await cache.put(request, response);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        try {
          const response = await fetch(BASE_URL, { cache: 'no-store' });
          await cacheAppShell(cache, BASE_URL, response);
        } catch (error) {
          // Installation can continue; a later online navigation can fill the cache.
        }
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          const cache = await caches.open(CACHE_NAME);
          await cacheAppShell(cache, request, response.clone());
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request) || await caches.match(BASE_URL);
          return cached || new Response('Wisal is offline. Please reconnect and reload.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    }))
  );
});
