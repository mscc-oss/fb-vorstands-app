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
