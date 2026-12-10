// Ausführen: node tests/vorstand-logik.test.mjs
// Fachlogik ohne Oberfläche: Datum, Fristen, Aufgaben, Belegung, Zahlen, Mitglieder, Finanzen, Adressverzeichnis
import {
  alsIso, datumMitZeit, tageBis, naechsteFaelligkeit, aufgabenSortieren, fristOffen, belegung, kautionenOffen, laeuftAm, zahl, euro,
  mitgliederZaehlen, rundeGeburtstage, jubilaeen, rezeptionsJahr, sitzungenTeilen, topsVon,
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

// ---- Vermietungen
const v = [
  { id: '1', objekt: 'Zimmer 1', art: 'Zimmer', status: 'aktiv', von: '2025-10-01', bis: '' },
  { id: '2', objekt: 'Zimmer 2', art: 'Zimmer', status: 'beendet', von: '2024-10-01', bis: '2026-11-30', kaution: '600', kautionZurueck: '' },
  { id: '3', objekt: 'Zimmer 2', art: 'Zimmer', status: 'zugesagt', von: '2027-01-01', bis: '' },
  { id: '4', objekt: 'Saal', art: 'Veranstaltung', status: 'Anfrage', von: '2026-12-10', bis: '2026-12-10' },
  { id: '5', objekt: 'Garten', art: 'Veranstaltung', status: 'beendet', von: '2026-06-01', bis: '2026-06-01', kaution: '100', kautionZurueck: '2026-06-10' },
];
const b = belegung(v, ['Zimmer 1', 'Zimmer 2', 'Zimmer 3', 'Saal'], H);
const von = (o) => b.find((x) => x.objekt === o);
gleich('Belegung: Zimmer 1 belegt', von('Zimmer 1').aktuell?.id, '1');
gleich('Belegung: Zimmer 2 frei, Einzug geplant', [von('Zimmer 2').aktuell, von('Zimmer 2').naechste?.id], [null, '3']);
gleich('Belegung: eine Anfrage belegt nichts', von('Saal').aktuell, null);
pruefe('Belegung: Objekte aus den Einträgen kommen dazu', b.some((x) => x.objekt === 'Garten'));
gleich('Kaution offen nur ohne Rückzahlung', kautionenOffen(v).map((x) => x.id), ['2']);
pruefe('zugesagt und ohne Ende läuft', laeuftAm({ status: 'zugesagt', von: '2026-12-01', bis: '' }, H));
pruefe('beendet läuft nicht', !laeuftAm({ status: 'beendet', von: '2026-12-01', bis: '' }, H));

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

console.log(`Logik: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
