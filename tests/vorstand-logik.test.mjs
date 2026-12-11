// Ausführen: node tests/vorstand-logik.test.mjs
// Fachlogik ohne Oberfläche: Datum, Fristen, Aufgaben, Zahlen, Mitglieder, Finanzen, Adressverzeichnis (Zimmer: vorstand-zimmer.test.mjs)
import {
  alsIso, datumMitZeit, tageBis, naechsteFaelligkeit, aufgabenSortieren, fristOffen, zahl, euro,
  mitgliederZaehlen, rundeGeburtstage, jubilaeen, rezeptionsJahr, sitzungenTeilen, topsVon,
  topsAusText, textAusTops, mitStandardpunkten, offenePunkte, sitzungVorschlag, beschlussAngenommen, STANDARDPUNKTE,
} from '../js/vorstand/logik.js';
import { finanzenAusZeilen, kategorienVon, jahreVon } from '../js/vorstand/finanzen.js';
import { adressenAusZeilen, adressBlatt } from '../js/vorstand/adressen.js';

let ok = 0;
let fehler = 0;
const pruefe = (name, b, info = '') => (b ? ok++ : (fehler++, console.error('✗', name, info)));
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);

const H = new Date(2026, 11, 10); // 10.12.2026

// ---- Datum
gleich('ISO bleibt', alsIso('2026-12-20'), '2026-12-20');
gleich('deutsches Datum (von Hand in Google Tabellen)', alsIso('20.12.2026'), '2026-12-20');
gleich('leer', alsIso(''), '');
gleich('Datum mit Zeit', datumMitZeit('2026-12-20', '9:30'), '2026-12-20T09:30');
gleich('Datum ohne Zeit', datumMitZeit('2026-12-20', ''), '2026-12-20');
gleich('Tage bis', tageBis('2026-12-13', H), 3);
gleich('gestern', tageBis('2026-12-09', H), -1);
gleich('ohne Datum', tageBis('', H), null);

// ---- Fristen
gleich('jährlich', naechsteFaelligkeit('2026-03-31', 'jährlich'), '2027-03-31');
gleich('monatlich, Monatsende', naechsteFaelligkeit('2027-01-31', 'monatlich'), '2027-02-28');
gleich('vierteljährlich', naechsteFaelligkeit('2026-11-15', 'vierteljährlich'), '2027-02-15');
gleich('halbjährlich, Monatsende', naechsteFaelligkeit('2026-08-31', 'halbjährlich'), '2027-02-28');
gleich('ohne Wiederholung', naechsteFaelligkeit('2026-08-31', 'keine'), '');
pruefe('einmalige Frist mit Datum erledigt', !fristOffen({ wiederholung: 'keine', erledigtAm: '2026-12-01' }));
pruefe('einmalige Frist offen', fristOffen({ wiederholung: 'keine', erledigtAm: '' }));
pruefe('wiederkehrende Frist bleibt offen', fristOffen({ wiederholung: 'jährlich', erledigtAm: '2026-12-01' }));

// ---- Aufgaben
const sortiert = aufgabenSortieren([
  { titel: 'C', faellig: '' }, { titel: 'B', faellig: '2026-12-20', prioritaet: 'normal' },
  { titel: 'A', faellig: '2026-12-20', prioritaet: 'hoch' }, { titel: 'D', faellig: '2026-12-01' },
]);
gleich('Aufgaben: nach Datum, dann Priorität, ohne Datum zuletzt', sortiert.map((x) => x.titel), ['D', 'A', 'B', 'C']);

// ---- Zahlen
gleich('Zahl deutsch', zahl('1.234,56'), 1234.56);
gleich('Zahl englisch', zahl('1234.56'), 1234.56);
gleich('Zahl mit Euro-Zeichen', zahl('350 €'), 350);
gleich('Zahl leer', zahl(''), 0);
pruefe('Euro-Format', euro(1234.5).includes('1.234,50'), euro(1234.5));

// ---- Mitglieder
const z = mitgliederZaehlen([{ status: 'Fux' }, { status: 'Aktiver Bursch' }, { status: 'Alter Herr' }, { status: 'alter herr' }, { status: 'Hospitant' }],
  { Aktivitas: ['Fux', 'Aktiver Bursche'], Altherrenschaft: ['Alter Herr'] });
