// Fortlaufendes Protokoll-Dokument (V16)
// =====================================
// Ein Google Doc für alle Sitzungen: Für jede neue Sitzung hängt die App unten einen Abschnitt an – Überschrift,
// Tagesordnung, „Anwesend“, eine leere Zeile für die gemeinsamen Notizen und einen Block für Ergebnisse, Beschlüsse und
// Aufgaben. Was die App später ändert, steht in eigenen benannten Bereichen („fbv:<Sitzung>:<Teil>“) und kommt aus der
// App (dort gepflegt, im Dokument nur gespiegelt); alles andere im Dokument – vor allem die Notizen – schreiben
// Menschen, und die App fasst es nie an.
//
// Wie Google benannte Bereiche behandelt, wenn genau an ihrem Rand Text eingefügt wird, ist nicht beschrieben. Darum
// verlässt sich die App auf keins von beidem: Vor jedem Überschreiben prüft sie, ob im Bereich nur ihre eigenen Zeilen
// stehen (fremde am Rand bleiben draußen, fremde mittendrin lassen den Teil unangetastet), und nach einem neuen
// Abschnitt rückt sie Bereiche davor zurecht, falls Google sie bis in den neuen Abschnitt verlängert hat. Jeder
// Abschnitt endet mit einer leeren Zeile, damit der nächste nicht direkt an einem Bereich ansetzt.
//
// Hier ist alles rein (ohne Google): Texte und Anfragen für documents.batchUpdate bauen, Antworten von documents.get
// auswerten. Indizes zählen wie bei Google in UTF-16-Einheiten – genau wie String.length in JavaScript.
// Geprüft in tests/vorstand-protokolldok.test.mjs; den Wächter dafür regelt js/vorstand/waechter.js.
import { alsDatum, topsVon } from './logik.js';
import { fDateLong, fTime, fDate } from '../lib/dates.js';

export const TEILE = ['kopf', 'tagesordnung', 'anwesend', 'ergebnisse'];
export const bereichName = (sitzungId, teil) => `fbv:${sitzungId}:${teil}`;
export const PLATZHALTER = 'Trägt die Vorstands-App beim Speichern des Protokolls ein.';
export const EINLEITUNG = 'Fortlaufendes Protokoll des Vorstands. Für jede Sitzung hängt die Vorstands-App unten einen Abschnitt an. '
  + 'Unter „Notizen“ schreibt ihr gemeinsam. Überschrift, Tagesordnung, Anwesende sowie Ergebnisse, Beschlüsse und Aufgaben '
  + 'trägt die App ein und hält sie aktuell – diese Teile bitte in der App ändern.';
const LEER = '–';
const eigen = (name) => /^fbv:[\w-]+:[a-z]+$/.test(name);

/** So heißen die Teile in Meldungen */
export const TEIL_NAMEN = { kopf: 'Überschrift', tagesordnung: 'Tagesordnung', anwesend: 'Anwesend', ergebnisse: 'Ergebnisse, Beschlüsse und Aufgaben' };

/** Überschrift des Abschnitts: „Vorstandssitzung · Montag, 15. Februar 2027, 19:30 Uhr · Haus“ */
export function kopfText(s) {
  const d = alsDatum(s.beginn);
  const zeit = d && /T\d{1,2}:\d{2}/.test(String(s.beginn)) ? `, ${fTime(d)} Uhr` : '';
  return [s.titel || 'Sitzung', d ? `${fDateLong(d)}${zeit}` : '', s.ort || ''].filter(Boolean).join(' · ');
}

/** Tagesordnung als nummerierte Zeilen (einfacher Text, damit das Ersetzen keine Listenformate mitnehmen muss) */
export function tagesordnungText(tops = []) {
  return tops.length ? tops.map((t, i) => `${i + 1}. ${t.titel}${t.dauerMin ? ` (${t.dauerMin} Min.)` : ''}`).join('\n') : LEER;
}

const name = (email, personen) => personen.find((p) => p.email === String(email || '').toLowerCase())?.name || email;

