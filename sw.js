/* ===========================================================================
   Bitcoin Lake — service worker
   - App shell: precached, versioned, cache-first (instant offline boot).
   - three.js CDN modules: stale-while-revalidate (fast + self-healing).
   - Bitcoin APIs: network-only passthrough. Live data is NEVER cached here —
     the app layer keeps its own localStorage warm-start cache with explicit
     staleness handling, which the scene renders as "oracle uncertainty".
   All paths are relative so the same build deploys at any GitHub Pages subpath.
   ========================================================================== */

const SHELL_CACHE = 'btclake-shell-v2';
const CDN_CACHE = 'btclake-cdn-v1';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/main.js',
  './js/config.js',
  './js/data/cache.js',
  './js/data/sources.js',
  './js/state/engine.js',
  './js/scene/lib.js',
  './js/scene/sky.js',
  './js/scene/terrain.js',
  './js/scene/water.js',
  './js/scene/forest.js',
  './js/scene/boat.js',
  './js/scene/effects.js',
  './js/scene/post.js',
  './js/scene/world.js',
  './js/audio/soundscape.js',
  './js/ui/ui.js',
  './js/ui/debug.js',
  './js/analytics/analytics.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

const API_HOSTS = ['api.coinbase.com', 'mempool.space', 'api.coingecko.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys
        .filter((k) => k !== SHELL_CACHE && k !== CDN_CACHE)
        .map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;

  // Live Bitcoin data: straight through, never cached by the SW.
  if (API_HOSTS.includes(url.hostname)) return;

  // three.js CDN: stale-while-revalidate.
  if (url.hostname === 'cdn.jsdelivr.net') {
    event.respondWith(
      caches.open(CDN_CACHE).then(async (c) => {
        const cached = await c.match(event.request);
        const refresh = fetch(event.request)
          .then((res) => { if (res.ok) c.put(event.request, res.clone()); return res; })
          .catch(() => cached);
        return cached || refresh;
      })
    );
    return;
  }

  // App shell: cache-first with background refresh on navigation.
  event.respondWith(
    caches.match(event.request, { ignoreSearch: event.request.mode === 'navigate' })
      .then((cached) => cached || fetch(event.request).then((res) => {
        if (res.ok && url.origin === location.origin) {
          const clone = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(event.request, clone));
        }
        return res;
      }))
      .catch(() => caches.match('./index.html'))
  );
});
