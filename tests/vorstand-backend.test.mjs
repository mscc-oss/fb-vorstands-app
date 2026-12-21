// Ausführen: node tests/vorstand-backend.test.mjs
// Datenzugriff (js/backend/backend.js) mit den Demo-Daten im Nachbau der Google-Schnittstellen – derselbe Code wie
// mit Google, jede Anfrage durch den Wächter. Dazu die Prüfung der privaten Konfiguration.
import { erzeugeDemo } from '../js/backend/demo.js';
import { terminNachGoogle, VorstandBackend } from '../js/backend/backend.js';
import { validatePrivateConfig, privateConfigTesten, dateiartPruefen } from '../js/lib/konfiguration.js';
import { isoDate } from '../js/lib/dates.js';
import { merge } from '../js/config.js';
import { zimmerAusTabelle } from '../js/vorstand/zimmer.js';
import { spaltenVon, zeileZuDatensatz } from '../js/vorstand/schema.js';
import { verstorben, ohneVerstorbene } from '../js/vorstand/logik.js';
import { kassen, verlaufVon } from '../js/vorstand/finanzen.js';

let ok = 0;
let fehler = 0;
const pruefe = (name, b, info = '') => (b ? ok++ : (fehler++, console.error('✗', name, info)));
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);

const { backend, nachbau, cfg } = erzeugeDemo({});
const kalender = () => nachbau.daten.kalender[cfg.vorstandskalender].items;

// ---- Lesen
const d = await backend.daten();
gleich('alle sechs Blätter mit einer Anfrage', Object.keys(d).sort(), ['Aufgaben', 'Beschluesse', 'Fristen', 'Sitzungen', 'Tagesordnung', 'Zimmer']);
pruefe('Demo-Daten vorhanden', d.Aufgaben.length >= 10 && d.Sitzungen.length >= 4 && d.Tagesordnung.length >= 10);
const tt = await backend.termine();
pruefe('Termine aus Vorstands- und Verbindungskalender', tt.some((x) => x.quelle === 'verbindung') && tt.some((x) => x.quelle === 'vorstand'));
pruefe('Termine zeitlich sortiert', tt.every((x, i) => i === 0 || tt[i - 1].beginn <= x.beginn));
const m = await backend.mitglieder();
pruefe('Mitglieder aus dem Adressverzeichnis', m.length > 40 && m.every((p) => p.name && p.status));
pruefe('Mitglieder mit allen Angaben: Anschrift, Geburtstag, Rezeption, Kneipname, Mobil, Beruf', m.every((p) => p.geburtstag && p.rezeption && p.beruf)
  && m.filter((p) => p.strasse && p.plz && p.ort && p.email).length >= 35 && m.some((p) => p.kneipname) && m.some((p) => p.mobil));
pruefe('… einige ohne E-Mail oder Anschrift (für die Filter)', m.some((p) => !p.email) && m.some((p) => !p.strasse));
pruefe('… „aktiv“ und „AH seit“ und weitere Spalten mit ihrer Überschrift', m.every((p) => p.aktiv) && m.some((p) => p.ahSeit) && m.some((p) => p.weitere.some((w) => w.feld === 'Bemerkung')));
pruefe('… Verstorbene: einer mit „x“ in der Spalte „verstorben“, einer über den Status – beide ausgeblendet',
  m.filter(verstorben).map((p) => p.verstorben || p.status).sort().join() === 'verstorben,x' && ohneVerstorbene(m).personen.length === m.length - 2);
const f = await backend.finanzen();
gleich('Finanzübersicht: AHV aus dem Kassenbuch, HBV aus den Jahresabrechnungen (V21)', kassen({ ...f, auszuege: [] }).map((v) => `${v.verband}:${v.quelle}`), ['AHV:kassenbuch', 'HBV:jahresabschluss']);
// Kontoauszüge (V25): mitgelesen aus „Vorstand-Daten“ – beim HBV jünger als die Jahresabrechnung, also gilt ihr Saldo
const hbvAuszug = kassen(f).find((v) => v.verband === 'HBV');
pruefe('… Kontoauszüge mitgelesen: HBV aus dem jüngsten Auszug, Darlehen weiter aus der Jahresabrechnung', f.uebersicht && !f.auszuegeFehlt && f.auszuege.length >= 1
  && hbvAuszug.quelle === 'kontoauszug' && hbvAuszug.stand === f.auszuege.at(-1).bis && hbvAuszug.kontostand === f.auszuege.at(-1).neuerSaldo
  && hbvAuszug.darlehen === 13000 && hbvAuszug.darlehenJahr === new Date().getFullYear() - 1 && !hbvAuszug.mitKassenbuch, JSON.stringify(hbvAuszug));
pruefe('… Summen nur aus den Auszügen des Jahres, lückenlos ab 1. Januar', hbvAuszug.ab === `${hbvAuszug.jahr}-01-01` && !hbvAuszug.auszug.luecke
  && Math.abs(hbvAuszug.einnahmenJahr - f.auszuege.filter((a) => a.verband === 'HBV' && a.bis.startsWith(String(hbvAuszug.jahr))).reduce((n, a) => n + a.einnahmen, 0)) < 0.005);
pruefe('… Blatt „Jahre“ mitgelesen, Verlauf mit Guthaben und Darlehen', f.jahre.length === 3 && verlaufVon(f, 'HBV').every((z) => z.kontostand != null && z.darlehen != null)
  && verlaufVon(f, 'AHV').filter((z) => z.kontostand != null).length === 3);
gleich('Verträge aus dem Ordner', (await backend.dateien('vertraege')).length, 4);
const personen = await backend.personen();
pruefe('Vorstand mit Ämtern und Namen', personen.length === 8 && personen.every((p) => p.amt && p.name && !p.name.includes('@')));