/** „Anwesend“: Namen statt E-Mail-Adressen; Gäste wie eingetragen */
export function anwesendText(s, personen = []) {
  const liste = String(s.anwesend || '').split(/[,;]+/).map((x) => x.trim()).filter(Boolean).map((x) => name(x, personen));
  return liste.length ? liste.join(', ') : LEER;
}

const stimmen = (b) => `${b.angenommen === 'nein' ? 'abgelehnt' : 'angenommen'}; ${b.ja || 0} ja, ${b.nein || 0} nein, ${b.enthaltung || 0} Enthaltungen`;

/** Ergebnisse, Beschlüsse und Aufgaben je Punkt der Tagesordnung – eine Zeile je Eintrag */
export function ergebnisseText({ sitzung, tagesordnung = [], beschluesse = [], aufgaben = [], personen = [] }) {
  const zeilen = [];
  topsVon(tagesordnung, sitzung.id).forEach((t, i) => {
    zeilen.push(`TOP ${i + 1}: ${t.titel}`);
    if (String(t.ergebnis || '').trim()) zeilen.push(`Ergebnis: ${String(t.ergebnis).trim()}`);
    for (const b of beschluesse.filter((x) => x.sitzungId === sitzung.id && x.topId === t.id)) zeilen.push(`Beschluss: ${b.text} (${stimmen(b)})`);
    for (const a of aufgaben.filter((x) => x.sitzungId === sitzung.id && x.topId === t.id)) {
      const wer = a.verantwortlich ? name(a.verantwortlich, personen) : 'offen';
      const bis = alsDatum(a.faellig) ? `, bis ${fDate(alsDatum(a.faellig))}` : '';
      zeilen.push(`Aufgabe: ${a.titel} (${wer}${bis})`);
    }
  });
  return zeilen.length ? zeilen.join('\n').replace(/\n+$/, '') : LEER;
}

/** Index nach dem letzten Zeichen des Dokuments (erster Reiter) */
export function dokEnde(dok) {
  const c = dok?.body?.content || [];
  return c.length ? c[c.length - 1].endIndex : 1;
}

const absaetze = (dok) => (dok?.body?.content || []).filter((c) => c.paragraph);
const absatzText = (a) => (a.paragraph.elements || []).map((e) => e.textRun?.content || '').join('');

/** Ist der letzte Absatz leer (neues Dokument, Leerzeile am Ende eines Abschnitts)? Dann schreibt die App direkt hinein. */
export const letzterAbsatzLeer = (dok) => {
  const a = absaetze(dok);
  return !a.length || absatzText(a[a.length - 1]) === '\n';
};

/** Ganz neues Dokument (nur ein leerer Absatz)? Dann kommt oben eine kurze Erklärung hin. */
export const dokLeer = (dok) => {
  const c = (dok?.body?.content || []).filter((x) => !x.sectionBreak);
  return c.length <= 1 && c.every((x) => x.paragraph && absatzText(x) === '\n');
};

/** Text zwischen zwei Positionen – oder null, wenn dort mehr als Text steht (Tabelle, Bild …) */
export function textIn(dok, start, end) {
  let text = '';
  for (const el of dok?.body?.content || []) {
    const s = el.startIndex ?? 0;
    if (el.endIndex <= start || s >= end) continue;
    if (!el.paragraph) return null;
    for (const e of el.paragraph.elements || []) {
      if (e.endIndex <= start || e.startIndex >= end) continue;
      if (!e.textRun) return null;
      text += e.textRun.content.slice(Math.max(start, e.startIndex) - e.startIndex, Math.min(end, e.endIndex) - e.startIndex);
    }
  }
  return text.length === end - start ? text : null;
}

/** Bereiche einer Sitzung: { kopf: { start, end }, … } – je Name die erste Spanne */
export function bereicheVon(dok, sitzungId) {
  const out = {};
  for (const teil of TEILE) {
    const r = dok?.namedRanges?.[bereichName(sitzungId, teil)]?.namedRanges?.[0]?.ranges?.[0];
    if (r && Number.isFinite(r.startIndex) && Number.isFinite(r.endIndex)) out[teil] = { start: r.startIndex, end: r.endIndex };
  }
  return out;
}

