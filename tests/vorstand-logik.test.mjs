// Ausführen: node tests/vorstand-logik.test.mjs
// Fachlogik ohne Oberfläche: Datum, Fristen, Aufgaben, Zahlen, Mitglieder, Finanzen, Adressverzeichnis (Zimmer: vorstand-zimmer.test.mjs)
import {
  alsIso, datumMitZeit, tageBis, naechsteFaelligkeit, aufgabenSortieren, fristOffen, zahl, euro,
  mitgliederZaehlen, rundeGeburtstage, jubilaeen, rezeptionsJahr, sitzungenTeilen, topsVon,
  topsAusText, textAusTops, mitStandardpunkten, offenePunkte, sitzungVorschlag, beschlussAngenommen, STANDARDPUNKTE,
  beschlussbuch, sitzungsBeschreibung, tagesordnungZeilen, geburtstagInfo, bundesjahre,
  mitgliederFiltern, gruppeVon, hauptort, mitgliedSuchtext, statusSchluessel, verstorben, statusWerte, jahrAus, aktivJahr, ahJahr,
  markiert, ohneVerstorbene,
} from '../js/vorstand/logik.js';
import { isoDate } from '../js/lib/dates.js';
import { finanzenAusZeilen, kategorienVon, jahreVon, kassen, verlaufVon, summenJahr } from '../js/vorstand/finanzen.js';
import { adressenAusZeilen, adressBlatt, gesperrteSpalte, geburtsdatum, monatZuerst } from '../js/vorstand/adressen.js';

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
gleich('Euro-Format: was auf null rundet, ohne Minus', [euro(-0.4, { rund: true }), euro(-0.004), euro(-0.6, { rund: true }), euro(-2250.8, { rund: true })].map((t) => t.replace(/\s/g, ' ')),
  ['0 €', '0,00 €', '-1 €', '-2.251 €']);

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
// Verlauf der Jahre (V21): Blatt „Jahre“ von Hand aus der Jahresabrechnung (Verband ohne Kassenbuch in Google Tabellen)
const fj = finanzenAusZeilen(
  [['verband', 'stand', 'kontostand', 'einnahmenJahr', 'ausgabenJahr', 'offeneBeitraege', 'offenerBetrag'], ['AHV', '2026-12-09', 1000, 300, 100, 0, 0]],
  [['verband', 'jahr', 'kategorie', 'einnahmen', 'ausgaben'],
    ['AHV', 2026, 'Beiträge', 300, 0], ['AHV', 2026, 'Porto', 0, 100], ['AHV', 2025, 'Beiträge', 250, 0], ['AHV', 2025, 'Porto', 0, 50], ['AHV', 2023, 'Beiträge', 99, 0],
    ['HBV', 2024, 'Miete', 500, 0], ['HBV', 2024, 'Energie', 0, 700]],
  [['Verband', 'Jahr', 'Kontostand', 'Darlehen', 'Einnahmen', 'Ausgaben'],
    ['HBV', 2023, '5.000,00', '0', 800, 900], ['HBV', '2024', 4800, 1000, '', ''], ['hbv', 2022, 5100, '', 700, 650]],
);
gleich('Jahre: Kopfzeile beliebig, leere Zellen bleiben leer, „0“ ist null Euro', fj.jahre.map((r) => [r.verband, r.jahr, r.kontostand, r.darlehen, r.einnahmen, r.ausgaben]),
  [['HBV', 2023, 5000, 0, 800, 900], ['HBV', 2024, 4800, 1000, null, null], ['hbv', 2022, 5100, null, 700, 650]]);
gleich('… Summen eines Jahres: aus „Jahre“, sonst aus den Kategorien, sonst leer', [summenJahr(fj, 'HBV', 2023), summenJahr(fj, 'HBV', 2024), summenJahr(fj, 'HBV', 2019)],
  [{ einnahmen: 800, ausgaben: 900 }, { einnahmen: 500, ausgaben: 700 }, { einnahmen: null, ausgaben: null }]);
const kf = kassen(fj);
gleich('Kassen: erst „Stand“, dann die übrigen; ohne Stand das letzte Jahr (31.12.) mit Darlehen', kf.map((v) => [v.verband, v.quelle, v.stand, v.kontostand, v.darlehen, v.einnahmenJahr, v.ausgabenJahr]),
  [['AHV', 'kassenbuch', '2026-12-09', 1000, null, 300, 100], ['HBV', 'jahresabschluss', '31.12.2024', 4800, 1000, 500, 700]]);
gleich('… Verband nur mit Kategorien: ohne Kontostand', kassen(finanzenAusZeilen([], [['verband', 'jahr', 'kategorie', 'einnahmen', 'ausgaben'], ['AHV', 2025, 'X', 1, 0]])).map((v) => [v.quelle, v.kontostand]), [['kategorien', null]]);
const J26 = new Date(2026, 11, 13);
gleich('Verlauf aus der Jahresabrechnung: Ergebnis, Guthaben, Darlehen, Saldo', verlaufVon(fj, 'HBV', { jetzt: J26 }).map((z) => [z.jahr, z.einnahmen, z.ausgaben, z.ergebnis, z.kontostand, z.darlehen, z.saldo, z.laufend]),
  [[2022, 700, 650, 50, 5100, null, 5100, false], [2023, 800, 900, -100, 5000, 0, 5000, false], [2024, 500, 700, -200, 4800, 1000, 3800, false]]);