// ---- Sitzung: Termin im Vorstandskalender wandert mit
const s = await backend.sitzungAnlegen({ titel: 'Testsitzung', art: 'Vorstand', beginn: '2027-02-01T19:30', ort: 'Haus' });
pruefe('Sitzung angelegt, Termin eingetragen', kalender().some((e) => e.id === s.kalenderId && e.summary === 'Testsitzung'));
const s2 = await backend.sitzungAendern(s, { beginn: '2027-02-03T18:00', titel: 'Testsitzung (verschoben)' });
const ev = kalender().find((e) => e.id === s.kalenderId);
gleich('Termin wandert mit', [new Date(ev.start.dateTime).getDate(), new Date(ev.start.dateTime).getHours(), ev.summary], [3, 18, 'Testsitzung (verschoben)']);
await backend.sitzungArchivieren(s2);
pruefe('Sitzung gelöscht: Termin auch', !kalender().some((e) => e.id === s.kalenderId));
pruefe('Sitzung gelöscht: aus der Liste verschwunden', !(await backend.daten()).Sitzungen.some((x) => x.id === s.id));
// Scheitert die Zeile (hier: unzulässige Art), verschwindet der schon eingetragene Termin wieder
const termineVorher = kalender().length;
try {
  await backend.sitzungAnlegen({ titel: 'Kaputte Sitzung', art: 'Stammtisch', beginn: '2027-02-05T19:00' });
  pruefe('ungültige Sitzung abgelehnt', false);
} catch (e) {
  pruefe('ungültige Sitzung abgelehnt', /nicht erlaubt/.test(e.message), e.message);
}
pruefe('Termin der gescheiterten Sitzung zurückgenommen', kalender().length === termineVorher && !kalender().some((e) => e.summary === 'Kaputte Sitzung'));

// ---- Sitzung samt Tagesordnung und Protokoll aus je einem Fenster (V15)
const blockiertVorFenster = nachbau.blockiert.length;
const fenster = await backend.sitzungMitTagesordnung({ titel: 'Fenstersitzung', art: 'Vorstand', beginn: '2027-03-01T19:30', ort: 'Haus' },
  [{ titel: 'Begrüßung', dauerMin: '' }, { titel: 'Dach', dauerMin: '20' }, { titel: 'Verschiedenes', dauerMin: '' }]);
gleich('Sitzung mit Tagesordnung: drei Punkte in Reihenfolge', fenster.tops.map((t) => [t.nr, t.titel, t.sitzungId === fenster.sitzung.id]),
  [['1', 'Begrüßung', true], ['2', 'Dach', true], ['3', 'Verschiedenes', true]]);
pruefe('… Termin im Vorstandskalender', kalender().some((e) => e.id === fenster.sitzung.kalenderId));
const termineVorFehler = kalender().length;
try {
  await backend.sitzungMitTagesordnung({ titel: 'Halbe Sitzung', art: 'Vorstand', beginn: '2027-03-02T19:30' }, [{ titel: 'gut' }, { titel: '' }]);
  pruefe('Tagesordnung ungültig: abgelehnt', false);
} catch (e) {
  pruefe('Tagesordnung ungültig: abgelehnt', /titel/.test(e.message), e.message);
}
const nachFehler = await backend.daten();
pruefe('… Sitzung und Termin wieder entfernt, kein Punkt geschrieben', !nachFehler.Sitzungen.some((x) => x.titel === 'Halbe Sitzung')
  && kalender().length === termineVorFehler && !nachFehler.Tagesordnung.some((t) => t.titel === 'gut'));

const vorProtokoll = await backend.daten();
const sp = vorProtokoll.Sitzungen.find((x) => x.id === fenster.sitzung.id);
const [pt1, pt2] = vorProtokoll.Tagesordnung.filter((t) => t.sitzungId === sp.id).sort((a, b) => a.nr - b.nr);
const schritte = [];
const protErg = await backend.protokollSpeichern(sp, {
  aendern: [
    { blatt: 'Sitzungen', id: sp.id, felder: { anwesend: 'a@beispiel.de, b@beispiel.de', status: 'durchgeführt' }, stand: sp.geaendert, zeile: sp._zeile },
    { blatt: 'Tagesordnung', id: pt1.id, felder: { notizen: 'Alle da' }, stand: pt1.geaendert, zeile: pt1._zeile },
    { blatt: 'Tagesordnung', id: pt2.id, felder: { notizen: 'Angebot liegt vor', ergebnis: 'Auftrag vergeben' }, stand: pt2.geaendert, zeile: pt2._zeile },
  ],
  neueTops: [{ schluessel: 'neu1', nr: '4', titel: 'Spontan: Fahrrad', notizen: 'Steht im Weg' }],
  neueBeschluesse: [
    { top: pt2.id, text: 'Dachdecker beauftragen', ja: '5', nein: '0', enthaltung: '1', angenommen: 'ja' },
    { top: 'neu1', text: 'Fahrrad wegräumen', ja: '6', nein: '0', enthaltung: '0', angenommen: 'ja' },
  ],
  neueAufgaben: [{ top: 'neu1', titel: 'Fahrrad in den Keller', verantwortlich: 'a@beispiel.de', faellig: '2027-03-08' }],
}, { nachSchritt: (s) => schritte.push(s) });
const nachProtokoll = await backend.daten();
const neuerTop = nachProtokoll.Tagesordnung.find((t) => t.titel === 'Spontan: Fahrrad');
gleich('Protokoll: Schritte', schritte, ['geaendert', 'tops', 'beschluesse', 'aufgaben']);
pruefe('Protokoll: Sitzung mit Anwesenheit und Stand', nachProtokoll.Sitzungen.find((x) => x.id === sp.id).status === 'durchgeführt'
  && nachProtokoll.Sitzungen.find((x) => x.id === sp.id).anwesend.includes('b@beispiel.de'));
pruefe('Protokoll: Notizen und Ergebnis je Punkt', nachProtokoll.Tagesordnung.find((t) => t.id === pt2.id).ergebnis === 'Auftrag vergeben'
  && nachProtokoll.Tagesordnung.find((t) => t.id === pt1.id).notizen === 'Alle da');
pruefe('Protokoll: neuer Punkt, Beschlüsse und Aufgabe hängen am richtigen Punkt', !!neuerTop && neuerTop.nr === '4'
  && nachProtokoll.Beschluesse.find((b) => b.text === 'Fahrrad wegräumen')?.topId === neuerTop.id
  && nachProtokoll.Beschluesse.find((b) => b.text === 'Dachdecker beauftragen')?.topId === pt2.id
  && nachProtokoll.Aufgaben.find((a) => a.titel === 'Fahrrad in den Keller')?.topId === neuerTop.id);
const aufgabeNeu = nachProtokoll.Aufgaben.find((a) => a.titel === 'Fahrrad in den Keller');
gleich('Protokoll: Aufgabe mit Sitzung und Standardwerten', [aufgabeNeu.sitzungId, aufgabeNeu.status, aufgabeNeu.prioritaet, aufgabeNeu.bereich],
  [sp.id, 'offen', 'normal', 'Allgemein']);
