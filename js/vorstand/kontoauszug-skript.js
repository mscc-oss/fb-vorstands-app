// Kontoauszug lesen – Abschrift von apps-script/PdfText.gs und apps-script/Kontoauszuege.gs (V24, V25).
// Erzeugt von tools/kontoauszug_modul.py – nicht von Hand ändern: Änderungen in den Skriptdateien machen, dann das
// Werkzeug ausführen. Die App braucht davon nur PdfText und Kontoauszug.postbankPdf (js/vorstand/kontoauszug.js); was
// Google Tabellen und Drive braucht, ruft sie nie auf.

// ─── apps-script/PdfText.gs ────────────────────────────────────────────────────────────────────────────────────────

/**
 * Text aus PDF-Dateien – für Kontoauszuege.gs (V24 in docs/ENTSCHEIDUNGEN.md)
 * ==========================================================================
 * Liest die Wörter jeder Seite samt Lage, ohne fremde Bibliotheken und ohne etwas nachzuladen: Objekte (auch in
 * Objekt-Strömen), Entpacken (FlateDecode, ASCIIHex, ASCII85), Schriften (ToUnicode, Identity-H, einfache Kodierungen,
 * Breiten) und die Textbefehle der Seiten samt Formularen (Form-XObjects).
 * Verschlüsselte Dateien liest es nicht (verständliche Fehlermeldung); Scans ohne Textebene liefern keine Wörter.
 * Gehört als eigene Skriptdatei „PdfText“ ins selbe Apps-Script-Projekt wie Kontoauszuege.gs.
 * Getestet: tests/kontoauszuege.test.mjs (Entpacken gegen zlib, erfundene Auszüge)
 *
 *   PdfText.seiten(bytes)  → [{ breite, hoehe, woerter: [{ text, x, x2, y, groesse, gedreht }] }]
 *                            x und x2: Anfang und Ende in Punkt von links, y: Grundlinie in Punkt von oben
 *   PdfText.zeilen(seite)  → [{ y, woerter, text }] von oben nach unten, Wörter von links nach rechts
 */
