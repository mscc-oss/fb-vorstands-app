// Kontoauszug auf dem Gerät lesen (V25). Das PDF der Postbank liest die App nur im Speicher – mit demselben Code wie das
// Kassenbuch (apps-script/PdfText.gs und Kontoauszuege.gs, V24; hier die Abschrift js/vorstand/kontoauszug-skript.js).
// Übrig bleiben nur Summen je Auszug und Kalendermonat: Zeitraum, alter und neuer Saldo, Einnahmen, Ausgaben, Zahl der
// Buchungen, die letzten vier Stellen der IBAN und – nach Stichworten in Verwendungszweck, Vorgang und Gegenseite – die
// Summen je Kategorie (V26). Einzelne Buchungen, Namen und Verwendungszwecke werden weder gespeichert noch angezeigt
// (V6). Die Datei selbst verlässt das Gerät nicht.
// Lädt erst, wenn jemand einen Auszug einliest (import() in js/views/finanzen.js) – die Abschrift ist groß.
import { Kontoauszug } from './kontoauszug-skript.js';
import { euro } from './logik.js';
import { kategorienText } from './finanzen.js';
import { norm } from '../lib/text.js';

/**
 * Kategorien (V26): Stichworte in Vorgang, Gegenseite und Verwendungszweck, die erste passende Regel gilt; `nur` trennt
 * Einnahmen und Ausgaben. Eine Rücklastschrift zählt zu den Einnahmen, die sie zurückbucht (wie im Kassenbuch, V24).
 * Die ersten drei sind die Regeln aus apps-script/Kontoauszuege.gs; was nichts trifft, zählt als „Sonstige …“.
 */
export const STANDARD_REGELN = [
  { kategorie: 'Mitgliedsbeiträge', stichworte: ['Beitrag'], nur: 'einnahmen' },
  { kategorie: 'Spenden', stichworte: ['Spende', 'Zuwendung'], nur: 'einnahmen' },
  { kategorie: 'Mieten', stichworte: ['Miete', 'Nebenkosten'], nur: 'einnahmen' },
  { kategorie: 'Zinsen', stichworte: ['Zinsen', 'Habenzins'], nur: 'einnahmen' },
  { kategorie: 'Steuern und Abgaben', stichworte: ['Grundsteuer', 'Finanzamt', 'Rundfunkbeitrag', 'Abfall', 'Müllgebühr'], nur: 'ausgaben' },
  { kategorie: 'Versicherungen', stichworte: ['Versicherung'], nur: 'ausgaben' },
  { kategorie: 'Bankgebühren', stichworte: ['Abschlussposten', 'Entgelt', 'Kontoführung', 'Gebühr'], nur: 'ausgaben' },
  { kategorie: 'Beiträge an Verbände', stichworte: ['Beitrag', 'Dachverband'], nur: 'ausgaben' },
  { kategorie: 'Veranstaltungen', stichworte: ['Stiftungsfest', 'Kommers', 'Kneipe', 'Feier', 'Veranstaltung'], nur: 'ausgaben' },
  { kategorie: 'Zuschüsse', stichworte: ['Zuschuss', 'Aktivitas'], nur: 'ausgaben' },
  { kategorie: 'Druck und Porto', stichworte: ['Druck', 'Porto', 'Briefmarke', 'Versand'], nur: 'ausgaben' },
  { kategorie: 'Energie', stichworte: ['Strom', 'Abschlag', 'Stadtwerke', 'Energie', 'Fernwärme', 'Heizöl'], nur: 'ausgaben' },
  { kategorie: 'Instandhaltung', stichworte: ['Reparatur', 'Handwerker', 'Instandhaltung', 'Wartung', 'Sanitär'], nur: 'ausgaben' },
  { kategorie: 'Reinigung', stichworte: ['Reinigung'], nur: 'ausgaben' },
  { kategorie: 'Internet und Telefon', stichworte: ['Telekom', 'Vodafone', 'Internet', 'Telefon', 'Mobilfunk'], nur: 'ausgaben' },
  { kategorie: 'Verwaltung', stichworte: ['Hosting', 'Domain', 'Webhoster', 'Software', 'Lizenz', 'Büromaterial'], nur: 'ausgaben' },
];
export const SONSTIGE = { ein: 'Sonstige Einnahmen', aus: 'Sonstige Ausgaben' };
const RUECK = /retoure|rücklastschrift|rueckgabe|rückgabe/i;
const OHNE_VERLAUF = new Map();