/** Kennung der Überschrift, die bei `index` beginnt – für den Link direkt zum Abschnitt */
export function ueberschriftBei(dok, index) {
  const a = absaetze(dok).find((x) => x.startIndex === index || (x.startIndex <= index && index < x.endIndex));
  return a?.paragraph?.paragraphStyle?.headingId || '';
}

/** Link zum Abschnitt: Dokument-ID und Überschrift stehen in der Sitzung unter `protokollId` („<Doc>#heading=h.…“) */
export function abschnittLink(protokollId) {
  const [doc, anker] = String(protokollId || '').split('#');
  return doc ? `https://docs.google.com/document/d/${encodeURIComponent(doc)}/edit${anker ? `#${anker}` : ''}` : '';
}

const bereich = (startIndex, endIndex) => ({ startIndex, endIndex });

/**
 * Neuer Abschnitt am Ende des Dokuments. Was der eingefügte Text vom Absatz davor erben würde (Überschrift, Liste,
 * fett), setzt die App zuerst zurück. Liefert die Anfragen und wo die Überschrift beginnt.
 */
export function abschnittAnfragen({ sitzung, tops = [], ende, leer = false, einleitung = false }) {
  // Eine „Zeile“ kann mehrere Absätze umfassen (die Tagesordnung); Positionen zählen über ihre Länge
  const zeilen = einleitung ? [{ text: EINLEITUNG, art: 'einleitung' }] : [];
  zeilen.push({ text: kopfText(sitzung), art: 'kopf' });
  zeilen.push({ text: 'Tagesordnung', art: 'fett' });
  zeilen.push({ text: tagesordnungText(tops), art: 'tagesordnung' });
  zeilen.push({ text: `Anwesend: ${LEER}`, art: 'anwesend' });
  zeilen.push({ text: 'Notizen', art: 'h3' });
  zeilen.push({ text: '', art: 'notizen' });
  zeilen.push({ text: 'Ergebnisse, Beschlüsse und Aufgaben', art: 'h3' });
  zeilen.push({ text: PLATZHALTER, art: 'ergebnisse' });
  zeilen.push({ text: '', art: 'abstand' }); // der nächste Abschnitt beginnt in dieser Leerzeile, nicht am Bereich davor

  const vorne = leer ? '' : '\n';
  const einfuegen = ende - 1; // vor dem letzten Zeilenende des Dokuments
  const text = vorne + zeilen.map((z) => z.text).join('\n');
  let pos = einfuegen + vorne.length;
  for (const z of zeilen) {
    z.start = pos;
    z.end = pos + z.text.length; // ohne Zeilenende
    pos = z.end + 1;
  }
  const von = zeilen[0].start;
  const bis = zeilen[zeilen.length - 1].end + 1;
  const req = [
    { insertText: { location: { index: einfuegen }, text } },
    { updateParagraphStyle: { range: bereich(von, bis), paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: 'namedStyleType' } },
    { deleteParagraphBullets: { range: bereich(von, bis) } },
    { updateTextStyle: { range: bereich(von, bis - 1), textStyle: {}, fields: 'bold,italic,underline,strikethrough' } },
  ];
  const k = zeilen.find((x) => x.art === 'kopf');
  for (const z of zeilen.filter((x) => x.art === 'einleitung')) req.push({ updateTextStyle: { range: bereich(z.start, z.end), textStyle: { italic: true }, fields: 'italic' } });
  req.push({ updateParagraphStyle: { range: bereich(k.start, k.end + 1), paragraphStyle: { namedStyleType: 'HEADING_2' }, fields: 'namedStyleType' } });
  for (const z of zeilen.filter((x) => x.art === 'h3')) {
    req.push({ updateParagraphStyle: { range: bereich(z.start, z.end + 1), paragraphStyle: { namedStyleType: 'HEADING_3' }, fields: 'namedStyleType' } });
  }
  for (const z of zeilen.filter((x) => x.art === 'fett')) req.push({ updateTextStyle: { range: bereich(z.start, z.end), textStyle: { bold: true }, fields: 'bold' } });
  const anw = zeilen.find((x) => x.art === 'anwesend');
  const label = 'Anwesend:'.length;
  req.push({ updateTextStyle: { range: bereich(anw.start, anw.start + label), textStyle: { bold: true }, fields: 'bold' } });
  req.push({ createNamedRange: { name: bereichName(sitzung.id, 'kopf'), range: bereich(k.start, k.end) } });
  const to = zeilen.find((x) => x.art === 'tagesordnung');
  req.push({ createNamedRange: { name: bereichName(sitzung.id, 'tagesordnung'), range: bereich(to.start, to.end) } });
  req.push({ createNamedRange: { name: bereichName(sitzung.id, 'anwesend'), range: bereich(anw.start + label + 1, anw.end) } });
  const erg = zeilen.find((x) => x.art === 'ergebnisse');
  req.push({ createNamedRange: { name: bereichName(sitzung.id, 'ergebnisse'), range: bereich(erg.start, erg.end) } });
  return { requests: req, kopfStart: k.start };
}

