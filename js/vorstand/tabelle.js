// Tabellen-Schicht der Vorstands-App (docs/ENTWICKLUNG.md, „Tabellen-Schicht“; Entscheidung V3)
// =============================================================================
// Behandelt die Blätter von „Vorstand-Daten“ wie Datensätze: lesen, anlegen, ändern, archivieren.
//   • Jede Zeile hat eine feste `id`; gelöscht wird nie, nur archiviert.
//   • Ändern mit optimistischer Sperre: Die Zeile wird vorher frisch gelesen. Hat jemand anderes
//     inzwischen gespeichert (anderes `geaendert`), gibt es einen KonfliktError statt stillem Überschreiben.
//   • Zeilen werden über ihre `id` gefunden und vor dem Schreiben geprüft – Sortieren in Google schadet nicht.
//   • Geschrieben wird immer roh (RAW) und nur genau eine Zeile – genau das, was der Wächter zulässt.
//   • Jede Änderung landet zusätzlich im Blatt „Verlauf“ (nur anhängen, nur geänderte Felder).
//   • Mehreres auf einmal (V15): `anlegenMehrere` hängt alle Zeilen eines Blatts mit einer Anfrage an,
//     `aendernMehrere` schreibt einzelne ganze Zeilen auch über Blätter hinweg gebündelt – nach einer Prüfung
//     aller Stände vorab (alles oder nichts).
//   • Mehrere Schritte, ein Verlauf (V18): Wer `{ verlauf }` mitgibt (eine Liste, etwa aus `mitVerlauf`), sammelt die
//     Einträge dort; sie gehen am Ende mit einer einzigen Anfrage hinaus statt nach jedem Schritt.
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
   * @param {string} o.tabellenId  Drive-ID von „Vorstand-Daten“ oder „Vorstand-Finanzen“
   * @param {string} o.wer         E-Mail des angemeldeten Kontos
   * @param {string[]} [o.blaetter] Blätter dieser Tabelle (V30) – nur in sie wird geschrieben; lesen geht jedes Schema-Blatt
   * @param {() => string} [o.jetzt]  Zeitstempel (ISO)
   * @param {() => string} [o.id]     neue Kennung
   */
  constructor({ anfrage, tabellenId, wer, blaetter = Object.keys(BLAETTER), jetzt = () => new Date().toISOString(), id = neueId }) {
    Object.assign(this, { anfrage, tabellenId, wer, blaetter, jetzt, id });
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

  /**
   * Kopfzeile aus einer älteren Version (V13): Alle vorhandenen Spalten stimmen, nur hinten fehlen neue. Lesen geht dann
   * (die neuen Felder bleiben leer); geschrieben wird erst nach „Tabelle ergänzen“ – `kopfPruefen` lehnt es bis dahin ab.
   */
  kopfAelter(blatt, ist = []) {
    const soll = spaltenVon(blatt);
    return ist.length > 0 && ist.length < soll.length && ist.every((k, i) => String(k ?? '').trim() === soll[i]);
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
   * fehlendes Blatt schon beim Laden auffällt und nicht erst beim Speichern. Fehlen einem Blatt nur hinten neue Spalten
   * (Kopfzeile einer älteren Version), wird es trotzdem gelesen und in `_kurz` genannt.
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
    const kurz = [];
    vorhanden.forEach((blatt, i) => {
      const werte = r.valueRanges?.[i]?.values || [];
      if (!blaetter.includes(blatt)) {
        // nur Kopfzeile: passt sie, ist das Blatt für das Schreiben schon geprüft; sonst meldet es sich beim Speichern
        try { this.kopfVergleichen(blatt, werte[0]); } catch { /* beim Speichern */ }
        return;
      }
      // ältere Kopfzeile (hinten fehlen neue Spalten): lesen ja, nicht als geprüft merken – Speichern meldet es klar
      if (this.kopfAelter(blatt, werte[0])) kurz.push(blatt);
      else this.kopfVergleichen(blatt, werte[0]);
      out[blatt] = werte.slice(1)
        .map((z, j) => ({ ...zeileZuDatensatz(blatt, z), _zeile: j + 2 }))
        .filter((d) => d.id && (mitArchiv || !d.archiviert));
    });
    const fehlend = alle.filter((b) => !vorhanden.includes(b));
    for (const b of fehlend) if (blaetter.includes(b)) out[b] = [];
    if (fehlend.length) out._fehlend = fehlend;
    if (kurz.length) out._kurz = kurz;
    return out;
  }

  /**
   * Neuen Datensatz anhängen; gibt ihn mit `id` und Stand (`geaendert`) zurück. `id`: vorab vergebene Kennung (etwa
   * damit ein Kalendertermin gleich den Weg zur Sitzung kennt); `verlauf`: Sammelliste für den Verlauf (V18).
   */
  async anlegen(blatt, daten, { id = '', verlauf = null } = {}) {
    this.nurDatensaetze(blatt);
    await this.kopfPruefen(blatt);
    await this.kopfPruefen('Verlauf'); // vorher: sonst stünde die Zeile schon da und ein zweiter Versuch legte sie doppelt an
    const { fach, d, zeile } = this.entwurf(blatt, daten, this.jetzt(), String(id || '') || this.id());
    const r = await this.anhaengen(blatt, zeile);
    await this.notieren([{ blatt, id: d.id, aktion: 'angelegt', vorher: {}, nachher: fach }], verlauf);
    const nr = Number(String(r?.updates?.updatedRange || '').match(/!A(\d+)/)?.[1]) || undefined;
    return { ...zeileZuDatensatz(blatt, zeile), _zeile: nr };
  }

  /** Neuer Datensatz samt Verwaltungsspalten; prüft Pflichtfelder und Wertelisten (wirft), bevor etwas geschrieben wird */
  entwurf(blatt, daten, t, id) {
    const fach = nurFachlich(daten);
    const d = { ...fach, id, erstellt: t, erstelltVon: this.wer, geaendert: t, geaendertVon: this.wer, archiviert: '' };
    return { fach, d, zeile: datensatzZuZeile(blatt, d) };
  }

  /** Nur prüfen, ob sich die Datensätze so anlegen ließen (wirft wie anlegen) – vor Schritten, die sonst zurückzunehmen wären */
  pruefen(blatt, liste) {
    this.nurDatensaetze(blatt);
    for (const daten of liste) this.entwurf(blatt, daten, '2000-01-01T00:00:00.000Z', 'pruefen');
  }

  /** Felder ändern. `stand` ist `geaendert` des Datensatzes, den man bearbeitet hat (Pflicht); `zeile` ein Hinweis. */
  aendern(blatt, id, aenderungen, { stand, zeile, verlauf } = {}) {
    return this.schreiben(blatt, id, nurFachlich(aenderungen), { stand, zeile, verlauf, aktion: 'geändert' });
  }

  /** Archivieren statt löschen */
  archivieren(blatt, id, { stand, zeile, verlauf } = {}) {
    return this.schreiben(blatt, id, { archiviert: this.jetzt() }, { stand, zeile, verlauf, aktion: 'archiviert' });
  }

  async schreiben(blatt, id, felder, { stand, zeile, aktion, verlauf = null }) {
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
    await this.notieren([{ blatt, id, aktion, vorher, nachher }], verlauf);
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
    return this.anhaengenMehrere(blatt, [zeile]);
  }

  anhaengenMehrere(blatt, zeilen) {
    if (!this.blaetter.includes(blatt)) throw new Error(`„${blatt}“ liegt nicht in dieser Tabelle.`);
    const query = { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' };
    return this.anfrage('POST', this.url(`'${blatt}'!A1`, ':append', query), { values: zeilen });
  }

  async verlauf(blatt, id, aktion, vorher, nachher) {
    await this.verlaufMehrere([{ blatt, id, aktion, vorher, nachher }]);
  }

  /** Mehrere Einträge im „Verlauf“ mit einer Anfrage: [{ blatt, id, aktion, vorher, nachher, wann? }] */
  async verlaufMehrere(eintraege) {
    if (!eintraege?.length) return;
    await this.kopfPruefen('Verlauf');
    const json = (o) => (o && Object.keys(o).length ? kuerzen(JSON.stringify(o)) : '');
    const wann = this.jetzt();
    await this.anhaengenMehrere('Verlauf', eintraege.map((e) => datensatzZuZeile('Verlauf', {
      wann: e.wann || wann, wer: this.wer, blatt: e.blatt, datensatz: e.id, aktion: e.aktion, vorher: json(e.vorher), nachher: json(e.nachher),
    })));
  }

  /** Einträge für den Verlauf gleich anhängen – oder mit Zeitpunkt in `sammler` legen (V18) */
  async notieren(eintraege, sammler = null) {
    if (!eintraege.length) return;
    const wann = this.jetzt();
    if (sammler) sammler.push(...eintraege.map((e) => ({ ...e, wann })));
    else await this.verlaufMehrere(eintraege.map((e) => ({ ...e, wann })));
  }

  /**
   * Mehrere Schritte, ein Eintrag im Verlauf (V18): fn(verlauf) reicht `verlauf` an anlegen, anlegenMehrere, aendern …
   * weiter; die Einträge gehen am Ende mit einer einzigen Anfrage hinaus. Scheitert fn unterwegs, dann für alles, was bis
   * dahin geschrieben wurde – gemeldet wird der Fehler von fn.
   */
  async mitVerlauf(fn) {
    await this.kopfPruefen('Verlauf');
    const verlauf = [];
    try {
      return await fn(verlauf);
    } finally {
      await this.verlaufNachtragen(verlauf);
    }
  }

  /**
   * Gesammelte Einträge anhängen. Scheitert nur das, gilt das Speichern trotzdem (nur eine Warnung): Die Daten stehen
   * schon, und ein zweiter Versuch legte sonst alles doppelt an.
   */
  async verlaufNachtragen(verlauf) {
    try {
      await this.verlaufMehrere(verlauf);
    } catch (e) {
      console.warn('Verlauf nicht geschrieben', e);
    }
  }

  /**
   * Mehrere neue Datensätze in einem Blatt (V15): Alle werden geprüft, bevor etwas geschrieben wird; dann eine Anfrage
   * zum Anhängen und eine für den Verlauf. Gibt die Datensätze in derselben Reihenfolge zurück.
   */
  async anlegenMehrere(blatt, liste, { verlauf = null } = {}) {
    if (!liste?.length) return [];
    this.nurDatensaetze(blatt);
    await this.kopfPruefen(blatt);
    await this.kopfPruefen('Verlauf');
    const t = this.jetzt();
    const neu = liste.map((daten) => this.entwurf(blatt, daten, t, this.id()));
    const r = await this.anhaengenMehrere(blatt, neu.map((x) => x.zeile));
    await this.notieren(neu.map((x) => ({ blatt, id: x.d.id, aktion: 'angelegt', vorher: {}, nachher: x.fach })), verlauf);
    const start = Number(String(r?.updates?.updatedRange || '').match(/!A(\d+)/)?.[1]) || 0;
    return neu.map((x, i) => ({ ...zeileZuDatensatz(blatt, x.zeile), _zeile: start ? start + i : undefined }));
  }

  /**
   * Mehrere Datensätze ändern oder archivieren, auch über Blätter hinweg (V15). Alle Zeilen werden mit einer Anfrage
   * frisch gelesen; weicht auch nur ein Stand ab, wird nichts geschrieben, und der KonfliktError nennt in `konflikte`
   * alle betroffenen Einträge mit ihrem aktuellen Stand. Sonst eine Anfrage für alle Zeilen (values:batchUpdate, je
   * Eintrag genau eine ganze Zeile – wie der Wächter es zulässt) und eine für den Verlauf.
   * @param {{ blatt: string, id: string, felder?: object, stand: string, zeile?: number, archivieren?: boolean }[]} liste
   * @returns die geänderten Datensätze in derselben Reihenfolge
   */
  async aendernMehrere(liste, { verlauf = null } = {}) {
    if (!liste?.length) return [];
    const schluessel = new Set();
    for (const x of liste) {
      this.nurDatensaetze(x.blatt);
      if (x.stand === undefined) throw new Error('Ändern braucht den Stand („geaendert“) des bearbeiteten Datensatzes.');
      const k = `${x.blatt}|${x.id}`;
      if (schluessel.has(k)) throw new Error(`${x.blatt}: Eintrag ${x.id} steht doppelt in der Liste.`);
      schluessel.add(k);
    }
    for (const b of new Set(liste.map((x) => x.blatt))) await this.kopfPruefen(b);
    await this.kopfPruefen('Verlauf');
    const aktuell = await this.aktuellMehrere(liste);
    const konflikte = liste.map((x, i) => ({ x, alt: aktuell[i] })).filter(({ x, alt }) => alt.geaendert !== x.stand);
    if (konflikte.length) {
      const e = new KonfliktError(konflikte[0].x.blatt, konflikte[0].alt);
      e.konflikte = konflikte.map(({ x, alt }) => ({ blatt: x.blatt, id: x.id, aktuell: alt }));
      throw e;
    }
    const t = this.jetzt();
    const schreiben = liste.map((x, i) => {
      const { _zeile: nr, ...alt } = aktuell[i];
      const neu = { ...alt, ...(x.archivieren ? { archiviert: t } : nurFachlich(x.felder)), geaendert: t, geaendertVon: this.wer };
      return { x, nr, alt, neu, werte: datensatzZuZeile(x.blatt, neu) };
    });
    await this.anfrage('POST', `${BASE}/${encodeURIComponent(this.tabellenId)}/values:batchUpdate`, {
      valueInputOption: 'RAW',
      data: schreiben.map((s) => ({ range: this.bereich(s.x.blatt, s.nr), values: [s.werte] })),
    });
    await this.notieren(schreiben.map((s) => ({
      blatt: s.x.blatt, id: s.x.id, aktion: s.x.archivieren ? 'archiviert' : 'geändert', ...unterschied(s.alt, s.neu),
    })), verlauf);
    return schreiben.map((s) => ({ ...zeileZuDatensatz(s.x.blatt, s.werte), _zeile: s.nr }));
  }

  /** Frische Zeilen zu mehreren Einträgen, in derselben Reihenfolge; `zeile` ist nur ein Hinweis und wird geprüft */
  async aktuellMehrere(liste) {
    const lesen = async (stellen) => {
      if (!stellen.length) return [];
      const q = stellen.map((s) => `ranges=${encodeURIComponent(this.bereich(s.blatt, s.nr))}`).join('&');
      const r = await this.anfrage('GET', `${BASE}/${encodeURIComponent(this.tabellenId)}/values:batchGet?${q}`);
      return stellen.map((s, i) => zeileZuDatensatz(s.blatt, r.valueRanges?.[i]?.values?.[0]));
    };
    const out = new Array(liste.length);
    const mitHinweis = liste.map((x, i) => ({ ...x, i })).filter((x) => x.zeile);
    const gelesen = await lesen(mitHinweis.map((x) => ({ blatt: x.blatt, nr: x.zeile })));
    mitHinweis.forEach((x, k) => { if (gelesen[k].id === x.id) out[x.i] = { ...gelesen[k], _zeile: x.zeile }; });
    const rest = liste.map((x, i) => ({ ...x, i })).filter((x) => !out[x.i]);
    if (!rest.length) return out;
    // Hinweis fehlt oder stimmt nicht (etwa nach dem Sortieren in Google): über die Spalte „id“ finden
    const nr = new Map();
    for (const b of new Set(rest.map((x) => x.blatt))) {
      const r = await this.anfrage('GET', this.url(`'${b}'!A2:A`));
      const ids = (r.values || []).map((z) => z[0]);
      for (const x of rest.filter((y) => y.blatt === b)) {
        const j = ids.indexOf(x.id);
        if (j < 0) throw new Error(`${b}: Eintrag ${x.id} nicht gefunden.`);
        nr.set(x.i, j + 2);
      }
    }
    const zweite = await lesen(rest.map((x) => ({ blatt: x.blatt, nr: nr.get(x.i) })));
    rest.forEach((x, k) => { out[x.i] = { ...zweite[k], _zeile: nr.get(x.i) }; });
    return out;
  }

  nurDatensaetze(blatt) {
    if (!istBlatt(blatt)) throw new Error(`Unbekanntes Blatt: ${blatt}`);
    if (!this.blaetter.includes(blatt)) throw new Error(`„${blatt}“ liegt nicht in dieser Tabelle.`);
    if (BLAETTER[blatt].ohneVerwaltung) throw new Error(`„${blatt}“ schreibt nur die Tabellen-Schicht selbst.`);
  }
}
