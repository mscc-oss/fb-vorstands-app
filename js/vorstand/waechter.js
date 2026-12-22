// Wächter der Vorstands-App (docs/ENTWICKLUNG.md, „Wächter“; Entscheidung V4)
// ======================================================================
// Schreiben ist erlaubt – aber AUSSCHLIESSLICH in diese Ziele:
//   • Tabelle „Vorstand-Daten“: nur ihre Blätter aus dem Schema, nur Werte, immer roh (RAW);
//     neue Zeilen anhängen oder genau EINE Zeile ab Zeile 2 überschreiben; „Verlauf“ nur anhängen
//   • Tabelle „Vorstand-Finanzen“ (V30, freiwillig): nach denselben Regeln, aber nur Kontoauszüge, Stichworte und ihr
//     Verlauf – diese Blätter dann nie mehr in „Vorstand-Daten“
//   • Vorstandskalender: Termine anlegen, ändern, löschen; dazu die eigene Zu-/Absage im eigenen Kalender
//   • Protokoll-Dokument (V16, freiwillig): im eingetragenen Google Doc Text einfügen und formatieren, dazu eigene
//     benannte Bereiche („fbv:…“) anlegen und deren Inhalt ersetzen – kein Löschen fremden Inhalts, keine anderen Dokumente
// Google Drive wird nur gelesen. Adressverzeichnis, Kassenbücher, Finanzübersicht und der Kalender
// der Verbindung bleiben IMMER nur lesbar – auch wenn sie versehentlich als Ziel eingetragen würden.
// Was nicht ausdrücklich erlaubt ist, wird blockiert, bevor es das Gerät verlässt.
// Nur in der Einrichtung, auf ausdrücklichen Klick eines Admins: eine neue Tabelle anlegen (V10) und in der
// eingetragenen Tabelle fehlende Blätter des Schemas samt Kopfzeile ergänzen (V13) – sonst nichts.

import { BLAETTER, istBlatt, spaltenVon, blaetterIn } from './schema.js';

export class WriteBlockedError extends Error {
  constructor(message) {
    super(`Schreibschutz: ${message}`);
    this.name = 'WriteBlockedError';
    this.code = 'write_blocked';
    this.status = 403;
  }
}

let ziele = null; // { vorstandDaten, finanzDaten, vorstandskalender, protokollDoc }
let einrichtung = 0; // > 0, solange die Einrichtung auf Klick eines Admins arbeitet
let einrichtungsTabelle = null; // die Tabelle, die die Einrichtung gerade ergänzen darf
let einrichtungsBlaetter = null; // und welche Blätter sie dort anlegen darf

/**
 * Nur in der Einrichtung und nur auf ausdrücklichen Klick eines Admins:
 *  • eine NEUE Tabelle anlegen („Vorstand-Daten“ mit allen Blättern und Kopfzeilen, V10)
 *  • mit { tabelle: id, blaetter }: in genau dieser Tabelle fehlende Blätter des Schemas (nur aus `blaetter`) anlegen
 *    und deren Kopfzeile schreiben – exakt wie im Schema (V13). Vorhandene Daten ändert das nicht.
 * Alle anderen Regeln gelten unverändert weiter.
 */
export async function inEinrichtung(fn, { tabelle = null, blaetter = null } = {}) {
  einrichtung++;
  const vorher = [einrichtungsTabelle, einrichtungsBlaetter];
  if (tabelle) [einrichtungsTabelle, einrichtungsBlaetter] = [tabelle, blaetter];
  try {
    return await fn();
  } finally {
    einrichtung--;
    [einrichtungsTabelle, einrichtungsBlaetter] = vorher;
  }
}

/**
 * Aus der geprüften Konfiguration setzen. Wirft – die App startet dann nicht –, wenn ein Ziel fehlt
 * oder eine Nur-lesen-Ressource als Ziel eingetragen ist.
 */
export function zieleSetzen(cfg) {
  zielePruefen(cfg);
  ziele = {
    vorstandDaten: cfg.vorstandDaten, finanzDaten: cfg.finanzDaten || '', vorstandskalender: cfg.vorstandskalender, protokollDoc: cfg.protokollDoc || '',
  };
}

