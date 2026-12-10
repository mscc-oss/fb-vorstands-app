// Ausführen: node tests/vorstand-waechter.test.mjs
// Regeln des Wächters, jeweils erlaubt und gesperrt (docs/vorstand/LOESUNGSVORSCHLAG.md, Abschnitt 5)
import { zieleSetzen, assertWriteAllowed } from '../js/vorstand/waechter.js';
import { datensatzZuZeile, zeileZuDatensatz, spaltenVon } from '../js/vorstand/schema.js';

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

// ---- Schema
const z = datensatzZuZeile('Aufgaben', { id: 'a1', titel: 'Kaution prüfen', status: 'offen', bereich: 'Haus' });
pruefe('Schema: Zeile hat alle Spalten', z.length === spaltenVon('Aufgaben').length);
pruefe('Schema: hin und zurück', zeileZuDatensatz('Aufgaben', z).titel === 'Kaution prüfen');
try { datensatzZuZeile('Aufgaben', { titel: 'x', status: 'vielleicht' }); pruefe('Schema: ungültiger Status', false); } catch { ok++; }
try { datensatzZuZeile('Fristen', { titel: 'Vereinsregister' }); pruefe('Schema: Pflichtfeld', false); } catch { ok++; }

console.log(`Wächter: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