gleich('Verlauf aus dem Kassenbuch: Guthaben zurückgerechnet, laufendes Jahr bis heute, Lücke beendet das Rechnen',
  verlaufVon(fj, 'AHV', { jetzt: J26 }).map((z) => [z.jahr, z.ergebnis, z.kontostand, z.laufend]), [[2023, 99, null, false], [2025, 200, 800, false], [2026, 200, 1000, true]]);
gleich('… ohne Buchungen im laufenden Jahr: Stand von heute = Jahresende', verlaufVon(fj, 'AHV', { jetzt: new Date(2027, 0, 5) }).map((z) => [z.jahr, z.kontostand]),
  [[2023, null], [2025, 800], [2026, 1000]]);
gleich('… Jahre nach heute zählen nicht', verlaufVon(fj, 'AHV', { jetzt: new Date(2025, 5, 1) }).map((z) => z.jahr), [2023, 2025]);

// ---- Adressverzeichnis
const a = adressenAusZeilen([
  ['Mitgliederliste'], [],
  ['Name', 'Vorname', 'Status', 'PLZ Ort', 'Geburtsdatum', 'E-Mail'],
  ['Müller', 'Hans', 'Alter Herr', '38106 Braunschweig', '12.03.1955', 'HANS@EXAMPLE.ORG'],
  ['', '', '', '', '', ''],
]);
gleich('Adressen: Kopfzeile gefunden, Felder zugeordnet', a.map((p) => [p.nachname, p.vorname, p.status, p.plz, p.ort, p.geburtstag, p.email]),
  [['Müller', 'Hans', 'Alter Herr', '38106', 'Braunschweig', '1955-03-12', 'hans@example.org']]);
// Anschrift wie im echten Verzeichnis: „Strasse1“, „Strasse2“, „PLZ “ (mit Leerzeichen), „Ort“; PLZ als Zahl
const zwei = adressenAusZeilen([
  ['Name', 'Status', 'Strasse1', 'Strasse2', 'PLZ ', 'Ort'],
  ['Anton Adler', 'AH', 'Hauptstraße 5', '', '38100', 'Braunschweig'],
  ['Bruno Berg', 'AH', 'Lindenweg', '12a', 38106, 'Braunschweig'],
  ['Carl Christ', 'Fux', 'Am Markt 1', 'Zimmer 4', '38100', 'Braunschweig'],
  ['Dieter Dach', 'AH', 'Elbweg', '3-5', '20095', 'Hamburg'],
]);
gleich('Anschrift aus „Strasse1“/„Strasse2“: Hausnummer hinter die Straße, sonst eigene Zeile; „PLZ “ und Zahlen', zwei.map((p) => [p.strasse, p.zusatz, p.plz, p.ort]),
  [['Hauptstraße 5', '', '38100', 'Braunschweig'], ['Lindenweg 12a', '', '38106', 'Braunschweig'], ['Am Markt 1', 'Zimmer 4', '38100', 'Braunschweig'], ['Elbweg 3-5', '', '20095', 'Hamburg']]);
gleich('… nicht unter „Weitere Angaben“, auch als „Straße 1“/„Straße 2“, Zusatz in der Suche', [zwei.flatMap((p) => p.weitere), adressenAusZeilen([['Name', 'Straße 1', 'Straße 2'], ['E', 'Weg 1', 'c/o Beispiel']]).map((p) => [p.strasse, p.zusatz]),
  mitgliedSuchtext(zwei[2]).includes('Zimmer 4')], [[], [['Weg 1', 'c/o Beispiel']], true]);
gleich('… „Ohne Anschrift“ nur, wer wirklich keine hat', mitgliederFiltern(zwei.map((p, i) => ({ ...p, id: String(i) })), { auswahl: 'ohne-anschrift' }, { statusGruppen: {} }).treffer.length, 0);
// Alle Angaben je Person (V19): unbekannte Spalten mit ihrer Überschrift, Bank- und Beitragsdaten nie
const voll = adressenAusZeilen([
  ['Nachname', 'Vorname', 'Kneipname', 'Mobil', 'Beruf', 'Philistrierung', 'Leibbursch', 'IBAN', 'BIC', 'Bankverbindung', 'Kontoinhaber',
    'Beitrag 2026', 'Beitragsstand', 'Lastschrift', 'SEPA-Mandat', 'Zahlungsweise', 'Bemerkung', '', 'Briefe'],
  ['Beispiel', 'Erik', 'Lotse', '0151 2345678', 'Bauingenieur', '12.05.1995', 'Max Muster', 'DE00 0000 0000 0000 0000 00', 'XXXXDEXX', 'Testbank',
    'Erik Beispiel', 120, 'bezahlt', 'ja', 'M-1', 'jährlich', '', 'nur dabei', true],
]);
gleich('weitere Angaben: unbekannte Spalten mit Überschrift, leere weg, Häkchen als ja', voll[0].weitere,
  [{ feld: 'Leibbursch', wert: 'Max Muster' }, { feld: 'Briefe', wert: 'ja' }]);