/** Nur prüfen, nichts setzen (Einrichtung): wirft wie zieleSetzen */
export function zielePruefen(cfg) {
  const nurLesen = new Set(
    [
      cfg.adressverzeichnis,
      cfg.verbindungskalender,
      cfg.finanzuebersicht,
      ...Object.values(cfg.finanzen || {}).map((f) => f?.kassenbuch),
    ].filter(Boolean),
  );
  if (!cfg.vorstandDaten || !cfg.vorstandskalender) {
    throw new Error('Konfiguration: „vorstandDaten“ und „vorstandskalender“ müssen eingetragen sein.');
  }
  for (const id of [cfg.vorstandDaten, cfg.finanzDaten, cfg.vorstandskalender, cfg.protokollDoc].filter(Boolean)) {
    if (nurLesen.has(id)) throw new Error(`Konfiguration: ${id} ist nur lesbar und darf kein Schreibziel sein.`);
  }
  if (cfg.protokollDoc && cfg.protokollDoc === cfg.vorstandDaten) {
    throw new Error('Konfiguration: Das Protokoll-Dokument muss ein Google-Dokument sein, nicht „Vorstand-Daten“.');
  }
  // Die Finanzen liegen getrennt, damit sie nur sieht, wer sie öffnen darf (V30) – in derselben Datei wäre das nichts
  if (cfg.finanzDaten && [cfg.vorstandDaten, cfg.protokollDoc].includes(cfg.finanzDaten)) {
    throw new Error('Konfiguration: „Vorstand-Finanzen“ muss eine eigene Tabelle sein – nicht „Vorstand-Daten“ und nicht das Protokoll-Dokument.');
  }
}

/** „'Aufgaben'!A5:O5“ → { blatt, zeile } – nur für genau eine ganze Zeile ab Zeile 2, sonst null */
function eineZeile(bereich) {
  const m = String(bereich ?? '').match(/^'?([^'!]+)'?!A(\d+):[A-Z]{1,2}(\d+)$/);
  if (!m || m[2] !== m[3] || Number(m[2]) < 2) return null;
  return { blatt: m[1], zeile: Number(m[2]) };
}

/** „'Aufgaben'!A1“ → „Aufgaben“ */
function blattAus(bereich) {
  const m = String(bereich ?? '').match(/^'?([^'!]+)'?(?:!|$)/);
  return m ? m[1] : '';
}

const ueberschreibbar = (blatt, liste) => istBlatt(blatt, liste) && !BLAETTER[blatt].nurAnhaengen;

/** Welche Blätter in einer eingetragenen Tabelle beschrieben werden dürfen – null: keine der eingetragenen (V30) */
function blaetterDerTabelle(id) {
  if (id === ziele.vorstandDaten) return blaetterIn('daten', { finanzGetrennt: !!ziele.finanzDaten });
  if (ziele.finanzDaten && id === ziele.finanzDaten) return blaetterIn('finanzen');
  return null;
}

/** 1 → A, 21 → U, 27 → AA */
function spaltenBuchstabe(n) {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

const einrichtungsZiel = (id) => einrichtung > 0 && !!einrichtungsTabelle && id === einrichtungsTabelle;

/** Einrichtung (V13): nur „addSheet“ mit einem Blatt aus dem Schema – keine anderen Änderungen am Aufbau */
function blaetterAnlegenErlaubt(method, path, body) {
  const m = path.match(/^\/v4\/spreadsheets\/([^/:]+):batchUpdate$/);
  if (!m || method !== 'POST' || !einrichtungsZiel(m[1])) return false;
  const anfragen = body?.requests;
  return Array.isArray(anfragen) && anfragen.length > 0 && anfragen.every((r) => {
    const art = Object.keys(r || {});
    const neu = r?.addSheet;
    const p = neu?.properties || {};
    return art.length === 1 && art[0] === 'addSheet' && Object.keys(neu || {}).every((k) => k === 'properties')
      && istBlatt(p.title, einrichtungsBlaetter) && Object.keys(p).every((k) => ['title', 'gridProperties'].includes(k))
      && Object.keys(p.gridProperties || {}).every((k) => k === 'frozenRowCount');
  });
}

/** Einrichtung (V13): Zeile 1 eines Schema-Blatts schreiben – nur RAW und nur genau die Spaltennamen des Schemas */
function kopfzeileErlaubt(method, u, path, body) {
  const m = path.match(/^\/v4\/spreadsheets\/([^/:]+)\/values\/(.+)$/);
  if (!m || method !== 'PUT' || !einrichtungsZiel(m[1]) || u.searchParams.get('valueInputOption') !== 'RAW') return false;
  const k = m[2].match(/^'?([^'!]+)'?!A1:([A-Z]{1,2})1$/);
  if (!k || !istBlatt(k[1], einrichtungsBlaetter)) return false;
  const soll = spaltenVon(k[1]);
  const werte = body?.values;
  return k[2] === spaltenBuchstabe(soll.length) && Array.isArray(werte) && werte.length === 1
    && JSON.stringify(werte[0]) === JSON.stringify(soll);
}

