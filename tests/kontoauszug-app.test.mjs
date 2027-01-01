// Ausführen: node tests/kontoauszug-app.test.mjs
// Kontoauszug in der App (V25): Die Abschrift der Apps-Script-Dateien passt und läuft als ES-Modul (strikter Modus); vom
// Auszug bleiben nur Summen (auch über den Jahreswechsel); Einordnen (neu, doppelt, überschneidet, anderes Konto,
// umgeleitet, Lücke); Umsätze laufend einlesen (V27: ersetzen, enthalten, vorn und hinten abschneiden, offener Tag);
// eigene Stichworte je Kasse (V28: Regeln, Stand, längstes gewinnt, neu einordnen, veraltet); Stand je Verband und das Zusammenspiel mit Kassenbuch und Jahresabrechnung. Zuletzt der ganze Weg
// im Nachbau: In „Vorstand-Daten“ landen nur Summen – kein Name, kein Verwendungszweck, nichts anderswo.
// Alle Namen, Konten und Beträge sind frei erfunden.
import { readFileSync } from 'node:fs';
import { pdfBauen, auszugBauen, umsaetzeBauen } from './pdf-bauen.mjs';
import { summenAus, auszugLesen, einordnen, zeilenFuer, auszugName, reihenfolge, neuEingeordnet, STANDARD_REGELN, SONSTIGE } from '../js/vorstand/kontoauszug.js';
import { Kontoauszug } from '../js/vorstand/kontoauszug-skript.js';
import {
  auszuegeAus, auszugStand, auszuegeVon, kassen, finanzenAusZeilen, kategorienText, kategorienAus, kontoMonate, kontoKategorien, kategorieMonate,
  kontoZeitraeume, NICHT_ZUGEORDNET, monatsEnde, istUmsaetze, umsaetzeStand, auszugTitel, eigeneRegeln, regelnStand, STANDARD_STAND, stichworteAus,
  STICHWORT_MIN, auszuegeVeraltet,
} from '../js/vorstand/finanzen.js';
import { datensatzZuZeile, spaltenVon } from '../js/vorstand/schema.js';
import { erzeugeDemo } from '../js/backend/demo.js';

let ok = 0;
let fehler = 0;
const pruefe = (name, b, info = '') => (b ? ok++ : (fehler++, console.error('✗', name, info)));
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);
const wirft = (name, fn, muster, grund = '') => {
  try {
    fn();
    pruefe(name, false, 'kein Fehler');
  } catch (e) {
    pruefe(name, muster.test(e.message) && e.code === 'eingabe' && (!grund || e.grund === grund), `${e.code} ${e.grund} ${e.message}`);
  }
};

// ---- Abschrift der Skripte (tools/kontoauszug_modul.py)
const modul = readFileSync(new URL('../js/vorstand/kontoauszug-skript.js', import.meta.url), 'utf8');
let rest = modul;
for (const q of ['PdfText.gs', 'Kontoauszuege.gs']) {
  const gs = readFileSync(new URL(`../apps-script/${q}`, import.meta.url), 'utf8').replace(/\n+$/, '');
  pruefe(`Abschrift enthält ${q} unverändert (sonst: python3 tools/kontoauszug_modul.py)`, modul.includes(gs));
  rest = rest.replace(gs, '');
}
pruefe('… sonst nur Kommentare und der Export am Ende', rest.split('\n').every((z) => !z.trim() || z.startsWith('//') || z === 'export { PdfText, Kontoauszug };')
  && modul.trimEnd().endsWith('export { PdfText, Kontoauszug };'));
pruefe('… läuft als ES-Modul im strikten Modus', typeof Kontoauszug.postbankPdf === 'function');

// ---- Auszug lesen: nur Summen
const KONTO = 'DE00 1234 5678 9012 3456 78';
const b = (tag, cent, name, zweck, jahr = 2026) => ({
  tag, jahr, cent, zeilen: [cent < 0 ? 'SEPA Überweisung an' : 'SEPA Überweisung von', name, 'Verwendungszweck/ Kundenreferenz', zweck],
});
const pdf = (o, optionen = {}) => auszugBauen({ anlage: false, iban: KONTO, ...o }, optionen);
const NOV = [b('03.11.', 12000, 'Erich Erfunden', 'AH Beitrag 2026'), b('10.11.', -4550, 'Druckerei Beispiel', 'Rechnung 77'),
  b('20.11.', 5000, 'Frieda Fiktiv', 'Spende Stiftungsfest')];
const nov = { nummer: '11', von: '01.11.2026', bis: '30.11.2026', altPer: '31.10.2026', alt: 250000, buchungen: NOV };
const s1 = auszugLesen(pdf(nov));
gleich('Summen eines Auszugs: Konto (letzte vier Stellen), Nummer, Zeitraum', [s1.konto, s1.auszug, s1.von, s1.bis, s1.teile.length], ['…5678', '11/2026', '2026-11-01', '2026-11-30', 1]);
const teilKurz = (t) => ({ von: t.von, bis: t.bis, alterSaldo: t.alterSaldo, neuerSaldo: t.neuerSaldo, einnahmen: t.einnahmen, ausgaben: t.ausgaben, buchungen: t.buchungen });
gleich('… Saldo, Einnahmen, Ausgaben, Zahl der Buchungen (Cent)', teilKurz(s1.teile[0]),
  { von: '2026-11-01', bis: '2026-11-30', alterSaldo: 250000, neuerSaldo: 262450, einnahmen: 17000, ausgaben: 4550, buchungen: 3 });
gleich('… Summen je Kategorie (V26): Beitrag, Spende, Druck – aus Verwendungszweck und Gegenseite', Object.fromEntries(s1.teile[0].kategorien),
  { Mitgliedsbeiträge: { ein: 12000, aus: 0 }, 'Druck und Porto': { ein: 0, aus: 4550 }, Spenden: { ein: 5000, aus: 0 } });
pruefe('… nichts aus den Buchungen: kein Name, kein Verwendungszweck, keine IBAN', !/Erich|Erfunden|Druckerei|Frieda|Fiktiv|Spende|Beitrag|Rechnung|DE00/.test(JSON.stringify(s1)),
  JSON.stringify(s1));
gleich('… Name für Meldungen', [auszugName(s1), auszugName({ ...s1, auszug: '' })], ['Auszug 11/2026', 'Auszug 01.11.2026–30.11.2026']);
pruefe('… summenAus mit dem Ergebnis des Skripts ist dasselbe', JSON.stringify(summenAus(Kontoauszug.postbankPdf(pdf(nov)))) === JSON.stringify(s1));

// über den Jahreswechsel: an der Grenze geteilt, Saldo am 31.12. aus den Buchungen davor
const WECHSEL = [b('20.12.', 10000, 'Erich Erfunden', 'Spende'), b('28.12.', -2500, 'Beispiel Getränke', 'Kneipe'),
  b('05.01.', 3000, 'Frieda Fiktiv', 'AH Beitrag 2027', 2027), b('12.01.', -1000, 'Beispielbank', 'Entgelt', 2027)];
const wechsel = { nummer: '1', von: '15.12.2026', bis: '15.01.2027', altPer: '14.12.2026', alt: 262450, buchungen: WECHSEL };
const s2 = auszugLesen(pdf(wechsel));
gleich('Über den Jahreswechsel: zwei Teile, Saldo am 31.12. aus den Buchungen davor', s2.teile.map((t) => [t.von, t.bis, t.alterSaldo, t.neuerSaldo, t.einnahmen, t.ausgaben, t.buchungen]),
  [['2026-12-15', '2026-12-31', 262450, 269950, 10000, 2500, 2], ['2027-01-01', '2027-01-15', 269950, 271950, 3000, 1000, 2]]);