gleich('„Philistrierung“ ist „AH seit“', voll[0].ahSeit, '12.05.1995');
gleich('bekannte Felder', [voll[0].kneipname, voll[0].mobil, voll[0].beruf], ['Lotse', '0151 2345678', 'Bauingenieur']);
pruefe('Bank- und Beitragsdaten nirgends in der Person', !/DE00|XXXX|Testbank|bezahlt|M-1|jährlich|120/.test(JSON.stringify(voll)));
pruefe('gesperrte Spalten erkannt', ['IBAN', 'BIC', 'Bankverbindung', 'Kontonummer', 'Kontoinhaber', 'Beitrag', 'Mitgliedsbeitrag', 'Beitragsstand', 'BLZ',
  'Lastschrift', 'SEPA-Mandat', 'Zahlungsweise', 'Saldo', 'Rückstand', 'Einzugsermächtigung'].every(gesperrteSpalte));
pruefe('übliche Spalten nicht gesperrt', !['Kontakt', 'Philistrierung', 'Einzug ins Haus', 'Leibbursch', 'Bemerkung', 'Studienfach', 'Firma', 'Hochschule'].some(gesperrteSpalte));
pruefe('ältere Liste ohne weitere Spalten: leere Liste', Array.isArray(a[0].weitere) && a[0].weitere.length === 0);

// Geburtstag und Jahre im Bund für die Angaben zu einer Person
const tag = new Date(2026, 11, 12);
gleich('Geburtstag: Alter und nächster Geburtstag', (({ alter, wird, inTagen }) => [alter, wird, inTagen])(geburtstagInfo('1955-12-24', tag)), [70, 71, 12]);
gleich('Geburtstag heute: neues Alter', (({ alter, wird, inTagen }) => [alter, wird, inTagen])(geburtstagInfo('12.12.1966', tag)), [60, 60, 0]);
gleich('Geburtstag schon vorbei: nächstes Jahr', (({ alter, inTagen }) => [alter, inTagen])(geburtstagInfo('1990-01-05', tag)), [36, 24]);
gleich('Geburtstag ohne Jahr: kein Alter', (({ mitJahr, alter, wird, inTagen }) => [mitJahr, alter, wird, inTagen])(geburtstagInfo('1900-12-20', tag)), [false, null, null, 8]);
pruefe('kein Geburtstag: nichts', geburtstagInfo('', tag) === null && geburtstagInfo('unbekannt', tag) === null);
gleich('Jahre im Bund', [bundesjahre('1976', 2026), bundesjahre('WS 1976/77', 2026), bundesjahre('12.05.2001', 2026), bundesjahre('', 2026), bundesjahre('2030', 2026)],
  [50, 50, 25, null, null]);
// Vorgefertigte Filter der Mitgliederliste
const GRUPPEN = { Aktivitas: ['Fux', 'Aktiver Bursche', 'Inaktiver Bursche'], Altherrenschaft: ['Alter Herr'], Ehrenmitglieder: ['Ehrenmitglied'] };
const leute = [
  { id: 'a', vorname: 'Anton', nachname: 'Adler', name: 'Anton Adler', status: 'Fux', ort: 'Braunschweig', strasse: 'Am Markt 1', plz: '38100', email: 'a@beispiel.de', geburtstag: '2005-12-20', rezeption: '2025' },
  { id: 'b', vorname: 'Bruno', nachname: 'Berg', name: 'Bruno Berg', status: 'aktiver bursch', ort: 'braunschweig', strasse: 'Lindenweg 2', plz: '38106', email: '', geburtstag: '2003-01-05', rezeption: '2023', mobil: '0151 2345678' },
  { id: 'c', vorname: 'Carl', nachname: 'Christ', name: 'Dr. Carl Christ', status: 'Alter Herr', ort: 'Hannover', strasse: '', plz: '', email: 'c@beispiel.de', geburtstag: '1956-03-01', rezeption: '1976', kneipname: 'Kranich' },
  { id: 'd', vorname: 'Dieter', nachname: 'Dach', name: 'Dieter Dach', status: 'Alter Herr', ort: 'Braunschweig', strasse: 'Bergstraße 3', plz: '38102', email: 'd@beispiel.de', geburtstag: '1960-12-12', rezeption: '2001', beruf: 'Architekt' },
  { id: 'e', vorname: 'Emil', nachname: 'Eck', name: 'Emil Eck', status: 'Freund des Hauses', ort: 'Hamburg', strasse: 'Elbweg 4', plz: '20095', email: 'e@beispiel.de', geburtstag: '', rezeption: '' },
];
const fl = (f) => mitgliederFiltern(leute, f, { statusGruppen: GRUPPEN, jetzt: new Date(2026, 11, 12) });
const ids = (r) => r.treffer.map((p) => p.id).join('');
pruefe('Gruppe aus dem Status (auch „bursch“ statt „Bursche“, Groß/klein egal)', gruppeVon(leute[1], GRUPPEN) === 'Aktivitas' && gruppeVon(leute[4], GRUPPEN) === '' && gruppeVon({ status: '' }, GRUPPEN) === '');
pruefe('Hauptort: häufigster Wohnort, Schreibweise egal', hauptort(leute) === 'Braunschweig' && hauptort(leute.slice(2, 3)) === '');
pruefe('Suchtext enthält Telefonnummer ohne Leerzeichen', mitgliedSuchtext(leute[1]).includes('01512345678'));
let r = fl({});
gleich('ohne Filter: alle, nach Nachname', ids(r), 'abcde');
gleich('Chips der Gruppen mit Zahlen; leere Gruppen nicht, „Sonstige“ nur wenn nötig', r.gruppen.map((g) => `${g.label}:${g.anzahl}`),
  ['Alle:5', 'Aktivitas:2', 'Altherrenschaft:2', 'Sonstige:1']);