function tabelleErlaubt(method, u, path, body) {
  // /v4/spreadsheets/<id>/values:batchUpdate  oder  /v4/spreadsheets/<id>/values/<Bereich>[:append]
  const m = path.match(/^\/v4\/spreadsheets\/([^/:]+)\/values(?:(:batchUpdate)|\/(.+?)(:append)?)$/);
  const liste = m ? blaetterDerTabelle(m[1]) : null;
  if (!liste) return false;
  const q = u.searchParams;
  if (m[4]) {
    // neue Zeilen anhängen – auch im „Verlauf“
    return method === 'POST' && istBlatt(blattAus(m[3]), liste) &&
      q.get('valueInputOption') === 'RAW' && q.get('insertDataOption') === 'INSERT_ROWS';
  }
  if (m[3]) {
    // genau eine Zeile überschreiben
    const z = eineZeile(m[3]);
    return method === 'PUT' && !!z && ueberschreibbar(z.blatt, liste) && q.get('valueInputOption') === 'RAW';
  }
  // mehrere einzelne Zeilen gebündelt
  const data = body?.data;
  return method === 'POST' && body?.valueInputOption === 'RAW' && Array.isArray(data) && data.length > 0 &&
    data.every((d) => {
      const z = eineZeile(d?.range);
      return !!z && ueberschreibbar(z.blatt, liste);
    });
}

/**
 * Protokoll-Dokument (V16): Text einfügen (nie löschen), als Text oder Überschrift formatieren, und eigene benannte
 * Bereiche („fbv:…“) anlegen, löschen und neu füllen. Nur im Haupttext (kein segmentId), nur die Felder, die die App
 * setzt. Ein Bereich, der in derselben Anfrage erst entsteht, darf nicht gleich ersetzt werden – so lässt sich kein
 * fremder Text „einfangen“ und überschreiben.
 */
const nurSchluessel = (o, erlaubt) => !!o && typeof o === 'object' && Object.keys(o).every((k) => erlaubt.includes(k));
const eigenerBereich = (n) => typeof n === 'string' && /^fbv:[\w-]+:[a-z]+$/.test(n);
const spanne = (r) => nurSchluessel(r, ['startIndex', 'endIndex']) && Number.isInteger(r.startIndex) && Number.isInteger(r.endIndex) &&
  r.startIndex >= 1 && r.endIndex > r.startIndex;
const STILE = ['NORMAL_TEXT', 'HEADING_2', 'HEADING_3'];
const SCHRIFT = ['bold', 'italic', 'underline', 'strikethrough'];
const DOK_ANFRAGEN = {
  insertText: (x) => nurSchluessel(x, ['text', 'location']) && typeof x.text === 'string' && x.text.length > 0 &&
    nurSchluessel(x.location, ['index']) && Number.isInteger(x.location.index) && x.location.index >= 1,
  updateParagraphStyle: (x) => nurSchluessel(x, ['range', 'paragraphStyle', 'fields']) && spanne(x.range) && x.fields === 'namedStyleType' &&
    nurSchluessel(x.paragraphStyle, ['namedStyleType']) && STILE.includes(x.paragraphStyle.namedStyleType),
  updateTextStyle: (x) => nurSchluessel(x, ['range', 'textStyle', 'fields']) && spanne(x.range) && typeof x.fields === 'string' &&
    x.fields.split(',').every((f) => SCHRIFT.includes(f)) && nurSchluessel(x.textStyle, SCHRIFT) &&
    Object.values(x.textStyle).every((v) => typeof v === 'boolean'),
  deleteParagraphBullets: (x) => nurSchluessel(x, ['range']) && spanne(x.range),
  createNamedRange: (x) => nurSchluessel(x, ['name', 'range']) && eigenerBereich(x.name) && spanne(x.range),
  deleteNamedRange: (x) => nurSchluessel(x, ['name']) && eigenerBereich(x.name),
  replaceNamedRangeContent: (x) => nurSchluessel(x, ['namedRangeName', 'text']) && eigenerBereich(x.namedRangeName) && typeof x.text === 'string',
};

