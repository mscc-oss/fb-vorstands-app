// Mitgliederstruktur (V22): Wohnregion und Berufsfeld je Person – für die Grafiken im Cockpit („Bund in Zahlen“) und die
// Filter der Mitglieder-Seite. Nur aus dem, was im Adressverzeichnis steht; nichts wird nachgeschlagen (keine Karte, kein
// Ortsverzeichnis), damit die App ohne neue Verbindung nach außen auskommt.
import { norm } from '../lib/text.js';

const schluessel = (s) => norm(s).replace(/[^a-z0-9]/g, '');
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/* ---------------------------------------------------------------- Regionen */

// Wohnt jemand im Ausland, steht das meist in einer Spalte „Land“ – die App kennt sie nicht eigens, sie steht unter „weitere“
const LAND_SPALTEN = new Set(['land', 'staat', 'country', 'wohnland', 'landstaat', 'nation']);
const INLAND = new Set(['', 'deutschland', 'germany', 'd', 'de', 'deu', 'brd', 'bundesrepublik deutschland']);
const landVon = (p) => (p?.weitere || []).find((w) => LAND_SPALTEN.has(schluessel(w.feld)))?.wert || '';

/** Schlüssel der Wohnregion: in Deutschland die Leitregion der Postleitzahl (erste zwei Ziffern), sonst der Ort; '' ohne beides */
function regionsSchluessel(p) {
  const plz = String(p?.plz ?? '').trim().replace(/^d\s*-?\s*/i, '');
  const ort = String(p?.ort ?? '').trim();
  if (/^\d{5}$/.test(plz) && INLAND.has(norm(landVon(p)).trim())) return `plz:${plz.slice(0, 2)}`;
  return ort ? `ort:${norm(ort)}` : '';
}

/** Schreibweise, wie sie am häufigsten vorkommt – gleich oft: lieber mit großem Anfangsbuchstaben, dann alphabetisch */
const schreibweise = (zahl) => [...zahl.entries()].sort((a, b) => b[1] - a[1]
  || (b[0][0] !== b[0][0].toLowerCase()) - (a[0][0] !== a[0][0].toLowerCase()) || a[0].localeCompare(b[0], 'de'))[0][0];

/**
 * Wohnregionen: Wer eine deutsche Postleitzahl hat, zählt zur Leitregion (die ersten zwei Ziffern – „38…“ sind Braunschweig,
 * Wolfsburg, Salzgitter …), sonst zum Ort. Jede Region heißt nach ihrem häufigsten Ort; Regionen mit demselben Namen
 * (Berlin hat mehrere Leitregionen) und Orte ohne Postleitzahl mit diesem Namen zählen zusammen. Mit mehreren Orten heißt
 * sie „Raum …“. Liefert die Regionen (die größte zuerst), je Person ihre Region (`von`) und wie viele ohne Anschrift sind.
 * Die `id` ist der Name des Orts in Kleinbuchstaben („braunschweig“) – so steht er auch in der Adresse der Mitglieder-Seite.
 * @returns {{ liste: { id: string, label: string, ort: string, raum: boolean, anzahl: number, orte: { ort: string, anzahl: number }[] }[],
 *   von: Map<object, string>, ohneAnschrift: number, mitAnschrift: number }}
 */