/** Seite (Einnahme/Ausgabe) und Kategorie einer Buchung – mit `Kontoauszug.vorschlag` wie im Kassenbuch, ohne Gelerntes */
function einordnenBuchung(b, regeln) {
  const plus = b.cent >= 0 || RUECK.test(b.vorgang);
  return { plus, kategorie: Kontoauszug.vorschlag(b, OHNE_VERLAUF, regeln) || (plus ? SONSTIGE.ein : SONSTIGE.aus) };
}

const MAX_BYTES = 20 * 1024 * 1024;
const zwei = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
const deutsch = (s) => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
const betrag = (c) => (c / 100).toFixed(2);
const cent = (x) => Math.round(x * 100);
const gleich = (a, b) => norm(a).replace(/[^a-z0-9]/g, '') === norm(b).replace(/[^a-z0-9]/g, '');
/** Hinweis an die Person, kein Programmfehler (showError schreibt ihn nicht als Fehler in die Konsole) */
const eingabe = (text, grund) => Object.assign(new Error(text), { code: 'eingabe', grund });

/**
 * Ergebnis von Kontoauszug.postbankPdf → nur Summen. Prüft auf den Cent: alter Saldo + Buchungen = neuer Saldo. Der
 * Auszug wird je Kalendermonat geteilt (Saldo am Monatsende aus den Buchungen davor), so gehören die Summen jeder Zeile
 * zu genau einem Monat (V26). Je Teil: Einnahmen und Ausgaben – eine Rücklastschrift mindert die Einnahmen – und die
 * Summen je Kategorie (`regeln`, sonst „Sonstige …“). Eine Buchung mit einem Tag knapp außerhalb des Zeitraums zählt
 * zum ersten oder letzten Teil.
 * @returns {{ konto: string, auszug: string, von: string, bis: string, teile: object[] }} Beträge in Cent, Tage als JJJJ-MM-TT;
 *   `teile[].kategorien`: Map Name → { ein, aus } in Cent
 */
export function summenAus(a, { regeln = STANDARD_REGELN } = {}) {
  const summe = a.buchungen.reduce((s, b) => s + b.cent, 0);
  if (a.alt + summe !== a.neu) {
    throw eingabe(`Die Summe stimmt nicht: alter Saldo ${euro(a.alt / 100)} und Buchungen ${euro(summe / 100)} ergeben nicht den neuen Saldo `
      + `${euro(a.neu / 100)}. Nichts gespeichert.`, 'summe');
  }
  const monate = [];
  for (let m = new Date(a.von.getFullYear(), a.von.getMonth(), 1); m <= a.bis; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) monate.push(m);
  const teile = monate.map((m, i) => ({
    von: i === 0 ? iso(a.von) : iso(m), bis: i === monate.length - 1 ? iso(a.bis) : iso(new Date(m.getFullYear(), m.getMonth() + 1, 0)),
    einnahmen: 0, ausgaben: 0, buchungen: 0, kategorien: new Map(),
  }));
  const stelle = (d) => Math.max(0, Math.min(teile.length - 1, (d.getFullYear() - monate[0].getFullYear()) * 12 + d.getMonth() - monate[0].getMonth()));
  for (const b of a.buchungen) {
    const t = teile[stelle(b.datum)];
    const { plus, kategorie } = einordnenBuchung(b, regeln);
    const k = t.kategorien.get(kategorie) || { ein: 0, aus: 0 };
    if (plus) {
      t.einnahmen += b.cent;
      k.ein += b.cent;
    } else {
      t.ausgaben -= b.cent;
      k.aus -= b.cent;
    }
    t.kategorien.set(kategorie, k);
    t.buchungen++;
  }
  let saldo = a.alt;
  for (const t of teile) {
    t.alterSaldo = saldo;
    saldo += t.einnahmen - t.ausgaben;
    t.neuerSaldo = saldo;
  }
  return { konto: a.iban ? `…${a.iban.slice(-4)}` : '', auszug: a.nummer ? a.bezeichnung : '', von: iso(a.von), bis: iso(a.bis), teile };
}

/** PDF-Datei (Bytes) → Summen; verständliche Meldung, wenn es kein lesbarer Auszug der Postbank ist */
export function auszugLesen(bytes, optionen = {}) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length > MAX_BYTES) throw eingabe('Die Datei ist zu groß für einen Kontoauszug.', 'datei');
  if (String.fromCharCode(...b.subarray(0, 5)) !== '%PDF-') throw eingabe('Das ist keine PDF-Datei. Bitte den Kontoauszug als PDF aus dem Online-Banking laden.', 'datei');
  let a;
  try {
    a = Kontoauszug.postbankPdf(b);
  } catch (e) {
    throw eingabe(`Kein lesbarer Kontoauszug der Postbank: ${e.message}.`, 'datei');
  }
  return summenAus(a, optionen);
}