pruefe('Protokoll: Ergebnis zurückgegeben', protErg.beschluesse.length === 2 && protErg.aufgaben.length === 1 && protErg.geaendert.length === 3);
try {
  await backend.protokollSpeichern(sp, { aendern: [{ blatt: 'Tagesordnung', id: pt1.id, felder: { notizen: 'veraltet' }, stand: pt1.geaendert, zeile: pt1._zeile }],
    neueAufgaben: [{ titel: 'darf nicht entstehen' }] });
  pruefe('Protokoll mit veraltetem Stand: Konflikt', false);
} catch (e) {
  pruefe('Protokoll mit veraltetem Stand: Konflikt, nichts angelegt', e.code === 'konflikt' && e.konflikte?.length === 1
    && !(await backend.daten()).Aufgaben.some((a) => a.titel === 'darf nicht entstehen'));
}
// ---- Fortlaufendes Protokoll-Dokument (V16): Abschnitt je Sitzung, App-Bereiche, Notizen bleiben
const dokText = () => nachbau.daten.dokumente['demo-protokoll'].text;
const fensterNeu = (await backend.daten()).Sitzungen.find((x) => x.id === fenster.sitzung.id);
pruefe('Protokoll-Dokument: Abschnitt beim Anlegen der Sitzung', dokText().includes('Fenstersitzung · Montag, 1. März 2027, 19:30 Uhr · Haus')
  && dokText().includes('\n2. Dach (20 Min.)\n') && dokText().includes('\nNotizen\n'));
