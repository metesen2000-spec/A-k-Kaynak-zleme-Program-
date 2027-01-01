/* HAREKÂT-İZ — Çevrimdışı (DDIL) Service Worker
 * Ağ erişilebilirken taze sürümü alır ve önbelleği günceller (network-first);
 * izole/çevrimdışı ağda anında önbellekten sunar (DDIL garantisi).
 */
var CACHE = 'harekat-iz-v2';
var ASSETS = [
  './', './index.html', './manifest.webmanifest',
  './css/tokens.css', './css/app.css',
  './js/core/util.js', './js/core/schema.js', './js/core/dedup.js', './js/core/scoring.js',
  './js/core/ingest.js', './js/core/alerts.js', './js/core/sync.js', './js/core/store.js',
  './js/data/world-data.js', './js/data/seed.js',
  './js/map/geo.js', './js/map/worldmap.js',
  './js/ui/icons.js', './js/ui/flow.js', './js/ui/evidence.js', './js/ui/modules.js', './js/app.js',
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(function (res) {
      if (res && res.status === 200 && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(e.request).then(function (hit) {
        return hit || caches.match('./index.html');
      });
    })
  );
});