/** Teil eines Auszugs als Vergleichsschlüssel – für neue Teile (Cent) und gespeicherte Zeilen (auszuegeAus) gleich */
const schluessel = (t, text) => [t.von, t.bis, t.alterSaldo, t.neuerSaldo, t.einnahmen, t.ausgaben, t.buchungen, text].join('|');
const schluesselNeu = (t) => schluessel(t, kategorienText(t.kategorien));
const schluesselAlt = (x) => schluessel({ ...x, alterSaldo: cent(x.alterSaldo), neuerSaldo: cent(x.neuerSaldo), einnahmen: cent(x.einnahmen), ausgaben: cent(x.ausgaben) },
  x.kategorienText);

/**
 * Wohin gehört der Auszug? `vorhandene`: alle eingelesenen Auszüge (auszuegeAus). Gehört das Konto schon zu einem
 * anderen Verband, kommt er dorthin (`umgeleitet`) – die App schlägt vor statt nachzufragen (V15).
 * status: 'neu' | 'doppelt' (schon genauso eingelesen) | 'ersetzen' (derselbe Auszug, gespeichert aber anders – etwa vor
 * V26 ohne Kategorien; `alte`: die Zeilen, die archiviert werden) | 'ueberschneidet' (Zeitraum eines anderen Auszugs) |
 * 'anderesKonto' (der Verband hat schon Auszüge eines anderen Kontos). Bei 'neu' und 'ersetzen': `luecke`, wenn der alte
 * Saldo nicht zum Auszug davor passt.
 */
export function einordnen(s, verband, vorhandene = []) {
  const anderer = s.konto ? vorhandene.find((x) => x.konto === s.konto && !gleich(x.verband, verband)) : null;
  const ziel = anderer ? anderer.verband : verband;
  const eigene = vorhandene.filter((x) => gleich(x.verband, ziel));
  const fremd = s.konto ? eigene.find((x) => x.konto && x.konto !== s.konto) : null;
  if (fremd) return { status: 'anderesKonto', verband: ziel, konto: fremd.konto };
  // derselbe Auszug: gleiche Nummer – fehlt eine, die Zeilen in seinem Zeitraum; beide Male nur, wenn sie genau mit seinen
  // Salden beginnen und enden
  let alte = eigene.filter((x) => (s.auszug && x.auszug ? x.auszug === s.auszug : x.von >= s.von && x.bis <= s.bis));
  if (alte.length && (cent(alte[0].alterSaldo) !== s.teile[0].alterSaldo || cent(alte.at(-1).neuerSaldo) !== s.teile.at(-1).neuerSaldo)) alte = [];
  const sonst = eigene.filter((x) => !alte.includes(x));
  if (alte.length) {
    const gleichGespeichert = alte.length === s.teile.length && alte.every((x, i) => schluesselAlt(x) === schluesselNeu(s.teile[i]));
    if (gleichGespeichert) return { status: 'doppelt', verband: ziel };
  }
  // gleicher Tag an der Grenze ist erlaubt (ein Auszug endet, der nächste beginnt am selben Tag)
  const mit = sonst.find((x) => s.teile.some((t) => (t.von < x.bis && t.bis > x.von) || (t.von === x.von && t.bis === x.bis)));
  if (mit) return { status: 'ueberschneidet', verband: ziel, mit };
  const vor = sonst.filter((x) => x.bis <= s.teile[0].von).at(-1);
  const luecke = vor && cent(vor.neuerSaldo) !== s.teile[0].alterSaldo ? { nach: vor.bis, vor: s.von } : null;
  return alte.length ? { status: 'ersetzen', verband: ziel, alte, umgeleitet: !!anderer, luecke } : { status: 'neu', verband: ziel, umgeleitet: !!anderer, luecke };
}

/** Zeilen für das Blatt „Kontoauszuege“ – je Teil (Kalendermonat) eine, mit den Summen je Kategorie */
export function zeilenFuer(s, verband) {
  return s.teile.map((t) => ({
    verband, konto: s.konto, auszug: s.auszug, von: t.von, bis: t.bis, alterSaldo: betrag(t.alterSaldo), neuerSaldo: betrag(t.neuerSaldo),
    einnahmen: betrag(t.einnahmen), ausgaben: betrag(t.ausgaben), buchungen: String(t.buchungen), kategorien: kategorienText(t.kategorien),
  }));
}

/** Kurzer Name des Auszugs für Meldungen: „Auszug 12/2026“ oder „Auszug 01.12.2026–15.12.2026“ */
export const auszugName = (s) => (s.auszug ? `Auszug ${s.auszug}` : `Auszug ${deutsch(s.von)}–${deutsch(s.bis)}`);
export { deutsch as datumText };