pruefe('Protokoll-Dokument: Link zum Abschnitt in der Sitzung', /^demo-protokoll#heading=h\./.test(fensterNeu.protokollId), fensterNeu.protokollId);
pruefe('Protokoll-Dokument: nach dem Protokoll stehen Ergebnisse, Beschlüsse und Aufgaben drin',
  dokText().includes('TOP 2: Dach\nErgebnis: Auftrag vergeben\nBeschluss: Dachdecker beauftragen (angenommen; 5 ja, 0 nein, 1 Enthaltungen)')
  && dokText().includes('Aufgabe: Fahrrad in den Keller') && dokText().includes('Anwesend: a@beispiel.de, b@beispiel.de'));
// Notizen schreibt man im Dokument selbst – die App fasst sie beim nächsten Speichern nicht an
const dokVorNotiz = await backend.dokument();
const notizZeile = dokVorNotiz.body.content.find((c) => c.paragraph?.elements[0].textRun.content === 'Notizen\n' && c.startIndex > 1);
await backend.dokumentAendern([{ insertText: { location: { index: notizZeile.endIndex }, text: 'Gemeinsame Notiz aus dem Test' } }], dokVorNotiz.revisionId);
const nachNotiz = (await backend.daten()).Sitzungen.find((x) => x.id === fenster.sitzung.id);
await backend.sitzungAendern(nachNotiz, { beginn: '2027-03-02T20:00' });
pruefe('Protokoll-Dokument: neue Uhrzeit in der Überschrift, Notiz unverändert', dokText().includes('Fenstersitzung · Dienstag, 2. März 2027, 20:00 Uhr · Haus')
  && !dokText().includes('Montag, 1. März 2027') && dokText().includes('Gemeinsame Notiz aus dem Test'));
const abschnitte = (dokText().match(/Fenstersitzung · /g) || []).length;
const nochmal = (await backend.daten()).Sitzungen.find((x) => x.id === fenster.sitzung.id);
await backend.protokollAbschnittAnlegen(nochmal, []);
gleich('Protokoll-Dokument: ein zweites Anlegen legt nichts doppelt an', (dokText().match(/Fenstersitzung · /g) || []).length, abschnitte);
// Nachgereichter Punkt: Die Tagesordnung im Dokument zieht nach, die Notiz bleibt
const vorNach = (await backend.daten()).Tagesordnung.filter((t) => t.sitzungId === fenster.sitzung.id).length;
await backend.anlegen('Tagesordnung', { sitzungId: fenster.sitzung.id, nr: String(vorNach + 1), titel: 'Nachgereicht', eingereichtVon: 'a@beispiel.de' });
await backend.tagesordnungNachziehen(fenster.sitzung.id);
pruefe('Protokoll-Dokument: nachgereichter Punkt in der Tagesordnung, Notiz bleibt', dokText().includes(`\n${vorNach + 1}. Nachgereicht\n`)
  && dokText().includes('Gemeinsame Notiz aus dem Test'));
gleich('Protokoll-Dokument: ohne Abschnitt zieht nichts nach', await backend.tagesordnungNachziehen('gibt-es-nicht'), null);

// ---- Kalendertermin der Sitzung: Tagesordnung und Wege zur Sitzung und zum Protokoll-Dokument
const terminText = (id) => kalender().find((e) => e.id === id)?.description || '';
const fensterJetzt = (await backend.daten()).Sitzungen.find((x) => x.id === fenster.sitzung.id);
pruefe('Termin: Tagesordnung nach dem Nachziehen, mit nachgereichtem Punkt und Weg ins Dokument', terminText(fensterJetzt.kalenderId).startsWith('Tagesordnung:\n1. Begrüßung\n')
  && terminText(fensterJetzt.kalenderId).includes(`${vorNach + 1}. Nachgereicht`)
  && terminText(fensterJetzt.kalenderId).includes('Notizen im Protokoll-Dokument: https://docs.google.com/document/d/demo-protokoll/edit#heading=h.'), terminText(fensterJetzt.kalenderId));
backend.appUrl = 'https://app.beispiel.de/vorstand/';
const mitLink = await backend.sitzungMitTagesordnung({ titel: 'Terminsitzung', art: 'Vorstand', beginn: '2027-05-10T19:30', ort: 'Haus' },
  [{ titel: 'Kasse', dauerMin: '15' }, { titel: 'Verschiedenes' }]);
gleich('Termin einer neuen Sitzung: Tagesordnung, Sitzung, Dokument', terminText(mitLink.sitzung.kalenderId).split('\n'), [
  'Tagesordnung:', '1. Kasse (15 Min.)', '2. Verschiedenes', '',
  `Sitzung und Punkte einreichen: https://app.beispiel.de/vorstand/#/sitzung/${mitLink.sitzung.id}`,
  `Notizen im Protokoll-Dokument: https://docs.google.com/document/d/demo-protokoll/edit#${mitLink.sitzung.protokollId.split('#')[1]}`,
]);
const vorTermin = (await backend.daten()).Sitzungen.find((x) => x.id === mitLink.sitzung.id);
await backend.protokollSpeichern(vorTermin, { neueTops: [{ schluessel: 'n1', nr: '3', titel: 'Spontan im Protokoll' }] });
pruefe('Termin: Punkt aus dem Protokoll-Fenster kommt dazu', terminText(mitLink.sitzung.kalenderId).includes('3. Spontan im Protokoll'), terminText(mitLink.sitzung.kalenderId));
backend.appUrl = '';
// Ist das Dokument nicht erreichbar, bleibt die Sitzung trotzdem – mit Hinweis
const ohneDok = erzeugeDemo({});
ohneDok.backend.cfg.protokollDoc = 'gibt-es-nicht';
const mitFehler = await ohneDok.backend.sitzungMitTagesordnung({ titel: 'Ohne Dokument', art: 'Vorstand', beginn: '2027-04-01T19:30' }, [{ titel: 'Punkt' }]);
pruefe('Protokoll-Dokument fehlt: Sitzung angelegt, Fehler gemeldet', mitFehler.dokFehler?.status === 404
  && (await ohneDok.backend.daten()).Sitzungen.some((x) => x.titel === 'Ohne Dokument'));
gleich('Wächter: bei Sitzung und Protokoll aus einem Fenster nichts blockiert', nachbau.blockiert.length, blockiertVorFenster);

// ---- Fristen
const fr = await backend.fristAnlegen({ titel: 'Testfrist', faellig: '2027-03-31', wiederholung: 'jährlich', bereich: 'HBV', verantwortlich: '', erledigtAm: '' }, { kalender: true });
pruefe('Frist mit Termin', kalender().some((e) => e.id === fr.kalenderId && e.start.date === '2027-03-31'));
const fr2 = await backend.fristErledigt(fr);
gleich('wiederkehrende Frist rückt weiter, Termin auch', [fr2.faellig, kalender().find((e) => e.id === fr.kalenderId).start.date], ['2028-03-31', '2028-03-31']);
const einmal = await backend.fristAnlegen({ titel: 'Einmalig', faellig: '2027-01-15', wiederholung: 'keine', bereich: 'Allgemein', verantwortlich: '', erledigtAm: '' });
const einmal2 = await backend.fristErledigt(einmal);
pruefe('einmalige Frist bekommt „erledigt am“', !!einmal2.erledigtAm && einmal2.faellig === '2027-01-15');
await backend.fristArchivieren(fr2);
pruefe('Frist gelöscht: Termin auch', !kalender().some((e) => e.id === fr.kalenderId));

// ---- Termine: mit Uhrzeit ↔ ganztägig
const t = await backend.terminAnlegen({ titel: 'X', beginn: '2027-01-10T18:00', ende: '2027-01-10T20:00' });
const t2 = await backend.terminAendern(t.id, { titel: 'X', beginn: '2027-01-10', ende: '2027-01-11', ganztags: true });
gleich('auf ganztägig umgestellt (Ende = Tag danach)', [t2.ganztags, isoDate(t2.beginn), isoDate(t2.ende)], [true, '2027-01-10', '2027-01-12']);
const t3 = await backend.terminAendern(t.id, { titel: 'X', beginn: '2027-01-10T19:00', ende: '', ganztags: false });
gleich('zurück auf Uhrzeit, zwei Stunden', [t3.ganztags, t3.ende - t3.beginn], [false, 7200000]);
await backend.terminLoeschen(t.id);
pruefe('Termin gelöscht', !kalender().some((e) => e.id === t.id));
const g = terminNachGoogle({ titel: 'A', beginn: '2027-01-10T18:00' });
pruefe('neuer Termin ohne Ende: zwei Stunden, ohne Leerfelder', new Date(g.end.dateTime) - new Date(g.start.dateTime) === 7200000 && !('date' in g.start));
try {
  terminNachGoogle({ titel: 'A', beginn: 'irgendwann' });
  pruefe('ungültiges Datum abgelehnt', false);
} catch (e) {
  pruefe('ungültiges Datum abgelehnt', e.code === 'eingabe');
}

// ---- Am Wächter vorbei geht nichts
const blockiertVorher = nachbau.blockiert.length;
for (const [name, method, url] of [
  ['Adressverzeichnis', 'PUT', "https://sheets.googleapis.com/v4/spreadsheets/demo-adressen/values/'Adressen'!A2:K2?valueInputOption=RAW"],
  ['Finanzübersicht', 'POST', "https://sheets.googleapis.com/v4/spreadsheets/demo-finanzen/values/'Stand'!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS"],
  ['Kalender der Verbindung', 'POST', `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cfg.verbindungskalender)}/events`],
]) {
  try {
    await nachbau.anfrage(method, url, { values: [['x']] });
    pruefe(`${name} gesperrt`, false);
  } catch (e) {
    pruefe(`${name} gesperrt`, e.code === 'write_blocked');
  }
}
gleich('Wächter: das Backend selbst hat nie etwas Gesperrtes versucht', blockiertVorher, 0);

// ---- Private Konfiguration
const gut = { admins: ['A@X.DE'], vorstandDaten: 'abcdefghijk123', vorstandskalender: 'abc@group.calendar.google.com', rollen: { 'B@X.DE': 'x – Sprecher' } };
const r1 = validatePrivateConfig(gut);
gleich('gültig, E-Mail-Adressen klein', [r1.errors.length, r1.values.admins[0], Object.keys(r1.values.rollen)[0]], [0, 'a@x.de', 'b@x.de']);
const r2 = validatePrivateConfig({ ...gut, googleClientId: 'x', unbekannt: 1, _hinweis: 'Anmerkung' });
gleich('öffentliche und unbekannte Schlüssel nur als Hinweis', [r2.errors.length, r2.warnings.length], [0, 2]);
pruefe('ohne Admins: Fehler', validatePrivateConfig({ vorstandDaten: 'abcdefghijk123', vorstandskalender: 'a@b' }).errors.length > 0);
pruefe('ohne Schreibziele: Fehler', validatePrivateConfig({ admins: ['a@x.de'] }).errors.length > 0);
gleich('Protokoll-Dokument: ID oder leer (V16)', [validatePrivateConfig({ ...gut, protokollDoc: '1AbCdEfGhIjKlMnOp' }).errors.length,
  validatePrivateConfig({ ...gut, protokollDoc: '' }).errors.length, validatePrivateConfig({ ...gut, protokollDoc: 'https://docs.google.com/x y' }).errors.length > 0], [0, 0, true]);
pruefe('fremder Inhaber: Fehler', validatePrivateConfig(gut, { owner: 'fremd@x.de' }).errors.length > 0);
pruefe('Inhaber ist Admin: gültig', validatePrivateConfig(gut, { owner: 'a@x.de' }).errors.length === 0);
pruefe('unsinnige ID: Fehler', validatePrivateConfig({ ...gut, vorstandDaten: 'kurz' }).errors.length > 0);
pruefe('Rollen ohne E-Mail: Fehler', validatePrivateConfig({ ...gut, rollen: { Sprecher: 'x' } }).errors.length > 0);

// ---- Probelesen vor „Auf diesem Gerät übernehmen“ (V14): nichts übernehmen, was beim nächsten Start aussperrt
const probe = (antwort) => privateConfigTesten('beispiel-id-123456', {
  lesen: async () => { if (antwort instanceof Error) throw antwort; return antwort; },
});
const datei = (inhalt, meta = { name: 'config_vorstand.json', driveId: 'ablage-1' }, owner = '') => ({ text: typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt), meta, owner });
const http = (status) => Object.assign(new Error(`HTTP ${status}`), { status });
gleich('Probe: gültig in der geteilten Ablage', (await probe(datei(gut))).ok, 'ok');
const pUnbekannt = await probe(datei({ ...gut, unbekannt: 1 }));
gleich('Probe: unbekannter Schlüssel nur als Hinweis', [pUnbekannt.ok, pUnbekannt.details.length], ['ok', 1]);
gleich('Probe: im eigenen Drive eines Admins – Warnung', (await probe(datei(gut, { name: 'x.json' }, 'a@x.de'))).ok, 'warn');
const pFremd = await probe(datei(gut, { name: 'x.json' }, 'fremd@x.de'));
pruefe('Probe: fremder Inhaber – Fehler mit Grund', pFremd.ok === 'err' && /fremd@x\.de/.test(pFremd.details.join(' ')), JSON.stringify(pFremd));
const pOhne = await probe(datei({ vorstandDaten: 'abcdefghijk123', vorstandskalender: 'a@b' }));
pruefe('Probe: ohne Admins – Fehler mit Grund', pOhne.ok === 'err' && /admins/.test(pOhne.details.join(' ')), JSON.stringify(pOhne));
pruefe('Probe: kein JSON – Fehler', /kein gültiges JSON/.test((await probe(datei('{ kaputt'))).text));
for (const s of [403, 404]) {
  const p = await probe(http(s));
  pruefe(`Probe: ${s} – nicht lesbar, Hinweis auf Datei-Link`, p.ok === 'err' && /keine Datei lesbar.*nicht der des Ordners/.test(p.text), p.text);
}
pruefe('Probe: offline – Fehler', /Keine Verbindung/.test((await probe(http(0))).text));
// Werte der Einrichtung auf dem Gerät liegen über config_vorstand.json – leere Felder dürfen dort nichts verdrängen (V14)
gleich('leere Liste „Admins“ verdrängt die Admins nicht', merge({ admins: ['a@x.de'] }, { admins: [] }).admins, ['a@x.de']);
gleich('ausgefüllte Liste gilt', merge({ admins: ['a@x.de'] }, { admins: ['c@x.de'] }).admins, ['c@x.de']);
gleich('leerer Text verdrängt nichts, auch verschachtelt', [merge({ vorstandDaten: 'abc' }, { vorstandDaten: '' }).vorstandDaten,
  merge({ ordner: { protokolle: 'p' } }, { ordner: { protokolle: '' } }).ordner.protokolle], ['abc', 'p']);
