// Service Worker: macht die App installierbar und offline lesbar.
// Die Version wird beim Veröffentlichen über GitHub Actions automatisch ersetzt (tools/update_sw.py).
const VERSION = 'fbv-__BUILD__';
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './config.js',
  './css/app.css',
  './js/app.js',
  './js/auth.js',
  './js/boot.js',
  './js/config.js',
  './js/html.js',
  './js/icons.js',
  './js/router.js',
  './js/ui.js',
  './js/backend/backend.js',
  './js/backend/demo.js',
  './js/google/client.js',
  './js/google/drive.js',
  './js/google/people.js',
  './js/lib/darstellung.js',
  './js/lib/dates.js',
  './js/lib/konfiguration.js',
  './js/lib/schrift.js',
  './js/lib/store.js',
  './js/lib/text.js',
  './js/views/aufgaben.js',
  './js/views/beschluesse.js',
  './js/views/cockpit.js',
  './js/views/einrichtung.js',
  './js/views/finanzen.js',
  './js/views/login.js',
  './js/views/mehr.js',
  './js/views/mitglieder.js',
  './js/views/protokollfenster.js',
  './js/views/sitzungen.js',
  './js/views/teile.js',
  './js/views/termine.js',
  './js/views/vermietungen.js',
  './js/vorstand/adressen.js',
  './js/vorstand/finanzen.js',
  './js/vorstand/logik.js',
  './js/vorstand/nachbau.js',
  './js/vorstand/protokolldok.js',
  './js/vorstand/schema.js',
  './js/vorstand/tabelle.js',
  './js/vorstand/waechter.js',
  './js/vorstand/zimmer.js',
  './assets/wappen-klein.webp',
  './assets/wappen-voll.webp',
  './assets/wappen.webp',
  './assets/skyline-1000.png',
  './assets/skyline.png',
  './assets/wappen-klein.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/favicon-32.png',
  './assets/icons/favicon-64.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/maskable-192.png',
  './assets/icons/maskable-512.png',
  './assets/fonts/raleway-latin-ext-wght-normal.woff2',
  './assets/fonts/raleway-latin-wght-italic.woff2',
  './assets/fonts/raleway-latin-wght-normal.woff2',
  './assets/fonts/unifrakturmaguntia-latin-400-normal.woff2',
];

const DEV = ['localhost', '127.0.0.1'].includes(self.location.hostname);

self.addEventListener('install', (event) => {
  // neue Version sofort aktivieren – unbedenklich, weil ohnehin zuerst das Netz gefragt wird
  self.skipWaiting();
  event.waitUntil(caches.open(VERSION).then((cache) => Promise.all(CORE.map((url) => cache.add(url).catch(() => null)))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('fbv-') && k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

// App-Code immer beim Server nachfragen (GitHub Pages erlaubt sonst 10 Minuten ungeprüftes Wiederverwenden)
function freshFetch(req, url) {
  const code = req.mode === 'navigate' || /\.(js|mjs|css|html|webmanifest)$/.test(url.pathname);
  if (!code) return fetch(req);
  if (req.mode === 'navigate') return fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' });
  return fetch(new Request(req, { cache: 'no-cache' }));
}

// Netzwerk zuerst (immer aktuell), bei Funkloch der zuletzt gespeicherte Stand. Google-Schnittstellen bleiben unberührt.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const res = await (DEV ? fetch(req) : Promise.race([freshFetch(req, url), timeout(4000)]));
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html') || await cache.match('./');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