/** Zeilen, die die App selbst in einen Teil schreibt – alles andere stammt von Menschen */
const APP_ZEILE = {
  kopf: (z) => !!z.trim(),
  tagesordnung: (z) => /^\d+\. \S/.test(z) || z === LEER,
  anwesend: (z) => !!z.trim(),
  ergebnisse: (z) => /^(TOP \d+: |Ergebnis: |Beschluss: |Aufgabe: )/.test(z) || z === LEER || z === PLATZHALTER,
};
const EINZEILIG = new Set(['kopf', 'anwesend']);

/**
 * Vor dem Überschreiben: Steht in den Bereichen nur, was die App geschrieben hat? Fremde Zeilen am Anfang oder Ende
 * (dort tippen Menschen weiter, und vielleicht zählt Google das zum Bereich) bleiben draußen – der Bereich wird
 * gekürzt. Fremdes mittendrin, Tabellen oder Bilder: Dieser Teil bleibt unangetastet (`fremd`). Ein Bereich aus
 * mehreren Stücken wird auf das erste gekürzt, denn beim Ersetzen löscht Google die übrigen samt Inhalt.
 * Liefert { bereiche: { teil: { start, end } } nach dem Kürzen, kuerzen: Anfragen, fremd: [teil] }.
 */
export function bereichePruefen(dok, sitzungId, teile = TEILE) {
  const bereiche = {};
  const kuerzen = [];
  const fremd = [];
  for (const teil of teile) {
    const name = bereichName(sitzungId, teil);
    const eintraege = dok?.namedRanges?.[name]?.namedRanges || [];
    const spannen = eintraege.flatMap((n) => n.ranges || [])
      .filter((r) => Number.isFinite(r.startIndex) && Number.isFinite(r.endIndex)).sort((a, b) => a.startIndex - b.startIndex);
    if (!spannen.length) continue;
    const erste = spannen[0];
    const text = textIn(dok, erste.startIndex, erste.endIndex);
    if (text === null) { fremd.push(teil); continue; }
    const zeilen = text.split('\n');
    const passt = APP_ZEILE[teil];
    let von = 0;
    let bis = EINZEILIG.has(teil) ? 1 : zeilen.length;
    while (von < bis && !passt(zeilen[von])) von++;
    while (bis > von && !passt(zeilen[bis - 1])) bis--;
    if (bis <= von || (EINZEILIG.has(teil) && von > 0) || zeilen.slice(von, bis).some((z) => !passt(z))) { fremd.push(teil); continue; }
    const start = erste.startIndex + zeilen.slice(0, von).reduce((n, z) => n + z.length + 1, 0);
    const end = start + zeilen.slice(von, bis).join('\n').length;
    bereiche[teil] = { start, end };
    if (start !== erste.startIndex || end !== erste.endIndex || spannen.length > 1) {
      kuerzen.push({ deleteNamedRange: { name } }, { createNamedRange: { name, range: bereich(start, end) } });
    }
  }
  return { bereiche, kuerzen, fremd };
}

