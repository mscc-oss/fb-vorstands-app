// Ausführen: node tests/vorstand-backend.test.mjs
// Datenzugriff (js/backend/backend.js) mit den Demo-Daten im Nachbau der Google-Schnittstellen – derselbe Code wie
// mit Google, jede Anfrage durch den Wächter. Dazu die Prüfung der privaten Konfiguration.
import { erzeugeDemo } from '../js/backend/demo.js';
import { terminNachGoogle } from '../js/backend/backend.js';
import { validatePrivateConfig } from '../js/lib/konfiguration.js';
import { isoDate } from '../js/lib/dates.js';

let ok = 0;
let fehler = 0;
const pruefe = (name, b, info = '') => (b ? ok++ : (fehler++, console.error('✗', name, info)));
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);

const { backend, nachbau, cfg } = erzeugeDemo({});
const kalender = () => nachbau.daten.kalender[cfg.vorstandskalender].items;

// ---- Lesen
const d = await backend.daten();
gleich('alle sechs Blätter mit einer Anfrage', Object.keys(d).sort(), ['Aufgaben', 'Beschluesse', 'Fristen', 'Sitzungen', 'Tagesordnung', 'Vermietungen']);
pruefe('Demo-Daten vorhanden', d.Aufgaben.length >= 10 && d.Sitzungen.length >= 4 && d.Tagesordnung.length >= 10);
const tt = await backend.termine();
pruefe('Termine aus Vorstands- und Verbindungskalender', tt.some((x) => x.quelle === 'verbindung') && tt.some((x) => x.quelle === 'vorstand'));
pruefe('Termine zeitlich sortiert', tt.every((x, i) => i === 0 || tt[i - 1].beginn <= x.beginn));
const m = await backend.mitglieder();
pruefe('Mitglieder aus dem Adressverzeichnis', m.length > 40 && m.every((p) => p.name && p.status));
const f = await backend.finanzen();
gleich('Finanzübersicht: AHV und HBV', f.verbaende.map((v) => v.verband), ['AHV', 'HBV']);
gleich('Verträge aus dem Ordner', (await backend.dateien('vertraege')).length, 5);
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
pruefe('fremder Inhaber: Fehler', validatePrivateConfig(gut, { owner: 'fremd@x.de' }).errors.length > 0);
pruefe('Inhaber ist Admin: gültig', validatePrivateConfig(gut, { owner: 'a@x.de' }).errors.length === 0);
pruefe('unsinnige ID: Fehler', validatePrivateConfig({ ...gut, vorstandDaten: 'kurz' }).errors.length > 0);
pruefe('Rollen ohne E-Mail: Fehler', validatePrivateConfig({ ...gut, rollen: { Sprecher: 'x' } }).errors.length > 0);

console.log(`Backend: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
