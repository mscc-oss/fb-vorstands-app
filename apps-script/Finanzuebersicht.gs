/**
 * Finanzübersicht für die Vorstands-App (V6 in docs/ENTSCHEIDUNGEN.md)
 * =====================================================================
 * Läuft im Kassenbuch (Google Tabelle) im Konto des Kassenwarts und schreibt einmal am Tag NUR Summen in die
 * Tabelle „Finanzübersicht“ in der Ablage „Vorstand“:
 *   Blatt „Stand“:      verband | stand | kontostand | einnahmenJahr | ausgabenJahr | offeneBeitraege | offenerBetrag
 *   Blatt „Kategorien“: verband | jahr | kategorie | einnahmen | ausgaben
 * Einzelbuchungen, Namen und Beitragsstände einzelner Personen verlassen das Kassenbuch nie.
 * AHV und HBV haben je ein Kassenbuch mit eigener Kopie dieses Skripts; jede ersetzt nur ihre eigenen Zeilen.
 * Kommen die Buchungen aus den Kontoauszügen (Kontoauszuege.gs, V24), gilt als Stand das Ende des letzten Auszugs.
 *
 * Einrichten (einmal je Kassenbuch):
 *  1. Im Kassenbuch: Erweiterungen → Apps Script, diesen Text einfügen, speichern.
 *  2. Unten in EINSTELLUNGEN Verband, ID der Finanzübersicht und die Spaltennamen anpassen.
 *  3. Oben die Funktion „einrichten“ auswählen und ausführen (Berechtigungen bestätigen). Sie legt den täglichen
 *     Lauf an und schreibt gleich die erste Übersicht.
 *  4. In der Vorstands-App unter „Finanzen“ nachsehen.
 * Getestet mit nachgebauten Tabellen: tests/finanzuebersicht.test.mjs
 */

const EINSTELLUNGEN = {
  verband: 'AHV', // 'AHV' oder 'HBV' – so erscheint es in der App
  finanzuebersicht: '', // ID der Tabelle „Finanzübersicht“: …/spreadsheets/d/<ID>/edit
  blatt: 'Kassenbuch', // Blatt mit den Buchungen (eine Zeile je Buchung, Kopfzeile in Zeile 1)
  spalten: {
    datum: 'Datum',
    kategorie: 'Kategorie',
    betrag: 'Betrag', // eine Spalte: positiv = Einnahme, negativ = Ausgabe …
    einnahme: '', // … oder zwei Spalten: hier „Einnahme“
    ausgabe: '', //     und hier „Ausgabe“ eintragen und „betrag“ leer lassen
  },
  anfangsbestand: 0, // Kontostand vor der ersten Buchung im Blatt
  beitraege: { // freiwillig: Beitragsabgleich
    blatt: '', // z. B. 'Beiträge' – leer = keine offenen Beiträge melden
    offen: 'Offen', // Spalte mit dem offenen Betrag je Mitglied
  },
  jahre: 3, // so viele Jahre nach Kategorien (das laufende eingerechnet)
  kontoauszuege: 'Kontoauszüge', // Blatt von Kontoauszuege.gs – gibt es das Blatt, ist der Stand das Ende des letzten Auszugs
  stunde: 5, // Uhrzeit des täglichen Laufs (beim zweiten Kassenbuch am besten eine andere)
};

const KOPF_STAND = ['verband', 'stand', 'kontostand', 'einnahmenJahr', 'ausgabenJahr', 'offeneBeitraege', 'offenerBetrag'];
const KOPF_KATEGORIEN = ['verband', 'jahr', 'kategorie', 'einnahmen', 'ausgaben'];

/** Einmal ausführen: täglichen Lauf anlegen und gleich die erste Übersicht schreiben */
function einrichten() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'aktualisieren')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('aktualisieren').timeBased().everyDays(1).atHour(EINSTELLUNGEN.stunde).create();
  aktualisieren();
}

