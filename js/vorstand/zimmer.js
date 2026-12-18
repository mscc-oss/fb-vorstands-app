// Zimmer im Haus (V12): eine Zeile je Zimmer mit Bewohner, Miete und Nachmieter – wie die Zimmerliste, die der
// Vorstand bisher in Google Tabellen geführt hat. Hier: Stand eines Zimmers, Kennzahlen, Mieterwechsel und die
// einmalige Übernahme aus der bisherigen Liste. Rein (ohne Google, ohne Oberfläche); geprüft in tests/vorstand-zimmer.test.mjs.
import { alsDatum, tageBis, zahl, euro, heute } from './logik.js';
import { isoDate, startOfDay } from '../lib/dates.js';
import { norm } from '../lib/text.js';

export const MIETZIMMER = 'Mietzimmer';
export const GAESTEZIMMER = 'Gästezimmer';
/** Ab so vielen Tagen vor dem Mietende gilt ein Auszug als „bald“ */
export const BALD = 90;

const text = (v) => String(v ?? '').trim();
const schluessel = (s) => norm(s).replace(/[^a-z0-9]/g, '');
const deutsch = (iso) => iso.split('-').reverse().join('.');

/** Warmmiete = Miete + Nebenkosten + Internet */
export const warmmiete = (z) => Math.round((zahl(z.miete) + zahl(z.nebenkosten) + zahl(z.internet)) * 100) / 100;

/* ------------------------------------------------------------------ Fläche */

/** Seriennummern der Tage 1990–2099: so viele m² oder € hat kein Zimmer */
const SERIE_VON = 32874;
const SERIE_BIS = 73050;
const zwei = (n) => String(n).padStart(2, '0');

/**
 * Eine Kommazahl, die Google Tabellen als Datum gespeichert hat: In einer deutschen Tabelle wird „12.5“ zum 12. Mai, im
 * Wert steht dann dessen Seriennummer (46154). Liefert { text: '12,5', datum: '12.05.', tag, monat } oder null.
 */
export function datumAlsKommazahl(v) {
  const s = text(v);
  const n = typeof v === 'number' ? v : /^\d{5}$/.test(s) ? Number(s) : NaN;
  if (!Number.isInteger(n) || n < SERIE_VON || n > SERIE_BIS) return null;
  const d = new Date(Date.UTC(1899, 11, 30) + n * 86_400_000);
  const tag = d.getUTCDate();
  const monat = d.getUTCMonth() + 1;
  return { text: `${tag},${monat}`, datum: `${zwei(tag)}.${zwei(monat)}.`, tag, monat };
}

/** Fläche, wie man sie im Deutschen schreibt: „12,5“ statt „12.5“; was als Datum gespeichert ist, als die gemeinte Kommazahl */
export function flaecheText(v) {
  const d = datumAlsKommazahl(v);
  if (d) return d.text;
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 100) / 100).replace('.', ',') : '';
  const s = text(v);
  return /^\d+\.\d{1,2}$/.test(s) ? s.replace('.', ',') : s;
}

/** Zimmer, deren Fläche als Datum in „Vorstand-Daten“ steht (aus einer Übernahme vor dieser Prüfung), mit der richtigen Fläche */
export const flaechenAlsDatum = (liste) => (liste || [])
  .map((z) => ({ zimmer: z, neu: datumAlsKommazahl(z.flaeche) }))
  .filter((x) => x.neu)
  .map(({ zimmer, neu }) => ({ zimmer, flaeche: neu.text }));

/**
 * Stand eines Zimmers an einem Tag:
 *  status      'belegt' | 'frei' | 'gast' (Gästezimmer, wird nicht vermietet)
 *  auszugIn    Tage bis zum Mietende (nur bei belegten Zimmern mit Mietende), sonst null
 *  nachmieter  eingetragener Nachmieter oder ''
 *  ueberfaellig  Mietende ist vorbei, aber der Bewohner steht noch drin (Liste nicht nachgezogen)
 */
export function zimmerStand(z, tag = heute()) {
  const nachmieter = text(z.folgemieter);
  if (z.art === GAESTEZIMMER) return { status: 'gast', auszugIn: null, nachmieter, ueberfaellig: false };
  const bewohner = text(z.bewohntVon);
  const bis = bewohner ? tageBis(z.mietende, tag) : null;
  const vorbei = bis !== null && bis < 0;
  return { status: bewohner && !vorbei ? 'belegt' : 'frei', auszugIn: vorbei ? null : bis, nachmieter, ueberfaellig: vorbei };
}