const PdfText = (() => {
  // ── Bytes ───────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Apps Script liefert getBytes() als Zahlen von -128 bis 127 */
  const bytesAus = (b) => (b instanceof Uint8Array ? b : Uint8Array.from(b, (x) => x & 255));

  /** Bytes als Zeichenkette mit einem Zeichen je Byte – so stimmen Stellen in Text und Bytes überein */
  function binaer(b, von = 0, bis = b.length) {
    let s = '';
    for (let i = von; i < bis; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, Math.min(i + 8192, bis)));
    return s;
  }

  const WIN_ANSI_80 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
  /** Windows-1252 (WinAnsi): wie Latin-1, nur 0x80–0x9F anders */
  const winAnsi = (c) => (c >= 0x80 && c <= 0x9f ? WIN_ANSI_80[c - 0x80] : String.fromCharCode(c));
  const MAC_ROMAN = { 0x80: 'Ä', 0x85: 'Ö', 0x86: 'Ü', 0x8a: 'ä', 0x9a: 'ö', 0x9f: 'ü', 0xa7: 'ß', 0xdb: '€', 0x8e: 'é', 0x88: 'à' };

  // ── Entpacken (RFC 1950/1951), wie zlib ─────────────────────────────────────────────────────────────────────────
  const LBASIS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASIS = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073,
    4097, 6145, 8193, 12289, 16385, 24577];
  const DEXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const REIHE = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  let festeCodes = null;

  /** Kanonischer Huffman-Code aus den Codelängen: Anzahl je Länge und Symbole der Reihe nach */
  function huffman(laengen, n) {
    const anzahl = new Int16Array(16);
    const symbol = new Int16Array(n);
    const start = new Int16Array(16);
    for (let s = 0; s < n; s++) anzahl[laengen[s]]++;
    anzahl[0] = 0;
    for (let l = 1; l < 15; l++) start[l + 1] = start[l] + anzahl[l];
    for (let s = 0; s < n; s++) if (laengen[s]) symbol[start[laengen[s]]++] = s;
    return { anzahl, symbol };
  }

  /** zlib- oder rohe Deflate-Daten entpacken */
  function entpacken(roh) {
    const d = bytesAus(roh);
    let pos = d.length > 1 && (d[0] & 0x0f) === 8 && ((d[0] << 8) | d[1]) % 31 === 0 ? 2 : 0;
    let puffer = 0;
    let bits = 0;
    let aus = new Uint8Array(Math.max(1024, d.length * 4));
    let n = 0;
    const kaputt = () => new Error('PDF: gepackte Daten sind beschädigt');
    const platz = (k) => {
      if (n + k <= aus.length) return;
      const neu = new Uint8Array(Math.max(aus.length * 2, n + k));
      neu.set(aus.subarray(0, n));
      aus = neu;
    };
    const lies = (k) => {
      while (bits < k) {
        if (pos >= d.length) throw kaputt();
        puffer |= d[pos++] << bits;
        bits += 8;
      }
      const v = puffer & ((1 << k) - 1);
      puffer >>>= k;
      bits -= k;
      return v;
    };
    const symbol = (h) => {
      let code = 0;
      let erstes = 0;
      let index = 0;
      for (let l = 1; l < 16; l++) {
        code |= lies(1);
        const a = h.anzahl[l];
        if (code - a < erstes) return h.symbol[index + (code - erstes)];
        index += a;
        erstes = (erstes + a) << 1;
        code <<= 1;
      }
      throw kaputt();
    };
    const block = (lc, dc) => {
      for (;;) {
        let s = symbol(lc);
        if (s < 256) {
          platz(1);
          aus[n++] = s;
        } else if (s === 256) return;
        else {
          s -= 257;
          if (s >= 29) throw kaputt();
          const laenge = LBASIS[s] + lies(LEXTRA[s]);
          const ds = symbol(dc);
          if (ds >= 30) throw kaputt();
          const abstand = DBASIS[ds] + lies(DEXTRA[ds]);
          if (abstand > n) throw kaputt();
          platz(laenge);
          for (let i = 0; i < laenge; i++, n++) aus[n] = aus[n - abstand];
        }
      }
    };
    let letzter = 0;
    do {
      letzter = lies(1);
      const art = lies(2);
      if (art === 0) {
        puffer = 0;
        bits = 0;
        if (pos + 4 > d.length) throw kaputt();
        const laenge = d[pos] | (d[pos + 1] << 8);
        pos += 4;
        if (pos + laenge > d.length) throw kaputt();
        platz(laenge);
        aus.set(d.subarray(pos, pos + laenge), n);
        n += laenge;
        pos += laenge;
      } else if (art === 1) {
        if (!festeCodes) {
          const l = new Uint8Array(288);
          l.fill(8, 0, 144);
          l.fill(9, 144, 256);
          l.fill(7, 256, 280);
          l.fill(8, 280, 288);
          festeCodes = [huffman(l, 288), huffman(new Uint8Array(30).fill(5), 30)];
        }
        block(festeCodes[0], festeCodes[1]);
      } else if (art === 2) {
        const nl = lies(5) + 257;
        const nd = lies(5) + 1;
        const nc = lies(4) + 4;
        const cl = new Uint8Array(19);
        for (let i = 0; i < nc; i++) cl[REIHE[i]] = lies(3);
        const codelaengen = huffman(cl, 19);
        const l = new Uint8Array(nl + nd);
        for (let i = 0; i < nl + nd;) {
          const s = symbol(codelaengen);
          if (s < 16) l[i++] = s;
          else {
            let wert = 0;
            let mal = 0;
            if (s === 16) {
              if (!i) throw kaputt();
              wert = l[i - 1];
              mal = 3 + lies(2);
            } else if (s === 17) mal = 3 + lies(3);
            else mal = 11 + lies(7);
            if (i + mal > nl + nd) throw kaputt();
            while (mal--) l[i++] = wert;
          }
        }
        block(huffman(l.subarray(0, nl), nl), huffman(l.subarray(nl), nd));
      } else throw kaputt();
    } while (!letzter);
    return aus.subarray(0, n);
  }

  function asciiHex(b) {
    const h = binaer(b).replace(/>[\s\S]*$/, '').replace(/[^0-9A-Fa-f]/g, '');
    const aus = new Uint8Array(Math.ceil(h.length / 2));
    for (let i = 0; i < aus.length; i++) aus[i] = parseInt((h.substr(i * 2, 2) + '0').slice(0, 2), 16);
    return aus;
  }

  function ascii85(b) {
    const s = binaer(b).replace(/^\s*<~/, '').replace(/~>[\s\S]*$/, '').replace(/\s/g, '');
    const aus = [];
    let gruppe = [];
    const vier = (g) => {
      let n = 0;
      for (const x of g) n = n * 85 + x;
      return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    };
    for (const c of s) {
      if (c === 'z' && !gruppe.length) {
        aus.push(0, 0, 0, 0);
        continue;
      }
      gruppe.push(c.charCodeAt(0) - 33);
      if (gruppe.length === 5) {
        aus.push(...vier(gruppe));
        gruppe = [];
      }
    }
    if (gruppe.length > 1) {
      const k = gruppe.length;
      while (gruppe.length < 5) gruppe.push(84);
      aus.push(...vier(gruppe).slice(0, k - 1));
    }
    return Uint8Array.from(aus);
  }

  // ── PDF-Syntax ──────────────────────────────────────────────────────────────────────────────────────────────────
  class Name { constructor(v) { this.v = v; } }
  class Str { constructor(v) { this.v = v; } }
  class Ref { constructor(n, g) { this.n = n; this.g = g; } }
  class Op { constructor(v) { this.v = v; } }

  const istWeiss = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
  const istTrenner = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 ||
    c === 47 || c === 37;
  const ZAHL = /^[+-]?(\d+\.?\d*|\.\d+)$/;
  const VERWEIS = /^[\0\t\n\f\r ]+(\d+)[\0\t\n\f\r ]+R(?![^\0\t\n\f\r /[\]<>()%])/;

  /** Liest PDF-Werte aus einer binären Zeichenkette; mitVerweisen: „12 0 R“ ist ein Verweis (nicht in Seiteninhalten) */
  class Leser {
    constructor(s, pos, mitVerweisen) {
      this.s = s;
      this.pos = pos || 0;
      this.mitVerweisen = !!mitVerweisen;
    }

    leer() {
      const s = this.s;
      for (;;) {
        const c = s.charCodeAt(this.pos);
        if (istWeiss(c)) this.pos++;
        else if (c === 37) {
          while (this.pos < s.length && s.charCodeAt(this.pos) !== 10 && s.charCodeAt(this.pos) !== 13) this.pos++;
        } else return;
      }
    }

    wert() {
      this.leer();
      const s = this.s;
      if (this.pos >= s.length) return undefined;
      const c = s.charCodeAt(this.pos);
      if (c === 47) {
        let e = this.pos + 1;
        while (e < s.length && !istWeiss(s.charCodeAt(e)) && !istTrenner(s.charCodeAt(e))) e++;
        const roh = s.slice(this.pos + 1, e);
        this.pos = e;
        return new Name(roh.indexOf('#') < 0 ? roh : roh.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
      }
      if (c === 40) return new Str(this.literal());
      if (c === 60) {
        if (s.charCodeAt(this.pos + 1) === 60) {
          this.pos += 2;
          return this.dict();
        }
        return new Str(this.hex());
      }
      if (c === 91) {
        this.pos++;
        const a = [];
        for (;;) {
          this.leer();
          if (this.pos >= s.length) return a;
          if (s.charCodeAt(this.pos) === 93) {
            this.pos++;
            return a;
          }
          a.push(this.wert());
        }
      }
      if (istTrenner(c)) {
        this.pos++;
        return new Op(s[this.pos - 1]);
      }
      let e = this.pos;
      while (e < s.length && !istWeiss(s.charCodeAt(e)) && !istTrenner(s.charCodeAt(e))) e++;
      const t = s.slice(this.pos, e);
      this.pos = e;
      if (ZAHL.test(t)) {
        if (this.mitVerweisen && /^\d+$/.test(t)) {
          const m = VERWEIS.exec(s.slice(e, e + 24));
          if (m) {
            this.pos = e + m[0].length;
            return new Ref(Number(t), Number(m[1]));
          }
        }
        return Number(t);
      }
      if (t === 'true') return true;
      if (t === 'false') return false;
      if (t === 'null') return null;
      return new Op(t);
    }

    literal() {
      const s = this.s;
      let p = this.pos + 1;
      let tiefe = 1;
      let aus = '';
      while (p < s.length) {
        const z = s[p++];
        if (z === '\\') {
          const d = s[p++];
          if (d === 'n') aus += '\n';
          else if (d === 'r') aus += '\r';
          else if (d === 't') aus += '\t';
          else if (d === 'b') aus += '\b';
          else if (d === 'f') aus += '\f';
          else if (d === '\r') {
            if (s[p] === '\n') p++;
          } else if (d >= '0' && d <= '7') {
            let o = d;
            while (o.length < 3 && s[p] >= '0' && s[p] <= '7') o += s[p++];
            aus += String.fromCharCode(parseInt(o, 8) & 255);
          } else if (d !== undefined && d !== '\n') aus += d;
        } else if (z === '(') {
          tiefe++;
          aus += z;
        } else if (z === ')') {
          if (--tiefe === 0) break;
          aus += z;
        } else aus += z;
      }
      this.pos = p;
      return aus;
    }

    hex() {
      const s = this.s;
      const e = s.indexOf('>', this.pos + 1);
      const ende = e < 0 ? s.length : e;
      const h = s.slice(this.pos + 1, ende).replace(/[^0-9A-Fa-f]/g, '');
      this.pos = ende + 1;
      let aus = '';
      for (let i = 0; i < h.length; i += 2) aus += String.fromCharCode(parseInt(i + 1 < h.length ? h.substr(i, 2) : `${h[i]}0`, 16));
      return aus;
    }

    dict() {
      const m = new Map();
      for (;;) {
        this.leer();
        const s = this.s;
        if (this.pos >= s.length) return m;
        if (s.charCodeAt(this.pos) === 62 && s.charCodeAt(this.pos + 1) === 62) {
          this.pos += 2;
          return m;
        }
        const k = this.wert();
        if (k instanceof Name) m.set(k.v, this.wert());
      }
    }
  }

  const istName = (v, n) => v instanceof Name && v.v === n;

  // ── Dokument: Objekte, Ströme, Seiten ───────────────────────────────────────────────────────────────────────────
  function dokument(roh) {
    const bytes = bytesAus(roh);
    const s = binaer(bytes);
    if (s.slice(0, 1024).indexOf('%PDF') < 0) throw new Error('keine PDF-Datei');
    const objekte = new Map();
    // Objekte der Reihe nach; spätere Fassungen (Nachträge) ersetzen frühere, Ströme werden übersprungen
    const re = /(\d+)[\0\t\n\f\r ]+(\d+)[\0\t\n\f\r ]+obj(?![^\0\t\n\f\r /[\]<>()%])/g;
    let m;
    while ((m = re.exec(s))) {
      const l = new Leser(s, re.lastIndex, true);
      const wert = l.wert();
      let ende = l.pos;
      const eintrag = { wert };
      if (wert instanceof Map) {
        l.leer();
        if (s.startsWith('stream', l.pos)) {
          let start = l.pos + 6;
          if (s[start] === '\r') start++;
          if (s[start] === '\n') start++;
          const laenge = wert.get('Length');
          let stop = -1;
          if (typeof laenge === 'number' && /^[\0\t\n\f\r ]*endstream/.test(s.slice(start + laenge, start + laenge + 40))) {
            stop = start + laenge;
            ende = s.indexOf('endstream', stop) + 9;
          } else {
            stop = s.indexOf('endstream', start);
            if (stop < 0) stop = s.length;
            ende = stop + 9;
            if (s[stop - 1] === '\n') stop--;
            if (s[stop - 1] === '\r') stop--;
          }
          eintrag.start = start;
          eintrag.stop = Math.max(start, stop);
        }
      }
      objekte.set(Number(m[1]), eintrag);
      if (ende > re.lastIndex) re.lastIndex = ende;
    }

    const aufloesen = (v) => {
      for (let i = 0; v instanceof Ref && i < 32; i++) {
        const e = objekte.get(v.n);
        v = e ? e.wert : null;
      }
      return v;
    };

    const stromDaten = (e) => {
      let daten = bytes.subarray(e.start, e.stop);
      const f = aufloesen(e.wert.get('Filter'));
      const filter = f == null ? [] : Array.isArray(f) ? f.map(aufloesen) : [f];
      for (const x of filter) {
        const n = x instanceof Name ? x.v : '';
        if (n === 'FlateDecode' || n === 'Fl') daten = entpacken(daten);
        else if (n === 'ASCIIHexDecode' || n === 'AHx') daten = asciiHex(daten);
        else if (n === 'ASCII85Decode' || n === 'A85') daten = ascii85(daten);
        else throw new Error(`PDF: Filter „${n}“ wird nicht unterstützt`);
      }
      return daten;
    };

    // Objekte in Objekt-Strömen (ab PDF 1.5)
    for (const e of Array.from(objekte.values())) {
      if (e.start == null || !istName(aufloesen(e.wert.get('Type')), 'ObjStm')) continue;
      const daten = binaer(stromDaten(e));
      const kopf = new Leser(daten, 0, false);
      const anzahl = aufloesen(e.wert.get('N'));
      const erstes = aufloesen(e.wert.get('First'));
      for (let i = 0; i < anzahl; i++) {
        const nr = kopf.wert();
        const versatz = kopf.wert();
        if (typeof nr !== 'number' || typeof versatz !== 'number') break;
        if (objekte.has(nr) && !objekte.get(nr).ausStrom) continue;
        objekte.set(nr, { wert: new Leser(daten, erstes + versatz, true).wert(), ausStrom: true });
      }
    }

    // Wurzel: letzter „trailer“, sonst ein Querverweis-Strom, sonst der Katalog
    let trailer = null;
    const t = s.lastIndexOf('trailer');
    if (t >= 0) {
      const v = new Leser(s, t + 7, true).wert();
      if (v instanceof Map) trailer = v;
    }
    if (!trailer || !trailer.has('Root')) {
      for (const e of objekte.values()) if (e.wert instanceof Map && istName(e.wert.get('Type'), 'XRef')) trailer = e.wert;
    }
    if (trailer && trailer.has('Encrypt')) throw new Error('die PDF-Datei ist verschlüsselt – bitte ohne Kennwort speichern');
    let katalog = trailer ? aufloesen(trailer.get('Root')) : null;
    if (!(katalog instanceof Map)) {
      katalog = null;
      for (const e of objekte.values()) if (e.wert instanceof Map && istName(e.wert.get('Type'), 'Catalog')) katalog = e.wert;
    }

    const seiten = [];
    const sammeln = (knoten, erbe, tiefe) => {
      const k = aufloesen(knoten);
      if (!(k instanceof Map) || tiefe > 64) return;
      const res = k.has('Resources') ? aufloesen(k.get('Resources')) : erbe.res;
      const box = k.has('MediaBox') ? aufloesen(k.get('MediaBox')) : erbe.box;
      const kinder = aufloesen(k.get('Kids'));
      if (Array.isArray(kinder)) kinder.forEach((x) => sammeln(x, { res, box }, tiefe + 1));
      else if (!istName(k.get('Type'), 'Pages')) {
        seiten.push({
          dict: k,
          res: res instanceof Map ? res : new Map(),
          box: Array.isArray(box) && box.length === 4 ? box.map((x) => Number(aufloesen(x)) || 0) : [0, 0, 595.28, 841.89],
        });
      }
    };
    if (katalog) sammeln(katalog.get('Pages'), { res: null, box: null }, 0);
    return { objekte, aufloesen, stromDaten, seiten };
  }

  // ── Schriften ───────────────────────────────────────────────────────────────────────────────────────────────────
  const GLYPHEN = {
    space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'",
    quoteright: '’', quoteleft: '‘', parenleft: '(', parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-',
    minus: '−', period: '.', slash: '/', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7',
    eight: '8', nine: '9', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>', question: '?', at: '@',
    bracketleft: '[', backslash: '\\', bracketright: ']', underscore: '_', braceleft: '{', bar: '|', braceright: '}',
    asciitilde: '~', Euro: '€', adieresis: 'ä', odieresis: 'ö', udieresis: 'ü', Adieresis: 'Ä', Odieresis: 'Ö',
    Udieresis: 'Ü', germandbls: 'ß', section: '§', degree: '°', endash: '–', emdash: '—', bullet: '•', quotedblleft: '“',
    quotedblright: '”', quotedblbase: '„', quotesinglbase: '‚', eacute: 'é', egrave: 'è', agrave: 'à', ccedilla: 'ç',
    nbspace: ' ', periodcentered: '·', multiply: '×',
  };

  function glyphe(n) {
    if (GLYPHEN[n]) return GLYPHEN[n];
    if (/^[A-Za-z]$/.test(n)) return n;
    let m = n.match(/^uni([0-9A-Fa-f]{4})/);
    if (m) return String.fromCharCode(parseInt(m[1], 16));
    m = n.match(/^u([0-9A-Fa-f]{4,6})$/);
    return m ? String.fromCodePoint(parseInt(m[1], 16)) : '';
  }

  /** ToUnicode-Tabelle: Code → Text */
  function unicodeTabelle(doc, ref) {
    const e = ref instanceof Ref ? doc.objekte.get(ref.n) : null;
    if (!e || e.start == null) return null;
    let t;
    try {
      t = binaer(doc.stromDaten(e));
    } catch (err) {
      return null;
    }
    const u16 = (h) => {
      if (h.length <= 2) return h ? String.fromCharCode(parseInt(h, 16)) : '';
      let s = '';
      for (let i = 0; i + 4 <= h.length; i += 4) s += String.fromCharCode(parseInt(h.substr(i, 4), 16));
      return s;
    };
    const m = new Map();
    let b;
    const reZeichen = /beginbfchar([\s\S]*?)endbfchar/g;
    while ((b = reZeichen.exec(t))) {
      const re = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g;
      let x;
      while ((x = re.exec(b[1]))) m.set(parseInt(x[1], 16), u16(x[2]));
    }
    const reBereich = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((b = reBereich.exec(t))) {
      const re = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]*)>|\[([^\]]*)\])/g;
      let x;
      while ((x = re.exec(b[1]))) {
        const von = parseInt(x[1], 16);
        const bis = Math.min(parseInt(x[2], 16), von + 65535);
        if (x[4] != null) {
          const liste = x[4].match(/<[0-9A-Fa-f]*>/g) || [];
          for (let c = von; c <= bis && c - von < liste.length; c++) m.set(c, u16(liste[c - von].slice(1, -1)));
        } else {
          const basis = u16(x[3]);
          if (!basis) continue;
          const letztes = basis.charCodeAt(basis.length - 1);
          for (let c = von; c <= bis; c++) m.set(c, basis.slice(0, -1) + String.fromCharCode(letztes + (c - von)));
        }
      }
    }
    return m;
  }

  function cidBreiten(a, w) {
    const m = new Map();
    const liste = a(w);
    if (!Array.isArray(liste)) return m;
    for (let i = 0; i < liste.length;) {
      const erstes = a(liste[i]);
      const zweites = a(liste[i + 1]);
      if (typeof erstes !== 'number') break;
      if (Array.isArray(zweites)) {
        zweites.forEach((x, k) => m.set(erstes + k, Number(a(x)) || 0));
        i += 2;
      } else {
        const b = Number(a(liste[i + 2])) || 0;
        if (typeof zweites !== 'number') break;
        for (let c = erstes; c <= zweites && c - erstes < 65536; c++) m.set(c, b);
        i += 3;
      }
    }
    return m;
  }

  /** Schrift: Codes aus einer Zeichenkette, Text und Breite (in 1/1000 der Schriftgröße) je Code */
  function schriftLesen(doc, d) {
    const a = doc.aufloesen;
    const zuUnicode = unicodeTabelle(doc, d.get('ToUnicode'));
    if (istName(a(d.get('Subtype')), 'Type0')) {
      const nach = a(d.get('DescendantFonts'));
      const cid = a(Array.isArray(nach) ? nach[0] : null);
      const dw = cid instanceof Map && typeof a(cid.get('DW')) === 'number' ? a(cid.get('DW')) : 1000;
      const w = cidBreiten(a, cid instanceof Map ? cid.get('W') : null);
      return {
        zweiByte: true,
        codes: (s) => {
          const c = [];
          for (let i = 0; i + 1 < s.length; i += 2) c.push((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
          return c;
        },
        text: (c) => (zuUnicode && zuUnicode.has(c) ? zuUnicode.get(c) : ''),
        breite: (c) => (w.has(c) ? w.get(c) : dw),
      };
    }
    const erstes = a(d.get('FirstChar'));
    const breiten = a(d.get('Widths'));
    const besch = a(d.get('FontDescriptor'));
    const fehlend = besch instanceof Map && typeof a(besch.get('MissingWidth')) === 'number' ? a(besch.get('MissingWidth')) : 0;
    const kod = a(d.get('Encoding'));
    const unterschiede = new Map();
    let basis = 'WinAnsiEncoding';
    if (kod instanceof Name) basis = kod.v;
    else if (kod instanceof Map) {
      const be = a(kod.get('BaseEncoding'));
      if (be instanceof Name) basis = be.v;
      const liste = a(kod.get('Differences'));
      if (Array.isArray(liste)) {
        let code = 0;
        for (const x of liste) {
          const v = a(x);
          if (typeof v === 'number') code = v;
          else if (v instanceof Name) unterschiede.set(code++, glyphe(v.v));
        }
      }
    }
    return {
      zweiByte: false,
      codes: (s) => {
        const c = [];
        for (let i = 0; i < s.length; i++) c.push(s.charCodeAt(i));
        return c;
      },
      text: (c) => {
        if (zuUnicode && zuUnicode.has(c)) return zuUnicode.get(c);
        if (unterschiede.has(c)) return unterschiede.get(c);
        if (basis === 'MacRomanEncoding' && c >= 0x80) return MAC_ROMAN[c] || '';
        return winAnsi(c);
      },
      breite: (c) => {
        if (Array.isArray(breiten) && typeof erstes === 'number') {
          const v = a(breiten[c - erstes]);
          if (typeof v === 'number') return v;
        }
        return fehlend || (Array.isArray(breiten) ? 0 : 500);
      },
    };
  }

  // ── Seiteninhalt ────────────────────────────────────────────────────────────────────────────────────────────────
  const mal = (m, n) => [
    m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
  ];
  const punkt = (x, y, m) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
  const schieben = (x, y) => [1, 0, 0, 1, x, y];

  function seiteLesen(doc, seite) {
    const a = doc.aufloesen;
    const links = Math.min(seite.box[0], seite.box[2]);
    const oben = Math.max(seite.box[1], seite.box[3]);
    const woerter = [];
    const schriften = new Map();

    const lauf = (daten, res, ctmAnfang, tiefe) => {
      const l = new Leser(binaer(daten), 0, false);
      const fonts = a(res && res.get('Font'));
      const formulare = a(res && res.get('XObject'));
      let ctm = ctmAnfang;
      let zs = { tc: 0, tw: 0, th: 1, tl: 0, hoch: 0, schrift: null, groesse: 0 };
      const stapel = [];
      let tm = [1, 0, 0, 1, 0, 0];
      let tlm = tm;
      let ops = [];
      const zahl = (i) => (typeof ops[i] === 'number' ? ops[i] : 0);

      const zeigen = (str) => {
        const f = zs.schrift;
        if (!(str instanceof Str) || !f) return;
        const fs = zs.groesse;
        let pos = 0;
        let wort = '';
        let wx = 0;
        let wende = 0;
        const raus = () => {
          if (!wort) return;
          const m = mal(tm, ctm);
          const p1 = punkt(wx, zs.hoch, m);
          const p2 = punkt(wende, zs.hoch, m);
          woerter.push({
            text: wort,
            x: p1[0] - links,
            x2: p2[0] - links,
            y: oben - p1[1],
            groesse: Math.abs(fs) * Math.hypot(m[2], m[3]),
            gedreht: !(m[0] > 0 && Math.abs(m[1]) <= m[0] * 0.02),
          });
          wort = '';
        };
        for (const c of f.codes(str.v)) {
          const u = f.text(c);
          const w = (f.breite(c) / 1000) * fs;
          if (u && !/\S/.test(u)) raus();
          else if (u) {
            if (!wort) wx = pos;
            wort += u;
            wende = pos + w * zs.th;
          }
          pos += (w + zs.tc + (!f.zweiByte && c === 32 ? zs.tw : 0)) * zs.th;
        }
        raus();
        tm = mal(schieben(pos, 0), tm);
      };
      const naechsteZeile = () => {
        tlm = mal(schieben(0, -zs.tl), tlm);
        tm = tlm;
      };

      for (;;) {
        const w = l.wert();
        if (w === undefined) break;
        if (!(w instanceof Op)) {
          ops.push(w);
          continue;
        }
        switch (w.v) {
          case 'q': stapel.push([ctm, Object.assign({}, zs)]); break;
          case 'Q':
            if (stapel.length) {
              const z = stapel.pop();
              ctm = z[0];
              zs = z[1];
            }
            break;
          case 'cm': if (ops.length >= 6) ctm = mal([zahl(0), zahl(1), zahl(2), zahl(3), zahl(4), zahl(5)], ctm); break;
          case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm; break;
          case 'Tf': {
            const d = ops[0] instanceof Name && fonts instanceof Map ? a(fonts.get(ops[0].v)) : null;
            if (d instanceof Map) {
              if (!schriften.has(d)) schriften.set(d, schriftLesen(doc, d));
              zs.schrift = schriften.get(d);
            } else zs.schrift = null;
            zs.groesse = zahl(1);
            break;
          }
          case 'Tc': zs.tc = zahl(0); break;
          case 'Tw': zs.tw = zahl(0); break;
          case 'Tz': zs.th = zahl(0) / 100; break;
          case 'TL': zs.tl = zahl(0); break;
          case 'Ts': zs.hoch = zahl(0); break;
          case 'Td': tlm = mal(schieben(zahl(0), zahl(1)), tlm); tm = tlm; break;
          case 'TD': zs.tl = -zahl(1); tlm = mal(schieben(zahl(0), zahl(1)), tlm); tm = tlm; break;
          case 'Tm': tlm = [zahl(0), zahl(1), zahl(2), zahl(3), zahl(4), zahl(5)]; tm = tlm; break;
          case 'T*': naechsteZeile(); break;
          case 'Tj': zeigen(ops[0]); break;
          case "'": naechsteZeile(); zeigen(ops[0]); break;
          case '"': zs.tw = zahl(0); zs.tc = zahl(1); naechsteZeile(); zeigen(ops[2]); break;
          case 'TJ':
            if (Array.isArray(ops[0])) {
              for (const t of ops[0]) {
                if (typeof t === 'number') tm = mal(schieben((-t / 1000) * zs.groesse * zs.th, 0), tm);
                else zeigen(t);
              }
            }
            break;
          case 'Do': {
            const ref = ops[0] instanceof Name && formulare instanceof Map ? formulare.get(ops[0].v) : null;
            const e = ref instanceof Ref ? doc.objekte.get(ref.n) : null;
            if (e && e.start != null && tiefe < 8 && istName(a(e.wert.get('Subtype')), 'Form')) {
              const mat = a(e.wert.get('Matrix'));
              const fm = Array.isArray(mat) && mat.length === 6 ? mat.map((x) => Number(a(x)) || 0) : [1, 0, 0, 1, 0, 0];
              const fres = a(e.wert.get('Resources'));
              try {
                lauf(doc.stromDaten(e), fres instanceof Map ? fres : res, mal(fm, ctm), tiefe + 1);
              } catch (err) {
                // ein Formular, das sich nicht lesen lässt, überspringen
              }
            }
            break;
          }
          case 'BI': {
            // eingebettetes Bild: Angaben bis „ID“, dann die Bilddaten bis „EI“ überspringen
            let v;
            do v = l.wert(); while (v !== undefined && !(v instanceof Op && v.v === 'ID'));
            const ende = l.s.slice(l.pos).search(/[\0\t\n\f\r ]EI(?![^\0\t\n\f\r /[\]<>()%])/);
            l.pos = ende < 0 ? l.s.length : l.pos + ende + 3;
            break;
          }
          default:
        }
        ops = [];
      }
    };

    let inhalt = seite.dict.get('Contents');
    if (inhalt instanceof Ref && !(doc.objekte.get(inhalt.n) && doc.objekte.get(inhalt.n).start != null)) inhalt = a(inhalt);
    const teile = (Array.isArray(inhalt) ? inhalt : [inhalt]).map((r) => {
      const e = r instanceof Ref ? doc.objekte.get(r.n) : null;
      return e && e.start != null ? doc.stromDaten(e) : new Uint8Array(0);
    });
    const gesamt = new Uint8Array(teile.reduce((s, t) => s + t.length + 1, 0));
    let p = 0;
    for (const t of teile) {
      gesamt.set(t, p);
      p += t.length;
      gesamt[p++] = 10;
    }
    lauf(gesamt, seite.res, [1, 0, 0, 1, 0, 0], 0);
    return { breite: Math.abs(seite.box[2] - seite.box[0]), hoehe: Math.abs(seite.box[3] - seite.box[1]), woerter };
  }

  // ── Öffentlich ──────────────────────────────────────────────────────────────────────────────────────────────────
  /** Alle Seiten mit ihren Wörtern */
  function seiten(roh) {
    const doc = dokument(roh);
    return doc.seiten.map((s) => seiteLesen(doc, s));
  }

  /** Zwischen zwei Stücken ist ein Leerzeichen, wenn mehr als gut ein Zehntel der Schriftgröße Platz ist */
  const luecke = (vor, w) => w.x - vor.x2 > Math.max(w.groesse, vor.groesse) * 0.12;

  /** Wörter zu Text, mit Leerzeichen, wo zwischen zwei Wörtern Platz ist */
  function verbinden(woerter) {
    let t = '';
    let vor = null;
    for (const w of woerter) {
      if (vor && luecke(vor, w)) t += ' ';
      t += w.text;
      vor = w;
    }
    return t;
  }

  /**
   * Waagerechte Wörter einer Seite zu Zeilen (gleiche Grundlinie ± toleranz Punkt). Stücke ohne Abstand werden ein Wort –
   * viele Programme setzen ein Wort in Teilen (Unterschneidung: „V“ + „aluta“); doppelt gedruckte Stücke zählen einmal.
   */
  function zeilen(seite, toleranz) {
    const tol = toleranz == null ? 2 : toleranz;
    const stuecke = seite.woerter.filter((w) => !w.gedreht).sort((p, q) => p.y - q.y || p.x - q.x);
    const liste = [];
    for (const w of stuecke) {
      const z = liste[liste.length - 1];
      if (z && Math.abs(w.y - z.y) <= tol) z.stuecke.push(w);
      else liste.push({ y: w.y, stuecke: [w] });
    }
    return liste.map((z) => {
      z.stuecke.sort((p, q) => p.x - q.x);
      const woerter = [];
      let vor = null;
      for (const w of z.stuecke) {
        if (vor && w.text === vor.text && Math.abs(w.x - vor.x) < 1) continue;
        const wort = woerter[woerter.length - 1];
        if (wort && !luecke(wort, w)) {
          wort.text += w.text;
          wort.x2 = Math.max(wort.x2, w.x2);
          wort.groesse = Math.max(wort.groesse, w.groesse);
        } else woerter.push({ text: w.text, x: w.x, x2: w.x2, y: w.y, groesse: w.groesse });
        vor = w;
      }
      return { y: z.y, woerter, text: verbinden(woerter) };
    });
  }

  return { seiten, zeilen, verbinden, entpacken, bytesAus, binaer, winAnsi };
})();