gleich('auf leere Liste folgt Liste', merge({ admins: [] }, { admins: ['b@x.de'] }).admins, ['b@x.de']);
const artFehler = (meta) => { try { dateiartPruefen(meta); return ''; } catch (e) { return e.code === 'config_invalid' ? e.message : `falscher Code ${e.code}`; } };
pruefe('Ordner statt Datei: eigener Hinweis', /Ordner/.test(artFehler({ mimeType: 'application/vnd.google-apps.folder' })));
pruefe('Google-Dokument: Hinweis', /Google-Dokument/.test(artFehler({ mimeType: 'application/vnd.google-apps.document' })));
pruefe('JSON-Datei: in Ordnung', artFehler({ mimeType: 'application/json', size: '300' }) === '');
pruefe('im Papierkorb: Hinweis statt alter Fassung', /Papierkorb/.test(artFehler({ mimeType: 'application/json', trashed: true })));

// ---- Zimmer: einmalige Übernahme aus der bisherigen Liste (nur lesen), ein zweiter Lauf verdoppelt nichts (V12)
const vorher = (await backend.liste('Zimmer')).length;
const blockiertVorUebernahme = nachbau.blockiert.length;
const quelle = await backend.zimmerQuelle('demo-zimmerliste');
gleich('Zimmerliste: Blatt mit „Zimmer“ gefunden, nicht einfach das erste', [quelle.titel, quelle.blatt, quelle.werte.length], ['Zimmerliste (Demo)', 'Vermietung', 5]);
const vorschau = zimmerAusTabelle(quelle.werte);
gleich('Zimmerliste: vier Zimmer erkannt', vorschau.zimmer.map((z) => z.zimmer), ['Zimmer 1', 'Zimmer 2', 'Zimmer 9', 'Zimmer 10']);
const lauf1 = await backend.zimmerUebernehmen(vorschau.zimmer);
gleich('Übernahme: nur die neuen angelegt, vorhandene übersprungen', [lauf1.angelegt.map((z) => z.zimmer), lauf1.uebersprungen], [['Zimmer 9', 'Zimmer 10'], ['Zimmer 1', 'Zimmer 2']]);
const lauf2 = await backend.zimmerUebernehmen(vorschau.zimmer);
gleich('Übernahme zweimal: nichts doppelt', [lauf2.angelegt.length, (await backend.liste('Zimmer')).length], [0, vorher + 2]);
const z9 = (await backend.liste('Zimmer')).find((z) => z.zimmer === 'Zimmer 9');
pruefe('Übernommen mit Verlauf und ohne Hilfsfelder', z9.bewohntVon === 'Konrad Stein' && z9.id && !('_hinweise' in z9)
  && nachbau.daten.tabellen[cfg.vorstandDaten].Verlauf.some((v) => v[3] === z9.id));
