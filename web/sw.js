const CACHE_NAME = 'medialist-v2';
const NETWORK_TIMEOUT_MS = 2500;

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './js/api.js',
  './js/app.js',
  './js/modal.js',
  './js/store.js',
  './js/telegram.js',
  './js/ui-editor.js',
  './js/ui-list.js',
  './js/ui-settings.js',
  './js/ui-stats.js',
  './js/utils.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.all(
        PRECACHE_ASSETS.map((asset) => {
          const req = new Request(asset, { cache: 'no-cache' });
          return fetch(req)
            .then((res) => {
              if (res && res.ok) {
                return cache.put(asset, res.clone());
              }
            })
            .catch(() => {});
        })
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function isStaticBinaryAsset(pathname) {
  return /\.(png|svg|ico|webp|woff2?|wasm)$/i.test(pathname);
}

function fetchWithTimeout(request, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('SW_TIMEOUT')), timeoutMs);
    fetch(request, { cache: 'no-cache' })
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Strict bypass for cross-origin requests (GAS, Telegram, external covers, Google Drive)
  if (url.origin !== self.location.origin) return;

  // Navigation requests always resolve to ./index.html (ignore ?api=... query params)
  if (req.mode === 'navigate') {
    event.respondWith(
      fetchWithTimeout(new Request('./index.html'), NETWORK_TIMEOUT_MS)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Cache-First for icons and static binary assets
  if (isStaticBinaryAsset(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // Network-First with 2.5s timeout for App Shell code (.html, .css, .js, manifest)
  event.respondWith(
    fetchWithTimeout(req, NETWORK_TIMEOUT_MS)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