gleich('… ein Auszug, Nummer aus dem Jahr des Endes', [s2.auszug, s2.von, s2.bis], ['1/2027', '2026-12-15', '2027-01-15']);

// was nicht passt, wird nicht gespeichert – als Hinweis an die Person (code „eingabe“), nicht als Programmfehler
wirft('Summe stimmt nicht: nichts gespeichert', () => auszugLesen(pdf({ ...nov, neu: 262451 })), /Summe stimmt nicht.*Nichts gespeichert/, 'summe');
wirft('keine PDF-Datei (etwa eine CSV)', () => auszugLesen(new TextEncoder().encode('Buchungstag;Betrag\n01.11.2026;12,00\n')), /keine PDF-Datei/, 'datei');
wirft('PDF ohne Kontoauszug', () => auszugLesen(pdfBauen([{ texte: [{ x: 60, y: 80, text: 'Rechnung Nr. 5' }] }])), /Kein lesbarer Kontoauszug/, 'datei');
wirft('verschlüsseltes PDF', () => auszugLesen(pdf(nov, { verschluesselt: true })), /Kein lesbarer Kontoauszug/, 'datei');
wirft('zu große Datei', () => auszugLesen(new Uint8Array(21 * 1024 * 1024)), /zu groß/, 'datei');

// ---- Zeilen fürs Blatt „Kontoauszuege“
const z2 = zeilenFuer(s2, 'AHV');
gleich('Zeilen: je Teil eine, Beträge in Euro mit Punkt, Tage als JJJJ-MM-TT', z2.map((r) => [r.verband, r.konto, r.auszug, r.von, r.bis, r.alterSaldo, r.neuerSaldo, r.einnahmen, r.ausgaben, r.buchungen]),
  [['AHV', '…5678', '1/2027', '2026-12-15', '2026-12-31', '2624.50', '2699.50', '100.00', '25.00', '2'],
    ['AHV', '…5678', '1/2027', '2027-01-01', '2027-01-15', '2699.50', '2719.50', '30.00', '10.00', '2']]);
pruefe('… passen ins Schema', z2.every((r) => datensatzZuZeile('Kontoauszuege', r).length === spaltenVon('Kontoauszuege').length));
let andererVerband = '';
try { datensatzZuZeile('Kontoauszuege', { ...z2[0], verband: 'Aktivitas' }); } catch (e) { andererVerband = e.message; }
pruefe('… nur AHV und HBV', /nicht erlaubt/.test(andererVerband), andererVerband);

// ---- Einordnen
const ahv = (s) => auszuegeAus(zeilenFuer(s, 'AHV'));
const vorhanden = ahv(s1);
const kurz = (e) => ({ status: e.status, verband: e.verband, umgeleitet: e.umgeleitet, luecke: e.luecke, alte: e.alte?.length, gekuerzt: e.gekuerzt });
gleich('Einordnen: neu, schließt an (keine Lücke)', kurz(einordnen(s2, 'AHV', vorhanden)), { status: 'neu', verband: 'AHV', umgeleitet: false, luecke: null, alte: 0, gekuerzt: null });
pruefe('… gespeichert wird der Auszug selbst (nicht gekürzt)', einordnen(s2, 'AHV', vorhanden).s === s2);
gleich('… derselbe Auszug noch einmal: doppelt', einordnen(s1, 'AHV', vorhanden).status, 'doppelt');
gleich('… derselbe Zeitraum ohne Nummer: doppelt', einordnen({ ...s1, auszug: '' }, 'AHV', vorhanden).status, 'doppelt');
const teil = (von, bis, alterSaldo = 262450) => ({ von, bis, alterSaldo, neuerSaldo: alterSaldo, einnahmen: 0, ausgaben: 0, buchungen: 0 });
const quer = { konto: '…5678', auszug: '12/2026', von: '2026-11-15', bis: '2026-12-10', teile: [teil('2026-11-15', '2026-12-10')] };
const ue = einordnen(quer, 'AHV', vorhanden);
gleich('… überschneidet sich mit einem eingelesenen', [ue.status, ue.mit?.auszug], ['ueberschneidet', '11/2026']);
const grenze = { konto: '…5678', auszug: '12/2026', von: '2026-11-30', bis: '2026-12-14', teile: [teil('2026-11-30', '2026-12-14')] };
gleich('… gleicher Tag an der Grenze ist erlaubt', einordnen(grenze, 'AHV', vorhanden).status, 'neu');
gleich('… zweites Konto für denselben Verband: abgelehnt', einordnen({ ...s2, konto: '…1111' }, 'AHV', vorhanden), { status: 'anderesKonto', verband: 'AHV', konto: '…5678' });
gleich('… Konto gehört zum anderen Verband: dorthin (vorgeschlagen, nicht gefragt)', kurz(einordnen(s2, 'HBV', vorhanden)), { status: 'neu', verband: 'AHV', umgeleitet: true, luecke: null, alte: 0, gekuerzt: null });
const dez = { konto: '…5678', auszug: '12/2026', von: '2026-12-01', bis: '2026-12-31', teile: [teil('2026-12-01', '2026-12-31', 300000)] };
gleich('… alter Saldo passt nicht zum Auszug davor: Lücke gemeldet, trotzdem neu', kurz(einordnen(dez, 'AHV', vorhanden)),
  { status: 'neu', verband: 'AHV', umgeleitet: false, luecke: { nach: '2026-11-30', vor: '2026-12-01' }, alte: 0, gekuerzt: null });
gleich('… ohne eingelesene: neu', einordnen(s1, 'HBV', []).status, 'neu');

// ---- Stand je Verband
const alle = auszuegeAus([...zeilenFuer(s2, 'AHV'), ...zeilenFuer(s1, 'AHV')]);
const st = auszugStand(alle, 'AHV');
gleich('Stand: Saldo und Tag des jüngsten Auszugs, Summen im Jahr dieses Auszugs (ab 1. Januar)', [st.stand, st.kontostand, st.jahr, st.ab, st.einnahmenJahr, st.ausgabenJahr, st.luecke, st.konto],
  ['2027-01-15', 2719.5, 2027, '2027-01-01', 30, 10, null, '…5678']);
const nurNov = auszugStand(ahv(s1), 'AHV');
gleich('… erst ab November eingelesen: Summen „seit“ dem ersten Tag', [nurNov.jahr, nurNov.ab, nurNov.einnahmenJahr, nurNov.ausgabenJahr], [2026, '2026-11-01', 170, 45.5]);
const mitLuecke = auszugStand(auszuegeAus([...zeilenFuer(s1, 'AHV'), { verband: 'AHV', konto: '…5678', auszug: '12/2026', von: '2026-12-01', bis: '2026-12-31',
  alterSaldo: '3000.00', neuerSaldo: '3100.00', einnahmen: '100.00', ausgaben: '0.00', buchungen: '1' }]), 'AHV');
gleich('… Lücke: Summen erst ab dem Auszug danach, Lücke genannt', [mitLuecke.ab, mitLuecke.einnahmenJahr, mitLuecke.luecke], ['2026-12-01', 100, { nach: '2026-11-30', vor: '2026-12-01' }]);
const jan = auszuegeAus([{ verband: 'HBV', konto: '…4321', auszug: '12/2026', von: '2026-12-01', bis: '2026-12-20', alterSaldo: '100', neuerSaldo: '150', einnahmen: '50', ausgaben: '0', buchungen: '1' },
  { verband: 'HBV', konto: '…4321', auszug: '1/2027', von: '2027-01-05', bis: '2027-01-31', alterSaldo: '150', neuerSaldo: '140', einnahmen: '0', ausgaben: '10', buchungen: '1' }]);
