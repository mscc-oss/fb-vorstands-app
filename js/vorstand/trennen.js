// Finanzen von „Vorstand-Daten“ trennen (V30) – einmal, in der Einrichtung, auf Klick eines Admins
// ================================================================================================
// Wer eine Google-Tabelle öffnen darf, sieht alles darin – auch ihren Versionsverlauf. Gelöschte Blätter blieben dort
// lesbar. Darum räumt die App „Vorstand-Daten“ nicht auf, sondern legt zwei NEUE Tabellen an und füllt sie gleich beim
// Anlegen: eine ohne Finanzen (für alle mit Zugang zur App) und „Vorstand-Finanzen“ (nur für Berechtigte). Die bisherige
// Tabelle liest sie nur; sie bleibt unverändert als Sicherung. Kennungen, Stände und Verlauf kommen vollständig mit.

import { BLAETTER, blaetterIn, istFinanzblatt, spaltenVon } from './schema.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const enc = encodeURIComponent;
export const TITEL_DATEN = 'Vorstand-Daten (ohne Finanzen)';
export const TITEL_FINANZEN = 'Vorstand-Finanzen';

const eingabe = (text) => Object.assign(new Error(text), { code: 'eingabe' });
const BLATT_SPALTE = BLAETTER.Verlauf.spalten.indexOf('blatt');
const istFinanzEintrag = (zeile) => istFinanzblatt(String(zeile[BLATT_SPALTE] ?? '').trim());

/** Neue Tabelle als Anfrage: je Blatt die Kopfzeile (fett) und seine Zeilen – alles als Text, nie als Formel */
export function tabelleAlsAnfrage(titel, blaetter) {
  return {
    properties: { title: titel, locale: 'de_DE', timeZone: 'Europe/Berlin' },
    sheets: Object.entries(blaetter).map(([title, zeilen], index) => ({
      properties: {
        title, index,
        gridProperties: { frozenRowCount: 1, rowCount: Math.max(1000, zeilen.length + 200), columnCount: Math.max(26, ...zeilen.map((z) => z.length)) },
      },
      data: [{
        startRow: 0, startColumn: 0,
        rowData: zeilen.map((z, i) => ({
          values: z.map((v) => ({
            ...(String(v ?? '') === '' ? {} : { userEnteredValue: { stringValue: String(v) } }),
            ...(i === 0 ? { userEnteredFormat: { textFormat: { bold: true } } } : {}),
          })),
        })),
      }],
    })),
  };
}

/** Kopfzeile prüfen und auf den Stand des Schemas bringen; eigene Spalten dahinter bleiben */
function mitKopf(blatt, zeilen = []) {
  const soll = spaltenVon(blatt);
  const ist = (zeilen[0] || []).map((v) => String(v ?? '').trim());
  if (ist.some((k, i) => i < soll.length && k !== soll[i])) {
    throw eingabe(`Die Kopfzeile von „${blatt}“ passt nicht zum Aufbau der App – bitte zuerst in Google korrigieren. Es wurde nichts angelegt.`);
  }
  if (!ist.length && zeilen.length > 1) throw eingabe(`Im Blatt „${blatt}“ fehlt die Kopfzeile. Es wurde nichts angelegt.`);
  return [[...soll, ...ist.slice(soll.length)], ...zeilen.slice(1)];
}

const lesen = async (anfrage, id, blaetter) => {
  if (!blaetter.length) return {};
  const q = blaetter.map((b) => `ranges=${enc(`'${b}'`)}`).join('&');
  const r = await anfrage('GET', `${SHEETS}/${enc(id)}/values:batchGet?${q}`);
  return Object.fromEntries(blaetter.map((b, i) => [b, r.valueRanges?.[i]?.values || []]));
};

const blattTitel = async (anfrage, id) => {
  const meta = await anfrage('GET', `${SHEETS}/${enc(id)}?fields=${enc('sheets.properties.title')}`);
  return (meta.sheets || []).map((s) => s.properties?.title).filter(Boolean);
};

/** Google lässt leere Zellen am Ende weg – zum Vergleichen beide Seiten gleich kürzen */
const vergleichbar = (zeilen) => JSON.stringify(zeilen.map((z) => {
  const r = z.map((v) => String(v ?? ''));
  while (r.length && r.at(-1) === '') r.pop();
  return r;
}));

