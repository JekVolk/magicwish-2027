/**
 * Minimal offline-friendly Service Worker for MagicWish 2027.
 * HTML, CSS, JS, and data JSON use network-first so updates are always fresh;
 * static media/images use cache-first for resilient loading.
 */
const CACHE_NAME = 'magicwish-2027-v23';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './css/styles.css?v=25',
  './manifest.webmanifest',
  './data/storyboard.json',
  './data/presets.json',
  './js/app.js',
  './js/audio.js',
  './js/builder.js',
  './js/countdown.js',
  './js/games.js',
  './js/photo-editor.js',
  './js/presets.js',
  './js/storage.js',
  './js/vfx-winter.js',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        PRECACHE_ASSETS.map((asset) =>
          cache.add(asset).catch((err) => {
            console.warn('[SW] Precache failed:', asset, err);
          })
        )
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept video, audio, or byte-range requests (critical for Safari/Chrome streaming)
  if (req.headers.has('range') || /\.(mp4|webm|mp3|ogg)$/i.test(url.pathname)) return;

  // Network-first for HTML, CSS, JS, and data/*.json so updates appear immediately without stale caches
  const isHtml =
    req.mode === 'navigate' ||
    Boolean(req.headers.get('accept')?.includes('text/html'));
  const isDataJson =
    url.pathname.endsWith('.json') && url.pathname.includes('/data/');
  if (
    isHtml ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.js') ||
    isDataJson
  ) {
    const cacheKey = req.mode === 'navigate' ? './index.html' : req;
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(cacheKey, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(cacheKey).then((r) => {
            if (r) return r;
            if (isHtml) return caches.match('./index.html').then((html) => html || Response.error());
            return Response.error();
          })
        )
    );
    return;
  }

  // Cache-first for static assets
  const isMediaAsset = /\.(webp|png|jpe?g|gif|svg|ico|avif|woff2?)$/i.test(url.pathname);
  const matchOpts = isMediaAsset ? { ignoreSearch: true } : undefined;
  event.respondWith(
    caches.match(req, matchOpts).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      });
    }).catch(() => Response.error())
  );
});