gleich('… schließt lückenlos ans Vorjahr an: Summen fürs ganze Jahr', [auszugStand(jan, 'HBV').ab, auszugStand(jan, 'HBV').ausgabenJahr], ['2027-01-01', 10]);
gleich('… Verband ohne Auszüge: kein Stand', auszugStand(alle, 'HBV'), null);
gleich('Zeilen aus der Tabelle: Zahlen mit Komma oder Punkt, ohne Tag weggelassen, nach Datum sortiert',
  auszuegeAus([{ verband: 'AHV', von: '01.02.2027', bis: '28.02.2027', alterSaldo: '1.234,56', neuerSaldo: '1300.5', einnahmen: '70', ausgaben: '4,06', buchungen: '3' },
    { verband: 'AHV', von: '', bis: '2027-01-31' }, { verband: 'AHV', von: '2027-01-01', bis: '2027-01-31', alterSaldo: '1000', neuerSaldo: '1234.56' }])
    .map((a) => [a.von, a.bis, a.alterSaldo, a.neuerSaldo, a.ausgaben, a.buchungen]),
  [['2027-01-01', '2027-01-31', 1000, 1234.56, 0, 0], ['2027-02-01', '2027-02-28', 1234.56, 1300.5, 4.06, 3]]);
gleich('Liste: jüngster zuerst, Auszug über den Jahreswechsel als einer', auszuegeVon(alle, 'AHV').map((a) => [a.auszug, a.von, a.bis, a.teile.length, a.neuerSaldo, a.einnahmen, a.buchungen]),
  [['1/2027', '2026-12-15', '2027-01-15', 2, 2719.5, 130, 4], ['11/2026', '2026-11-01', '2026-11-30', 1, 2624.5, 170, 3]]);

// ---- Kassen: der jüngste Stand gilt
const STAND = ['verband', 'stand', 'kontostand', 'einnahmenJahr', 'ausgabenJahr', 'offeneBeitraege', 'offenerBetrag'];
const JAHRE = ['verband', 'jahr', 'kontostand', 'darlehen', 'einnahmen', 'ausgaben'];
const fu = (stand) => finanzenAusZeilen([STAND, ['AHV', stand, 1000, 300, 100, 4, 480]], [], [JAHRE, ['HBV', 2026, 5000, 2000, 100, 50]]);
const k1 = kassen({ ...fu('2027-01-10'), auszuege: alle }, { immer: ['AHV', 'HBV'] });
gleich('Kasse: Auszug jünger als das Kassenbuch – sein Saldo und seine Summen, offene Beiträge weiter aus dem Kassenbuch',
  k1.map((v) => [v.verband, v.quelle, v.stand, v.kontostand, v.einnahmenJahr, v.offeneBeitraege, v.mitKassenbuch]),
  [['AHV', 'kontoauszug', '2027-01-15', 2719.5, 30, 4, true], ['HBV', 'jahresabschluss', '31.12.2026', 5000, 100, 0, false]]);
const k2 = kassen({ ...fu('17.01.2027'), auszuege: alle });
gleich('… Kassenbuch jünger (Tag wie in Google Tabellen): bleibt, der Auszug steht nur dabei', [k2[0].quelle, k2[0].kontostand, k2[0].auszug?.stand], ['kassenbuch', 1000, '2027-01-15']);
gleich('… gleicher Tag: das Kassenbuch (mit Kategorien) gilt', kassen({ ...fu('2027-01-15'), auszuege: alle })[0].quelle, 'kassenbuch');
const hbvAuszug = auszuegeAus(zeilenFuer({ ...s1, konto: '…4321', auszug: '3/2027', teile: [{ ...s1.teile[0], von: '2027-03-01', bis: '2027-03-31' }] }, 'HBV'));
const k3 = kassen({ ...fu('2027-01-10'), auszuege: [...alle, ...hbvAuszug] }).find((v) => v.verband === 'HBV');
gleich('… Verband mit Jahresabrechnung: Auszug jünger – sein Saldo, Darlehen vom 31.12. dabei', [k3.quelle, k3.stand, k3.kontostand, k3.darlehen, k3.darlehenJahr, k3.ab],
  ['kontoauszug', '2027-03-31', 2624.5, 2000, 2026, '2027-03-01']);
gleich('… ohne alles: Karten für AHV und HBV, leer', kassen({ verbaende: [], kategorien: [], jahre: [] }, { immer: ['AHV', 'HBV'] }).map((v) => `${v.verband}:${v.quelle}:${v.kontostand}`),
  ['AHV:leer:null', 'HBV:leer:null']);
gleich('… nur Auszüge: Karte aus dem Auszug', kassen({ verbaende: [], kategorien: [], jahre: [], auszuege: alle }).map((v) => `${v.verband}:${v.quelle}:${v.kontostand}`),
  ['AHV:kontoauszug:2719.5']);

// ---- Monate und Kategorien (V26)
const tag = (t) => { const [d, m, j] = t.split('.').map(Number); return new Date(j, m - 1, d, 12); };
const buchung = (datum, cent, vorgang, zweck, gegenseite = 'Beispiel GmbH') => ({ datum: tag(datum), cent, vorgang, zweck, gegenseite, mandat: '' });
const roh = (von, bis, alt, buchungen, nummer = '9') => ({
  quelle: 'pdf', nummer, bezeichnung: `${nummer}/${tag(bis).getFullYear()}`, iban: 'DE00123456789012345678', von: tag(von), bis: tag(bis), alt,
  neu: alt + buchungen.reduce((n, b) => n + b.cent, 0), buchungen,
});
const ueberMonate = roh('15.10.2026', '14.12.2026', 100000, [
  buchung('20.10.2026', 12000, 'SEPA Überweisung von', 'AH Beitrag 2026'),
  buchung('03.11.2026', -2500, 'SEPA Überweisung an', 'Versicherungsbeitrag Haftpflicht'),
  buchung('05.11.2026', -1750, 'SEPA Lastschrifteinzug von', 'Rundfunkbeitrag'),
  buchung('10.11.2026', -9800, 'SEPA Überweisung an', 'Bundesbeitrag 2026 - 2/2', 'Beispielbund e. V.'),
  buchung('30.11.2026', -1240, 'Entgelt', 'Kontoführung'),
  buchung('02.12.2026', -12450, 'SEPA Lastschrift Retoure (s. Anlage)', 'OAMT+120,00 CHGS+4,50 AH Beitrag 2026'),
  buchung('05.12.2026', 3000, 'SEPA Überweisung von', 'Danke'),
  buchung('06.12.2026', -700, 'SEPA Überweisung an', 'Auslagen'),
]);
const sq = summenAus(ueberMonate);
gleich('Je Kalendermonat geteilt: Grenzen, Salden auf den Cent, Buchungen je Teil', sq.teile.map((t) => [t.von, t.bis, t.alterSaldo, t.neuerSaldo, t.buchungen]),
  [['2026-10-15', '2026-10-31', 100000, 112000, 1], ['2026-11-01', '2026-11-30', 112000, 96710, 4], ['2026-12-01', '2026-12-14', 96710, 86560, 3]]);
gleich('… Kategorien nach den Regeln: Versicherung vor Verband, Rundfunkbeitrag als Abgabe, Bundesbeitrag als Verbandsbeitrag', Object.fromEntries(sq.teile[1].kategorien),
  { Versicherungen: { ein: 0, aus: 2500 }, 'Steuern und Abgaben': { ein: 0, aus: 1750 }, 'Beiträge an Verbände': { ein: 0, aus: 9800 }, Bankgebühren: { ein: 0, aus: 1240 } });
