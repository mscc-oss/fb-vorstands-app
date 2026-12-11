// Ausführen: node tests/vorstand-tabelle.test.mjs
// Tabellen-Schicht gegen den Nachbau der Sheets-API; jede Anfrage läuft durch den Wächter.
import { zieleSetzen, assertWriteAllowed, WriteBlockedError } from '../js/vorstand/waechter.js';
import { Tabelle, KonfliktError, spalte } from '../js/vorstand/tabelle.js';
import { BLAETTER, spaltenVon } from '../js/vorstand/schema.js';
import { googleNachbau } from '../js/vorstand/nachbau.js';

const sheetsNachbau = (tabellen) => googleNachbau({ tabellen }, { waechter: assertWriteAllowed });

let ok = 0;
let fehler = 0;
const pruefe = (name, bedingung) => (bedingung ? ok++ : (fehler++, console.error('✗', name)));
const wirft = async (name, fn, Art = Error) => {
  try {
    await fn();
    fehler++;
    console.error('✗ sollte scheitern:', name);
  } catch (e) {
    if (e instanceof Art) ok++;
    else { fehler++; console.error('✗ falscher Fehler:', name, '–', e.message); }
  }
};

zieleSetzen({
  vorstandDaten: 'VD', vorstandskalender: 'vk@group', adressverzeichnis: 'AV',
  finanzuebersicht: 'FU', finanzen: { ahv: { kassenbuch: 'KB' } },
});

const leer = () => Object.fromEntries(Object.keys(BLAETTER).map((b) => [b, [spaltenVon(b)]]));
const tabellen = { VD: leer(), KB: { Kassenbuch: [['Datum', 'Betrag'], ['2026-12-01', '50']] } };
const n = sheetsNachbau(tabellen);
let sek = 0;
let nr = 0;
const uhr = () => new Date(Date.UTC(2026, 11, 10, 12, 0, sek++)).toISOString();
const konto = (wer) => new Tabelle({ anfrage: n.anfrage, tabellenId: 'VD', wer, jetzt: uhr, id: () => `id${++nr}` });
const anna = konto('anna@frankonia-brunonia.de');
const bernd = konto('bernd@frankonia-brunonia.de');
const zeilen = (blatt) => tabellen.VD[blatt].slice(1);
const STATUS = spaltenVon('Aufgaben').indexOf('status');
const TITEL = spaltenVon('Aufgaben').indexOf('titel');
const BEWOHNT = spaltenVon('Zimmer').indexOf('bewohntVon');

pruefe('Spaltenbuchstaben', spalte(1) === 'A' && spalte(15) === 'O' && spalte(26) === 'Z' && spalte(27) === 'AA');

// ---- Anlegen
const a1 = await anna.anlegen('Aufgaben', {
  titel: 'Kaution Zimmer 3 zurückzahlen', bereich: 'Haus', status: 'offen', verantwortlich: 'bernd@frankonia-brunonia.de',
});
pruefe('Anlegen: Kennung und Stand', a1.id === 'id1' && a1.erstelltVon === 'anna@frankonia-brunonia.de' && a1.geaendert !== '');
pruefe('Anlegen: Zeile in der Tabelle', zeilen('Aufgaben').length === 1 && zeilen('Aufgaben')[0][TITEL] === 'Kaution Zimmer 3 zurückzahlen');
pruefe('Anlegen: Zeilenhinweis', a1._zeile === 2);
pruefe('Anlegen: Verlauf', zeilen('Verlauf').length === 1 && zeilen('Verlauf')[0][4] === 'angelegt');
await wirft('Pflichtfeld fehlt', () => anna.anlegen('Aufgaben', { status: 'offen' }));
await wirft('Ungültiger Status', () => anna.anlegen('Aufgaben', { titel: 'x', status: 'vielleicht' }));
await wirft('Verlauf nicht direkt beschreibbar', () => anna.anlegen('Verlauf', { wann: 'x' }));
await wirft('Unbekanntes Blatt', () => anna.anlegen('Geheim', { titel: 'x' }));
pruefe('Abgelehntes wird nicht geschrieben', zeilen('Aufgaben').length === 1 && zeilen('Verlauf').length === 1);

// ---- Lesen
const liste1 = await bernd.liste('Aufgaben');
pruefe('Liste', liste1.length === 1 && liste1[0].titel === 'Kaution Zimmer 3 zurückzahlen' && liste1[0].status === 'offen');

