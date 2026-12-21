// Baut PDF-Dateien für tests/kontoauszuege.test.mjs – frei erfundene Inhalte, aber im Aufbau echter PDF-Programme:
// Schriften als Type0/Identity-H mit ToUnicode und Breiten (so setzt die Postbank ihre Auszüge) oder als einfache Schrift
// (WinAnsi); Wörter einzeln gesetzt und in Stücken (Unterschneidung), ganze Zeilen oder TJ mit Abständen; gedrehter Text;
// Inhalte gepackt, ungepackt oder als ASCIIHex; Objekte in Objekt-Strömen, Längen als Verweis, Formulare (Form-XObjects).
import { deflateSync } from 'node:zlib';

/** Breiten ungefähr wie Helvetica (1/1000 der Schriftgröße) */
export function breite(z) {
  if (z === ' ') return 278;
  if (/[0-9]/.test(z)) return 556;
  if (/[.,:;/]/.test(z)) return 278;
  if (z === '-') return 333;
  if (z === '+') return 584;
  if (/[il]/.test(z)) return 222;
  if (/[fjtrI]/.test(z)) return 278;
  if (/[mwMW]/.test(z)) return 833;
  if (/[A-ZÄÖÜ]/.test(z)) return 667;
  return 556;
}
export const textBreite = (t, groesse) => ([...t].reduce((s, z) => s + breite(z), 0) * groesse) / 1000;
const zahl = (n) => String(Math.round(n * 1000) / 1000);
const WIN = { '€': 0x80, '‚': 0x82, '„': 0x84, '–': 0x96, '—': 0x97, '’': 0x92, '“': 0x93, '”': 0x94 };
const winCode = (z) => (WIN[z] != null ? WIN[z] : z.charCodeAt(0));

/**
 * seiten: [{ texte: [{ x, y (Grundlinie von oben), text, groesse, fett, gedreht, art: 'woerter' | 'zeile' | 'tj', teilen }] }]
 * Optionen: schrift 'type0' | 'einfach', packen, hex, objektStrom, laengeVerweis, formular, verschluesselt
 */