gleich('… Rücklastschrift mindert die Beiträge (keine Ausgabe), Unbekanntes als „Sonstige …“', [Object.fromEntries(sq.teile[2].kategorien), sq.teile[2].einnahmen, sq.teile[2].ausgaben],
  [{ Mitgliedsbeiträge: { ein: -12450, aus: 0 }, [SONSTIGE.ein]: { ein: 3000, aus: 0 }, [SONSTIGE.aus]: { ein: 0, aus: 700 } }, -9450, 700]);
const draussen = summenAus(roh('01.12.2026', '31.12.2026', 5000, [buchung('30.11.2026', 100, 'Gutschrift', 'Spende'), buchung('02.01.2027', -50, 'Entgelt', 'Porto')]));
gleich('… Buchung mit einem Tag knapp außerhalb: zum ersten bzw. letzten Teil', draussen.teile.map((t) => [t.von, t.bis, t.buchungen, t.neuerSaldo]), [['2026-12-01', '2026-12-31', 2, 5050]]);
pruefe('… eigene Regeln statt der Standard-Regeln', summenAus(ueberMonate, { regeln: [{ kategorie: 'Alles', stichworte: ['SEPA'], nur: '' }] }).teile[0].kategorien.has('Alles'));
pruefe('Standard-Regeln: zuerst die drei des Kassenbuch-Skripts', STANDARD_REGELN.slice(0, 2).map((r) => r.kategorie).join() === 'Mitgliedsbeiträge,Spenden'
  && STANDARD_REGELN.find((r) => r.kategorie === 'Bankgebühren'));

const zq = zeilenFuer(sq, 'AHV');
gleich('Zeilen mit den Kategorien als Text, sortiert', zq[1].kategorien, 'Bankgebühren=0.00/12.40; Beiträge an Verbände=0.00/98.00; Steuern und Abgaben=0.00/17.50; Versicherungen=0.00/25.00');
gleich('Kategorien-Text: Trennzeichen im Namen ersetzt, zurückgelesen in Euro', [kategorienText({ 'A;B=C': { ein: 150, aus: 0 } }), kategorienAus('X=1.50/0.25; kaputt; =2/3; Y = 0/4')],
  ['A B C=1.50/0.00', [{ name: 'X', ein: 1.5, aus: 0.25 }, { name: 'Y', ein: 0, aus: 4 }]]);
const gq = auszuegeAus(zq);
gleich('… aus der Tabelle gelesen', gq[2].kategorien, [{ name: 'Mitgliedsbeiträge', ein: -124.5, aus: 0 }, { name: SONSTIGE.aus, ein: 0, aus: 7 }, { name: SONSTIGE.ein, ein: 30, aus: 0 }]);
gleich('Einordnen: derselbe Auszug, genauso gespeichert – doppelt', einordnen(sq, 'AHV', gq).status, 'doppelt');
const alt25 = auszuegeAus(zq.map((z) => ({ ...z, kategorien: '', id: `alt-${z.von}` })));
const ers = einordnen(sq, 'AHV', alt25);
gleich('… vor V26 ohne Kategorien gespeichert – ersetzen (alte Zeilen archivieren)', [ers.status, ers.alte.map((x) => x.id)], ['ersetzen', alt25.map((x) => x.id)]);
const jahresteil = auszuegeAus([{ verband: 'AHV', konto: '…5678', auszug: '9/2026', von: '2026-10-15', bis: '2026-12-14', alterSaldo: '1000.00', neuerSaldo: '865.60', einnahmen: '150.00', ausgaben: '284.40', buchungen: '8', id: 'v25' }]);
gleich('… als eine Zeile über drei Monate (V25) – ersetzen', [einordnen(sq, 'AHV', jahresteil).status, einordnen(sq, 'AHV', jahresteil).alte?.[0]?.id], ['ersetzen', 'v25']);
const fremdeSalden = auszuegeAus(zq.map((z) => ({ ...z, alterSaldo: '1.00' })));
gleich('… gleiche Nummer, aber andere Salden – kein Ersetzen, sondern Überschneidung', einordnen(sq, 'AHV', fremdeSalden).status, 'ueberschneidet');

// Konto im Verlauf: Monate, Stand am Monatsende, Lücken
const reihe = auszuegeAus([...zq, ...zeilenFuer(summenAus(roh('01.02.2027', '20.02.2027', 86560, [buchung('10.02.2027', 2000, 'Gutschrift', 'Spende')], '2')), 'AHV')]);
const km = kontoMonate(reihe, 'AHV');
gleich('Monate: auch ohne Auszug (Januar), Stand am Ende, laufender Monat', km.map((m) => [m.monat, m.einnahmen, m.ausgaben, m.anfang, m.kontostand, m.ohneAuszug, m.luecke, m.laufend]),
  [['2026-10', 120, 0, 1000, 1120, false, false, false], ['2026-11', 0, 152.9, 1120, 967.1, false, false, false],
    ['2026-12', -94.5, 7, 967.1, 865.6, false, false, false], ['2027-01', 0, 0, 865.6, 865.6, true, false, false], ['2027-02', 20, 0, 865.6, 885.6, false, false, true]]);
gleich('… Stand des laufenden Monats: Tag des letzten Auszugs', km.at(-1).stand, '2027-02-20');
const mitLuecke2 = kontoMonate(auszuegeAus([...zq, ...zeilenFuer(summenAus(roh('01.02.2027', '28.02.2027', 99999, [], '2')), 'AHV')]), 'AHV');
gleich('… Lücke: Januar unbekannt, Februar mit eigenem Anfang', mitLuecke2.slice(3).map((m) => [m.monat, m.kontostand, m.luecke, m.anfang]),
  [['2027-01', null, true, null], ['2027-02', 999.99, false, 999.99]]);
gleich('Kategorien im Zeitraum, größte zuerst', kontoKategorien(reihe, 'AHV', ['2026-11', '2026-12']).map((k) => [k.name, k.einnahmen, k.ausgaben]),
  [['Beiträge an Verbände', 0, 98], ['Sonstige Einnahmen', 30, 0], ['Versicherungen', 0, 25], ['Steuern und Abgaben', 0, 17.5], ['Bankgebühren', 0, 12.4],
    ['Sonstige Ausgaben', 0, 7], ['Mitgliedsbeiträge', -124.5, 0]]);
gleich('… ohne Kategorien gespeichert (vor V26): „Nicht zugeordnet“', kontoKategorien(jahresteil, 'AHV', ['2026-12']), [{ name: NICHT_ZUGEORDNET, einnahmen: 150, ausgaben: 284.4 }]);
gleich('Eine Kategorie je Monat', kategorieMonate(reihe, 'AHV', 'Mitgliedsbeiträge', ['2026-10', '2026-11', '2026-12']).map((m) => [m.monat, m.einnahmen, m.ausgaben]),
  [['2026-10', 120, 0], ['2026-11', 0, 0], ['2026-12', -124.5, 0]]);
gleich('Zeiträume: 12 Monate, dann die Jahre (24 Monate erst ab mehr als 12)', kontoZeitraeume(km).map((z) => [z.id, z.monate.length]), [['12', 5], ['2027', 2], ['2026', 3]]);
gleich('Monatsende auch im Schaltjahr', [monatsEnde('2028-02'), monatsEnde('2026-12')], ['2028-02-29', '2026-12-31']);