/** Täglicher Lauf */
function aktualisieren() {
  const e = EINSTELLUNGEN;
  if (!e.finanzuebersicht) throw new Error('Bitte in EINSTELLUNGEN die ID der Finanzübersicht eintragen.');
  const summen = summenBerechnen(SpreadsheetApp.getActiveSpreadsheet(), e, new Date());
  uebersichtSchreiben(SpreadsheetApp.openById(e.finanzuebersicht), e.verband, summen);
  console.log(`Finanzübersicht ${e.verband}: Kontostand ${summen.stand[2]}, ${summen.kategorien.length} Zeilen nach Kategorien`);
}

/** Buchungen lesen und zusammenfassen – ohne Namen und ohne Einzelbuchungen */
function summenBerechnen(ss, e, jetzt) {
  const sh = ss.getSheetByName(e.blatt);
  if (!sh) throw new Error(`Blatt „${e.blatt}“ gibt es im Kassenbuch nicht.`);
  const werte = sh.getDataRange().getValues();
  const kopf = (werte[0] || []).map(normal);
  const spalte = (name) => (name ? kopf.indexOf(normal(name)) : -1);
  const s = e.spalten;
  const iDatum = spalte(s.datum);
  const iKat = spalte(s.kategorie);
  const iBetrag = spalte(s.betrag);
  const iEin = spalte(s.einnahme);
  const iAus = spalte(s.ausgabe);
  if (iDatum < 0) throw new Error(`Spalte „${s.datum}“ nicht gefunden (Kopfzeile: ${(werte[0] || []).join(', ')}).`);
  if (iBetrag < 0 && iEin < 0 && iAus < 0) throw new Error('Keine Spalte mit Beträgen gefunden – bitte EINSTELLUNGEN.spalten prüfen.');
  const jahr = jetzt.getFullYear();
  let stand = zahl(e.anfangsbestand);
  let einJahr = 0;
  let ausJahr = 0;
  const kat = {};
  for (const z of werte.slice(1)) {
    const d = alsDatum(z[iDatum]);
    if (!d) continue;
    let ein = 0;
    let aus = 0;
    if (iBetrag >= 0) {
      const b = zahl(z[iBetrag]);
      if (b >= 0) ein = b;
      else aus = -b;
    } else {
      ein = iEin >= 0 ? Math.abs(zahl(z[iEin])) : 0;
      aus = iAus >= 0 ? Math.abs(zahl(z[iAus])) : 0;
    }
    if (!ein && !aus) continue;
    stand += ein - aus;
    const j = d.getFullYear();
    if (j === jahr) {
      einJahr += ein;
      ausJahr += aus;
    }
    if (j > jahr - e.jahre && j <= jahr) {
      const name = (iKat >= 0 && String(z[iKat] || '').trim()) || 'Sonstiges';
      const k = `${j}|${name}`;
      kat[k] = kat[k] || { jahr: j, kategorie: name, ein: 0, aus: 0 };
      kat[k].ein += ein;
      kat[k].aus += aus;
    }
  }
  const offen = offeneBeitraege(ss, e);
  return {
    stand: [e.verband, datumText(standDatum(ss, e, jetzt)), runden(stand), runden(einJahr), runden(ausJahr), offen.anzahl, runden(offen.betrag)],
    kategorien: Object.values(kat)
      .sort((a, b) => b.jahr - a.jahr || a.kategorie.localeCompare(b.kategorie, 'de'))
      .map((k) => [e.verband, k.jahr, k.kategorie, runden(k.ein), runden(k.aus)]),
  };
}

