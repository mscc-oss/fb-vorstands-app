// Finanzübersicht lesen (nur Summen, V6)
// Die Tabelle „Finanzübersicht“ füllt apps-script/Finanzuebersicht.gs aus den Kassenbüchern:
//   Blatt „Stand“:      verband | stand | kontostand | einnahmenJahr | ausgabenJahr | offeneBeitraege | offenerBetrag
//   Blatt „Kategorien“: verband | jahr | kategorie | einnahmen | ausgaben
// Einzelbuchungen und Namen stehen dort nie – sie bleiben im Kassenbuch.
import { zahl } from './logik.js';
import { norm } from '../lib/text.js';

export const FINANZ_BLAETTER = {
  Stand: ['verband', 'stand', 'kontostand', 'einnahmenJahr', 'ausgabenJahr', 'offeneBeitraege', 'offenerBetrag'],
  Kategorien: ['verband', 'jahr', 'kategorie', 'einnahmen', 'ausgaben'],
};

const k = (s) => norm(s).replace(/[^a-z0-9]/g, '');

/** Zeilen mit Kopfzeile → Objekte mit den bekannten Spalten (Groß-/Kleinschreibung egal) */
function objekte(zeilen, spalten) {
  const kopf = (zeilen[0] || []).map(k);
  const idx = Object.fromEntries(spalten.map((s) => [s, kopf.indexOf(k(s))]));
  return zeilen.slice(1)
    .filter((z) => z.some((v) => String(v ?? '').trim()))
    .map((z) => Object.fromEntries(spalten.map((s) => [s, idx[s] >= 0 ? z[idx[s]] ?? '' : ''])));
}

export function finanzenAusZeilen(standZeilen, kategorienZeilen) {
  const verbaende = objekte(standZeilen, FINANZ_BLAETTER.Stand).map((r) => ({
    verband: String(r.verband).trim(),
    stand: String(r.stand ?? '').trim(),
    kontostand: zahl(r.kontostand),
    einnahmenJahr: zahl(r.einnahmenJahr),
    ausgabenJahr: zahl(r.ausgabenJahr),
    offeneBeitraege: zahl(r.offeneBeitraege),
    offenerBetrag: zahl(r.offenerBetrag),
  })).filter((v) => v.verband);
  const kategorien = objekte(kategorienZeilen, FINANZ_BLAETTER.Kategorien).map((r) => ({
    verband: String(r.verband).trim(),
    jahr: Number(String(r.jahr).match(/\d{4}/)?.[0]) || null,
    kategorie: String(r.kategorie).trim() || 'Sonstiges',
    einnahmen: zahl(r.einnahmen),
    ausgaben: zahl(r.ausgaben),
  })).filter((r) => r.verband && r.jahr);
  return { verbaende, kategorien };
}

/** Kategorien eines Verbands und Jahres, größte Beträge zuerst */
export function kategorienVon(finanzen, verband, jahr) {
  return finanzen.kategorien
    .filter((r) => r.verband === verband && r.jahr === jahr)
    .sort((a, b) => Math.max(b.einnahmen, b.ausgaben) - Math.max(a.einnahmen, a.ausgaben));
}

export function jahreVon(finanzen) {
  return [...new Set(finanzen.kategorien.map((r) => r.jahr))].sort((a, b) => b - a);
}