// ---- Umsätze als PDF (V27): laufend einlesen – neuere ersetzen ältere, Eingelesenes wird abgeschnitten, nie doppelt
{
  const U = (tag, cent, name, zweck) => ({ tag, cent, name, zweck, vorgang: cent < 0 ? 'SEPA Überweisung' : 'SEPA Gutschrift' });
  const alsAuszug = (b) => ({ tag: b.tag.slice(0, 6), jahr: Number(b.tag.slice(6)), cent: b.cent,
    zeilen: [b.cent < 0 ? 'SEPA Überweisung an' : 'SEPA Überweisung von', b.name, 'Verwendungszweck/ Kundenreferenz', b.zweck] });
  const summeU = (l) => l.reduce((n, x) => n + x.cent, 0);
  const NOV_ALT = 400000;
  const FRUEH = [U('05.11.2026', 2000, 'Erich Erfunden', 'Spende')];
  const NOV_U = [U('26.11.2026', 12000, 'Frieda Fiktiv', 'AH Beitrag 2026'), U('28.11.2026', -3000, 'Beispiel Getränke', 'Kneipe')];
  const NOV_NEU = NOV_ALT + summeU([...FRUEH, ...NOV_U]);
  const DEZ_U = [U('03.12.2026', 12000, 'Hans Hilfreich', 'AH Beitrag 2026'), U('09.12.2026', -999, 'Webhoster Beispiel', 'Hosting Dezember'),
    U('14.12.2026', -4550, 'Druckerei Beispiel', 'Druck Einladung'), U('18.12.2026', -2500, 'Beispiel Post', 'Briefmarken')];
  const SPAETER = [U('18.12.2026', -750, 'Beispiel Post', 'Porto nachgereicht'), U('21.12.2026', 5000, 'Gönner Beispiel', 'Spende'),
    U('22.12.2026', -1240, 'Beispielbank', 'Entgelt Kontoführung')];
  const umsatz = (von, bis, erstellt, um, alt, buchungen, iban = KONTO) => auszugLesen(umsaetzeBauen({ von, bis, erstellt, um, alt, iban, buchungen }));
  const nov = auszugLesen(pdf({ nummer: '11', von: '01.11.2026', bis: '30.11.2026', altPer: '31.10.2026', alt: NOV_ALT, buchungen: [...FRUEH, ...NOV_U].map(alsAuszug) }));
  let nr = 0;
  const speichern = (...s) => s.flatMap((x) => zeilenFuer(x, 'AHV').map((z) => ({ ...z, id: `z${++nr}` })));
  const teileKurz = (s) => s.teile.map((t) => [t.von, t.bis, t.alterSaldo, t.neuerSaldo, t.buchungen]);

  const a = umsatz('01.12.2026', '09.12.2026', '09.12.2026', '12:00', NOV_NEU, DEZ_U.slice(0, 2));
  gleich('Umsätze: Art, Bezeichnung mit Stand der Liste, Konto', [a.art, a.auszug, a.erstellt, a.konto, a.von, a.bis],
    ['umsaetze', 'Umsätze 09.12.2026 12:00', '2026-12-09T12:00', '…5678', '2026-12-01', '2026-12-09']);
  gleich('… am letzten Tag erstellt: dieser Tag als eigener Teil (er kann noch Buchungen bekommen)', teileKurz(a),
    [['2026-12-01', '2026-12-08', NOV_NEU, NOV_NEU + 12000, 1], ['2026-12-09', '2026-12-09', NOV_NEU + 12000, NOV_NEU + 11001, 1]]);
  gleich('… Name für Meldungen', auszugName(a), 'Umsätze 01.12.2026–09.12.2026');
  pruefe('… nichts aus den Buchungen', !/Hans|Hilfreich|Webhoster|Hosting|DE00/.test(JSON.stringify(a)), JSON.stringify(a));
  gleich('… erst am Tag danach erstellt: ein Teil', umsatz('01.12.2026', '09.12.2026', '10.12.2026', '07:30', NOV_NEU, DEZ_U.slice(0, 2)).teile.length, 1);
  gleich('… nur der eine Tag, an dem sie erstellt wurde: ein Teil', teileKurz(umsatz('09.12.2026', '09.12.2026', '09.12.2026', '12:00', NOV_NEU + 12000, DEZ_U.slice(1, 2))),
    [['2026-12-09', '2026-12-09', NOV_NEU + 12000, NOV_NEU + 11001, 1]]);
  wirft('… Summe stimmt nicht: nichts gespeichert', () => auszugLesen(umsaetzeBauen({ von: '01.12.2026', bis: '09.12.2026', erstellt: '09.12.2026', alt: NOV_NEU, neu: NOV_NEU + 1,
    iban: KONTO, buchungen: DEZ_U.slice(0, 2) })), /Summe stimmt nicht/, 'summe');

  // Kontoauszug November, dann die Umsätze bis zum 9.: schließen an
  const vNov = auszuegeAus(speichern(nov));
  const e1 = einordnen(a, 'AHV', vNov);
  gleich('Einordnen: Umsätze nach dem Kontoauszug – neu, schließen an', [e1.status, e1.luecke, e1.alte.length, e1.s === a], ['neu', null, 0, true]);
  const vA = auszuegeAus(speichern(nov, a));
  gleich('… dieselbe Liste noch einmal: doppelt', einordnen(a, 'AHV', vA).status, 'doppelt');
  // die Umsätze bis zum 18. (ab dem Monatsersten) ersetzen die bis zum 9.
  const b = umsatz('01.12.2026', '18.12.2026', '18.12.2026', '09:41', NOV_NEU, DEZ_U);
  const e2 = einordnen(b, 'AHV', vA);
  gleich('Neuere Liste ab dem Monatsersten: ersetzt die ältere (beide Teile), sonst nichts', [e2.status, e2.alte.map((x) => [x.von, x.bis]), e2.s === b, e2.gekuerzt, e2.gleicherAuszug],
    ['ersetzen', [['2026-12-01', '2026-12-08'], ['2026-12-09', '2026-12-09']], true, null, false]);
  const vB = auszuegeAus(speichern(nov, b));
  gleich('… ältere Liste danach noch einmal: liegt im Eingelesenen – nichts Neues', [einordnen(a, 'AHV', vB).status, einordnen(a, 'AHV', vB).mit?.von], ['enthalten', '2026-12-01']);
  const b2 = umsatz('01.12.2026', '18.12.2026', '18.12.2026', '09:45', NOV_NEU, DEZ_U);
  gleich('… dieselben Umsätze, ein paar Minuten später erstellt: doppelt', einordnen(b2, 'AHV', vB).status, 'doppelt');
  // am selben Tag später erstellt, mit einer Buchung mehr am offenen Tag: ersetzt – umgekehrt bleibt die neuere
  const bSpaet = umsatz('01.12.2026', '18.12.2026', '18.12.2026', '17:30', NOV_NEU, [...DEZ_U, SPAETER[0]]);
  const eSpaet = einordnen(bSpaet, 'AHV', vB);
  gleich('Am selben Tag später erstellt (eine Buchung mehr am offenen Tag): ersetzt', [eSpaet.status, eSpaet.alte.length], ['ersetzen', 2]);
  const eFrueh = einordnen(b, 'AHV', auszuegeAus(speichern(nov, bSpaet)));
  gleich('… die frühere danach: der neuere offene Tag bleibt – nichts Neues', [eFrueh.status, eFrueh.mit], ['enthalten', { von: '2026-12-01', bis: '2026-12-18' }]);

  // frei gewählter Zeitraum über die Monatsgrenze: vorn abgeschnitten, wo der Kontoauszug endet; ersetzt die Liste
  const r = umsatz('25.11.2026', '22.12.2026', '22.12.2026', '16:05', NOV_ALT + summeU(FRUEH), [...NOV_U, ...DEZ_U, ...SPAETER]);
  const e3 = einordnen(r, 'AHV', vB);
  gleich('Zeitraum ab dem 25.11.: bis 30.11. war eingelesen – übernommen ab 01.12., ersetzt die Liste bis zum 18.', [e3.status, e3.gekuerzt, e3.s.von, e3.alte.length, e3.luecke],
    ['ersetzen', { vorn: '2026-11-30' }, '2026-12-01', 2, null]);
  gleich('… was gespeichert wird: ab dem 1., der offene 22. für sich, Salden auf den Cent', teileKurz(e3.s),
    [['2026-12-01', '2026-12-21', NOV_NEU, NOV_NEU + summeU(DEZ_U) + summeU(SPAETER.slice(0, 2)), 6], ['2026-12-22', '2026-12-22', NOV_NEU + summeU(DEZ_U) + summeU(SPAETER.slice(0, 2)),
      NOV_NEU + summeU(DEZ_U) + summeU(SPAETER), 1]]);
  pruefe('… gekürzte Summen enthalten keine Buchung', !/Frieda|Kneipe|Gönner|Spende/.test(JSON.stringify(e3.s)));
  gleich('… Kategorien nur aus dem übernommenen Teil (Kneipe vom November nicht dabei)', zeilenFuer(e3.s, 'AHV').map((z) => z.kategorien).join('; ').includes('Veranstaltungen'), false);

  // der offene Tag: eine spätere Liste ab dem 18. ersetzt ihn – die Liste bis zum 18. hatte nur einen Teil seiner Buchungen
  const e = umsatz('18.12.2026', '23.12.2026', '23.12.2026', '10:00', NOV_NEU + summeU(DEZ_U.slice(0, 3)), [DEZ_U[3], ...SPAETER]);
  const e4 = einordnen(e, 'AHV', vB);
  gleich('Offener Tag: die spätere Liste ab diesem Tag ersetzt ihn, der Teil davor bleibt', [e4.status, e4.alte.map((x) => [x.von, x.bis]), e4.luecke, e4.gekuerzt],
    ['ersetzen', [['2026-12-18', '2026-12-18']], null, null]);
  const ab5 = umsatz('05.12.2026', '20.12.2026', '21.12.2026', '08:00', NOV_NEU + 12000, [...DEZ_U.slice(1), SPAETER[0]]);
  const e5 = einordnen(ab5, 'AHV', vB);
  gleich('… beginnt sie mitten im Eingelesenen: abgeschnitten nach dem letzten ganzen Tag, ersetzt den offenen', [e5.status, e5.gekuerzt, e5.alte.map((x) => x.von), teileKurz(e5.s)],
    ['ersetzen', { vorn: '2026-12-17' }, ['2026-12-18'], [['2026-12-18', '2026-12-20', NOV_NEU + summeU(DEZ_U.slice(0, 3)), NOV_NEU + summeU(DEZ_U) - 750, 2]]]);

  // passt nicht: der Kontostand am Ende des Eingelesenen stimmt nicht – nichts gespeichert
  const falsch = umsatz('25.11.2026', '05.12.2026', '05.12.2026', '08:00', NOV_ALT + 999, [...NOV_U, DEZ_U[0]]);
  gleich('Zeitraum über das Eingelesene, Kontostände passen nicht: überschneidet', [einordnen(falsch, 'AHV', vB).status, einordnen(falsch, 'AHV', vB).mit?.auszug], ['ueberschneidet', '11/2026']);

  // hinten abgeschnitten: November nachgereicht, als Umsätze bis in den Dezember – endet, wo die Liste beginnt
  const m = umsatz('20.11.2026', '03.12.2026', '03.12.2026', '18:00', NOV_ALT + summeU(FRUEH), [...NOV_U, DEZ_U[0]]);
  const e6 = einordnen(m, 'AHV', auszuegeAus(speichern(b)));
  gleich('Nachgereicht bis in den Dezember: hinten abgeschnitten, endet am 30.11.', [e6.status, e6.gekuerzt, e6.s.von, e6.s.bis, teileKurz(e6.s).at(-1)[3]],
    ['neu', { hinten: '2026-12-01' }, '2026-11-20', '2026-11-30', NOV_NEU]);

  // der Kontoauszug Dezember (vom letzten Tag des Vormonats) ersetzt alle Listen des Monats
  const dez = auszugLesen(pdf({ nummer: '12', von: '30.11.2026', bis: '31.12.2026', altPer: '30.11.2026', alt: NOV_NEU, buchungen: [...DEZ_U, ...SPAETER].map(alsAuszug) }));
  const vR = auszuegeAus([...speichern(nov), ...zeilenFuer(e3.s, 'AHV').map((z) => ({ ...z, id: `z${++nr}` }))]);
  const e7 = einordnen(dez, 'AHV', vR);
  gleich('Kontoauszug Dezember: ersetzt die Umsätze des Monats, der November bleibt', [e7.status, e7.alte.map((x) => x.auszug), e7.luecke, e7.s === dez],
    ['ersetzen', ['Umsätze 22.12.2026 16:05', 'Umsätze 22.12.2026 16:05'], null, true]);
  gleich('… danach eine ältere Liste: nichts Neues', einordnen(b, 'AHV', auszuegeAus(speichern(nov, dez))).status, 'enthalten');
  gleich('Reihenfolge beim Einlesen mehrerer Dateien: älterer Stand zuerst', [dez, r, a, b].sort(reihenfolge).map(auszugName),
    ['Umsätze 01.12.2026–09.12.2026', 'Umsätze 01.12.2026–18.12.2026', 'Umsätze 25.11.2026–22.12.2026', 'Auszug 12/2026']);

  // ein Monatserster ohne Buchung (Feiertag): Jede Liste, die ihn enthält, kennt ihn schon – er schließt nicht bloß an
  const ALT = 250000;
  const SILVESTER = [U('31.12.2026', 2500, 'Hans Hilfreich', 'AH Beitrag 2026')];
  const ZWEITER = [U('02.01.2027', -1240, 'Beispielbank', 'Entgelt Kontoführung')];
  const jahrFrueh = umsatz('31.12.2026', '02.01.2027', '02.01.2027', '07:15', ALT, [...SILVESTER, ...ZWEITER]);
  const jahrSpaet = umsatz('31.12.2026', '02.01.2027', '02.01.2027', '16:40', ALT, [...SILVESTER, ...ZWEITER, U('02.01.2027', -750, 'Beispiel Post', 'Porto')]);
  gleich('Jahreswechsel: Monatserster ohne Buchung als eigener Teil', teileKurz(jahrFrueh), [['2026-12-31', '2026-12-31', ALT, ALT + 2500, 1],
    ['2027-01-01', '2027-01-01', ALT + 2500, ALT + 2500, 0], ['2027-01-02', '2027-01-02', ALT + 2500, ALT + 1260, 1]]);
  const eJahr = einordnen(jahrFrueh, 'AHV', auszuegeAus(speichern(jahrSpaet)));
  gleich('… die frühere Liste nach der späteren: nichts Neues', [eJahr.status, eJahr.mit], ['enthalten', { von: '2026-12-31', bis: '2027-01-02' }]);
  const eWeiter = einordnen(umsatz('01.01.2027', '08.01.2027', '08.01.2027', '12:00', ALT + 2500, [...ZWEITER, U('08.01.2027', 12000, 'Frieda Fiktiv', 'AH Beitrag 2027')]),
    'AHV', auszuegeAus(speichern(jahrFrueh)));
  gleich('… eine neuere ab dem Monatsersten ersetzt auch seine leere Zeile', [eWeiter.status, eWeiter.alte?.map((x) => x.von), eWeiter.luecke], ['ersetzen', ['2027-01-01', '2027-01-02'], null]);
  // ein Tag, dessen Buchungen sich aufheben: ersetzt, wenn die neue Liste sie enthält (sonst zählten sie doppelt) – sonst Anschluss
  const HIN_UND_HER = [U('04.01.2027', 5000, 'Gönner Beispiel', 'Spende'), U('04.01.2027', -5000, 'Gönner Beispiel', 'Irrläufer')];
  const vHin = auszuegeAus(speichern(umsatz('04.01.2027', '04.01.2027', '05.01.2027', '08:00', ALT, HIN_UND_HER)));
  const ab4 = (buchungen) => einordnen(umsatz('04.01.2027', '07.01.2027', '08.01.2027', '08:00', ALT, [...buchungen, U('06.01.2027', -999, 'Webhoster Beispiel', 'Hosting')]), 'AHV', vHin);
  gleich('Tag, dessen Buchungen sich aufheben: ersetzt, wenn die neue Liste sie enthält – sonst schließt sie an',
    [ab4(HIN_UND_HER).status, ab4(HIN_UND_HER).alte?.length, ab4([]).status, ab4([]).alte?.length], ['ersetzen', 1, 'neu', 0]);

  // Stand, Liste und Bezeichnung
  const st = auszugStand(vB, 'AHV');
  gleich('Stand aus Umsätzen: Tag und Uhrzeit der Liste', [st.stand, st.umsaetze, st.zeit, st.kontostand], ['2026-12-18', true, '09:41', (NOV_NEU + summeU(DEZ_U)) / 100]);
  gleich('… nach dem Kontoauszug: keine Uhrzeit', [auszugStand(auszuegeAus(speichern(nov, dez)), 'AHV').umsaetze, auszugStand(auszuegeAus(speichern(nov, dez)), 'AHV').zeit], [false, '']);
  gleich('Liste: eine Umsatzliste mit zwei Teilen als ein Eintrag', auszuegeVon(vB, 'AHV').map((x) => [auszugTitel(x), x.von, x.bis, x.teile.length]),
    [['Umsätze', '2026-12-01', '2026-12-18', 2], ['Auszug 11/2026', '2026-11-01', '2026-11-30', 1]]);
  gleich('Bezeichnung: Umsätze erkennen, Stand lesen', [istUmsaetze('Umsätze 18.12.2026 09:41'), istUmsaetze('12/2026'), umsaetzeStand('Umsätze 18.12.2026 09:41'),
    umsaetzeStand('Umsätze 01.12.2026–18.12.2026'), auszugTitel({ auszug: '' })], [true, false, { tag: '2026-12-18', zeit: '09:41' }, null, 'Auszug']);
}