/** Braucht das Zimmer einen Nachmieter? Frei ohne Nachmieter, oder der Auszug steht bald an und keiner ist eingetragen */
export const brauchtNachmieter = (s) => !s.nachmieter && (s.status === 'frei' || (s.status === 'belegt' && s.auszugIn !== null && s.auszugIn <= BALD));

/** Kennzahlen für Cockpit und Übersicht (Gästezimmer zählen nicht als vermietbar) */
export function zimmerKennzahlen(liste, tag = heute()) {
  const mit = liste.map((z) => ({ z, s: zimmerStand(z, tag) }));
  const vermietbar = mit.filter((x) => x.s.status !== 'gast');
  const belegt = vermietbar.filter((x) => x.s.status === 'belegt');
  return {
    gesamt: vermietbar.length,
    belegt: belegt.length,
    frei: vermietbar.length - belegt.length,
    gast: mit.length - vermietbar.length,
    auszuege: belegt.filter((x) => x.s.auszugIn !== null && x.s.auszugIn <= BALD).sort((a, b) => a.s.auszugIn - b.s.auszugIn).map((x) => x.z),
    ohneNachmieter: vermietbar.filter((x) => brauchtNachmieter(x.s)).map((x) => x.z),
    warmmieteMonat: Math.round(belegt.reduce((n, x) => n + warmmiete(x.z), 0) * 100) / 100,
  };
}

/** Zimmer nach Bezeichnung, Zahlen natürlich sortiert („1/2“ vor „1/10“); Gästezimmer zuletzt */
export function zimmerSortieren(liste) {
  return [...liste].sort((a, b) => (a.art === GAESTEZIMMER) - (b.art === GAESTEZIMMER)
    || text(a.zimmer).localeCompare(text(b.zimmer), 'de', { numeric: true }));
}

const fehler = (meldung) => Object.assign(new Error(meldung), { code: 'eingabe' });

/** Nachmieter zieht ein: wird Bewohner ab „Nächste Vermietung ab“ (sonst heute); Mietende und Nachmieter werden leer */
export function mieterwechsel(z, tag = heute()) {
  const nachmieter = text(z.folgemieter);
  if (!nachmieter) throw fehler('Für dieses Zimmer ist kein Nachmieter eingetragen.');
  const ab = alsDatum(z.folgeAb);
  return { bewohntVon: nachmieter, mietbeginn: isoDate(ab || startOfDay(tag)), mietende: '', folgemieter: '', folgeAb: '' };
}

/** Bewohner ist ausgezogen, ein Nachmieter steht nicht fest: Zimmer als frei eintragen */
export const auszug = () => ({ bewohntVon: '', mietbeginn: '', mietende: '' });

/* ------------------------------------------------------------------ Übernahme aus der bisherigen Zimmerliste */

/** Spaltennamen der bisherigen Liste → Feld (verglichen ohne Groß-/Kleinschreibung, Umlaute, Leer- und Sonderzeichen) */
const SPALTEN = {
  zimmer: ['zimmer', 'zimmernr', 'zimmernummer', 'raum', 'nr'],
  lage: ['lage', 'etage', 'stockwerk', 'geschoss'],
  flaeche: ['flaeche', 'flaechem2', 'flaecheqm', 'qm', 'm2', 'groesse'],
  bewohntVon: ['bewohntvon', 'bewohner', 'bewohnerin', 'mieter', 'mieterin', 'name'],
  mietbeginn: ['mietbeginn', 'einzug', 'beginn', 'von'],
  mietende: ['mietende', 'auszug', 'ende', 'bis'],
  miete: ['miete', 'mieteeur', 'kaltmiete', 'kaltmieteeur', 'grundmiete'],
  nebenkosten: ['nebenkosten', 'nebenkosteneur', 'nk'],
  internet: ['internet', 'interneteur'],
  warmmiete: ['warmmiete', 'warmmieteeur', 'gesamtmiete'],
  kaution: ['kaution', 'kautioneur'],
  folgemieter: ['folgemieter', 'folgemieterin', 'folgemietermieterin', 'nachmieter', 'nachmieterin', 'nachmietermieterin'],
  folgeAb: ['naechstevermietungab', 'naechstevermietung', 'nachmieterab', 'folgemieterab', 'neuvermietungab'],
  anmerkungen: ['anmerkungen', 'anmerkung', 'bemerkung', 'bemerkungen', 'notizen', 'hinweise', 'kommentar'],
};
const FELD_VON = new Map(Object.entries(SPALTEN).flatMap(([feld, namen]) => namen.map((n) => [n, feld])));
const feldVon = (kopf) => {
  const k = schluessel(kopf);
  return FELD_VON.get(k) || FELD_VON.get(k.replace(/euro?$/, '')) || null;
};

