// Ausführen: node tests/service-worker.test.mjs
// Service Worker (V18) in einer nachgebauten Umgebung: Vorab-Speicher je Version (alles oder nichts), App-Dateien aus
// dem Speicher ohne Netz, Fehlendes bei Bedarf nachladen, Funkloch, alte Versionen aufräumen, Wechsel nur auf Wunsch.
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const QUELLE = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const INDEX = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

let ok = 0;
let fehler = 0;
const pruefe = (name, bedingung) => (bedingung ? ok++ : (fehler++, console.error('✗', name)));

/** Antwort wie fetch() sie im Service Worker liefert (gleiche Herkunft: type „basic“) */
const antwort = (text, status = 200) => ({
  ok: status >= 200 && status < 300, status, type: 'basic', text: async () => text, clone: () => antwort(text, status),
});

/** Nachbau von self, caches und fetch; `netz(url)` liefert den Inhalt auf dem Server (null = 404), `offline` wirft */
function umgebung(adresse = 'https://mscc-oss.github.io/fb-vorstands-app/sw.js') {
  const basis = new URL(adresse);
  const handler = {};
  const speicher = new Map(); // Name → Map(URL → Antwort)
  const u = {
    angefragt: [], // { url, cache }
    offline: false,
    netz: (url) => `Inhalt von ${new URL(url).pathname}`,
    skipWaiting: 0,
    claim: 0,
    fenster: 1, // offene Fenster der App (für „skipWaitingWennAllein“)
    speicher,
  };
  class Request {
    constructor(input, init = {}) {
      this.url = new URL(typeof input === 'string' ? input : input.url, basis).href;
      this.method = init.method || input.method || 'GET';
      this.mode = init.mode || input.mode || 'cors';
      this.cache = init.cache || input.cache || 'default';
    }
  }
  const schluessel = (r) => (typeof r === 'string' ? new URL(r, basis).href : r.url);
  async function fetch(req) {
    const r = typeof req === 'string' ? new Request(req) : req;
    u.angefragt.push({ url: r.url, cache: r.cache });
    if (u.offline) throw new TypeError('Failed to fetch');
    const inhalt = u.netz(r.url);
    return inhalt == null ? antwort('', 404) : antwort(inhalt);
  }
  const cacheVon = (name) => {
    if (!speicher.has(name)) speicher.set(name, new Map());
    const m = speicher.get(name);
    return {
      match: async (r) => m.get(schluessel(r))?.clone(),
      put: async (r, res) => { m.set(schluessel(r), res); },
      add: async (r) => { const res = await fetch(r); if (!res.ok) throw new TypeError('add'); m.set(schluessel(r), res); },
      addAll: async (liste) => {
        const res = await Promise.all(liste.map((r) => fetch(r)));
        if (res.some((x) => !x.ok)) throw new TypeError('addAll'); // alles oder nichts
        liste.forEach((r, i) => m.set(schluessel(r), res[i]));
      },
    };
  };
  const kontext = {
    self: {
      location: basis,
      addEventListener: (typ, fn) => { handler[typ] = fn; },
      skipWaiting: () => { u.skipWaiting++; return Promise.resolve(); },
      clients: {
        claim: async () => { u.claim++; },
        matchAll: async (opts) => { u.suche = opts; return Array.from({ length: u.fenster }, () => ({ type: 'window' })); },
      },
    },
    caches: {
      open: async (name) => cacheVon(name),
      keys: async () => [...speicher.keys()],
      delete: async (name) => speicher.delete(name),
    },
    fetch, Request, URL, setTimeout, clearTimeout, console,
  };
  vm.runInNewContext(QUELLE, kontext);
  u.version = vm.runInNewContext('VERSION', kontext);
  u.core = vm.runInNewContext('CORE', kontext);
  u.url = (pfad) => new URL(pfad, basis).href;
  u.ereignis = async (typ, daten = {}) => {
    let warten = null;
    const e = { ...daten, waitUntil: (p) => { warten = p; } };
    handler[typ](e);
    return warten;
  };
  /** Abruf über den Service Worker: { beantwortet, text } – nicht beantwortet heißt, der Browser holt es selbst */
  u.abruf = async (pfad, { mode = 'cors', method = 'GET' } = {}) => {
    let p = null;
    handler.fetch({ request: new Request(pfad, { mode, method }), respondWith: (x) => { p = x; } });
    if (!p) return { beantwortet: false };
    try {
      const res = await p;
      return { beantwortet: true, status: res.status, text: await res.text() };
    } catch (e) {
      return { beantwortet: true, fehler: e };
    }
  };
  return u;
}

