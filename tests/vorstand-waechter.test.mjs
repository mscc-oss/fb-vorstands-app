// Ausführen: node tests/vorstand-waechter.test.mjs
// Regeln des Wächters, jeweils erlaubt und gesperrt (docs/ENTWICKLUNG.md, „Wächter“)
import { zieleSetzen, assertWriteAllowed, inEinrichtung } from '../js/vorstand/waechter.js';
import { datensatzZuZeile, zeileZuDatensatz, spaltenVon, blaetterIn } from '../js/vorstand/schema.js';

const S = 'https://sheets.googleapis.com/v4/spreadsheets';
const C = 'https://www.googleapis.com/calendar/v3/calendars';
const D = 'https://www.googleapis.com/drive/v3';
const U = 'https://www.googleapis.com/upload/drive/v3';
const RAW = 'valueInputOption=RAW';
const NEU = `${RAW}&insertDataOption=INSERT_ROWS`;
const cfg = {
  vorstandDaten: 'VD',
  vorstandskalender: 'vk@group',
  verbindungskalender: 'fb@group',
  adressverzeichnis: 'AV',
  finanzuebersicht: 'FU',
  finanzen: { ahv: { kassenbuch: 'KB-AHV' }, hbv: { kassenbuch: 'KB-HBV' } },
};

let ok = 0;
let fehler = 0;
const pruefe = (name, bedingung) => (bedingung ? ok++ : (fehler++, console.error('✗', name)));
const erlaubt = (name, ...a) => {
  try { assertWriteAllowed(...a); ok++; } catch (e) { fehler++; console.error('✗ sollte erlaubt sein:', name, '–', e.message); }
};
const gesperrt = (name, ...a) => {
  try { assertWriteAllowed(...a); fehler++; console.error('✗ sollte gesperrt sein:', name); } catch { ok++; }
};
const startVerweigert = (name, c) => {
  try { zieleSetzen(c); fehler++; console.error('✗ Start sollte verweigert werden:', name); } catch { ok++; }
};

gesperrt('Vor dem Laden der Konfiguration', 'POST', `${S}/VD/values/Aufgaben!A1:append?${NEU}`);
zieleSetzen(cfg);

// ---- Tabelle „Vorstand-Daten“: anhängen
erlaubt('Aufgabe anhängen', 'POST', `${S}/VD/values/'Aufgaben'!A1:append?${NEU}`);
erlaubt('Verlauf anhängen', 'POST', `${S}/VD/values/Verlauf!A1:append?${NEU}`);
gesperrt('Anhängen ohne RAW (Formeln)', 'POST', `${S}/VD/values/Aufgaben!A1:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`);
gesperrt('Anhängen mit Überschreiben', 'POST', `${S}/VD/values/Aufgaben!A1:append?${RAW}&insertDataOption=OVERWRITE`);
gesperrt('Anhängen ohne Angabe (Google überschreibt dann)', 'POST', `${S}/VD/values/Aufgaben!A1:append?${RAW}`);
gesperrt('Anhängen in fremdes Blatt', 'POST', `${S}/VD/values/Geheim!A1:append?${NEU}`);

