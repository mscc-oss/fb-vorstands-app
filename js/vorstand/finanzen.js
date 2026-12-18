// Finanzübersicht lesen (nur Summen, V6)
// Die Tabelle „Finanzübersicht“ füllt apps-script/Finanzuebersicht.gs aus den Kassenbüchern:
//   Blatt „Stand“:      verband | stand | kontostand | einnahmenJahr | ausgabenJahr | offeneBeitraege | offenerBetrag
//   Blatt „Kategorien“: verband | jahr | kategorie | einnahmen | ausgaben
// Dazu von Hand (V21) – für einen Verband ohne Kassenbuch in Google Tabellen, aus der Jahresabrechnung:
//   Blatt „Jahre“:      verband | jahr | kontostand | darlehen | einnahmen | ausgaben   (Stand am 31.12. des Jahres)
// Einzelbuchungen und Namen stehen dort nie – sie bleiben im Kassenbuch.
// Dazu die Kontoauszüge (V25) aus „Vorstand-Daten“, Blatt „Kontoauszuege“: je Auszug und Kalenderjahr Zeitraum, alter
// und neuer Saldo, Einnahmen, Ausgaben und Zahl der Buchungen – nur Summen; das PDF liest die App nur auf dem Gerät.
import { zahl, alsIso } from './logik.js';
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

const cent = (x) => Math.round(x * 100);
/** Nummer des Auszugs („12/2026“ → 12) – ordnet Auszüge desselben Tages */
const nummer = (a) => Number(String(a.auszug).split('/')[0]) || 0;

/** Kontoauszüge (Datensätze aus „Vorstand-Daten“) → Summen als Zahlen, ältester zuerst */
export function auszuegeAus(liste = []) {
  return (liste || []).map((d) => ({
    id: d.id, verband: String(d.verband ?? '').trim(), konto: String(d.konto ?? '').trim(), auszug: String(d.auszug ?? '').trim(),
    von: alsIso(d.von), bis: alsIso(d.bis), alterSaldo: zahl(d.alterSaldo), neuerSaldo: zahl(d.neuerSaldo),
    einnahmen: zahl(d.einnahmen), ausgaben: zahl(d.ausgaben), buchungen: Math.round(zahl(d.buchungen)), geaendert: d.geaendert || '', _zeile: d._zeile,
  })).filter((a) => a.verband && a.von && a.bis)
    .sort((a, b) => a.bis.localeCompare(b.bis) || a.von.localeCompare(b.von) || nummer(a) - nummer(b));
}

/**
 * Stand eines Verbands aus seinen Kontoauszügen (V25): der neue Saldo des jüngsten Auszugs; Einnahmen und Ausgaben im
 * Jahr dieses Auszugs über die lückenlose Kette davor (alter Saldo = neuer Saldo des Auszugs davor). Beginnt die Kette am
 * 1. Januar oder schließt sie lückenlos an das Vorjahr an, gelten die Summen fürs ganze Jahr (`ab` = 1. Januar), sonst
 * ab ihrem ersten Tag. `luecke`: Vor der Kette fehlt ein Auszug – der alte Saldo passt nicht zum Auszug davor.
 */
export function auszugStand(auszuege, verband) {
  const eigene = (auszuege || []).filter((a) => gleich(a.verband, verband));
  if (!eigene.length) return null;
  const letzter = eigene.at(-1);
  const jahr = Number(letzter.bis.slice(0, 4));
  let k = eigene.length - 1;
  while (k > 0 && eigene[k - 1].bis.startsWith(`${jahr}-`) && cent(eigene[k - 1].neuerSaldo) === cent(eigene[k].alterSaldo)) k--;
  const kette = eigene.slice(k);
  const vorher = eigene[k - 1];
  const anschluss = !!vorher && cent(vorher.neuerSaldo) === cent(kette[0].alterSaldo);
  const ganzesJahr = kette[0].von <= `${jahr}-01-01` || (anschluss && !vorher.bis.startsWith(`${jahr}-`));
  const summe = (feld) => kette.reduce((n, a) => n + cent(a[feld]), 0) / 100;
  return {
    verband, konto: letzter.konto, stand: letzter.bis, kontostand: letzter.neuerSaldo, jahr, ab: ganzesJahr ? `${jahr}-01-01` : kette[0].von,
    einnahmenJahr: summe('einnahmen'), ausgabenJahr: summe('ausgaben'), luecke: vorher && !anschluss ? { nach: vorher.bis, vor: kette[0].von } : null,
    anzahl: eigene.length,
  };
}

