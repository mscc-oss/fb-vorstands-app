// Ausführen: node tests/vorstand-protokolldok.test.mjs
// Fortlaufendes Protokoll-Dokument (V16): Texte, neuer Abschnitt, Bereiche ersetzen – gegen den Nachbau der Docs-API,
// jede Anfrage durch den Wächter. Beide denkbaren Verhalten von Google beim Ersetzen benannter Bereiche werden geprüft.
import { zieleSetzen, assertWriteAllowed } from '../js/vorstand/waechter.js';
import { googleNachbau, dokumentAus } from '../js/vorstand/nachbau.js';
import { erzeugeDemo } from '../js/backend/demo.js';
import {
  kopfText, anwesendText, ergebnisseText, tagesordnungText, abschnittAnfragen, ersetzenAnfragen, bereicheReparieren, bereicheVon, dokEnde,
  letzterAbsatzLeer, dokLeer, ueberschriftBei, abschnittLink, dokAbsaetze, bereichName, textIn, bereichePruefen, PLATZHALTER, EINLEITUNG,
} from '../js/vorstand/protokolldok.js';

let ok = 0;
let fehler = 0;
const pruefe = (name, b, info = '') => (b ? ok++ : (fehler++, console.error('✗', name, info)));
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);

const DOC = 'https://docs.googleapis.com/v1/documents';
zieleSetzen({ vorstandDaten: 'VD', vorstandskalender: 'vk@group', protokollDoc: 'PD' });

const personen = [{ email: 'anna@beispiel.de', name: 'Anna Beispiel' }, { email: 'bernd@beispiel.de', name: 'Bernd Probe' }];
const sitzung = { id: 's9', titel: 'Vorstandssitzung', beginn: '2027-02-15T19:30', ort: 'Haus', anwesend: 'anna@beispiel.de, Gast Gerda' };
const tops = [
  { id: 't1', sitzungId: 's9', nr: '1', titel: 'Begrüßung' },
  { id: 't2', sitzungId: 's9', nr: '2', titel: 'Dach', dauerMin: '20', ergebnis: 'Angebot liegt vor' },
  { id: 't3', sitzungId: 's9', nr: '3', titel: 'Verschiedenes' },
];

// ---- Texte
gleich('Überschrift', kopfText(sitzung), 'Vorstandssitzung · Montag, 15. Februar 2027, 19:30 Uhr · Haus');
gleich('Überschrift ohne Uhrzeit und Ort', kopfText({ titel: 'AHV', beginn: '2027-03-01' }), 'AHV · Montag, 1. März 2027');
gleich('Anwesend mit Namen, Gäste wie eingetragen', anwesendText(sitzung, personen), 'Anna Beispiel, Gast Gerda');
gleich('Anwesend leer', anwesendText({ anwesend: '' }), '–');
const erg = ergebnisseText({
  sitzung, tagesordnung: tops, personen,
  beschluesse: [{ sitzungId: 's9', topId: 't2', text: 'Dachdecker beauftragen', ja: '5', nein: '1', enthaltung: '0', angenommen: 'ja' }],
  aufgaben: [{ sitzungId: 's9', topId: 't2', titel: 'Auftrag erteilen', verantwortlich: 'bernd@beispiel.de', faellig: '2027-02-22' }],
});
gleich('Ergebnisse je Punkt', erg.split('\n'), [
  'TOP 1: Begrüßung', 'TOP 2: Dach', 'Ergebnis: Angebot liegt vor', 'Beschluss: Dachdecker beauftragen (angenommen; 5 ja, 1 nein, 0 Enthaltungen)',
  'Aufgabe: Auftrag erteilen (Bernd Probe, bis Mo., 22. Februar 2027)', 'TOP 3: Verschiedenes',
]);
gleich('Ergebnisse ohne Tagesordnung', ergebnisseText({ sitzung }), '–');
gleich('Tagesordnung nummeriert, mit Dauer', tagesordnungText(tops), '1. Begrüßung\n2. Dach (20 Min.)\n3. Verschiedenes');
gleich('Tagesordnung leer', tagesordnungText([]), '–');
gleich('Link zum Abschnitt', abschnittLink('PD#heading=h.abc'), 'https://docs.google.com/document/d/PD/edit#heading=h.abc');
gleich('Link ohne Überschrift', abschnittLink('PD'), 'https://docs.google.com/document/d/PD/edit');