/**
 * Nach einem neuen Abschnitt: Bereiche, die es vorher schon gab, liegen vor dem Einfügepunkt und müssen unverändert
 * sein. Hat Google einen am Rand verlängert (bis in den neuen Abschnitt), wird er auf die alte Spanne zurückgesetzt.
 * Nur sinnvoll, wenn zwischen `vorher` und `nachher` niemand sonst geschrieben hat.
 */
export function grenzenReparieren(vorher, nachher) {
  const req = [];
  for (const [name, eintrag] of Object.entries(vorher?.namedRanges || {})) {
    if (!eigen(name)) continue;
    const alt = eintrag.namedRanges?.[0]?.ranges?.[0];
    const jetzt = nachher?.namedRanges?.[name]?.namedRanges || [];
    const neu = jetzt[0]?.ranges?.[0];
    if (!alt || (jetzt.length === 1 && jetzt[0].ranges?.length === 1 && neu.startIndex === alt.startIndex && neu.endIndex === alt.endIndex)) continue;
    if (jetzt.length) req.push({ deleteNamedRange: { name } });
    req.push({ createNamedRange: { name, range: bereich(alt.startIndex, alt.endIndex) } });
  }
  return req;
}

/**
 * Bereiche neu füllen. Von hinten nach vorn, damit die Positionen davor gültig bleiben. Leerer Text wird „–“, damit
 * ein Bereich nie verschwindet. Liefert die Anfragen und – für die Nachkontrolle – wo jeder Bereich danach liegt.
 */
export function ersetzenAnfragen(sitzungId, bereiche, texte) {
  const teile = Object.keys(texte).filter((t) => bereiche[t]);
  const nachher = {};
  let verschiebung = 0;
  for (const t of [...teile].sort((a, b) => bereiche[a].start - bereiche[b].start)) {
    const text = texte[t] || LEER;
    const start = bereiche[t].start + verschiebung;
    nachher[t] = { start, end: start + text.length };
    verschiebung += text.length - (bereiche[t].end - bereiche[t].start);
  }
  const requests = [...teile].sort((a, b) => bereiche[b].start - bereiche[a].start)
    .map((t) => ({ replaceNamedRangeContent: { namedRangeName: bereichName(sitzungId, t), text: texte[t] || LEER } }));
  return { requests, nachher };
}

/**
 * Nachkontrolle nach dem Ersetzen: Deckt ein Bereich nicht mehr genau den neuen Text ab (oder ist er weg), wird er neu
 * gesetzt. So hängt die App nicht davon ab, wie Google benannte Bereiche beim Ersetzen behandelt.
 */
export function bereicheReparieren(dok, sitzungId, nachher) {
  const ist = bereicheVon(dok, sitzungId);
  const req = [];
  for (const [teil, soll] of Object.entries(nachher)) {
    const x = ist[teil];
    if (x && x.start === soll.start && x.end === soll.end) continue;
    if (x) req.push({ deleteNamedRange: { name: bereichName(sitzungId, teil) } });
    if (soll.end > soll.start) req.push({ createNamedRange: { name: bereichName(sitzungId, teil), range: bereich(soll.start, soll.end) } });
  }
  return req;
}

/** Das Dokument als einfache Absätze (für die Vorschau in der Demo): [{ text, stil, liste }] */
export function dokAbsaetze(dok) {
  return absaetze(dok).map((a) => ({
    text: absatzText(a).replace(/\n$/, ''),
    stil: a.paragraph.paragraphStyle?.namedStyleType || 'NORMAL_TEXT',
    headingId: a.paragraph.paragraphStyle?.headingId || '',
    liste: !!a.paragraph.bullet,
  }));
}
