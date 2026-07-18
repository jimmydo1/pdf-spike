/*
 * SPIKE-1 service worker — iOS offline PDF test harness.
 *
 * ISOLATION CONTRACT (do not break):
 *  - Cache name is unique to this spike. It must NEVER read or write the real
 *    SiteFlow app caches: `siteflow-jobs`, `siteflow-job-detail`, the workbox
 *    precache, `siteflow-roadmap-for-joe`, `siteflow-user-guide-external`,
 *    or `google-fonts`.
 *  - This SW registers with scope `./` = `/spike/ios-offline-pdf/`. When hosted
 *    on its OWN origin (GitHub Pages / static host) there is zero collision.
 *    When hosted UNDER the siteflowaus app origin at /spike/ios-offline-pdf/,
 *    the more-specific scope wins for this path and the distinct cache name
 *    keeps the app's data untouched.
 */
const CACHE = 'spike1-ios-pdf-v1';

// Everything the harness needs to run with the network fully off.
const PRECACHE = [
  './',
  './index.html',
  './sample.pdf',
  './manifest.webmanifest',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // addAll is atomic-ish; if one 404s the whole install fails, which we want
      // to surface loudly rather than ship a half-cached harness.
      await cache.addAll(PRECACHE);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Only ever delete OUR OWN old spike caches. Never enumerate-and-nuke —
      // that would risk the app's caches when co-hosted.
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('spike1-ios-pdf-') && k !== CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Only handle GET requests inside our own scope. Anything else falls through
  // to the network untouched.
  if (req.method !== 'GET') return;

  // The offline-detection probe MUST always hit the real network (never cache),
  // otherwise a cached copy would make the app look "online" in aeroplane mode.
  if (new URL(req.url).pathname.endsWith('/ping.txt')) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;

      // Not in cache yet — try the network (first online load), and cache same-origin
      // GETs so a later offline reload works.
      try {
        const res = await fetch(req);
        if (res && res.status === 200 && new URL(req.url).origin === self.location.origin) {
          cache.put(req, res.clone());
        }
        return res;
      } catch (err) {
        // Offline and not cached. For navigations, fall back to the cached shell.
        if (req.mode === 'navigate') {
          const shell = await cache.match('./index.html');
          if (shell) return shell;
        }
        throw err;
      }
    })()
  );
});
