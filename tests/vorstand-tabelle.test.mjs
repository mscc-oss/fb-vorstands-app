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

// ---- Kopfzeile einer älteren Version (hinten fehlen neue Spalten, V13): lesen ja, Schreiben erst nach „Tabelle ergänzen“
const aelter = { VD: leer() };
aelter.VD.Kontoauszuege = [spaltenVon('Kontoauszuege').slice(0, -1),
  ['k1', '', '', '', '', '', 'AHV', '…1234', '1/2027', '2027-01-01', '2027-01-31', '100.00', '150.00', '50.00', '0.00', '2']];
const t5 = new Tabelle({ anfrage: sheetsNachbau(aelter).anfrage, tabellenId: 'VD', wer: 'anna@frankonia-brunonia.de', jetzt: uhr });
const kurzGelesen = await t5.mehrere(['Kontoauszuege']);
pruefe('Ältere Kopfzeile: gelesen (neue Spalte leer) und in _kurz genannt', kurzGelesen.Kontoauszuege.length === 1 && kurzGelesen.Kontoauszuege[0].neuerSaldo === '150.00'
  && kurzGelesen.Kontoauszuege[0].kategorien === '' && JSON.stringify(kurzGelesen._kurz) === '["Kontoauszuege"]', JSON.stringify(kurzGelesen));
try {
  await t5.anlegen('Kontoauszuege', { verband: 'AHV', von: '2027-02-01', bis: '2027-02-28', alterSaldo: '150.00', neuerSaldo: '150.00' });
  pruefe('Ältere Kopfzeile (anlegen): Fehler', false);
} catch (e) {
  pruefe('Ältere Kopfzeile (anlegen): klare Meldung, nichts geschrieben', e.code === 'kopfzeile' && aelter.VD.Kontoauszuege.length === 2, e.message);
}
const vertauscht = { VD: leer() };
vertauscht.VD.Kontoauszuege = [spaltenVon('Kontoauszuege').slice(0, -2).reverse()];
await wirft('Kopfzeile vertauscht (nicht nur kürzer): Lesen scheitert weiter klar',
  () => new Tabelle({ anfrage: sheetsNachbau(vertauscht).anfrage, tabellenId: 'VD', wer: 'anna@frankonia-brunonia.de', jetzt: uhr }).mehrere(['Kontoauszuege']));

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
// … auch nicht beim Sammel-Schreiben (V15): zuerst „Verlauf“ prüfen, dann schreiben
try {
  await t4.anlegenMehrere('Aufgaben', [{ titel: 'Auch gebündelt nicht halb' }, { titel: 'Zweite' }]);
  pruefe('Verlauf fehlt: Sammel-Anlegen abgelehnt', false);
} catch (e) {
  pruefe('Verlauf fehlt: Sammel-Anlegen abgelehnt, nichts geschrieben', e.code === 'kopfzeile' && e.blatt === 'Verlauf' && ohneVerlauf.VD.Aufgaben.length === 1, e.message);
}
const spaeterOhne = { VD: leer() };
const vorhanden = await new Tabelle({ anfrage: sheetsNachbau(spaeterOhne).anfrage, tabellenId: 'VD', wer: 'anna@frankonia-brunonia.de', jetzt: uhr })
  .anlegen('Aufgaben', { titel: 'Schon da' });
delete spaeterOhne.VD.Verlauf; // etwa beim Aufräumen alter Blätter erwischt
const vorAendern = JSON.stringify(spaeterOhne.VD.Aufgaben);
try {
  await new Tabelle({ anfrage: sheetsNachbau(spaeterOhne).anfrage, tabellenId: 'VD', wer: 'anna@frankonia-brunonia.de', jetzt: uhr })
    .aendernMehrere([{ blatt: 'Aufgaben', id: vorhanden.id, felder: { status: 'erledigt' }, stand: vorhanden.geaendert }]);
  pruefe('Verlauf fehlt: Sammel-Ändern abgelehnt', false);
} catch (e) {
  pruefe('Verlauf fehlt: Sammel-Ändern abgelehnt, Zeile unverändert', e.code === 'kopfzeile' && e.blatt === 'Verlauf' && JSON.stringify(spaeterOhne.VD.Aufgaben) === vorAendern, e.message);
}
const mitVerlauf = await anna.mehrere(['Aufgaben'], { kopfAuch: ['Verlauf'] });
pruefe('Verlauf da: nichts fehlt, keine Verlaufsdaten geladen', !('_fehlend' in mitVerlauf) && !('Verlauf' in mitVerlauf));

// ---- Mehreres auf einmal (V15): wenige Anfragen, alles oder nichts
const anfragen = [];
const zaehlend = new Tabelle({ anfrage: (m, u, b) => { anfragen.push(`${m} ${decodeURIComponent(u)}`); return n.anfrage(m, u, b); },
  tabellenId: 'VD', wer: 'anna@frankonia-brunonia.de', jetzt: uhr, id: () => `id${++nr}` });