// ---- eine Zeile ändern
erlaubt('Aufgabe ändern', 'PUT', `${S}/VD/values/'Aufgaben'!A5:O5?${RAW}`);
erlaubt('Mehrere einzelne Zeilen', 'POST', `${S}/VD/values:batchUpdate`, { valueInputOption: 'RAW', data: [{ range: "'Tagesordnung'!A2:N2" }, { range: 'Tagesordnung!A3:N3' }] });
gesperrt('Kopfzeile', 'PUT', `${S}/VD/values/Aufgaben!A1:O1?${RAW}`);
gesperrt('Viele Zeilen auf einmal', 'PUT', `${S}/VD/values/Aufgaben!A2:O40?${RAW}`);
gesperrt('Ganzes Blatt', 'PUT', `${S}/VD/values/Aufgaben?${RAW}`);
gesperrt('Teil einer Zeile', 'PUT', `${S}/VD/values/Aufgaben!L5:L5?${RAW}`);
gesperrt('Ohne RAW', 'PUT', `${S}/VD/values/Aufgaben!A5:O5?valueInputOption=USER_ENTERED`);
gesperrt('Unbekanntes Blatt', 'PUT', `${S}/VD/values/Geheim!A2:C2?${RAW}`);
gesperrt('Verlauf ändern', 'PUT', `${S}/VD/values/Verlauf!A2:G2?${RAW}`);
gesperrt('Verlauf gebündelt', 'POST', `${S}/VD/values:batchUpdate`, { valueInputOption: 'RAW', data: [{ range: 'Verlauf!A2:G2' }] });
gesperrt('Gebündelt ohne RAW', 'POST', `${S}/VD/values:batchUpdate`, { valueInputOption: 'USER_ENTERED', data: [{ range: 'Aufgaben!A2:O2' }] });
gesperrt('Gebündelt, eine Kopfzeile dabei', 'POST', `${S}/VD/values:batchUpdate`, { valueInputOption: 'RAW', data: [{ range: 'Aufgaben!A2:O2' }, { range: 'Aufgaben!A1:O1' }] });
gesperrt('Leeres Bündel', 'POST', `${S}/VD/values:batchUpdate`, { valueInputOption: 'RAW', data: [] });

// ---- kein Leeren, kein Umbau, keine anderen Tabellen
gesperrt('Zeile leeren', 'POST', `${S}/VD/values/Aufgaben!A2:O2:clear`);
gesperrt('Bereiche leeren', 'POST', `${S}/VD/values:batchClear`, { ranges: ['Aufgaben!A2:O2'] });
gesperrt('Tabelle umbauen', 'POST', `${S}/VD:batchUpdate`, { requests: [{ deleteSheet: { sheetId: 0 } }] });
gesperrt('Neue Tabelle', 'POST', S, { properties: { title: 'x' } });
gesperrt('Kassenbuch AHV', 'POST', `${S}/KB-AHV/values/Kassenbuch!A1:append?${NEU}`);
gesperrt('Kassenbuch HBV', 'PUT', `${S}/KB-HBV/values/Kassenbuch!A9:F9?${RAW}`);
gesperrt('Finanzübersicht', 'PUT', `${S}/FU/values/Stand!A2:G2?${RAW}`);
gesperrt('Adressverzeichnis', 'PUT', `${S}/AV/values/Tabelle1!A2:K2?${RAW}`);
erlaubt('Lesen bleibt frei', 'GET', `${S}/KB-AHV/values/Kassenbuch!A1:F`);

// ---- Kontoauszüge (V25): nur die Summen in „Vorstand-Daten“ – Kassenbuch und Finanzübersicht bleiben gesperrt
erlaubt('Summen eines Kontoauszugs anhängen', 'POST', `${S}/VD/values/'Kontoauszuege'!A1:append?${NEU}`);
erlaubt('Kontoauszug archivieren (eine Zeile)', 'POST', `${S}/VD/values:batchUpdate`, { valueInputOption: 'RAW', data: [{ range: "'Kontoauszuege'!A3:P3" }] });
gesperrt('Kontoauszug: Kopfzeile ändern', 'PUT', `${S}/VD/values/'Kontoauszuege'!A1:P1?${RAW}`);
gesperrt('Kontoauszug: Zeilen leeren', 'POST', `${S}/VD/values/'Kontoauszuege'!A2:P9:clear`);
gesperrt('Kontoauszug: Buchungen ins Kassenbuch', 'POST', `${S}/KB-AHV/values/Kassenbuch!A1:append?${NEU}`);
gesperrt('Kontoauszug: Stand in die Finanzübersicht', 'POST', `${S}/FU/values/'Stand'!A1:append?${NEU}`);

