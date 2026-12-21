// Ausführen: node tests/kontoauszuege.test.mjs
// apps-script/PdfText.gs und apps-script/Kontoauszuege.gs mit erfundenen Kontoauszügen im Aufbau der Postbank
// (tests/pdf-bauen.mjs): Entpacken wie zlib, Wörter samt Lage, Auszug lesen (Kopf, Buchungen, Salden), ins Kassenbuch
// eintragen (Kategorien, Kennungen, Lücken, Summenprüfung, anderes Konto, „ab“, fremde Spalten bleiben unberührt),
// CSV-Dateien – und alles zusammen mit Finanzuebersicht.gs in einem Projekt wie in Apps Script (keine doppelten Namen).
import { readFileSync } from 'node:fs';
import { deflateSync, deflateRawSync, constants } from 'node:zlib';
import { pdfBauen, auszugBauen, umsaetzeBauen, textBreite } from './pdf-bauen.mjs';

let ok = 0;
let fehler = 0;
const pruefe = (name, b, info = '') => (b ? ok++ : (fehler++, console.error('✗', name, info)));
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);
const wirft = (name, f, muster) => {
  try {
    f();
    pruefe(name, false, 'kein Fehler');
  } catch (err) {
    pruefe(name, muster.test(err.message), err.message);
  }
};

// ── Nachbau von Tabelle, Drive und Apps Script ────────────────────────────────────────────────────────────────────
/** Tabellenblatt wie in Apps Script: getValues rechteckig, leeres Blatt = [['']]; Formeln zu überschreiben ist ein Fehler */
function blatt(werte = [], formeln = {}) {
  return {
    werte,
    formeln,
    formate: {},
    eingefroren: 0,
    getLastRow() {
      let n = 0;
      this.werte.forEach((z, r) => {
        if (z && z.some((v) => v !== '' && v != null)) n = r + 1;
      });
      for (const k of Object.keys(this.formeln)) n = Math.max(n, Number(k.split(',')[0]));
      return n;
    },
    getLastColumn() {
      return Math.max(0, ...this.werte.map((z) => (z ? z.length : 0)));
    },
    getDataRange() {
      const n = Math.max(1, this.getLastRow());
      const m = Math.max(1, ...this.werte.map((z) => (z ? z.length : 0)), ...Object.keys(this.formeln).map((k) => Number(k.split(',')[1])));
      const feld = (f) => Array.from({ length: n }, (_, r) => Array.from({ length: m }, (__, c) => f(r, c)));
      return {
        getValues: () => feld((r, c) => {
          const v = (this.werte[r] || [])[c];
          return v == null ? '' : v;
        }),
        getFormulas: () => feld((r, c) => this.formeln[`${r + 1},${c + 1}`] || ''),
      };
    },
    getRange(r, c, n, m) {
      const self = this;
      return {
        setValues(v) {
          if (v.length !== n || v.some((z) => z.length !== m)) throw new Error('falsche Größe');
          for (let i = 0; i < n; i++) {
            self.werte[r - 1 + i] = self.werte[r - 1 + i] || [];
            for (let j = 0; j < m; j++) {
              if (self.formeln[`${r + i},${c + j}`]) throw new Error(`Formel in Zeile ${r + i}, Spalte ${c + j} überschrieben`);
              self.werte[r - 1 + i][c - 1 + j] = v[i][j];
            }
          }
        },
        setNumberFormat(f) {
          for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) self.formate[`${r + i},${c + j}`] = f;
        },
        clearContent() {
          for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) if (self.werte[r - 1 + i]) self.werte[r - 1 + i][c - 1 + j] = '';
        },
      };
    },
    setFrozenRows(n) {
      this.eingefroren = n;
    },
  };
}
const tabelle = (blaetter = {}) => ({
  blaetter,
  getSheetByName: (n) => blaetter[n] || null,
  insertSheet(n) {
    blaetter[n] = blatt([]);
    return blaetter[n];
  },
  toast() {},
});
const datei = (id, name, bytes, mime = 'application/pdf') => ({
  getId: () => id,
  getName: () => name,
  getMimeType: () => mime,
  getBlob: () => ({ getBytes: () => Array.from(bytes, (b) => (b > 127 ? b - 256 : b)) }), // wie Apps Script: -128…127
});

