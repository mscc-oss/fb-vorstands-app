// Finanzen getrennt vom Rest (V30): Umzug aus „Vorstand-Daten“ in zwei neue Tabellen, Zugang nur mit Freigabe in Google,
// Prüfung in der Einrichtung – alles gegen den Google-Nachbau mit Wächter. Nur erfundene Daten.
import { erzeugeDemo } from '../js/backend/demo.js';
import { VorstandBackend } from '../js/backend/backend.js';
import { googleNachbau } from '../js/vorstand/nachbau.js';
import { assertWriteAllowed, inEinrichtung, zieleSetzen } from '../js/vorstand/waechter.js';
import { blaetterIn, spaltenVon, FINANZBLAETTER } from '../js/vorstand/schema.js';
import { finanzenTrennen, finanzReste, TITEL_DATEN, TITEL_FINANZEN } from '../js/vorstand/trennen.js';
import { validatePrivateConfig } from '../js/lib/konfiguration.js';

// Die Prüfung der Einrichtung braucht keine Oberfläche – ihr Modul nur beim Laden einen Platz für Meldungen
const knoten = () => ({ addEventListener() {}, append() {}, appendChild() {}, setAttribute() {}, classList: { add() {}, toggle() {} }, style: {}, dataset: {} });
globalThis.document ??= { ...knoten(), body: knoten(), documentElement: knoten(), createElement: knoten, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null };
globalThis.window ??= globalThis;
const { pruefen } = await import('../js/views/einrichtung.js');

let ok = 0;
let fehler = 0;
const pruefe = (name, bedingung, info = '') => {
  if (bedingung) ok++;
  else { fehler++; console.error('✗', name, String(info).slice(0, 300)); }
};
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);
const fehlerVon = (fn) => fn().then(() => null, (e) => e);
const kopie = (x) => JSON.parse(JSON.stringify(x));

/** Demo-Daten im Aufbau vor V30: alles in „Vorstand-Daten“, ein gemeinsamer Verlauf */
function alterStand() {
  const d = erzeugeDemo();
  const { tabellen } = d.nachbau.daten;
  const vd = tabellen[d.cfg.vorstandDaten];
  const vf = tabellen[d.cfg.finanzDaten];
  for (const b of FINANZBLAETTER) vd[b] = vf[b];
  delete tabellen[d.cfg.finanzDaten];
  vd.Verlauf = [spaltenVon('Verlauf'),
    ['2026-01-02T08:00:00.000Z', 'carl.beispiel@beispiel.de', 'Aufgaben', 'a1', 'angelegt', '{}', '{"titel":"=1+1"}'],
    ['2026-01-03T08:00:00.000Z', 'thomas.rechner@beispiel.de', 'Kontoauszuege', 'kahv1', 'angelegt', '{}', '{"neuerSaldo":"16359.14"}'],
    ['2026-01-04T08:00:00.000Z', 'thomas.rechner@beispiel.de', 'Stichworte', 'sw1', 'geändert', '{}', '{"kategorie":"Bundesbote"}'],
    ['2026-01-05T08:00:00.000Z', 'carl.beispiel@beispiel.de', 'Fristen', 'f1', 'geändert', '', '{"faellig":"2026-02-01"}']];
  vd.Notizzettel = [['gehört nicht zur App']];
  const cfg = { ...d.cfg, finanzDaten: '' };
  zieleSetzen(cfg);
  return { ...d, cfg, vd, tabellen, backend: new VorstandBackend({ anfrage: d.nachbau.anfrage, cfg, user: d.user, modus: 'demo' }) };
}

