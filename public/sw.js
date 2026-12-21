/* Your Simple Travel Diary — app-shell service worker.
 *
 * Scope: offline app shell ONLY.
 * Never cached / always bypassed:
 *   - non-GET requests
 *   - cross-origin requests (Firebase, Google Maps, Groq, weather, fonts…)
 *   - /.netlify/* (AI proxy, resolve-maps-link, any function)
 * Trip data lives in Firestore/localStorage and is never touched here.
 *
 * Update policy: a new worker version WAITS until every tab / Home Screen
 * window is closed, then activates on next launch. No skipWaiting(), so
 * code never swaps mid-edit. clients.claim() on activate only takes
 * control of already-open pages for the FIRST install / after activation.
 * Bump SW_VERSION when this file's logic or the precache list changes;
 * hashed /assets/* files are immutable and safe to cache-first forever.
 */
const SW_VERSION = 'v1';
const SHELL_CACHE = `travel-diary-shell-${SW_VERSION}`;
const ASSET_CACHE = `travel-diary-assets-${SW_VERSION}`;
const KNOWN_CACHES = [SHELL_CACHE, ASSET_CACHE];

/* Precached on install; each entry is best-effort so a missing icon
 * can never fail the whole install. */
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/site.webmanifest',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
  '/favicon-32x32.png',
  '/favicon-16x16.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)))
    )
    /* Deliberately no self.skipWaiting(): see update policy above. */
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('travel-diary-') && !KNOWN_CACHES.includes(name))
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Firebase/Maps/etc.
  if (url.pathname.startsWith('/.netlify/')) return; // functions: AI proxy, link resolver
  if (url.pathname === '/sw.js') return; // never cache the worker itself

  /* Page navigations: network-first so deploys show up immediately,
   * cached shell as the offline fallback. */
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            const cache = await caches.open(SHELL_CACHE);
            cache.put('/index.html', response.clone());
          }
          return response;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          return (
            (await cache.match('/index.html')) ||
            (await cache.match('/')) ||
            Response.error()
          );
        }
      })()
    );
    return;
  }

  /* Hashed build assets: immutable, cache-first. */
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSET_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      })()
    );
    return;
  }

  /* Other same-origin static files (icons, landing images, manifest):
   * stale-while-revalidate. Anything else goes straight to network. */
  if (/\.(?:png|jpe?g|webp|svg|ico|woff2?|webmanifest)$/i.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSET_CACHE);
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response.ok) cache.put(request, response.clone());
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })()
    );
  }
});