// ---- Eigene Stichworte je Kasse (V28)
{
  const zeilen = [
    { verband: 'AHV', kategorie: 'Feste', stichworte: 'Grillfest; Weihnachtsfeier, Grillfest', nur: 'ausgaben' },
    { verband: 'AHV', kategorie: 'Getränke', stichworte: 'Getränke\nFassbier', nur: '' },
    { verband: 'AHV', kategorie: 'Kurz', stichworte: 'ab, xy', nur: '' },
    { verband: 'HBV', kategorie: 'Garten', stichworte: 'Gärtner', nur: 'ausgaben' },
    { verband: 'AHV', kategorie: '', stichworte: 'Ohne Kategorie', nur: '' },
    { verband: 'AHV', kategorie: 'A;B=C', stichworte: 'Straße', nur: 'einnahmen' },
  ];
  const ahvRegeln = eigeneRegeln(zeilen, 'AHV');
  gleich('Eigene Regeln: je Verband, Stichworte getrennt und vereinheitlicht, sortiert; zu kurz oder ohne Kategorie fällt weg', ahvRegeln,
    [{ kategorie: 'A B C', stichworte: ['strasse'], nur: 'einnahmen' }, { kategorie: 'Feste', stichworte: ['grillfest', 'weihnachtsfeier'], nur: 'ausgaben' },
      { kategorie: 'Getränke', stichworte: ['fassbier', 'getraenke'], nur: '' }]);
  gleich('… Stichworte einer Zeile lesen', [stichworteAus(' Grillfest ;;ab, GRILLFEST\nFass-Bier '), STICHWORT_MIN], [['fass-bier', 'grillfest'], 3]);
  const stand = regelnStand(ahvRegeln);
  pruefe('Stand der Regeln: ohne eigene = eingebaute, gleich bei anderer Reihenfolge und Schreibweise, anders bei anderem Stichwort und Verband',
    regelnStand([]) === STANDARD_STAND && regelnStand(eigeneRegeln([...zeilen].reverse(), 'AHV')) === stand
    && regelnStand(eigeneRegeln(zeilen.map((z) => ({ ...z, stichworte: z.stichworte.toUpperCase() })), 'AHV')) === stand
    && regelnStand(eigeneRegeln([...zeilen, { verband: 'AHV', kategorie: 'Feste', stichworte: 'Zeltlager', nur: 'ausgaben' }], 'AHV')) !== stand
    && regelnStand(eigeneRegeln(zeilen, 'HBV')) !== stand && stand.length === 10);

  const b28 = [
    buchung('03.12.2026', -4500, 'SEPA Überweisung an', 'Grillfest Sommer', 'Metzgerei Beispiel'),
    buchung('05.12.2026', -3000, 'SEPA Überweisung an', 'Weihnachtsfeier Kneipe', 'Gasthaus Beispiel'),
    buchung('06.12.2026', -2000, 'SEPA Überweisung an', 'Getränke Weihnachtsfeier', 'Getränkehandel Beispiel'),
    buchung('07.12.2026', 1500, 'SEPA Gutschrift', 'Fassbier Umlage', 'Bruno Berger'),
    buchung('08.12.2026', 2500, 'SEPA Gutschrift', 'Grillfest Umlage', 'Carl Christ'),
    buchung('09.12.2026', 1000, 'SEPA Gutschrift', 'Hauptstraße 1 Miete', 'Mieter Beispiel'),
    buchung('10.12.2026', -999, 'SEPA Lastschrift', 'Hosting Dezember', 'Webhoster Beispiel'),
    buchung('10.12.2026', -1800, 'SEPA Überweisung an', 'Hecke schneiden', 'Gärtnerei Beispiel'),
  ];
  const auszug28 = () => roh('01.12.2026', '10.12.2026', 100000, b28, '12');
  const kat = (s) => Object.fromEntries([...s.teile[0].kategorien].sort((a, b) => a[0].localeCompare(b[0], 'de')));
  const mit = summenAus(auszug28(), { eigene: ahvRegeln });
  gleich('Eigene Stichworte vor den eingebauten (Kneipe), das längste gewinnt (Weihnachtsfeier vor Getränke), „nur“ gilt, ß wie ss', kat(mit), {
    'A B C': { ein: 1000, aus: 0 }, Feste: { ein: 0, aus: 9500 }, Getränke: { ein: 1500, aus: 0 }, 'Sonstige Ausgaben': { ein: 0, aus: 1800 },
    'Sonstige Einnahmen': { ein: 2500, aus: 0 }, Verwaltung: { ein: 0, aus: 999 } });
  gleich('… Stand der Regeln an den Summen und in den Zeilen; ohne eigene: der eingebaute', [mit.regelStand, zeilenFuer(mit, 'AHV')[0].regeln, summenAus(auszug28()).regelStand],
    [stand, stand, STANDARD_STAND]);
  pruefe('… nichts aus den Buchungen in den Summen', !/Grillfest|Metzgerei|Fassbier|Hauptstra|Bruno/.test(JSON.stringify(mit)));

  // gespeichert mit den eingebauten Regeln, dann mit eigenen noch einmal eingelesen
  const ohne = auszuegeAus(zeilenFuer(summenAus(auszug28()), 'AHV').map((z, i) => ({ ...z, id: `o${i}` })));
  const e1 = einordnen(mit, 'AHV', ohne);
  gleich('Noch einmal eingelesen mit eigenen Stichworten: ersetzen (derselbe Auszug, neu eingeordnet)', [e1.status, e1.gleicherAuszug, e1.alte.map((x) => x.id)], ['ersetzen', true, ['o0']]);
  gleich('… mit denselben Regeln: doppelt', einordnen(summenAus(auszug28()), 'AHV', ohne).status, 'doppelt');
  const vorV28 = auszuegeAus(zeilenFuer(summenAus(auszug28()), 'AHV').map((z, i) => ({ ...z, regeln: '', id: `v${i}` })));
  gleich('… Zeilen von vor V28 (ohne Stand) gelten als nach den eingebauten eingeordnet', einordnen(summenAus(auszug28()), 'AHV', vorV28).status, 'doppelt');
  const nurStand = summenAus(auszug28(), { eigene: eigeneRegeln([{ verband: 'AHV', kategorie: 'Zelt', stichworte: 'Zeltlager', nur: '' }], 'AHV') });
  gleich('… andere Regeln, gleiche Kategorien: trotzdem ersetzen – der Stand der Zeilen wird neu', [JSON.stringify(kat(nurStand)) === JSON.stringify(kat(summenAus(auszug28()))),
    einordnen(nurStand, 'AHV', ohne).status], [true, 'ersetzen']);

  // das Konto gehört zur anderen Kasse: mit deren Stichworten
  const hbv = neuEingeordnet(mit, eigeneRegeln(zeilen, 'HBV'));
  gleich('Neu eingeordnet mit den Stichworten der anderen Kasse', [kat(hbv).Garten, kat(hbv).Feste, hbv.regelStand === regelnStand(eigeneRegeln(zeilen, 'HBV')), hbv.konto, hbv.auszug],
    [{ ein: 0, aus: 1800 }, undefined, true, mit.konto, mit.auszug]);
  pruefe('… ohne gelesene Buchungen (Kopie der Summen): bleibt, wie es ist', neuEingeordnet({ ...mit }, []).regelStand === stand);

  // Auszüge nach älteren Stichworten
  const gespeichert = auszuegeAus(zeilenFuer(mit, 'AHV').map((z, i) => ({ ...z, id: `m${i}` })));
  gleich('Veraltet: nach den jetzigen Stichworten eingeordnet – nichts; nach älteren – der Auszug',
    [auszuegeVeraltet(gespeichert, 'AHV', zeilen).length, auszuegeVeraltet(ohne, 'AHV', zeilen).map((g) => g.auszug), auszuegeVeraltet(ohne, 'AHV', []).length,
      auszuegeVeraltet(vorV28, 'AHV', []).length], [0, ['12/2026'], 0, 0]);
  gleich('… ohne Kategorien (vor V26) zählt auch', auszuegeVeraltet(auszuegeAus(zeilenFuer(mit, 'AHV').map((z) => ({ ...z, kategorien: '', regeln: '' }))), 'AHV', []).length, 1);
  gleich('… ein Teil ohne Buchungen (etwa der offene Tag) hat keine Kategorien – das ist nicht veraltet',
    auszuegeVeraltet(auszuegeAus([...zeilenFuer(mit, 'AHV'), { ...zeilenFuer(mit, 'AHV')[0], von: '2026-12-11', bis: '2026-12-11', buchungen: '0', kategorien: '' }]), 'AHV', zeilen).length, 0);
}