// ---- Umzug
{
  const { cfg, nachbau, vd, tabellen, backend, user } = alterStand();
  const vorher = kopie(vd);
  const finVorher = await backend.finanzen();
  const datenVorher = await backend.daten();
  gleich('Vor dem Trennen: Finanzdaten in „Vorstand-Daten“ erkannt', await finanzReste(nachbau.anfrage, cfg.vorstandDaten), { blaetter: FINANZBLAETTER, verlauf: 2 });
  pruefe('Ohne Freigabe durch die Einrichtung: der Wächter sperrt das Anlegen', (await fehlerVon(() => finanzenTrennen(nachbau.anfrage, cfg.vorstandDaten)))?.code === 'write_blocked');
  nachbau.blockiert.length = 0;
  const r = await inEinrichtung(() => finanzenTrennen(nachbau.anfrage, cfg.vorstandDaten));
  const neu = tabellen[r.daten.id];
  const fin = tabellen[r.finanzen.id];
  gleich('Getrennt: zwei neue Tabellen mit eigenen Namen', [neu._titel, fin._titel], [TITEL_DATEN, TITEL_FINANZEN]);
  gleich('… jede mit genau ihren Blättern', [Object.keys(neu).slice(1), Object.keys(fin).slice(1)], [blaetterIn('daten'), blaetterIn('finanzen')]);
  gleich('Bisherige Tabelle unverändert', vd, vorher);
  gleich('Blätter, die nicht zur App gehören, sind genannt', r.weitere, ['Notizzettel']);
  gleich('Verlauf geteilt: Finanzen nur in der Finanztabelle', [neu.Verlauf.slice(1).map((z) => z[2]), fin.Verlauf.slice(1).map((z) => z[2])], [['Aufgaben', 'Fristen'], ['Kontoauszuege', 'Stichworte']]);
  pruefe('In der Tabelle ohne Finanzen: kein Betrag, keine Kontonummer, keine Kategorie', !['16359.14', '…2187', 'Kontoauszuege', 'Stichworte', 'Bundesbote=', 'neuerSaldo'].some((x) => JSON.stringify(neu).includes(x)));
  pruefe('Text wie eine Formel bleibt Text', JSON.stringify(neu.Verlauf).includes('=1+1'));
  gleich('Zahl der Zeilen stimmt', r.daten.zeilen + r.finanzen.zeilen, [...blaetterIn('daten'), ...FINANZBLAETTER].reduce((n, b) => n + vd[b].length - 1, 0));

  const cfgNeu = { ...cfg, vorstandDaten: r.daten.id, finanzDaten: r.finanzen.id };
  zieleSetzen(cfgNeu);
  const b2 = new VorstandBackend({ anfrage: nachbau.anfrage, cfg: cfgNeu, user, modus: 'demo' });
  gleich('Danach dieselben Daten', await b2.daten(), datenVorher);
  gleich('… und dieselben Finanzen', await b2.finanzen(), finVorher);
  await b2.stichworteSpeichern('AHV', { neu: [{ kategorie: 'Feste', stichworte: 'Grillfest', nur: '' }] });
  await b2.anlegen('Aufgaben', { titel: 'Nach dem Umzug', status: 'offen' });
  gleich('Speichern danach: jeder Verlauf in seiner Tabelle', [neu.Verlauf.at(-1)[2], fin.Verlauf.at(-1)[2], neu.Verlauf.length, fin.Verlauf.length], ['Aufgaben', 'Stichworte', 4, 4]);
  gleich('Bisherige Tabelle auch danach unverändert', vd, vorher);
  gleich('Nichts blockiert', nachbau.blockiert, []);
  pruefe('Finanzblatt und Aufgabe in einem Schritt: abgelehnt', /liegt nicht in dieser Tabelle/.test((await fehlerVon(() => b2.aendernMehrere([{ blatt: 'Aufgaben', id: 'a1', stand: '', felder: {} }, { blatt: 'Stichworte', id: 'sw1', stand: '', felder: {} }])))?.message));
  gleich('Ohne Finanzdaten in der Quelle: nur die Finanztabelle, leer', await inEinrichtung(async () => {
    const x = await finanzenTrennen(nachbau.anfrage, r.daten.id);
    return [x.daten, x.finanzen.zeilen, Object.keys(tabellen[x.finanzen.id]).slice(1)];
  }), [null, 0, blaetterIn('finanzen')]);
}
{
  // Fehler: nichts Halbes
  const { cfg, nachbau, vd, tabellen } = alterStand();
  const anzahl = Object.keys(tabellen).length;
  vd.Zimmer[0] = ['falsch', ...vd.Zimmer[0].slice(1)];
  const e = await fehlerVon(() => inEinrichtung(() => finanzenTrennen(nachbau.anfrage, cfg.vorstandDaten)));
  pruefe('Falsche Kopfzeile: abgelehnt, bevor etwas angelegt ist', /Kopfzeile von „Zimmer“/.test(e?.message) && Object.keys(tabellen).length === anzahl, e?.message);
  vd.Zimmer[0] = spaltenVon('Zimmer');
  vd.Kontoauszuege = vd.Kontoauszuege.map((z) => z.slice(0, -1)); // Kopfzeile von vor V28
  const verfaelscht = async (m, u, b) => {
    const r = await nachbau.anfrage(m, u, b);
    if (m === 'POST' && tabellen[r.spreadsheetId]?._titel === TITEL_FINANZEN) tabellen[r.spreadsheetId].Kontoauszuege.pop();
    return r;
  };
  const e2 = await fehlerVon(() => inEinrichtung(() => finanzenTrennen(verfaelscht, cfg.vorstandDaten)));
  pruefe('Fehlt nach dem Anlegen eine Zeile: gemeldet', /nicht vollständig \(Kontoauszuege\)/.test(e2?.message), e2?.message);
  const r = await inEinrichtung(() => finanzenTrennen(nachbau.anfrage, cfg.vorstandDaten));
  gleich('Ältere Kopfzeile: beim Umzug auf den Stand des Schemas gebracht', tabellen[r.finanzen.id].Kontoauszuege[0], spaltenVon('Kontoauszuege'));
  vd.Aufgaben.push(...Array.from({ length: 1500 }, (_, i) => [`viele${i}`]));
  const gross = await inEinrichtung(() => finanzenTrennen(nachbau.anfrage, cfg.vorstandDaten));
  gleich('Mehr als 1000 Zeilen: das Raster wächst mit', tabellen[gross.daten.id].Aufgaben.length, vd.Aufgaben.length);
}

