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
