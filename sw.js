// Service Worker: macht die App installierbar, startet sie sofort aus dem Speicher und offline lesbar (V18).
// Die Version wird beim Veröffentlichen über GitHub Actions automatisch ersetzt (tools/update_sw.py); die Liste CORE
// erzeugt dasselbe Werkzeug. Jede Version hat ihren eigenen Speicher – eine Seite bekommt nie Dateien zweier Versionen.
const VERSION = 'fbv-__BUILD__';
const CORE = [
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
  './js/views/bundgrafiken.js',
  './js/views/cockpit.js',
  './js/views/diagramm.js',
  './js/views/einrichtung.js',
  './js/views/finanzen.js',
  './js/views/login.js',
  './js/views/mehr.js',
  './js/views/mitglieder.js',
  './js/views/protokollfenster.js',
  './js/views/sitzungen.js',
  './js/views/stichworte.js',
  './js/views/teile.js',
  './js/views/termine.js',
  './js/views/vermietungen.js',
  './js/vorstand/adressen.js',
  './js/vorstand/bund.js',
  './js/vorstand/finanzen.js',
  './js/vorstand/kontoauszug-skript.js',
  './js/vorstand/kontoauszug.js',
  './js/vorstand/logik.js',
  './js/vorstand/merkmale.js',
  './js/vorstand/nachbau.js',
  './js/vorstand/protokolldok.js',
  './js/vorstand/schema.js',
  './js/vorstand/sterbetafel.js',
  './js/vorstand/tabelle.js',
  './js/vorstand/waechter.js',
  './js/vorstand/zimmer.js',
  './assets/skyline-1000.webp',
  './assets/skyline.webp',
  './assets/wappen-klein.webp',
  './assets/wappen.webp',
  './assets/icons/favicon-32.png',
  './assets/icons/favicon-64.png',
  './assets/fonts/raleway-latin-ext-wght-normal.woff2',
  './assets/fonts/raleway-latin-wght-italic.woff2',
  './assets/fonts/raleway-latin-wght-normal.woff2',
  './assets/fonts/unifrakturmaguntia-latin-400-normal.woff2',
];

// Auf dem eigenen Rechner (python3 tools/serve.py) immer frisch vom Server – Änderungen sind sofort zu sehen
const DEV = ['localhost', '127.0.0.1'].includes(self.location.hostname);
const SCOPE = new URL('./', self.location).pathname;

self.addEventListener('install', (event) => {
  // Alle Dateien der Version auf einmal, alles oder nichts (scheitert eine, bleibt die bisherige Version und der Browser
  // versucht es später wieder). Beim Server nachgefragt statt aus dem Browser-Speicher: GitHub Pages erlaubt dort
  // 10 Minuten ungeprüftes Wiederverwenden, sonst rutschte eine Datei der Vorversion in den neuen Speicher.
  event.waitUntil(caches.open(VERSION).then((cache) => {
    const anfragen = CORE.map((url) => new Request(url, { cache: 'no-cache' }));
    return DEV ? Promise.all(anfragen.map((r) => cache.add(r).catch(() => null))) : cache.addAll(anfragen);
  }));
  // Eine neue Version übernimmt erst, wenn die Seite es verlangt („Neu laden“ oder nach einer Pause, js/app.js) oder
  // die App ganz geschlossen war – sonst holte eine laufende Seite Dateien der neuen Version zu ihren alten.
  if (DEV) self.skipWaiting();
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
  // Beim Start der App: übernehmen, wenn kein anderes Fenster mehr mit der alten Version läuft (sonst bekäme es Dateien beider)
  if (event.data === 'skipWaitingWennAllein') {
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((fenster) => {
      if (fenster.length <= 1) return self.skipWaiting();
      return undefined;
    }));
  }
});

const istSeiteDerApp = (req, url) => req.mode === 'navigate' && (url.pathname === SCOPE || url.pathname === `${SCOPE}index.html`);

// Eigene Dateien aus dem Speicher der Version – ohne Warten aufs Netz, auch im Funkloch. Was dort fehlt (etwa die großen
// Symbole), wird einmal geladen und dazugelegt. Google-Schnittstellen und fremde Adressen bleiben unberührt.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const shell = () => cache.match('./index.html');
    if (!DEV) {
      // Aufruf der App (auch mit #/… oder ?nosw): die gespeicherte index.html dieser Version
      const hit = istSeiteDerApp(req, url) ? await shell() : req.mode === 'navigate' ? null : await cache.match(req);
      if (hit) return hit;
    }
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic' && req.mode !== 'navigate') cache.put(req, res.clone());
      return res;
    } catch (err) {
      // Funkloch: auf dem eigenen Rechner der zuletzt gespeicherte Stand, beim Aufruf der App ihre index.html
      const hit = (DEV && req.mode !== 'navigate' && await cache.match(req)) || (istSeiteDerApp(req, url) && await shell());
      if (hit) return hit;
      throw err;
    }
  })());
});