pruefe('Bisherige Liste unverändert (nur gelesen)', nachbau.daten.tabellen['demo-zimmerliste'].Vermietung.length === 5);
try {
  await backend.zimmerQuelle('demo-zimmerliste', 'Gibtsnicht');
  pruefe('unbekanntes Blatt: Fehler', false);
} catch (e) {
  pruefe('unbekanntes Blatt: Fehler', /Gibtsnicht/.test(e.message) && e.code === 'eingabe', e.message);
}
const quelleFehler = async (name, fn, muster) => {
  try {
    await fn();
    pruefe(name, false);
  } catch (e) {
    pruefe(name, muster.test(e.message) && e.code === 'eingabe', e.message);
  }
};
await quelleFehler('„Vorstand-Daten“ selbst ist keine Zimmerliste', () => backend.zimmerQuelle(cfg.vorstandDaten), /Tabelle der App selbst/);
await quelleFehler('auch nicht ihr Blatt „Zimmer“', () => backend.zimmerQuelle(cfg.vorstandDaten, 'Zimmer'), /Tabelle der App selbst/);
await quelleFehler('Tabelle ohne Spalte „Zimmer“: Blätter genannt', () => backend.zimmerQuelle('demo-finanzen'), /in keinem Blatt.*Stand, Kategorien/);
await quelleFehler('genanntes Blatt ohne Spalte „Zimmer“', () => backend.zimmerQuelle('demo-zimmerliste', 'Info'), /Im Blatt „Info“/);
nachbau.daten.tabellen[cfg.vorstandDaten].Vermietungen = [['Zimmer', 'Bewohnt von'], ['5/5', 'Eva Beispiel']];
const ausAltemBlatt = await backend.zimmerQuelle(cfg.vorstandDaten);
gleich('altes eigenes Blatt in „Vorstand-Daten“ mit Spalte „Zimmer“ geht', [ausAltemBlatt.blatt, ausAltemBlatt.werte.length], ['Vermietungen', 2]);
delete nachbau.daten.tabellen[cfg.vorstandDaten].Vermietungen;
gleich('Wächter: bei der Übernahme nichts blockiert', nachbau.blockiert.length, blockiertVorUebernahme);