for (const [verhalten, grenzen] of [['behalten', 'aussen'], ['weg', 'aussen'], ['behalten', 'innen'], ['weg', 'innen']]) {
  zieleSetzen({ vorstandDaten: 'VD', vorstandskalender: 'vk@group', protokollDoc: 'PD' });
  const daten = { dokumente: { PD: dokumentAus('Protokolle', [['Protokolle des Vorstands', 'TITLE'], ['Frühere Notizen', 'HEADING_3']]) } };
  const n = googleNachbau(daten, { waechter: assertWriteAllowed, bereichNachErsetzen: verhalten, grenzen });
  const holen = () => n.anfrage('GET', `${DOC}/PD`);
  const aendern = (requests, rev) => n.anfrage('POST', `${DOC}/PD:batchUpdate`, { requests, writeControl: { requiredRevisionId: rev } });

  // ---- Neuer Abschnitt am Ende
  let dok = await holen();
  const { requests, kopfStart } = abschnittAnfragen({ sitzung, tops, ende: dokEnde(dok), leer: letzterAbsatzLeer(dok) });
  await aendern(requests, dok.revisionId);
  dok = await holen();
  const abs = dokAbsaetze(dok);
  gleich(`[${verhalten}] Abschnitt: Absätze und Stile`, abs.map((a) => [a.text, a.stil, a.liste]), [
    ['Protokolle des Vorstands', 'TITLE', false], ['Frühere Notizen', 'HEADING_3', false],
    ['Vorstandssitzung · Montag, 15. Februar 2027, 19:30 Uhr · Haus', 'HEADING_2', false],
    ['Tagesordnung', 'NORMAL_TEXT', false], ['1. Begrüßung', 'NORMAL_TEXT', false], ['2. Dach (20 Min.)', 'NORMAL_TEXT', false], ['3. Verschiedenes', 'NORMAL_TEXT', false],
    ['Anwesend: –', 'NORMAL_TEXT', false], ['Notizen', 'HEADING_3', false], ['', 'NORMAL_TEXT', false],
    ['Ergebnisse, Beschlüsse und Aufgaben', 'HEADING_3', false], [PLATZHALTER, 'NORMAL_TEXT', false], ['', 'NORMAL_TEXT', false],
  ]);
  pruefe(`[${verhalten}] Abschnitt endet mit einer Leerzeile`, letzterAbsatzLeer(dok));
  const text = (r) => {
    const voll = daten.dokumente.PD.text;
    return voll.slice(r.start - 1, r.end - 1);
  };
  let b = bereicheVon(dok, 's9');
  gleich(`[${verhalten}] benannte Bereiche decken genau ihren Text ab`, [text(b.kopf), text(b.tagesordnung), text(b.anwesend), text(b.ergebnisse)],
    [kopfText(sitzung), tagesordnungText(tops), '–', PLATZHALTER]);
  pruefe(`[${verhalten}] Überschrift hat eine Kennung für den Link`, /^h\./.test(ueberschriftBei(dok, kopfStart)));

  // Menschen schreiben die Notizen ins Dokument – das fasst die App danach nicht an
  const leerZeile = dok.body.content.find((c) => c.paragraph && c.paragraph.elements[0].textRun.content === '\n' && c.startIndex > kopfStart);
  await aendern([{ insertText: { location: { index: leerZeile.startIndex }, text: 'Dach ist undicht, zwei Angebote.\nFest im Mai.' } }], dok.revisionId);

  // ---- Bereiche ersetzen (zweimal: das zweite Mal muss genauso gehen)
  for (const runde of [1, 2]) {
    dok = await holen();
    b = bereicheVon(dok, 's9');
    // Runde 1: ein Punkt kommt dazu (mehr Absätze), Runde 2: zwei fallen weg (weniger Absätze)
    const neueTops = runde === 1 ? [...tops, { titel: 'Nachgereicht' }] : tops.slice(0, 2);
    const texte = { kopf: kopfText({ ...sitzung, ort: `Haus (Runde ${runde})` }), tagesordnung: tagesordnungText(neueTops), anwesend: anwesendText(sitzung, personen), ergebnisse: erg };
    const { requests: ersetzen, nachher } = ersetzenAnfragen('s9', b, texte);
    await aendern(ersetzen, dok.revisionId);
    dok = await holen();
    const reparatur = bereicheReparieren(dok, 's9', nachher);
    if (reparatur.length) await aendern(reparatur, dok.revisionId);
    dok = await holen();
    b = bereicheVon(dok, 's9');
    gleich(`[${verhalten}] Runde ${runde}: neue Texte in den Bereichen`, [text(b.kopf), text(b.tagesordnung), text(b.anwesend), text(b.ergebnisse)],
      [texte.kopf, texte.tagesordnung, texte.anwesend, texte.ergebnisse]);
    gleich(`[${verhalten}] Runde ${runde}: Tagesordnung als Absätze unter „Tagesordnung“`,
      dokAbsaetze(dok).filter((a) => /^\d+\. /.test(a.text)).map((a) => [a.text, a.stil]), neueTops.map((t, i) => [tagesordnungText(neueTops).split('\n')[i], 'NORMAL_TEXT']));
    const alles = dokAbsaetze(dok).map((a) => a.text);
    pruefe(`[${verhalten}] Runde ${runde}: Notizen unangetastet`, alles.includes('Dach ist undicht, zwei Angebote.') && alles.includes('Fest im Mai.'));
    pruefe(`[${verhalten}] Runde ${runde}: Überschrift bleibt Überschrift`, dokAbsaetze(dok).find((a) => a.text === texte.kopf)?.stil === 'HEADING_2');
  }
  gleich(`[${verhalten}] nach dem Ersetzen genau ein Bereich je Name`, Object.keys(dok.namedRanges).sort(),
    ['kopf', 'tagesordnung', 'anwesend', 'ergebnisse'].map((t) => bereichName('s9', t)).sort());
  pruefe(`[${verhalten}] Wächter: nichts blockiert`, n.blockiert.length === 0, n.blockiert.join(', '));

  // Veralteter Stand: Google lehnt ab, nichts geändert
  const vorher = daten.dokumente.PD.text;
  try {
    await aendern([{ insertText: { location: { index: 1 }, text: 'x' } }], '1');
    pruefe(`[${verhalten}] veraltete Revision abgelehnt`, false);
  } catch (e) {
    pruefe(`[${verhalten}] veraltete Revision abgelehnt`, e.status === 400 && daten.dokumente.PD.text === vorher);
  }
}