// ─── apps-script/Kontoauszuege.gs ──────────────────────────────────────────────────────────────────────────────────

/**
 * Kontoauszüge ins Kassenbuch (V24 in docs/ENTSCHEIDUNGEN.md)
 * ============================================================
 * Läuft im Kassenbuch (Google Tabelle) im Konto des Kassenwarts – wie Finanzuebersicht.gs – und liest die
 * Kontoauszüge aus einem Drive-Ordner ein: die PDF-Auszüge der Postbank, die Umsätze als PDF aus dem Online-Banking
 * (Zeitraum frei gewählt, V27) und CSV-Dateien aus dem Online-Banking.
 * Jede Buchung wird eine Zeile im Kassenbuch, die Kategorie schlägt das Skript vor. Danach schreibt Finanzuebersicht.gs
 * (im selben Projekt) gleich die neuen Summen – in die Vorstands-App kommen weiter nur Summen, nie Buchungen (V6).
 *
 * Damit nichts Falsches ins Kassenbuch kommt:
 *  - Ein PDF wird nur übernommen, wenn alter Saldo + Buchungen = neuer Saldo (auf den Cent).
 *  - Jede Buchung trägt eine Kennung: Doppelt kommt nichts ins Kassenbuch, auch nicht bei derselben Datei zweimal oder
 *    bei Umsätzen, deren Zeiträume sich überschneiden.
 *  - Passt der alte Saldo nicht zum Auszug davor, steht im Blatt „Kontoauszüge“ ein Hinweis auf die Lücke.
 *  - Ist `iban` eingetragen, bleiben Auszüge anderer Konten liegen.
 *  - IBAN und BIC der Gegenseite kommen nicht ins Kassenbuch. Spalten, die das Skript nicht kennt, fasst es nicht an.
 *
 * Einrichten (einmal, durch den Kassenwart):
 *  1. In Drive einen Ordner für die Kontoauszüge anlegen – nur für Kassenwart und Vorsitz, nicht in der Ablage „Vorstand“.
 *  2. Im Kassenbuch: Erweiterungen → Apps Script. Zwei Skriptdateien anlegen (links „+“ → Skript): „Kontoauszuege“
 *     mit diesem Text und „PdfText“ mit dem Text von apps-script/PdfText.gs. Speichern.
 *  3. Unten in AUSZUG_EINSTELLUNGEN eintragen: die ID des Ordners, die IBAN des Kontos und – wenn das Kassenbuch schon
 *     Buchungen von Hand hat – `ab`. Die Regeln an die eigenen Kategorien anpassen.
 *  4. Oben „kontoauszuegeEinrichten“ auswählen und ausführen (Berechtigungen bestätigen).
 * Danach jeden Monat den Auszug (PDF) aus dem Online-Banking in den Ordner legen – dazwischen nach Belieben die Umsätze
 * als PDF. Das Skript liest sie nachts ein – oder gleich über das Menü „Kontoauszüge → Jetzt einlesen“ im Kassenbuch.
 * Getestet mit erfundenen Auszügen im Aufbau der Postbank: tests/kontoauszuege.test.mjs
 */