// ---- Weniger Wege übers Netz (V18): gebündelter Verlauf, Gleichzeitiges, Termin gleich vollständig
{
  // Eigenes Backend auf denselben Nachbau: jede Anfrage dauert kurz, damit sich Gleichzeitiges zeigt; `stoerung` lässt
  // ausgewählte Anfragen scheitern
  let laufend = 0;
  let hoechstens = 0;
  let stoerung = null;
  const log = [];
  const anfrage = async (method, url, body) => {
    log.push({ method, url: decodeURIComponent(url) });
    laufend++;
    hoechstens = Math.max(hoechstens, laufend);
    try {
      await new Promise((r) => { setTimeout(r, 5); });
      if (stoerung?.(method, decodeURIComponent(url))) throw Object.assign(new Error('Keine Verbindung zum Server'), { status: 0 });
      return await nachbau.anfrage(method, url, body);
    } finally { laufend--; }
  };
  const mit = (extra = {}) => new VorstandBackend({ anfrage, cfg: { ...cfg, ...extra }, user: backend.user, modus: 'demo', appUrl: 'https://app.beispiel.de/' });
  const zaehle = async (fn) => {
    log.length = 0; hoechstens = 0;
    const r = await fn();
    return { r, n: log.length, verlauf: log.filter((a) => a.method === 'POST' && a.url.includes("'Verlauf'!A1:append")).length, hoechstens, log: [...log] };
  };
  const leise = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };
  const verlaufZeilen = () => nachbau.daten.tabellen[cfg.vorstandDaten].Verlauf.length;

  // Neue Sitzung ohne Protokoll-Dokument: Termin gleich mit Tagesordnung und Weg zur Sitzung, kein Nachtragen
  const ohneDok = mit({ protokollDoc: '' });
  await ohneDok.daten(); // wie in der App: Laden prüft die Kopfzeilen, auch die des Verlaufs
  const z1 = await zaehle(() => ohneDok.sitzungMitTagesordnung({ titel: 'Schnellsitzung', art: 'Vorstand', beginn: '2027-04-01T19:30', ort: 'Haus' },
    [{ titel: 'Begrüßung' }, { titel: 'Kasse', dauerMin: '15' }]));
  const ev1 = kalender().find((e) => e.id === z1.r.sitzung.kalenderId);
  pruefe('neue Sitzung: Termin trägt gleich die Tagesordnung', /Tagesordnung:\n1\. Begrüßung\n2\. Kasse \(15 Min\.\)/.test(ev1?.description || ''), ev1?.description);
  pruefe('… und den Weg zur Sitzung', (ev1?.description || '').includes(`https://app.beispiel.de/#/sitzung/${z1.r.sitzung.id}`));
  pruefe('… ohne den Termin nachträglich zu ändern', !z1.log.some((a) => a.method === 'PATCH'));
  gleich('… Verlauf mit einer Anfrage (Sitzung und zwei Punkte)', z1.verlauf, 1);
  pruefe('… Sitzung und Punkte gleichzeitig', z1.hoechstens >= 2);
  gleich('… vier Anfragen statt sechs', z1.n, 4);

  // Mit Protokoll-Dokument: der Weg zum Abschnitt kommt dazu, Verlauf trotzdem nur einmal
  const mitDok = mit();
  await mitDok.daten();
  const z2 = await zaehle(() => mitDok.sitzungMitTagesordnung({ titel: 'Doksitzung', art: 'Vorstand', beginn: '2027-04-02T19:30', ort: 'Haus' }, [{ titel: 'Punkt' }]));
  gleich('mit Protokoll-Dokument: Verlauf mit einer Anfrage (auch für den Link zum Abschnitt)', z2.verlauf, 1);
  pruefe('… Termin bekommt den Weg zum Abschnitt', (kalender().find((e) => e.id === z2.r.sitzung.kalenderId)?.description || '').includes('Notizen im Protokoll-Dokument'));
  const vz = nachbau.daten.tabellen[cfg.vorstandDaten].Verlauf;
  const [BLATT, AKTION] = ['blatt', 'aktion'].map((k) => spaltenVon('Verlauf').indexOf(k));
  const eintraege = vz.slice(-3).map((z) => [z[BLATT], z[AKTION]]);
  gleich('… Verlauf vollständig: Sitzung angelegt, Punkt angelegt, Link eingetragen', eintraege.map((e) => e.join(' ')).sort(),
    ['Sitzungen angelegt', 'Sitzungen geändert', 'Tagesordnung angelegt']);

  // Protokoll: ein Verlauf für alles, Beschlüsse und Aufgaben gleichzeitig
  const frisch = await mitDok.daten();
  const sd = frisch.Sitzungen.find((x) => x.id === z2.r.sitzung.id);
  const tp = frisch.Tagesordnung.find((t) => t.sitzungId === sd.id);
  const schritte2 = [];
  const z3 = await zaehle(() => mitDok.protokollSpeichern(sd, {
    aendern: [{ blatt: 'Tagesordnung', id: tp.id, felder: { ergebnis: 'erledigt' }, stand: tp.geaendert, zeile: tp._zeile }],
    neueBeschluesse: [{ top: tp.id, text: 'Gleichzeitig beschlossen', angenommen: 'ja' }],
    neueAufgaben: [{ top: tp.id, titel: 'Gleichzeitig erledigen', verantwortlich: 'carl.beispiel@beispiel.de' }],
  }, { nachSchritt: (x) => schritte2.push(x) }));
  gleich('Protokoll: Verlauf mit einer Anfrage', z3.verlauf, 1);
  pruefe('… Beschlüsse und Aufgaben gleichzeitig', z3.hoechstens >= 2);
  gleich('… jeder Schritt gemeldet', schritte2.sort(), ['aufgaben', 'beschluesse', 'geaendert']);
  pruefe('… ins Dokument übernommen', !z3.r.dokFehler);

  // Scheitern die Punkte unterwegs, verschwinden Sitzung und Termin wieder – im Verlauf steht beides
  const termineVorher = kalender().length;
  const verlaufVorher = verlaufZeilen();
  stoerung = (m, u) => m === 'POST' && u.includes("'Tagesordnung'!A1:append");
  let fehl = null;
  await leise(() => ohneDok.sitzungMitTagesordnung({ titel: 'Funklochsitzung', art: 'Vorstand', beginn: '2027-04-03T19:30' }, [{ titel: 'x' }]).catch((e) => { fehl = e; }));
  stoerung = null;
  const nachFunkloch = await ohneDok.daten();
  pruefe('Punkte gescheitert: Fehler gemeldet', fehl?.status === 0);
  pruefe('… Sitzung wieder weg, Termin auch', !nachFunkloch.Sitzungen.some((x) => x.titel === 'Funklochsitzung') && kalender().length === termineVorher);
  gleich('… Verlauf: angelegt und archiviert, mit einer Anfrage', verlaufZeilen() - verlaufVorher, 2);

  // Scheitert die Sitzung, die Punkte aber nicht: Punkte archiviert, Termin weg
  stoerung = (m, u) => m === 'POST' && u.includes("'Sitzungen'!A1:append");
  fehl = null;
  await leise(() => ohneDok.sitzungMitTagesordnung({ titel: 'Halbsitzung', art: 'Vorstand', beginn: '2027-04-04T19:30' }, [{ titel: 'Waise' }]).catch((e) => { fehl = e; }));
  stoerung = null;
  const nachHalb = await ohneDok.daten();
  pruefe('Sitzung gescheitert: Fehler gemeldet, Termin weg', fehl?.status === 0 && kalender().length === termineVorher);
  pruefe('… ihre Punkte archiviert', !nachHalb.Tagesordnung.some((t) => t.titel === 'Waise'));

  // Ungültiges fällt vor dem ersten Schreiben auf: kein Termin, nichts zurückzunehmen
  const z4 = await zaehle(() => ohneDok.sitzungMitTagesordnung({ titel: 'Ungültig', art: 'Vorstand', beginn: '2027-04-05T19:30' }, [{ titel: '' }]).catch((e) => e));
  pruefe('ungültiger Punkt: abgelehnt, ohne eine einzige Anfrage', /titel/.test(z4.r?.message) && z4.n === 0);

  // Scheitert nur der Verlauf am Ende, gilt das Speichern (sonst legte ein zweiter Versuch alles doppelt an)
  stoerung = (m, u) => m === 'POST' && u.includes("'Verlauf'!A1:append");
  const z5 = await leise(() => zaehle(() => ohneDok.sitzungMitTagesordnung({ titel: 'Ohne Verlauf', art: 'Vorstand', beginn: '2027-04-06T19:30' }, [])));
  stoerung = null;
  pruefe('nur der Verlauf scheitert: Sitzung trotzdem angelegt', !!z5.r?.sitzung?.id && (await ohneDok.daten()).Sitzungen.some((x) => x.id === z5.r.sitzung.id));

  // Finanzübersicht: alle drei Blätter mit einer Anfrage, dazu eine für die Kontoauszüge (V25) – gleichzeitig; ohne
  // „Jahre“ (ältere Übersicht) nachschlagen und ohne lesen
  const zf = await zaehle(() => mitDok.finanzen());
  pruefe('Finanzübersicht mit einer Anfrage, Kontoauszüge mit einer – gleichzeitig', zf.n === 2 && zf.hoechstens === 2 && zf.r.jahre.length === 3 && zf.r.auszuege.length > 0);
  const fu = nachbau.daten.tabellen[cfg.finanzuebersicht];
  const jahreBlatt = fu.Jahre;
  delete fu.Jahre;
  const zf2 = await zaehle(() => mitDok.finanzen());
  pruefe('ohne Blatt „Jahre“: nachschlagen, Stand und Kategorien trotzdem', zf2.n === 4 && zf2.r.jahre.length === 0 && kassen(zf2.r).map((v) => v.verband).join() === 'AHV,HBV');
  const standBlatt = fu.Stand;
  const katBlatt = fu.Kategorien;
  delete fu.Stand;
  delete fu.Kategorien;
  fu.Jahre = jahreBlatt;
  const zf3 = await zaehle(() => mitDok.finanzen());
  pruefe('nur „Jahre“ (Verband ohne Kassenbuch): reicht für Stand und Verlauf', zf3.n === 4 && kassen({ ...zf3.r, auszuege: [] }).map((v) => `${v.verband}:${v.stand}`).join() === `HBV:31.12.${new Date().getFullYear() - 1}`);
  delete fu.Jahre;
  const keins = await zaehle(() => mitDok.finanzen().catch((e) => e));
  pruefe('kein passendes Blatt: klare Meldung', /keines der Blätter/.test(keins.r?.message), keins.r?.message);
  Object.assign(fu, { Stand: standBlatt, Kategorien: katBlatt, Jahre: jahreBlatt });

  // Kontoauszüge ohne Finanzübersicht (V25): Die Karten kommen trotzdem; fehlt das Blatt (ältere Tabelle), bleibt der
  // Rest lesbar und die App nennt das Blatt
  const ohneUebersicht = mit({ finanzuebersicht: '' });
  const zk = await zaehle(() => ohneUebersicht.finanzen());
  pruefe('ohne Finanzübersicht: nur die Kontoauszüge, eine Anfrage', zk.n === 1 && !zk.r.uebersicht && zk.r.verbaende.length === 0
    && kassen(zk.r, { immer: ['AHV', 'HBV'] }).map((v) => `${v.verband}:${v.quelle}`).join() === 'AHV:kontoauszug,HBV:kontoauszug');
  const vd = nachbau.daten.tabellen[cfg.vorstandDaten];
  const auszugBlatt = vd.Kontoauszuege;
  delete vd.Kontoauszuege;
  const zk2 = await zaehle(() => ohneUebersicht.finanzen());
  pruefe('Blatt „Kontoauszuege“ fehlt: genannt, ohne Fehler', zk2.r.auszuegeFehlt && zk2.r.auszuege.length === 0, JSON.stringify(zk2.r));
  const zk3 = await zaehle(() => mit({ finanzuebersicht: '' }).anlegenMehrere('Kontoauszuege', [{ verband: 'HBV', von: '2027-01-01', bis: '2027-01-31', alterSaldo: '1.00', neuerSaldo: '2.00' }]).catch((e) => e));
  pruefe('… Speichern dorthin: klare Meldung, nichts geschrieben', /fehlt das Blatt „Kontoauszuege“/.test(zk3.r?.message) && !zk3.log.some((a) => a.method !== 'GET'), zk3.r?.message);
  vd.Kontoauszuege = auszugBlatt;
  // Blatt aus V25 ohne die Spalten „kategorien“ (V26) und „regeln“ (V28): gelesen wird trotzdem, die App nennt es; Speichern erst
  // nach „Tabelle ergänzen“
  vd.Kontoauszuege = auszugBlatt.map((z) => z.slice(0, -2));
  const zk4 = await zaehle(() => mit({ finanzuebersicht: '' }).finanzen());
  pruefe('Kopfzeile aus V25 (ohne „kategorien“): Auszüge gelesen, als älter genannt, ohne Kategorien', zk4.r.auszuegeAlt && !zk4.r.auszuegeFehlt
    && zk4.r.auszuege.length === auszugBlatt.length - 1 && zk4.r.auszuege.every((a) => !a.kategorien.length), JSON.stringify(zk4.r).slice(0, 200));
  vd.Kontoauszuege = auszugBlatt.map((z) => z.slice(0, -1));
  const zk5 = await zaehle(() => mit({ finanzuebersicht: '' }).finanzen());
  pruefe('Kopfzeile aus V26/V27 (ohne „regeln“): gelesen, als älter genannt, Kategorien da, Stand leer (nur eingebaute)', zk5.r.auszuegeAlt
    && zk5.r.auszuege.some((a) => a.kategorien.length) && zk5.r.auszuege.every((a) => a.regeln === ''), JSON.stringify(zk5.r).slice(0, 200));
  vd.Kontoauszuege = auszugBlatt;

  // Eigene Stichworte (V28): mit den Auszügen in derselben Anfrage; speichern aus einem Fenster mit einem Verlauf
  pruefe('Stichworte: mit den Auszügen gelesen (eine Anfrage), Demo mit einer Zeile für den AHV', zk.r.stichworte?.length === 1 && zk.r.stichworte[0].verband === 'AHV'
    && zk.r.stichworteFehlt === false, JSON.stringify(zk.r.stichworte));
  const ze = await zaehle(() => ohneUebersicht.einleseStand());
  pruefe('Zum Einlesen frisch: Auszüge und Stichworte mit einer Anfrage', ze.n === 1 && ze.r.auszuege.length === auszugBlatt.length - 1 && ze.r.stichworte.length === 1);
  const sw = zk.r.stichworte[0];
  const zs = await zaehle(() => ohneUebersicht.stichworteSpeichern('AHV', {
    neu: [{ kategorie: 'Feste', stichworte: 'Grillfest, Weinprobe', nur: 'ausgaben' }, { kategorie: 'Getränke', stichworte: 'Getränke', nur: '' }],
    aendern: [{ id: sw.id, stand: sw.geaendert, zeile: sw._zeile, felder: { kategorie: sw.kategorie, stichworte: `${sw.stichworte}, Festschrift`, nur: sw.nur } }],
  }));
  const swBlatt = () => vd.Stichworte.slice(1).map((z) => zeileZuDatensatz('Stichworte', z));
  pruefe('Stichworte speichern: neu angelegt, geändert, ein Verlauf', swBlatt().filter((d) => !d.archiviert).map((d) => `${d.verband}:${d.kategorie}:${d.stichworte}`).join(' | ')
    === `AHV:${sw.kategorie}:${sw.stichworte}, Festschrift | AHV:Feste:Grillfest, Weinprobe | AHV:Getränke:Getränke` && zs.verlauf === 1, JSON.stringify(swBlatt()));
  const feste = swBlatt().find((d) => d.kategorie === 'Feste');
  const za = await zaehle(() => ohneUebersicht.stichworteSpeichern('AHV', { entfernen: [{ id: feste.id, stand: feste.geaendert, zeile: 2 + vd.Stichworte.slice(1).findIndex((z) => z[0] === feste.id) }] }));
  pruefe('… entfernen: archiviert, nicht gelöscht', swBlatt().find((d) => d.id === feste.id)?.archiviert && za.verlauf === 1);
  const swFalsch = await zaehle(() => ohneUebersicht.stichworteSpeichern('AHV', { neu: [{ kategorie: 'X', stichworte: 'Etwas', nur: 'immer' }] }).catch((e) => e));
  pruefe('… ungültig (nur „einnahmen“ oder „ausgaben“): abgelehnt, nichts geschrieben', /nicht erlaubt/.test(swFalsch.r?.message) && !swFalsch.log.some((a) => a.method !== 'GET'),
    swFalsch.r?.message);
  const swAlt = vd.Stichworte;
  delete vd.Stichworte;
  const zsf = await zaehle(() => ohneUebersicht.finanzen());
  pruefe('Blatt „Stichworte“ fehlt (ältere Tabelle): genannt, Auszüge trotzdem', zsf.r.stichworteFehlt && zsf.r.stichworte.length === 0 && zsf.r.auszuege.length > 0);
  vd.Stichworte = swAlt;

  // Mitglieder: das Blatt gleich lesen; nur wenn es fehlt, die Blätter nachschlagen
  const zm = await zaehle(() => mitDok.mitglieder());
  pruefe('Mitglieder mit einer Anfrage', zm.n === 1 && zm.r.length > 40);
  const tabellen = nachbau.daten.tabellen[cfg.adressverzeichnis];
  tabellen.Liste = tabellen.Adressen;
  delete tabellen.Adressen;
  const zm2 = await zaehle(() => mitDok.mitglieder());
  pruefe('ohne Blatt „Adressen“: nachschlagen, erstes Blatt', zm2.n === 3 && zm2.r.length > 40);
  const falsch = await mit({ adressenBlatt: 'Mitglieder' }).mitglieder().catch((e) => e);
  pruefe('eingetragenes Blatt fehlt: Meldung nennt die vorhandenen', /„Mitglieder“ gibt es im Adressverzeichnis nicht \(vorhanden: Liste\)/.test(falsch?.message), falsch?.message);
  tabellen.Adressen = tabellen.Liste;
  delete tabellen.Liste;
  gleich('Wächter: nichts blockiert', nachbau.blockiert.length, blockiertVorUebernahme);
}

console.log(`Backend: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
