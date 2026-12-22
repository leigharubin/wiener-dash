// Gym Club service worker
//
// The app page opens from the cache straight away, so it starts instantly and works with no signal.
// Updates are handled by the app itself (src/lib/update.ts): it downloads a new version into this same
// cache, then reloads. Build files never change once published, so they are always served from cache.
const APP_CACHE = 'gym-club-app-v2'; // must match src/lib/update.ts
const GIF_CACHE = 'gym-club-gifs-v1';
const OLD_APP_CACHE = 'gym-club-app-v1';
const SHELL = new URL('./', self.registration.scope).href;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  // Save the app on the very first visit, so it opens without signal from then on.
  event.waitUntil(saveApp().catch(() => undefined));
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const page = (html) => new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

// Fetch the page under an address no cache has seen, so a stale copy can never come back.
async function fetchPage() {
  const res = await fetch(`${SHELL}index.html?v=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function savePage(html) {
  if (!html.includes('name="build"')) return; // the first version cannot update itself from this cache
  await (await caches.open(APP_CACHE)).put(SHELL, page(html));
  await caches.delete(OLD_APP_CACHE);
}

// The files go in before the page, so a saved page never points at something missing.
async function saveApp() {
  const cache = await caches.open(APP_CACHE);
  if (await cache.match(SHELL)) return;
  const html = await fetchPage();
  const files = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => new URL(m[1], SHELL).href);
  await cache.addAll(files);
  await savePage(html);
}

async function openApp() {
  const cached = await (await caches.open(APP_CACHE)).match(SHELL);
  if (cached) return cached;
  try {
    const html = await fetchPage();
    await savePage(html);
    return page(html);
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

// Remove the files of earlier versions.
async function prune() {
  const cache = await caches.open(APP_CACHE);
  const saved = await cache.match(SHELL);
  if (!saved) return;
  const html = await saved.text();
  for (const req of await cache.keys()) {
    const { pathname } = new URL(req.url);
    if (pathname.includes('/assets/') && !html.includes(pathname.split('/').pop())) await cache.delete(req);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    const opened = openApp();
    event.respondWith(opened);
    event.waitUntil(opened.then(prune, () => undefined));
    return;
  }
  if (url.search) return; // version checks and downloads go to the network
  if (url.pathname.includes('/assets/')) event.respondWith(cacheFirst(APP_CACHE, request));
  else if (url.pathname.includes('/gifs/') || url.pathname.includes('/thumbs/')) event.respondWith(cacheFirst(GIF_CACHE, request));
});
