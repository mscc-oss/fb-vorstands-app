// Finanzübersicht lesen (nur Summen, V6)
// Die Tabelle „Finanzübersicht“ füllt apps-script/Finanzuebersicht.gs aus den Kassenbüchern:
//   Blatt „Stand“:      verband | stand | kontostand | einnahmenJahr | ausgabenJahr | offeneBeitraege | offenerBetrag
//   Blatt „Kategorien“: verband | jahr | kategorie | einnahmen | ausgaben
// Dazu von Hand (V21) – für einen Verband ohne Kassenbuch in Google Tabellen, aus der Jahresabrechnung:
//   Blatt „Jahre“:      verband | jahr | kontostand | darlehen | einnahmen | ausgaben   (Stand am 31.12. des Jahres)
// Einzelbuchungen und Namen stehen dort nie – sie bleiben im Kassenbuch.
import { zahl } from './logik.js';
import { norm } from '../lib/text.js';

export const FINANZ_BLAETTER = {
  Stand: ['verband', 'stand', 'kontostand', 'einnahmenJahr', 'ausgabenJahr', 'offeneBeitraege', 'offenerBetrag'],
  Kategorien: ['verband', 'jahr', 'kategorie', 'einnahmen', 'ausgaben'],
  Jahre: ['verband', 'jahr', 'kontostand', 'darlehen', 'einnahmen', 'ausgaben'],
};

const k = (s) => norm(s).replace(/[^a-z0-9]/g, '');
const leer = (v) => String(v ?? '').trim() === '';
const gleich = (a, b) => k(a) === k(b);
const jahrVon = (v) => Number(String(v ?? '').match(/\d{4}/)?.[0]) || null;

/** Zeilen mit Kopfzeile → Objekte mit den bekannten Spalten (Groß-/Kleinschreibung egal) */
function objekte(zeilen, spalten) {
  const kopf = (zeilen[0] || []).map(k);
  const idx = Object.fromEntries(spalten.map((s) => [s, kopf.indexOf(k(s))]));
  return zeilen.slice(1)
    .filter((z) => z.some((v) => String(v ?? '').trim()))
    .map((z) => Object.fromEntries(spalten.map((s) => [s, idx[s] >= 0 ? z[idx[s]] ?? '' : ''])));
}

export function finanzenAusZeilen(standZeilen, kategorienZeilen, jahreZeilen = []) {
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
    jahr: jahrVon(r.jahr),
    kategorie: String(r.kategorie).trim() || 'Sonstiges',
    einnahmen: zahl(r.einnahmen),
    ausgaben: zahl(r.ausgaben),
  })).filter((r) => r.verband && r.jahr);
  // leere Zellen bleiben leer (null) – „0“ heißt wirklich null Euro
  const jahre = objekte(jahreZeilen, FINANZ_BLAETTER.Jahre).map((r) => ({
    verband: String(r.verband).trim(),
    jahr: jahrVon(r.jahr),
    kontostand: leer(r.kontostand) ? null : zahl(r.kontostand),
    darlehen: leer(r.darlehen) ? null : zahl(r.darlehen),
    einnahmen: leer(r.einnahmen) ? null : zahl(r.einnahmen),
    ausgaben: leer(r.ausgaben) ? null : zahl(r.ausgaben),
  })).filter((r) => r.verband && r.jahr);
  return { verbaende, kategorien, jahre };
}

/** Kategorien eines Verbands und Jahres, größte Beträge zuerst */
export function kategorienVon(finanzen, verband, jahr) {
  return finanzen.kategorien
    .filter((r) => gleich(r.verband, verband) && r.jahr === jahr)
    .sort((a, b) => Math.max(b.einnahmen, b.ausgaben) - Math.max(a.einnahmen, a.ausgaben));
}

export function jahreVon(finanzen) {
  return [...new Set(finanzen.kategorien.map((r) => r.jahr))].sort((a, b) => b - a);
}

/** Einnahmen und Ausgaben eines Jahres: aus „Jahre“, sonst die Summe der Kategorien (null, wenn es keine gibt) */
export function summenJahr(finanzen, verband, jahr) {
  const j = (finanzen.jahre || []).find((r) => gleich(r.verband, verband) && r.jahr === jahr);
  const kat = finanzen.kategorien.filter((r) => gleich(r.verband, verband) && r.jahr === jahr);
  const summe = (feld) => (kat.length ? kat.reduce((n, r) => n + r[feld], 0) : null);
  return { einnahmen: j?.einnahmen ?? summe('einnahmen'), ausgaben: j?.ausgaben ?? summe('ausgaben') };
}

