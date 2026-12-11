// Tabellen-Schicht der Vorstands-App (docs/ENTWICKLUNG.md, „Tabellen-Schicht“; Entscheidung V3)
// =============================================================================
// Behandelt die Blätter von „Vorstand-Daten“ wie Datensätze: lesen, anlegen, ändern, archivieren.
//   • Jede Zeile hat eine feste `id`; gelöscht wird nie, nur archiviert.
//   • Ändern mit optimistischer Sperre: Die Zeile wird vorher frisch gelesen. Hat jemand anderes
//     inzwischen gespeichert (anderes `geaendert`), gibt es einen KonfliktError statt stillem Überschreiben.
//   • Zeilen werden über ihre `id` gefunden und vor dem Schreiben geprüft – Sortieren in Google schadet nicht.
//   • Geschrieben wird immer roh (RAW) und nur genau eine Zeile – genau das, was der Wächter zulässt.
//   • Jede Änderung landet zusätzlich im Blatt „Verlauf“ (nur anhängen, nur geänderte Felder).
// Anfragen gehen über `anfrage(method, url, body)` → JSON. In der App ist das `api()` aus
// js/google/client.js, das jede ändernde Anfrage vorher durch den Wächter schickt; in der Demo und in den
// Tests der Google-Nachbau aus js/vorstand/nachbau.js, der ebenfalls jede Anfrage durch den Wächter schickt (V8).

import { BLAETTER, VERWALTUNG, istBlatt, spaltenVon, zeileZuDatensatz, datensatzZuZeile } from './schema.js';

const BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const MAX_ZELLE = 20000; // Google erlaubt 50 000 Zeichen je Zelle

export class KonfliktError extends Error {
  constructor(blatt, aktuell) {
    super(`${blatt}: Der Eintrag wurde inzwischen von ${aktuell.geaendertVon || 'jemand anderem'} geändert.`);
    this.name = 'KonfliktError';
    this.code = 'konflikt';
    this.aktuell = aktuell; // aktueller Stand zum Vergleichen in der Oberfläche
  }
}

/** Spaltenbuchstaben: 1 → A, 26 → Z, 27 → AA */
export function spalte(n) {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/** Kurze, eindeutige Kennung, z. B. „mbx2k1q-1x9a0c“ */
export function neueId() {
  const zufall = globalThis.crypto?.getRandomValues?.(new Uint32Array(1))[0] ?? Math.floor(Math.random() * 2 ** 32);
  return `${Date.now().toString(36)}-${zufall.toString(36)}`;
}

const kuerzen = (s) => (s.length > MAX_ZELLE ? `${s.slice(0, MAX_ZELLE - 1)}…` : s);

/** Nur fachliche Felder – Verwaltungsspalten setzt allein die Tabellen-Schicht */
const nurFachlich = (daten) =>
  Object.fromEntries(Object.entries(daten || {}).filter(([k]) => !VERWALTUNG.includes(k) && !k.startsWith('_')));

/** Geänderte Felder für den Verlauf (ohne den Zeitstempel der Änderung selbst) */
function unterschied(alt, neu) {
  const vorher = {};
  const nachher = {};
  for (const k of Object.keys(neu)) {
    if (k === 'geaendert' || k === 'geaendertVon') continue;
    if ((alt[k] ?? '') !== (neu[k] ?? '')) {
      vorher[k] = alt[k] ?? '';
      nachher[k] = neu[k] ?? '';
    }
  }
  return { vorher, nachher };
}

/** Fehlt ein Blatt, antwortet Google mit 400 „Unable to parse range: 'Zimmer'!…“ – das als klare Meldung weitergeben */
export function blattFehlt(e, blaetter = []) {
  const m = e?.status === 400 && String(e.message || '').match(/Unable to parse range:\s*'?((?:[^'!]|'')+)/i);
  if (!m) return e;
  const name = m[1].replace(/''/g, "'").trim();
  const blatt = blaetter.find((b) => b === name) || name;
  const kopf = istBlatt(blatt) ? ` mit der Kopfzeile ${spaltenVon(blatt).join(', ')}` : '';
  return Object.assign(new Error(`In der Tabelle fehlt das Blatt „${blatt}“${kopf}.`), { code: 'kopfzeile', blatt, fehlt: true });
}

export class Tabelle {
  /**
   * @param {object} o
   * @param {(method: string, url: string, body?: object) => Promise<object>} o.anfrage
   * @param {string} o.tabellenId  Drive-ID von „Vorstand-Daten“
   * @param {string} o.wer         E-Mail des angemeldeten Kontos
   * @param {() => string} [o.jetzt]  Zeitstempel (ISO)
   * @param {() => string} [o.id]     neue Kennung
   */
  constructor({ anfrage, tabellenId, wer, jetzt = () => new Date().toISOString(), id = neueId }) {
    Object.assign(this, { anfrage, tabellenId, wer, jetzt, id });
    this.geprueft = new Set();
  }