let aktiv = tabelle();
let uebersicht = tabelle();
let ordner = [];
const fakes = {
  SpreadsheetApp: {
    getActiveSpreadsheet: () => aktiv,
    openById: (id) => {
      if (id !== 'FINANZEN') throw new Error('falsche ID');
      return uebersicht;
    },
    getUi: () => {
      throw new Error('keine Oberfläche');
    },
  },
  DriveApp: {
    getFolderById: (id) => {
      if (id !== 'ORDNER') throw new Error('Ordner nicht gefunden');
      return {
        getFiles: () => {
          let i = 0;
          return { hasNext: () => i < ordner.length, next: () => ordner[i++] };
        },
      };
    },
  },
  ScriptApp: {},
  Utilities: { formatDate: (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` },
  console: { log() {} },
};
// wie in Apps Script: alle Skriptdateien eines Projekts teilen sich einen Bereich – doppelte Namen wären ein Fehler
const code = ['PdfText.gs', 'Kontoauszuege.gs', 'Finanzuebersicht.gs'].map((d) => readFileSync(new URL(`../apps-script/${d}`, import.meta.url), 'utf8')).join('\n');
// eslint-disable-next-line no-new-func
const gs = new Function(...Object.keys(fakes), `${code}\nreturn { PdfText, Kontoauszug, AUSZUG_EINSTELLUNGEN, kontoauszuegeEinlesen, EINSTELLUNGEN, aktualisieren };`)(...Object.values(fakes));
const { PdfText, Kontoauszug } = gs;

// ── Entpacken wie zlib ────────────────────────────────────────────────────────────────────────────────────────────
{
  let gleichViele = 0;
  let alle = 0;
  const proben = [Buffer.alloc(0), Buffer.from('BT /F0 9 Tf 1 0 0 1 75 400 Tm <0012> Tj ET\n'.repeat(300))];
  let saat = 7;
  const zufall = () => (saat = (saat * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 12; i++) proben.push(Buffer.from(Array.from({ length: Math.floor(zufall() * 40000) }, () => Math.floor(zufall() * 256))));
  for (let i = 0; i < 12; i++) proben.push(Buffer.from(Array.from({ length: Math.floor(zufall() * 40000) }, () => 97 + Math.floor(zufall() * zufall() * 26))));
  for (const p of proben) {
    for (const level of [0, 1, 9]) {
      for (const strategy of [constants.Z_DEFAULT_STRATEGY, constants.Z_FIXED, constants.Z_HUFFMAN_ONLY]) {
        for (const packen of [deflateSync, deflateRawSync]) {
          alle++;
          if (Buffer.from(PdfText.entpacken(new Uint8Array(packen(p, { level, strategy })))).equals(p)) gleichViele++;
        }
      }
    }
  }
  gleich('Entpacken: wie zlib (gespeichert, feste und eigene Codes, mit und ohne zlib-Kopf)', gleichViele, alle);
  wirft('Entpacken: beschädigte Daten', () => PdfText.entpacken(new Uint8Array([0x78, 0x9c, 0xff, 0xff, 0xff])), /beschädigt/);
}

// ── PDF-Text: Wörter, Lage, Zeilen ────────────────────────────────────────────────────────────────────────────────
const probeSeite = {
  texte: [
    { x: 72, y: 100, text: 'Größe ändern: Fußball 1.234,56 €' },
    { x: 400, y: 100, text: 'rechts daneben' },
    { x: 72, y: 120, text: 'Ganze Zeile in einem Stück', art: 'zeile' },
    { x: 72, y: 140, text: 'Zeichen einzeln mit Abständen', art: 'tj' },
    { x: 20, y: 500, text: 'gedreht am Rand', gedreht: true, groesse: 4 },
  ],
};
const erwartet = ['Größe ändern: Fußball 1.234,56 € rechts daneben', 'Ganze Zeile in einem Stück', 'Zeichen einzeln mit Abständen'];
for (const [name, o] of [
  ['Type0, gepackt', {}],
  ['einfache Schrift, ungepackt', { schrift: 'einfach', packen: false }],
  ['ASCIIHex und gepackt', { hex: true }],
  ['Objekt-Strom und Länge als Verweis', { objektStrom: true, laengeVerweis: true }],
  ['Formular (Form-XObject)', { formular: true }],
]) {
  const seiten = PdfText.seiten(pdfBauen([probeSeite, { texte: [{ x: 72, y: 80, text: 'Seite zwei' }] }], o));
  gleich(`PDF ${name}: Zeilen`, PdfText.zeilen(seiten[0]).map((z) => z.text), erwartet);
  gleich(`PDF ${name}: zweite Seite`, seiten.length === 2 && PdfText.zeilen(seiten[1]).map((z) => z.text), ['Seite zwei']);
  pruefe(`PDF ${name}: gedrehter Text erkannt`, seiten[0].woerter.some((w) => w.gedreht && w.text === 'gedreht'));
}
{
  const z = PdfText.zeilen(PdfText.seiten(pdfBauen([probeSeite]))[0])[0];
  const w = z.woerter;
  const eng = (a, b) => Math.abs(a - b) < 0.01;
  pruefe('Lage: erstes Wort bei x = 72, Grundlinie y = 100 von oben', eng(w[0].x, 72) && eng(w[0].y, 100) && w[0].text === 'Größe', JSON.stringify(w[0]));
  // „Größe“ ist in zwei Stücken gesetzt (0,4 Punkt Unterschneidung) – ein Wort, das nächste beginnt nach einem Leerzeichen
  pruefe('Lage: Stücke eines Worts zusammengesetzt, nächstes Wort an der richtigen Stelle',
    eng(w[0].x2, 72 + textBreite('Größe', 9) - 0.4) && eng(w[1].x, 72 + textBreite('Größe ', 9) - 0.4) && w[1].text === 'ändern:', JSON.stringify(w.slice(0, 2)));
  pruefe('Lage: Wort rechts daneben', w.find((x) => x.text === 'rechts') && eng(w.find((x) => x.text === 'rechts').x, 400));
  pruefe('Lage: Schriftgröße', eng(w[0].groesse, 9));
}
wirft('PDF: verschlüsselt', () => PdfText.seiten(pdfBauen([probeSeite], { verschluesselt: true })), /verschlüsselt/);
wirft('PDF: keine PDF-Datei', () => PdfText.seiten(new Uint8Array(Buffer.from('Hallo, ich bin kein PDF'))), /keine PDF/);

// ── Erfundene Auszüge ─────────────────────────────────────────────────────────────────────────────────────────────
const KONTO = 'DE00 1234 5678 9012 3456 78';
const FREMD = 'DE99 8765 4321 0987 6543 21';
const NAMEN = ['Anton Adler', 'Bruno Berger', 'Carl Christ', 'Dankwart Dachs', 'Emil Eberle', 'Fritz Falk', 'Gustav Gruber', 'Hugo Hahn',
  'Ingo Imhof', 'Jakob Jäger', 'Kurt Nagel', 'Lothar Lorenz', 'Jürgen Mühlstein', 'Norbert Nagel', 'Otto Ostwald', 'Paul Pfeiffer',
  'Günter Weiß', 'Rudi Roth', 'Sepp Schellack', 'Theo Traut', 'Uwe Ulrich', 'Veit Vogel', 'Willi Wolf', 'Xaver Xylo', 'Yannick Yost',
  'Zeno Zander', 'Arne Ahrens', 'Bertram Brandt'];
// Lastschriften dürfen über den Seitenrand laufen (teilen) – mindestens eine tut es
const lastschrift = (name, i, cent = 12000) => ({
  tag: '25.03.',
  zeilen: ['SEPA Lastschrifteinzug bei', name, `IBAN DE${String(10 + i).padStart(2, '0')} 9999 0000 1111 2222 ${String(i).padStart(2, '0')}`, 'BIC BEISDEFFXXX',
    'Verwendungszweck/ Kundenreferenz', 'AH Beitrag 2026', `AHV-${String(i + 1).padStart(4, '0')}`],
  cent,
  teilen: true,
});
const MAERZ = [
  { tag: '02.03.', zeilen: ['SEPA Überweisung an', 'Beispielbund e. V.', 'IBAN DE11 2222 3333 4444 5555 66', 'BIC BEISDEFFXXX', 'Verwendungszweck/ Kundenreferenz', 'Bundesbeitrag 2026 - 1/2'], cent: -98000 },
  { tag: '03.03.', zeilen: ['SEPA Lastschrifteinzug von', 'Webhoster GmbH', 'Verwendungszweck/ Kundenreferenz', 'Kunden-Nr. 4711 Rechnung', '2026-03', 'Gläubiger-ID DE00ZZZ00000000001', 'Mand-ID WEB-123', 'RCUR Wiederholungslastschrift'], cent: -999 },
  { tag: '05.03.', zeilen: ['SEPA Echtzeitüberweisung von', 'Anton Adler', 'Verwendungszweck/ Kundenreferenz', 'AH Beitrag 2026'], cent: 12000 },
  { tag: '10.03.', zeilen: ['SEPA Überweisung an', 'Hausmeister Beispiel', 'IBAN DE22 3333 4444 5555 6666 77', 'BIC BEISDEFFXXX', 'Verwendungszweck/ Kundenreferenz', 'Rechnung 12 - Treppenhaus'], cent: -15000 },
  ...NAMEN.map((n, i) => lastschrift(n, i, i % 5 === 4 ? 6000 : 12000)),
  { tag: '25.03.', zeilen: ['Entgelt Lastschrifteinzug', 'Beispielbank', 'Verwendungszweck/ Kundenreferenz', '28 Posten'], cent: -280, zusammen: true },
  { tag: '30.03.', valuta: '01.04.', zeilen: ['SEPA Lastschrift Retoure (s. Anlage)', 'Kurt Nagel', 'Verwendungszweck/ Kundenreferenz', 'OAMT+120,00 CHGS+4,50 AH Beitrag 2026', 'AC04 Konto aufgelöst'], cent: -12450 },
  { tag: '31.03.', zeilen: ['Verwendungszweck/ Kundenreferenz', 'Saldo der Abschlussposten'], cent: -1240 },
];
const ALT = 500000;
const summe = (b) => b.reduce((s, x) => s + x.cent, 0);
const NEU_MAERZ = ALT + summe(MAERZ);
const maerz = (o = {}) => auszugBauen(Object.assign({ nummer: '3', von: '01.03.2026', bis: '31.03.2026', altPer: '28.02.2026', alt: ALT, iban: KONTO, buchungen: MAERZ }, o), o.pdf || {});

const APRIL = [
  { tag: '03.04.', zeilen: ['SEPA Lastschrifteinzug von', 'Webhoster GmbH', 'Verwendungszweck/ Kundenreferenz', 'Kunden-Nr. 4711 Rechnung 2026-04', 'Gläubiger-ID DE00ZZZ00000000001', 'Mand-ID WEB-123', 'RCUR Wiederholungslastschrift'], cent: -999 },
  { tag: '15.04.', zeilen: ['SEPA Echtzeitüberweisung von', 'Bruno Berger', 'Verwendungszweck/ Kundenreferenz', 'Spende Hausfest'], cent: 5000 },
  { tag: '20.04.', zeilen: ['SEPA Lastschrift Retoure (s. Anlage)', 'Carl Christ', 'Verwendungszweck/ Kundenreferenz', 'OAMT+120,00 CHGS+4,50', 'MD06 Rückgabe auf Verlangen'], cent: -12450 },
  { tag: '30.04.', zeilen: ['SEPA Überweisung an', 'Neuer Lieferant', 'IBAN DE33 4444 5555 6666 7777 88', 'BIC BEISDEFFXXX', 'Verwendungszweck/ Kundenreferenz', 'Lieferung 1'], cent: -4500 },
];
const NEU_APRIL = NEU_MAERZ + summe(APRIL);
const april = (o = {}) => auszugBauen(Object.assign({ nummer: '4', von: '01.04.2026', bis: '30.04.2026', altPer: '31.03.2026', alt: NEU_MAERZ, iban: KONTO, buchungen: APRIL }, o));
const JUNI = [{ tag: '10.06.', zeilen: ['SEPA Echtzeitüberweisung von', 'Anton Adler', 'Verwendungszweck/ Kundenreferenz', 'AH Beitrag 2027 Vorauszahlung'], cent: 12000 }];
const juni = () => auszugBauen({ nummer: '6', von: '01.06.2026', bis: '30.06.2026', altPer: '31.05.2026', alt: NEU_APRIL + 10000, iban: KONTO, buchungen: JUNI });

// ── Auszug lesen ──────────────────────────────────────────────────────────────────────────────────────────────────
{
  const a = Kontoauszug.postbankPdf(maerz());
  gleich('Auszug: Kopf', [a.nummer, a.bezeichnung, a.iban, a.alt, a.neu], ['3', '3/2026', 'DE00123456789012345678', ALT, NEU_MAERZ]);
  gleich('Auszug: Zeitraum', [a.von.toDateString(), a.bis.toDateString()], [new Date(2026, 2, 1).toDateString(), new Date(2026, 2, 31).toDateString()]);
  gleich('Auszug: alle Buchungen, Beträge in Cent', a.buchungen.map((b) => b.cent), MAERZ.map((b) => b.cent));
  pruefe('Auszug: alter Saldo + Buchungen = neuer Saldo', a.alt + summe(a.buchungen) === a.neu);
  const nach = (g) => a.buchungen.find((b) => b.gegenseite === g);
  gleich('Überweisung: Vorgang, Gegenseite, Zweck ohne IBAN und BIC', (({ vorgang, gegenseite, zweck, mandat }) => ({ vorgang, gegenseite, zweck, mandat }))(nach('Beispielbund e. V.')),
    { vorgang: 'SEPA Überweisung an', gegenseite: 'Beispielbund e. V.', zweck: 'Bundesbeitrag 2026 - 1/2', mandat: '' });
  gleich('Lastschrift von: Mandat, Zweck über zwei Zeilen, ohne Gläubiger-ID und RCUR', [nach('Webhoster GmbH').mandat, nach('Webhoster GmbH').zweck], ['WEB-123', 'Kunden-Nr. 4711 Rechnung 2026-03']);
  const r = nach('Kurt Nagel') && a.buchungen.filter((b) => b.gegenseite === 'Kurt Nagel').pop();
  gleich('Retoure: Zweck mit Grund, Valuta im nächsten Monat', [r.vorgang, r.zweck, r.valuta.getMonth() + 1, r.datum.getDate()],
    ['SEPA Lastschrift Retoure (s. Anlage)', 'OAMT+120,00 CHGS+4,50 AH Beitrag 2026 AC04 Konto aufgelöst', 4, 30]);
  const s = a.buchungen[a.buchungen.length - 1];
  gleich('Abschlussposten: erst das Etikett, dann der Vorgang – ohne Gegenseite', [s.vorgang, s.gegenseite, s.zweck, s.cent], ['Saldo der Abschlussposten', '', '', -1240]);
  const seiten = PdfText.seiten(maerz());
  const fortsetzung = seiten.slice(1).some((s) => {
    const z = PdfText.zeilen(s);
    const k = z.findIndex((x) => /^Buchung Valuta Vorgang/.test(x.text));
    return k >= 0 && z[k + 1] && !/^\d\d\.\d\d\./.test(z[k + 1].text);
  });
  pruefe('mindestens eine Buchung läuft über den Seitenrand', fortsetzung);
  gleich('Buchungen über den Seitenrand: Zeilen der nächsten Seite gehören dazu',
    NAMEN.map((n) => a.buchungen.find((b) => b.gegenseite === n && b.vorgang === 'SEPA Lastschrifteinzug bei')).map((b) => b.zweck),
    NAMEN.map((n, i) => `AH Beitrag 2026 AHV-${String(i + 1).padStart(4, '0')}`));
  pruefe('Umlaute und ß', a.buchungen.some((b) => b.gegenseite === 'Günter Weiß') && a.buchungen.some((b) => b.vorgang === 'SEPA Echtzeitüberweisung von'));
  pruefe('Datum: Jahr aus der Zeile darunter, mittags', a.buchungen.every((b) => b.datum.getFullYear() === 2026 && b.datum.getHours() === 12));
  pruefe('Kennungen eindeutig', new Set(a.buchungen.map((b) => b.kennung)).size === a.buchungen.length);
  pruefe('nichts aus Anlage, Fußzeile oder Hinweistext', !JSON.stringify(a.buchungen).match(/Anlage zum|Rechnungsabschluss|Einwendungen|0000000001|Kontonummer|Filialnummer/));
  // dieselben Buchungen und Kennungen, egal wie das PDF gesetzt ist
  const b = Kontoauszug.postbankPdf(maerz({ pdf: { schrift: 'einfach', packen: false } }));
  gleich('anders gesetztes PDF: gleiche Buchungen und Kennungen', JSON.stringify(b.buchungen), JSON.stringify(a.buchungen));
  // Vorzeichen direkt am Betrag
  pruefe('Betrag mit Vorzeichen ohne Leerzeichen', a.buchungen.find((x) => x.vorgang === 'Entgelt Lastschrifteinzug').cent === -280);
}
{
  // Zeitraum über den Jahreswechsel (wie bei der Postbank: vom letzten Tag des Vormonats), Buchungen ohne Jahreszeile
  const a = Kontoauszug.postbankPdf(auszugBauen({ nummer: '1', von: '31.12.2026', bis: '31.01.2027', altPer: '30.12.2026', alt: 1000, iban: KONTO,
    buchungen: [{ tag: '31.12.', zeilen: ['Zinsen'], cent: 5 }, { tag: '02.01.', zeilen: ['Entgelt'], cent: -300 }] }));
  gleich('Jahreswechsel: Jahr aus dem Zeitraum', a.buchungen.map((b) => `${b.datum.getDate()}.${b.datum.getMonth() + 1}.${b.datum.getFullYear()}`), ['31.12.2026', '2.1.2027']);
  gleich('Jahreswechsel: Bezeichnung mit dem Jahr des Auszugs', a.bezeichnung, '1/2027');
}
wirft('kein Auszug der Postbank', () => Kontoauszug.postbankPdf(pdfBauen([{ texte: [{ x: 72, y: 100, text: 'Einladung zum Stiftungsfest' }] }])), /kein Kontoauszug der Postbank/);

// ── Umsätze als PDF aus dem Online-Banking (V27) ──────────────────────────────────────────────────────────────────
const U = (tag, cent, name, zweck, mehr = {}) => Object.assign({ tag, cent, name, zweck }, mehr);
const DEZ = [
  U('02.12.2026', -12450, 'Nagel, Kurt', 'OAMT+120,00 CHGS+4,50 AH Beitrag 2026', { vorgang: 'SEPA Lastschrift Retoure', mandat: '7', referenz: 'MANDAT-7' }),
  U('07.12.2026', 12000, 'Anton Adler', 'AH Beitrag 2026', { vorgang: 'SEPA Lastschrift', wert: '08.12.2026' }),
  U('07.12.2026', 12000, 'Bruno Berger', 'AH Beitrag 2026', { vorgang: 'SEPA Lastschrift', wert: '08.12.2026' }),
  U('09.12.2026', -999, 'Webhoster GmbH', 'Kunden-Nr. 4711 Rechnung 2026-12', { vorgang: 'SEPA Lastschrift', mandat: 'WEB-123', referenz: '000111222333' }),
  U('14.12.2026', -4990, 'Carl Christ', 'A12 Druck Einladung Stiftungsfest', { zweck2: 'zweite Zeile Rechnung 2026-77' }),
  U('14.12.2026', -10000, 'Dankwart Dachs', 'Rechnung 2026-01'),
  U('14.12.2026', -10000, 'Dankwart Dachs', 'Rechnung 2026-02'),
  U('14.12.2026', -10000, 'Dankwart Dachs', 'Rechnung 2026-03'),
  U('18.12.2026', -2500, 'Emil Eberle', 'Briefmarken'),
];
const ALT_DEZ = 700000;
const NEU_DEZ = ALT_DEZ + summe(DEZ);
const umsaetze = (o = {}) => umsaetzeBauen(Object.assign({ von: '01.12.2026', bis: '18.12.2026', erstellt: '18.12.2026', um: '09:41', alt: ALT_DEZ, iban: KONTO, buchungen: DEZ }, o), o.pdf || {});
{
  const a = Kontoauszug.postbankPdf(umsaetze());
  gleich('Umsätze: Kopf – Art, keine Nummer, Bezeichnung mit Stand, Konto, Kontostand am Anfang und Ende', [a.art, a.nummer, a.bezeichnung, a.iban, a.alt, a.neu],
    ['umsaetze', '', 'Umsätze 18.12.2026 09:41', 'DE00123456789012345678', ALT_DEZ, NEU_DEZ]);
  gleich('Umsätze: Zeitraum und Stand der Liste', [a.von.toDateString(), a.bis.toDateString(), a.erstellt.getDate(), a.erstellt.getHours(), a.erstellt.getMinutes()],
    [new Date(2026, 11, 1).toDateString(), new Date(2026, 11, 18).toDateString(), 18, 9, 41]);
  gleich('Umsätze: älteste zuerst (die Liste steht absteigend), Soll mit Minus, Haben ohne Vorzeichen', a.buchungen.map((b) => b.cent), DEZ.map((b) => b.cent));
  pruefe('Umsätze: alter Saldo + Buchungen = neuer Saldo', a.alt + summe(a.buchungen) === a.neu);
  const nach = (g) => a.buchungen.find((b) => b.gegenseite === g);
  gleich('Lastschrift: Umsatzart, Gegenseite, Zweck, Wertstellung', [nach('Anton Adler').vorgang, nach('Anton Adler').zweck, nach('Anton Adler').valuta.getDate(), nach('Anton Adler').mandat],
    ['SEPA Lastschrift', 'AH Beitrag 2026', 8, '']);
  gleich('Rücklastschrift: drei Wörter Umsatzart, Mandat ohne Kundenreferenz', [nach('Nagel, Kurt').vorgang, nach('Nagel, Kurt').mandat, nach('Nagel, Kurt').zweck, nach('Nagel, Kurt').cent],
    ['SEPA Lastschrift Retoure', '7', 'OAMT+120,00 CHGS+4,50 AH Beitrag 2026', -12450]);
  gleich('Verwendungszweck über zwei Zeilen', nach('Carl Christ').zweck, 'A12 Druck Einladung Stiftungsfest zweite Zeile Rechnung 2026-77');
  gleich('Mandatsreferenz der Lastschrift', nach('Webhoster GmbH').mandat, 'WEB-123');
  pruefe('nichts aus IBAN, Kundenreferenz, Kopf, Fuß oder Hinweis', !JSON.stringify(a.buchungen).match(/DE00|NOTPROVIDED|MANDAT-7|000111222333|Kundennummer|Erstellt|Seite \d|Hinweis|vorgemerkte|Beispielbank/),
    JSON.stringify(a.buchungen).slice(0, 300));
  pruefe('Umsätze: Datum mittags, Kennungen eindeutig (dreimal derselbe Betrag am selben Tag)', a.buchungen.every((b) => b.datum.getHours() === 12)
    && new Set(a.buchungen.map((b) => b.kennung)).size === a.buchungen.length);
  gleich('aufsteigend sortiert oder anders gesetzt: dieselben Buchungen und Kennungen',
    [Kontoauszug.postbankPdf(umsaetze({ aufsteigend: true })).buchungen, Kontoauszug.postbankPdf(umsaetze({ pdf: { schrift: 'einfach', packen: false } })).buchungen].map((x) => JSON.stringify(x)),
    [JSON.stringify(a.buchungen), JSON.stringify(a.buchungen)]);
  const b = Kontoauszug.postbankPdf(umsaetze({ bis: '31.12.2026' }));
  gleich('Zeitraum über den Stand hinaus: endet am Tag der Liste', [b.bis.getDate(), b.neu], [18, NEU_DEZ]);
  const c = Kontoauszug.postbankPdf(umsaetze({ erstellt: '' }));
  gleich('ohne „Erstellt am“: Bezeichnung mit Zeitraum', [c.bezeichnung, c.erstellt], ['Umsätze 01.12.2026–18.12.2026', null]);
  // viele Buchungen: mehrere Seiten, die Angaben von Buchungen laufen über den Seitenrand
  const viele = Array.from({ length: 40 }, (_, i) => U(`${String(1 + (i % 28)).padStart(2, '0')}.12.2026`, (i % 2 ? -1 : 1) * (1000 + i), `Person ${i}`, `Zweck ${i}`,
    { teilen: true, zweck2: `Fortsetzung ${i}` })).sort((x, y) => x.tag.localeCompare(y.tag));
  const pdf = umsaetzeBauen({ von: '01.12.2026', bis: '28.12.2026', erstellt: '29.12.2026', alt: ALT_DEZ, iban: KONTO, buchungen: viele });
  const seiten = PdfText.seiten(pdf);
  const ueberRand = seiten.slice(1).some((s) => {
    const z = PdfText.zeilen(s);
    const k = z.findIndex((x) => /^Buchung Wertstellung Umsatz/.test(x.text));
    return k >= 0 && z[k + 1] && !/^\d\d\.\d\d\.\d{4}/.test(z[k + 1].text);
  });
  const d = Kontoauszug.postbankPdf(pdf);
  pruefe('viele Buchungen: mehrere Seiten, mindestens eine Buchung über den Seitenrand', seiten.length > 2 && ueberRand);
  gleich('… alle gelesen, Summe stimmt', [d.buchungen.length, d.alt + summe(d.buchungen) === d.neu], [40, true]);
  pruefe('… jede mit Gegenseite und ganzem Zweck – auch über den Rand', d.buchungen.every((x) => {
    const i = x.gegenseite.replace('Person ', '');
    return /^Person \d+$/.test(x.gegenseite) && x.zweck === `Zweck ${i} Fortsetzung ${i}`;
  }), JSON.stringify(d.buchungen.find((x) => !/^Zweck (\d+) Fortsetzung \1$/.test(x.zweck))));
  pruefe('… kein Kontoauszug wird für Umsätze gehalten', !Kontoauszug.postbankPdf(maerz()).art);
}

// ── Einlesen ins Kassenbuch ───────────────────────────────────────────────────────────────────────────────────────
Object.assign(gs.AUSZUG_EINSTELLUNGEN, { ordner: 'ORDNER', iban: KONTO });
Object.assign(gs.EINSTELLUNGEN, { verband: 'AHV', finanzuebersicht: 'FINANZEN', anfangsbestand: ALT / 100 });
uebersicht = tabelle({
  Stand: blatt([['verband', 'stand', 'kontostand', 'einnahmenJahr', 'ausgabenJahr', 'offeneBeitraege', 'offenerBetrag'], ['HBV', '2026-12-01', 40000, 20000, 15000, 0, 0]]),
  Kategorien: blatt([['verband', 'jahr', 'kategorie', 'einnahmen', 'ausgaben']]),
});
const kb = () => aktiv.blaetter.Kassenbuch;
const zeilenKb = () => {
  const [kopf, ...rest] = kb().getDataRange().getValues();
  return rest.map((z) => Object.fromEntries(kopf.map((k, i) => [k, z[i]])));
};
const prot = () => aktiv.blaetter['Kontoauszüge'].getDataRange().getValues();
const standAhv = () => uebersicht.blaetter.Stand.werte.find((z) => z[0] === 'AHV');
const KOPF = ['Datum', 'Valuta', 'Vorgang', 'Gegenseite', 'Verwendungszweck', 'Betrag', 'Kategorie', 'Mandat', 'Auszug', 'Kennung'];

wirft('ohne Ordner: verständlicher Fehler', () => {
  gs.AUSZUG_EINSTELLUNGEN.ordner = '';
  try {
    gs.kontoauszuegeEinlesen();
  } finally {
    gs.AUSZUG_EINSTELLUNGEN.ordner = 'ORDNER';
  }
}, /ID des Ordners/);

{
  ordner = [datei('pdf-3', 'Kontoauszug 2026-03.pdf', maerz()), datei('notiz', 'Notiz.txt', Buffer.from('nichts'), 'text/plain')];
  const r = gs.kontoauszuegeEinlesen();
  gleich('März: Ergebnis', [r.auszuege, r.neu, r.fehler, r.luecken, r.text], [1, MAERZ.length, 0, 0, `1 Auszug eingelesen, ${MAERZ.length} Buchungen neu im Kassenbuch.`]);
  gleich('März: Kassenbuch mit Kopfzeile angelegt', [kb().werte[0], kb().eingefroren], [KOPF, 1]);
  const z = zeilenKb();
  const von = (g) => z.filter((x) => x.Gegenseite === g);
  gleich('März: Beträge in Euro, Kategorien vorgeschlagen', [von('Beispielbund e. V.')[0].Betrag, von('Beispielbund e. V.')[0].Kategorie,
    von('Anton Adler')[0].Kategorie, von('Webhoster GmbH')[0].Kategorie, von('Webhoster GmbH')[0].Mandat],
  [-980, '', 'Mitgliedsbeiträge', '', 'WEB-123']);
  pruefe('März: alle Lastschriften der Mitglieder → Mitgliedsbeiträge', NAMEN.every((n) => von(n)[0].Kategorie === 'Mitgliedsbeiträge'));
  gleich('März: Rücklastschrift → Mitgliedsbeiträge (wie die Lastschrift desselben Mitglieds)', von('Kurt Nagel').map((x) => [x.Betrag, x.Kategorie]),
    [[120, 'Mitgliedsbeiträge'], [-124.5, 'Mitgliedsbeiträge']]);
  gleich('März: Entgelt und Abschlussposten → Bankgebühren', z.filter((x) => /Entgelt|Abschlussposten/.test(x.Vorgang)).map((x) => [x.Betrag, x.Kategorie]),
    [[-2.8, 'Bankgebühren'], [-12.4, 'Bankgebühren']]);
  pruefe('März: Datum als Tag (mittags), Valuta, Auszug', z[0].Datum instanceof Date && z[0].Datum.getDate() === 2 && z[0].Datum.getHours() === 12 &&
    z[0].Valuta instanceof Date && z[0].Auszug === '3/2026');
  pruefe('März: keine IBAN, BIC, Gläubiger-ID der Gegenseite im Kassenbuch', !/DE\d\d \d{4}|BEISDEFF|ZZZ|RCUR/.test(JSON.stringify(z)));
  pruefe('März: Datum und Betrag formatiert', kb().formate['2,1'] === 'dd.mm.yyyy' && kb().formate['2,6'] === '#,##0.00 "€"');
  const p = prot();
  gleich('März: Protokoll', [p[1][0], p[1][1], p[1][3], p[1][4], p[1][7], p[1][8], p[1][9], p[1][10], p[1][11]],
    ['Kontoauszug 2026-03.pdf', 'pdf-3', '…5678', '3/2026', ALT / 100, NEU_MAERZ / 100, MAERZ.length, MAERZ.length, 'eingelesen']);
  gleich('März: nur PDF und CSV, andere Dateien bleiben liegen', p.length, 2);
  gleich('März: Finanzübersicht gleich aufgefrischt – Stand = Ende des Auszugs, Kontostand = neuer Saldo', [standAhv()[1], standAhv()[2]], ['2026-03-31', NEU_MAERZ / 100]);
  gleich('März: HBV bleibt stehen', uebersicht.blaetter.Stand.werte.filter((x) => x[0] === 'HBV').length, 1);

  const vorher = JSON.stringify(kb().werte);
  const r2 = gs.kontoauszuegeEinlesen();
  gleich('zweiter Lauf: nichts Neues', [r2.neu, r2.auszuege, r2.text], [0, 0, 'Keine neuen Kontoauszüge im Ordner.']);
  pruefe('zweiter Lauf: Kassenbuch unverändert', JSON.stringify(kb().werte) === vorher);
}
{
  // Der Kassenwart ordnet zwei Gegenseiten von Hand zu – beim nächsten Auszug schlägt das Skript sie so vor
  const kat = KOPF.indexOf('Kategorie');
  for (const z of kb().werte) {
    if (z[3] === 'Webhoster GmbH') z[kat] = 'Verwaltung';
  }
  ordner.push(datei('pdf-4', 'Kontoauszug 2026-04.pdf', april()), datei('pdf-3-kopie', 'Kontoauszug 2026-03 (Kopie).pdf', maerz()));
  const r = gs.kontoauszuegeEinlesen();
  gleich('April und Kopie: Ergebnis', [r.auszuege, r.neu, r.luecken, r.fehler], [2, APRIL.length, 0, 0]);
  const p = prot();
  gleich('Kopie: als eingelesen vermerkt, nichts doppelt', p.find((x) => x[1] === 'pdf-3-kopie')[11], 'eingelesen – alle standen schon im Kassenbuch');
  const z = zeilenKb().filter((x) => x.Auszug === '4/2026');
  gleich('April: Kategorien gelernt und nach Regeln', z.map((x) => [x.Gegenseite, x.Kategorie]),
    [['Webhoster GmbH', 'Verwaltung'], ['Bruno Berger', 'Spenden'], ['Carl Christ', 'Mitgliedsbeiträge'], ['Neuer Lieferant', '']]);
  gleich('April: Kassenbuch ohne Doppelte', zeilenKb().length, MAERZ.length + APRIL.length);
  gleich('April: Finanzübersicht', [standAhv()[1], standAhv()[2]], ['2026-04-30', NEU_APRIL / 100]);
}
{
  const kaputt = Uint8Array.from({ length: 2000 }, (_, i) => (i * 7919) % 256);
  ordner.push(
    datei('pdf-6', 'Kontoauszug 2026-06.pdf', juni()),
    datei('pdf-3-falsch', 'Kontoauszug 2026-03 falsch.pdf', maerz({ nummer: '3', neu: NEU_MAERZ + 1 })),
    datei('pdf-fremd', 'Kontoauszug anderes Konto.pdf', april({ iban: FREMD })),
    datei('pdf-kaputt', 'kaputt.pdf', kaputt),
    datei('pdf-brief', 'Einladung.pdf', pdfBauen([{ texte: [{ x: 72, y: 100, text: 'Einladung zum Stiftungsfest' }] }])),
  );
  const vorher = zeilenKb().length;
  const r = gs.kontoauszuegeEinlesen();
  gleich('Juni und Fehler: Ergebnis', [r.auszuege, r.neu, r.fehler, r.luecken], [1, 1, 4, 1]);
  pruefe('Juni: Text nennt Lücke und Fehler', /Lücke/.test(r.text) && /4 Dateien mit Fehler/.test(r.text), r.text);
  const status = (id) => prot().find((x) => x[1] === id)[11];
  pruefe('Juni: Hinweis auf die Lücke (Mai fehlt)', /^eingelesen – Lücke: .* Auszugs bis 30\.04\.2026 .* fehlt ein Auszug\?$/.test(status('pdf-6')), status('pdf-6'));
  pruefe('falsche Summe: nichts eingelesen', /^Fehler: Summe stimmt nicht/.test(status('pdf-3-falsch')), status('pdf-3-falsch'));
  gleich('anderes Konto: bleibt liegen', status('pdf-fremd'), 'Fehler: anderes Konto (…4321) – eingestellt ist …5678');
  gleich('kaputte Datei', status('pdf-kaputt'), 'Fehler: keine PDF-Datei');
  pruefe('kein Auszug', /^Fehler: kein Kontoauszug der Postbank erkannt/.test(status('pdf-brief')), status('pdf-brief'));
  gleich('Juni: nur die eine Buchung dazu', zeilenKb().length, vorher + 1);
  gleich('Finanzübersicht: Stand Ende Juni', standAhv()[1], '2026-06-30');
}

// ── Vorhandenes Kassenbuch: eigene Spalten, Formeln, Summenzeile, „ab“ ───────────────────────────────────────────
{
  aktiv = tabelle({
    Kassenbuch: blatt([
      ['Datum', 'Text', 'Kategorie', 'Einnahme', 'Ausgabe', 'Saldo', 'Beleg'],
      ['01.03.2026', 'Bargeld', 'Kasse', 50, '', 50, 'B1'],
      ['10.03.2026', 'Porto', 'Verwaltung', '', 3.7, 46.3, 'B2'],
      [],
      ['', 'Summe', '', 50, 3.7, '', ''],
    ], { '2,6': '=D2-E2', '3,6': '=F2+D3-E3', '5,4': '=SUM(D2:D4)', '5,5': '=SUM(E2:E4)' }),
  });
  const e = Object.assign({}, gs.AUSZUG_EINSTELLUNGEN, { ab: '15.03.2026', spalten: Object.assign({}, gs.AUSZUG_EINSTELLUNGEN.spalten, { zweck: 'Text' }) });
  ordner = [datei('pdf-3', 'Kontoauszug 2026-03.pdf', maerz())];
  const r = Kontoauszug.einlesen(aktiv, e, Kontoauszug.dateienImOrdner('ORDNER'), new Date(2026, 3, 2));
  const ab = MAERZ.filter((b) => Number(b.tag.slice(0, 2)) >= 15);
  gleich('ab 15.03.: nur spätere Buchungen', r.neu, ab.length);
  const w = kb().werte;
  gleich('Spalte „Kennung“ hinten angefügt', w[0], ['Datum', 'Text', 'Kategorie', 'Einnahme', 'Ausgabe', 'Saldo', 'Beleg', 'Kennung']);
  pruefe('angefügt unter der Summenzeile, Formeln unberührt', w[5] && w[5][0] instanceof Date && w[4][1] === 'Summe', JSON.stringify(w[5]));
  const neu = w.slice(5);
  pruefe('eigene Spalten gefüllt: Einnahme/Ausgabe positiv, Zweck in „Text“, fremde Spalten leer',
    neu.every((z) => (z[3] === '' || z[3] > 0) && (z[4] === '' || z[4] > 0) && z[5] == null && z[6] == null && /^K\d{8}-/.test(z[7])), JSON.stringify(neu[0]));
  gleich('Rücklastschrift als Ausgabe', neu.find((z) => /AC04/.test(z[1])).slice(2, 5), ['Mitgliedsbeiträge', '', 124.5]);
  pruefe('Protokoll: ausgelassene Buchungen vermerkt', /^eingelesen – \d+ vor dem 15\.03\.2026 ausgelassen$/.test(prot()[1][11]), prot()[1][11]);
}

// ── CSV ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const win1252 = (t) => Uint8Array.from([...t].map((z) => (z === '€' ? 0x80 : z.charCodeAt(0))));
const CSV_POSTBANK = [
  'Umsätze Girokonto;Zeitraum: 01.05.2026 - 31.05.2026',
  `IBAN;${KONTO}`,
  'Neuer Kontostand;1.234,56 €',
  '',
  'Buchungstag;Wert;Umsatzart;Begünstigter / Auftraggeber;Verwendungszweck;IBAN;BIC;Betrag (€);Gläubiger-ID;Mandatsreferenz;Kundenreferenz',
  '20.05.2026;20.05.2026;Gutschrift;Günter Weiß;"AH Beitrag 2026; Rest";DE55 6666 7777 8888 9999 00;BEISDEFFXXX;60,00;;;',
  '12.05.2026;12.05.2026;Lastschrift;Webhoster GmbH;Rechnung 2026-05;DE66 7777 8888 9999 0000 11;BEISDEFFXXX;-9,99;DE00ZZZ00000000001;WEB-123;',
  '12.05.2026;13.05.2026;Überweisung;Beispielbund e. V.;"Bundesbeitrag 2026 - 2/2";DE11 2222 3333 4444 5555 66;BEISDEFFXXX;-1.980,00;;;',
].join('\r\n');
const CSV_SOLL_HABEN = '﻿' + [
  'Buchungsdatum,Valuta,Buchungstext,Auftraggeber / Empfänger,Verwendungszweck,Soll,Haben',
  '"02.05.2026","02.05.2026","Überweisung","Hans Hausmeister","Rechnung 7","-45,00",""',
  '"03.05.2026","03.05.2026","Gutschrift","Jürgen Mühlstein","Spende Hausfest","","50,00"',
].join('\n');
{
  const a = Kontoauszug.csvDatei(win1252(CSV_POSTBANK), 'Umsaetze Mai.csv');
  // die Datei listet die neueste Buchung zuerst – im Kassenbuch steht die älteste oben, am selben Tag in Buchungsfolge
  gleich('CSV (Windows-1252): älteste zuerst, Beträge, Umlaute, Mandat', a.buchungen.map((b) => [b.datum.getDate(), b.cent, b.gegenseite, b.mandat]),
    [[12, -198000, 'Beispielbund e. V.', ''], [12, -999, 'Webhoster GmbH', 'WEB-123'], [20, 6000, 'Günter Weiß', '']]);
  gleich('CSV: Zweck mit Semikolon in Anführungszeichen, Konto aus dem Kopf', [a.buchungen[2].zweck, a.iban, a.bezeichnung], ['AH Beitrag 2026; Rest', 'DE00123456789012345678', 'Umsaetze Mai']);
  const b = Kontoauszug.csvDatei(new Uint8Array(Buffer.from(CSV_SOLL_HABEN, 'utf8')), 'export.csv');
  gleich('CSV (UTF-8, Komma, Soll/Haben)', b.buchungen.map((x) => [x.cent, x.gegenseite, x.vorgang]), [[-4500, 'Hans Hausmeister', 'Überweisung'], [5000, 'Jürgen Mühlstein', 'Gutschrift']]);
  wirft('CSV ohne Kopfzeile', () => Kontoauszug.csvDatei(new Uint8Array(Buffer.from('a;b;c\n1;2;3')), 'x.csv'), /keine Kopfzeile/);
  gleich('Beträge', ['1.234,56', '-1.234,56 €', '1234.5', '12,3', '1.000', '7,50-', 'abc', 42.1].map(Kontoauszug.cent), [123456, -123456, 123450, 1230, 100000, -750, null, 4210]);

  // überlappende Exporte: nichts doppelt
  aktiv = tabelle();
  ordner = [
    datei('csv-1', 'Umsaetze Mai.csv', win1252(CSV_POSTBANK), 'text/csv'),
    datei('csv-2', 'export.csv', new Uint8Array(Buffer.from(CSV_SOLL_HABEN, 'utf8')), 'text/csv'),
    // späterer Export, der den Mai noch einmal enthält – die neueste Buchung steht oben
    datei('csv-3', 'Umsaetze Mai bis Juni.csv', win1252(CSV_POSTBANK.replace(/(Kundenreferenz\r\n)/, '$102.06.2026;02.06.2026;Gutschrift;Anton Adler;AH Beitrag 2026;DE77;BEISDEFFXXX;120,00;;;\r\n')), 'text/csv'),
    datei('csv-leer', 'leer.csv', new Uint8Array(Buffer.from('Buchungstag;Betrag\n')), 'text/csv'),
  ];
  const r = Kontoauszug.einlesen(aktiv, gs.AUSZUG_EINSTELLUNGEN, Kontoauszug.dateienImOrdner('ORDNER'), new Date(2026, 5, 3));
  gleich('CSV einlesen: überlappende Dateien ohne Doppelte', [r.auszuege, r.neu, r.fehler, zeilenKb().length], [3, 6, 1, 6]);
  gleich('CSV: leere Datei', prot().find((x) => x[1] === 'csv-leer')[11], 'Fehler: keine Buchungen gefunden');
  const kat = Object.fromEntries(zeilenKb().map((x) => [x.Gegenseite, x.Kategorie]));
  gleich('CSV: Kategorien nach Regeln, Unbekanntes bleibt leer', kat,
    { 'Hans Hausmeister': '', 'Jürgen Mühlstein': 'Spenden', 'Beispielbund e. V.': '', 'Webhoster GmbH': '', 'Günter Weiß': 'Mitgliedsbeiträge', 'Anton Adler': 'Mitgliedsbeiträge' });
}

// ── Umsätze und Kontoauszug im Kassenbuch (V27): überlappend, Namen anders geschrieben – nichts doppelt ────────────
{
  aktiv = tabelle();
  const tagNr = (b) => Number(b.tag.slice(0, 2));
  const status = (id) => prot().find((x) => x[1] === id)[11];
  // November als Kontoauszug; im Dezember erst die Umsätze bis zum 9., dann bis zum 18. – beide ab dem Monatsersten
  const nov = auszugBauen({ nummer: '11', von: '01.11.2026', bis: '30.11.2026', altPer: '31.10.2026', alt: ALT_DEZ - 5000, iban: KONTO, anlage: false,
    buchungen: [{ tag: '15.11.', jahr: 2026, zeilen: ['SEPA Überweisung von', 'Fritz Falk', 'Verwendungszweck/ Kundenreferenz', 'Spende'], cent: 5000 }] });
  const bis9 = DEZ.filter((b) => tagNr(b) <= 9);
  ordner = [
    datei('pdf-11', 'Kontoauszug 2026-11.pdf', nov),
    datei('ums-1', 'Umsaetze bis 09.12.pdf', umsaetze({ bis: '09.12.2026', erstellt: '09.12.2026', um: '12:00', buchungen: bis9 })),
    datei('ums-2', 'Umsaetze bis 18.12.pdf', umsaetze()),
  ];
  let r = gs.kontoauszuegeEinlesen(); // mit dem Auffrischen der Finanzübersicht
  gleich('Umsätze bis zum 9. und bis zum 18.: jede Buchung einmal, keine Lücke', [r.auszuege, r.neu, r.fehler, r.luecken, zeilenKb().length], [3, 1 + DEZ.length, 0, 0, 1 + DEZ.length]);
  gleich('… die zweite Liste: die ersten standen schon im Kassenbuch', status('ums-2'), `eingelesen – ${bis9.length} standen schon im Kassenbuch`);
  gleich('… Protokoll: Zeitraum und Kontostand der Liste', prot().find((x) => x[1] === 'ums-2').slice(4, 9).map((v) => (v instanceof Date ? v.getDate() : v)),
    ['Umsätze 18.12.2026 09:41', 1, 18, ALT_DEZ / 100, NEU_DEZ / 100]);
  gleich('… im Kassenbuch als „Auszug“ die Bezeichnung der Liste', zeilenKb().filter((x) => x.Auszug === 'Umsätze 18.12.2026 09:41').length, DEZ.length - bis9.length);
  gleich('… Rücklastschrift → Mitgliedsbeiträge', zeilenKb().find((x) => x.Gegenseite === 'Nagel, Kurt').Kategorie, 'Mitgliedsbeiträge');
  gleich('… Finanzübersicht: Stand am Tag der Liste', standAhv()[1], '2026-12-18');

  // von Hand eingetragen (ohne Kennung) – zählt nicht für den zweiten Abgleich
  kb().werte.push([new Date(2026, 11, 20, 12), '', 'Bareinzahlung', 'Gregor Gans', 'Spende bar', 50, 'Spenden', '', '', '']);
  // der Kontoauszug für Dezember: vom letzten Tag des Vormonats, Namen „Nachname, Vorname“, dazu Neues
  const amtlich = (b) => ({ tag: b.tag.slice(0, 6), jahr: 2026, cent: b.cent,
    zeilen: [b.vorgang || (b.cent < 0 ? 'SEPA Überweisung an' : 'SEPA Überweisung von'), b.name, 'Verwendungszweck/ Kundenreferenz', b.zweck] });
  const umgedreht = (n) => (n.includes(',') ? n : n.split(' ').reverse().join(', '));
  const neue = [U('14.12.2026', -10000, 'Dankwart Dachs', 'Rechnung 2026-04'), U('20.12.2026', 5000, 'Gregor Gans', 'Spende'), U('22.12.2026', 2500, 'Fritz Falk', 'Spende')];
  const dezAuszug = [...DEZ, ...neue].map((b, i) => [b, i]).sort((x, y) => tagNr(x[0]) - tagNr(y[0]) || x[1] - y[1]).map(([b]) => amtlich({ ...b, name: umgedreht(b.name) }));
  ordner.push(datei('pdf-12', 'Kontoauszug 2026-12.pdf', auszugBauen({ nummer: '12', von: '30.11.2026', bis: '31.12.2026', altPer: '30.11.2026', alt: ALT_DEZ, iban: KONTO,
    anlage: false, buchungen: dezAuszug })));
  r = Kontoauszug.einlesen(aktiv, gs.AUSZUG_EINSTELLUNGEN, Kontoauszug.dateienImOrdner('ORDNER'), new Date(2027, 0, 2));
  gleich('Kontoauszug Dezember: dieselben Buchungen (Namen anders geschrieben) nicht doppelt, nur das Neue', [r.auszuege, r.neu, r.luecken, zeilenKb().length],
    [1, neue.length, 0, 1 + DEZ.length + 1 + neue.length]);
  gleich('… Protokoll', status('pdf-12'), `eingelesen – ${DEZ.length} standen schon im Kassenbuch`);
  gleich('… viermal derselbe Betrag am selben Tag: drei standen da, einer ist neu', zeilenKb().filter((x) => /Dachs/.test(x.Gegenseite)).length, 4);
  gleich('… von Hand Eingetragenes zählt nicht: die Gutschrift am selben Tag mit demselben Betrag ist neu',
    zeilenKb().filter((x) => /Gans/.test(x.Gegenseite)).map((x) => [x.Vorgang, x.Kennung ? 'mit Kennung' : '']), [['Bareinzahlung', ''], ['SEPA Überweisung von', 'mit Kennung']]);

  // Umsätze mitten aus dem Monat (frei gewählter Zeitraum): alles schon da, keine falsche Lücke
  const ab5 = [...DEZ, ...neue].filter((b) => tagNr(b) >= 5).map((b, i) => [b, i]).sort((x, y) => tagNr(x[0]) - tagNr(y[0]) || x[1] - y[1]).map(([b]) => b);
  ordner.push(datei('ums-3', 'Umsaetze ab 05.12.pdf', umsaetze({ von: '05.12.2026', bis: '22.12.2026', erstellt: '23.12.2026', alt: ALT_DEZ - 12450, buchungen: ab5 })));
  r = Kontoauszug.einlesen(aktiv, gs.AUSZUG_EINSTELLUNGEN, Kontoauszug.dateienImOrdner('ORDNER'), new Date(2027, 0, 3));
  gleich('Umsätze vom 5. bis 22.: nichts neu, keine Lücke gemeldet', [r.auszuege, r.neu, r.luecken, status('ums-3')], [1, 0, 0, 'eingelesen – alle standen schon im Kassenbuch']);
}

// ── Finanzübersicht: Stand nur aus eingelesenen Auszügen ──────────────────────────────────────────────────────────
{
  aktiv = tabelle({
    Kassenbuch: blatt([['Datum', 'Kategorie', 'Betrag'], ['02.03.2026', 'A', 10]]),
    'Kontoauszüge': blatt([['Datei', 'Datei-ID', 'Eingelesen', 'Konto', 'Auszug', 'Von', 'Bis', 'Alter Saldo', 'Neuer Saldo', 'Buchungen', 'Neu im Kassenbuch', 'Status'],
      ['x.pdf', 'x', '', '', '', '', new Date(2026, 4, 31, 12), '', '', '', '', 'Fehler: Summe stimmt nicht']]),
  });
  uebersicht = tabelle();
  gs.EINSTELLUNGEN.anfangsbestand = 0;
  const heute = new Date();
  gs.aktualisieren();
  gleich('Stand ohne eingelesenen Auszug: heute', uebersicht.blaetter.Stand.werte[1][1],
    `${heute.getFullYear()}-${String(heute.getMonth() + 1).padStart(2, '0')}-${String(heute.getDate()).padStart(2, '0')}`);
  aktiv.blaetter['Kontoauszüge'].werte.push(['y.pdf', 'y', '', '', '', '', new Date(2026, 3, 30, 12), '', '', '', '', 'eingelesen']);
  gs.aktualisieren();
  gleich('Stand mit eingelesenem Auszug: Ende des Auszugs', uebersicht.blaetter.Stand.werte[1][1], '2026-04-30');
}

console.log(`Kontoauszüge (PdfText.gs, Kontoauszuege.gs): ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