/**
 * Was an Finanzen steht noch in „Vorstand-Daten“? { blaetter: ['Kontoauszuege', …], verlauf: Zahl der Einträge } – leere
 * Blätter zählen nicht, dort steht nichts.
 */
export async function finanzReste(anfrage, id, titel = null) {
  const da = titel || await blattTitel(anfrage, id);
  const blaetter = [...blaetterIn('finanzen')].filter((b) => da.includes(b));
  if (!blaetter.length) return { blaetter: [], verlauf: 0 };
  const q = blaetter.map((b) => `ranges=${enc(`'${b}'!A2:${b === 'Verlauf' ? 'C' : 'A'}`)}`).join('&');
  const r = await anfrage('GET', `${SHEETS}/${enc(id)}/values:batchGet?${q}`);
  const werte = (b) => r.valueRanges?.[blaetter.indexOf(b)]?.values || [];
  return {
    blaetter: blaetter.filter((b) => b !== 'Verlauf' && werte(b).length > 0),
    verlauf: blaetter.includes('Verlauf') ? werte('Verlauf').filter(istFinanzEintrag).length : 0,
  };
}

/**
 * Trennen. Liefert { finanzen: { id, url, zeilen }, daten: { id, url, zeilen } | null, weitere: [Blätter, die nicht zur App
 * gehören und in der alten Tabelle bleiben] }. `daten` ist null, wenn „Vorstand-Daten“ gar keine Finanzen enthält – dann
 * genügt die neue Finanztabelle. Nach dem Anlegen liest die App beide zurück und vergleicht jede Zeile.
 * Aufrufen innerhalb von `inEinrichtung` (Wächter: neue Tabelle).
 */
export async function finanzenTrennen(anfrage, id) {
  if (!id) throw eingabe('Bitte zuerst „Vorstand-Daten“ eintragen oder neu anlegen.');
  const titel = await blattTitel(anfrage, id);
  const reste = await finanzReste(anfrage, id, titel);
  const nurFinanzen = !reste.blaetter.length && !reste.verlauf;
  const daten = {};
  const finanzen = {};
  if (nurFinanzen) for (const b of blaetterIn('finanzen')) finanzen[b] = mitKopf(b);
  else {
    const eigene = Object.keys(BLAETTER).filter((b) => titel.includes(b));
    const alt = await lesen(anfrage, id, eigene);
    const verlauf = mitKopf('Verlauf', alt.Verlauf);
    for (const b of blaetterIn('daten')) {
      daten[b] = b === 'Verlauf' ? [verlauf[0], ...verlauf.slice(1).filter((z) => !istFinanzEintrag(z))] : mitKopf(b, alt[b]);
    }
    for (const b of blaetterIn('finanzen')) {
      finanzen[b] = b === 'Verlauf' ? [verlauf[0], ...verlauf.slice(1).filter(istFinanzEintrag)] : mitKopf(b, alt[b]);
    }
  }

  const anlegen = async (name, blaetter) => {
    const r = await anfrage('POST', SHEETS, tabelleAlsAnfrage(name, blaetter));
    const da = await lesen(anfrage, r.spreadsheetId, Object.keys(blaetter));
    const falsch = Object.keys(blaetter).filter((b) => vergleichbar(da[b]) !== vergleichbar(blaetter[b]));
    if (falsch.length) {
      throw eingabe(`„${name}“ ist angelegt, aber nicht vollständig (${falsch.join(', ')}). Bitte lösche sie in Google Drive und versuche es noch einmal – eure bisherige Tabelle ist unverändert.`);
    }
    return { id: r.spreadsheetId, url: r.spreadsheetUrl || '', zeilen: Object.values(blaetter).reduce((n, z) => n + z.length - 1, 0) };
  };
  const f = await anlegen(TITEL_FINANZEN, finanzen);
  const d = nurFinanzen ? null : await anlegen(TITEL_DATEN, daten);
  return { finanzen: f, daten: d, weitere: nurFinanzen ? [] : titel.filter((b) => !Object.hasOwn(BLAETTER, b)) };
}