  url(bereich, zusatz = '', query = null) {
    const q = query ? `?${new URLSearchParams(query)}` : '';
    return `${BASE}/${encodeURIComponent(this.tabellenId)}/values/${encodeURIComponent(bereich)}${zusatz}${q}`;
  }

  /** „'Aufgaben'!A5:O5“; mit `bis = null` bis zum Ende des Blatts */
  bereich(blatt, von, bis = von) {
    return `'${blatt}'!A${von}:${spalte(spaltenVon(blatt).length)}${bis ?? ''}`;
  }

  /** Kopfzeile gegen das Schema prüfen – sonst landeten Werte in falschen Spalten */
  kopfVergleichen(blatt, ist = []) {
    const soll = spaltenVon(blatt);
    if (soll.some((k, i) => String(ist[i] ?? '').trim() !== k)) {
      throw Object.assign(new Error(`Blatt „${blatt}“: Die Kopfzeile passt nicht zum Schema (erwartet: ${soll.join(', ')}).`), { code: 'kopfzeile', blatt });
    }
    this.geprueft.add(blatt);
  }

  /** Kopfzeile einmal je Blatt prüfen */
  async kopfPruefen(blatt) {
    if (this.geprueft.has(blatt)) return;
    const r = await this.anfrage('GET', this.url(`'${blatt}'!1:1`)).catch((e) => { throw blattFehlt(e, [blatt]); });
    this.kopfVergleichen(blatt, r.values?.[0]);
  }

  /** Alle Datensätze eines Blatts, archivierte nur auf Wunsch. `_zeile` ist ein Hinweis für schnelleres Ändern. */
  async liste(blatt, { mitArchiv = false } = {}) {
    await this.kopfPruefen(blatt);
    const r = await this.anfrage('GET', this.url(this.bereich(blatt, 2, null)));
    return (r.values || [])
      .map((z, i) => ({ ...zeileZuDatensatz(blatt, z), _zeile: i + 2 }))
      .filter((d) => d.id && (mitArchiv || !d.archiviert));
  }

  /**
   * Mehrere Blätter mit einer einzigen Anfrage (values:batchGet): { Blatt: [Datensätze] }.
   * Fehlt ein Blatt (eine Tabelle aus einer älteren App-Version), laden die übrigen trotzdem; das fehlende
   * kommt leer zurück und steht in `_fehlend` – die Einrichtung ergänzt es (V13). Schreiben dorthin scheitert
   * mit einer klaren Meldung. `kopfAuch`: von diesen Blättern nur die Kopfzeile lesen (etwa „Verlauf“), damit ein
   * fehlendes Blatt schon beim Laden auffällt und nicht erst beim Speichern.
   */
  async mehrere(blaetter, { mitArchiv = false, kopfAuch = [] } = {}) {
    const alle = [...blaetter, ...kopfAuch.filter((b) => !blaetter.includes(b))];
    const bereich = (b) => (blaetter.includes(b) ? `'${b}'!A1:${spalte(spaltenVon(b).length)}` : `'${b}'!1:1`);
    const holen = (liste) => {
      const q = liste.map((b) => `ranges=${encodeURIComponent(bereich(b))}`).join('&');
      return this.anfrage('GET', `${BASE}/${encodeURIComponent(this.tabellenId)}/values:batchGet?${q}`);
    };
    let vorhanden = alle;
    let r;
    try {
      r = await holen(vorhanden);
    } catch (e) {
      const fehler = blattFehlt(e, alle);
      if (fehler.code !== 'kopfzeile') throw fehler;
      const meta = await this.anfrage('GET', `${BASE}/${encodeURIComponent(this.tabellenId)}?fields=${encodeURIComponent('sheets.properties.title')}`);
      const titel = new Set((meta.sheets || []).map((s) => s.properties?.title));
      vorhanden = alle.filter((b) => titel.has(b));
      if (vorhanden.length === alle.length) throw fehler;
      r = vorhanden.length ? await holen(vorhanden) : { valueRanges: [] };
    }
    const out = {};
    vorhanden.forEach((blatt, i) => {
      const werte = r.valueRanges?.[i]?.values || [];
      if (!blaetter.includes(blatt)) {
        // nur Kopfzeile: passt sie, ist das Blatt für das Schreiben schon geprüft; sonst meldet es sich beim Speichern
        try { this.kopfVergleichen(blatt, werte[0]); } catch { /* beim Speichern */ }
        return;
      }
      this.kopfVergleichen(blatt, werte[0]);
      out[blatt] = werte.slice(1)
        .map((z, j) => ({ ...zeileZuDatensatz(blatt, z), _zeile: j + 2 }))
        .filter((d) => d.id && (mitArchiv || !d.archiviert));
    });
    const fehlend = alle.filter((b) => !vorhanden.includes(b));
    for (const b of fehlend) if (blaetter.includes(b)) out[b] = [];
    if (fehlend.length) out._fehlend = fehlend;
    return out;
  }