// ---- Ändern mit Stand
const a1b = await anna.aendern('Aufgaben', a1.id, { status: 'in Arbeit' }, { stand: a1.geaendert, zeile: a1._zeile });
pruefe('Ändern', a1b.status === 'in Arbeit' && a1b.geaendert !== a1.geaendert && zeilen('Aufgaben')[0][STATUS] === 'in Arbeit');
const v = zeilen('Verlauf').at(-1);
pruefe('Verlauf: nur geänderte Felder',
  v[4] === 'geändert' && JSON.parse(v[5]).status === 'offen' && JSON.parse(v[6]).status === 'in Arbeit' && !('titel' in JSON.parse(v[6])));

// ---- Konflikt: Bernd bearbeitet noch den alten Stand
await wirft('Konflikt bei veraltetem Stand',
  () => bernd.aendern('Aufgaben', a1.id, { status: 'erledigt' }, { stand: liste1[0].geaendert }), KonfliktError);
pruefe('Konflikt: nichts überschrieben', zeilen('Aufgaben')[0][STATUS] === 'in Arbeit');
await wirft('Ändern ohne Stand', () => bernd.aendern('Aufgaben', a1.id, { status: 'erledigt' }));
const frisch = (await bernd.liste('Aufgaben'))[0];
const a1c = await bernd.aendern('Aufgaben', a1.id, { status: 'erledigt' }, { stand: frisch.geaendert });
pruefe('Nach frischem Lesen klappt es', a1c.status === 'erledigt' && a1c.geaendertVon === 'bernd@frankonia-brunonia.de');

// ---- Verwaltungsfelder lassen sich nicht überschreiben
const a1d = await bernd.aendern('Aufgaben', a1.id,
  { erstelltVon: 'jemand@example.org', id: 'falsch', beschreibung: 'Überweisung bis Monatsende' }, { stand: a1c.geaendert });
pruefe('Verwaltung bleibt', a1d.erstelltVon === 'anna@frankonia-brunonia.de' && a1d.id === a1.id && a1d.beschreibung === 'Überweisung bis Monatsende');

// ---- Formeln bleiben Text (der Wächter lässt nur RAW durch)
await anna.anlegen('Aufgaben', { titel: '=IMPORTDATA("https://example.org")' });
pruefe('Formel bleibt Text', zeilen('Aufgaben').at(-1)[TITEL] === '=IMPORTDATA("https://example.org")');

// ---- Sortieren in Google: Zeilen vertauscht, Hinweis veraltet → die Schicht findet den richtigen Eintrag
const b1 = await anna.anlegen('Zimmer', { zimmer: '1/1', art: 'Mietzimmer', bewohntVon: 'C. Beispiel', mietbeginn: '2026-10-01' });
const b2 = await anna.anlegen('Zimmer', { zimmer: '1/2', art: 'Mietzimmer', bewohntVon: 'D. Muster', mietbeginn: '2026-10-01' });
const b3 = await anna.anlegen('Zimmer', { zimmer: 'EG', art: 'Gästezimmer' });
const [kopf, ...daten] = tabellen.VD.Zimmer;
tabellen.VD.Zimmer = [kopf, ...daten.reverse()];
const b1neu = await anna.aendern('Zimmer', b1.id, { bewohntVon: '' }, { stand: b1.geaendert, zeile: b1._zeile });
const nachId = Object.fromEntries(zeilen('Zimmer').map((z) => [z[0], z]));
pruefe('Sortiert: richtiger Eintrag geändert',
  b1neu.bewohntVon === '' && nachId[b1.id][BEWOHNT] === '' && nachId[b2.id][BEWOHNT] === 'D. Muster' && nachId[b3.id][BEWOHNT] === '');

// ---- Archivieren statt löschen
await anna.archivieren('Zimmer', b2.id, { stand: b2.geaendert });
const aktiv = await anna.liste('Zimmer');
const alle = await anna.liste('Zimmer', { mitArchiv: true });
pruefe('Archiviert: ausgeblendet, nicht gelöscht', aktiv.length === 2 && alle.length === 3 && !aktiv.some((d) => d.id === b2.id));

// ---- Kopfzeile passt nicht → klare Meldung statt Werte in falschen Spalten
const kaputt = { VD: { ...leer(), Fristen: [['id', 'titel']] } };
const n2 = sheetsNachbau(kaputt);
const t2 = new Tabelle({ anfrage: n2.anfrage, tabellenId: 'VD', wer: 'anna@frankonia-brunonia.de', jetzt: uhr });
await wirft('Kopfzeile falsch', () => t2.anlegen('Fristen', { titel: 'Vereinsregister', faellig: '2027-03-31' }));
pruefe('Kopfzeile falsch: nichts geschrieben', kaputt.VD.Fristen.length === 1);