/**
 * Eingelesene Auszüge eines Verbands für die Liste, jüngster zuerst: Teile eines Auszugs über den Jahreswechsel (gleiche
 * Nummer) zusammengefasst – mit Zeitraum, neuem Saldo, Summen und den Zeilen, die beim Entfernen archiviert werden.
 */
export function auszuegeVon(auszuege, verband) {
  const gruppen = [];
  for (const a of (auszuege || []).filter((x) => gleich(x.verband, verband))) {
    const g = a.auszug ? gruppen.find((x) => x.konto === a.konto && x.auszug === a.auszug) : null;
    if (g) g.teile.push(a);
    else gruppen.push({ konto: a.konto, auszug: a.auszug, teile: [a] });
  }
  const summe = (g, feld) => g.teile.reduce((n, a) => n + cent(a[feld]), 0) / 100;
  return gruppen.map((g) => ({
    ...g, id: g.teile[0].id, von: g.teile[0].von, bis: g.teile.at(-1).bis, neuerSaldo: g.teile.at(-1).neuerSaldo,
    einnahmen: summe(g, 'einnahmen'), ausgaben: summe(g, 'ausgaben'), buchungen: g.teile.reduce((n, a) => n + a.buchungen, 0),
  })).reverse();
}

/**
 * Alle Verbände mit ihrem letzten Stand – aus „Stand“ (Kassenbuch, täglich), sonst aus dem letzten Jahr in „Jahre“
 * (Jahresabrechnung, Stand 31.12.). Ist ein eingelesener Kontoauszug jünger (V25), gelten sein Saldo und seine Summen;
 * offene Beiträge kennt weiter nur das Kassenbuch, Darlehen nur die Jahresabrechnung (`darlehenJahr`).
 * `immer`: Verbände, die auch ohne Zahlen erscheinen (quelle 'leer'). Reihenfolge: wie in „Stand“, dann `immer`, dann
 * die übrigen nach dem Namen.
 */
export function kassen(finanzen, { immer = [] } = {}) {
  const jahre = finanzen.jahre || [];
  const auszuege = finanzen.auszuege || [];
  const namen = [];
  for (const n of [...finanzen.verbaende.map((v) => v.verband), ...immer, ...[...jahre, ...finanzen.kategorien, ...auszuege].map((r) => r.verband).sort()]) {
    if (!namen.some((x) => gleich(x, n))) namen.push(n);
  }
  return namen.map((name) => {
    const s = finanzen.verbaende.find((v) => gleich(v.verband, name));
    const letztes = jahre.filter((r) => gleich(r.verband, name)).sort((a, b) => b.jahr - a.jahr)[0];
    const darlehen = { darlehen: letztes?.darlehen ?? null, darlehenJahr: letztes?.darlehen != null ? letztes.jahr : null, mitKassenbuch: !!s };
    let k;
    if (s) k = { ...s, quelle: 'kassenbuch', jahr: null, ...darlehen };
    else if (letztes) {
      const sj = summenJahr(finanzen, name, letztes.jahr);
      k = {
        verband: name, quelle: 'jahresabschluss', jahr: letztes.jahr, stand: `31.12.${letztes.jahr}`, kontostand: letztes.kontostand,
        ...darlehen, einnahmenJahr: sj.einnahmen, ausgabenJahr: sj.ausgaben, offeneBeitraege: 0, offenerBetrag: 0,
      };
    } else {
      k = {
        verband: name, quelle: finanzen.kategorien.some((r) => gleich(r.verband, name)) ? 'kategorien' : 'leer', stand: '', kontostand: null, jahr: null,
        ...darlehen, einnahmenJahr: null, ausgabenJahr: null, offeneBeitraege: 0, offenerBetrag: 0,
      };
    }
    const a = auszugStand(auszuege, name);
    if (!a) return k;
    const bisher = k.quelle === 'kassenbuch' ? alsIso(k.stand) : k.quelle === 'jahresabschluss' ? `${k.jahr}-12-31` : '';
    if (bisher && bisher >= a.stand) return { ...k, auszug: a };
    return {
      ...k, quelle: 'kontoauszug', stand: a.stand, kontostand: a.kontostand, jahr: a.jahr, ab: a.ab,
      einnahmenJahr: a.einnahmenJahr, ausgabenJahr: a.ausgabenJahr, auszug: a,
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