  /** Neuen Datensatz anhängen; gibt ihn mit `id` und Stand (`geaendert`) zurück */
  async anlegen(blatt, daten) {
    this.nurDatensaetze(blatt);
    await this.kopfPruefen(blatt);
    await this.kopfPruefen('Verlauf'); // vorher: sonst stünde die Zeile schon da und ein zweiter Versuch legte sie doppelt an
    const fach = nurFachlich(daten);
    const t = this.jetzt();
    const d = { ...fach, id: this.id(), erstellt: t, erstelltVon: this.wer, geaendert: t, geaendertVon: this.wer, archiviert: '' };
    const zeile = datensatzZuZeile(blatt, d); // prüft Pflichtfelder und Wertelisten, bevor etwas geschrieben wird
    const r = await this.anhaengen(blatt, zeile);
    await this.verlauf(blatt, d.id, 'angelegt', {}, fach);
    const nr = Number(String(r?.updates?.updatedRange || '').match(/!A(\d+)/)?.[1]) || undefined;
    return { ...zeileZuDatensatz(blatt, zeile), _zeile: nr };
  }

  /** Felder ändern. `stand` ist `geaendert` des Datensatzes, den man bearbeitet hat (Pflicht); `zeile` ein Hinweis. */
  aendern(blatt, id, aenderungen, { stand, zeile } = {}) {
    return this.schreiben(blatt, id, nurFachlich(aenderungen), { stand, zeile, aktion: 'geändert' });
  }

  /** Archivieren statt löschen */
  archivieren(blatt, id, { stand, zeile } = {}) {
    return this.schreiben(blatt, id, { archiviert: this.jetzt() }, { stand, zeile, aktion: 'archiviert' });
  }

  async schreiben(blatt, id, felder, { stand, zeile, aktion }) {
    this.nurDatensaetze(blatt);
    if (stand === undefined) throw new Error('Ändern braucht den Stand („geaendert“) des bearbeiteten Datensatzes.');
    await this.kopfPruefen(blatt);
    await this.kopfPruefen('Verlauf');
    const { _zeile: nr, ...alt } = await this.aktuell(blatt, id, zeile);
    if (alt.geaendert !== stand) throw new KonfliktError(blatt, alt);
    const neu = { ...alt, ...felder, geaendert: this.jetzt(), geaendertVon: this.wer };
    const werte = datensatzZuZeile(blatt, neu);
    await this.anfrage('PUT', this.url(this.bereich(blatt, nr), '', { valueInputOption: 'RAW' }), { values: [werte] });
    const { vorher, nachher } = unterschied(alt, neu);
    await this.verlauf(blatt, id, aktion, vorher, nachher);
    return { ...zeileZuDatensatz(blatt, werte), _zeile: nr };
  }

  /** Frisch gelesene Zeile zum Datensatz `id`; `zeile` ist nur ein Hinweis und wird geprüft */
  async aktuell(blatt, id, zeile) {
    for (let versuch = 0; versuch < 2; versuch++) {
      const nr = versuch === 0 && zeile ? zeile : await this.zeileVon(blatt, id);
      const r = await this.anfrage('GET', this.url(this.bereich(blatt, nr)));
      const d = zeileZuDatensatz(blatt, r.values?.[0]);
      if (d.id === id) return { ...d, _zeile: nr };
    }
    throw new Error(`${blatt}: Eintrag ${id} nicht gefunden.`);
  }

  async zeileVon(blatt, id) {
    const r = await this.anfrage('GET', this.url(`'${blatt}'!A2:A`));
    const i = (r.values || []).findIndex((z) => z[0] === id);
    if (i < 0) throw new Error(`${blatt}: Eintrag ${id} nicht gefunden.`);
    return i + 2;
  }

  anhaengen(blatt, zeile) {
    const query = { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' };
    return this.anfrage('POST', this.url(`'${blatt}'!A1`, ':append', query), { values: [zeile] });
  }

  async verlauf(blatt, id, aktion, vorher, nachher) {
    await this.kopfPruefen('Verlauf');
    const json = (o) => (Object.keys(o).length ? kuerzen(JSON.stringify(o)) : '');
    const eintrag = { wann: this.jetzt(), wer: this.wer, blatt, datensatz: id, aktion, vorher: json(vorher), nachher: json(nachher) };
    await this.anhaengen('Verlauf', datensatzZuZeile('Verlauf', eintrag));
  }

  nurDatensaetze(blatt) {
    if (!istBlatt(blatt)) throw new Error(`Unbekanntes Blatt: ${blatt}`);
    if (BLAETTER[blatt].ohneVerwaltung) throw new Error(`„${blatt}“ schreibt nur die Tabellen-Schicht selbst.`);
  }
}