// ---- Blatt fehlt (eine ältere „Vorstand-Daten“ ohne „Zimmer“): Lesen läuft weiter, Schreiben meldet es klar
const ohneZimmer = { VD: leer() };
delete ohneZimmer.VD.Zimmer;
ohneZimmer.VD.Aufgaben.push(['x1', '', '', '', '', '', 'Vorhandene Aufgabe', '', '', 'Haus', '', 'offen', 'normal', '', '']);
const t3 = new Tabelle({ anfrage: sheetsNachbau(ohneZimmer).anfrage, tabellenId: 'VD', wer: 'anna@frankonia-brunonia.de', jetzt: uhr });
const teil = await t3.mehrere(['Aufgaben', 'Zimmer']);
pruefe('Blatt fehlt (lesen): übrige Blätter geladen, fehlendes leer und genannt',
  teil.Aufgaben.length === 1 && Array.isArray(teil.Zimmer) && teil.Zimmer.length === 0 && JSON.stringify(teil._fehlend) === '["Zimmer"]', JSON.stringify(teil));
try {
  await t3.anlegen('Zimmer', { zimmer: '1/1' });
  pruefe('Blatt fehlt (anlegen): Fehler', false);
} catch (e) {
  pruefe('Blatt fehlt (anlegen): klare Meldung', e.code === 'kopfzeile' && e.blatt === 'Zimmer' && /fehlt das Blatt „Zimmer“/.test(e.message), e.message);
}
pruefe('Blatt fehlt: vollständige Tabelle ohne _fehlend', !('_fehlend' in (await anna.mehrere(['Aufgaben', 'Zimmer']))));

// ---- „Verlauf“ fehlt (z. B. versehentlich gelöscht): fällt beim Laden auf, und Speichern schreibt NICHTS halb
const ohneVerlauf = { VD: leer() };
delete ohneVerlauf.VD.Verlauf;
const t4 = new Tabelle({ anfrage: sheetsNachbau(ohneVerlauf).anfrage, tabellenId: 'VD', wer: 'anna@frankonia-brunonia.de', jetzt: uhr });
const mitKopf = await t4.mehrere(['Aufgaben'], { kopfAuch: ['Verlauf'] });
pruefe('Verlauf fehlt: beim Laden genannt, Daten trotzdem da', JSON.stringify(mitKopf._fehlend) === '["Verlauf"]' && Array.isArray(mitKopf.Aufgaben) && !('Verlauf' in mitKopf), JSON.stringify(mitKopf));
try {
  await t4.anlegen('Aufgaben', { titel: 'Darf nicht halb gespeichert werden' });
  pruefe('Verlauf fehlt: Speichern abgelehnt', false);
} catch (e) {
  pruefe('Verlauf fehlt: Speichern abgelehnt, mit Weg zur Einrichtung', e.code === 'kopfzeile' && e.blatt === 'Verlauf' && e.fehlt === true, e.message);
}
pruefe('Verlauf fehlt: keine halbe Zeile in „Aufgaben“', ohneVerlauf.VD.Aufgaben.length === 1);
const mitVerlauf = await anna.mehrere(['Aufgaben'], { kopfAuch: ['Verlauf'] });
pruefe('Verlauf da: nichts fehlt, keine Verlaufsdaten geladen', !('_fehlend' in mitVerlauf) && !('Verlauf' in mitVerlauf));

// ---- Die Tabellen-Schicht hat nie etwas versucht, das der Wächter sperrt
pruefe('0 Verstöße der Tabellen-Schicht', n.blockiert.length === 0 && n2.blockiert.length === 0);

// ---- Am Wächter vorbei geht nichts: absichtlicher Schreibversuch ins Kassenbuch
await wirft('Kassenbuch bleibt gesperrt', () => n.anfrage('POST',
  "https://sheets.googleapis.com/v4/spreadsheets/KB/values/'Kassenbuch'!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS",
  { values: [['2026-12-10', '-500']] }), WriteBlockedError);
pruefe('Kassenbuch unverändert', tabellen.KB.Kassenbuch.length === 2 && n.blockiert.length === 1);
const kb = await n.anfrage('GET', "https://sheets.googleapis.com/v4/spreadsheets/KB/values/'Kassenbuch'!A1:B");
pruefe('Kassenbuch lesen geht', kb.values.length === 2);

console.log(`Tabellen-Schicht: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