/** Steht für „niemand“: leer, „FREI“, „-“, „n. n.“ … */
const NIEMAND = new Set(['', 'frei', 'leer', 'keiner', 'keine', 'niemand', 'offen', 'nn']);

const MONATE = {
  jan: 0, januar: 0, feb: 1, februar: 1, maer: 2, mrz: 2, maerz: 2, apr: 3, april: 3, mai: 4, jun: 5, juni: 5, jul: 6, juli: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8, okt: 9, oktober: 9, nov: 10, november: 10, dez: 11, dezember: 11,
};

/**
 * Datum aus der bisherigen Liste: echtes Datum (Seriennummer), „20.12.2026“, „2026-12-20“, „1. November 2026“ –
 * oder ohne Jahr („1. November“, „01.11.“). Ohne Jahr nimmt richtung 'vor' das nächste, 'zurueck' das letzte solche
 * Datum vom Stichtag aus; dann ist angenommen = true. Unlesbares → { iso: '', unlesbar }.
 */
export function datumAusListe(v, { richtung = 'vor', tag = heute() } = {}) {
  if (v === '' || v == null) return { iso: '', angenommen: false };
  if (typeof v === 'number') {
    const d = alsDatum(v);
    return d ? { iso: isoDate(d), angenommen: false } : { iso: '', angenommen: false, unlesbar: String(v) };
  }
  const s = text(v);
  let m = s.match(/^(\d{1,2})\.\s*(\d{1,2})\.?$/) || s.match(/^(\d{1,2})\.?\s*([a-zäöü]+)\.?$/i);
  if (m) {
    const t = Number(m[1]);
    const monat = /^\d+$/.test(m[2]) ? Number(m[2]) - 1 : MONATE[schluessel(m[2])];
    if (monat !== undefined && monat >= 0 && monat <= 11 && t >= 1 && t <= 31) {
      const stich = startOfDay(tag);
      let d = new Date(stich.getFullYear(), monat, t);
      if (richtung === 'vor' && d < stich) d = new Date(stich.getFullYear() + 1, monat, t);
      if (richtung === 'zurueck' && d > stich) d = new Date(stich.getFullYear() - 1, monat, t);
      return { iso: isoDate(d), angenommen: true };
    }
  }
  m = s.match(/^(\d{1,2})\.?\s*([a-zäöü]+)\.?\s+(\d{4})$/i);
  if (m && MONATE[schluessel(m[2])] !== undefined) return { iso: isoDate(new Date(Number(m[3]), MONATE[schluessel(m[2])], Number(m[1]))), angenommen: false };
  const d = alsDatum(s);
  if (d && d.getFullYear() > 1900) return { iso: isoDate(d), angenommen: false };
  return { iso: '', angenommen: false, unlesbar: s };
}

const betrag = (v) => (text(v) === '' ? '' : String(zahl(v)));

/** Index der Kopfzeile (die erste Zeile mit einer Spalte „Zimmer“ o. ä.) oder -1 */
export function zimmerKopf(werte) {
  return (werte || []).findIndex((z) => (z || []).some((v) => feldVon(v) === 'zimmer'));
}

/**
 * Bisherige Zimmerliste (Werte eines Blatts, Kopfzeile mit einer Spalte „Zimmer“) → Datensätze für das Blatt „Zimmer“.
 * Liefert { zimmer: [{ …felder, _hinweise, _quelle }], spalten: { feld: Spaltenname }, unbekannt: [Spaltennamen], hinweise }.
 * „Gästezimmer“ als Bewohner wird zur Art Gästezimmer, „FREI“ heißt: niemand. Die Warmmiete rechnet die App selbst;
 * weicht die alte Spalte ab, steht das im Hinweis.
 */