gleich('Auswahl-Chips mit Zahlen (Hauptort aus den Daten)', r.auswahl.map((a) => `${a.label}:${a.anzahl}`),
  ['Geburtstag in 30 Tagen:3', 'Jubiläum 2026:2', 'In Braunschweig:3', 'Ohne E-Mail:1', 'Ohne Anschrift:1']);
pruefe('keine Status-Chips ohne gewählte Gruppe', r.status.length === 0);
r = fl({ gruppe: 'Aktivitas' });
gleich('Gruppe Aktivitas', ids(r), 'ab');
gleich('… Status-Chips nur für vorkommende Status', r.status.map((x) => `${x.label}:${x.anzahl}`), ['Fux:1', 'Aktiver Bursche:1']);
gleich('… Gruppe und Status', ids(fl({ gruppe: 'Aktivitas', status: 'Aktiver Bursche' })), 'b');
gleich('Sonstige', ids(fl({ gruppe: '_ohne' })), 'e');
r = fl({ auswahl: 'geburtstag' });
gleich('Geburtstag in 30 Tagen: nach dem nächsten Geburtstag (heute zuerst)', ids(r), 'dab');
gleich('Jubiläum: nach Jahren im Bund (50 vor 25)', ids(fl({ auswahl: 'jubilaeum' })), 'cd');
gleich('Am Hauptort', ids(fl({ auswahl: 'ort' })), 'abd');
gleich('Ohne E-Mail / ohne Anschrift', [ids(fl({ auswahl: 'ohne-email' })), ids(fl({ auswahl: 'ohne-anschrift' }))], ['b', 'c']);
r = fl({ gruppe: 'Altherrenschaft', auswahl: 'geburtstag' });
gleich('Filter kombiniert', ids(r), 'd');
gleich('… Zahlen an den Chips berücksichtigen die übrigen Filter', [r.gruppen.find((g) => g.id === 'Aktivitas').anzahl, r.auswahl.find((a) => a.id === 'ohne-email').anzahl], [2, 0]);
gleich('mit Suche: Kneipname, Telefonnummer ohne Leerzeichen, Beruf', [ids(fl({ suche: 'kranich' })), ids(fl({ suche: '01512345678' })), ids(fl({ gruppe: 'Altherrenschaft', suche: 'architekt' }))], ['c', 'b', 'd']);
r = fl({ gruppe: 'Gibtsnicht', status: 'Fux', auswahl: 'unbekannt', region: 'atlantis', beruf: 'zauberei' });
gleich('Unbekanntes aus der Adresse gilt als „alle“', [r.filter, ids(r)], [{ gruppe: '', status: '', auswahl: '', alter: '', aktiv: '', ahseit: '', region: '', beruf: '' }, 'abcde']);
// Wohnregion und Berufsfeld (V22): dieselben wie in den Grafiken des Cockpits
r = fl({});
gleich('Region und Beruf als aufklappbare Reihen mit Zahlen', r.merkmale.map((m) => `${m.label}: ${m.chips.map((c) => `${c.label}:${c.anzahl}`).join(' ')}`),
  ['Region: Braunschweig:3 Hamburg:1 Hannover:1', 'Beruf: Architektur:1']);
gleich('… Region wählen (Braunschweig samt „braunschweig“)', [ids(fl({ region: 'braunschweig' })), fl({ region: 'braunschweig' }).merkmale[0].gewaehlt, fl({ region: 'braunschweig' }).filter.region], ['abd', 'Braunschweig', 'braunschweig']);
gleich('… Beruf wählen, mit Gruppe kombiniert', [ids(fl({ beruf: 'architektur' })), ids(fl({ region: 'braunschweig', gruppe: 'Aktivitas' }))], ['d', 'ab']);
gleich('… Zahlen an den Regionen berücksichtigen die übrigen Filter', fl({ gruppe: 'Altherrenschaft' }).merkmale[0].chips.map((c) => c.anzahl), [1, 0, 1]);
pruefe('… ohne Orte und Berufe keine Reihen', mitgliederFiltern([{ id: 'n', name: 'N' }], {}, { statusGruppen: GRUPPEN }).merkmale.length === 0);
gleich('… auch Status außerhalb der Gruppe und Eigenschaften von Objekten', [fl({ gruppe: 'Altherrenschaft', status: 'Fux' }).filter.status, fl({ gruppe: '__proto__' }).filter.gruppe, fl({ gruppe: 'toString' }).filter.gruppe], ['', '', '']);
// Echte Verzeichnisse: Abkürzungen, Status ohne Gruppe, leere Status, Verstorbene
pruefe('Abkürzungen zählen wie ausgeschrieben', ['AH', 'A.H.', 'a. h.', 'Alter Herr', 'alter  herr '].every((x) => statusSchluessel(x) === 'alter herr')
  && statusSchluessel('aB') === 'aktiver bursche' && statusSchluessel('i.a.B.') === 'inaktiver bursche' && statusSchluessel('Fuchs') === 'fux'
  && statusSchluessel('EM') === 'ehrenmitglied' && statusSchluessel('VG') === 'verkehrsgast' && statusSchluessel('Bursch') === 'bursche');