// ---- Eigene Stichworte (V28): nur im Blatt „Stichworte“ von „Vorstand-Daten“ – anlegen, eine Zeile ändern oder archivieren
erlaubt('Stichworte anlegen', 'POST', `${S}/VD/values/'Stichworte'!A1:append?${NEU}`);
erlaubt('Stichworte ändern oder archivieren (eine Zeile)', 'POST', `${S}/VD/values:batchUpdate`, { valueInputOption: 'RAW', data: [{ range: "'Stichworte'!A2:J2" }] });
gesperrt('Stichworte: Kopfzeile ändern', 'PUT', `${S}/VD/values/'Stichworte'!A1:J1?${RAW}`);
gesperrt('Stichworte: Zeilen leeren', 'POST', `${S}/VD/values/'Stichworte'!A2:J9:clear`);
gesperrt('Stichworte in die Finanzübersicht', 'POST', `${S}/FU/values/'Stichworte'!A1:append?${NEU}`);
gesperrt('Stichworte ins Kassenbuch', 'POST', `${S}/KB-AHV/values/'Stichworte'!A1:append?${NEU}`);

// ---- Kalender
erlaubt('Sitzung anlegen', 'POST', `${C}/vk@group/events`);
erlaubt('Sitzung ändern', 'PATCH', `${C}/vk@group/events/e1`, { start: {}, end: {} });
erlaubt('Frist löschen', 'DELETE', `${C}/vk@group/events/e2`);
erlaubt('Eigene Zu-/Absage', 'PATCH', `${C}/primary/events/e3`, { attendees: [] });
gesperrt('Im eigenen Kalender mehr als die Antwort', 'PATCH', `${C}/primary/events/e3`, { attendees: [], summary: 'x' });
gesperrt('Verbindungskalender', 'POST', `${C}/fb@group/events`);
gesperrt('In anderen Kalender verschieben', 'POST', `${C}/vk@group/events/e1/move?destination=fb@group`);
gesperrt('Termin per Kurzeingabe in fremdem Kalender', 'POST', `${C}/fb@group/events/quickAdd?text=x`);
gesperrt('Kalender löschen', 'DELETE', `${C}/vk@group`);
gesperrt('Kalender freigeben', 'POST', `${C}/vk@group/acl`);
gesperrt('Neuer Kalender', 'POST', 'https://www.googleapis.com/calendar/v3/calendars', { summary: 'x' });

// ---- Google Drive: nur lesen
gesperrt('Datei anlegen', 'POST', `${D}/files`, { name: 'Protokoll', parents: ['X'] });
gesperrt('Hochladen', 'POST', `${U}/files?uploadType=multipart`, { parents: ['X'] });
gesperrt('Datei ändern', 'PATCH', `${D}/files/AV`);
gesperrt('Datei kopieren', 'POST', `${D}/files/VORLAGE/copy`);
gesperrt('Freigeben', 'POST', `${D}/files/X/permissions`);
erlaubt('Drive lesen', 'GET', `${D}/files?q=x`);

// ---- alles andere
gesperrt('Chat', 'POST', 'https://chat.googleapis.com/v1/spaces/x/messages');
gesperrt('Unbekannter Dienst', 'POST', 'https://example.org/irgendwas');

// ---- Konfiguration: Nur-lesen-Ressourcen nie als Ziel
startVerweigert('Kassenbuch als Ziel', { ...cfg, vorstandDaten: 'KB-AHV' });
startVerweigert('Finanzübersicht als Ziel', { ...cfg, vorstandDaten: 'FU' });
startVerweigert('Adressverzeichnis als Ziel', { ...cfg, vorstandDaten: 'AV' });
startVerweigert('Verbindungskalender als Ziel', { ...cfg, vorstandskalender: 'fb@group' });
startVerweigert('Ziel fehlt', { ...cfg, vorstandDaten: '' });
zieleSetzen(cfg);