function dokumentErlaubt(method, path, body) {
  const m = path.match(/^\/v1\/documents\/([^/:]+):batchUpdate$/);
  if (!m || method !== 'POST' || !ziele.protokollDoc || m[1] !== ziele.protokollDoc) return false;
  if (!nurSchluessel(body, ['requests', 'writeControl'])) return false;
  if (body.writeControl !== undefined && !nurSchluessel(body.writeControl, ['requiredRevisionId'])) return false;
  const anfragen = body.requests;
  if (!Array.isArray(anfragen) || !anfragen.length) return false;
  const neu = new Set();
  return anfragen.every((r) => {
    const art = Object.keys(r || {});
    if (art.length !== 1 || !Object.hasOwn(DOK_ANFRAGEN, art[0]) || !DOK_ANFRAGEN[art[0]](r[art[0]])) return false;
    const x = r[art[0]];
    if (art[0] === 'createNamedRange') neu.add(x.name);
    return art[0] !== 'replaceNamedRangeContent' || !neu.has(x.namedRangeName);
  });
}

function kalenderErlaubt(method, path, body) {
  const m = path.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/);
  if (!m) return false;
  if (m[1] === ziele.vorstandskalender) return m[2] ? ['PATCH', 'PUT', 'DELETE'].includes(method) : method === 'POST';
  // eigene Zu-/Absage: im eigenen Kalender nur die Teilnehmerliste
  const felder = Object.keys(body || {});
  return m[1] === 'primary' && !!m[2] && method === 'PATCH' &&
    felder.length === 1 && felder[0] === 'attendees' && Array.isArray(body.attendees);
}

export function assertWriteAllowed(method, url, body) {
  if (method === 'GET' || method === 'HEAD') return;
  const u = new URL(url);
  const path = decodeURIComponent(u.pathname);
  if (einrichtung > 0 && u.hostname === 'sheets.googleapis.com') {
    if (method === 'POST' && path === '/v4/spreadsheets') return;
    if (blaetterAnlegenErlaubt(method, path, body) || kopfzeileErlaubt(method, u, path, body)) return;
  }
  // Einrichtung (V16): ein neues, leeres Protokoll-Dokument anlegen – nur mit Titel
  if (einrichtung > 0 && u.hostname === 'docs.googleapis.com' && method === 'POST' && path === '/v1/documents'
    && Object.keys(body || {}).every((k) => k === 'title')) return;
  if (!ziele) throw new WriteBlockedError('Konfiguration noch nicht geladen.');

  if (u.hostname === 'sheets.googleapis.com') {
    if (tabelleErlaubt(method, u, path, body)) return;
    throw new WriteBlockedError('In „Vorstand-Daten“ und „Vorstand-Finanzen“ nur neue Zeilen ihrer eigenen Blätter anhängen oder einzelne Zeilen ändern; alle anderen Tabellen werden nur gelesen.');
  }
  if (path.startsWith('/calendar/v3/')) {
    if (kalenderErlaubt(method, path, body)) return;
    throw new WriteBlockedError('Termine werden nur im Vorstandskalender geändert, dazu die eigene Zu-/Absage.');
  }
  if (u.hostname === 'docs.googleapis.com') {
    if (dokumentErlaubt(method, path, body)) return;
    throw new WriteBlockedError('Ins Protokoll-Dokument schreibt die App nur ihre eigenen Abschnitte; andere Google-Dokumente ändert sie nicht.');
  }
  if (path.startsWith('/drive/v3/') || path.startsWith('/upload/drive/v3/')) {
    throw new WriteBlockedError('Google Drive wird in der Vorstands-App nur gelesen.');
  }
  throw new WriteBlockedError('Diese Änderung ist in der Vorstands-App nicht vorgesehen.');
}
