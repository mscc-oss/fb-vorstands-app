// Kontoauszug auf dem Gerät lesen (V25). Das PDF der Postbank liest die App nur im Speicher – mit demselben Code wie das
// Kassenbuch (apps-script/PdfText.gs und Kontoauszuege.gs, V24; hier die Abschrift js/vorstand/kontoauszug-skript.js):
// den Kontoauszug oder die Umsätze aus dem Online-Banking mit frei gewähltem Zeitraum (V27).
// Übrig bleiben nur Summen je Auszug und Kalendermonat: Zeitraum, alter und neuer Saldo, Einnahmen, Ausgaben, Zahl der
// Buchungen, die letzten vier Stellen der IBAN und – nach Stichworten in Verwendungszweck, Vorgang und Gegenseite – die
// Summen je Kategorie (V26) – nach den eigenen Stichworten der Kasse, dann den eingebauten (V28). Einzelne Buchungen,
// Namen und Verwendungszwecke werden weder gespeichert noch angezeigt (V6). Die Datei selbst verlässt das Gerät nicht.
// Laufend einlesen (V27): Ein neuer Zeitraum ersetzt, was er abdeckt; was schon eingelesen ist, schneidet die App vorn
// oder hinten ab – beides nur, wo die Kontostände auf den Cent zusammenpassen.
// Lädt erst, wenn jemand einen Auszug einliest (import() in js/views/finanzen.js) – die Abschrift ist groß.
import { Kontoauszug } from './kontoauszug-skript.js';
import { euro } from './logik.js';
import {
  kategorienText, monatsEnde, istUmsaetze, umsaetzeStand, STANDARD_REGELN, SONSTIGE, STANDARD_STAND, regelnStand,
} from './finanzen.js';
import { norm } from '../lib/text.js';

export { STANDARD_REGELN, SONSTIGE }; // stehen in finanzen.js (V28) – die Seite braucht sie ohne diese Abschrift
const RUECK = /retoure|rücklastschrift|rueckgabe|rückgabe/i;
const OHNE_VERLAUF = new Map();

/**
 * Eigene Stichworte (V28): gesucht in Vorgang, Gegenseite und Verwendungszweck, vereinheitlicht (klein, ä → ae, ß → ss),
 * auch als Teil eines Worts. Treffen mehrere, gilt das längste Stichwort; bei gleicher Länge die Kategorie, die im
 * Alphabet vorn steht (`eigene` ist sortiert, eigeneRegeln) – so ändert die Reihenfolge in der Tabelle nichts.
 */
function eigeneKategorie(b, eigene, plus) {
  if (!eigene.length) return '';
  const text = norm(`${b.vorgang} ${b.gegenseite} ${b.zweck}`).replace(/\s+/g, ' ');
  let treffer = null;
  for (const r of eigene) {
    if ((r.nur === 'einnahmen' && !plus) || (r.nur === 'ausgaben' && plus)) continue;
    for (const w of r.stichworte) if (text.includes(w) && (!treffer || w.length > treffer.laenge)) treffer = { laenge: w.length, kategorie: r.kategorie };
  }
  return treffer ? treffer.kategorie : '';
}

/**
 * Seite (Einnahme/Ausgabe) und Kategorie einer Buchung: erst die eigenen Stichworte der Kasse (V28), dann die eingebauten
 * mit `Kontoauszug.vorschlag` wie im Kassenbuch, ohne Gelerntes
 */