const echt = [
  { id: '1', nachname: 'Eins', status: 'AH', geburtstag: '1951-12-20', rezeption: '1976' },
  { id: '2', nachname: 'Zwei', status: 'A.H.', geburtstag: '', rezeption: '' },
  { id: '3', nachname: 'Drei', status: 'Konkneipant' },
  { id: '4', nachname: 'Vier', status: 'konkneipant' },
  { id: '5', nachname: 'Fünf', status: '' },
  { id: '6', nachname: 'Sechs', status: 'verstorben', geburtstag: '1940-12-15', rezeption: '1976' },
  { id: '7', nachname: 'Sieben', status: 'AH', geburtstag: '1945-12-18', rezeption: '2001', weitere: [{ feld: 'Todestag', wert: '03.05.2024' }] },
  { id: '8', nachname: 'Acht', status: 'aB', geburtstag: '2004-12-30', rezeption: '2024' },
];
const fe = (f) => mitgliederFiltern(echt, f, { statusGruppen: GRUPPEN, jetzt: new Date(2026, 11, 12) });
const ze = mitgliederZaehlen(echt, GRUPPEN);
gleich('Kacheln: Abkürzungen in ihrer Gruppe, „Sonstige“ mit den Status wie geschrieben', [ze.gruppen.map((g) => `${g.name}:${g.anzahl}`), ze.ohneStatus.map((w) => `${w.label}:${w.anzahl}`)],
  [['Aktivitas:1', 'Altherrenschaft:3', 'Ehrenmitglieder:0'], ['Konkneipant:2', 'ohne Angabe:1', 'verstorben:1']]);
r = fe({});
gleich('Chips: Gruppen mit Mitgliedern und „Sonstige“', r.gruppen.map((g) => `${g.label}:${g.anzahl}`), ['Alle:8', 'Aktivitas:1', 'Altherrenschaft:3', 'Sonstige:4']);
gleich('… Status ohne Gruppe für den Hinweis an Admins', r.unbekannt.map((w) => `${w.label}:${w.anzahl}`), ['Konkneipant:2', 'verstorben:1']);
r = fe({ gruppe: '_ohne' });
gleich('„Sonstige“: Status wie im Verzeichnis als Unterauswahl', r.status.map((x) => `${x.label}:${x.anzahl}`), ['Konkneipant:2', 'ohne Angabe:1', 'verstorben:1']);
gleich('… danach filtern (Schreibweise egal, leer = ohne Angabe)', [ids(fe({ gruppe: '_ohne', status: 'KONKNEIPANT' })), ids(fe({ gruppe: '_ohne', status: '_leer' }))], ['34', '5']);
gleich('… und es steht im Filter wie im Verzeichnis', fe({ gruppe: '_ohne', status: 'konkneipant' }).filter.status, 'Konkneipant');
gleich('Altherrenschaft mit „AH“ und „A.H.“ (nach Nachname)', ids(fe({ gruppe: 'Altherrenschaft' })), '172');
pruefe('Verstorben: Status oder Todestag', verstorben(echt[5]) && verstorben(echt[6]) && !verstorben(echt[0]) && verstorben({ status: '† 2019' }));
gleich('Geburtstag in 30 Tagen ohne Verstorbene', ids(fe({ auswahl: 'geburtstag' })), '18');
gleich('Jubiläum ohne Verstorbene', ids(fe({ auswahl: 'jubilaeum' })), '1');
gleich('runde Geburtstage und Jubiläen ohne Verstorbene', [rundeGeburtstage(echt, { jetzt: new Date(2026, 11, 12), tage: 30 }).map((g) => g.person.id),
  jubilaeen(echt, 2026).map((j) => j.person.id)], [['1'], ['1']]);