const AUSZUG_EINSTELLUNGEN = {
  ordner: '', // ID des Ordners mit den Auszügen: …/drive/folders/<ID>
  iban: '', // IBAN des Kontos – Auszüge anderer Konten bleiben liegen (leer = jedes Konto)
  ab: '', // erst Buchungen ab diesem Tag, z. B. '01.01.2027' – frühere stehen schon von Hand im Kassenbuch
  blatt: 'Kassenbuch', // Blatt mit den Buchungen; gibt es keins, legt das Skript es an
  protokoll: 'Kontoauszüge', // Blatt mit einer Zeile je eingelesener Datei (legt das Skript an)
  spalten: { // Spaltennamen im Kassenbuch – fehlt eine, bleibt die Angabe weg; „Kennung“ legt das Skript selbst an
    datum: 'Datum',
    valuta: 'Valuta',
    vorgang: 'Vorgang',
    gegenseite: 'Gegenseite',
    zweck: 'Verwendungszweck',
    betrag: 'Betrag', // eine Spalte mit Vorzeichen …
    einnahme: 'Einnahme', // … oder, wenn es keine Spalte „Betrag“ gibt, zwei Spalten
    ausgabe: 'Ausgabe',
    kategorie: 'Kategorie',
    mandat: 'Mandat',
    auszug: 'Auszug',
    kennung: 'Kennung',
  },
  // Kategorie: wie zuletzt beim selben Mandat (Lastschrift), sonst nach diesen Stichworten in Vorgang, Gegenseite und
  // Verwendungszweck (die erste passende Regel gilt), sonst wie zuletzt bei derselben Gegenseite – sonst bleibt sie leer.
  // Einmal von Hand eingetragen, schlägt das Skript sie beim nächsten Mal vor. nur: 'einnahmen', 'ausgaben' oder ''.
  regeln: [
    { kategorie: 'Mitgliedsbeiträge', stichworte: ['Beitrag'], nur: 'einnahmen' },
    { kategorie: 'Spenden', stichworte: ['Spende'], nur: 'einnahmen' },
    { kategorie: 'Bankgebühren', stichworte: ['Abschlussposten', 'Entgelt', 'Gebühr', 'Kontoführung'], nur: 'ausgaben' },
  ],
  stunde: 4, // Uhrzeit des täglichen Laufs – vor der Finanzübersicht
};

/** Einmal ausführen: täglichen Lauf und Menü anlegen, gleich einlesen */
function kontoauszuegeEinrichten() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.getProjectTriggers()
    .filter((t) => ['kontoauszuegeEinlesen', 'kontoauszuegeMenue'].indexOf(t.getHandlerFunction()) >= 0)
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('kontoauszuegeEinlesen').timeBased().everyDays(1).atHour(AUSZUG_EINSTELLUNGEN.stunde).create();
  ScriptApp.newTrigger('kontoauszuegeMenue').forSpreadsheet(ss).onOpen().create();
  try {
    kontoauszuegeMenue();
  } catch (err) {
    // aus dem Editor gestartet: Das Menü erscheint beim nächsten Öffnen des Kassenbuchs
  }
  return kontoauszuegeEinlesen();
}

/** Menü „Kontoauszüge“ im Kassenbuch */
function kontoauszuegeMenue() {
  SpreadsheetApp.getUi().createMenu('Kontoauszüge').addItem('Jetzt einlesen', 'kontoauszuegeJetzt').addToUi();
}

/** Menüpunkt: einlesen und das Ergebnis unten rechts zeigen */
function kontoauszuegeJetzt() {
  const ergebnis = kontoauszuegeEinlesen();
  SpreadsheetApp.getActiveSpreadsheet().toast(ergebnis.text, 'Kontoauszüge', 10);
}

/** Täglicher Lauf: neue Dateien im Ordner einlesen, danach die Finanzübersicht auffrischen */
function kontoauszuegeEinlesen() {
  const e = AUSZUG_EINSTELLUNGEN;
  const ergebnis = Kontoauszug.einlesen(SpreadsheetApp.getActiveSpreadsheet(), e, Kontoauszug.dateienImOrdner(e.ordner), new Date());
  if (ergebnis.neu > 0 && typeof aktualisieren === 'function') { // Finanzuebersicht.gs im selben Projekt
    try {
      aktualisieren();
    } catch (err) {
      ergebnis.text += ` Finanzübersicht nicht aufgefrischt: ${err.message}`;
    }
  }
  console.log(ergebnis.text);
  return ergebnis;
}