export function pdfBauen(seiten, o = {}) {
  const typ0 = (o.schrift || 'type0') === 'type0';
  const H = 841.89;
  const codes = new Map();
  for (const z of '0123456789abc') codes.set(z, codes.size + 3); // Ziffern und a–c in Folge: als bfrange
  const code = (z) => {
    if (!codes.has(z)) codes.set(z, codes.size + 3);
    return codes.get(z);
  };
  const hex = (t) => [...t].map((z) => (typ0 ? code(z).toString(16).padStart(4, '0') : winCode(z).toString(16).padStart(2, '0'))).join('');

  const inhalt = (s) => {
    let c = '';
    const stueck = (f, g, x, y, t) => {
      c += `BT /${f} ${g} Tf 1 0 0 1 ${zahl(x)} ${zahl(y)} Tm <${hex(t)}> Tj ET\n`;
    };
    for (const t of s.texte) {
      const g = t.groesse || 9;
      const f = t.fett ? 'F1' : 'F0';
      const y = H - t.y;
      if (t.gedreht) {
        c += `BT /F0 ${g} Tf 0 1 -1 0 ${zahl(t.x)} ${zahl(y)} Tm <${hex(t.text)}> Tj ET\n`;
        continue;
      }
      const art = t.art || 'woerter';
      if (art === 'zeile') stueck(f, g, t.x, y, t.text);
      else if (art === 'tj') {
        // Zeichen einzeln mit kleiner Unterschneidung (12/1000), Leerzeichen als Abstand (-278) statt als Zeichen
        const teile = [];
        for (const z of t.text) teile.push(z === ' ' ? String(-breite(' ')) : `<${hex(z)}> 12`);
        c += `BT /${f} ${g} Tf ${zahl(t.x)} ${zahl(y)} Td [${teile.join(' ')}] TJ ET\n`;
      } else {
        // wie die Postbank: jedes Wort für sich, dazwischen ein Leerzeichen in Größe 1; manche Wörter in zwei Stücken
        let x = t.x;
        t.text.split(' ').forEach((w, i) => {
          if (i) {
            stueck('F2', 1, x, y, ' ');
            x += textBreite(' ', g);
          }
          if (w.length > 3 && t.teilen !== false) {
            stueck(f, g, x, y, w[0]);
            stueck(f, g, x + textBreite(w[0], g) - 0.4, y, w.slice(1)); // Unterschneidung: 0,4 Punkt näher
            x -= 0.4;
          } else stueck(f, g, x, y, w);
          x += textBreite(w, g);
        });
      }
    }
    return c;
  };
  const inhalte = seiten.map(inhalt);

  // Objekte
  const objekte = []; // [nr, text | { dict, daten }]
  let naechste = 1;
  const neu = () => naechste++;
  const katalog = neu();
  const seitenNr = neu();
  const strom = (dict, daten) => ({ dict, daten });
  const packen = (text) => {
    let daten = Buffer.from(text, 'latin1');
    const filter = [];
    if (o.packen !== false) {
      daten = deflateSync(daten);
      filter.unshift('/FlateDecode');
    }
    if (o.hex) {
      daten = Buffer.from(`${daten.toString('hex')}>`, 'latin1');
      filter.unshift('/ASCIIHexDecode');
    }
    return { daten, filter: filter.length ? `/Filter [${filter.join(' ')}]` : '' };
  };

  const schrift = (name, leer) => {
    const nr = neu();
    if (typ0) {
      const nach = neu();
      const uni = neu();
      const liste = [...codes.entries()].sort((p, q) => p[1] - q[1]);
      const w = liste.map(([z]) => (leer ? 500 : breite(z))).join(' ');
      objekte.push([nr, `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${nach} 0 R] /ToUnicode ${uni} 0 R >>`]);
      objekte.push([nach, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 /W [3 [${w}]] /CIDToGIDMap /Identity >>`]);
      const h4 = (n) => `<${n.toString(16).padStart(4, '0')}>`;
      const u4 = (z) => `<${z.charCodeAt(0).toString(16).padStart(4, '0')}>`;
      const ziffern = liste.slice(0, 10);
      const abc = liste.slice(10, 13);
      const rest = liste.slice(13);
      let cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
        '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
      cmap += `2 beginbfrange\n${h4(ziffern[0][1])} ${h4(ziffern[9][1])} ${u4('0')}\n${h4(abc[0][1])} ${h4(abc[2][1])} [${abc.map(([z]) => u4(z)).join(' ')}]\nendbfrange\n`;
      for (let i = 0; i < rest.length; i += 100) {
        const teil = rest.slice(i, i + 100);
        cmap += `${teil.length} beginbfchar\n${teil.map(([z, c]) => `${h4(c)} ${u4(z)}`).join('\n')}\nendbfchar\n`;
      }
      cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
      const p = packen(cmap);
      objekte.push([uni, strom(`<< ${p.filter} /Length ${p.daten.length} >>`, p.daten)]);
    } else {
      const w = [];
      for (let c = 32; c <= 255; c++) {
        const z = Object.keys(WIN).find((k) => WIN[k] === c) || String.fromCharCode(c);
        w.push(leer ? 500 : breite(z));
      }
      objekte.push([nr, `<< /Type /Font /Subtype /TrueType /BaseFont /${name} /FirstChar 32 /LastChar 255 /Widths [${w.join(' ')}] /Encoding /WinAnsiEncoding >>`]);
    }
    return nr;
  };
  // die Inhalte stehen schon (oben): so kennen die Schriften alle vergebenen Codes
  const f0 = schrift('BeispielSans');
  const f1 = schrift('BeispielSans-Fett');
  const f2 = schrift('Leerzeichen', true);
  const fonts = `/Font << /F0 ${f0} 0 R /F1 ${f1} 0 R /F2 ${f2} 0 R >>`;

  const kinder = [];
  seiten.forEach((s, i) => {
    const seite = neu();
    const inh = neu();
    kinder.push(`${seite} 0 R`);
    const p = packen(inhalte[i]);
    const laenge = o.laengeVerweis ? neu() : null;
    if (o.formular) {
      const form = neu();
      objekte.push([seite, `<< /Type /Page /Parent ${seitenNr} 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /X0 ${form} 0 R >> >> /Contents ${inh} 0 R >>`]);
      const q = packen('q 1 0 0 1 0 0 cm /X0 Do Q\n');
      objekte.push([inh, strom(`<< ${q.filter} /Length ${q.daten.length} >>`, q.daten)]);
      objekte.push([form, strom(`<< /Type /XObject /Subtype /Form /BBox [0 0 595.28 841.89] /Resources << ${fonts} >> ${p.filter} /Length ${p.daten.length} >>`, p.daten)]);
    } else {
      objekte.push([seite, `<< /Type /Page /Parent ${seitenNr} 0 R /MediaBox [0 0 595.28 841.89] /Resources << ${fonts} >> /Contents ${inh} 0 R >>`]);
      objekte.push([inh, strom(`<< ${p.filter} /Length ${laenge ? `${laenge} 0 R` : p.daten.length} >>`, p.daten)]);
      if (laenge) objekte.push([laenge, String(p.daten.length)]);
    }
  });
  const wurzel = [[katalog, `<< /Type /Catalog /Pages ${seitenNr} 0 R >>`], [seitenNr, `<< /Type /Pages /Kids [${kinder.join(' ')}] /Count ${kinder.length} >>`]];
  if (o.objektStrom) {
    const nr = neu();
    let kopf = '';
    let koerper = '';
    for (const [n, t] of wurzel) {
      kopf += `${n} ${koerper.length} `;
      koerper += `${t}\n`;
    }
    const p = packen(kopf + koerper);
    objekte.push([nr, strom(`<< /Type /ObjStm /N ${wurzel.length} /First ${kopf.length} ${p.filter} /Length ${p.daten.length} >>`, p.daten)]);
  } else objekte.unshift(...wurzel);

  // Datei mit Querverweisen
  const teile = [Buffer.from('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let laenge = teile[0].length;
  const versatz = {};
  for (const [n, t] of objekte.sort((p, q) => p[0] - q[0])) {
    versatz[n] = laenge;
    const b = typeof t === 'string'
      ? Buffer.from(`${n} 0 obj\n${t}\nendobj\n`, 'latin1')
      : Buffer.concat([Buffer.from(`${n} 0 obj\n${t.dict}\nstream\n`, 'latin1'), t.daten, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    teile.push(b);
    laenge += b.length;
  }
  let xref = `xref\n0 ${naechste}\n0000000000 65535 f \n`;
  for (let n = 1; n < naechste; n++) xref += versatz[n] != null ? `${String(versatz[n]).padStart(10, '0')} 00000 n \n` : '0000000000 00000 f \n';
  xref += `trailer\n<< /Size ${naechste} /Root ${katalog} 0 R${o.verschluesselt ? ' /Encrypt 999 0 R' : ''} >>\nstartxref\n${laenge}\n%%EOF\n`;
  teile.push(Buffer.from(xref, 'latin1'));
  return new Uint8Array(Buffer.concat(teile));
}

// ── Kontoauszug im Aufbau der Postbank (Lage der Spalten wie im Original, Inhalte erfunden) ───────────────────────
export const euroText = (c) => {
  const a = Math.abs(c);
  return `${String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${String(a % 100).padStart(2, '0')}`;
};

/**
 * a: { nummer, von, bis, altPer, alt (Cent), neu (Cent, sonst errechnet), iban, inhaber, buchungen, unten, anlage }
 * Buchung: { tag: '02.03.', valuta, jahr, zeilen: ['Vorgang', 'Gegenseite', …], cent, zusammen (Vorzeichen am Betrag), ohneJahr }
 */
export function auszugBauen(a, pdfOptionen = {}) {
  const S = { buchung: 75, valuta: 118, vorgang: 160, soll: 465, haben: 544, zeile: 12, abstand: 15.3 };
  const unten = a.unten || 770;
  const seiten = [];
  const vonTexte = [];
  const t = (s, x, y, text, opt = {}) => s.texte.push(Object.assign({ x, y, text }, opt));
  const rechts = (s, xr, y, text, opt = {}) => t(s, xr - textBreite(text, opt.groesse || 9), y, text, opt);
  const betrag = (s, xr, y, c, opt = {}) => {
    const zahlText = euroText(c);
    const vz = c < 0 ? '-' : '+';
    if (opt.zusammen) return rechts(s, xr, y, vz + zahlText, opt);
    rechts(s, xr, y, zahlText, opt);
    return t(s, xr - textBreite(zahlText, opt.groesse || 9) - textBreite(` ${vz}`, opt.groesse || 9), y, vz, opt);
  };
  const neueSeite = () => {
    const s = { texte: [] };
    seiten.push(s);
    const erste = seiten.length === 1;
    t(s, 20, 600, '0000000001 / 00000000 / 20260401', { gedreht: true, groesse: 3.3 });
    let y = 126.9;
    if (erste) {
      t(s, 400, 60, 'Beispielbank', { fett: true, groesse: 16 });
      t(s, 370, 120, 'Beispielbank Geschäftskunden', { groesse: 8 });
      t(s, 73, 150, 'An', { groesse: 10.5 });
      t(s, 73, 163, a.inhaber || 'Altherrenverband Beispiel', { groesse: 10.5 });
      t(s, 73, 176, 'Musterweg 1', { groesse: 10.5 });
      t(s, 375, 283, '31. März 2026', { groesse: 10.5 });
      t(s, 69, 326.7, `Kontoauszug vom ${a.von} bis ${a.bis}`, { fett: true, groesse: 11 });
      t(s, 69, 340.7, `Kontoinhaber: ${a.inhaber || 'Altherrenverband Beispiel'}`, { fett: true, groesse: 11 });
      y = 366.8;
    }
    for (const [x, w] of [[76, 'Auszug'], [155, 'Seite'], [189, 'von'], [223, 'IBAN']]) t(s, x, y, w, { fett: true, groesse: 8 });
    if (erste) t(s, 401, y, `Alter Saldo per ${a.altPer}`, { fett: true, groesse: 8 });
    t(s, 76, y + 13.4, a.nummer || '3');
    t(s, 155, y + 13.4, String(seiten.length));
    vonTexte.push(s.texte[s.texte.push({ x: 189, y: y + 13.4, text: '?' }) - 1]);
    t(s, 223, y + 13.4, a.iban || 'DE00 1234 5678 9012 3456 78');
    if (erste) {
      t(s, 401, y + 13.4, 'EUR', { fett: true });
      betrag(s, 544, y + 13.4, a.alt, { fett: true });
    }
    const kopf = y + 35.6;
    t(s, S.buchung, kopf, 'Buchung', { fett: true, groesse: 7.5 });
    t(s, S.valuta, kopf, 'Valuta', { fett: true, groesse: 7.5 });
    t(s, S.vorgang, kopf, 'Vorgang', { fett: true, groesse: 7.5 });
    rechts(s, S.soll, kopf, 'Soll', { fett: true, groesse: 7.5 });
    rechts(s, S.haben, kopf, 'Haben', { fett: true, groesse: 7.5 });
    return { s, y: kopf + 18.9 };
  };

  let p = neueSeite();
  for (const b of a.buchungen) {
    const zeilen = b.zeilen;
    if (!b.teilen && p.y + (zeilen.length - 1) * S.zeile > unten) p = neueSeite();
    zeilen.forEach((text, i) => {
      if (p.y > unten) p = neueSeite(); // Buchung über den Seitenrand: weiter auf der nächsten Seite
      const y = p.y;
      if (i === 0) {
        t(p.s, S.buchung, y, b.tag);
        t(p.s, S.valuta, y, b.valuta || b.tag);
        betrag(p.s, b.cent < 0 ? S.soll : S.haben, y, b.cent, { zusammen: b.zusammen });
      }
      if (i === 1 && !b.ohneJahr) {
        t(p.s, S.buchung, y, String(b.jahr || 2026));
        t(p.s, S.valuta, y, String(b.valutaJahr || b.jahr || 2026));
      }
      if (text) t(p.s, S.vorgang, y, text);
      p.y += S.zeile;
    });
    p.y += S.abstand - S.zeile;
  }
  // Abschluss: Etiketten auf leicht versetzten Grundlinien, darunter die Werte – wie im Original
  if (p.y + 40 > unten) p = neueSeite();
  const y = p.y + 9;
  const neu = a.neu != null ? a.neu : a.alt + a.buchungen.reduce((s, b) => s + b.cent, 0);
  t(p.s, 75, y, 'Filialnummer', { fett: true, groesse: 8 });
  t(p.s, 160, y, 'Kontonummer', { fett: true, groesse: 8 });
  t(p.s, 392, y + 2.1, 'Neuer Saldo', { fett: true, groesse: 8 });
  t(p.s, 75, y + 10.2, '000');
  t(p.s, 160, y + 10.2, '1234567 00');
  t(p.s, 392, y + 15.9, 'EUR', { fett: true });
  betrag(p.s, 543, y + 15.9, neu, { fett: true });
  t(p.s, 73, y + 40, 'Bitte erheben Sie Einwendungen gegen einzelne Buchungen unverzüglich.', { groesse: 7 });
  t(p.s, 73, y + 49, 'Rechnungsabschluss: Zinsen 0,00 und Entgelte 12,40 EUR siehe Anlage.', { groesse: 7 });
  if (a.anlage !== false) {
    const s = { texte: [] };
    seiten.push(s);
    t(s, 73, 80, 'Anlage zum Kontoauszug', { fett: true });
    t(s, 73, 100, 'Rücklastschrift vom 30.03.2026');
    t(s, 73, 112, 'Betrag: 124,50 EUR');
    t(s, 400, 112, '- 124,50');
    t(s, 73, 124, 'Mandat: AHV-0007');
  }
  for (const v of vonTexte) v.text = String(seiten.length);
  return pdfBauen(seiten, pdfOptionen);
}

// ── Umsätze aus dem Online-Banking (V27) im Aufbau der Postbank – Lage der Spalten wie im Original, Inhalte erfunden ──
/**
 * u: { von, bis, erstellt ('TT.MM.JJJJ'), um ('HH:MM'), alt (Cent), neu (Cent, sonst errechnet), iban, aufsteigend, unten,
 *      buchungen (älteste zuerst): [{ tag: 'TT.MM.JJJJ', wert, vorgang, cent, name, zweck, zweck2, mandat, referenz, teilen }] }
 * Wie im Original: neueste Buchung zuerst, Soll mit Minus, Haben ohne Vorzeichen, dahinter „EUR“; darunter die Angaben mit
 * rechtsbündigem Etikett (auch IBAN und Kundenreferenz der Gegenseite); Kopf und Fuß auf jeder Seite, am Ende ein Hinweis.
 */
export function umsaetzeBauen(u, pdfOptionen = {}) {
  const S = { buchung: 71, wert: 117, umsatz: 167, soll: 397, haben: 485, waehrung: 499, etikett: 164, zeile: 14.2, abstand: 25.6 };
  const g = 8;
  const unten = u.unten || 770;
  const neu = u.neu != null ? u.neu : u.alt + u.buchungen.reduce((s, b) => s + b.cent, 0);
  const seiten = [];
  const t = (s, x, y, text, opt = {}) => s.texte.push(Object.assign({ x, y, text, groesse: g }, opt));
  const rechts = (s, xr, y, text, opt = {}) => t(s, xr - textBreite(text, opt.groesse || g), y, text, opt);
  const betragText = (c) => `${c < 0 ? '-' : ''}${euroText(c)}`;
  const neueSeite = () => {
    const s = { texte: [] };
    seiten.push(s);
    const erste = seiten.length === 1;
    t(s, 20, 600, 'XX00TEST BEISPIEL 20260101 0000', { gedreht: true, groesse: 3.3 });
    t(s, 71, erste ? 161 : 100, 'Kundennummer: 000 0000000', { fett: true });
    t(s, 71, erste ? 238 : 129, 'Gebuchte Umsätze: Beispielbank Geschäftskonto 00', { fett: true, groesse: erste ? 11 : 9 });
    if (erste) {
      t(s, 77, 272, 'Zeitraum', { fett: true });
      t(s, 235, 272, `von ${u.von} bis ${u.bis} (nach Buchungstag ${u.aufsteigend ? 'aufsteigend' : 'absteigend'})`);
      t(s, 77, 287, 'Konto (IBAN)', { fett: true });
      t(s, 235, 287, u.iban || 'DE00 1234 5678 9012 3456 78');
      [[u.von, u.alt], [u.bis, neu]].forEach(([tag, c], i) => {
        t(s, 77, 301 + 15 * i, 'Kontostand', { fett: true });
        t(s, 130, 301 + 15 * i, tag, { fett: true });
        t(s, 235, 301 + 15 * i, `${betragText(c)} EUR`);
      });
    }
    const kopf = erste ? 352 : 154;
    t(s, S.buchung, kopf, 'Buchung', { fett: true });
    t(s, 113, kopf, 'Wertstellung', { fett: true });
    t(s, S.umsatz, kopf, 'Umsatz', { fett: true });
    rechts(s, S.soll, kopf, 'Soll', { fett: true });
    rechts(s, S.haben, kopf, 'Haben', { fett: true });
    rechts(s, 525, kopf, 'Währung', { fett: true });
    return { s, y: kopf + 20 };
  };

  let p = neueSeite();
  for (const b of u.aufsteigend ? u.buchungen : [...u.buchungen].reverse()) {
    const angaben = [['Verwendungszweck', b.zweck], ...(b.zweck2 ? [['', b.zweck2]] : []), ['Begünstigter/Auftraggeber', b.name],
      ['IBAN', b.iban || 'DE00111122223333444455'], ['Kundenreferenz', b.referenz || 'NOTPROVIDED'], ...(b.mandat ? [['Mandatsreferenz', b.mandat]] : [])];
    if (!b.teilen && p.y + angaben.length * S.zeile > unten) p = neueSeite();
    t(p.s, S.buchung, p.y, b.tag);
    t(p.s, S.wert, p.y, b.wert || b.tag);
    t(p.s, S.umsatz, p.y, b.vorgang || (b.cent < 0 ? 'SEPA Überweisung' : 'SEPA Gutschrift'));
    rechts(p.s, b.cent < 0 ? S.soll : S.haben, p.y, betragText(b.cent));
    t(p.s, S.waehrung, p.y, 'EUR');
    p.y += S.zeile;
    for (const [etikett, wert] of angaben) {
      if (p.y > unten) p = neueSeite(); // Angaben über den Seitenrand: weiter auf der nächsten Seite
      if (etikett) rechts(p.s, S.etikett, p.y, etikett, { fett: true });
      if (wert) t(p.s, S.umsatz, p.y, wert);
      p.y += S.zeile;
    }
    p.y += S.abstand - S.zeile;
  }
  if (p.y + 40 > unten) p = neueSeite();
  t(p.s, 71, p.y + 14, 'Hinweis:', { fett: true });
  t(p.s, 71, p.y + 28, 'Bitte beachten Sie, dass vorgemerkte und noch nicht gebuchte Umsätze kein Bestandteil dieser Übersicht sind.');
  seiten.forEach((s, i) => {
    if (u.erstellt) t(s, 71, 805, `Erstellt am ${u.erstellt} um ${u.um || '08:15'} Uhr.`);
    t(s, 478, 805, `Seite ${i + 1} von ${seiten.length}`);
  });
  return pdfBauen(seiten, pdfOptionen);
}