gleich('Statusgruppen: Groß/klein egal, „Bursch“ = „Bursche“', [z.gesamt, z.gruppen[0].anzahl, z.gruppen[1].anzahl, z.ohne.length], [5, 2, 2, 1]);
const g = rundeGeburtstage([
  { name: 'A', geburtstag: '1966-12-20' }, { name: 'B', geburtstag: '1971-12-20' }, { name: 'C', geburtstag: '1952-01-05' },
  { name: 'D', geburtstag: '2001-12-12' }, { name: 'E', geburtstag: '' },
], { tage: 90, jetzt: H });
gleich('Runde Geburtstage (60, 55, 75 – nicht 25)', g.map((x) => [x.person.name, x.alter, x.tage]), [['A', 60, 10], ['B', 55, 10], ['C', 75, 26]]);
gleich('Jahr der Rezeption', [rezeptionsJahr('1976'), rezeptionsJahr('WS 1976/77'), rezeptionsJahr('12.05.1980'), rezeptionsJahr('')], [1976, 1976, 1980, null]);
gleich('Bundesjubiläen', jubilaeen([{ nachname: 'X', rezeption: '1976' }, { nachname: 'Y', rezeption: '2001' }, { nachname: 'Z', rezeption: '1990' }], 2026).map((j) => j.jahre), [50, 25]);

// ---- Sitzungen
const sz = sitzungenTeilen([{ id: 'a', beginn: '2026-12-20T19:30' }, { id: 'b', beginn: '2026-11-20T19:30' }, { id: 'c', beginn: '2026-12-11T19:30' }], H);
gleich('Sitzungen: kommend aufsteigend, vergangen absteigend', [sz.kommend.map((x) => x.id), sz.vergangen.map((x) => x.id)], [['c', 'a'], ['b']]);
gleich('Tagesordnung nach Nummer, nur diese Sitzung',
  topsVon([{ id: '2', sitzungId: 's', nr: '2' }, { id: '1', sitzungId: 's', nr: '1' }, { id: 'x', sitzungId: 't', nr: '1' }], 's').map((t) => t.id), ['1', '2']);

// ---- Finanzübersicht
const f = finanzenAusZeilen(
  [['Verband', 'Stand', 'Kontostand', 'EinnahmenJahr', 'AusgabenJahr', 'OffeneBeitraege', 'OffenerBetrag'], ['AHV', '2026-12-09', '18.432,17', 100, 50, 3, '120']],
  [['verband', 'jahr', 'kategorie', 'einnahmen', 'ausgaben'], ['AHV', 2026, 'Beiträge', 100, 0], ['AHV', '2025', 'Beiträge', 90, 0], ['AHV', 2026, 'Porto', 0, 50]],
);
gleich('Finanzübersicht: Kopfzeile in beliebiger Schreibweise', [f.verbaende[0].kontostand, f.verbaende[0].offeneBeitraege], [18432.17, 3]);
gleich('Jahre', jahreVon(f), [2026, 2025]);
gleich('Kategorien eines Jahres', kategorienVon(f, 'AHV', 2026).map((k) => k.kategorie), ['Beiträge', 'Porto']);

// ---- Adressverzeichnis
const a = adressenAusZeilen([
  ['Mitgliederliste'], [],
  ['Name', 'Vorname', 'Status', 'PLZ Ort', 'Geburtsdatum', 'E-Mail'],
  ['Müller', 'Hans', 'Alter Herr', '38106 Braunschweig', '12.03.1955', 'HANS@EXAMPLE.ORG'],
  ['', '', '', '', '', ''],
]);
gleich('Adressen: Kopfzeile gefunden, Felder zugeordnet', a.map((p) => [p.nachname, p.vorname, p.status, p.plz, p.ort, p.geburtstag, p.email]),
  [['Müller', 'Hans', 'Alter Herr', '38106', 'Braunschweig', '1955-03-12', 'hans@example.org']]);