gleich('Status-Werte zusammengefasst', statusWerte(echt).map((w) => `${w.label}:${w.anzahl}`), ['AH:3', 'Konkneipant:2', 'aB:1', 'ohne Angabe:1', 'verstorben:1']);
// Spalte „verstorben“ mit „x“: diese Personen zeigt die Mitglieder-Seite gar nicht
pruefe('Markierung gesetzt: x, X, ja, †, Datum, Jahr, Häkchen', ['x', 'X', ' x ', 'ja', 'Ja', '†', '03.05.2024', 2019, true, 'TRUE', 'true'].every(markiert));
pruefe('… nicht gesetzt: leer, nein, 0, -, FALSE, leeres Häkchen', !['', ' ', 'nein', 'Nein', 'n', '0', 0, '-', '–', 'FALSE', 'false', false, null, undefined, 'lebt', '?'].some(markiert));
const tote = adressenAusZeilen([
  ['Name', 'Status', 'Ort', '', 'verstorben'],
  ['A', 'AH', 'Braunschweig', '', 'x'],
  ['B', 'AH', 'Hannover', 'Notiz ohne Überschrift', ''],
  ['C', 'AH', 'Celle', '', 'nein'],
  ['D', 'Fux', 'Braunschweig', '', 'X'],
  ['E', 'AH', 'Celle', '', true],
  ['F', 'AH', 'Celle', '', false],
]);
gleich('Spalte „verstorben“ erkannt, Spalte ohne Überschrift nicht', tote.map((p) => p.verstorben), ['x', '', 'nein', 'X', 'true', 'false']);
gleich('… verstorben nur mit gesetzter Markierung (auch Häkchen)', tote.filter(verstorben).map((p) => p.name), ['A', 'D', 'E']);
pruefe('… nicht unter „Weitere Angaben“', tote.every((p) => !p.weitere.length));
gleich('Überschriften „†“, „Sterbedatum“, „gest.“, „Verstorben?“', ['†', 'Sterbedatum', 'gest.', 'Verstorben?'].map((k) => adressenAusZeilen([['Name', 'Status', k], ['A', 'AH', '12.03.2019']])[0].verstorben),
  ['12.03.2019', '12.03.2019', '12.03.2019', '12.03.2019']);
pruefe('Weitere Spalte wie „Sterbedatum 2“ zählt nur mit Wert, nicht mit „nein“', verstorben({ status: 'AH', weitere: [{ feld: 'Sterbedatum 2', wert: '2019' }] })
  && !verstorben({ status: 'AH', weitere: [{ feld: 'Sterbedatum 2', wert: 'nein' }] }) && !verstorben({ status: 'AH', verstorben: '-' }));
const ov = ohneVerstorbene(echt);
gleich('Verstorbene ausblenden: übrige Personen und wie viele', [ov.personen.map((p) => p.id).join(''), ov.verstorbene], ['123458', 2]);
gleich('… Kacheln und „Sonstige“ danach ohne sie', [mitgliederZaehlen(ov.personen, GRUPPEN).ohneStatus.map((w) => `${w.label}:${w.anzahl}`),
  mitgliederFiltern(ov.personen, { gruppe: '_ohne' }, { statusGruppen: GRUPPEN }).status.map((x) => x.label)], [['Konkneipant:2', 'ohne Angabe:1'], ['Konkneipant', 'ohne Angabe']]);
gleich('… leere Liste', ohneVerstorbene(), { personen: [], verstorbene: 0 });

// Geburtsdatum unter anderen Überschriften („Gebdatum“ wie im echten Verzeichnis) und mit Schrägstrichen
const kopfGeb = (k) => adressenAusZeilen([['Name', 'Status', k], ['A', 'AH', '12.03.1956']])[0];
gleich('Überschriften fürs Geburtsdatum: Gebdatum, Geb.-Datum, Geb. am, geboren am, Birthday, mit Zusatz',
  ['Gebdatum', 'Geb.-Datum', 'Geb. am', 'geboren am', 'Birthday', 'Geburtsdatum (TT.MM.JJJJ)', 'GEBDATUM'].map((k) => kopfGeb(k).geburtstag), Array(7).fill('1956-03-12'));
gleich('… „Geburtsort“ und „Geburtsname“ sind kein Geburtsdatum', ['Geburtsort', 'Geburtsname'].map((k) => [kopfGeb(k).geburtstag, kopfGeb(k).weitere.length]), [['', 1], ['', 1]]);
const usa = adressenAusZeilen([['Name', 'Gebdatum'], ['A', '3/12/1956'], ['B', '11/30/1960'], ['C', '3/12/56'], ['D', '2/30/1956'], ['E', '1/5/1949']]);
gleich('Schrägstriche wie in Google Tabellen (amerikanisch): Monat zuerst, zweistelliges Jahr, ungültig leer', usa.map((p) => p.geburtstag),
  ['1956-03-12', '1960-11-30', '1956-03-12', '', '1949-01-05']);
const brit = adressenAusZeilen([['Name', 'Gebdatum'], ['A', '13/03/1956'], ['B', '3/12/1956']]);
gleich('… steht irgendwo der Tag vorn (13/03), gilt das für die ganze Spalte', brit.map((p) => p.geburtstag), ['1956-03-13', '1956-12-03']);
gleich('… Reihenfolge der Spalte erkennen', [monatZuerst(['3/12/1956', '11/30/1960']), monatZuerst(['3/12/1956', '13/03/1956']), monatZuerst([]), monatZuerst([20514, '12.03.1956'])], [true, false, true, true]);
const J = new Date(2026, 11, 13);
gleich('Zweistelliges Geburtsjahr liegt in der Vergangenheit', ['12.03.29', '5.1.05', '3/12/56', '1/5/26', '1/5/27'].map((v) => isoDate(geburtsdatum(v, { jetzt: J }))),
  ['1929-03-12', '2005-01-05', '1956-03-12', '2026-01-05', '1927-01-05']);