// ---- Neues, leeres Dokument: oben eine kurze Erklärung, keine Leerzeile vor dem ersten Abschnitt
zieleSetzen({ vorstandDaten: 'VD', vorstandskalender: 'vk@group', protokollDoc: 'PD' });
const leer = { dokumente: { PD: dokumentAus('Neu') } };
const n2 = googleNachbau(leer, { waechter: assertWriteAllowed });
let d2 = await n2.anfrage('GET', `${DOC}/PD`);
pruefe('leeres Dokument erkannt', letzterAbsatzLeer(d2) && dokLeer(d2));
await n2.anfrage('POST', `${DOC}/PD:batchUpdate`, { requests: abschnittAnfragen({ sitzung, tops: [], ende: dokEnde(d2), leer: true, einleitung: true }).requests });
d2 = await n2.anfrage('GET', `${DOC}/PD`);
gleich('leeres Dokument: Erklärung, dann der Abschnitt; Tagesordnung noch leer', dokAbsaetze(d2).map((a) => a.text).slice(0, 5),
  [EINLEITUNG, kopfText(sitzung), 'Tagesordnung', '–', 'Anwesend: –']);
pruefe('gefülltes Dokument nicht als leer erkannt', !dokLeer(d2));

// ---- Ränder: Menschen schreiben direkt neben den Bereichen der App, und Google zählt das vielleicht dazu
// Durch die echte Tabellen- und Dokument-Schicht (Backend gegen den Nachbau), in allen vier Spielarten von Google
const absatzNach = (dok, text) => dok.body.content.find((c) => c.paragraph?.elements[0].textRun.content === `${text}\n`);
for (const [verhalten, grenzen] of [['behalten', 'aussen'], ['weg', 'innen'], ['behalten', 'innen'], ['weg', 'aussen']]) {
  const art = `[${verhalten}/${grenzen}]`;
  const { backend, nachbau } = erzeugeDemo({}, { bereichNachErsetzen: verhalten, grenzen });
  const roh = () => nachbau.daten.dokumente['demo-protokoll'];
  const holen = () => backend.dokument();
  const bereichText = async (sid, teil) => {
    const d = await holen();
    const b = bereicheVon(d, sid)[teil];
    return b ? textIn(d, b.start, b.end) : null;
  };
  const tops2 = [{ titel: 'Haus', dauerMin: '' }, { titel: 'Verschiedenes', dauerMin: '' }];

  // Ohne Leerzeile am Ende setzt der nächste Abschnitt direkt am Bereich davor an
  const vorS3 = await bereichText('s3', 'ergebnisse');
  roh().text = roh().text.slice(0, -1);
  roh().stile.pop();
  pruefe(`${art} Dokument endet ohne Leerzeile`, !letzterAbsatzLeer(await holen()));
  const a = await backend.sitzungMitTagesordnung({ titel: 'Randsitzung', art: 'Vorstand', beginn: '2027-05-03T19:30', ort: 'Haus' }, tops2);
  pruefe(`${art} neuer Abschnitt ohne Fehler`, !a.dokFehler, a.dokFehler?.message);
  gleich(`${art} Bereich davor nicht in den neuen Abschnitt verlängert`, await bereichText('s3', 'ergebnisse'), vorS3);
  pruefe(`${art} Link zum neuen Abschnitt`, /#heading=h\./.test(a.sitzung.protokollId));
  const sid = a.sitzung.id;

  // Jemand drückt am Ende der Ergebnisse Enter und schreibt weiter – das bleibt stehen
  let d = await holen();
  const erg = bereicheVon(d, sid).ergebnisse;
  await backend.dokumentAendern([{ insertText: { location: { index: erg.end }, text: '\nNachtrag von Hand' } }], d.revisionId);
  // … und jemand schreibt direkt vor die Tagesordnung
  d = await holen();
  const to = bereicheVon(d, sid).tagesordnung;
  await backend.dokumentAendern([{ insertText: { location: { index: to.start }, text: 'Vorab von Hand\n' } }], d.revisionId);
  const daten = await backend.daten();
  const s = daten.Sitzungen.find((x) => x.id === sid);
  const t1 = daten.Tagesordnung.find((t) => t.sitzungId === sid && t.titel === 'Haus');
  await backend.aendern('Tagesordnung', t1.id, { ergebnis: 'Dach wird gemacht' }, { stand: t1.geaendert, zeile: t1._zeile });
  const frisch = await backend.daten();
  await backend.protokollAbschnittAktualisieren(s, { tagesordnung: frisch.Tagesordnung, beschluesse: frisch.Beschluesse, aufgaben: frisch.Aufgaben });
  const text = roh().text;
  pruefe(`${art} Ergebnis eingetragen`, (await bereichText(sid, 'ergebnisse')) === 'TOP 1: Haus\nErgebnis: Dach wird gemacht\nTOP 2: Verschiedenes');
  pruefe(`${art} Nachtrag und Vorab-Zeile von Hand stehen noch da`, text.includes('\nNachtrag von Hand\n') && text.includes('\nVorab von Hand\n'));
  gleich(`${art} Tagesordnung ohne die Zeile von Hand`, await bereichText(sid, 'tagesordnung'), '1. Haus\n2. Verschiedenes');

  // Fremdes mitten in einem Bereich: Dieser Teil bleibt unangetastet, die anderen werden aktualisiert, Meldung
  d = await holen();
  const erg2 = bereicheVon(d, sid).ergebnisse;
  const mitte = erg2.start + 'TOP 1: Haus'.length;
  await backend.dokumentAendern([{ insertText: { location: { index: mitte }, text: '\nZwischenruf von Hand' } }], d.revisionId);
  const vorher = await bereichText(sid, 'ergebnisse');
  const s2 = (await backend.daten()).Sitzungen.find((x) => x.id === sid);
  try {
    await backend.sitzungAendern(s2, { ort: 'Garten' }); // ändert nur die Überschrift – klappt
    const f = await backend.daten();
    await backend.protokollAbschnittAktualisieren(f.Sitzungen.find((x) => x.id === sid), { tagesordnung: f.Tagesordnung, beschluesse: f.Beschluesse, aufgaben: f.Aufgaben });
    pruefe(`${art} Fremdes mittendrin gemeldet`, false);
  } catch (e) {
    pruefe(`${art} Fremdes mittendrin gemeldet`, e.code === 'dokFremd' && e.teile?.join() === 'ergebnisse', e.message);
  }
  pruefe(`${art} … Ergebnisse unangetastet, Überschrift neu`, roh().text.includes('Zwischenruf von Hand')
    && (await bereichText(sid, 'kopf')) === 'Randsitzung · Montag, 3. Mai 2027, 19:30 Uhr · Garten' && (!vorher || roh().text.includes(vorher)));

  // Ein Bereich aus zwei Stücken: Google würde beim Ersetzen das zweite samt Inhalt löschen – die App kürzt vorher
  d = await holen();
  const notiz = absatzNach(d, 'Nachtrag von Hand');
  await backend.dokumentAendern([{ createNamedRange: { name: bereichName(sid, 'anwesend'), range: { startIndex: notiz.startIndex, endIndex: notiz.endIndex - 1 } } }], d.revisionId);
  const f2 = await backend.daten();
  await backend.protokollAbschnittAktualisieren(f2.Sitzungen.find((x) => x.id === sid), { personen: [] }, { teile: ['anwesend'] });
  pruefe(`${art} zweites Stück samt Text bleibt`, roh().text.includes('\nNachtrag von Hand\n')
    && (await holen()).namedRanges[bereichName(sid, 'anwesend')].namedRanges.length === 1);
  pruefe(`${art} Wächter: nichts blockiert`, nachbau.blockiert.length === 0, nachbau.blockiert.join(', '));
}

// ---- Abschnitt in einem früheren Dokument: bleibt dort; lehnt Google die Feldauswahl ab, lädt die App alles
{
  const { backend, nachbau } = erzeugeDemo({});
  const vorher = nachbau.daten.dokumente['demo-protokoll'].text;
  const alt = { id: 'alt1', titel: 'Alte Sitzung', beginn: '2026-01-05T19:30', protokollId: 'frueheres-dokument#heading=h.alt' };
  gleich('früheres Dokument: nichts angelegt oder geändert', [
    await backend.protokollAbschnittAktualisieren(alt, { tagesordnung: [] }), await backend.protokollAbschnittAnlegen(alt, []),
    nachbau.daten.dokumente['demo-protokoll'].text === vorher,
  ], [alt, alt, true]);
  const echt = backend.anfrage;
  let mitAuswahl = 0;
  backend.anfrage = (method, url, body) => {
    if (method === 'GET' && url.includes('docs.googleapis.com') && url.includes('fields=')) {
      mitAuswahl++;
      return Promise.reject(Object.assign(new Error('Invalid field selection body/content'), { status: 400 }));
    }
    return echt.call(backend, method, url, body);
  };
  const d = await backend.dokument();
  const d2 = await backend.dokument();
  pruefe('Feldauswahl abgelehnt: ganzes Dokument, danach gleich ohne Auswahl', d.body.content.length > 3 && d2.revisionId === d.revisionId && mitAuswahl === 1);
}

// ---- Überschrift im Dokument gelöscht: kein zweiter Abschnitt, die übrigen Teile werden weiter gepflegt
{
  const { backend, nachbau } = erzeugeDemo({});
  const roh = nachbau.daten.dokumente['demo-protokoll'];
  delete roh.benannt['fbv:s3:kopf'];
  const abschnitte = () => (roh.text.match(/\nTagesordnung\n/g) || []).length;
  const vorher = abschnitte();
  const d = await backend.daten();
  const s3 = d.Sitzungen.find((x) => x.id === 's3');
  await backend.protokollAbschnittAnlegen(s3, []);
  await backend.protokollAbschnittAktualisieren({ ...s3, anwesend: 'carl.beispiel@beispiel.de' }, { personen: [{ email: 'carl.beispiel@beispiel.de', name: 'Carl Beispiel' }] });
  pruefe('ohne Überschrift: kein zweiter Abschnitt, Anwesend trotzdem eingetragen', abschnitte() === vorher && roh.text.includes('Anwesend: Carl Beispiel\n'));
}

// ---- Jemand schreibt gerade im Dokument: kurz warten, mit neuem Stand noch einmal; sonst klare Meldung
{
  const { backend } = erzeugeDemo({});
  let besetzt = 2;
  const echt = backend.anfrage;
  backend.anfrage = (method, url, body) => {
    if (method === 'POST' && url.includes(':batchUpdate') && besetzt > 0) {
      besetzt--;
      return Promise.reject(Object.assign(new Error('The required revision ID does not match the latest revision of the document.'), { status: 400 }));
    }
    return echt.call(backend, method, url, body);
  };
  const d = await backend.daten();
  const s3 = d.Sitzungen.find((x) => x.id === 's3');
  await backend.protokollAbschnittAktualisieren({ ...s3, ort: 'Nach zwei Versuchen' }, {}, { teile: ['kopf'] });
  pruefe('besetzt: beim dritten Versuch eingetragen', (await backend.dokument()).body.content.some((c) => c.paragraph?.elements[0].textRun.content.includes('Nach zwei Versuchen')));
  besetzt = 99;
  try {
    await backend.mitDokument(async (dok) => backend.dokumentAendern([{ insertText: { location: { index: 1 }, text: 'x' } }], dok.revisionId), null, { pause: 0 });
    pruefe('dauernd besetzt: Fehler', false);
  } catch (e) {
    pruefe('dauernd besetzt: nach fünf Versuchen Fehler', e.status === 400 && besetzt === 94, `${e.message} ${besetzt}`);
  }
}

// ---- Prüfung vor dem Überschreiben, einzeln
const probe = { body: { content: [{ endIndex: 1, sectionBreak: {} }, { startIndex: 1, endIndex: 13, paragraph: { elements: [{ startIndex: 1, endIndex: 13, textRun: { content: '1. Erster\nX\n' } }] } }] },
  namedRanges: { 'fbv:s:tagesordnung': { namedRanges: [{ ranges: [{ startIndex: 1, endIndex: 12 }] }] } } };
gleich('Prüfung: Text im Bereich', textIn(probe, 1, 10), '1. Erster');
const pr = bereichePruefen(probe, 's', ['tagesordnung']);
gleich('Prüfung: fremde letzte Zeile bleibt draußen', [pr.bereiche.tagesordnung, pr.fremd, pr.kuerzen.length], [{ start: 1, end: 10 }, [], 2]);

console.log(`Protokoll-Dokument: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
