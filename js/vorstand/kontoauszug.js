// Kontoauszug auf dem Gerät lesen (V25). Das PDF der Postbank liest die App nur im Speicher – mit demselben Code wie das
// Kassenbuch (apps-script/PdfText.gs und Kontoauszuege.gs, V24; hier die Abschrift js/vorstand/kontoauszug-skript.js).
// Übrig bleiben nur Summen je Auszug: Zeitraum, alter und neuer Saldo, Einnahmen, Ausgaben, Zahl der Buchungen und die
// letzten vier Stellen der IBAN. Einzelne Buchungen, Namen und Verwendungszwecke werden weder gespeichert noch
// angezeigt (V6). Die Datei selbst verlässt das Gerät nicht.
// Lädt erst, wenn jemand einen Auszug einliest (import() in js/views/finanzen.js) – die Abschrift ist groß.
import { Kontoauszug } from './kontoauszug-skript.js';
import { euro } from './logik.js';
import { norm } from '../lib/text.js';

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
 * Ergebnis von Kontoauszug.postbankPdf → nur Summen. Prüft auf den Cent: alter Saldo + Buchungen = neuer Saldo. Reicht
 * der Auszug über einen Jahreswechsel, wird er an der Grenze geteilt (Saldo am 31.12. aus den Buchungen davor) – so
 * gehören die Summen jeder Zeile zu genau einem Kalenderjahr.
 * @returns {{ konto: string, auszug: string, von: string, bis: string, teile: object[] }} Beträge in Cent, Tage als JJJJ-MM-TT
 */
export function summenAus(a) {
  const summe = a.buchungen.reduce((s, b) => s + b.cent, 0);
  if (a.alt + summe !== a.neu) {
    throw eingabe(`Die Summe stimmt nicht: alter Saldo ${euro(a.alt / 100)} und Buchungen ${euro(summe / 100)} ergeben nicht den neuen Saldo `
      + `${euro(a.neu / 100)}. Nichts gespeichert.`, 'summe');
  }
  const teile = [];
  let saldo = a.alt;
  for (let j = a.von.getFullYear(); j <= a.bis.getFullYear(); j++) {
    const imJahr = a.buchungen.filter((b) => b.datum.getFullYear() === j);
    const einnahmen = imJahr.reduce((s, b) => s + Math.max(b.cent, 0), 0);
    const ausgaben = imJahr.reduce((s, b) => s - Math.min(b.cent, 0), 0);
    teile.push({
      von: j === a.von.getFullYear() ? iso(a.von) : `${j}-01-01`, bis: j === a.bis.getFullYear() ? iso(a.bis) : `${j}-12-31`,
      alterSaldo: saldo, neuerSaldo: saldo + einnahmen - ausgaben, einnahmen, ausgaben, buchungen: imJahr.length,
    });
    saldo += einnahmen - ausgaben;
  }
  // eine Buchung außerhalb der Jahre des Zeitraums: lieber nichts als falsche Summen
  if (saldo !== a.neu) throw eingabe('Die Buchungen passen nicht zum Zeitraum des Auszugs. Nichts gespeichert.', 'zeitraum');
  return { konto: a.iban ? `…${a.iban.slice(-4)}` : '', auszug: a.nummer ? a.bezeichnung : '', von: iso(a.von), bis: iso(a.bis), teile };
}

/** PDF-Datei (Bytes) → Summen; verständliche Meldung, wenn es kein lesbarer Auszug der Postbank ist */
export function auszugLesen(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length > MAX_BYTES) throw eingabe('Die Datei ist zu groß für einen Kontoauszug.', 'datei');
  if (String.fromCharCode(...b.subarray(0, 5)) !== '%PDF-') throw eingabe('Das ist keine PDF-Datei. Bitte den Kontoauszug als PDF aus dem Online-Banking laden.', 'datei');
  let a;
  try {
    a = Kontoauszug.postbankPdf(b);
  } catch (e) {
    throw eingabe(`Kein lesbarer Kontoauszug der Postbank: ${e.message}.`, 'datei');
  }
  return summenAus(a);
}

/**
 * Wohin gehört der Auszug? `vorhandene`: alle eingelesenen Auszüge (auszuegeAus). Gehört das Konto schon zu einem
 * anderen Verband, kommt er dorthin (`umgeleitet`) – die App schlägt vor statt nachzufragen (V15).
 * status: 'neu' | 'doppelt' (schon eingelesen) | 'ueberschneidet' (Zeitraum eines anderen Auszugs) | 'anderesKonto'
 * (der Verband hat schon Auszüge eines anderen Kontos). Bei 'neu': `luecke`, wenn der alte Saldo nicht zum Auszug davor passt.
 */
export function einordnen(s, verband, vorhandene = []) {
  const anderer = s.konto ? vorhandene.find((x) => x.konto === s.konto && !gleich(x.verband, verband)) : null;
  const ziel = anderer ? anderer.verband : verband;
  const eigene = vorhandene.filter((x) => gleich(x.verband, ziel));
  const fremd = s.konto ? eigene.find((x) => x.konto && x.konto !== s.konto) : null;
  if (fremd) return { status: 'anderesKonto', verband: ziel, konto: fremd.konto };
  const derselbe = (x, t) => (s.auszug && x.auszug ? x.auszug === s.auszug : x.von === t.von && x.bis === t.bis);
  if (s.teile.every((t) => eigene.some((x) => derselbe(x, t)))) return { status: 'doppelt', verband: ziel };
  // gleicher Tag an der Grenze ist erlaubt (ein Auszug endet, der nächste beginnt am selben Tag)
  const mit = eigene.find((x) => s.teile.some((t) => t.von < x.bis && t.bis > x.von) || s.teile.some((t) => derselbe(x, t)));
  if (mit) return { status: 'ueberschneidet', verband: ziel, mit };
  const vor = eigene.filter((x) => x.bis <= s.teile[0].von).at(-1);
  const luecke = vor && cent(vor.neuerSaldo) !== s.teile[0].alterSaldo ? { nach: vor.bis, vor: s.von } : null;
  return { status: 'neu', verband: ziel, umgeleitet: !!anderer, luecke };
}

/** Zeilen für das Blatt „Kontoauszuege“ – je Teil (Kalenderjahr) eine */
export function zeilenFuer(s, verband) {
  return s.teile.map((t) => ({
    verband, konto: s.konto, auszug: s.auszug, von: t.von, bis: t.bis, alterSaldo: betrag(t.alterSaldo), neuerSaldo: betrag(t.neuerSaldo),
    einnahmen: betrag(t.einnahmen), ausgaben: betrag(t.ausgaben), buchungen: String(t.buchungen),
  }));
}

/** Kurzer Name des Auszugs für Meldungen: „Auszug 12/2026“ oder „Auszug 01.12.2026–15.12.2026“ */
export const auszugName = (s) => (s.auszug ? `Auszug ${s.auszug}` : `Auszug ${deutsch(s.von)}–${deutsch(s.bis)}`);
export { deutsch as datumText };
