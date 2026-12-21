// Ausführen: node tests/service-worker.test.mjs
// Service Worker (V18) in einer nachgebauten Umgebung: Vorab-Speicher je Version (alles oder nichts), App-Dateien aus
// dem Speicher ohne Netz, Fehlendes bei Bedarf nachladen, Funkloch, alte Versionen aufräumen, Wechsel nur auf Wunsch;
// offene Seiten behalten beim Wechsel ihre Version, auch nach einem Neustart des Service Workers (V29).
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const QUELLE = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const INDEX = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

let ok = 0;
let fehler = 0;
const pruefe = (name, bedingung) => (bedingung ? ok++ : (fehler++, console.error('✗', name)));

/** Antwort wie fetch() sie im Service Worker liefert (gleiche Herkunft: type „basic“) */
const antwort = (text, status = 200, type = 'basic', headers = { 'Cache-Control': 'max-age=600' }) => ({
  ok: status >= 200 && status < 300, status, statusText: '', type, headers: new Headers(headers), body: text,
  text: async () => text, json: async () => JSON.parse(text),
  clone: () => antwort(text, status, type, headers),
});
/** new Response(…) im Service Worker (Inhalt im Nachbau als Text) */
class Response {
  constructor(body = '', init = {}) { return antwort(String(body), init.status || 200, 'default', Object.fromEntries(new Headers(init.headers || {}))); }
}

/**
 * Nachbau von self, caches und fetch; `netz(url)` liefert den Inhalt auf dem Server (null = 404), `offline` wirft.
 * `speicher` teilen zwei Umgebungen, wenn eine neue Version übernimmt oder der Browser den Service Worker neu startet;
 * `version` ersetzt den Platzhalter wie beim Veröffentlichen.
 */