/** Stand der Zahlen: heute – oder, wenn Kontoauszuege.gs Auszüge eingelesen hat, das Ende des letzten Auszugs */
function standDatum(ss, e, jetzt) {
  const sh = e.kontoauszuege ? ss.getSheetByName(e.kontoauszuege) : null;
  if (!sh) return jetzt;
  const werte = sh.getDataRange().getValues();
  const kopf = (werte[0] || []).map(normal);
  const iBis = kopf.indexOf('bis');
  const iStatus = kopf.indexOf('status');
  let bis = null;
  for (const z of werte.slice(1)) {
    if (iBis < 0 || (iStatus >= 0 && !/^eingelesen/i.test(String(z[iStatus] || '')))) continue;
    const d = alsDatum(z[iBis]);
    if (d && (!bis || d > bis)) bis = d;
  }
  return bis && bis < jetzt ? bis : jetzt;
}

/** Beitragsabgleich: nur Anzahl und Summe der offenen Beträge, keine Namen */
function offeneBeitraege(ss, e) {
  const b = e.beitraege || {};
  if (!b.blatt) return { anzahl: 0, betrag: 0 };
  const sh = ss.getSheetByName(b.blatt);
  if (!sh) throw new Error(`Blatt „${b.blatt}“ (Beitragsabgleich) gibt es im Kassenbuch nicht.`);
  const werte = sh.getDataRange().getValues();
  const i = (werte[0] || []).map(normal).indexOf(normal(b.offen));
  if (i < 0) throw new Error(`Spalte „${b.offen}“ im Blatt „${b.blatt}“ nicht gefunden.`);
  let anzahl = 0;
  let betrag = 0;
  for (const z of werte.slice(1)) {
    const v = zahl(z[i]);
    if (v > 0.004) {
      anzahl++;
      betrag += v;
    }
  }
  return { anzahl, betrag };
}

/** Nur die eigenen Zeilen ersetzen – die des anderen Verbands bleiben stehen */
function uebersichtSchreiben(ziel, verband, summen) {
  const eigen = (z) => String(z[0] || '').trim().toUpperCase() === String(verband).trim().toUpperCase();
  const stand = blattMitKopf(ziel, 'Stand', KOPF_STAND);
  const zeilenStand = stand.getDataRange().getValues().slice(1).filter((z) => String(z[0] || '').trim() && !eigen(z));
  ersetzen(stand, KOPF_STAND, zeilenStand.concat([summen.stand]));
  const kategorien = blattMitKopf(ziel, 'Kategorien', KOPF_KATEGORIEN);
  const zeilenKat = kategorien.getDataRange().getValues().slice(1).filter((z) => String(z[0] || '').trim() && !eigen(z));
  ersetzen(kategorien, KOPF_KATEGORIEN, zeilenKat.concat(summen.kategorien));
}

function blattMitKopf(ss, name, kopf) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.getRange(1, 1, 1, kopf.length).setValues([kopf]);
  return sh;
}

function ersetzen(sh, kopf, zeilen) {
  const alt = sh.getLastRow();
  if (alt > 1) sh.getRange(2, 1, alt - 1, Math.max(kopf.length, sh.getLastColumn())).clearContent();
  if (zeilen.length) sh.getRange(2, 1, zeilen.length, kopf.length).setValues(zeilen.map((z) => kopf.map((_, i) => (z[i] === undefined ? '' : z[i]))));
}

function normal(s) {
  return String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]/g, '');
}

/** Zahl aus 1234.5, „1.234,56“, „-350 €“ */
function zahl(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  let s = String(v || '').replace(/[€\s]/g, '');
  if (!s) return 0;
  if (/,\d{1,2}$/.test(s) || (s.indexOf(',') >= 0 && s.indexOf('.') < 0)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return isFinite(n) ? n : 0;
}

/** Datum: Datumszellen kommen in Apps Script als Date; sonst „31.12.2026“ oder „2026-12-31“ */
function alsDatum(v) {
  if (v instanceof Date) return isNaN(v) ? null : v;
  const s = String(v || '').trim();
  let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
  if (m) {
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    return new Date(y, Number(m[2]) - 1, Number(m[1]));
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function datumText(d) {
  return Utilities.formatDate(d, 'Europe/Berlin', 'yyyy-MM-dd');
}

function runden(n) {
  return Math.round(n * 100) / 100;
}
