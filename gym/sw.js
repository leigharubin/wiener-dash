// Gym Club service worker
// - App shell (index.html): network-first, always revalidated, so a new deploy is picked up
//   on the next launch; falls back to the cached copy when offline.
// - Hashed build assets (/assets/*): cache-first (file names change on every build); entries
//   no longer referenced by the latest index.html are pruned.
// - Exercise GIFs: cache-first.
// - Everything else (Firebase sync, fonts, version checks): untouched.
const GIF_CACHE_NAME = 'gym-club-gifs-v1';
const APP_CACHE_NAME = 'gym-club-app-v1';
const SHELL_KEY = new URL('./', self.registration.scope).href;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                (key.includes('-gifs-') && key !== GIF_CACHE_NAME) ||
                (key.includes('-app-') && key !== APP_CACHE_NAME)
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function pruneAssets(html) {
  const referenced = new Set();
  const re = /(?:src|href)="([^"]*assets\/[^"]+)"/g;
  let m;
  while ((m = re.exec(html))) referenced.add(new URL(m[1], SHELL_KEY).pathname);
  if (!referenced.size) return;
  const cache = await caches.open(APP_CACHE_NAME);
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.includes('/assets/') && !referenced.has(path)) await cache.delete(req);
  }
}

async function handleNavigation(request) {
  const cache = await caches.open(APP_CACHE_NAME);
  try {
    const res = await fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' });
    if (res.ok) {
      const html = await res.clone().text();
      await cache.put(SHELL_KEY, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
      pruneAssets(html).catch(() => undefined);
      if (res.redirected) {
        // Safari refuses redirected responses for navigations; re-wrap the body.
        return new Response(html, { status: 200, headers: res.headers });
      }
    }
    return res;
  } catch (err) {
    const cached = await cache.match(SHELL_KEY);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(cacheName, request) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (url.pathname.includes('/assets/') && !url.search) {
    event.respondWith(cacheFirst(APP_CACHE_NAME, request));
    return;
  }

  if (url.pathname.includes('/gifs/') && url.pathname.endsWith('.gif')) {
    event.respondWith(cacheFirst(GIF_CACHE_NAME, request));
  }
});