// ---- Der ganze Weg im Nachbau: lesen, einordnen, speichern, Stand – und nur Summen in „Vorstand-Daten“
const { backend, nachbau, cfg } = erzeugeDemo({});
const zwei = (n) => String(n).padStart(2, '0');
const tt = (d) => `${zwei(d.getDate())}.${zwei(d.getMonth() + 1)}.${d.getFullYear()}`;
const vorher = await backend.finanzen();
const letzter = vorher.auszuege.filter((a) => a.verband === 'HBV').at(-1);
const [j, m, t] = letzter.bis.split('-').map(Number);
const von = new Date(j, m - 1, t + 1);
const bis = new Date(j, m - 1, t + 2);
const NAMEN = ['Mieter Erfunden', 'Stadtwerke Beispiel'];
const neuPdf = auszugBauen({
  anlage: false, nummer: '99', von: tt(von), bis: tt(bis), altPer: tt(new Date(j, m - 1, t)), alt: Math.round(letzter.neuerSaldo * 100), iban: 'DE00 5555 4444 3333 2291 72',
  buchungen: [{ tag: tt(von).slice(0, 6), jahr: von.getFullYear(), cent: 41000, zeilen: ['SEPA Überweisung von', NAMEN[0], 'Verwendungszweck/ Kundenreferenz', 'Miete Zimmer 9'] },
    { tag: tt(bis).slice(0, 6), jahr: bis.getFullYear(), cent: -18250, zeilen: ['SEPA Lastschrifteinzug von', NAMEN[1], 'Verwendungszweck/ Kundenreferenz', 'Abschlag Strom'] }],
});
const sNeu = auszugLesen(neuPdf);
const e = einordnen(sNeu, 'HBV', vorher.auszuege);
gleich('Nachbau: Auszug des HBV schließt an die eingelesenen an', [e.status, e.verband, e.luecke], ['neu', 'HBV', null]);
const datenVorher = JSON.stringify(nachbau.daten.tabellen[cfg.vorstandDaten]);
const finanzuebersicht = JSON.stringify(nachbau.daten.tabellen[cfg.finanzuebersicht]);
const angelegt = await backend.anlegenMehrere('Kontoauszuege', zeilenFuer(sNeu, e.verband));
const nachher = await backend.finanzen();
const hbv = kassen(nachher).find((v) => v.verband === 'HBV');
gleich('… gespeichert: HBV mit Saldo und Tag des neuen Auszugs', [hbv.quelle, hbv.stand, hbv.kontostand], ['kontoauszug', sNeu.bis, Math.round(letzter.neuerSaldo * 100 + 41000 - 18250) / 100]);
const vd = JSON.stringify(nachbau.daten.tabellen[cfg.finanzDaten]);
pruefe('… in „Vorstand-Finanzen“ (samt Verlauf) kein Name und kein Verwendungszweck', ![...NAMEN, 'Miete Zimmer 9', 'Abschlag Strom', 'DE00'].some((x) => vd.includes(x)));
pruefe('… Verlauf: angelegt, mit den Summen', nachbau.daten.tabellen[cfg.finanzDaten].Verlauf.slice(1).some((z) => z.includes('Kontoauszuege') && z.includes('angelegt')));
pruefe('… sonst nichts geschrieben: Finanzübersicht unverändert, nichts gesperrt', JSON.stringify(nachbau.daten.tabellen[cfg.finanzuebersicht]) === finanzuebersicht
  && nachbau.blockiert.length === 0, nachbau.blockiert.join());
pruefe('… „Vorstand-Daten“ samt Verlauf unberührt (V30)', JSON.stringify(nachbau.daten.tabellen[cfg.vorstandDaten]) === datenVorher);
gleich('… noch einmal: doppelt', einordnen(sNeu, 'HBV', nachher.auszuege).status, 'doppelt');
await backend.aendernMehrere(angelegt.map((d) => ({ blatt: 'Kontoauszuege', id: d.id, stand: d.geaendert, zeile: d._zeile, archivieren: true })));
const zurueck = kassen(await backend.finanzen()).find((v) => v.verband === 'HBV');
gleich('… rückgängig (archiviert, nicht gelöscht): wieder der Stand davor', [zurueck.stand, zurueck.kontostand], [letzter.bis, letzter.neuerSaldo]);
pruefe('… die Zeilen sind noch da, nur archiviert', angelegt.every((d) => (nachbau.daten.tabellen[cfg.finanzDaten].Kontoauszuege.find((z) => z[0] === d.id) || [])[5]));

console.log(`Kontoauszug in der App: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
