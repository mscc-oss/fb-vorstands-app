// Nachbau der Sheets-API (values) für die Tests der Tabellen-Schicht.
// Jede Anfrage läuft zuerst durch den Wächter – wie in der App vor dem Absenden.
// Blockierte Anfragen landen in `blockiert` und erreichen die Daten nie.
import { assertWriteAllowed } from '../js/vorstand/waechter.js';

/** „'Aufgaben'!A2:O“ → { blatt, nurA, von, bis } (Zeilen 1-basiert, bis = Infinity für „bis zum Ende“) */
function bereichLesen(b) {
  const m = b.match(/^'?([^'!]+)'?!([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$/);
  if (!m) throw new Error(`Nachbau: Bereich „${b}“ nicht verstanden`);
  const [, blatt, s1, z1, s2, z2] = m;
  const von = z1 ? Number(z1) : 1;
  const bis = z2 ? Number(z2) : s2 === undefined ? von : Infinity;
  return { blatt, nurA: s1 === 'A' && s2 === 'A', von, bis };
}

/** @param {Record<string, Record<string, string[][]>>} tabellen  Tabellen-ID → Blatt → Zeilen (Zeile 1 = Kopf) */
export function sheetsNachbau(tabellen) {
  const blockiert = [];

  async function anfrage(method, url, body) {
    try {
      assertWriteAllowed(method, url, body);
    } catch (e) {
      blockiert.push(`${method} ${decodeURIComponent(new URL(url).pathname)}`);
      throw e;
    }
    const u = new URL(url);
    const m = decodeURIComponent(u.pathname).match(/^\/v4\/spreadsheets\/([^/:]+)\/values\/(.+?)(:append)?$/);
    if (!m || !tabellen[m[1]]) throw new Error(`Nachbau: ${method} ${u.pathname} unbekannt`);
    const { blatt, nurA, von, bis } = bereichLesen(m[2]);
    const daten = tabellen[m[1]][blatt];
    if (!daten) throw new Error(`Nachbau: Blatt „${blatt}“ fehlt`);

    if (method === 'GET') {
      const zeilen = daten.slice(von - 1, bis === Infinity ? undefined : bis).map((z) => (nurA ? [z[0] ?? ''] : [...z]));
      while (zeilen.length && !zeilen.at(-1).some((c) => c !== '')) zeilen.pop(); // wie Google: leere Zeilen am Ende fehlen
      return { values: zeilen };
    }
    if (method === 'POST' && m[3]) {
      const erste = daten.length + 1;
      daten.push(...body.values.map((z) => [...z]));
      return { updates: { updatedRange: `'${blatt}'!A${erste}:A${erste + body.values.length - 1}` } };
    }
    if (method === 'PUT') {
      daten[von - 1] = [...body.values[0]];
      return {};
    }
    throw new Error(`Nachbau: ${method} ${u.pathname} nicht nachgebaut`);
  }

  return { anfrage, blockiert };
}
