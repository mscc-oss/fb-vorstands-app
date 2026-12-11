// Wächter der Vorstands-App (docs/ENTWICKLUNG.md, „Wächter“; Entscheidung V4)
// ======================================================================
// Schreiben ist erlaubt – aber AUSSCHLIESSLICH in zwei Ziele:
//   • Tabelle „Vorstand-Daten“: nur Blätter aus dem Schema, nur Werte, immer roh (RAW);
//     neue Zeilen anhängen oder genau EINE Zeile ab Zeile 2 überschreiben; „Verlauf“ nur anhängen
//   • Vorstandskalender: Termine anlegen, ändern, löschen; dazu die eigene Zu-/Absage im eigenen Kalender
// Google Drive wird nur gelesen. Adressverzeichnis, Kassenbücher, Finanzübersicht und der Kalender
// der Verbindung bleiben IMMER nur lesbar – auch wenn sie versehentlich als Ziel eingetragen würden.
// Was nicht ausdrücklich erlaubt ist, wird blockiert, bevor es das Gerät verlässt.
// Nur in der Einrichtung, auf ausdrücklichen Klick eines Admins: eine neue Tabelle anlegen (V10) und in der
// eingetragenen Tabelle fehlende Blätter des Schemas samt Kopfzeile ergänzen (V13) – sonst nichts.

import { BLAETTER, istBlatt, spaltenVon } from './schema.js';

export class WriteBlockedError extends Error {
  constructor(message) {
    super(`Schreibschutz: ${message}`);
    this.name = 'WriteBlockedError';
    this.code = 'write_blocked';
    this.status = 403;
  }
}

let ziele = null; // { vorstandDaten, vorstandskalender }
let einrichtung = 0; // > 0, solange die Einrichtung auf Klick eines Admins arbeitet
let einrichtungsTabelle = null; // die Tabelle, die die Einrichtung gerade ergänzen darf

/**
 * Nur in der Einrichtung und nur auf ausdrücklichen Klick eines Admins:
 *  • eine NEUE Tabelle anlegen („Vorstand-Daten“ mit allen Blättern und Kopfzeilen, V10)
 *  • mit { tabelle: id }: in genau dieser Tabelle fehlende Blätter des Schemas anlegen und deren Kopfzeile
 *    schreiben – exakt wie im Schema (V13). Vorhandene Daten ändert das nicht.
 * Alle anderen Regeln gelten unverändert weiter.
 */
export async function inEinrichtung(fn, { tabelle = null } = {}) {
  einrichtung++;
  const vorher = einrichtungsTabelle;
  if (tabelle) einrichtungsTabelle = tabelle;
  try {
    return await fn();
  } finally {
    einrichtung--;
    einrichtungsTabelle = vorher;
  }
}

/**
 * Aus der geprüften Konfiguration setzen. Wirft – die App startet dann nicht –, wenn ein Ziel fehlt
 * oder eine Nur-lesen-Ressource als Ziel eingetragen ist.
 */
export function zieleSetzen(cfg) {
  zielePruefen(cfg);
  ziele = { vorstandDaten: cfg.vorstandDaten, vorstandskalender: cfg.vorstandskalender };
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
  for (const id of [cfg.vorstandDaten, cfg.vorstandskalender]) {
    if (nurLesen.has(id)) throw new Error(`Konfiguration: ${id} ist nur lesbar und darf kein Schreibziel sein.`);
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

const ueberschreibbar = (blatt) => istBlatt(blatt) && !BLAETTER[blatt].nurAnhaengen;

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
      && istBlatt(p.title) && Object.keys(p).every((k) => ['title', 'gridProperties'].includes(k))
      && Object.keys(p.gridProperties || {}).every((k) => k === 'frozenRowCount');
  });
}

/** Einrichtung (V13): Zeile 1 eines Schema-Blatts schreiben – nur RAW und nur genau die Spaltennamen des Schemas */
function kopfzeileErlaubt(method, u, path, body) {
  const m = path.match(/^\/v4\/spreadsheets\/([^/:]+)\/values\/(.+)$/);
  if (!m || method !== 'PUT' || !einrichtungsZiel(m[1]) || u.searchParams.get('valueInputOption') !== 'RAW') return false;
  const k = m[2].match(/^'?([^'!]+)'?!A1:([A-Z]{1,2})1$/);
  if (!k || !istBlatt(k[1])) return false;
  const soll = spaltenVon(k[1]);
  const werte = body?.values;
  return k[2] === spaltenBuchstabe(soll.length) && Array.isArray(werte) && werte.length === 1
    && JSON.stringify(werte[0]) === JSON.stringify(soll);
}

function tabelleErlaubt(method, u, path, body) {
  // /v4/spreadsheets/<id>/values:batchUpdate  oder  /v4/spreadsheets/<id>/values/<Bereich>[:append]
  const m = path.match(/^\/v4\/spreadsheets\/([^/:]+)\/values(?:(:batchUpdate)|\/(.+?)(:append)?)$/);
  if (!m || m[1] !== ziele.vorstandDaten) return false;
  const q = u.searchParams;
  if (m[4]) {
    // neue Zeilen anhängen – auch im „Verlauf“
    return method === 'POST' && istBlatt(blattAus(m[3])) &&
      q.get('valueInputOption') === 'RAW' && q.get('insertDataOption') === 'INSERT_ROWS';
  }
  if (m[3]) {
    // genau eine Zeile überschreiben
    const z = eineZeile(m[3]);
    return method === 'PUT' && !!z && ueberschreibbar(z.blatt) && q.get('valueInputOption') === 'RAW';
  }
  // mehrere einzelne Zeilen gebündelt
  const data = body?.data;
  return method === 'POST' && body?.valueInputOption === 'RAW' && Array.isArray(data) && data.length > 0 &&
    data.every((d) => {
      const z = eineZeile(d?.range);
      return !!z && ueberschreibbar(z.blatt);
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
  if (!ziele) throw new WriteBlockedError('Konfiguration noch nicht geladen.');

  if (u.hostname === 'sheets.googleapis.com') {
    if (tabelleErlaubt(method, u, path, body)) return;
    throw new WriteBlockedError('In „Vorstand-Daten“ nur neue Zeilen anhängen oder einzelne Zeilen ändern; alle anderen Tabellen werden nur gelesen.');
  }
  if (path.startsWith('/calendar/v3/')) {
    if (kalenderErlaubt(method, path, body)) return;
    throw new WriteBlockedError('Termine werden nur im Vorstandskalender geändert, dazu die eigene Zu-/Absage.');
  }
  if (path.startsWith('/drive/v3/') || path.startsWith('/upload/drive/v3/')) {
    throw new WriteBlockedError('Google Drive wird in der Vorstands-App nur gelesen.');
  }
  throw new WriteBlockedError('Diese Änderung ist in der Vorstands-App nicht vorgesehen.');
}
