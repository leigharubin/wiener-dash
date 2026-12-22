// Gym Club service worker
//
// The app page opens from the cache straight away, so it starts instantly and works with no signal.
// Updates are handled by the app itself (src/lib/update.ts): it downloads a new version into this same
// cache, then reloads. Build files never change once published, so they are always served from cache.
const APP_CACHE = 'gym-club-app-v2'; // must match src/lib/update.ts
const GIF_CACHE = 'gym-club-gifs-v1';
const OLD_APP_CACHE = 'gym-club-app-v1';
const SHELL = new URL('./', self.registration.scope).href;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Fetch the page under an address no cache has seen, so a stale copy can never come back.
async function fetchShell() {
  const res = await fetch(`${SHELL}index.html?v=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const cache = await caches.open(APP_CACHE);
  await cache.put(SHELL, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  await caches.delete(OLD_APP_CACHE);
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function openApp() {
  const cache = await caches.open(APP_CACHE);
  const cached = await cache.match(SHELL);
  if (cached) return cached;
  try {
    return await fetchShell();
  } catch (err) {
    const old = await (await caches.open(OLD_APP_CACHE)).match(SHELL);
    if (old) return old;
    throw err;
  }
}

async function cacheFirst(name, request) {
  const cache = await caches.open(name);
  const hit = (await cache.match(request)) || (await caches.match(request));
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

// Remove build files the current page no longer uses.
async function prune() {
  const cache = await caches.open(APP_CACHE);
  const page = await cache.match(SHELL);
  if (!page) return;
  const html = await page.text();
  for (const req of await cache.keys()) {
    const { pathname } = new URL(req.url);
    if (pathname.includes('/assets/') && !html.includes(pathname.split('/').pop())) await cache.delete(req);
  }
}

self.addEventListener('message', (event) => {
  if (event.data === 'started') event.waitUntil(prune());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(openApp());
    return;
  }
  if (url.search) return; // version checks and downloads go to the network
  if (url.pathname.includes('/assets/')) event.respondWith(cacheFirst(APP_CACHE, request));
  else if (url.pathname.includes('/gifs/') || url.pathname.includes('/thumbs/')) event.respondWith(cacheFirst(GIF_CACHE, request));
});
