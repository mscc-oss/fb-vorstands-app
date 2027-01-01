// Service Worker: macht die App installierbar, startet sie sofort aus dem Speicher und offline lesbar (V18).
// Die Version wird beim Veröffentlichen über GitHub Actions automatisch ersetzt (tools/update_sw.py); die Liste CORE
// erzeugt dasselbe Werkzeug. Jede Version hat ihren eigenen Speicher – eine Seite bekommt nie Dateien zweier Versionen,
// auch nicht, wenn die neue übernimmt, während sie noch läuft oder lädt (V29).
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
  './js/vorstand/nachricht.js',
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

// Merkzettel (V29): welche offenen Seiten eine frühere Version geladen haben – sie bekommen bis zum Neuladen deren
// Dateien –, welche Version zuletzt übernommen hat und ob gerade eine übernimmt. Er liegt im Speicher, weil der Browser
// den Service Worker zwischendurch beendet (iOS nach Sekunden); eine Seite kann dagegen tagelang im Hintergrund laufen.
const MERKZETTEL = 'fbv-seiten';
const MERKZETTEL_ADRESSE = new URL('__seiten.json', self.location).href;
const istVersion = (name) => name.startsWith('fbv-') && name !== MERKZETTEL;
// { aktiv: Speicher der zuletzt übernommenen Version, seiten: { Kennung der Seite: Speicher ihrer Version },
//   wechsel: { nach, vorige } solange eine neue Version übernimmt }
let zettel = null;
const neueSeiten = new Set(); // Seiten, deren Aufruf dieser Service Worker selbst beantwortet hat
let zuletztAufgeraeumt = 0;

async function zettelLesen() {
  if (!zettel) {
    let gelesen = null;
    try {
      const res = await caches.match(MERKZETTEL_ADRESSE, { cacheName: MERKZETTEL });
      gelesen = res ? await res.json() : null;
    } catch { /* unlesbar: neu anfangen */ }
    zettel ??= {
      aktiv: typeof gelesen?.aktiv === 'string' ? gelesen.aktiv : '',
      seiten: gelesen?.seiten && typeof gelesen.seiten === 'object' ? gelesen.seiten : {},
      ...(gelesen?.wechsel?.nach ? { wechsel: gelesen.wechsel } : {}),
    };
  }
  return zettel;
}

async function zettelSchreiben() {
  const cache = await caches.open(MERKZETTEL);
  await cache.put(MERKZETTEL_ADRESSE, new Response(JSON.stringify(zettel), { headers: { 'Content-Type': 'application/json' } }));
}

/** Offene Fenster im Bereich der App – auch die, die dieser Service Worker (noch) nicht steuert */
const offeneSeiten = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

/** Die zuletzt übernommene Version: vom Merkzettel, sonst (vor V29 gab es keinen) der einzige frühere Speicher mit der App */
async function vorigeVersion(z) {
  const frueher = (await caches.keys()).filter((n) => istVersion(n) && n !== VERSION);
  if (z.aktiv && frueher.includes(z.aktiv)) return z.aktiv;
  const mitApp = [];
  for (const name of frueher) if (await caches.match('./index.html', { cacheName: name })) mitApp.push(name);
  return mitApp.length === 1 ? mitApp[0] : '';
}

/** Alle offenen Seiten, die diese Version nicht selbst geladen hat, mit der vorigen Version auf den Merkzettel */
async function seitenMerken(z, vorige) {
  if (!vorige) return;
  for (const c of await offeneSeiten()) if (!neueSeiten.has(c.id)) z.seiten[c.id] ||= vorige;
}

/**
 * Übernehmen auf Wunsch einer Seite. Vorher alle offenen Seiten merken: Ab dem Wechsel landen ihre Abrufe hier, und
 * Browser beantworten sie schon, bevor „activate“ fertig ist. Bis dahin gelten auch Seiten, die erst jetzt noch mit der
 * alten Version starten (etwa nach einem zu frühen Neuladen), als alt – neue lädt der Browser erst nach dem Wechsel.
 */
async function uebernehmen() {
  const z = await zettelLesen();
  if (z.aktiv !== VERSION) {
    const vorige = await vorigeVersion(z);
    z.wechsel = { nach: VERSION, vorige };
    await seitenMerken(z, vorige);
    await zettelSchreiben();
  }
  await self.skipWaiting();
}

/** Geschlossene Seiten vom Merkzettel; den Speicher einer früheren Version löschen, sobald keine offene Seite ihn braucht */
async function aufraeumen() {
  const z = await zettelLesen();
  const vorher = new Set(Object.values(z.seiten));
  if (!vorher.size) return;
  const offen = new Set((await offeneSeiten()).map((c) => c.id));
  const zu = Object.keys(z.seiten).filter((id) => !offen.has(id));
  if (!zu.length) return;
  for (const id of zu) delete z.seiten[id];
  const gebraucht = new Set(Object.values(z.seiten));
  // nur Speicher, die für alte Seiten aufgehoben wurden – nie den einer neueren Version, die gerade wartet
  await Promise.all([...vorher].filter((n) => n !== VERSION && !gebraucht.has(n)).map((n) => caches.delete(n)));
  await zettelSchreiben();
}