await zaehlend.liste('Tagesordnung'); // Kopfzeilen prüfen, damit unten nur die Schreibanfragen zählen
await zaehlend.liste('Verlauf').catch(() => {});
const topsVorher = zeilen('Tagesordnung').length;
const verlaufVorher = zeilen('Verlauf').length;
anfragen.length = 0;
const neueTops = await zaehlend.anlegenMehrere('Tagesordnung', [
  { sitzungId: 's9', nr: '1', titel: 'Begrüßung' }, { sitzungId: 's9', nr: '2', titel: 'Kassenbericht', dauerMin: '15' }, { sitzungId: 's9', nr: '3', titel: 'Verschiedenes' },
]);
pruefe('mehrere anlegen: drei Zeilen, ein Anhängen plus ein Verlauf', zeilen('Tagesordnung').length === topsVorher + 3
  && zeilen('Verlauf').length === verlaufVorher + 3 && anfragen.length === 2 && anfragen.every((a) => a.startsWith('POST')));
pruefe('mehrere anlegen: eigene Kennungen, Zeilen in Reihenfolge', new Set(neueTops.map((t) => t.id)).size === 3
  && neueTops[1].titel === 'Kassenbericht' && neueTops[1]._zeile === neueTops[0]._zeile + 1);
await wirft('mehrere anlegen: ein ungültiger Eintrag – nichts geschrieben', () => zaehlend.anlegenMehrere('Tagesordnung', [
  { sitzungId: 's9', titel: 'gut' }, { sitzungId: 's9' },
]));
pruefe('… wirklich nichts geschrieben', zeilen('Tagesordnung').length === topsVorher + 3 && zeilen('Verlauf').length === verlaufVorher + 3);
pruefe('mehrere anlegen: leere Liste ohne Anfrage', (await zaehlend.anlegenMehrere('Tagesordnung', [])).length === 0);

const aufgabeX = await zaehlend.anlegen('Aufgaben', { titel: 'Protokoll verschicken', status: 'offen' });
const beschlussX = await zaehlend.anlegen('Beschluesse', { sitzungId: 's9', text: 'Wird archiviert' });
anfragen.length = 0;
const geaendert = await zaehlend.aendernMehrere([
  { blatt: 'Tagesordnung', id: neueTops[0].id, felder: { notizen: 'Alle da', ergebnis: 'eröffnet' }, stand: neueTops[0].geaendert, zeile: neueTops[0]._zeile },
  { blatt: 'Tagesordnung', id: neueTops[2].id, felder: { notizen: 'Nichts' }, stand: neueTops[2].geaendert, zeile: neueTops[0]._zeile }, // falscher Hinweis
  { blatt: 'Aufgaben', id: aufgabeX.id, felder: { verantwortlich: 'bernd@frankonia-brunonia.de' }, stand: aufgabeX.geaendert },
  { blatt: 'Beschluesse', id: beschlussX.id, archivieren: true, stand: beschlussX.geaendert, zeile: beschlussX._zeile },
]);
const tz = (id) => zeilen('Tagesordnung').find((z) => z[0] === id);
const NOTIZEN = spaltenVon('Tagesordnung').indexOf('notizen');
pruefe('mehrere ändern über Blätter: Werte stehen in den richtigen Zeilen', tz(neueTops[0].id)[NOTIZEN] === 'Alle da' && tz(neueTops[2].id)[NOTIZEN] === 'Nichts'
  && tz(neueTops[1].id)[NOTIZEN] === '' && geaendert[2].verantwortlich === 'bernd@frankonia-brunonia.de' && !!geaendert[3].archiviert);
const verlaufNeu = zeilen('Verlauf').slice(-4);
pruefe('mehrere ändern: Verlauf mit Aktion je Eintrag', verlaufNeu.map((z) => z[4]).join() === 'geändert,geändert,geändert,archiviert'
  && JSON.parse(verlaufNeu[0][6]).ergebnis === 'eröffnet');
pruefe('mehrere ändern: ein Schreiben für alle Zeilen, ein Verlauf', anfragen.filter((a) => a.startsWith('POST')).length === 2
  && anfragen.some((a) => a.includes('values:batchUpdate')));
pruefe('mehrere ändern: archiviert verschwindet aus der Liste', !(await anna.liste('Beschluesse')).some((b) => b.id === beschlussX.id));