gleich('… vierstellig, ISO und Tageszahl wie bisher', ['12.03.1956', '1956-03-12', 20526].map((v) => isoDate(geburtsdatum(v, { jetzt: J }))), ['1956-03-12', '1956-03-12', '1956-03-12']);
gleich('Rezeption auch unter Rezdatum, Rez.-Datum, Rezeptionsdatum, rezipiert am, Mitglied seit',
  ['Rezdatum', 'Rez.-Datum', 'Rezeptionsdatum', 'rezipiert am', 'Mitglied seit'].map((k) => adressenAusZeilen([['Name', 'Status', k], ['A', 'AH', '10/15/1976']])[0].rezeption), Array(5).fill('10/15/1976'));
gleich('Jahr aus Datum mit Schrägstrichen, auch zweistellig', [jahrAus('10/15/1976'), jahrAus('10/15/76', J), jahrAus('15/10/05', J)], [1976, 1976, 2005]);

// „aktiv“ und „AH seit“: Jahre aus allem, was in Verzeichnissen steht; Dekaden-Filter für Alter, aktiv und AH seit
gleich('Jahr aus Jahreszahl, Datum, Zeitraum, Semester, Datum mit zweistelligem Jahr, Zahl und Tageszahl',
  ['1976', '12.05.1976', '1976–1981', 'WS 76/77', 'SS 82', 'SoSe 01', 'WS 99/00', '12.05.76', 1976, 28000, '', 'unbekannt', 'WS 1976/77'].map((v) => jahrAus(v, new Date(2026, 11, 12))),
  [1976, 1976, 1976, 1976, 1982, 2001, 1999, 1976, 1976, 1976, null, null, 1976]);
const mitAH = adressenAusZeilen([
  ['Name', 'Status', 'aktiv', 'AH seit', 'Rezeption', 'Geburtsdatum'],
  ['A', 'AH', 'WS 76/77', '1982', '', '12.03.1956'],
  ['B', 'Aktiver Bursche', '', '', '2024', '01.06.2004'],
  ['C', 'verstorben', 'SS 61', 'Philister seit 1967', '', '01.01.1940'],
]);
gleich('Spalten „aktiv“ und „AH seit“ erkannt', mitAH.map((p) => [p.aktiv, p.ahSeit]), [['WS 76/77', '1982'], ['', ''], ['SS 61', 'Philister seit 1967']]);
gleich('aktiv: Spalte, sonst Rezeption; AH seit', mitAH.map((p) => [aktivJahr(p), ahJahr(p)]), [[1976, 1982], [2024, null], [1961, 1967]]);
const fd = (f) => mitgliederFiltern(mitAH, f, { statusGruppen: GRUPPEN, jetzt: new Date(2026, 11, 12) });
r = fd({});
gleich('Dekaden mit Zahlen (Alter ohne Verstorbene)', r.dekaden.map((d) => `${d.label}: ${d.chips.map((c) => `${c.label}:${c.anzahl}`).join(' ')}`),
  ['Alter: 20–29:1 70–79:1', 'aktiv: 1960er:1 1970er:1 2020er:1', 'AH seit: 1960er:1 1980er:1']);
gleich('Dekade wählen: Alter 70–79', [ids(fd({ alter: '70' })), fd({ alter: '70' }).dekaden[0].gewaehlt], ['r2', '70–79']);
gleich('Dekade aktiv und AH seit kombiniert', [ids(fd({ aktiv: '1970', ahseit: '1980' })), ids(fd({ aktiv: '1960', ahseit: '1980' }))], ['r2', '']);
gleich('… Zahlen an den Dekaden berücksichtigen die übrigen Filter', fd({ aktiv: '1970' }).dekaden.find((d) => d.id === 'ahseit').chips.map((c) => c.anzahl), [0, 1]);
gleich('Dekade aus der Adresse, die es nicht gibt, gilt als „alle“', [fd({ alter: '35' }).filter.alter, fd({ alter: 'x' }).filter.alter, fd({ ahseit: '1990' }).filter.ahseit], ['', '', '']);
pruefe('Jubiläum aus „aktiv“, wenn die Rezeption fehlt', jubilaeen([{ id: 'j', aktiv: 'WS 76/77' }], 2026).length === 1);
pruefe('ohne Angaben keine Dekaden-Filter', mitgliederFiltern([{ id: 'n', name: 'N' }], {}, { statusGruppen: GRUPPEN }).dekaden.length === 0);

pruefe('ohne Hauptort keine Auswahl „In …“', !mitgliederFiltern(leute.slice(2, 4), {}, { statusGruppen: GRUPPEN }).auswahl.some((a) => a.id === 'ort'));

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

// ---- Tagesordnung im Kalendertermin
const terminTops = [{ id: 'k2', sitzungId: 'k', nr: '2', titel: 'Kasse', dauerMin: '15' }, { id: 'k1', sitzungId: 'k', nr: '1', titel: 'Begrüßung' },
  { id: 'x', sitzungId: 'andere', nr: '1', titel: 'Fremd' }];
gleich('Kalendertermin: Tagesordnung und Wege', sitzungsBeschreibung({ id: 'k' }, terminTops, { appUrl: 'https://app.beispiel.de/vorstand', dokLink: 'https://docs.google.com/document/d/D/edit#heading=h.1' }).split('\n'), [
  'Tagesordnung:', '1. Begrüßung', '2. Kasse (15 Min.)', '',
  'Sitzung und Punkte einreichen: https://app.beispiel.de/vorstand/#/sitzung/k', 'Notizen im Protokoll-Dokument: https://docs.google.com/document/d/D/edit#heading=h.1',
]);
gleich('Kalendertermin: ohne Punkte und ohne Adressen', sitzungsBeschreibung({ id: 'leer' }, terminTops).split('\n'),
  ['Die Tagesordnung folgt.', '', 'Tagesordnung und Protokoll in der Vorstands-App']);