// ---- Liste der Dateien (tools/update_sw.py)
{
  const u = umgebung();
  pruefe('Version als Platzhalter (setzt GitHub Actions)', u.version === 'fbv-__BUILD__');
  pruefe('alle Dateien der Liste gibt es', u.core.every((f) => existsSync(new URL(`../${f}`, import.meta.url))));
  pruefe('index.html und App-Code in der Liste', ['./index.html', './js/app.js', './js/backend/backend.js', './css/app.css', './config.js'].every((f) => u.core.includes(f)));
  pruefe('große Symbole und das große Wappen erst bei Bedarf', !u.core.some((f) => /icon-512|maskable|apple-touch|wappen-voll|wappen-klein\.png/.test(f)));
  pruefe('keine doppelte Startseite', !u.core.includes('./'));
  const vorab = [...INDEX.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  pruefe('Startmodule vorab geladen', vorab.length >= 10 && vorab[0] === 'js/app.js');
  pruefe('Startmodule gibt es alle und sind in der Liste', vorab.every((f) => existsSync(new URL(`../${f}`, import.meta.url)) && u.core.includes(`./${f}`)));
  pruefe('keine erst später gebrauchten Module vorab', !vorab.some((f) => /views\/|backend\/|google\/people/.test(f)));
}

// ---- Installieren: alles auf einmal, beim Server nachgefragt; keine Übernahme ohne Wunsch
{
  const u = umgebung();
  await u.ereignis('install');
  const s = u.speicher.get(u.version);
  pruefe('Installieren füllt den Speicher der Version', s && s.size === u.core.length);
  pruefe('jede Datei beim Server nachgefragt (nicht aus dem Browser-Speicher)', u.angefragt.length === u.core.length && u.angefragt.every((a) => a.cache === 'no-cache'));
  pruefe('übernimmt nicht von selbst', u.skipWaiting === 0);
  await u.ereignis('message', { data: 'etwas anderes' });
  pruefe('fremde Nachricht: nichts', u.skipWaiting === 0);
  await u.ereignis('message', { data: 'skipWaiting' });
  pruefe('„Neu laden“: übernimmt', u.skipWaiting === 1);
  u.fenster = 2;
  await u.ereignis('message', { data: 'skipWaitingWennAllein' });
  pruefe('Start der App, aber noch ein Fenster mit der alten Version offen: übernimmt nicht', u.skipWaiting === 1);
  pruefe('… zählt dabei auch Fenster, die er nicht steuert', u.suche?.type === 'window' && u.suche?.includeUncontrolled === true);
  u.fenster = 1;
  await u.ereignis('message', { data: 'skipWaitingWennAllein' });
  pruefe('Start der App, einziges Fenster: übernimmt', u.skipWaiting === 2);
}
{
  const u = umgebung();
  u.netz = (url) => (url.endsWith('/js/router.js') ? null : 'x');
  let gescheitert = false;
  await u.ereignis('install').catch(() => { gescheitert = true; });
  pruefe('fehlt eine Datei, scheitert das Installieren', gescheitert);
  pruefe('… und nichts landet im Speicher (alles oder nichts)', !u.speicher.get(u.version)?.size);
}

// ---- Aktivieren: alte Versionen weg, fremde Speicher bleiben
{
  const u = umgebung();
  u.speicher.set('fbv-alt', new Map([['a', antwort('alt')]]));
  u.speicher.set('anderes', new Map());
  await u.ereignis('install');
  await u.ereignis('activate');
  pruefe('alte Version gelöscht', !u.speicher.has('fbv-alt'));
  pruefe('eigene und fremde bleiben', u.speicher.has(u.version) && u.speicher.has('anderes'));
  pruefe('übernimmt offene Seiten', u.claim === 1);
}

// ---- Abrufe in der veröffentlichten App
{
  const u = umgebung();
  await u.ereignis('install');
  u.angefragt = [];
  u.netz = (url) => `NEU ${new URL(url).pathname}`; // inzwischen neue Fassung auf dem Server
  let r = await u.abruf('./', { mode: 'navigate' });
  pruefe('Aufruf der App: index.html aus dem Speicher', r.text === 'Inhalt von /fb-vorstands-app/index.html');
  r = await u.abruf('./index.html?nosw', { mode: 'navigate' });
  pruefe('auch mit Zusatz in der Adresse', r.text === 'Inhalt von /fb-vorstands-app/index.html');
  r = await u.abruf('./js/views/cockpit.js');
  pruefe('App-Code aus dem Speicher dieser Version', r.text === 'Inhalt von /fb-vorstands-app/js/views/cockpit.js');
  pruefe('… ohne das Netz zu fragen', u.angefragt.length === 0);
  r = await u.abruf('./assets/icons/icon-512.png');
  pruefe('Fehlendes kommt vom Server', r.text === 'NEU /fb-vorstands-app/assets/icons/icon-512.png' && u.angefragt.length === 1);
  u.offline = true;
  r = await u.abruf('./assets/icons/icon-512.png');
  pruefe('… und liegt danach im Speicher', r.text === 'NEU /fb-vorstands-app/assets/icons/icon-512.png');
  r = await u.abruf('./js/lib/text.js');
  pruefe('Funkloch: App-Code trotzdem da', r.text === 'Inhalt von /fb-vorstands-app/js/lib/text.js');
  r = await u.abruf('./', { mode: 'navigate' });
  pruefe('Funkloch: App startet', r.text === 'Inhalt von /fb-vorstands-app/index.html');
  r = await u.abruf('./assets/unbekannt.pdf', { mode: 'navigate' });
  pruefe('Funkloch: fremde Seite nicht durch die App ersetzt', !!r.fehler);
  r = await u.abruf('./assets/fehlt.webp');
  pruefe('Funkloch und nicht gespeichert: Fehler', !!r.fehler);
  u.offline = false;
  u.angefragt = [];
  r = await u.abruf('./assets/unbekannt.pdf', { mode: 'navigate' });
  pruefe('andere Seite im Bereich: vom Server, nicht die App', r.text === 'NEU /fb-vorstands-app/assets/unbekannt.pdf' && u.angefragt.length === 1);
  r = await u.abruf('./assets/unbekannt.pdf', { mode: 'navigate' });
  pruefe('… und nicht gespeichert', u.angefragt.length === 2);
  u.netz = () => null;
  r = await u.abruf('./assets/gibtsnicht.png');
  pruefe('404 wird weitergereicht', r.status === 404);
  u.netz = (url) => `NEU ${new URL(url).pathname}`;
  r = await u.abruf('./assets/gibtsnicht.png');
  pruefe('… aber nicht gespeichert', r.text === 'NEU /fb-vorstands-app/assets/gibtsnicht.png');
  pruefe('Google-Schnittstellen unberührt', !(await u.abruf('https://sheets.googleapis.com/v4/spreadsheets/x')).beantwortet);
  pruefe('fremde Bilder unberührt', !(await u.abruf('https://lh3.googleusercontent.com/a/bild')).beantwortet);
  pruefe('nur Lesen (kein POST)', !(await u.abruf('./x', { method: 'POST' })).beantwortet);
}

// ---- Auf dem eigenen Rechner: immer frisch vom Server, sofort übernehmen
{
  const u = umgebung('http://localhost:8080/sw.js');
  u.netz = (url) => (url.endsWith('/js/router.js') ? null : `Inhalt von ${new URL(url).pathname}`);
  await u.ereignis('install');
  pruefe('Entwicklung: Installieren trotz fehlender Datei', u.speicher.get(u.version)?.size === u.core.length - 1);
  pruefe('Entwicklung: übernimmt sofort', u.skipWaiting === 1);
  u.netz = (url) => `NEU ${new URL(url).pathname}`;
  let r = await u.abruf('./js/app.js');
  pruefe('Entwicklung: vom Server statt aus dem Speicher', r.text === 'NEU /js/app.js');
  u.offline = true;
  r = await u.abruf('./js/app.js');
  pruefe('Entwicklung im Funkloch: zuletzt gespeicherter Stand', r.text === 'NEU /js/app.js');
  r = await u.abruf('./', { mode: 'navigate' });
  pruefe('Entwicklung im Funkloch: App startet', r.text === 'Inhalt von /index.html');
}

console.log(`Service Worker: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