// ---- Zugang
{
  const mit = erzeugeDemo();
  gleich('Mit Freigabe: Finanzen sichtbar', await mit.backend.finanzZugang(), true);
  const ohne = erzeugeDemo({}, {}, { ohneFinanzen: true });
  gleich('Aktivenvorstand: Google verweigert die Finanztabelle – kein Zugang', await ohne.backend.finanzZugang(), false);
  gleich('… Finanzen lesen, Stichworte speichern und Finanzübersicht scheitern', [
    (await fehlerVon(() => ohne.backend.finanzen()))?.status,
    (await fehlerVon(() => ohne.backend.stichworteSpeichern('AHV', { neu: [{ kategorie: 'X', stichworte: 'Etwas', nur: '' }] })))?.status,
    (await fehlerVon(() => ohne.backend.finanzuebersicht()))?.status], [403, 403, 403]);
  const d = await ohne.backend.daten();
  pruefe('… alles andere lesbar, auch die Zimmer', d.Aufgaben.length > 0 && d.Zimmer.length > 0 && !('Kontoauszuege' in d));
  pruefe('… und in „Vorstand-Daten“ steht nichts über Finanzen', !/Kontoauszuege|Stichworte|neuerSaldo/.test(JSON.stringify(ohne.nachbau.daten.tabellen[ohne.cfg.vorstandDaten])));
  const neu = await ohne.backend.anlegen('Aufgaben', { titel: 'Vom Aktivenvorstand', status: 'offen' });
  pruefe('… schreiben geht wie bei allen, unter eigenem Namen', neu.erstelltVon === ohne.user.email && ohne.nachbau.blockiert.length === 0);

  const antwort = (e) => new VorstandBackend({ anfrage: async () => { throw e; }, cfg: mit.cfg, user: mit.user }).finanzZugang().then((x) => x, (x) => x);
  gleich('Nicht gefunden (404): kein Zugang', await antwort({ status: 404 }), false);
  gleich('Offline, Serverfehler, fehlende Berechtigung der App: nicht „kein Zugang“, sondern ungeklärt',
    [await antwort({ status: 0 }), await antwort({ status: 503 }), await antwort({ status: 403, code: 'scope' })], [{ status: 0 }, { status: 503 }, { status: 403, code: 'scope' }]);
  let gefragt = 0;
  const alt = new VorstandBackend({ anfrage: async () => { gefragt++; }, cfg: { ...mit.cfg, finanzDaten: '' }, user: mit.user });
  gleich('Ohne eigene Finanztabelle: wie früher, ohne Anfrage', [await alt.finanzZugang(), gefragt], [true, 0]);
}

// ---- Konfiguration
{
  const basis = { admins: ['a@beispiel.de'], vorstandDaten: 'x'.repeat(20), vorstandskalender: 'k@group.calendar.google.com' };
  const v = validatePrivateConfig({ ...basis, finanzDaten: 'y'.repeat(20), gruppeOhneFinanzen: 'Aktivenvorstand@Beispiel.de' });
  gleich('Konfiguration: neue Einträge gültig, Gruppe klein geschrieben', [v.errors, v.warnings, v.values.gruppeOhneFinanzen], [[], [], 'aktivenvorstand@beispiel.de']);
  gleich('… falsche abgelehnt', validatePrivateConfig({ ...basis, finanzDaten: 'kurz', gruppeOhneFinanzen: 'keine Adresse' }).errors.length, 2);
}