export function regionen(personen = []) {
  const roh = new Map(); // Schlüssel → { plz, personen, orte: Map(norm(Ort) → Map(Schreibweise → Anzahl)) }
  let ohneAnschrift = 0;
  for (const p of personen) {
    const k = regionsSchluessel(p);
    if (!k) { ohneAnschrift++; continue; }
    const r = roh.get(k) || { plz: k.startsWith('plz:') ? k.slice(4) : '', personen: [], orte: new Map() };
    r.personen.push(p);
    const ort = String(p.ort ?? '').trim();
    if (ort) {
      const zahl = r.orte.get(norm(ort)) || new Map();
      zahl.set(ort, (zahl.get(ort) || 0) + 1);
      r.orte.set(norm(ort), zahl);
    }
    roh.set(k, r);
  }
  const summe = (zahl) => [...zahl.values()].reduce((s, n) => s + n, 0);
  // je Schlüssel der häufigste Ort (gleich oft: alphabetisch); Schlüssel mit demselben Ort zusammenlegen
  const gruppen = new Map();
  for (const r of roh.values()) {
    const top = [...r.orte.entries()].sort((a, b) => summe(b[1]) - summe(a[1]) || a[0].localeCompare(b[0], 'de'))[0];
    const id = top ? slug(top[0]) : `plz-${r.plz}`;
    const g = gruppen.get(id) || { id, top: top ? top[0] : '', plz: r.plz, personen: [], orte: new Map() };
    g.personen.push(...r.personen);
    for (const [k, zahl] of r.orte) {
      const ziel = g.orte.get(k) || new Map();
      for (const [w, n] of zahl) ziel.set(w, (ziel.get(w) || 0) + n);
      g.orte.set(k, ziel);
    }
    gruppen.set(id, g);
  }
  const von = new Map();
  const liste = [...gruppen.values()].map((g) => {
    for (const p of g.personen) von.set(p, g.id);
    const orte = [...g.orte.entries()].map(([k, zahl]) => ({ k, ort: schreibweise(zahl), anzahl: summe(zahl) }))
      .sort((a, b) => b.anzahl - a.anzahl || a.ort.localeCompare(b.ort, 'de'));
    const ort = orte.find((o) => o.k === g.top)?.ort || '';
    const raum = orte.length > 1;
    const label = ort ? (raum ? `Raum ${ort}` : ort) : `PLZ ${g.plz}…`;
    return { id: g.id, label, ort: ort || label, raum, anzahl: g.personen.length, orte: orte.map(({ ort: o, anzahl }) => ({ ort: o, anzahl })) };
  }).sort((a, b) => b.anzahl - a.anzahl || a.label.localeCompare(b.label, 'de'));
  return { liste, von, ohneAnschrift, mitAnschrift: personen.length - ohneAnschrift };
}

/* ---------------------------------------------------------------- Berufsfelder */

/**
 * Berufsfelder, geschätzt aus dem Text der Spalte „Beruf“ (oder „Studium“) mit Stichwörtern; das erste passende Feld zählt.
 * Die Reihenfolge entscheidet bei Doppeltem: „Wirtschaftsingenieur“ ist Ingenieurwesen, „Wirtschaftsinformatik“ Informatik,
 * „Kirchenmusiker“ Musik. Studierende zählen nach ihrem Fach („Student Maschinenbau“ → Ingenieurwesen).
 */