const frischB = (await bernd.liste('Tagesordnung')).find((t) => t.id === neueTops[1].id);
await bernd.aendern('Tagesordnung', frischB.id, { beschreibung: 'von Bernd' }, { stand: frischB.geaendert, zeile: frischB._zeile });
const vorKonflikt = JSON.stringify(tabellen.VD.Tagesordnung);
try {
  await zaehlend.aendernMehrere([
    { blatt: 'Tagesordnung', id: neueTops[1].id, felder: { notizen: 'zu spät' }, stand: neueTops[1].geaendert },
    { blatt: 'Tagesordnung', id: neueTops[0].id, felder: { notizen: 'auch nicht' }, stand: geaendert[0].geaendert },
  ]);
  pruefe('mehrere ändern: Konflikt erkannt', false);
} catch (e) {
  pruefe('mehrere ändern: Konflikt nennt genau den geänderten Eintrag', e instanceof KonfliktError && e.konflikte.length === 1
    && e.konflikte[0].id === neueTops[1].id && e.konflikte[0].aktuell.beschreibung === 'von Bernd');
}
pruefe('mehrere ändern: bei Konflikt nichts geschrieben', JSON.stringify(tabellen.VD.Tagesordnung) === vorKonflikt);
await wirft('mehrere ändern: doppelter Eintrag', () => zaehlend.aendernMehrere([
  { blatt: 'Aufgaben', id: aufgabeX.id, felder: {}, stand: 'x' }, { blatt: 'Aufgaben', id: aufgabeX.id, felder: {}, stand: 'x' },
]));
await wirft('mehrere ändern: ohne Stand', () => zaehlend.aendernMehrere([{ blatt: 'Aufgaben', id: aufgabeX.id, felder: {} }]));
await wirft('mehrere ändern: Verlauf nicht', () => zaehlend.aendernMehrere([{ blatt: 'Verlauf', id: 'x', felder: {}, stand: '' }]));

// ---- Mehrere Schritte, ein Verlauf (V18)
{
  const appends = () => n.anfragen.filter((a) => a.method === 'POST' && decodeURIComponent(a.url).includes("'Verlauf'!A1:append")).length;
  const vorher = zeilen('Verlauf').length;
  const a0 = appends();
  const erg = await anna.mitVerlauf(async (verlauf) => {
    const x = await anna.anlegen('Aufgaben', { titel: 'Sammeln 1', status: 'offen', prioritaet: 'normal', bereich: 'Allgemein' }, { verlauf });
    const [y] = await anna.anlegenMehrere('Aufgaben', [{ titel: 'Sammeln 2', status: 'offen', prioritaet: 'normal', bereich: 'Allgemein' }], { verlauf });
    const x2 = await anna.aendern('Aufgaben', x.id, { status: 'erledigt' }, { stand: x.geaendert, zeile: x._zeile, verlauf });
    await anna.aendernMehrere([{ blatt: 'Aufgaben', id: y.id, stand: y.geaendert, zeile: y._zeile, archivieren: true }], { verlauf });
    pruefe('gesammelt: noch nichts im Verlauf', zeilen('Verlauf').length === vorher && verlauf.length === 4);
    return x2;
  });
  pruefe('mitVerlauf gibt das Ergebnis zurück', erg.status === 'erledigt');
  pruefe('vier Einträge mit einer einzigen Anfrage', zeilen('Verlauf').length === vorher + 4 && appends() === a0 + 1);
  const V = spaltenVon('Verlauf');
  const neu4 = zeilen('Verlauf').slice(-4);
  pruefe('… in der Reihenfolge der Schritte', neu4.map((z) => z[V.indexOf('aktion')]).join() === 'angelegt,angelegt,geändert,archiviert');
  pruefe('… jeder mit seinem eigenen Zeitpunkt', new Set(neu4.map((z) => z[V.indexOf('wann')])).size === 4);

  // Scheitert ein Schritt, kommt trotzdem alles bis dahin in den Verlauf – gemeldet wird der Fehler des Schritts
  const vorher2 = zeilen('Verlauf').length;
  await wirft('Schritt scheitert: dessen Fehler', () => anna.mitVerlauf(async (verlauf) => {
    await anna.anlegen('Aufgaben', { titel: 'Vor dem Fehler', status: 'offen', prioritaet: 'normal', bereich: 'Allgemein' }, { verlauf });
    await anna.anlegen('Aufgaben', { titel: 'kaputt', status: 'gibtsnicht' }, { verlauf });
  }));
  pruefe('… der geschriebene Schritt steht im Verlauf', zeilen('Verlauf').length === vorher2 + 1);

  // Vorab vergebene Kennung und reines Prüfen
  const mitId = await anna.anlegen('Aufgaben', { titel: 'Mit Kennung', status: 'offen', prioritaet: 'normal', bereich: 'Allgemein' }, { id: 'vorab-1' });
  pruefe('anlegen mit vorab vergebener Kennung', mitId.id === 'vorab-1' && zeilen('Aufgaben').some((z) => z[0] === 'vorab-1'));
  const a1 = n.anfragen.length;
  await wirft('prüfen: Pflichtfeld fehlt', async () => anna.pruefen('Aufgaben', [{ titel: 'gut', status: 'offen' }, { titel: '' }]));
  await wirft('prüfen: Wert nicht erlaubt', async () => anna.pruefen('Aufgaben', [{ titel: 'x', status: 'gibtsnicht' }]));
  await wirft('prüfen: Verlauf ist kein Datensatz-Blatt', async () => anna.pruefen('Verlauf', [{}]));
  anna.pruefen('Aufgaben', [{ titel: 'gut', status: 'offen', prioritaet: 'normal', bereich: 'Allgemein' }]);
  pruefe('prüfen schickt keine Anfrage', n.anfragen.length === a1);
}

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