gleich('Blatt „Adressen“ bevorzugt', adressBlatt({ sheets: [{ properties: { title: 'Tabelle1' } }, { properties: { title: 'Adressen' } }] }), 'Adressen');
try {
  adressBlatt({ sheets: [{ properties: { title: 'Tabelle1' } }] }, 'Mitglieder');
  pruefe('eingetragenes, fehlendes Blatt ist ein Fehler', false);
} catch {
  ok++;
}

// ---- Sitzung in einem Fenster (V15)
gleich('Tagesordnung aus Text: Nummern, Striche, Dauer', topsAusText('1. Begrüßung\n- Kassenbericht (15)\n\nTOP 3: Haus (10 Min.)\n2026 Planung\n  • Verschiedenes  '), [
  { titel: 'Begrüßung', dauerMin: '' }, { titel: 'Kassenbericht', dauerMin: '15' }, { titel: 'Haus', dauerMin: '10' },
  { titel: '2026 Planung', dauerMin: '' }, { titel: 'Verschiedenes', dauerMin: '' },
]);
gleich('… und zurück', textAusTops([{ titel: 'Kassenbericht', dauerMin: '15' }, { titel: 'Haus', dauerMin: '' }]), 'Kassenbericht (15)\nHaus');
gleich('Standardpunkte: vorn die allgemeinen, Verschiedenes ans Ende, nichts doppelt',
  mitStandardpunkten(['Verschiedenes', 'Kassenbericht (15)', 'Berichte']),
  ['Begrüßung und Feststellung der Beschlussfähigkeit', 'Protokoll der letzten Sitzung', 'Kassenbericht (15)', 'Berichte', 'Verschiedenes']);
gleich('Standardpunkte auf leerem Feld', mitStandardpunkten([]), [...STANDARDPUNKTE.anfang, ...STANDARDPUNKTE.ende]);
const SV = [
  { id: 'a', beginn: '2026-11-05T19:30', ort: 'Haus' }, { id: 'b', beginn: '2026-11-19T19:30', ort: 'Haus' },
  { id: 'c', beginn: '2026-12-03T20:00', ort: 'Kneipe' },
];
const TO = [
  { id: 't1', sitzungId: 'c', nr: '1', titel: 'Begrüßung und Feststellung der Beschlussfähigkeit' },
  { id: 't2', sitzungId: 'c', nr: '2', titel: 'Dach', dauerMin: '20' }, { id: 't3', sitzungId: 'c', nr: '3', titel: 'Kasse', ergebnis: 'geprüft' },
  { id: 't4', sitzungId: 'c', nr: '4', titel: 'Fest' }, { id: 't5', sitzungId: 'c', nr: '5', titel: 'Verschiedenes' },
  { id: 't6', sitzungId: 'b', nr: '1', titel: 'Alter Punkt' },
];
gleich('Offene Punkte der letzten Sitzung: ohne Ergebnis, ohne Beschluss, ohne allgemeine', offenePunkte(SV, TO, [{ sitzungId: 'c', topId: 't4' }], H), ['Dach (20)']);
gleich('Offene Punkte: keine frühere Sitzung', offenePunkte([], TO, [], H), []);
gleich('Vorschlag: übliche Abstände (14 Tage), Uhrzeit und Ort wie zuletzt', sitzungVorschlag(SV, H), { datum: '2026-12-17', zeit: '20:00', ort: 'Kneipe' });
gleich('Vorschlag: lange her → nächster passender Termin ab morgen', sitzungVorschlag(SV, new Date(2027, 0, 20)), { datum: '2027-01-28', zeit: '20:00', ort: 'Kneipe' });
gleich('Vorschlag: ohne Sitzungen in einer Woche', sitzungVorschlag([], H), { datum: '2026-12-17', zeit: '19:30', ort: 'Haus' });
gleich('Vorschlag: nur Datum ohne Uhrzeit → 19:30', sitzungVorschlag([{ beginn: '2026-12-01' }], H).zeit, '19:30');
gleich('Beschluss: angenommen bei mehr Ja als Nein', [beschlussAngenommen('5', '2'), beschlussAngenommen('3', '3'), beschlussAngenommen('', '')], ['ja', 'nein', 'nein']);

console.log(`Logik: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