function umgebung(adresse = 'https://mscc-oss.github.io/fb-vorstands-app/sw.js', { speicher = new Map(), version = null } = {}) {
  const basis = new URL(adresse);
  const handler = {};
  const hintergrund = []; // waitUntil der Abrufe
  const u = {
    angefragt: [], // { url, cache }
    offline: false,
    netz: (url) => `Inhalt von ${new URL(url).pathname}`,
    skipWaiting: 0,
    claim: 0,
    offen: ['seite-1'], // Kennungen der offenen Fenster der App
    speicher, // Name → Map(URL → Antwort)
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
        matchAll: async (opts) => { u.suche = opts; return u.offen.map((id) => ({ id, type: 'window' })); },
      },
    },
    caches: {
      open: async (name) => cacheVon(name),
      keys: async () => [...speicher.keys()],
      delete: async (name) => speicher.delete(name),
      // wie im Browser: ohne einen Speicher dieses Namens nichts (und er wird nicht angelegt)
      match: async (r, { cacheName } = {}) => (speicher.has(cacheName) ? speicher.get(cacheName).get(schluessel(r))?.clone() : undefined),
    },
    fetch, Request, Response, Headers, URL, JSON, Date, setTimeout, clearTimeout, console,
  };
  const quelle = version ? QUELLE.replace("const VERSION = 'fbv-__BUILD__';", `const VERSION = '${version}';`) : QUELLE;
  vm.runInNewContext(quelle, kontext);
  u.version = vm.runInNewContext('VERSION', kontext);
  u.core = vm.runInNewContext('CORE', kontext);
  u.url = (pfad) => new URL(pfad, basis).href;
  u.ereignis = async (typ, daten = {}) => {
    let warten = null;
    const e = { ...daten, waitUntil: (p) => { warten = p; } };
    handler[typ](e);
    return warten;
  };
  /** Abruf über den Service Worker (`seite`: Kennung der abrufenden Seite): { beantwortet, text } – nicht beantwortet heißt, der Browser holt es selbst */
  u.abruf = async (pfad, { mode = 'cors', method = 'GET', seite = '', neueSeite = '' } = {}) => {
    let p = null;
    handler.fetch({
      request: new Request(pfad, { mode, method }), clientId: mode === 'navigate' ? '' : seite, resultingClientId: neueSeite,
      respondWith: (x) => { p = x; }, waitUntil: (x) => { hintergrund.push(x); },
    });
    if (!p) return { beantwortet: false };
    try {
      const res = await p;
      return { beantwortet: true, status: res.status, text: await res.text(), cache: res.headers?.get('Cache-Control') || '' };
    } catch (e) {
      return { beantwortet: true, fehler: e };
    }
  };
  /** bis der Service Worker mit allem im Hintergrund fertig ist */
  u.ruhe = async () => { while (hintergrund.length) await hintergrund.shift(); };
  /** der Merkzettel, wie er gespeichert ist */
  u.zettel = async () => {
    const r = speicher.get('fbv-seiten')?.get(new URL('__seiten.json', basis).href);
    return r ? JSON.parse(await r.text()) : null;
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
  u.offen = ['a', 'b'];
  await u.ereignis('message', { data: 'skipWaitingWennAllein' });
  pruefe('Start der App, aber noch ein Fenster mit der alten Version offen: übernimmt nicht', u.skipWaiting === 1);
  pruefe('… zählt dabei auch Fenster, die er nicht steuert', u.suche?.type === 'window' && u.suche?.includeUncontrolled === true);
  u.offen = ['a'];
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
  pruefe('… ohne Wiederverwenden aus dem Arbeitsspeicher des Browsers', r.cache === 'no-cache');
  r = await u.abruf('./js/views/cockpit.js');
  pruefe('App-Code aus dem Speicher dieser Version', r.text === 'Inhalt von /fb-vorstands-app/js/views/cockpit.js');
  pruefe('… mit „no-cache“, damit der Browser ihn keiner späteren Seite unbefragt weitergibt (V29)', r.cache === 'no-cache');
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

// ---- Wechsel, während Seiten laufen (V29): jede Seite bleibt bei ihrer Version, bis sie neu lädt
{
  const speicher = new Map();
  const inhalt = (v) => (url) => `${v} ${new URL(url).pathname}`;
  // Version a läuft in zwei Seiten
  const a = umgebung(undefined, { speicher, version: 'fbv-a' });
  a.netz = inhalt('a');
  a.offen = ['s1', 's2'];
  await a.ereignis('install');
  await a.ereignis('activate');
  pruefe('erste Version: keine Seite gemerkt', Object.keys((await a.zettel()).seiten).length === 0 && (await a.zettel()).aktiv === 'fbv-a');
  // Version b wird installiert und übernimmt, während beide Seiten offen sind (etwa nach „Neu laden“ in einer davon)
  const b = umgebung(undefined, { speicher, version: 'fbv-b' });
  b.netz = inhalt('b');
  b.offen = ['s1', 's2'];
  await b.ereignis('install');
  await b.ereignis('activate');
  let r = await b.abruf('./js/backend/backend.js', { seite: 's1' });
  pruefe('offene Seite bekommt nach dem Wechsel weiter Dateien ihrer Version (nie gemischt)', r.text === 'a /fb-vorstands-app/js/backend/backend.js');
  pruefe('… mit „no-cache“: eine neue Seite bekommt sie nicht aus dem Arbeitsspeicher des Browsers', r.cache === 'no-cache');
  r = await b.abruf('./js/vorstand/schema.js', { seite: 's2' });
  pruefe('… jede offene Seite', r.text === 'a /fb-vorstands-app/js/vorstand/schema.js');
  pruefe('… alter Speicher bleibt dafür', speicher.has('fbv-a'));
  const z = await b.zettel();
  pruefe('Merkzettel: beide Seiten mit der alten Version, neue Version übernommen', z.seiten.s1 === 'fbv-a' && z.seiten.s2 === 'fbv-a' && z.aktiv === 'fbv-b');
  r = await b.abruf('./', { mode: 'navigate' });
  pruefe('Neuladen oder neue Seite: index.html der neuen Version', r.text === 'b /fb-vorstands-app/index.html');
  b.offen = ['s1', 's2', 's3'];
  r = await b.abruf('./js/backend/backend.js', { seite: 's3' });
  pruefe('… und deren Dateien', r.text === 'b /fb-vorstands-app/js/backend/backend.js');
  r = await b.abruf('./js/backend/backend.js');
  pruefe('ohne Kennung der Seite: neue Version', r.text === 'b /fb-vorstands-app/js/backend/backend.js');
  b.angefragt = [];
  r = await b.abruf('./assets/icons/icon-512.png', { seite: 's1' });
  pruefe('alte Seite, Datei nicht im alten Speicher: wie bisher vom Server', r.text === 'b /fb-vorstands-app/assets/icons/icon-512.png' && b.angefragt.length === 1);
  await b.ruhe();
  pruefe('aufräumen, solange alte Seiten offen sind: alter Speicher bleibt', speicher.has('fbv-a'));

  // Der Browser beendet den Service Worker und startet ihn neu: der Merkzettel liegt im Speicher
  const neu = umgebung(undefined, { speicher, version: 'fbv-b' });
  neu.netz = inhalt('b');
  neu.offen = ['s1', 's2', 's3'];
  r = await neu.abruf('./js/views/finanzen.js', { seite: 's2' });
  pruefe('nach einem Neustart des Service Workers: alte Seite weiter mit ihrer Version', r.text === 'a /fb-vorstands-app/js/views/finanzen.js');
  r = await neu.abruf('./js/views/finanzen.js', { seite: 's3' });
  pruefe('… neue Seite mit der neuen', r.text === 'b /fb-vorstands-app/js/views/finanzen.js');

  // Eine noch neuere Version wartet schon – ihr Speicher darf beim Aufräumen nie verschwinden
  speicher.set('fbv-c', new Map([[neu.url('./index.html'), antwort('c')]]));
  neu.offen = ['s2', 's3'];
  await neu.ereignis('message', { data: 'aufraeumen' });
  pruefe('Seite zu: vom Merkzettel', !(await neu.zettel()).seiten.s1 && (await neu.zettel()).seiten.s2 === 'fbv-a');
  pruefe('… alter Speicher bleibt, solange noch eine alte Seite offen ist', speicher.has('fbv-a'));
  neu.offen = ['s3'];
  await neu.ereignis('message', { data: 'aufraeumen' });
  pruefe('letzte alte Seite zu: alter Speicher gelöscht', !speicher.has('fbv-a'));
  pruefe('… Merkzettel leer', Object.keys((await neu.zettel()).seiten).length === 0);
  pruefe('… Speicher der eigenen und einer wartenden neueren Version bleiben', speicher.has('fbv-b') && speicher.has('fbv-c'));
  r = await neu.abruf('./js/views/finanzen.js', { seite: 's2' });
  pruefe('danach bekommt jede Seite die eigene Version', r.text === 'b /fb-vorstands-app/js/views/finanzen.js');
}
{
  // Der Wunsch zu übernehmen kommt vor dem Wechsel: Die Seiten werden schon dann gemerkt – Browser beantworten Abrufe
  // der alten Seiten, bevor „activate“ fertig ist –, und wer bis zum Ende des Wechsels noch alt startet, gilt als alt
  const speicher = new Map();
  const inhalt = (v) => (url) => `${v} ${new URL(url).pathname}`;
  const a = umgebung(undefined, { speicher, version: 'fbv-a' });
  a.netz = inhalt('a');
  await a.ereignis('install');
  await a.ereignis('activate');
  const b = umgebung(undefined, { speicher, version: 'fbv-b' });
  b.netz = inhalt('b');
  b.offen = ['s1'];
  await b.ereignis('install');
  await b.ereignis('message', { data: 'skipWaiting' });
  pruefe('„Neu laden“: erst die offenen Seiten gemerkt, dann übernommen', b.skipWaiting === 1 && (await b.zettel()).seiten.s1 === 'fbv-a');
  pruefe('… Wechsel vermerkt', (await b.zettel()).wechsel?.nach === 'fbv-b' && (await b.zettel()).wechsel?.vorige === 'fbv-a');
  let r = await b.abruf('./js/backend/backend.js', { seite: 's1' });
  pruefe('Abruf mitten im Wechsel (activate läuft noch): alte Version', r.text === 'a /fb-vorstands-app/js/backend/backend.js');
  // s2 hat neu geladen, bevor der Wechsel fertig war: index.html und Startmodule kamen noch von der alten Version
  b.offen = ['s1', 's2'];
  r = await b.abruf('./js/backend/backend.js', { seite: 's2' });
  pruefe('Seite, die vor dem Ende des Wechsels noch alt gestartet ist: alte Version', r.text === 'a /fb-vorstands-app/js/backend/backend.js');
  r = await b.abruf('./', { mode: 'navigate', neueSeite: 's3' });
  pruefe('Aufruf, den schon die neue Version beantwortet: neue index.html', r.text === 'b /fb-vorstands-app/index.html');
  b.offen = ['s1', 's2', 's3'];
  r = await b.abruf('./js/backend/backend.js', { seite: 's3' });
  pruefe('… und deren Seite ganz neu', r.text === 'b /fb-vorstands-app/js/backend/backend.js');
  await b.ereignis('activate');
  const z = await b.zettel();
  pruefe('nach dem Wechsel: auch die spät gestartete alte Seite gemerkt, die neue nicht', z.seiten.s2 === 'fbv-a' && !z.seiten.s3 && !z.wechsel && z.aktiv === 'fbv-b');
  b.offen = ['s1', 's2', 's3', 's4'];
  r = await b.abruf('./js/backend/backend.js', { seite: 's4' });
  pruefe('danach ist eine unbekannte Seite neu', r.text === 'b /fb-vorstands-app/js/backend/backend.js');
  await b.ereignis('message', { data: 'skipWaiting' });
  pruefe('„skipWaiting“ an die schon aktive Version: nichts gemerkt', !(await b.zettel()).wechsel && !(await b.zettel()).seiten.s4);
}
{
  // Start der App mit wartender neuer Version, einziges Fenster: die Seite selbst wird gemerkt (sie lädt gleich neu)
  const speicher = new Map();
  const a = umgebung(undefined, { speicher, version: 'fbv-a' });
  await a.ereignis('install');
  await a.ereignis('activate');
  const b = umgebung(undefined, { speicher, version: 'fbv-b' });
  b.offen = ['start'];
  await b.ereignis('install');
  await b.ereignis('message', { data: 'skipWaitingWennAllein' });
  pruefe('Start, einziges Fenster: gemerkt und übernommen', b.skipWaiting === 1 && (await b.zettel()).seiten.start === 'fbv-a');
  const c = umgebung(undefined, { speicher, version: 'fbv-c' });
  c.offen = ['x', 'y'];
  await c.ereignis('install');
  await c.ereignis('message', { data: 'skipWaitingWennAllein' });
  pruefe('Start, weiteres Fenster offen: weder übernommen noch etwas vermerkt', c.skipWaiting === 0 && !(await c.zettel()).wechsel?.nach?.endsWith('c'));
}
{
  // Aufräumen nebenbei: Abrufe einer Seite der neuen Version sehen nach, ob die alten Seiten zu sind
  const speicher = new Map();
  const a = umgebung(undefined, { speicher, version: 'fbv-a' });
  await a.ereignis('install');
  await a.ereignis('activate');
  const b = umgebung(undefined, { speicher, version: 'fbv-b' });
  b.offen = ['alt'];
  await b.ereignis('install');
  await b.ereignis('activate');
  pruefe('Wechsel mit einer offenen Seite: alter Speicher bleibt', speicher.has('fbv-a'));
  b.offen = ['neu'];
  await b.abruf('./js/app.js', { seite: 'neu' });
  await b.ruhe();
  pruefe('alte Seite zu, neue ruft ab: alter Speicher gelöscht', !speicher.has('fbv-a') && speicher.has('fbv-b'));
}
{
  // Wechsel von einer Version ohne Merkzettel (vor V29): der einzige frühere Speicher mit der App ist die alte Version
  const speicher = new Map();
  const b = umgebung(undefined, { speicher, version: 'fbv-b' });
  speicher.set('fbv-alt', new Map([[b.url('./index.html'), antwort('alt index')], [b.url('./js/app.js'), antwort('alt app')]]));
  speicher.set('fbv-kaputt', new Map()); // etwa ein abgebrochenes Installieren
  b.offen = ['s1'];
  await b.ereignis('install');
  await b.ereignis('activate');
  let r = await b.abruf('./js/app.js', { seite: 's1' });
  pruefe('ohne Merkzettel: offene Seite bekommt die Vorversion', r.text === 'alt app');
  pruefe('… leere Reste gelöscht, die Vorversion bleibt', !speicher.has('fbv-kaputt') && speicher.has('fbv-alt'));
  // Zwei frühere Versionen und kein Merkzettel: nicht zu entscheiden – dann wie bisher die neue
  const speicher2 = new Map();
  const c = umgebung(undefined, { speicher: speicher2, version: 'fbv-c' });
  speicher2.set('fbv-x', new Map([[c.url('./index.html'), antwort('x')]]));
  speicher2.set('fbv-y', new Map([[c.url('./index.html'), antwort('y')]]));
  c.offen = ['s1'];
  await c.ereignis('install');
  await c.ereignis('activate');
  r = await c.abruf('./js/app.js', { seite: 's1' });
  pruefe('mehrere frühere ohne Merkzettel: neue Version, alte gelöscht', r.text === 'Inhalt von /fb-vorstands-app/js/app.js' && !speicher2.has('fbv-x') && !speicher2.has('fbv-y'));
  // Gemerkte Version, deren Speicher fehlt: die neue statt eines Fehlers
  const d = umgebung(undefined, { speicher: new Map(), version: 'fbv-d' });
  await d.ereignis('install');
  d.speicher.set('fbv-seiten', new Map([[new URL('__seiten.json', d.url('./')).href, antwort(JSON.stringify({ aktiv: 'fbv-d', seiten: { s9: 'fbv-weg' } }))]]));
  r = await d.abruf('./js/app.js', { seite: 's9' });
  pruefe('gemerkte Version ohne Speicher: Datei der eigenen Version', r.text === 'Inhalt von /fb-vorstands-app/js/app.js');
  pruefe('… und kein leerer Speicher dafür angelegt', !d.speicher.has('fbv-weg'));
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
