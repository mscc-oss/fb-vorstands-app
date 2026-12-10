// Ausführen: node tests/finanzuebersicht.test.mjs
// apps-script/Finanzuebersicht.gs gegen nachgebaute Google-Tabellen: Summen stimmen, nur Summen verlassen das
// Kassenbuch, die Zeilen des anderen Verbands bleiben stehen, ein zweiter Lauf verdoppelt nichts.
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../apps-script/Finanzuebersicht.gs', import.meta.url), 'utf8');

let ok = 0;
let fehler = 0;
const pruefe = (name, b, info = '') => (b ? ok++ : (fehler++, console.error('✗', name, info)));
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);

/** Nachbau eines Tabellenblatts (nur, was das Skript benutzt) */
function blatt(werte) {
  return {
    werte,
    getDataRange() { return { getValues: () => this.werte.map((z) => [...z]) }; },
    getLastRow() { return this.werte.length; },
    getLastColumn() { return Math.max(0, ...this.werte.map((z) => z.length)); },
    getRange(r, c, n, m) {
      const self = this;
      return {
        setValues(v) {
          for (let i = 0; i < n; i++) {
            self.werte[r - 1 + i] = self.werte[r - 1 + i] || [];
            for (let j = 0; j < m; j++) self.werte[r - 1 + i][c - 1 + j] = v[i][j];
          }
        },
        clearContent() {
          for (let i = 0; i < n; i++) {
            const z = self.werte[r - 1 + i];
            if (z) for (let j = 0; j < m; j++) z[c - 1 + j] = '';
          }
        },
      };
    },
  };
}
const tabelle = (blaetter) => ({
  blaetter,
  getSheetByName: (n) => blaetter[n] || null,
  insertSheet(n) { blaetter[n] = blatt([]); return blaetter[n]; },
});

const kassenbuch = tabelle({
  Kassenbuch: blatt([
    ['Datum', 'Buchungstext', 'Kategorie', 'Betrag', 'Name'],
    ['15.01.2024', 'Beitrag', 'Mitgliedsbeiträge', 100, 'Geheim Eins'],
    ['2025-03-01', 'Beitrag', 'Mitgliedsbeiträge', '1.200,00', 'Geheim Zwei'],
    ['01.04.2025', 'Porto', 'Verwaltung', '-50,50', ''],
    ['02.02.2026', 'Beitrag', 'Mitgliedsbeiträge', 120, 'Geheim Drei'],
    ['03.03.2026', 'Zuschuss', 'Zuschuss Aktivitas', -300, ''],
    ['04.03.2026', 'Spende', '', 75, 'Geheim Vier'],
    ['kein Datum', 'Notiz', 'Verwaltung', 999, ''],
    ['05.05.2026', 'leer', 'Verwaltung', '', ''],
  ]),
  'Beiträge': blatt([
    ['Mitglied', 'Soll', 'Gezahlt', 'Offen'],
    ['Geheim Eins', 120, 0, 120],
    ['Geheim Zwei', 120, 120, 0],
    ['Geheim Fünf', 120, 60, '60,00'],
  ]),
});
const uebersicht = tabelle({
  Stand: blatt([
    ['verband', 'stand', 'kontostand', 'einnahmenJahr', 'ausgabenJahr', 'offeneBeitraege', 'offenerBetrag'],
    ['HBV', '2026-12-01', 40000, 20000, 15000, 1, 150],
  ]),
  Kategorien: blatt([
    ['verband', 'jahr', 'kategorie', 'einnahmen', 'ausgaben'],
    ['HBV', 2026, 'Miete', 20000, 0],
  ]),
});

const fakes = {
  SpreadsheetApp: {
    getActiveSpreadsheet: () => kassenbuch,
    openById: (id) => { if (id !== 'FINANZEN') throw new Error('falsche ID'); return uebersicht; },
  },
  Utilities: { formatDate: (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` },
  ScriptApp: {},
  console: { log() {} },
};
// eslint-disable-next-line no-new-func
const gs = new Function(...Object.keys(fakes), `${code}\nreturn { EINSTELLUNGEN, summenBerechnen, uebersichtSchreiben, aktualisieren };`)(...Object.values(fakes));
Object.assign(gs.EINSTELLUNGEN, { finanzuebersicht: 'FINANZEN', anfangsbestand: 1000, beitraege: { blatt: 'Beiträge', offen: 'Offen' } });

const jetzt = new Date(2026, 11, 10);
const summen = gs.summenBerechnen(kassenbuch, gs.EINSTELLUNGEN, jetzt);
// 1000 + 100 + 1200 − 50,50 + 120 − 300 + 75 = 2144,50
gleich('Stand: Kontostand, Jahr, offene Beiträge', summen.stand, ['AHV', '2026-12-10', 2144.5, 195, 300, 2, 180]);
gleich('Kategorien der letzten drei Jahre', summen.kategorien, [
  ['AHV', 2026, 'Mitgliedsbeiträge', 120, 0], ['AHV', 2026, 'Sonstiges', 75, 0], ['AHV', 2026, 'Zuschuss Aktivitas', 0, 300],
  ['AHV', 2025, 'Mitgliedsbeiträge', 1200, 0], ['AHV', 2025, 'Verwaltung', 0, 50.5],
  ['AHV', 2024, 'Mitgliedsbeiträge', 100, 0],
]);

gs.uebersichtSchreiben(uebersicht, 'AHV', summen);
gs.uebersichtSchreiben(uebersicht, 'AHV', summen); // zweiter Lauf
const zeilen = (b) => uebersicht.blaetter[b].werte.slice(1).filter((z) => String(z[0]).trim());
gleich('Stand: HBV bleibt, AHV genau einmal', zeilen('Stand').map((z) => z[0]), ['HBV', 'AHV']);
gleich('Kategorien: HBV bleibt, AHV nicht doppelt', [zeilen('Kategorien').filter((z) => z[0] === 'HBV').length, zeilen('Kategorien').filter((z) => z[0] === 'AHV').length], [1, 6]);
const alles = JSON.stringify(uebersicht.blaetter);
pruefe('keine Namen und keine Buchungstexte in der Übersicht', !/Geheim|Buchungstext|Porto|Spende/.test(alles));

// zwei Betragsspalten statt einer
const zwei = tabelle({ Kassenbuch: blatt([['Datum', 'Einnahme', 'Ausgabe', 'Kategorie'], ['01.12.2026', 10, '', 'A'], ['02.12.2026', '', 4, 'B']]) });
const e2 = { ...gs.EINSTELLUNGEN, anfangsbestand: 0, beitraege: { blatt: '' }, spalten: { datum: 'Datum', kategorie: 'Kategorie', betrag: '', einnahme: 'Einnahme', ausgabe: 'Ausgabe' } };
gleich('zwei Betragsspalten', gs.summenBerechnen(zwei, e2, jetzt).stand.slice(2), [6, 10, 4, 0, 0]);

// verständliche Fehler
for (const [name, ss, e] of [
  ['Blatt fehlt', tabelle({}), gs.EINSTELLUNGEN],
  ['Betragsspalte fehlt', tabelle({ Kassenbuch: blatt([['Datum', 'Text']]) }), { ...gs.EINSTELLUNGEN, beitraege: { blatt: '' } }],
]) {
  try {
    gs.summenBerechnen(ss, e, jetzt);
    pruefe(`Fehler: ${name}`, false);
  } catch (err) {
    pruefe(`Fehler: ${name}`, /nicht|Keine/.test(err.message), err.message);
  }
}

console.log(`Finanzübersicht.gs: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
