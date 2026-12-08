// Offline support: the app shell is precached; cards.json and pages go network-first so edits
// show up on the next online launch; everything else (fonts, logos, backgrounds) is stale-while-revalidate.
var CACHE = 'cards-v4';
var SHELL = [
  './',
  'index.html',
  'app.css',
  'app.js',
  'lib/qrcode.js',
  'cards.json',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'static/fonts/inter-cyrillic-ext-wght-normal.woff2',
  'static/fonts/inter-cyrillic-wght-normal.woff2',
  'static/fonts/inter-latin-wght-normal.woff2',
  'static/logos/heroes-en.png',
  'static/logos/heroes-mn.png',
  'static/logos/horse-en.png',
  'static/logos/horse-mn.png',
  'static/logos/max-en-blue.png',
  'static/logos/max-en-gold-mark.png',
  'static/logos/max-en-gold.png',
  'static/logos/max-mn-blue.png',
  'static/logos/max-mn-gold-mark.png',
  'static/logos/max-mn-gold.png',
  'static/logos/mncci-en.png',
  'static/logos/mncci-mn.png',
  'static/logos/tennis-en.png',
  'static/logos/tennis-mn.png',
  'static/backgrounds/heroes.jpg',
  'static/backgrounds/horse.jpg',
  'static/backgrounds/max-black.jpg',
  'static/backgrounds/max-blue.jpg',
  'static/backgrounds/max-white.jpg',
  'static/backgrounds/mncci.jpg',
  'static/backgrounds/tennis.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

function networkFirst(request) {
  return caches.open(CACHE).then(function (cache) {
    return fetch(request)
      .then(function (res) {
        if (res.ok) cache.put(request, res.clone());
        return res;
      })
      .catch(function () {
        return cache.match(request, { ignoreSearch: true }).then(function (hit) {
          return hit || cache.match('index.html');
        });
      });
  });
}

function staleWhileRevalidate(request) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(request).then(function (hit) {
      var fresh = fetch(request)
        .then(function (res) {
          if (res.ok) cache.put(request, res.clone());
          return res;
        })
        .catch(function () { return hit; });
      return hit || fresh;
    });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  if (request.mode === 'navigate' || request.url.endsWith('/cards.json')) {
    event.respondWith(networkFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(request));
  }
});