export const BERUFSFELDER = [
  { id: 'architektur', label: 'Architektur', muster: /architekt|stadtplan|landschaftsplan/ },
  { id: 'ingenieurwesen', label: 'Ingenieurwesen', muster: /ingenieur|(^|[^a-z])ing(\.|[^a-z]|$)|(^|[^a-z])eng\.|technik|maschinenbau|bauwesen|mechatron|konstrukt|vermess|raumfahrt|luftfahrt|engineer|werkstoff|automatisierung|elektro/ },
  { id: 'informatik', label: 'Informatik und IT', muster: /informati|software|programmier|(^|[^a-z])it(-|[^a-z]|$)|(^|[^a-z])edv|systemadmin|datenbank|data scien|digitalis|webentwick/ },
  { id: 'naturwissenschaften', label: 'Naturwissenschaften', muster: /chemi|physik|biolog|mathemati|geolog|geowiss|geograph|naturwiss|rer\. ?nat|astronom|meteorolog|biotech|statisti|agrar|landwirt|forst|gartenbau/ },
  { id: 'medizin', label: 'Medizin und Gesundheit', muster: /arzt|aerzt|medizin|(^|[^a-z])med\.|apothek|pharma|chirurg|internist|psycholog|psychotherap|physiotherap|pflege|klinik|krankenhaus|heilprakt|zahn|veterin|hebamm|logopaed|ergotherap/ },
  { id: 'recht', label: 'Recht', muster: /jurist|rechtsanw|anwalt|anwaelt|richter|notar|staatsanw|justiz|jura|rechtswiss|syndikus|(^|[^a-z])jur\.|(^|[^a-z])ra(\.|[^a-z]|$)|rechtspfleg/ },
  { id: 'musik', label: 'Musik, Kultur und Medien', muster: /musik|saenger|kantor|organist|dirigent|chorleit|komponist|schauspiel|kuenstler|theater|(^|[^a-z])oper|kultur|journalist|redakteur|verlag|medien|grafik|design|fotograf|regisseur|museum|bibliothek|archivar/ },
  { id: 'lehre', label: 'Schule und Hochschule', muster: /lehrer|lehrkraft|lehramt|studienr|studiendir|schulleit|rektor|professor|(^|[^a-z])prof\.|dozent|wissenschaftl|akadem|forsch|paedagog|erzieh|hochschul|universit|schule/ },
  { id: 'theologie', label: 'Theologie und Kirche', muster: /pfarrer|pastor|theolog|diakon|priester|superintend|kirch|bischof|kaplan|vikar|seelsorg|praelat/ },
  { id: 'wirtschaft', label: 'Wirtschaft und Finanzen', muster: /kaufm|kauffrau|kaufleute|betriebsw|bwl|volksw|vwl|wirtschaft|oekonom|bank|sparkass|steuer|controll|finanz|versicher|berater|consult|manag|geschaeftsf|vertrieb|marketing|unternehm|selbst(st)?aendig|prokur|einkauf|handel|immobil|makler|(^|[^a-z])ceo([^a-z]|$)|personal|logistik|buchhalt|revision|insolvenz/ },
  { id: 'verwaltung', label: 'Öffentlicher Dienst', muster: /beamt|verwaltung|regierungs|ministeri|bundeswehr|offizier|soldat|polizei|amtmann|amtsrat|inspektor|oberst|major|hauptmann|leutnant|feldwebel|feuerwehr|(^|[^a-z])zoll|diplomat|buergermeist|landrat|behoerd|oeffentlicher dienst|stadtdirektor/ },
];
export const SONSTIGE = { id: 'sonstige', label: 'Sonstige' };
// ohne Fach: nur „Rentner“, „Student“, „i. R.“ … – zählt nicht als Berufsfeld
const OHNE_FACH = /rentner|pension|ruhestand|(^|[^a-z])i\. ?r\.|(^|[^a-z])a\. ?d\.|student|(^|[^a-z])stud\.|studium|azubi|auszubild|schueler|privatier|hausmann/;

/** Berufsfeld zu einem Text: die `id` eines Felds, 'sonstige', 'ohne-fach' (nur „Rentner“, „Student“ …) oder '' ohne Angabe */
export function berufsfeld(text) {
  const t = norm(text).trim();
  if (!t) return '';
  const feld = BERUFSFELDER.find((f) => f.muster.test(t));
  if (feld) return feld.id;
  return OHNE_FACH.test(t) ? 'ohne-fach' : SONSTIGE.id;
}

const FELD_LABEL = new Map([...BERUFSFELDER, SONSTIGE].map((f) => [f.id, f.label]));
export const berufsfeldLabel = (id) => FELD_LABEL.get(id) || '';

/**
 * Berufsfelder der Personen: je Feld die Zahl (das größte zuerst, „Sonstige“ am Ende), je Person ihr Feld (`von`), dazu wie
 * viele keine Angabe haben und wie viele nur „Rentner“, „Student“ oder Ähnliches ohne Fach.
 * @returns {{ liste: { id: string, label: string, anzahl: number }[], von: Map<object, string>, ohneAngabe: number, ohneFach: number, mitFach: number }}
 */
export function berufsfelder(personen = []) {
  const von = new Map();
  const zahl = new Map();
  let ohneAngabe = 0;
  let ohneFach = 0;
  for (const p of personen) {
    const id = berufsfeld(p?.beruf);
    von.set(p, id);
    if (!id) ohneAngabe++;
    else if (id === 'ohne-fach') ohneFach++;
    else zahl.set(id, (zahl.get(id) || 0) + 1);
  }
  const liste = [...zahl.entries()].map(([id, anzahl]) => ({ id, label: berufsfeldLabel(id), anzahl }))
    .sort((a, b) => (a.id === SONSTIGE.id) - (b.id === SONSTIGE.id) || b.anzahl - a.anzahl || a.label.localeCompare(b.label, 'de'));
  return { liste, von, ohneAngabe, ohneFach, mitFach: liste.reduce((s, f) => s + f.anzahl, 0) };
}