const Kontoauszug = (() => {
  const KOPF_PROTOKOLL = ['Datei', 'Datei-ID', 'Eingelesen', 'Konto', 'Auszug', 'Von', 'Bis', 'Alter Saldo', 'Neuer Saldo',
    'Buchungen', 'Neu im Kassenbuch', 'Status'];
  const DATUM = 'dd.mm.yyyy';
  const EURO = '#,##0.00 "€"';

  // ── Hilfen ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const normal = (s) => String(s == null ? '' : s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
  /** Tage immer mittags – so verrutscht kein Datum, wenn Skript und Tabelle verschiedene Zeitzonen haben */
  const tag = (j, m, t) => new Date(j, m - 1, t, 12);
  const zwei = (n) => String(n).padStart(2, '0');
  const datumText = (d) => `${zwei(d.getDate())}.${zwei(d.getMonth() + 1)}.${d.getFullYear()}`;
  const iso = (d) => `${d.getFullYear()}${zwei(d.getMonth() + 1)}${zwei(d.getDate())}`;

  function alsDatum(v) {
    if (v instanceof Date) return isNaN(v) ? null : tag(v.getFullYear(), v.getMonth() + 1, v.getDate());
    const s = String(v == null ? '' : v).trim();
    let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
    if (m) return tag(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]));
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? tag(Number(m[1]), Number(m[2]), Number(m[3])) : null;
  }

  /** Betrag in Cent aus „1.234,56“, „-1.234,56 €“, „1234.56“ oder einer Zahl; null, wenn es keiner ist */
  function cent(v) {
    if (typeof v === 'number') return isFinite(v) ? Math.round(v * 100) : null;
    let s = String(v == null ? '' : v).replace(/[€\s ]|EUR/g, '');
    if (!s) return null;
    let vz = 1;
    if (/^[-−–]/.test(s)) {
      vz = -1;
      s = s.slice(1);
    } else if (s[0] === '+') s = s.slice(1);
    if (/[-−–]$/.test(s)) {
      vz = -1;
      s = s.slice(0, -1);
    }
    let m = s.match(/^(\d{1,3}(?:\.\d{3})*|\d+),(\d{1,2})$/);
    if (m) return vz * (Number(m[1].replace(/\./g, '')) * 100 + Number(m[2].padEnd(2, '0')));
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) return vz * Number(s.replace(/\./g, '')) * 100;
    m = s.match(/^(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?$/);
    return m ? vz * (Number(m[1].replace(/,/g, '')) * 100 + Number((m[2] || '0').padEnd(2, '0'))) : null;
  }

  function euro(c) {
    const ganz = String(Math.floor(Math.abs(c) / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${c < 0 ? '−' : ''}${ganz},${zwei(Math.abs(c) % 100)} €`;
  }

  const ibanNormal = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const kontoKurz = (iban) => (iban ? `…${ibanNormal(iban).slice(-4)}` : '');

  /** Kurze Prüfsumme für die Kennung (FNV-1a, zweimal) */
  function pruefsumme(t) {
    let a = 0x811c9dc5;
    let b = 0x5bd1e995;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619);
      b = Math.imul(b ^ c, 2246822507);
    }
    return ((a >>> 0).toString(36) + (b >>> 0).toString(36)).slice(0, 10);
  }

  /**
   * Zweiter Abgleich (V27): Tag, Betrag und die Wörter der Gegenseite ohne Reihenfolge – so erkennt das Skript dieselbe
   * Buchung auch, wenn Auszug und Umsätze den Namen verschieden schreiben („Nachname, Vorname“). Wird nicht gespeichert.
   */
  const aehnlich = (datum, c, gegenseite, vorgang) => `${iso(datum)}|${c}|${String(gegenseite || vorgang || '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').split(/[^a-z0-9]+/).filter(Boolean).sort().join(' ')}`;

  /** Kennung je Buchung: Tag, Betrag und Gegenseite – gleiche Buchungen eines Auszugs werden durchgezählt */
  function kennungenSetzen(buchungen) {
    const zaehler = new Map();
    for (const b of buchungen) {
      const basis = `K${iso(b.datum)}-${pruefsumme(`${b.cent}|${normal(b.gegenseite || b.vorgang)}`)}`;
      const n = (zaehler.get(basis) || 0) + 1;
      zaehler.set(basis, n);
      b.kennung = `${basis}-${n}`;
    }
    return buchungen;
  }

  // ── Postbank-PDF ────────────────────────────────────────────────────────────────────────────────────────────────
  const BETRAG = /([-+−–])?\s*(\d{1,3}(?:\.\d{3})*,\d{2})$/;
  const TAG = /^(\d{2})\.(\d{2})\.$/;
  const ZWECK = /^Verwendungszweck\s*\/?\s*Kundenreferenz:?\s*/i;
  const MANDAT = /^(?:Mand(?:ats)?-?ID|Mandatsreferenz):?\s*/i;
  const ANGABE = /^(?:IBAN|BIC|Gläubiger-?ID|Glaeubiger-?ID|Ende-zu-Ende|EREF|CRED)\b|^(?:RCUR|FRST|OOFF|FNAL)\b/i;
  /** Etiketten unter der letzten Buchung – auf leicht versetzten Grundlinien, daher jedes für sich erkannt */
  const SCHLUSS = /^(?:(?:Filialnummer|Kontonummer|Neuer Saldo)\s*)+$/;
  const centAus = (vz, zahl) => (vz === '-' || vz === '−' || vz === '–' ? -1 : 1) * Number(zahl.replace(/\./g, '').replace(',', ''));

  function spaltenAus(z) {
    const wort = (w) => z.woerter.find((x) => x.text === w);
    const valuta = wort('Valuta');
    const vorgang = wort('Vorgang');
    const soll = wort('Soll');
    const haben = wort('Haben');
    return { y: z.y, valuta: valuta ? valuta.x : 110, vorgang: vorgang ? vorgang.x : 155, soll: soll ? soll.x2 : null, haben: haben ? haben.x2 : null };
  }

  /** Betrag am Zeilenende: ein bis drei Wörter, die zusammen ein Betrag sind und unter „Soll“ oder „Haben“ enden */
  function betragRechts(ws, sp) {
    let treffer = null;
    for (let k = ws.length - 1; k >= Math.max(0, ws.length - 3); k--) {
      const m = ws.slice(k).map((w) => w.text).join(' ').match(/^([-+−–])?\s*(\d{1,3}(?:\.\d{3})*,\d{2})$/);
      if (m) treffer = { k, vz: m[1] || '', zahl: m[2] };
    }
    if (!treffer) return null;
    const x2 = ws[ws.length - 1].x2;
    const abstand = (ziel) => (ziel == null ? Infinity : Math.abs(x2 - ziel));
    if (Math.min(abstand(sp.soll), abstand(sp.haben)) > 30) return null;
    const vz = treffer.vz || (abstand(sp.soll) < abstand(sp.haben) ? '-' : '+');
    return { cent: centAus(vz, treffer.zahl), x: ws[treffer.k].x };
  }

  function zellen(z, sp) {
    const ws = z.woerter;
    const betrag = betragRechts(ws, sp);
    const grenze = betrag ? betrag.x - 0.5 : Infinity;
    const vorne = ws.filter((w) => w.x2 <= sp.vorgang - 1);
    const t = vorne.find((w) => w.x < sp.valuta - 2 && TAG.test(w.text));
    const v = vorne.find((w) => w.x >= sp.valuta - 2 && TAG.test(w.text));
    return {
      tag: t ? t.text : '',
      valuta: v ? v.text : '',
      jahre: vorne.filter((w) => /^(19|20)\d{2}$/.test(w.text)).map((w) => Number(w.text)),
      betrag,
      text: PdfText.verbinden(ws.filter((w) => w.x >= sp.vorgang - 2 && w.x < grenze)),
    };
  }

  /** Jahr eines Tags ohne Jahreszahl: aus dem Zeitraum des Auszugs */
  function jahrFuer(tm, a) {
    const monat = Number(tm.match(TAG)[2]);
    if (a.von && a.bis && a.von.getFullYear() !== a.bis.getFullYear()) return monat >= a.von.getMonth() + 1 ? a.von.getFullYear() : a.bis.getFullYear();
    return (a.bis || a.von || new Date()).getFullYear();
  }

  /** Zeilen einer Buchung → Vorgang, Gegenseite, Verwendungszweck, Mandat (ohne IBAN, BIC und Gläubiger-ID) */
  function buchungAus(r, a) {
    const jahr = (i) => r.jahre[i] || r.jahre[0] || jahrFuer(r.tag, a);
    const tm = (t, j) => {
      const m = t.match(TAG);
      return tag(j, Number(m[2]), Number(m[1]));
    };
    const zeilen = r.zeilen.filter(Boolean);
    let vorgang = zeilen.shift() || '';
    if (ZWECK.test(vorgang)) vorgang = zeilen.shift() || ''; // „Saldo der Abschlussposten“: erst das Etikett, dann der Vorgang
    let gegenseite = '';
    let mandat = '';
    const zweck = [];
    let teil = 'name';
    for (const t of zeilen) {
      if (MANDAT.test(t)) {
        mandat = t.replace(MANDAT, '').trim();
        continue;
      }
      if (ZWECK.test(t)) {
        teil = 'zweck';
        const rest = t.replace(ZWECK, '').trim();
        if (rest) zweck.push(rest);
        continue;
      }
      if (ANGABE.test(t)) {
        if (teil === 'name' && gegenseite) teil = 'danach';
        continue;
      }
      if (teil === 'name') gegenseite = gegenseite ? `${gegenseite} ${t}` : t;
      else zweck.push(t);
    }
    return {
      datum: tm(r.tag, jahr(0)),
      valuta: r.valuta ? tm(r.valuta, jahr(1)) : null,
      vorgang,
      gegenseite,
      zweck: zweck.join(' ').slice(0, 500),
      mandat,
      cent: r.betrag,
    };
  }

  /**
   * PDF der Postbank lesen: den Kontoauszug – Kopf (Nummer, Zeitraum, IBAN, Salden) und alle Buchungen – oder die Umsätze
   * aus dem Online-Banking (umsaetzePdf, V27)
   */
  function postbankPdf(bytes) {
    const seiten = PdfText.seiten(bytes);
    if (!seiten.some((s) => s.woerter.length)) throw new Error('keine Textebene – bitte den Auszug als PDF aus dem Online-Banking laden, nicht scannen');
    if (istUmsatzliste(seiten)) return umsaetzePdf(seiten);
    const a = { quelle: 'pdf', nummer: '', iban: '', von: null, bis: null, alt: null, neu: null, buchungen: [] };
    let offen = null;
    let schluss = false;
    let fertig = false;
    const schliessen = () => {
      if (offen) a.buchungen.push(buchungAus(offen, a));
      offen = null;
    };
    for (const seite of seiten) {
      if (fertig) break;
      const zeilen = PdfText.zeilen(seite);
      let sp = null;
      for (let i = 0; i < zeilen.length; i++) {
        const z = zeilen[i];
        const t = z.text;
        let m;
        if (!a.von && (m = t.match(/Kontoauszug vom (\d{2}\.\d{2}\.\d{4}) bis (\d{2}\.\d{2}\.\d{4})/))) {
          a.von = alsDatum(m[1]);
          a.bis = alsDatum(m[2]);
          continue;
        }
        if (a.alt == null && /Alter Saldo per \d{2}\.\d{2}\.\d{4}/.test(t) && zeilen[i + 1]) {
          const w = zeilen[i + 1].text;
          const b = w.match(BETRAG);
          if (b) a.alt = centAus(b[1] || '+', b[2]);
          const nr = w.match(/^(\d+)\s/);
          if (nr) a.nummer = nr[1];
          const iban = w.match(/\b([A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?)\b/);
          if (iban) a.iban = ibanNormal(iban[1]);
          i++;
          continue;
        }
        if (/\bNeuer Saldo\b/.test(t) || SCHLUSS.test(t)) {
          schliessen(); // die Tabelle der Buchungen endet hier
          schluss = true;
          if (!/\bNeuer Saldo\b/.test(t)) continue;
          for (let j = i; j < Math.min(zeilen.length, i + 4); j++) {
            const b = (j === i ? t.replace(/^.*Neuer Saldo/, '') : zeilen[j].text).match(BETRAG);
            if (b) {
              a.neu = centAus(b[1] || '+', b[2]);
              break;
            }
          }
          fertig = true;
          break;
        }
        if (schluss) continue;
        if (/\bBuchung\b/.test(t) && /\bValuta\b/.test(t) && /\bVorgang\b/.test(t)) {
          sp = spaltenAus(z);
          continue;
        }
        if (!sp) continue;
        const zelle = zellen(z, sp);
        if (zelle.tag && zelle.betrag) {
          schliessen();
          offen = { tag: zelle.tag, valuta: zelle.valuta, betrag: zelle.betrag.cent, jahre: [], zeilen: [zelle.text] };
          continue;
        }
        if (!offen) continue;
        if (zelle.jahre.length && !offen.jahre.length) offen.jahre = zelle.jahre;
        if (zelle.text) offen.zeilen.push(zelle.text);
      }
    }
    schliessen();
    if (!a.von || a.alt == null || a.neu == null) throw new Error('kein Kontoauszug der Postbank erkannt (Zeitraum oder Saldo fehlt)');
    a.bezeichnung = a.nummer ? `${a.nummer}/${a.bis.getFullYear()}` : `${datumText(a.von)}–${datumText(a.bis)}`;
    kennungenSetzen(a.buchungen);
    return a;
  }

  // ── Umsätze als PDF aus dem Online-Banking (V27) ──────────────────────────────────────────────────────────────────
  // „Gebuchte Umsätze“: Zeitraum frei gewählt, Kontostand am Anfang und am Ende, die Buchungen nach Buchungstag absteigend.
  // Je Buchung eine Zeile mit Buchungstag, Wertstellung, Umsatzart und Betrag (Soll mit Minus, Haben ohne Vorzeichen,
  // dahinter die Währung), darunter Angaben mit rechtsbündigem Etikett. Übernommen werden Verwendungszweck, Gegenseite
  // und Mandatsreferenz – IBAN, BIC und Kundenreferenz nicht. „Erstellt am … um …“: der Stand der Liste.
  const DATUM_VOLL = /^\d{2}\.\d{2}\.\d{4}$/;
  const UMSATZ_ANGABEN = {
    verwendungszweck: 'zweck', beguenstigterauftraggeber: 'gegenseite', auftraggeberbeguenstigter: 'gegenseite', beguenstigter: 'gegenseite',
    auftraggeber: 'gegenseite', zahlungsempfaenger: 'gegenseite', zahlungspflichtiger: 'gegenseite', mandatsreferenz: 'mandat',
  };

  /** Umsätze statt Kontoauszug: oben „Zeitraum von … bis …“ und „Kontostand …“ */
  function istUmsatzliste(seiten) {
    const texte = PdfText.zeilen(seiten[0]).map((z) => z.text);
    return texte.some((t) => /^Zeitraum von \d{2}\.\d{2}\.\d{4} bis \d{2}\.\d{2}\.\d{4}/.test(t)) && texte.some((t) => /^Kontostand \d{2}\.\d{2}\.\d{4}/.test(t));
  }

  function umsatzSpalten(z) {
    const wort = (w) => z.woerter.find((x) => x.text === w);
    const [wert, umsatz, soll, haben, waehrung] = ['Wertstellung', 'Umsatz', 'Soll', 'Haben', 'Währung'].map(wort);
    return {
      wert: wert ? wert.x : 113, umsatz: umsatz ? umsatz.x : 167, soll: soll ? soll.x2 : null, haben: haben ? haben.x2 : null,
      waehrung: waehrung ? waehrung.x : null,
    };
  }

  /** Zeile einer Buchung: Buchungstag ganz vorn, Wertstellung, Umsatzart, Betrag unter „Soll“ oder „Haben“ – sonst null */
  function umsatzZeile(z, sp) {
    const ws = z.woerter;
    if (ws.length < 2 || !DATUM_VOLL.test(ws[0].text) || ws[0].x >= sp.wert - 2) return null;
    const wert = DATUM_VOLL.test(ws[1].text) && ws[1].x >= sp.wert - 2 && ws[1].x < sp.umsatz - 2 ? ws[1] : null;
    const vorn = wert ? 2 : 1;
    const bisWaehrung = ws.filter((w) => sp.waehrung == null || w.x2 <= sp.waehrung - 1);
    let treffer = null;
    for (let k = bisWaehrung.length - 1; k >= Math.max(vorn, bisWaehrung.length - 2); k--) {
      const m = bisWaehrung.slice(k).map((w) => w.text).join(' ').match(/^([-+−–])?\s*(\d{1,3}(?:\.\d{3})*,\d{2})$/);
      if (m) treffer = { k, vz: m[1] || '', zahl: m[2] };
    }
    if (!treffer) return null;
    const x2 = bisWaehrung[bisWaehrung.length - 1].x2;
    const abstand = (ziel) => (ziel == null ? Infinity : Math.abs(x2 - ziel));
    if (Math.min(abstand(sp.soll), abstand(sp.haben)) > 30) return null;
    const vz = treffer.vz || (abstand(sp.soll) < abstand(sp.haben) ? '-' : '+');
    return {
      tag: ws[0].text,
      valuta: wert ? wert.text : '',
      vorgang: PdfText.verbinden(ws.slice(vorn).filter((w) => w.x < bisWaehrung[treffer.k].x - 0.5)),
      cent: centAus(vz, treffer.zahl),
    };
  }

  /** Umsätze lesen: Zeitraum, Konto, Kontostand am Anfang und am Ende, Stand der Liste, Buchungen (älteste zuerst) */
  function umsaetzePdf(seiten) {
    const a = { quelle: 'pdf', art: 'umsaetze', nummer: '', iban: '', von: null, bis: null, alt: null, neu: null, erstellt: null, buchungen: [] };
    let absteigend = false;
    let offen = null;
    let feld = '';
    let ende = false;
    const schliessen = () => {
      if (offen) {
        a.buchungen.push({
          datum: alsDatum(offen.tag), valuta: alsDatum(offen.valuta), vorgang: offen.vorgang, gegenseite: offen.gegenseite.join(' '),
          zweck: offen.zweck.join(' ').slice(0, 500), mandat: offen.mandat.join(' '), cent: offen.cent,
        });
      }
      offen = null;
      feld = '';
    };
    for (const seite of seiten) {
      let sp = null;
      for (const z of PdfText.zeilen(seite)) {
        const t = z.text;
        let m;
        if ((m = t.match(/^Erstellt am (\d{2}\.\d{2}\.\d{4})(?: um (\d{1,2}):(\d{2}))?/))) {
          const d = alsDatum(m[1]);
          if (d && !a.erstellt) a.erstellt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), m[2] ? Number(m[2]) : 12, m[3] ? Number(m[3]) : 0);
          continue;
        }
        if (ende) continue;
        if (!a.von && (m = t.match(/^Zeitraum von (\d{2}\.\d{2}\.\d{4}) bis (\d{2}\.\d{2}\.\d{4})/))) {
          a.von = alsDatum(m[1]);
          a.bis = alsDatum(m[2]);
          absteigend = /absteigend/i.test(t);
          continue;
        }
        if (!a.iban && /^Konto\b/.test(t) && (m = t.match(/\b([A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?)\b/))) {
          a.iban = ibanNormal(m[1]);
          continue;
        }
        if ((m = t.match(/^Kontostand \d{2}\.\d{2}\.\d{4}:?\s+([-+−–]?\s*\d{1,3}(?:\.\d{3})*,\d{2})/))) {
          if (a.alt == null) a.alt = cent(m[1].replace(/\s/g, ''));
          else if (a.neu == null) a.neu = cent(m[1].replace(/\s/g, ''));
          continue;
        }
        if (/\bBuchung\b/.test(t) && /\bWertstellung\b/.test(t) && /\bUmsatz\b/.test(t)) {
          sp = umsatzSpalten(z);
          continue;
        }
        if (/^Hinweis\b/.test(t)) { // nach den Buchungen: der Hinweis auf vorgemerkte Umsätze
          schliessen();
          ende = true;
          continue;
        }
        if (!sp || /^(?:Kundennummer|Gebuchte Umsätze)\b/.test(t)) continue;
        const b = umsatzZeile(z, sp);
        if (b) {
          schliessen();
          offen = Object.assign(b, { gegenseite: [], zweck: [], mandat: [] });
          continue;
        }
        if (!offen) continue;
        const etikett = PdfText.verbinden(z.woerter.filter((w) => w.x2 <= sp.umsatz - 1));
        const wert = PdfText.verbinden(z.woerter.filter((w) => w.x2 > sp.umsatz - 1));
        if (etikett) feld = UMSATZ_ANGABEN[normal(etikett)] || 'weg'; // IBAN, BIC, Kundenreferenz …: nicht übernehmen
        if (feld && feld !== 'weg' && wert) offen[feld].push(wert);
      }
    }
    schliessen();
    if (!a.von || a.alt == null || a.neu == null) throw new Error('keine Umsätze der Postbank erkannt (Zeitraum oder Kontostand fehlt)');
    let liste = a.buchungen;
    if (absteigend || (liste.length > 1 && liste[0].datum > liste[liste.length - 1].datum)) liste = liste.reverse();
    a.buchungen = liste.map((b, i) => [b, i]).sort((x, y) => x[0].datum - y[0].datum || x[1] - y[1]).map((x) => x[0]);
    if (a.erstellt) { // nach dem Stand der Liste kann nichts gebucht sein: der Zeitraum endet spätestens an diesem Tag
      const stand = tag(a.erstellt.getFullYear(), a.erstellt.getMonth() + 1, a.erstellt.getDate());
      if (a.bis > stand) a.bis = stand;
    }
    a.bezeichnung = a.erstellt ? `Umsätze ${datumText(a.erstellt)} ${zwei(a.erstellt.getHours())}:${zwei(a.erstellt.getMinutes())}`
      : `Umsätze ${datumText(a.von)}–${datumText(a.bis)}`;
    kennungenSetzen(a.buchungen);
    return a;
  }

  // ── CSV aus dem Online-Banking ─────────────────────────────────────────────────────────────────────────────────
  const CSV_SPALTEN = {
    datum: ['buchungstag', 'buchungsdatum', 'buchung', 'datum'],
    valuta: ['wert', 'wertstellung', 'valuta', 'valutadatum', 'wertstellungsdatum'],
    vorgang: ['umsatzart', 'buchungstext', 'vorgang', 'transaktionsart'],
    gegenseite: ['beguenstigterauftraggeber', 'beguenstigterzahlungspflichtiger', 'zahlungspflichtigerbeguenstigter',
      'auftraggeberbeguenstigter', 'auftraggeberempfaenger', 'empfaengerauftraggeber', 'zahlungsempfaenger',
      'nameauftraggeberbeguenstigter', 'auftraggeber', 'empfaenger', 'gegenseite', 'name'],
    zweck: ['verwendungszweck', 'zweck', 'buchungsdetails'],
    mandat: ['mandatsreferenz', 'mandatreferenz', 'mandat', 'mandid'],
    betrag: ['betrag', 'betrageur', 'betragineur', 'umsatz', 'umsatzineur'],
    soll: ['soll', 'sollbetrag', 'ausgang', 'belastung'],
    haben: ['haben', 'habenbetrag', 'eingang', 'gutschrift'],
  };

  function alsText(bytes) {
    let s = PdfText.binaer(PdfText.bytesAus(bytes));
    if (s.startsWith('\xef\xbb\xbf')) s = s.slice(3);
    try {
      return decodeURIComponent(escape(s)); // UTF-8
    } catch (err) {
      return s.replace(/[\x80-\x9f]/g, (c) => PdfText.winAnsi(c.charCodeAt(0))); // Windows-1252
    }
  }

  function csvZeilen(text, trenner) {
    const zeilen = [];
    let z = [];
    let f = '';
    let zitat = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (zitat) {
        if (c === '"' && text[i + 1] === '"') {
          f += '"';
          i++;
        } else if (c === '"') zitat = false;
        else f += c;
      } else if (c === '"') zitat = true;
      else if (c === trenner) {
        z.push(f);
        f = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        z.push(f);
        zeilen.push(z);
        z = [];
        f = '';
      } else f += c;
    }
    if (f || z.length) {
      z.push(f);
      zeilen.push(z);
    }
    return zeilen;
  }

  /** CSV-Datei (Umsätze aus dem Online-Banking): Spalten an ihren Namen erkannt, Beträge mit Vorzeichen oder Soll/Haben */
  function csvDatei(bytes, name) {
    const text = alsText(bytes);
    const probe = text.split(/\r?\n/).slice(0, 30).join('\n');
    const trenner = [';', '\t', ','].map((t) => [t, probe.split(t).length]).sort((x, y) => y[1] - x[1])[0][0];
    const zeilen = csvZeilen(text, trenner);
    let kopf = -1;
    let sp = null;
    for (let r = 0; r < Math.min(zeilen.length, 40) && kopf < 0; r++) {
      const n = zeilen[r].map(normal);
      const s = {};
      for (const k of Object.keys(CSV_SPALTEN)) s[k] = n.findIndex((x) => CSV_SPALTEN[k].indexOf(x) >= 0);
      if (s.datum >= 0 && (s.betrag >= 0 || s.soll >= 0 || s.haben >= 0)) {
        kopf = r;
        sp = s;
      }
    }
    if (kopf < 0) throw new Error('keine Kopfzeile mit Buchungstag und Betrag gefunden');
    const feld = (z, i) => (i >= 0 ? String(z[i] == null ? '' : z[i]).replace(/\s+/g, ' ').trim() : '');
    let buchungen = [];
    for (const z of zeilen.slice(kopf + 1)) {
      const datum = alsDatum(feld(z, sp.datum));
      if (!datum) continue;
      let c = sp.betrag >= 0 ? cent(feld(z, sp.betrag)) : null;
      if (c == null) c = (cent(feld(z, sp.haben)) || 0) - Math.abs(cent(feld(z, sp.soll)) || 0);
      if (!c) continue;
      buchungen.push({
        datum,
        valuta: alsDatum(feld(z, sp.valuta)),
        vorgang: feld(z, sp.vorgang),
        gegenseite: feld(z, sp.gegenseite),
        zweck: feld(z, sp.zweck).slice(0, 500),
        mandat: feld(z, sp.mandat),
        cent: c,
      });
    }
    // neueste zuerst? Dann umdrehen – im Kassenbuch steht die älteste Buchung oben
    if (buchungen.length > 1 && buchungen[0].datum > buchungen[buchungen.length - 1].datum) buchungen = buchungen.reverse();
    buchungen = buchungen.map((b, i) => [b, i]).sort((x, y) => x[0].datum - y[0].datum || x[1] - y[1]).map((x) => x[0]);
    const vorKopf = zeilen.slice(0, kopf).map((z) => z.join(' ')).join(' ');
    const iban = vorKopf.match(/\b([A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?)\b/);
    return {
      quelle: 'csv',
      nummer: '',
      bezeichnung: String(name || 'CSV').replace(/\.[^.]+$/, ''),
      iban: iban ? ibanNormal(iban[1]) : '',
      von: buchungen.length ? buchungen[0].datum : null,
      bis: buchungen.length ? buchungen[buchungen.length - 1].datum : null,
      alt: null,
      neu: null,
      buchungen: kennungenSetzen(buchungen),
    };
  }

  // ── Kassenbuch ──────────────────────────────────────────────────────────────────────────────────────────────────
  function blattMitKopf(ss, name, kopf) {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.getRange(1, 1, 1, kopf.length).setValues([kopf]);
    sh.setFrozenRows(1);
    return sh;
  }

  /** Kategorie merken: je Mandat und je Gegenseite (getrennt nach Einnahme und Ausgabe) */
  function merken(verlauf, b, kategorie) {
    if (!kategorie) return;
    if (b.mandat) verlauf.set(`m|${normal(b.mandat)}`, kategorie);
    if (b.gegenseite) verlauf.set(`g|${normal(b.gegenseite)}|${b.cent >= 0 ? '+' : '-'}`, kategorie);
  }

  /**
   * Vorschlag: wie zuletzt beim selben Mandat (derselbe Vertrag), sonst nach den Regeln, sonst wie zuletzt bei derselben
   * Gegenseite (ein Mitglied zahlt Beiträge und spendet – darum zählen die Stichworte vor der Gegenseite); sonst leer.
   * Eine Rücklastschrift gilt als Rückbuchung einer Einnahme.
   */
  function vorschlag(b, verlauf, regeln) {
    const rueck = /retoure|rücklastschrift|rueckgabe|rückgabe/i.test(b.vorgang);
    const plus = b.cent >= 0 || rueck;
    const mandat = b.mandat && verlauf.get(`m|${normal(b.mandat)}`);
    if (mandat) return mandat;
    const text = `${b.vorgang} ${b.gegenseite} ${b.zweck}`.toLowerCase();
    for (const r of regeln || []) {
      if ((r.nur === 'einnahmen' && !plus) || (r.nur === 'ausgaben' && plus)) continue;
      if ((r.stichworte || []).some((w) => w && text.indexOf(String(w).toLowerCase()) >= 0)) return r.kategorie;
    }
    return (b.gegenseite && verlauf.get(`g|${normal(b.gegenseite)}|${plus ? '+' : '-'}`)) || '';
  }

  function kassenbuchOeffnen(ss, e) {
    const sp = e.spalten || {};
    const sh = ss.getSheetByName(e.blatt) || ss.insertSheet(e.blatt);
    const bereich = sh.getDataRange();
    let werte = bereich.getValues();
    let formeln = bereich.getFormulas();
    let kopf = (werte[0] || []).map((x) => String(x == null ? '' : x).trim());
    if (!kopf.some(Boolean)) { // leeres Blatt: Kopfzeile nach den Einstellungen
      kopf = [sp.datum, sp.valuta, sp.vorgang, sp.gegenseite, sp.zweck].concat(sp.betrag ? [sp.betrag] : [sp.einnahme, sp.ausgabe])
        .concat([sp.kategorie, sp.mandat, sp.auszug, sp.kennung || 'Kennung']).filter(Boolean);
      sh.getRange(1, 1, 1, kopf.length).setValues([kopf]);
      sh.setFrozenRows(1);
      werte = [kopf];
      formeln = [kopf.map(() => '')];
    }
    const nk = kopf.map(normal);
    const spalte = (name) => (name ? nk.indexOf(normal(name)) : -1);
    const i = {};
    for (const k of ['datum', 'valuta', 'vorgang', 'gegenseite', 'zweck', 'betrag', 'einnahme', 'ausgabe', 'kategorie', 'mandat', 'auszug', 'kennung']) i[k] = spalte(sp[k]);
    if (i.datum < 0) throw new Error(`Im Blatt „${e.blatt}“ fehlt die Spalte „${sp.datum}“.`);
    if (i.betrag < 0 && (i.einnahme < 0 || i.ausgabe < 0)) {
      throw new Error(`Im Blatt „${e.blatt}“ fehlt eine Spalte für Beträge („${sp.betrag}“ oder „${sp.einnahme}“ und „${sp.ausgabe}“).`);
    }
    if (i.betrag >= 0) {
      i.einnahme = -1;
      i.ausgabe = -1;
    }
    if (i.kennung < 0) {
      i.kennung = kopf.length;
      sh.getRange(1, i.kennung + 1, 1, 1).setValues([[sp.kennung || 'Kennung']]);
    }
    const eigene = Array.from(new Set(Object.keys(i).map((k) => i[k]).filter((x) => x >= 0))).sort((x, y) => x - y);
    const betragVon = (z) => (i.betrag >= 0 ? cent(z[i.betrag]) || 0 : (cent(z[i.einnahme]) || 0) - Math.abs(cent(z[i.ausgabe]) || 0));
    const kennungen = new Set();
    const aehnliche = new Map(); // nur eingelesene Zeilen (mit Kennung) – von Hand Eingetragenes zählt nicht
    const verlauf = new Map();
    let letzte = 0;
    for (let r = 1; r < werte.length; r++) {
      const z = werte[r];
      if (eigene.some((c) => String(z[c] == null ? '' : z[c]) !== '' || (formeln[r] && formeln[r][c]))) letzte = r;
      const k = String(z[i.kennung] == null ? '' : z[i.kennung]).trim();
      if (k) kennungen.add(k);
      const datum = alsDatum(z[i.datum]);
      if (k && datum) {
        const a = aehnlich(datum, betragVon(z), i.gegenseite >= 0 ? z[i.gegenseite] : '', i.vorgang >= 0 ? z[i.vorgang] : '');
        aehnliche.set(a, (aehnliche.get(a) || 0) + 1);
      }
      if (i.kategorie >= 0) {
        merken(verlauf, {
          gegenseite: i.gegenseite >= 0 ? String(z[i.gegenseite] || '') : '',
          mandat: i.mandat >= 0 ? String(z[i.mandat] || '') : '',
          cent: betragVon(z),
        }, String(z[i.kategorie] == null ? '' : z[i.kategorie]).trim());
      }
    }
    return { sh, i, eigene, kennungen, aehnliche, verlauf, naechste: letzte + 2 };
  }

  /**
   * Neue Buchungen unten anfügen – nur in die eigenen Spalten; was in anderen Spalten steht, bleibt unberührt. Schon da ist
   * eine Buchung mit derselben Kennung oder – je Zeile im Kassenbuch nur einmal – mit Tag, Betrag und denselben Wörtern
   * der Gegenseite (zweiter Abgleich, V27).
   */
  function eintragen(kb, a, buchungen, e) {
    const frei = new Map(kb.aehnliche);
    const nehmen = (k) => {
      const n = frei.get(k) || 0;
      if (n) frei.set(k, n - 1);
      return n > 0;
    };
    const schluessel = (b) => aehnlich(b.datum, b.cent, b.gegenseite, b.vorgang);
    const offen = buchungen.filter((b) => {
      if (!kb.kennungen.has(b.kennung)) return true;
      nehmen(schluessel(b)); // dieselbe Zeile zählt nicht noch einmal für den zweiten Abgleich
      return false;
    });
    const neu = [];
    for (const b of offen) {
      if (kb.kennungen.has(b.kennung) || nehmen(schluessel(b))) continue;
      kb.kennungen.add(b.kennung);
      const kategorie = vorschlag(b, kb.verlauf, e.regeln);
      merken(kb.verlauf, b, kategorie);
      neu.push(Object.assign({ kategorie }, b));
    }
    for (const b of neu) kb.aehnliche.set(schluessel(b), (kb.aehnliche.get(schluessel(b)) || 0) + 1);
    if (!neu.length) return 0;
    const i = kb.i;
    const zeilen = neu.map((b) => {
      const w = {};
      w[i.datum] = b.datum;
      w[i.valuta] = b.valuta || '';
      w[i.vorgang] = b.vorgang;
      w[i.gegenseite] = b.gegenseite;
      w[i.zweck] = b.zweck;
      w[i.betrag] = b.cent / 100;
      w[i.einnahme] = b.cent > 0 ? b.cent / 100 : '';
      w[i.ausgabe] = b.cent < 0 ? -b.cent / 100 : '';
      w[i.kategorie] = b.kategorie;
      w[i.mandat] = b.mandat;
      w[i.auszug] = a.bezeichnung;
      w[i.kennung] = b.kennung;
      return kb.eigene.map((c) => (w[c] == null ? '' : w[c]));
    });
    // zusammenhängende eigene Spalten in einem Schritt schreiben
    for (let k = 0; k < kb.eigene.length;) {
      let bis = k;
      while (bis + 1 < kb.eigene.length && kb.eigene[bis + 1] === kb.eigene[bis] + 1) bis++;
      kb.sh.getRange(kb.naechste, kb.eigene[k] + 1, zeilen.length, bis - k + 1).setValues(zeilen.map((z) => z.slice(k, bis + 1)));
      k = bis + 1;
    }
    for (const c of [i.datum, i.valuta]) if (c >= 0) kb.sh.getRange(kb.naechste, c + 1, zeilen.length, 1).setNumberFormat(DATUM);
    for (const c of [i.betrag, i.einnahme, i.ausgabe]) if (c >= 0) kb.sh.getRange(kb.naechste, c + 1, zeilen.length, 1).setNumberFormat(EURO);
    kb.naechste += zeilen.length;
    return zeilen.length;
  }

  // ── Protokoll und Prüfungen ─────────────────────────────────────────────────────────────────────────────────────
  function protokollLesen(sh) {
    const werte = sh.getDataRange().getValues();
    const k = (werte[0] || []).map(normal);
    const c = (n) => k.indexOf(normal(n));
    const [iId, iVon, iBis, iNeu, iStatus, iKonto] = [c('Datei-ID'), c('Von'), c('Bis'), c('Neuer Saldo'), c('Status'), c('Konto')];
    const ids = new Set();
    const auszuege = [];
    for (const z of werte.slice(1)) {
      const id = String(z[iId] == null ? '' : z[iId]).trim();
      if (id) ids.add(id);
      const bis = alsDatum(z[iBis]);
      if (/^eingelesen/i.test(String(z[iStatus] || '')) && bis && cent(z[iNeu]) != null) {
        auszuege.push({ von: iVon >= 0 ? alsDatum(z[iVon]) : null, bis, neu: cent(z[iNeu]), konto: String(z[iKonto] || '') });
      }
    }
    return { ids, auszuege };
  }

  function pruefen(a, e) {
    if (e.iban && a.iban && ibanNormal(e.iban) !== a.iban) return `anderes Konto (${kontoKurz(a.iban)}) – eingestellt ist ${kontoKurz(e.iban)}`;
    if (a.quelle === 'pdf') {
      const summe = a.buchungen.reduce((s, b) => s + b.cent, 0);
      if (a.alt + summe !== a.neu) {
        return `Summe stimmt nicht: alter Saldo ${euro(a.alt)} + Buchungen ${euro(summe)} ergibt nicht den neuen Saldo ${euro(a.neu)} – nichts eingelesen`;
      }
    } else if (!a.buchungen.length) return 'keine Buchungen gefunden';
    return '';
  }

  /**
   * Hinweis, wenn der alte Saldo nicht zum neuen Saldo des Auszugs davor passt. Davor heißt: endet spätestens am ersten Tag
   * (Auszüge der Bank schließen am selben Tag an). Beginnt die Datei mitten in einer schon eingelesenen (Umsätze mit
   * frei gewähltem Zeitraum, V27), gibt es keine Lücke zu melden – die Kennungen halten das Kassenbuch frei von Doppelten.
   */
  function lueckeVor(a, auszuege) {
    if (a.alt == null || !a.von) return '';
    const konto = kontoKurz(a.iban);
    const passend = auszuege.filter((x) => !x.konto || !konto || x.konto === konto);
    if (passend.some((x) => x.von && x.von < a.von && x.bis > a.von)) return '';
    let vor = null;
    for (const x of passend) {
      if (x.bis <= a.von && (!vor || x.bis > vor.bis)) vor = x;
    }
    if (!vor || vor.neu === a.alt) return '';
    // am selben Tag: Umsätze beginnen mit dem Stand am Morgen – passt der Stand nach den Buchungen dieses Tages?
    if (vor.bis.getTime() === a.von.getTime() && a.buchungen.reduce((s, b) => s + (b.datum <= vor.bis ? b.cent : 0), a.alt) === vor.neu) return '';
    return `Lücke: Der alte Saldo (${euro(a.alt)}) passt nicht zum neuen Saldo des Auszugs bis ${datumText(vor.bis)} (${euro(vor.neu)}) – fehlt ein Auszug?`;
  }

  function protokollZeile(d, a, neu, status, jetzt) {
    return [d.name, d.id, jetzt, a ? kontoKurz(a.iban) : '', a ? a.bezeichnung : '', a && a.von ? a.von : '', a && a.bis ? a.bis : '',
      a && a.alt != null ? a.alt / 100 : '', a && a.neu != null ? a.neu / 100 : '', a ? a.buchungen.length : '', a ? neu : '', status];
  }

  // ── Ablauf ──────────────────────────────────────────────────────────────────────────────────────────────────────
  /** PDF- und CSV-Dateien im Ordner, nach Namen sortiert; die Bytes werden erst bei Bedarf geholt */
  function dateienImOrdner(id) {
    if (!id) throw new Error('Bitte in AUSZUG_EINSTELLUNGEN die ID des Ordners mit den Kontoauszügen eintragen.');
    const liste = [];
    const it = DriveApp.getFolderById(id).getFiles();
    while (it.hasNext()) {
      const f = it.next();
      const name = f.getName();
      const mime = f.getMimeType();
      const typ = mime === 'application/pdf' || /\.pdf$/i.test(name) ? 'pdf' : mime === 'text/csv' || /\.csv$/i.test(name) ? 'csv' : '';
      if (typ) liste.push({ id: f.getId(), name, typ, bytes: () => f.getBlob().getBytes() });
    }
    return liste.sort((x, y) => x.name.localeCompare(y.name, 'de'));
  }

  /** Neue Dateien einlesen: prüfen, ins Kassenbuch eintragen, im Blatt „Kontoauszüge“ vermerken */
  function einlesen(ss, e, dateien, jetzt) {
    const name = e.protokoll || 'Kontoauszüge';
    const prot = blattMitKopf(ss, name, KOPF_PROTOKOLL);
    const bisher = protokollLesen(prot);
    const zeilen = [];
    const gelesen = [];
    for (const d of dateien) {
      if (bisher.ids.has(d.id)) continue;
      try {
        const a = d.typ === 'csv' ? csvDatei(d.bytes(), d.name) : postbankPdf(d.bytes());
        a.datei = d;
        gelesen.push(a);
      } catch (err) {
        zeilen.push(protokollZeile(d, null, 0, `Fehler: ${err.message}`, jetzt));
      }
    }
    gelesen.sort((x, y) => (x.von || 0) - (y.von || 0));
    const ab = alsDatum(e.ab);
    let kb = null;
    let neu = 0;
    let auszuege = 0;
    let luecken = 0;
    for (const a of gelesen) {
      const fehler = pruefen(a, e);
      if (fehler) {
        zeilen.push(protokollZeile(a.datei, a, 0, `Fehler: ${fehler}`, jetzt));
        continue;
      }
      if (!kb) kb = kassenbuchOeffnen(ss, e);
      const buchungen = a.buchungen.filter((b) => !ab || b.datum >= ab);
      const n = eintragen(kb, a, buchungen, e);
      const luecke = lueckeVor(a, bisher.auszuege);
      if (a.neu != null) bisher.auszuege.push({ von: a.von, bis: a.bis, neu: a.neu, konto: kontoKurz(a.iban) });
      let status = 'eingelesen';
      if (buchungen.length < a.buchungen.length) status += ` – ${a.buchungen.length - buchungen.length} vor dem ${datumText(ab)} ausgelassen`;
      if (n < buchungen.length) status += ` – ${n ? `${buchungen.length - n} standen` : 'alle standen'} schon im Kassenbuch`;
      if (luecke) {
        status += ` – ${luecke}`;
        luecken++;
      }
      zeilen.push(protokollZeile(a.datei, a, n, status, jetzt));
      neu += n;
      auszuege++;
    }
    if (zeilen.length) {
      const start = prot.getLastRow() + 1;
      prot.getRange(start, 1, zeilen.length, KOPF_PROTOKOLL.length).setValues(zeilen);
      prot.getRange(start, 3, zeilen.length, 1).setNumberFormat('dd.mm.yyyy hh:mm');
      prot.getRange(start, 6, zeilen.length, 2).setNumberFormat(DATUM);
      prot.getRange(start, 8, zeilen.length, 2).setNumberFormat(EURO);
    }
    const fehler = zeilen.filter((z) => /^Fehler/.test(z[11])).length;
    const teile = [];
    if (auszuege) teile.push(`${auszuege === 1 ? '1 Auszug' : `${auszuege} Auszüge`} eingelesen, ${neu === 1 ? '1 Buchung' : `${neu} Buchungen`} neu im Kassenbuch.`);
    if (luecken) teile.push(`Hinweis auf eine Lücke – siehe Blatt „${name}“.`);
    if (fehler) teile.push(`${fehler === 1 ? '1 Datei' : `${fehler} Dateien`} mit Fehler – siehe Blatt „${name}“.`);
    if (!teile.length) teile.push('Keine neuen Kontoauszüge im Ordner.');
    return { neu, auszuege, fehler, luecken, text: teile.join(' ') };
  }

  return { einlesen, dateienImOrdner, postbankPdf, csvDatei, vorschlag, cent };
})();

export { PdfText, Kontoauszug };