/** Nach Abrufen einer Seite dieser Version gelegentlich nachsehen, ob die alten Seiten inzwischen zu sind */
async function gelegentlichAufraeumen(id) {
  const z = await zettelLesen();
  if (z.wechsel || !Object.keys(z.seiten).length || (id && z.seiten[id]) || Date.now() - zuletztAufgeraeumt < 2000) return;
  zuletztAufgeraeumt = Date.now();
  await aufraeumen();
}

self.addEventListener('install', (event) => {
  // Alle Dateien der Version auf einmal, alles oder nichts (scheitert eine, bleibt die bisherige Version und der Browser
  // versucht es später wieder). Beim Server nachgefragt statt aus dem Browser-Speicher: GitHub Pages erlaubt dort
  // 10 Minuten ungeprüftes Wiederverwenden, sonst rutschte eine Datei der Vorversion in den neuen Speicher.
  event.waitUntil(caches.open(VERSION).then((cache) => {
    const anfragen = CORE.map((url) => new Request(url, { cache: 'no-cache' }));
    return DEV ? Promise.all(anfragen.map((r) => cache.add(r).catch(() => null))) : cache.addAll(anfragen);
  }));
  // Eine neue Version übernimmt erst, wenn die Seite es verlangt („Neu laden“ oder nach einer Pause, js/app.js) oder
  // die App ganz geschlossen war.
  if (DEV) self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const z = await zettelLesen();
    // Was jetzt offen ist, hat eine frühere Version geladen – auch eine Seite, die seit dem Wunsch zu übernehmen
    // gestartet ist. Sie bekommt bis zum Neuladen deren Dateien, sonst mischte sie Neues in ihr Altes (V29).
    const vorige = z.wechsel?.nach === VERSION ? z.wechsel.vorige : await vorigeVersion(z);
    await seitenMerken(z, vorige);
    const offen = new Set((await offeneSeiten()).map((c) => c.id));
    for (const id of Object.keys(z.seiten)) if (!offen.has(id)) delete z.seiten[id];
    z.aktiv = VERSION;
    delete z.wechsel;
    const gebraucht = new Set(Object.values(z.seiten));
    const frueher = (await caches.keys()).filter((n) => istVersion(n) && n !== VERSION);
    await Promise.all(frueher.filter((n) => !gebraucht.has(n)).map((n) => caches.delete(n)));
    await zettelSchreiben();
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') event.waitUntil(uebernehmen());
  // Beim Start der App: übernehmen, wenn kein anderes Fenster mehr mit der alten Version läuft
  if (event.data === 'skipWaitingWennAllein') {
    event.waitUntil(offeneSeiten().then((fenster) => (fenster.length <= 1 ? uebernehmen() : undefined)));
  }
  // Eine Seite ist fertig gestartet: Seiten der Vorversion sind dann meist zu
  if (event.data === 'aufraeumen') event.waitUntil(aufraeumen());
});

const istSeiteDerApp = (req, url) => req.mode === 'navigate' && (url.pathname === SCOPE || url.pathname === `${SCOPE}index.html`);

/**
 * Eine Datei aus dem Speicher, aber mit „no-cache“: GitHub Pages erlaubt dem Browser 10 Minuten Wiederverwenden
 * (max-age=600). Mit dieser Angabe gäbe er eine Datei, die eben eine Seite der alten Version bekommen hat, nach dem
 * Neuladen auch der neuen aus seinem Arbeitsspeicher, ohne hier zu fragen – und die mischte wieder (V29).
 */
function ausDemSpeicher(res) {
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-cache');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** Speicher der Version, mit der eine Seite geladen wurde – leer heißt: diese */
async function versionDerSeite(id) {
  if (!id) return '';
  const z = await zettelLesen();
  if (z.seiten[id]) return z.seiten[id];
  // Mitten im Wechsel: Wer jetzt abruft und nicht von hier geladen wurde, lief schon vorher
  if (z.wechsel?.nach === VERSION && !neueSeiten.has(id)) return z.wechsel.vorige || '';
  return '';
}

// Eigene Dateien aus dem Speicher der Version – ohne Warten aufs Netz, auch im Funkloch. Was dort fehlt (etwa die großen
// Symbole), wird einmal geladen und dazugelegt. Google-Schnittstellen und fremde Adressen bleiben unberührt.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate' && event.resultingClientId) neueSeiten.add(event.resultingClientId);
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const shell = () => cache.match('./index.html');
    if (!DEV) {
      // Aufruf der App (auch mit #/… oder ?nosw): die gespeicherte index.html dieser Version – eine neue Seite
      if (istSeiteDerApp(req, url)) {
        const hit = await shell();
        if (hit) return ausDemSpeicher(hit);
      } else if (req.mode !== 'navigate') {
        // Hat eine frühere Version die Seite geladen, bekommt sie deren Dateien (V29)
        const alt = await versionDerSeite(event.clientId);
        const hit = (alt && await caches.match(req, { cacheName: alt })) || await cache.match(req);
        if (hit) return ausDemSpeicher(hit);
      }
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
  if (!DEV && req.mode !== 'navigate') event.waitUntil(gelegentlichAufraeumen(event.clientId).catch(() => {}));
});