// ---- Protokoll-Dokument (V16): nur das eingetragene Doc, nur einfügen/formatieren und eigene Bereiche
const DOC = 'https://docs.googleapis.com/v1/documents';
const batch = (...requests) => ({ requests, writeControl: { requiredRevisionId: 'r1' } });
gesperrt('Ohne eingetragenes Dokument: nichts', 'POST', `${DOC}/PD:batchUpdate`, batch({ insertText: { location: { index: 1 }, text: 'x' } }));
zieleSetzen({ ...cfg, protokollDoc: 'PD' });
erlaubt('Dokument: Abschnitt einfügen und formatieren', 'POST', `${DOC}/PD:batchUpdate`, batch(
  { insertText: { location: { index: 41 }, text: '\nVorstandssitzung' } },
  { updateParagraphStyle: { range: { startIndex: 42, endIndex: 59 }, paragraphStyle: { namedStyleType: 'HEADING_2' }, fields: 'namedStyleType' } },
  { updateTextStyle: { range: { startIndex: 42, endIndex: 58 }, textStyle: {}, fields: 'bold,italic,underline,strikethrough' } },
  { updateTextStyle: { range: { startIndex: 42, endIndex: 50 }, textStyle: { bold: true }, fields: 'bold' } },
  { deleteParagraphBullets: { range: { startIndex: 42, endIndex: 59 } } },
  { createNamedRange: { name: 'fbv:s1:kopf', range: { startIndex: 42, endIndex: 58 } } },
));
erlaubt('Dokument: auch ohne Stand-Angabe', 'POST', `${DOC}/PD:batchUpdate`, { requests: [{ insertText: { location: { index: 1 }, text: 'x' } }] });
erlaubt('Dokument: eigenen Bereich ersetzen und neu setzen', 'POST', `${DOC}/PD:batchUpdate`, batch(
  { replaceNamedRangeContent: { namedRangeName: 'fbv:s1:ergebnisse', text: 'TOP 1: Dach' } },
  { deleteNamedRange: { name: 'fbv:s1:ergebnisse' } },
));
gesperrt('Dokument: fremden Inhalt löschen', 'POST', `${DOC}/PD:batchUpdate`, batch({ deleteContentRange: { range: { startIndex: 1, endIndex: 500 } } }));
gesperrt('Dokument: Text überall ersetzen', 'POST', `${DOC}/PD:batchUpdate`, batch({ replaceAllText: { containsText: { text: 'a' }, replaceText: '' } }));
gesperrt('Dokument: fremden Bereich ersetzen', 'POST', `${DOC}/PD:batchUpdate`, batch({ replaceNamedRangeContent: { namedRangeName: 'Unterschrift', text: '' } }));
gesperrt('Dokument: Bereich über die Kennung ersetzen', 'POST', `${DOC}/PD:batchUpdate`, batch({ replaceNamedRangeContent: { namedRangeId: 'kix.1', namedRangeName: 'fbv:s1:kopf', text: '' } }));
gesperrt('Dokument: fremden Bereich anlegen', 'POST', `${DOC}/PD:batchUpdate`, batch({ createNamedRange: { name: 'Mein Bereich', range: { startIndex: 1, endIndex: 2 } } }));
gesperrt('Dokument: Bereich über die Kennung löschen', 'POST', `${DOC}/PD:batchUpdate`, batch({ deleteNamedRange: { namedRangeId: 'kix.1' } }));
gesperrt('Dokument: Bild einfügen', 'POST', `${DOC}/PD:batchUpdate`, batch({ insertInlineImage: { uri: 'https://example.org/x.png', location: { index: 1 } } }));
gesperrt('Dokument: zwei Änderungen in einer Anfrage', 'POST', `${DOC}/PD:batchUpdate`, batch({ insertText: { text: 'x', location: { index: 1 } }, deleteContentRange: { range: { startIndex: 1, endIndex: 2 } } }));
gesperrt('Dokument: zusätzliche Angaben', 'POST', `${DOC}/PD:batchUpdate`, { ...batch({ insertText: { text: 'x', location: { index: 1 } } }), extra: 1 });
gesperrt('Dokument: anderes Dokument', 'POST', `${DOC}/FREMD:batchUpdate`, batch({ insertText: { text: 'x', location: { index: 1 } } }));
gesperrt('Dokument: leere Anfrage', 'POST', `${DOC}/PD:batchUpdate`, batch());
gesperrt('Dokument: Aufzählung anlegen (braucht die App nicht)', 'POST', `${DOC}/PD:batchUpdate`,
  batch({ createParagraphBullets: { range: { startIndex: 2, endIndex: 9 }, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' } }));
gesperrt('Dokument: alle Absatzformate überschreiben', 'POST', `${DOC}/PD:batchUpdate`,
  batch({ updateParagraphStyle: { range: { startIndex: 1, endIndex: 900 }, paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: '*' } }));
gesperrt('Dokument: anderes Absatzformat (Titel)', 'POST', `${DOC}/PD:batchUpdate`,
  batch({ updateParagraphStyle: { range: { startIndex: 1, endIndex: 9 }, paragraphStyle: { namedStyleType: 'TITLE' }, fields: 'namedStyleType' } }));
gesperrt('Dokument: Link setzen', 'POST', `${DOC}/PD:batchUpdate`,
  batch({ updateTextStyle: { range: { startIndex: 1, endIndex: 9 }, textStyle: { link: { url: 'https://example.org' } }, fields: 'link' } }));
gesperrt('Dokument: Schrift ohne Bereich', 'POST', `${DOC}/PD:batchUpdate`, batch({ updateTextStyle: { textStyle: { bold: true }, fields: 'bold' } }));
gesperrt('Dokument: in Kopf- oder Fußzeile schreiben', 'POST', `${DOC}/PD:batchUpdate`,
  batch({ insertText: { location: { index: 1, segmentId: 'kix.kopf' }, text: 'x' } }));
gesperrt('Dokument: ans Ende eines anderen Teils schreiben', 'POST', `${DOC}/PD:batchUpdate`,
  batch({ insertText: { endOfSegmentLocation: { segmentId: '' }, text: 'x' } }));
gesperrt('Dokument: fremden Text einfangen und überschreiben', 'POST', `${DOC}/PD:batchUpdate`, batch(
  { createNamedRange: { name: 'fbv:s1:kopf', range: { startIndex: 1, endIndex: 400 } } },
  { replaceNamedRangeContent: { namedRangeName: 'fbv:s1:kopf', text: '' } },
));
gesperrt('Dokument: Bereichsname mit Sonderzeichen', 'POST', `${DOC}/PD:batchUpdate`,
  batch({ createNamedRange: { name: 'fbv:s1:kopf x', range: { startIndex: 1, endIndex: 2 } } }));
gesperrt('Dokument: zusammenführen statt Stand prüfen', 'POST', `${DOC}/PD:batchUpdate`,
  { requests: [{ insertText: { location: { index: 1 }, text: 'x' } }], writeControl: { targetRevisionId: 'r1' } });
gesperrt('Dokument anlegen ohne Einrichtung', 'POST', DOC, { title: 'Protokolle' });
await inEinrichtung(async () => {
  erlaubt('Einrichtung: leeres Protokoll-Dokument anlegen', 'POST', DOC, { title: 'Protokolle des Vorstands' });
  gesperrt('Einrichtung: Dokument mit Inhalt anlegen', 'POST', DOC, { title: 'X', body: { content: [] } });
});
erlaubt('Dokument lesen', 'GET', `${DOC}/FREMD`);
startVerweigert('Protokoll-Dokument = Adressverzeichnis', { ...cfg, protokollDoc: 'AV' });
startVerweigert('Protokoll-Dokument = Vorstand-Daten', { ...cfg, protokollDoc: 'VD' });
zieleSetzen(cfg);

// ---- „Vorstand-Finanzen“ (V30): eigene Tabelle, nur ihre Blätter – und die Finanzblätter dann nicht mehr in „Vorstand-Daten“
gesperrt('Ohne eingetragene Finanztabelle: dorthin schreiben', 'POST', `${S}/VF/values/'Kontoauszuege'!A1:append?${NEU}`);
zieleSetzen({ ...cfg, finanzDaten: 'VF' });
erlaubt('Finanztabelle: Auszug anhängen', 'POST', `${S}/VF/values/'Kontoauszuege'!A1:append?${NEU}`);
erlaubt('Finanztabelle: Stichworte ändern (eine Zeile)', 'POST', `${S}/VF/values:batchUpdate`, { valueInputOption: 'RAW', data: [{ range: "'Stichworte'!A2:J2" }] });
erlaubt('Finanztabelle: eigener Verlauf anhängen', 'POST', `${S}/VF/values/'Verlauf'!A1:append?${NEU}`);
gesperrt('Finanztabelle: Verlauf ändern', 'PUT', `${S}/VF/values/Verlauf!A2:G2?${RAW}`);
gesperrt('Finanztabelle: Aufgaben haben dort nichts zu suchen', 'POST', `${S}/VF/values/'Aufgaben'!A1:append?${NEU}`);
gesperrt('Finanztabelle: Kopfzeile', 'PUT', `${S}/VF/values/'Kontoauszuege'!A1:R1?${RAW}`);
gesperrt('Finanztabelle: leeren', 'POST', `${S}/VF/values/'Kontoauszuege'!A2:R9:clear`);
gesperrt('Finanztabelle: umbauen', 'POST', `${S}/VF:batchUpdate`, { requests: [{ deleteSheet: { sheetId: 0 } }] });
gesperrt('Getrennt: Auszug in „Vorstand-Daten“ anhängen', 'POST', `${S}/VD/values/'Kontoauszuege'!A1:append?${NEU}`);
gesperrt('Getrennt: Stichworte in „Vorstand-Daten“ ändern', 'PUT', `${S}/VD/values/'Stichworte'!A2:J2?${RAW}`);
gesperrt('Getrennt: gebündelt, ein Finanzblatt dabei', 'POST', `${S}/VD/values:batchUpdate`, { valueInputOption: 'RAW', data: [{ range: 'Aufgaben!A2:O2' }, { range: "'Stichworte'!A2:J2" }] });
erlaubt('Getrennt: Aufgaben wie immer', 'POST', `${S}/VD/values/'Aufgaben'!A1:append?${NEU}`);
await inEinrichtung(async () => {
  const blatt = (title) => ({ requests: [{ addSheet: { properties: { title } } }] });
  erlaubt('Einrichtung: Finanzblatt in der Finanztabelle anlegen', 'POST', `${S}/VF:batchUpdate`, blatt('Stichworte'));
  gesperrt('Einrichtung: Aufgaben in der Finanztabelle anlegen', 'POST', `${S}/VF:batchUpdate`, blatt('Aufgaben'));
  gesperrt('Einrichtung: Kopfzeile eines fremden Blatts in der Finanztabelle', 'PUT', `${S}/VF/values/'Fristen'!A1:M1?${RAW}`, { values: [spaltenVon('Fristen')] });
}, { tabelle: 'VF', blaetter: blaetterIn('finanzen') });
startVerweigert('Finanztabelle = Vorstand-Daten', { ...cfg, finanzDaten: 'VD' });
startVerweigert('Finanztabelle = Finanzübersicht (nur lesen)', { ...cfg, finanzDaten: 'FU' });
startVerweigert('Finanztabelle = Kassenbuch (nur lesen)', { ...cfg, finanzDaten: 'KB-AHV' });
startVerweigert('Finanztabelle = Protokoll-Dokument', { ...cfg, protokollDoc: 'PD', finanzDaten: 'PD' });
zieleSetzen(cfg);

// ---- Schema
const z = datensatzZuZeile('Aufgaben', { id: 'a1', titel: 'Kaution prüfen', status: 'offen', bereich: 'Haus' });
pruefe('Schema: Zeile hat alle Spalten', z.length === spaltenVon('Aufgaben').length);
pruefe('Schema: hin und zurück', zeileZuDatensatz('Aufgaben', z).titel === 'Kaution prüfen');
try { datensatzZuZeile('Aufgaben', { titel: 'x', status: 'vielleicht' }); pruefe('Schema: ungültiger Status', false); } catch { ok++; }
try { datensatzZuZeile('Fristen', { titel: 'Vereinsregister' }); pruefe('Schema: Pflichtfeld', false); } catch { ok++; }

// ---- Einrichtung (V10, V13): neue Tabelle anlegen; fehlende Blätter samt Kopfzeile ergänzen – nur auf Klick
const KOPF = spaltenVon('Zimmer');
const kopfUrl = (id, bis = 'U', option = RAW) => `${S}/${id}/values/'Zimmer'!A1:${bis}1?${option}`;
const neuesBlatt = (title, extra = {}) => ({ requests: [{ addSheet: { properties: { title, ...extra } } }] });
gesperrt('Neue Tabelle ohne Einrichtung', 'POST', S, { properties: { title: 'X' } });
gesperrt('Blatt anlegen ohne Einrichtung', 'POST', `${S}/VD:batchUpdate`, neuesBlatt('Zimmer'));
gesperrt('Kopfzeile ohne Einrichtung', 'PUT', kopfUrl('VD'), { values: [KOPF] });
await inEinrichtung(async () => {
  erlaubt('Einrichtung: neue Tabelle', 'POST', S, { properties: { title: 'Vorstand-Daten' } });
  gesperrt('Einrichtung ohne genannte Tabelle: Blatt anlegen', 'POST', `${S}/VD:batchUpdate`, neuesBlatt('Zimmer'));
});
await inEinrichtung(async () => {
  erlaubt('Einrichtung: fehlendes Blatt anlegen', 'POST', `${S}/VD:batchUpdate`, neuesBlatt('Zimmer', { gridProperties: { frozenRowCount: 1 } }));
  erlaubt('Einrichtung: Kopfzeile genau wie im Schema', 'PUT', kopfUrl('VD'), { values: [KOPF] });
  gesperrt('Einrichtung: Blatt, das es im Schema nicht gibt', 'POST', `${S}/VD:batchUpdate`, neuesBlatt('Fremd'));
  gesperrt('Einrichtung: Blatt löschen', 'POST', `${S}/VD:batchUpdate`, { requests: [{ deleteSheet: { sheetId: 1 } }] });
  gesperrt('Einrichtung: anlegen und zugleich Zellen ändern', 'POST', `${S}/VD:batchUpdate`, { requests: [{ addSheet: { properties: { title: 'Zimmer' } } }, { updateCells: {} }] });
  gesperrt('Einrichtung: verstecktes Blatt', 'POST', `${S}/VD:batchUpdate`, neuesBlatt('Zimmer', { hidden: true }));
  gesperrt('Einrichtung: andere Tabelle', 'POST', `${S}/AV:batchUpdate`, neuesBlatt('Zimmer'));
  gesperrt('Einrichtung: Kopfzeile mit anderen Namen', 'PUT', kopfUrl('VD'), { values: [[...KOPF.slice(0, -1), 'notiz']] });
  gesperrt('Einrichtung: Kopfzeile zu breit', 'PUT', kopfUrl('VD', 'Z'), { values: [KOPF] });
  gesperrt('Einrichtung: Kopfzeile mit Formeln', 'PUT', kopfUrl('VD', 'U', 'valueInputOption=USER_ENTERED'), { values: [KOPF] });
  gesperrt('Einrichtung: Kopfzeile in fremder Tabelle', 'PUT', kopfUrl('FU'), { values: [KOPF] });
  gesperrt('Einrichtung: zwei Zeilen', 'PUT', `${S}/VD/values/'Zimmer'!A1:U2?${RAW}`, { values: [KOPF, KOPF] });
}, { tabelle: 'VD' });
gesperrt('Nach der Einrichtung wieder gesperrt', 'POST', `${S}/VD:batchUpdate`, neuesBlatt('Zimmer'));

console.log(`Wächter: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
