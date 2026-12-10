// Wächter der Vorstands-App (docs/ENTWICKLUNG.md, „Wächter“; Entscheidung V4)
// ======================================================================
// Schreiben ist erlaubt – aber AUSSCHLIESSLICH in zwei Ziele:
//   • Tabelle „Vorstand-Daten“: nur Blätter aus dem Schema, nur Werte, immer roh (RAW);
//     neue Zeilen anhängen oder genau EINE Zeile ab Zeile 2 überschreiben; „Verlauf“ nur anhängen
//   • Vorstandskalender: Termine anlegen, ändern, löschen; dazu die eigene Zu-/Absage im eigenen Kalender
// Google Drive wird nur gelesen. Adressverzeichnis, Kassenbücher, Finanzübersicht und der Kalender
// der Verbindung bleiben IMMER nur lesbar – auch wenn sie versehentlich als Ziel eingetragen würden.
// Was nicht ausdrücklich erlaubt ist, wird blockiert, bevor es das Gerät verlässt.

import { BLAETTER, istBlatt } from './schema.js';

export class WriteBlockedError extends Error {
  constructor(message) {
    super(`Schreibschutz: ${message}`);
    this.name = 'WriteBlockedError';
    this.code = 'write_blocked';
    this.status = 403;
  }
}

let ziele = null; // { vorstandDaten, vorstandskalender }
let einrichtung = 0; // > 0, solange die Einrichtung eine neue Tabelle anlegt

/**
 * Nur in der Einrichtung und nur auf ausdrücklichen Klick eines Admins: eine NEUE Tabelle anlegen
 * („Vorstand-Daten“ mit allen Blättern und Kopfzeilen). Das ändert nichts Vorhandenes; alle anderen
 * Regeln gelten unverändert weiter.
 */
export async function inEinrichtung(fn) {
  einrichtung++;
  try {
    return await fn();
  } finally {
    einrichtung--;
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
  if (einrichtung > 0 && method === 'POST' && u.hostname === 'sheets.googleapis.com' && path === '/v4/spreadsheets') return;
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