gleich('Tagesordnung als Zeilen', tagesordnungZeilen([{ titel: 'A' }, { titel: 'B', dauerMin: '5' }]), ['1. A', '2. B (5 Min.)']);

// ---- Beschlussbuch
const bbDaten = {
  Sitzungen: [
    { id: 'a', titel: 'Vorstandssitzung', art: 'Vorstand', beginn: '2025-11-03T19:30' },
    { id: 'b', titel: 'Vorstandssitzung', art: 'Vorstand', beginn: '2026-02-02T19:30' },
    { id: 'c', titel: 'Mitgliederversammlung', art: 'HBV', beginn: '2026-03-10T18:00' },
  ],
  Tagesordnung: [
    { id: 'ta1', sitzungId: 'a', nr: '1', titel: 'Haus' },
    { id: 'tb1', sitzungId: 'b', nr: '1', titel: 'Kasse' }, { id: 'tb2', sitzungId: 'b', nr: '2', titel: 'Heizung' },
    { id: 'tc1', sitzungId: 'c', nr: '1', titel: 'Entlastung' },
  ],
  Beschluesse: [
    { id: 'b2', sitzungId: 'b', topId: 'tb2', text: 'Wartungsvertrag für die Heizung abschließen', ja: '5', nein: '1', enthaltung: '0', angenommen: 'ja' },
    { id: 'b1', sitzungId: 'b', topId: 'tb1', text: 'Kassenprüfer bestätigt', ja: '6', nein: '0', enthaltung: '0', angenommen: 'ja' },
    { id: 'a1', sitzungId: 'a', topId: 'ta1', text: 'Dachrinne erneuern', ja: '2', nein: '4', enthaltung: '1', angenommen: 'nein' },
    { id: 'c1', sitzungId: 'c', topId: 'tc1', text: 'Der Vorstand wird entlastet', ja: '20', nein: '0', enthaltung: '2', angenommen: 'ja' },
    { id: 'weg', sitzungId: 'geloescht', topId: '', text: 'Aus einer gelöschten Sitzung', angenommen: 'ja' },
  ],
};
const bb = beschlussbuch(bbDaten);
gleich('Beschlussbuch: neueste Sitzung zuerst, je Sitzung nach Tagesordnung', bb.gruppen.map((g) => [g.sitzung.id, g.beschluesse.map((x) => x.id)]),
  [['c', ['c1']], ['b', ['b1', 'b2']], ['a', ['a1']]]);
gleich('Beschlussbuch: gelöschte Sitzungen zählen nicht', [bb.anzahl, bb.gesamt], [4, 4]);
gleich('Beschlussbuch: Jahre mit Zahlen, Ergebnisse', [bb.jahre, bb.ergebnisse], [[{ jahr: 2026, anzahl: 3 }, { jahr: 2025, anzahl: 1 }], { angenommen: 3, abgelehnt: 1 }]);
gleich('Beschlussbuch: Punkt am Beschluss, Nummer wie auf der Sitzungsseite', [bb.gruppen[1].beschluesse[1].top.titel, bb.gruppen[1].beschluesse[1].topNr], ['Heizung', 2]);
const heiz = beschlussbuch(bbDaten, { suche: 'HEIZUNG wartung' });
gleich('Beschlussbuch: Suche – alle Wörter, Groß/klein egal', heiz.gruppen.flatMap((g) => g.beschluesse.map((x) => x.id)), ['b2']);
gleich('Beschlussbuch: Suche im Punkt und in der Sitzung, Umlaute egal', [beschlussbuch(bbDaten, { suche: 'kasse' }).anzahl,
  beschlussbuch(bbDaten, { suche: 'Mitgliederversammlung' }).anzahl, beschlussbuch(bbDaten, { suche: 'prufer' }).anzahl,
  beschlussbuch(bbDaten, { suche: 'pruefer' }).anzahl], [1, 1, 0, 1]);
const j2026 = beschlussbuch(bbDaten, { jahr: '2026' });
gleich('Beschlussbuch: Jahr', [j2026.anzahl, j2026.ergebnisse, j2026.jahre.find((j) => j.jahr === 2025).anzahl], [3, { angenommen: 3, abgelehnt: 0 }, 1]);
const abgelehnt = beschlussbuch(bbDaten, { ergebnis: 'abgelehnt' });
gleich('Beschlussbuch: nur abgelehnte, Jahreszahlen passen dazu', [abgelehnt.anzahl, abgelehnt.jahre.map((j) => j.anzahl)], [1, [0, 1]]);
gleich('Beschlussbuch: nichts gefunden', [beschlussbuch(bbDaten, { suche: 'Fahrrad' }).anzahl, beschlussbuch(bbDaten, { suche: 'Fahrrad' }).gruppen.length], [0, 0]);
gleich('Beschlussbuch: leer', beschlussbuch({}).gesamt, 0);

console.log(`Logik: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