// ---- Prüfung in der Einrichtung
{
  const punkt = (liste, name) => liste.find((x) => x.name === name);
  const { cfg, nachbau } = erzeugeDemo();
  let l = await pruefen(nachbau.anfrage, cfg);
  gleich('Prüfen: getrennt und richtig freigegeben', ['Vorstand-Daten', 'Vorstand-Finanzen'].map((n) => punkt(l, n).ok), ['ok', 'ok']);
  pruefe('… Gruppe ohne Finanzen: Kassenbuch in der Demo nicht einsehbar – genannt, kein Fehler', punkt(l, 'Gruppe ohne Finanzen').ok === 'warn' && /Kassenbuch AHV/.test(punkt(l, 'Gruppe ohne Finanzen').text), punkt(l, 'Gruppe ohne Finanzen').text);
  nachbau.daten.freigaben['demo-kassenbuch-ahv'] = [{ type: 'user', emailAddress: 'thomas.rechner@beispiel.de' }];
  gleich('… alles einsehbar und richtig: grün', punkt(await pruefen(nachbau.anfrage, cfg), 'Gruppe ohne Finanzen').ok, 'ok');
  nachbau.daten.freigaben['demo-finanzen'].push({ type: 'group', emailAddress: 'Aktivenvorstand@beispiel.de' });
  l = await pruefen(nachbau.anfrage, cfg);
  pruefe('Finanzübersicht versehentlich freigegeben: Fehler', punkt(l, 'Gruppe ohne Finanzen').ok === 'err' && /Finanzübersicht/.test(punkt(l, 'Gruppe ohne Finanzen').text));
  nachbau.daten.freigaben['demo-finanzen'] = [{ type: 'domain', domain: 'beispiel.de' }];
  gleich('… für die ganze Domain freigegeben: Fehler', punkt(await pruefen(nachbau.anfrage, cfg), 'Gruppe ohne Finanzen').ok, 'err');
  nachbau.daten.freigaben['demo-finanzen'] = [];
  nachbau.daten.freigaben['demo-vorstand-daten'] = [];
  pruefe('„Vorstand-Daten“ noch nicht freigegeben: Hinweis', /noch nicht freigegeben/.test(punkt(await pruefen(nachbau.anfrage, cfg), 'Gruppe ohne Finanzen').text));
  gleich('Dieselbe Gruppe zweimal: Fehler', punkt(await pruefen(nachbau.anfrage, { ...cfg, gruppeOhneFinanzen: cfg.vorstandGruppe }), 'Gruppe ohne Finanzen').ok, 'err');
  gleich('Gruppe eingetragen, aber nicht getrennt: Fehler', punkt(await pruefen(nachbau.anfrage, { ...cfg, finanzDaten: '' }), 'Vorstand-Finanzen').ok, 'err');
  delete nachbau.daten.tabellen[cfg.finanzDaten].Stichworte;
  gleich('Blatt fehlt in der Finanztabelle: Reparatur dort, nur mit ihren Blättern', punkt(await pruefen(nachbau.anfrage, cfg), 'Vorstand-Finanzen').reparatur,
    { tabelle: cfg.finanzDaten, soll: blaetterIn('finanzen'), fehlen: ['Stichworte'], kurz: [] });
  const ohne = erzeugeDemo({}, {}, { ohneFinanzen: true });
  gleich('Admin ohne Zugang zu den Finanzen: Hinweis statt Fehler', punkt(await pruefen(ohne.nachbau.anfrage, ohne.cfg), 'Vorstand-Finanzen').ok, 'warn');

  const a = alterStand();
  gleich('Vor dem Trennen ohne Gruppe: nur ein Hinweis', (await pruefen(a.nachbau.anfrage, { ...a.cfg, gruppeOhneFinanzen: '' })).filter((x) => /^Vorstand-/.test(x.name)).map((x) => x.ok), ['ok', 'aus']);
  a.tabellen.neueFinanzen = { _titel: 'F', ...Object.fromEntries(blaetterIn('finanzen').map((b) => [b, [spaltenVon(b)]])) };
  const rest = punkt(await pruefen(a.nachbau.anfrage, { ...a.cfg, finanzDaten: 'neueFinanzen' }), 'Vorstand-Daten');
  pruefe('Finanztabelle eingetragen, aber noch Reste in „Vorstand-Daten“: Fehler mit Blättern und Verlauf', rest.ok === 'err' && rest.details.length === 3, JSON.stringify(rest));
}

// Der Nachbau kennt dieselben Grenzen wie Google: Daten außerhalb des Rasters lehnt er ab
{
  const n = googleNachbau({ tabellen: {} }, { waechter: assertWriteAllowed });
  const zuGross = { properties: { title: 'x' }, sheets: [{ properties: { title: 'A' }, data: [{ rowData: Array.from({ length: 1001 }, () => ({ values: [] })) }] }] };
  gleich('Nachbau: über 1000 Zeilen ohne Angabe des Rasters abgelehnt', (await fehlerVon(() => inEinrichtung(() => n.anfrage('POST', 'https://sheets.googleapis.com/v4/spreadsheets', zuGross))))?.status, 400);
}

console.log(`Finanzen getrennt: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