function einordnenBuchung(b, l) {
  const plus = b.cent >= 0 || RUECK.test(b.vorgang);
  return { plus, kategorie: eigeneKategorie(b, l.eigene, plus) || Kontoauszug.vorschlag(b, OHNE_VERLAUF, l.regeln) || (plus ? SONSTIGE.ein : SONSTIGE.aus) };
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
/** „JJJJ-MM-TT“ um n Tage verschoben */
const tagPlus = (t, n) => iso(new Date(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10)) + n));
const monatPlus = (m) => (m.slice(5) === '12' ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 4)}-${zwei(Number(m.slice(5)) + 1)}`);

/**
 * Gelesene Auszüge zu ihren Summen – nur im Speicher und nur, solange eingelesen wird: Mit den Buchungen lassen sich die
 * Summen eines Ausschnitts rechnen (vorn oder hinten gekürzt) und gespeicherte Zeilen auf den Cent prüfen (V27). Die
 * Summen selbst enthalten keine Buchung.
 */
const GELESEN = new WeakMap();

/** Buchungen samt Tag im Zeitraum (knapp außerhalb: erster bzw. letzter Tag) und Saldo danach; dazu die Regeln */
function lesart(a, regeln, eigene = []) {
  const von = iso(a.von);
  const bis = iso(a.bis);
  let saldo = a.alt;
  const v = a.buchungen.map((b) => {
    saldo += b.cent;
    const t = iso(b.datum);
    return { b, tag: t < von ? von : t > bis ? bis : t, saldo };
  });
  const umsaetze = a.art === 'umsaetze';
  const erstellt = umsaetze && a.erstellt instanceof Date ? `${iso(a.erstellt)}T${zwei(a.erstellt.getHours())}:${zwei(a.erstellt.getMinutes())}` : '';
  // Umsätze, am letzten Tag des Zeitraums erstellt: Dieser Tag kann noch Buchungen bekommen – er wird ein eigener Teil,
  // den eine spätere Liste einfach ersetzt
  return { a, regeln, eigene, stand: regelnStand(eigene, regeln), von, bis, v, umsaetze, erstellt, offen: !!erstellt && erstellt.slice(0, 10) === bis };
}
/** Saldo an Stelle p: nach den ersten p Buchungen */
const saldoBei = (l, p) => (p ? l.v[p - 1].saldo : l.a.alt);
/** Stellen am Tag t: von nach allen Buchungen vor t (anfang) bis nach allen Buchungen bis einschließlich t (ende) */
const anfangVon = (l, t) => {
  const i = l.v.findIndex((x) => x.tag >= t);
  return i < 0 ? l.v.length : i;
};
const endeVon = (l, t) => {
  const i = l.v.findIndex((x) => x.tag > t);
  return i < 0 ? l.v.length : i;
};

/** Summen der Buchungen p+1 … q für den Zeitraum von–bis, je Kalendermonat geteilt (V26), der offene Tag für sich (V27) */
function summen(l, p, q, von, bis) {
  const leer = (v, b) => ({ von: v, bis: b, einnahmen: 0, ausgaben: 0, buchungen: 0, kategorien: new Map() });
  const monate = [];
  for (let m = von.slice(0, 7); m <= bis.slice(0, 7); m = monatPlus(m)) monate.push(m);
  const teile = monate.map((m, i) => leer(i === 0 ? von : `${m}-01`, i === monate.length - 1 ? bis : monatsEnde(m)));
  if (l.offen && bis === l.bis && teile.at(-1).von < bis) {
    teile.at(-1).bis = tagPlus(bis, -1);
    teile.push(leer(bis, bis));
  }
  for (let i = p; i < q; i++) {
    const { b, tag } = l.v[i];
    const t = teile.find((x) => tag <= x.bis) || teile.at(-1);
    const { plus, kategorie } = einordnenBuchung(b, l);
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
  let saldo = saldoBei(l, p);
  for (const t of teile) {
    t.alterSaldo = saldo;
    saldo += t.einnahmen - t.ausgaben;
    t.neuerSaldo = saldo;
  }
  const s = {
    konto: l.a.iban ? `…${l.a.iban.slice(-4)}` : '', auszug: l.a.nummer || l.umsaetze ? l.a.bezeichnung : '', art: l.umsaetze ? 'umsaetze' : 'auszug',
    erstellt: l.erstellt, regelStand: l.stand, von, bis, teile,
  };
  GELESEN.set(s, { l, p, q });
  return s;
}

/**
 * Ergebnis von Kontoauszug.postbankPdf → nur Summen. Prüft auf den Cent: alter Saldo + Buchungen = neuer Saldo. Der
 * Auszug wird je Kalendermonat geteilt (Saldo am Monatsende aus den Buchungen davor), so gehören die Summen jeder Zeile
 * zu genau einem Monat (V26). Je Teil: Einnahmen und Ausgaben – eine Rücklastschrift mindert die Einnahmen – und die
 * Summen je Kategorie (`regeln`, sonst „Sonstige …“). Eine Buchung mit einem Tag knapp außerhalb des Zeitraums zählt
 * zum ersten oder letzten Teil. Umsätze (V27) tragen als `auszug` ihre Bezeichnung („Umsätze TT.MM.JJJJ HH:MM“); wurden
 * sie am letzten Tag ihres Zeitraums erstellt, ist dieser Tag ein eigener Teil. `eigene`: die eigenen Stichworte der
 * Kasse (eigeneRegeln, V28) – sie gelten vor `regeln`; `regelStand` nennt den Stand beider.
 * @returns {{ konto: string, auszug: string, art: 'auszug'|'umsaetze', erstellt: string, regelStand: string, von: string, bis: string, teile: object[] }}
 *   Beträge in Cent, Tage als JJJJ-MM-TT; `teile[].kategorien`: Map Name → { ein, aus } in Cent
 */
export function summenAus(a, { regeln = STANDARD_REGELN, eigene = [] } = {}) {
  const summe = a.buchungen.reduce((s, b) => s + b.cent, 0);
  if (a.alt + summe !== a.neu) {
    throw eingabe(`Die Summe stimmt nicht: alter Saldo ${euro(a.alt / 100)} und Buchungen ${euro(summe / 100)} ergeben nicht den neuen Saldo `
      + `${euro(a.neu / 100)}. Nichts gespeichert.`, 'summe');
  }
  const l = lesart(a, regeln, eigene);
  if (l.von > l.bis) throw eingabe('Der Zeitraum ist nicht lesbar (Ende vor dem Anfang). Nichts gespeichert.', 'datei');
  return summen(l, 0, l.v.length, l.von, l.bis);
}

/** PDF-Datei (Bytes) → Summen; verständliche Meldung, wenn es kein lesbarer Auszug der Postbank ist */
export function auszugLesen(bytes, optionen = {}) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length > MAX_BYTES) throw eingabe('Die Datei ist zu groß für einen Kontoauszug.', 'datei');
  if (String.fromCharCode(...b.subarray(0, 5)) !== '%PDF-') throw eingabe('Das ist keine PDF-Datei. Bitte den Kontoauszug oder die Umsätze als PDF aus dem Online-Banking laden.', 'datei');
  let a;
  try {
    a = Kontoauszug.postbankPdf(b);
  } catch (e) {
    throw eingabe(`Kein lesbarer Kontoauszug der Postbank: ${e.message}.`, 'datei');
  }
  return summenAus(a, optionen);
}

/** Reihenfolge beim Einlesen mehrerer Dateien: älterer Stand zuerst – so gewinnt der neueste (V27) */
const standVon = (s) => s.erstellt || `${s.bis}T24:00`;
export const reihenfolge = (x, y) => standVon(x).localeCompare(standVon(y)) || x.von.localeCompare(y.von);

/** Teil eines Auszugs als Vergleichsschlüssel – für neue Teile (Cent) und gespeicherte Zeilen (auszuegeAus) gleich */
const schluessel = (t, text) => [t.von, t.bis, t.alterSaldo, t.neuerSaldo, t.einnahmen, t.ausgaben, t.buchungen, text].join('|');
const schluesselNeu = (t) => schluessel(t, kategorienText(t.kategorien));
const schluesselAlt = (x) => schluessel({ ...x, alterSaldo: cent(x.alterSaldo), neuerSaldo: cent(x.neuerSaldo), einnahmen: cent(x.einnahmen), ausgaben: cent(x.ausgaben) },
  x.kategorienText);
/** Gespeicherte Zeilen genau wie die Teile von s – samt dem Stand der Regeln (V28; leer = nur die eingebauten) */
const gleicheTeile = (zeilen, s) => zeilen.length === s.teile.length && zeilen.every((x, i) => schluesselAlt(x) === schluesselNeu(s.teile[i])
  && (x.regeln || STANDARD_STAND) === (s.regelStand || STANDARD_STAND));

/** Gespeicherte Zeile einer Umsatzliste, deren Tag am Tag der Liste endet: Er kann unvollständig sein (V27) */
const offenerTag = (x) => x.von === x.bis && umsaetzeStand(x.auszug)?.tag === x.bis;
/** Stand einer gespeicherten Zeile mit offenem Tag: Tag und Uhrzeit ihrer Liste */
const standZeile = (x) => {
  const u = umsaetzeStand(x.auszug);
  return u ? `${u.tag}T${u.zeit}` : '';
};

/**
 * Lässt sich die gespeicherte Zeile x aus den Buchungen von t erklären? Ihr alter Saldo steht in t am Anfang ihres ersten
 * Tags (oder im Lauf dieses Tags), ihr neuer am Ende ihres letzten – bei einem offenen Tag reicht der Anfang. Ohne
 * Buchungen (nur Summen): an den Grenzen der Teile.
 */
function erklaert(t, x) {
  const alt = cent(x.alterSaldo);
  const neu = cent(x.neuerSaldo);
  const g = GELESEN.get(t);
  if (!g) {
    return t.teile.some((y) => y.von === x.von && y.alterSaldo === alt) && (offenerTag(x) || t.teile.some((y) => y.bis === x.bis && y.neuerSaldo === neu));
  }
  const { l, p, q } = g;
  for (let i = Math.max(p, anfangVon(l, x.von)); i <= Math.min(q, endeVon(l, x.von)); i++) {
    if (saldoBei(l, i) !== alt) continue;
    if (offenerTag(x)) return true;
    for (let j = Math.max(i, anfangVon(l, x.bis)); j <= Math.min(q, endeVon(l, x.bis)); j++) if (saldoBei(l, j) === neu) return true;
  }
  return false;
}

/**
 * Die gespeicherte Zeile x ist ein einzelner Tag an der Grenze von t, und die Salden passen aneinander: Schließt sie nur
 * an – oder steht ihr Tag schon in t? Solange sich der Saldo an dem Tag ändert, schließt sie an. Ändert er sich nicht
 * (am Feiertag keine Buchung, oder die Buchungen heben sich auf), zählt, ob t sie enthält: vom selben Saldo aus ebenso
 * viele Buchungen zum selben Saldo. Eine Zeile ohne Buchungen steht damit immer schon in t.
 */
function schliesstAn(t, x) {
  const saldo = cent(x.alterSaldo);
  if (saldo !== cent(x.neuerSaldo)) return true;
  const g = GELESEN.get(t);
  if (!g) return x.buchungen > 0 && !t.teile.some((y) => y.von === x.von && y.bis === x.bis && y.buchungen === x.buchungen);
  const { l, p, q } = g;
  for (let i = Math.max(p, anfangVon(l, x.von)); i + x.buchungen <= Math.min(q, endeVon(l, x.bis)); i++) {
    if (saldoBei(l, i) === saldo && saldoBei(l, i + x.buchungen) === saldo) return false;
  }
  return true;
}

/**
 * Den Zeitraum von t zwischen die gespeicherten Zeilen setzen (V27). Reicht eine Zeile von vorn in t hinein, beginnt t
 * nach ihr – an der Stelle, an der der Saldo von t ihren neuen Saldo erreicht (am liebsten am Ende ihres letzten Tags);
 * reicht eine von hinten hinein, endet t vor ihr – ebenso vor einem offenen Tag aus einer später erstellten Liste: Den
 * kennt die neuere besser. Zeilen ganz in t ersetzt t, wenn t sie auf den Cent erklärt. Ohne passende Stelle:
 * 'ueberschneidet'. Am selben Tag an der Grenze anzuschließen ist erlaubt (Auszüge der Bank).
 */
function platzieren(s, zeilen) {
  const g = GELESEN.get(s);
  const l = g?.l;
  let p = g ? g.p : 0;
  let q = g ? g.q : 0;
  let { von, bis } = s;
  const altBei = () => (l ? saldoBei(l, p) : s.teile[0].alterSaldo);
  const neuBei = () => (l ? saldoBei(l, q) : s.teile.at(-1).neuerSaldo);
  const neuer = (r) => offenerTag(r) && standZeile(r) > standVon(s);
  let gekuerzt = null;
  const hindernisse = [];
  // vorn: die Zeile, die vor t beginnt und am weitesten in t hineinreicht
  for (;;) {
    const x = zeilen.filter((r) => r.von < von && r.bis >= von).sort((r1, r2) => r2.bis.localeCompare(r1.bis))[0];
    if (!x || (x.bis === von && cent(x.neuerSaldo) === altBei())) break;
    if (x.bis >= bis) return { status: 'enthalten', mit: x };
    let stelle = null;
    if (l) for (let i = Math.min(q, endeVon(l, x.bis)); i >= Math.max(p, anfangVon(l, x.bis)) && stelle == null; i--) if (saldoBei(l, i) === cent(x.neuerSaldo)) stelle = i;
    if (stelle == null) {
      if (x.bis === von) break; // Grenztag wie bisher: erlaubt – passt der Saldo nicht, meldet die App eine Lücke
      return { status: 'ueberschneidet', mit: x };
    }
    von = stelle === endeVon(l, x.bis) ? tagPlus(x.bis, 1) : x.bis;
    p = stelle;
    gekuerzt = { ...gekuerzt, vorn: x.bis };
    if (von > bis) return { status: 'enthalten', mit: x };
  }
  // hinten: die Zeile, die in t beginnt und über t hinausreicht – oder ein neuerer offener Tag am Ende von t
  for (;;) {
    const x = zeilen.filter((r) => r.von >= von && r.von <= bis && (r.bis > bis || (r.bis === bis && neuer(r)))
      && !hindernisse.includes(r)).sort((r1, r2) => r1.von.localeCompare(r2.von))[0];
    if (!x) break;
    hindernisse.push(x);
    if (!neuer(x) && x.von === bis && cent(x.alterSaldo) === neuBei()) break;
    if (x.von === von) return { status: 'enthalten', mit: x };
    let stelle = null;
    if (l) for (let i = Math.max(p, anfangVon(l, x.von)); i <= Math.min(q, endeVon(l, x.von)) && stelle == null; i++) if (saldoBei(l, i) === cent(x.alterSaldo)) stelle = i;
    if (stelle == null) {
      if (x.von === bis && !neuer(x)) break; // Grenztag wie bisher
      return { status: 'ueberschneidet', mit: x };
    }
    bis = stelle === anfangVon(l, x.von) ? tagPlus(x.von, -1) : x.von;
    q = stelle;
    gekuerzt = { ...gekuerzt, hinten: x.von };
    if (von > bis) return { status: 'enthalten', mit: x };
  }
  const t = gekuerzt ? { ...summen(l, p, q, von, bis), konto: s.konto, auszug: s.auszug } : s;
  if (gekuerzt) GELESEN.set(t, { l, p, q });
  // Zeilen ganz in t: ersetzen, wenn t sie erklärt – außer sie schließen nur am selben Tag an oder sind neuer
  const alte = [];
  for (const x of zeilen) {
    if (x.von < t.von || x.bis > t.bis || neuer(x)) continue;
    if (x.bis === t.von && cent(x.neuerSaldo) === t.teile[0].alterSaldo && schliesstAn(t, x)) continue;
    if (x.von === t.bis && cent(x.alterSaldo) === t.teile.at(-1).neuerSaldo && schliesstAn(t, x)) continue;
    if (!erklaert(t, x)) return { status: 'ueberschneidet', mit: x };
    alte.push(x);
  }
  const vor = zeilen.filter((x) => !alte.includes(x) && x.bis <= t.von).at(-1);
  const luecke = vor && cent(vor.neuerSaldo) !== t.teile[0].alterSaldo ? { nach: vor.bis, vor: t.von } : null;
  const belegt = [...alte, ...hindernisse];
  const mit = belegt.length ? { von: belegt.reduce((m, x) => (x.von < m ? x.von : m), belegt[0].von), bis: belegt.reduce((m, x) => (x.bis > m ? x.bis : m), belegt[0].bis) } : null;
  return { status: 'neu', s: t, alte, gleich: gleicheTeile(alte, t), luecke, gekuerzt, mit };
}

/**
 * Wohin gehört der Auszug? `vorhandene`: alle eingelesenen Auszüge (auszuegeAus). Gehört das Konto schon zu einem
 * anderen Verband, kommt er dorthin (`umgeleitet`) – die App schlägt vor statt nachzufragen (V15).
 * status: 'neu' | 'doppelt' (schon genauso eingelesen) | 'ersetzen' (`alte`: die Zeilen, die archiviert werden – derselbe
 * Auszug anders gespeichert, etwa vor V26 ohne Kategorien (`gleicherAuszug`), oder ein neuerer, längerer Zeitraum, V27) |
 * 'enthalten' (liegt ganz in einem eingelesenen Zeitraum, `mit`) | 'ueberschneidet' (passt nicht zu `mit`) |
 * 'anderesKonto' (der Verband hat schon Auszüge eines anderen Kontos). Bei 'neu' und 'ersetzen': `s` – was gespeichert
 * wird, gekürzt um schon Eingelesenes (`gekuerzt`: { vorn, hinten }) – und `luecke`, wenn der alte Saldo nicht zum
 * Auszug davor passt.
 */
export function einordnen(s, verband, vorhandene = []) {
  const anderer = s.konto ? vorhandene.find((x) => x.konto === s.konto && !gleich(x.verband, verband)) : null;
  const ziel = anderer ? anderer.verband : verband;
  const eigene = vorhandene.filter((x) => gleich(x.verband, ziel));
  const fremd = s.konto ? eigene.find((x) => x.konto && x.konto !== s.konto) : null;
  if (fremd) return { status: 'anderesKonto', verband: ziel, konto: fremd.konto };
  // derselbe Auszug (gleiche Bezeichnung): genauso gespeichert → doppelt; mit denselben Salden am Anfang und Ende → ersetzen
  let gleiche = s.auszug ? eigene.filter((x) => x.auszug === s.auszug) : [];
  if (gleiche.length && gleicheTeile(gleiche, s)) return { status: 'doppelt', verband: ziel };
  if (gleiche.length && (cent(gleiche[0].alterSaldo) !== s.teile[0].alterSaldo || cent(gleiche.at(-1).neuerSaldo) !== s.teile.at(-1).neuerSaldo)) gleiche = [];
  const e = platzieren(s, eigene.filter((x) => !gleiche.includes(x)));
  if (e.status !== 'neu') return { status: e.status, verband: ziel, mit: e.mit };
  // nichts Neues: genau so gespeichert – oder, abgeschnitten um Eingelesenes, der Rest genau so (etwa eine ältere Liste)
  if (!gleiche.length && e.alte.length && e.gleich) return e.gekuerzt ? { status: 'enthalten', verband: ziel, mit: e.mit } : { status: 'doppelt', verband: ziel };
  const alte = [...gleiche, ...e.alte];
  return {
    status: alte.length ? 'ersetzen' : 'neu', verband: ziel, s: e.s, alte, umgeleitet: !!anderer, luecke: e.luecke, gekuerzt: e.gekuerzt,
    gleicherAuszug: !!gleiche.length,
  };
}

/** Zeilen für das Blatt „Kontoauszuege“ – je Teil (Kalendermonat) eine, mit den Summen je Kategorie */
export function zeilenFuer(s, verband) {
  return s.teile.map((t) => ({
    verband, konto: s.konto, auszug: s.auszug, von: t.von, bis: t.bis, alterSaldo: betrag(t.alterSaldo), neuerSaldo: betrag(t.neuerSaldo),
    einnahmen: betrag(t.einnahmen), ausgaben: betrag(t.ausgaben), buchungen: String(t.buchungen), kategorien: kategorienText(t.kategorien),
    regeln: s.regelStand || '',
  }));
}

/**
 * Dieselben Buchungen mit anderen eigenen Stichworten neu eingeordnet (V28) – etwa wenn das Konto zur anderen Kasse
 * gehört. Ohne gelesene Buchungen (Kopie der Summen) bleibt s, wie es ist.
 */
export function neuEingeordnet(s, eigene = []) {
  const g = GELESEN.get(s);
  if (!g) return s;
  const l = lesart(g.l.a, g.l.regeln, eigene);
  const t = { ...summen(l, g.p, g.q, s.von, s.bis), konto: s.konto, auszug: s.auszug };
  GELESEN.set(t, { l, p: g.p, q: g.q });
  return t;
}

/** Kurzer Name für Meldungen: „Auszug 12/2026“, „Umsätze 01.12.2026–21.12.2026“ oder „Auszug 01.12.2026–15.12.2026“ */
export const auszugName = (s) => (s.art === 'umsaetze' || istUmsaetze(s.auszug) ? `Umsätze ${deutsch(s.von)}–${deutsch(s.bis)}`
  : s.auszug ? `Auszug ${s.auszug}` : `Auszug ${deutsch(s.von)}–${deutsch(s.bis)}`);
export { deutsch as datumText };