/**
 * Alle Verbände mit ihrem letzten Stand – aus „Stand“ (Kassenbuch, täglich), sonst aus dem letzten Jahr in „Jahre“
 * (Jahresabrechnung, Stand 31.12.). Reihenfolge: wie in „Stand“, dann die übrigen nach dem Namen.
 */
export function kassen(finanzen) {
  const namen = [];
  for (const n of [...finanzen.verbaende.map((v) => v.verband), ...[...(finanzen.jahre || []), ...finanzen.kategorien].map((r) => r.verband).sort()]) {
    if (!namen.some((x) => gleich(x, n))) namen.push(n);
  }
  return namen.map((name) => {
    const s = finanzen.verbaende.find((v) => gleich(v.verband, name));
    const letztes = (finanzen.jahre || []).filter((r) => gleich(r.verband, name)).sort((a, b) => b.jahr - a.jahr)[0];
    if (s) return { ...s, quelle: 'kassenbuch', jahr: null, darlehen: letztes?.darlehen ?? null };
    if (!letztes) return { verband: name, quelle: 'kategorien', stand: '', kontostand: null, jahr: null, darlehen: null, einnahmenJahr: null, ausgabenJahr: null, offeneBeitraege: 0, offenerBetrag: 0 };
    const sj = summenJahr(finanzen, name, letztes.jahr);
    return {
      verband: name, quelle: 'jahresabschluss', jahr: letztes.jahr, stand: `31.12.${letztes.jahr}`, kontostand: letztes.kontostand,
      darlehen: letztes.darlehen, einnahmenJahr: sj.einnahmen, ausgabenJahr: sj.ausgaben, offeneBeitraege: 0, offenerBetrag: 0,
    };
  });
}

/**
 * Verlauf eines Verbands je Jahr (aufsteigend): Einnahmen, Ausgaben, Ergebnis, Guthaben und Darlehen am Jahresende,
 * Saldo (Guthaben − Darlehen). Das Guthaben steht in „Jahre“; fehlt es und gibt es einen Stand aus dem Kassenbuch,
 * rechnet die App zurück: Kontostand heute minus alles, was seitdem ein- und ausging (laut „Kategorien“) – nur über
 * lückenlose Jahre. Das laufende Jahr ohne Abschluss ist `laufend` (Guthaben = heute).
 */
export function verlaufVon(finanzen, verband, { jetzt = new Date() } = {}) {
  const aktuell = jetzt.getFullYear();
  const jahre = [...new Set([...(finanzen.jahre || []), ...finanzen.kategorien].filter((r) => gleich(r.verband, verband)).map((r) => r.jahr))]
    .filter((j) => j <= aktuell).sort((a, b) => a - b);
  const zeilen = jahre.map((jahr) => {
    const j = (finanzen.jahre || []).find((r) => gleich(r.verband, verband) && r.jahr === jahr);
    const { einnahmen, ausgaben } = summenJahr(finanzen, verband, jahr);
    return {
      jahr, einnahmen, ausgaben, ergebnis: einnahmen != null && ausgaben != null ? einnahmen - ausgaben : null,
      kontostand: j?.kontostand ?? null, darlehen: j?.darlehen ?? null, laufend: jahr === aktuell && !j, abschluss: !!j,
    };
  });
  const stand = finanzen.verbaende.find((v) => gleich(v.verband, verband));
  if (stand) {
    let k = stand.kontostand; // heute, dann jeweils am Ende des Jahres davor
    // ohne Buchungen im laufenden Jahr ist der Stand von heute der vom Jahresende
    let erwartet = zeilen.at(-1)?.jahr === aktuell - 1 ? aktuell - 1 : aktuell;
    for (let i = zeilen.length - 1; i >= 0; i--) {
      const z = zeilen[i];
      if (z.jahr !== erwartet || z.ergebnis == null) break; // Lücke: weiter zurück lässt sich nicht rechnen
      if (z.kontostand == null) z.kontostand = k;
      k = z.kontostand - z.ergebnis;
      erwartet--;
    }
  }
  for (const z of zeilen) z.saldo = z.kontostand != null ? z.kontostand - (z.darlehen ?? 0) : null;
  return zeilen;
}