export function zimmerAusTabelle(werte, { tag = heute() } = {}) {
  const zeilen = (werte || []).map((z) => z || []);
  const kopfNr = zimmerKopf(zeilen);
  if (kopfNr < 0) throw fehler('In diesem Blatt gibt es keine Spalte „Zimmer“ – ist das die richtige Tabelle und das richtige Blatt?');
  const kopf = zeilen[kopfNr];
  const spalten = {};
  const unbekannt = [];
  kopf.forEach((h, i) => {
    if (text(h) === '') return;
    const feld = feldVon(h);
    if (feld && spalten[feld] === undefined) spalten[feld] = i;
    else unbekannt.push(text(h));
  });
  const wert = (z, feld) => (spalten[feld] === undefined ? '' : z[spalten[feld]] ?? '');
  const zimmer = [];
  const hinweise = [];
  const gesehen = new Set();
  zeilen.slice(kopfNr + 1).forEach((z, i) => {
    const nr = kopfNr + 2 + i;
    if (!z.some((v) => text(v) !== '')) return;
    // „1/1“ hat Google Tabellen womöglich als Datum gespeichert (1. Januar) – dann zurück zur Bezeichnung
    const nameRoh = wert(z, 'zimmer');
    const nameDatum = typeof nameRoh === 'number' ? datumAlsKommazahl(nameRoh) : null;
    const name = nameDatum ? `${nameDatum.tag}/${nameDatum.monat}` : text(nameRoh);
    if (!name) { hinweise.push(`Zeile ${nr}: ohne Zimmer – nicht übernommen`); return; }
    if (gesehen.has(schluessel(name))) { hinweise.push(`Zeile ${nr}: „${name}“ steht schon weiter oben – nicht übernommen`); return; }
    gesehen.add(schluessel(name));
    const h = nameDatum ? [`Zimmer stand in der Liste als Datum (${nameDatum.datum}) – übernommen als „${name}“, bitte prüfen`] : [];
    // Kommazahlen, die Google Tabellen als Datum gespeichert hat („12.5“ → 12. Mai): die gemeinte Zahl, mit Hinweis
    const ausDatum = (feld, label, einheit) => {
      const d = datumAlsKommazahl(wert(z, feld));
      if (d) h.push(`${label} stand in der Liste als Datum (${d.datum}) – übernommen als ${einheit(d.text)}, bitte prüfen`);
      return d;
    };
    const geld = (feld, label) => {
      const d = ausDatum(feld, label, (t) => euro(t));
      return betrag(d ? d.text : wert(z, feld));
    };
    let bewohnt = text(wert(z, 'bewohntVon'));
    let art = MIETZIMMER;
    if (/^gae?st/.test(schluessel(bewohnt))) { art = GAESTEZIMMER; bewohnt = ''; }
    if (NIEMAND.has(schluessel(bewohnt))) bewohnt = '';
    let folge = text(wert(z, 'folgemieter'));
    if (NIEMAND.has(schluessel(folge))) folge = '';
    const datum = (feld, richtung, label) => {
      const r = datumAusListe(wert(z, feld), { richtung, tag });
      if (r.angenommen) h.push(`${label} „${text(wert(z, feld))}“ ohne Jahr – angenommen: ${deutsch(r.iso)}`);
      if (r.unlesbar) h.push(`${label} „${r.unlesbar}“ ist kein Datum – bitte von Hand nachtragen`);
      return r.iso;
    };
    ausDatum('flaeche', 'Fläche', (t) => `${t} m²`); // nur der Hinweis – die Fläche selbst rechnet flaecheText um
    const d = {
      zimmer: name,
      lage: text(wert(z, 'lage')),
      flaeche: flaecheText(wert(z, 'flaeche')),
      art,
      bewohntVon: bewohnt,
      mietbeginn: datum('mietbeginn', 'zurueck', 'Mietbeginn'),
      mietende: datum('mietende', 'vor', 'Mietende'),
      miete: geld('miete', 'Miete'),
      nebenkosten: geld('nebenkosten', 'Nebenkosten'),
      internet: geld('internet', 'Internet'),
      kaution: geld('kaution', 'Kaution'),
      folgemieter: folge,
      folgeAb: datum('folgeAb', 'vor', 'Nächste Vermietung ab'),
      vertragId: '',
      anmerkungen: text(wert(z, 'anmerkungen')),
    };
    const altRoh = wert(z, 'warmmiete');
    const alt = datumAlsKommazahl(altRoh) ? datumAlsKommazahl(altRoh).text : altRoh;
    if (text(alt) !== '' && Math.abs(zahl(alt) - warmmiete(d)) > 0.5) {
      h.push(`Warmmiete laut Liste ${euro(alt)}, berechnet ${euro(warmmiete(d))} (Miete + Nebenkosten + Internet)`);
    }
    zimmer.push({ ...d, _hinweise: h, _quelle: nr });
  });
  return {
    zimmer,
    spalten: Object.fromEntries(Object.entries(spalten).map(([feld, i]) => [feld, text(kopf[i])])),
    unbekannt,
    hinweise,
  };
}

/** Nur die Felder des Blatts (ohne _hinweise, _quelle …) */
export const ohneHilfsfelder = (z) => Object.fromEntries(Object.entries(z).filter(([k]) => !k.startsWith('_')));
