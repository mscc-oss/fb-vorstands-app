// Fachlogik ohne Oberfläche und ohne Google: Datumswerte, Fristen, Sitzungen, Beträge, Mitglieder. Zimmer: zimmer.js.
// Alles hier ist rein (gleiche Eingabe → gleiches Ergebnis) und wird in tests/vorstand-logik.test.mjs geprüft.
import { parseFlexibleDate, isoDate, startOfDay, addDays, nextBirthday } from '../lib/dates.js';
import { norm } from '../lib/text.js';
import { regionen, berufsfelder } from './merkmale.js';

/** Datum aus „2026-12-20“, „2026-12-20T19:30“, „20.12.2026“ (von Hand in Google Tabellen) – sonst null */
export function alsDatum(v) {
  if (v instanceof Date) return isNaN(v) ? null : v;
  if (v == null || v === '') return null;
  const d = parseFlexibleDate(v);
  return d && !isNaN(d) ? d : null;
}

export const alsIso = (v) => {
  const d = alsDatum(v);
  return d ? isoDate(d) : '';
};

/** Datum und Uhrzeit für <input type="time">: „19:30“ */
export function alsUhrzeit(v) {
  const d = alsDatum(v);
  return d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
}

/** „2026-12-20“ + „19:30“ → „2026-12-20T19:30“ (Ortszeit, wie es in der Tabelle steht) */
export function datumMitZeit(datum, zeit) {
  const d = alsIso(datum);
  if (!d) return '';
  return /^\d{1,2}:\d{2}$/.test(String(zeit || '')) ? `${d}T${String(zeit).padStart(5, '0')}` : d;
}

export const heute = () => startOfDay(new Date());

/** Tage bis zum Datum (negativ = vorbei), null ohne Datum */
export function tageBis(v, jetzt = heute()) {
  const d = alsDatum(v);
  return d ? Math.round((startOfDay(d) - startOfDay(jetzt)) / 86400000) : null;
}

const MONATE = { monatlich: 1, vierteljährlich: 3, halbjährlich: 6, jährlich: 12 };

/** Nächste Fälligkeit einer wiederkehrenden Frist: gleicher Tag im nächsten Zeitraum (31. → Monatsende) */
export function naechsteFaelligkeit(faellig, wiederholung) {
  const d = alsDatum(faellig);
  const m = MONATE[wiederholung];
  if (!d || !m) return '';
  const n = new Date(d.getFullYear(), d.getMonth() + m, 1);
  const letzter = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();
  n.setDate(Math.min(d.getDate(), letzter));
  return isoDate(n);
}

const PRIO = { hoch: 0, normal: 1, niedrig: 2 };

/** Aufgaben: Überfälliges zuerst, dann nach Fälligkeit (ohne Datum zuletzt), dann Priorität und Titel */
export function aufgabenSortieren(liste) {
  return [...liste].sort((a, b) => {
    const fa = alsDatum(a.faellig);
    const fb = alsDatum(b.faellig);
    if (fa && fb && +fa !== +fb) return fa - fb;
    if (fa && !fb) return -1;
    if (!fa && fb) return 1;
    return (PRIO[a.prioritaet] ?? 1) - (PRIO[b.prioritaet] ?? 1) || String(a.titel).localeCompare(String(b.titel), 'de');
  });
}

export const offen = (a) => a.status !== 'erledigt';
export const istUeberfaellig = (a, jetzt = heute()) => offen(a) && (tageBis(a.faellig, jetzt) ?? 1) < 0;

/** Ist die Frist noch offen? Wiederkehrende bleiben offen (mit neuer Fälligkeit), einmalige sind mit „erledigtAm“ erledigt */
export const fristOffen = (f) => (f.wiederholung && f.wiederholung !== 'keine') || !f.erledigtAm;

export function fristenSortieren(liste) {
  return [...liste].sort((a, b) => (alsDatum(a.faellig) || Infinity) - (alsDatum(b.faellig) || Infinity));
}

/** Sitzungen: kommende (aufsteigend) und vergangene (absteigend) */
export function sitzungenTeilen(sitzungen, jetzt = new Date()) {
  const grenze = startOfDay(jetzt);
  const mit = sitzungen.map((s) => ({ s, d: alsDatum(s.beginn) }));
  const kommend = mit.filter((x) => x.d && x.d >= grenze).sort((a, b) => a.d - b.d).map((x) => x.s);
  const vergangen = mit.filter((x) => !x.d || x.d < grenze).sort((a, b) => (b.d || 0) - (a.d || 0)).map((x) => x.s);
  return { kommend, vergangen };
}

/** Tagesordnung einer Sitzung, nach Nummer */
export function topsVon(tops, sitzungId) {
  return tops.filter((t) => t.sitzungId === sitzungId).sort((a, b) => (Number(a.nr) || 999) - (Number(b.nr) || 999));
}

/* ---------------------------------------------------------------- Sitzung in einem Fenster (V15) */

/** Allgemeine Punkte fast jeder Sitzung; „Verschiedenes“ gehört ans Ende */
export const STANDARDPUNKTE = {
  anfang: ['Begrüßung und Feststellung der Beschlussfähigkeit', 'Protokoll der letzten Sitzung', 'Berichte'],
  ende: ['Verschiedenes'],
};

/**
 * Tagesordnung aus Text: ein Punkt je Zeile. Nummern und Aufzählungszeichen am Anfang fallen weg, eine Dauer in
 * Klammern am Ende wird zur Dauer in Minuten: „3. Kassenbericht (15)“ → { titel: 'Kassenbericht', dauerMin: '15' }.
 */
export function topsAusText(text) {
  return String(text || '').split(/\r?\n/).map((z) => {
    let titel = z.trim().replace(/^(?:TOP\s*)?(?:\d+\s*[.):]|[-–•*·])\s*/i, '').trim();
    let dauerMin = '';
    const m = titel.match(/\s*\((\d{1,3})\s*(?:min\.?|minuten)?\)$/i);
    if (m) {
      dauerMin = String(Number(m[1]));
      titel = titel.slice(0, m.index).trim();
    }
    return { titel, dauerMin };
  }).filter((t) => t.titel);
}

/** Umkehrung für das Textfeld: „Kassenbericht (15)“ */
export const textAusTops = (tops) => tops.map((t) => (t.dauerMin ? `${t.titel} (${t.dauerMin})` : t.titel)).join('\n');

const istPunkt = (liste) => (z) => liste.some((p) => norm(p) === norm(topsAusText(z)[0]?.titel || z));

/** Standardpunkte ergänzen: die allgemeinen vorn, „Verschiedenes“ ans Ende; Vorhandenes bleibt, nichts doppelt */
export function mitStandardpunkten(zeilen) {
  const da = zeilen.filter((z) => String(z).trim());
  const vorn = STANDARDPUNKTE.anfang.filter((p) => !da.some(istPunkt([p])));
  return [...vorn, ...da.filter((z) => !istPunkt(STANDARDPUNKTE.ende)(z)), ...STANDARDPUNKTE.ende];
}

/**
 * Punkte der letzten vergangenen Sitzung ohne Ergebnis und ohne Beschluss – zum Übernehmen in die nächste
 * Tagesordnung. Die allgemeinen Punkte (Begrüßung, Berichte, Verschiedenes …) zählen nicht.
 */
export function offenePunkte(sitzungen, tagesordnung, beschluesse, jetzt = new Date()) {
  const letzte = sitzungenTeilen(sitzungen, jetzt).vergangen.find((s) => alsDatum(s.beginn));
  if (!letzte) return [];
  const allgemein = istPunkt([...STANDARDPUNKTE.anfang, ...STANDARDPUNKTE.ende]);
  const mitBeschluss = new Set(beschluesse.filter((b) => b.sitzungId === letzte.id).map((b) => b.topId));
  return topsVon(tagesordnung, letzte.id)
    .filter((t) => !String(t.ergebnis || '').trim() && !mitBeschluss.has(t.id) && !allgemein(t.titel))
    .map((t) => (t.dauerMin ? `${t.titel} (${t.dauerMin})` : t.titel));
}

/**
 * Vorschlag für die nächste Sitzung: Uhrzeit und Ort wie zuletzt, das Datum im üblichen Abstand (Median der letzten
 * Abstände, sonst zwei Wochen) nach der letzten – frühestens morgen. Ohne frühere Sitzung: in einer Woche, 19:30, Haus.
 */
export function sitzungVorschlag(sitzungen, jetzt = new Date()) {
  const mit = sitzungen.map((s) => ({ s, d: alsDatum(s.beginn) })).filter((x) => x.d).sort((a, b) => a.d - b.d);
  if (!mit.length) return { datum: isoDate(addDays(startOfDay(jetzt), 7)), zeit: '19:30', ort: 'Haus' };
  const letzte = mit[mit.length - 1];
  const abstaende = mit.slice(-5).map((x, i, l) => (i ? Math.round((startOfDay(x.d) - startOfDay(l[i - 1].d)) / 86400000) : 0)).filter((n) => n > 0);
  const median = abstaende.length ? [...abstaende].sort((a, b) => a - b)[Math.floor(abstaende.length / 2)] : 14;
  const schritt = Math.max(7, Math.min(median, 92));
  const morgen = addDays(startOfDay(jetzt), 1);
  let d = addDays(startOfDay(letzte.d), schritt);
  while (d < morgen) d = addDays(d, schritt);
  const mitZeit = /T\d{1,2}:\d{2}/.test(String(letzte.s.beginn || ''));
  return { datum: isoDate(d), zeit: (mitZeit && alsUhrzeit(letzte.s.beginn)) || '19:30', ort: letzte.s.ort || 'Haus' };
}

/** Beschluss angenommen? Mehr Ja- als Nein-Stimmen (Enthaltungen zählen nicht) */
export const beschlussAngenommen = (ja, nein) => (zahl(ja) > zahl(nein) ? 'ja' : 'nein');

/** Zahl aus „1.234,56“, „1234.56“, „350 €“ oder einer echten Zahl */
export function zahl(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v ?? '').replace(/[€\s]/g, '').trim();
  if (!s) return 0;
  if (/,\d{1,2}$/.test(s) || (s.includes(',') && !s.includes('.'))) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

const EURO = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const EURO_RUND = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const euro = (v, { rund = false } = {}) => {
  const n = zahl(v);
  // was auf null rundet, ohne Minus („0 €“ statt „-0 €“)
  return (rund ? EURO_RUND : EURO).format((rund ? Math.round(n) : Math.round(n * 100) / 100) === 0 ? 0 : n);
};

/** Statusgruppen zählen: { gesamt, gruppen: [{ name, anzahl, status: [{ name, anzahl }] }], ohne } */
// Übliche Abkürzungen im Adressverzeichnis zählen wie der ausgeschriebene Status (AH = Alter Herr, aB/iaB = aktiver/inaktiver
// Bursch, EM = Ehrenmitglied, VG = Verkehrsgast, Fuchs = Fux)
const STATUS_KURZ = { ah: 'alter herr', ab: 'aktiver bursche', iab: 'inaktiver bursche', em: 'ehrenmitglied', vg: 'verkehrsgast', fuchs: 'fux' };

/** Status zum Vergleichen: klein, ohne Punkte und doppelte Leerzeichen, „Bursch“ wie „Bursche“, Abkürzungen ausgeschrieben */
export function statusSchluessel(s) {
  const k = norm(s).replace(/\./g, ' ').replace(/\s+/g, ' ').trim().replace(/\bbursch\b/g, 'bursche');
  return STATUS_KURZ[k.replace(/ /g, '')] || k;
}

// Was in einer Markierungs-Spalte „nicht gesetzt“ heißt; alles andere („x“, „ja“, „†“, ein Datum …) zählt als gesetzt
const NICHT_GESETZT = new Set(['', 'nein', 'n', 'no', 'false', 'falsch', 'unwahr', '0', '-', '–', '—', '?', 'lebt', 'lebend']);

/** Ist eine Markierung gesetzt? „x“, „ja“, Häkchen, ein Datum – nicht aber leer, „nein“, „0“, „-“ oder ein leeres Häkchen */
export function markiert(v) {
  if (v === true) return true;
  if (v == null || v === false) return false;
  return !NICHT_GESETZT.has(norm(v).replace(/\s+/g, ' '));
}

/**
 * Verstorben? Markiert in der Spalte „verstorben“ (oder „†“, „Todestag“, „Sterbedatum“ …), ein Status wie „verstorben“
 * oder „†“, oder eine weitere Spalte wie „Sterbedatum 2019“ mit Wert. Die Mitglieder-Seite zeigt sie nicht (V19).
 */
export function verstorben(p) {
  if (markiert(p?.verstorben)) return true;
  if (/verstorben|gestorben|verst\b|†/.test(norm(p?.status))) return true;
  return (p?.weitere || []).some((w) => markiert(w.wert) && /sterbe|todes|verstorben|gestorben|†/.test(norm(w.feld)));
}

/** Verstorbene aus der Mitgliederliste nehmen: { personen: alle übrigen, verstorbene: wie viele ausgeblendet sind } */
export function ohneVerstorbene(personen = []) {
  const lebende = personen.filter((p) => !verstorben(p));
  return { personen: lebende, verstorbene: personen.length - lebende.length };
}

/** Status, wie sie im Verzeichnis stehen, mit Anzahl (gleiche Schreibweisen zusammen; leer = „ohne Angabe“) */
export function statusWerte(personen) {
  const m = new Map();
  for (const p of personen) {
    const k = statusSchluessel(p.status);
    const e = m.get(k) || { id: k ? String(p.status).trim() : '_leer', label: k ? String(p.status).trim() : 'ohne Angabe', anzahl: 0 };
    e.anzahl++;
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.anzahl - a.anzahl || a.label.localeCompare(b.label, 'de'));
}

export function mitgliederZaehlen(personen, statusGruppen = {}) {
  const k = statusSchluessel;
  const gruppen = Object.entries(statusGruppen).map(([name, liste]) => {
    const status = liste.map((s) => ({ name: s, anzahl: personen.filter((p) => k(p.status) === k(s)).length }));
    return { name, anzahl: status.reduce((n, s) => n + s.anzahl, 0), status };
  });
  const bekannt = new Set(Object.values(statusGruppen).flat().map(k));
  const ohne = personen.filter((p) => !bekannt.has(k(p.status)));
  return { gesamt: personen.length, gruppen, ohne, ohneStatus: statusWerte(ohne) };
}

/** Runde Geburtstage in den nächsten `tage` Tagen: 20, 30, 40 und ab 50 alle fünf Jahre */
export function rundeGeburtstage(personen, { tage = 90, jetzt = heute() } = {}) {
  const out = [];
  for (const p of personen) {
    const g = alsDatum(p.geburtstag);
    if (!g || g.getFullYear() < 1900 || verstorben(p)) continue;
    for (const jahr of [jetzt.getFullYear(), jetzt.getFullYear() + 1]) {
      const d = new Date(jahr, g.getMonth(), g.getDate());
      const t = tageBis(d, jetzt);
      const alter = jahr - g.getFullYear();
      const rund = (alter >= 20 && alter % 10 === 0) || (alter >= 50 && alter % 5 === 0);
      if (t >= 0 && t <= tage && rund) out.push({ person: p, datum: isoDate(d), alter, tage: t });
    }
  }
  return out.sort((a, b) => a.tage - b.tage);
}

const JUBILAEEN = [25, 40, 50, 60, 65, 70, 75];

/** Jahr der Rezeption aus „1976“, „12.05.1976“, „WS 1976/77“, „SS 1980“ */
/**
 * Jahr aus einer Angabe im Adressverzeichnis: Datum, Jahreszahl, Zeitraum (erstes Jahr), Semester mit zweistelligem Jahr
 * („WS 76/77“, „SS 82“, „SoSe 01“) oder Datum mit zweistelligem Jahr („12.05.76“); null, wenn keins zu erkennen ist.
 */
export function jahrAus(v, jetzt = heute()) {
  if (typeof v === 'number') {
    if (v >= 1900 && v < 2100) return Math.floor(v);
    const d = v > 2100 && v < 80000 ? alsDatum(v) : null; // Datum als Tageszahl der Tabelle
    return d ? d.getFullYear() : null;
  }
  const s = String(v ?? '');
  const voll = s.match(/(?:^|\D)((?:19|20)\d{2})(?!\d)/);
  if (voll) return Number(voll[1]);
  const kurz = s.match(/\b(?:WS|SS|WiSe|SoSe|SoS|WiS)\.?\s*(\d{2})(?:\/\d{2})?\b/i) || s.match(/\b\d{1,2}[./]\d{1,2}[./](\d{2})\b/);
  if (!kurz) return null;
  const yy = Number(kurz[1]);
  return yy <= (jetzt.getFullYear() % 100) + 1 ? 2000 + yy : 1900 + yy;
}

export function rezeptionsJahr(v) {
  return jahrAus(v);
}

/** Jahr, in dem jemand aktiv wurde: Spalte „aktiv“, sonst die Rezeption */
export const aktivJahr = (p) => jahrAus(p?.aktiv) ?? jahrAus(p?.rezeption);

/** Jahr, seit dem jemand Alter Herr ist (Spalte „AH seit“ oder „Philistrierung“) */
export const ahJahr = (p) => jahrAus(p?.ahSeit);

/** Jahre im Bund seit der Rezeption (null, wenn das Jahr nicht zu erkennen ist) */
export function bundesjahre(rezeption, jahr = heute().getFullYear()) {
  const r = rezeptionsJahr(rezeption);
  return r && r <= jahr ? jahr - r : null;
}

/**
 * Geburtstag einer Person (ISO oder wie in der Tabelle): { datum, mitJahr, alter, naechster, inTagen, wird } – ohne
 * Geburtsjahr (in der Tabelle nur Tag und Monat) bleiben `alter` und `wird` leer.
 */
export function geburtstagInfo(v, jetzt = heute()) {
  const datum = alsDatum(v);
  if (!datum) return null;
  const mitJahr = datum.getFullYear() > 1900;
  const n = nextBirthday(datum, jetzt);
  return {
    datum, mitJahr, naechster: n.date, inTagen: n.days,
    wird: mitJahr ? n.age : null,
    alter: mitJahr ? (n.days === 0 ? n.age : n.age - 1) : null,
  };
}

/** Bundesjubiläen (Jahre seit der Rezeption) in einem Jahr */
export function jubilaeen(personen, jahr = heute().getFullYear()) {
  return personen
    .map((p) => ({ person: p, rezeption: rezeptionsJahr(p.rezeption) ?? jahrAus(p.aktiv) }))
    .filter((x) => x.rezeption && JUBILAEEN.includes(jahr - x.rezeption) && !verstorben(x.person))
    .map((x) => ({ ...x, jahre: jahr - x.rezeption }))
    .sort((a, b) => b.jahre - a.jahre || String(a.person.nachname).localeCompare(String(b.person.nachname), 'de'));
}

/* ---------------------------------------------------------------- Mitglieder filtern */

/** Gruppe einer Person nach `statusGruppen` (Name der Gruppe) oder '' ohne bekannten Status */
export function gruppeVon(p, statusGruppen = {}) {
  const k = statusSchluessel(p?.status);
  if (!k) return '';
  return Object.entries(statusGruppen).find(([, liste]) => (liste || []).some((s) => statusSchluessel(s) === k))?.[0] || '';
}

/** Häufigster Wohnort (mindestens zwei Personen) – bei einer Verbindung meist der Hochschulort */
export function hauptort(personen) {
  const zahl = new Map();
  for (const p of personen) {
    const k = norm(p.ort);
    if (!k) continue;
    const e = zahl.get(k) || { ort: String(p.ort).trim(), n: 0 };
    e.n++;
    zahl.set(k, e);
  }
  const best = [...zahl.values()].sort((a, b) => b.n - a.n || a.ort.localeCompare(b.ort, 'de'))[0];
  return best && best.n >= 2 ? best.ort : '';
}

const ziffern = (s) => String(s || '').replace(/[^\d+]/g, '');

/** Alles, wonach man bei einer Person suchen kann – auch Telefonnummern ohne Leerzeichen */
export function mitgliedSuchtext(p) {
  return [p.name, p.kneipname, p.status, p.strasse, p.zusatz, p.plz, p.ort, p.email, p.telefon, p.mobil, ziffern(p.telefon), ziffern(p.mobil),
    p.beruf, p.rezeption, ...(p.weitere || []).map((w) => w.wert)].join(' ');
}

/** Dekaden-Filter: Alter (ohne Verstorbene), Jahr „aktiv“ (sonst Rezeption) und „AH seit“ */
export const MITGLIEDER_DEKADEN = [
  { id: 'alter', label: 'Alter', wert: (x) => (x.verstorben ? null : x.geburtstag?.alter ?? null), chip: (d) => `${d}–${d + 9}` },
  { id: 'aktiv', label: 'aktiv', wert: (x) => x.aktivJahr, chip: (d) => `${d}er` },
  { id: 'ahseit', label: 'AH seit', wert: (x) => x.ahJahr, chip: (d) => `${d}er` },
];

/** Vorgefertigte Auswahlen der Mitgliederliste; `x` trägt die Person und schon Berechnetes */
export const MITGLIEDER_AUSWAHL = [
  { id: 'geburtstag', label: () => 'Geburtstag in 30 Tagen', test: (x) => !!x.geburtstag && x.geburtstag.inTagen <= 30 && !x.verstorben },
  { id: 'jubilaeum', label: (k) => `Jubiläum ${k.jahr}`, test: (x, k) => !!x.rezeption && JUBILAEEN.includes(k.jahr - x.rezeption) && !x.verstorben },
  { id: 'ort', label: (k) => `In ${k.ort}`, test: (x, k) => norm(x.p.ort) === norm(k.ort), nurMit: (k) => !!k.ort },
  { id: 'ohne-email', label: () => 'Ohne E-Mail', test: (x) => !x.p.email },
  { id: 'ohne-anschrift', label: () => 'Ohne Anschrift', test: (x) => !x.p.strasse || !(x.p.plz || x.p.ort) },
];

/**
 * Mitgliederliste mit vorgefertigten Filtern: Gruppe (Name aus `statusGruppen`; '_ohne' = „Sonstige“, Status leer oder in
 * keiner Gruppe), Status (in einer Gruppe deren Status, bei „Sonstige“ die Status wie im Verzeichnis, '_leer' = ohne
 * Angabe), eine Auswahl (MITGLIEDER_AUSWAHL), Dekaden, Wohnregion und Berufsfeld (V22, `regionen` und `berufsfelder` aus
 * merkmale.js – dieselben wie in den Grafiken des Cockpits) und Suchwörter. Unbekannte Werte gelten als „alle“. Gruppen
 * ohne Mitglieder erscheinen nicht. Liefert die Treffer (nach Name; bei „Geburtstag“ nach dem nächsten Geburtstag, bei
 * „Jubiläum“ nach den Jahren), den wirksamen Filter, je Chip die Zahl der Treffer, wenn man ihn wählte (die übrigen Filter
 * bleiben dabei), und `unbekannt`: Status, die zu keiner Gruppe gehören (für den Hinweis an Admins).
 */
export function mitgliederFiltern(personen, filter = {}, { statusGruppen = {}, jetzt = heute() } = {}) {
  const k = { jetzt, jahr: jetzt.getFullYear(), ort: hauptort(personen) };
  const auswahlen = MITGLIEDER_AUSWAHL.filter((a) => !a.nurMit || a.nurMit(k));
  const reg = regionen(personen);
  const felder = berufsfelder(personen);
  const liste = personen.map((p) => ({
    p, gruppe: gruppeVon(p, statusGruppen), status: statusSchluessel(p.status), text: norm(mitgliedSuchtext(p)),
    geburtstag: geburtstagInfo(p.geburtstag, jetzt), rezeption: rezeptionsJahr(p.rezeption) ?? jahrAus(p.aktiv), verstorben: verstorben(p),
    aktivJahr: aktivJahr(p), ahJahr: ahJahr(p), region: reg.von.get(p) || '', beruf: felder.von.get(p) || '',
  }));
  for (const x of liste) {
    x.dekade = Object.fromEntries(MITGLIEDER_DEKADEN.map((d) => {
      const w = d.wert(x);
      return [d.id, w == null ? null : Math.floor(w / 10) * 10];
    }));
  }
  // vorhandene Dekaden je Filter; nur die gelten (alles andere aus der Adresse gilt als „alle“)
  const dekadenDa = Object.fromEntries(MITGLIEDER_DEKADEN.map((d) => [d.id,
    [...new Set(liste.map((x) => x.dekade[d.id]).filter((w) => w != null))].sort((a, b) => a - b)]));
  const dekade = (id) => (dekadenDa[id].includes(Number(filter[id])) && String(filter[id]).trim() !== '' ? String(Number(filter[id])) : '');
  const sonstige = liste.filter((x) => !x.gruppe);
  const hatGruppe = (g) => Object.prototype.hasOwnProperty.call(statusGruppen, g ?? '');
  const gruppe = filter.gruppe === '_ohne' ? (sonstige.length ? '_ohne' : '') : (hatGruppe(filter.gruppe) ? filter.gruppe : '');
  // Status-Chips: in einer Gruppe deren Status, die vorkommen; bei „Sonstige“ die Status, wie sie im Verzeichnis stehen
  const statusChips = gruppe === '_ohne' ? statusWerte(sonstige.map((x) => x.p))
    : gruppe ? (statusGruppen[gruppe] || []).filter((s) => liste.some((x) => x.status === statusSchluessel(s))).map((s) => ({ id: s, label: s })) : [];
  const schluesselVon = (id) => (id === '_leer' ? '' : statusSchluessel(id));
  const status = statusChips.find((c) => filter.status && schluesselVon(c.id) === schluesselVon(filter.status))?.id || '';
  const auswahl = auswahlen.some((a) => a.id === filter.auswahl) ? filter.auswahl : '';
  // Wohnregion und Berufsfeld (V22): nur, was es gibt
  const merkmale = [
    { id: 'region', label: 'Region', reihe: 'Regionen', liste: reg.liste },
    { id: 'beruf', label: 'Beruf', reihe: 'Berufsfelder', liste: felder.liste },
  ].filter((m) => m.liste.length);
  const merkmal = (id) => merkmale.find((m) => m.id === id)?.liste.find((e) => e.id === String(filter[id] || ''))?.id || '';
  const f = { gruppe, status, auswahl, suche: String(filter.suche || ''), ...Object.fromEntries(MITGLIEDER_DEKADEN.map((d) => [d.id, dekade(d.id)])),
    region: merkmal('region'), beruf: merkmal('beruf') };
  const passt = (x, g) => {
    if (MITGLIEDER_DEKADEN.some((d) => g[d.id] && x.dekade[d.id] !== Number(g[d.id]))) return false;
    if (g.region && x.region !== g.region) return false;
    if (g.beruf && x.beruf !== g.beruf) return false;
    if (g.gruppe && (g.gruppe === '_ohne' ? x.gruppe : x.gruppe !== g.gruppe)) return false;
    if (g.status && x.status !== schluesselVon(g.status)) return false;
    if (g.auswahl && !auswahlen.find((a) => a.id === g.auswahl).test(x, k)) return false;
    return norm(g.suche).split(/\s+/).filter(Boolean).every((t) => x.text.includes(t));
  };
  const zahl = (aenderung) => liste.filter((x) => passt(x, { ...f, ...aenderung })).length;
  const nachName = (a, b) => String(a.p.nachname).localeCompare(String(b.p.nachname), 'de') || String(a.p.vorname).localeCompare(String(b.p.vorname), 'de');
  const reihenfolge = auswahl === 'geburtstag' ? (a, b) => a.geburtstag.inTagen - b.geburtstag.inTagen || nachName(a, b)
    : auswahl === 'jubilaeum' ? (a, b) => a.rezeption - b.rezeption || nachName(a, b) : nachName;
  return {
    filter: { gruppe, status, auswahl, ...Object.fromEntries(MITGLIEDER_DEKADEN.map((d) => [d.id, f[d.id]])), region: f.region, beruf: f.beruf },
    treffer: liste.filter((x) => passt(x, f)).sort(reihenfolge).map((x) => x.p),
    gruppen: [
      { id: '', label: 'Alle', anzahl: zahl({ gruppe: '', status: '' }) },
      ...Object.keys(statusGruppen).filter((g) => g === gruppe || liste.some((x) => x.gruppe === g))
        .map((g) => ({ id: g, label: g, anzahl: zahl({ gruppe: g, status: '' }) })),
      ...(sonstige.length ? [{ id: '_ohne', label: 'Sonstige', anzahl: zahl({ gruppe: '_ohne', status: '' }) }] : []),
    ],
    status: statusChips.length > 1 ? statusChips.map((c) => ({ id: c.id, label: c.label, anzahl: zahl({ status: c.id }) })) : [],
    unbekannt: statusWerte(sonstige.map((x) => x.p)).filter((w) => w.id !== '_leer'),
    dekaden: MITGLIEDER_DEKADEN.filter((d) => dekadenDa[d.id].length).map((d) => ({
      id: d.id, label: d.label, gewaehlt: f[d.id] ? d.chip(Number(f[d.id])) : '',
      chips: dekadenDa[d.id].map((w) => ({ id: String(w), label: d.chip(w), anzahl: zahl({ [d.id]: String(w) }) })),
    })),
    auswahl: auswahlen.map((a) => ({ id: a.id, label: a.label(k), anzahl: zahl({ auswahl: a.id }) })),
    merkmale: merkmale.map((m) => ({
      id: m.id, label: m.label, reihe: m.reihe, gewaehlt: m.liste.find((e) => e.id === f[m.id])?.label || '',
      chips: m.liste.map((e) => ({ id: e.id, label: e.label, anzahl: zahl({ [m.id]: e.id }) })),
    })),
  };
}

/* ---------------------------------------------------------------- Tagesordnung im Kalendertermin */

/** Punkte der Tagesordnung als nummerierte Zeilen: „1. Kassenbericht (15 Min.)“ */
export const tagesordnungZeilen = (tops = []) => tops.map((t, i) => `${i + 1}. ${t.titel}${t.dauerMin ? ` (${t.dauerMin} Min.)` : ''}`);

/**
 * Beschreibung des Sitzungstermins im Vorstandskalender: Tagesordnung, dazu der Weg zur Sitzung in der App und zum
 * Abschnitt im Protokoll-Dokument. Die App pflegt sie – wer sie in Google ändert, verliert das beim nächsten Nachziehen.
 */
export function sitzungsBeschreibung(sitzung, tops = [], { appUrl = '', dokLink = '' } = {}) {
  const liste = topsVon(tops, sitzung.id);
  const zeilen = liste.length ? ['Tagesordnung:', ...tagesordnungZeilen(liste)] : ['Die Tagesordnung folgt.'];
  const links = [];
  if (appUrl) links.push(`Sitzung und Punkte einreichen: ${appUrl.replace(/\/?$/, '/')}#/sitzung/${sitzung.id}`);
  if (dokLink) links.push(`Notizen im Protokoll-Dokument: ${dokLink}`);
  if (!links.length) links.push('Tagesordnung und Protokoll in der Vorstands-App');
  return [...zeilen, '', ...links].join('\n');
}

/* ---------------------------------------------------------------- Beschlussbuch */

/**
 * Alle Beschlüsse aus den Sitzungen (gelöschte Sitzungen zählen nicht), neueste Sitzung zuerst, je Sitzung in der
 * Reihenfolge der Tagesordnung. Filter: Jahr der Sitzung, Ergebnis („angenommen“ | „abgelehnt“) und Suchwörter – jedes
 * Wort muss im Wortlaut, im Punkt oder in der Sitzung vorkommen (Groß-/Kleinschreibung und Umlaute egal).
 * Die Zahlen an den Filtern berücksichtigen die jeweils anderen Filter.
 * @returns {{ gruppen: { sitzung: object, beschluesse: object[] }[], anzahl: number, gesamt: number,
 *   jahre: { jahr: number, anzahl: number }[], ergebnisse: { angenommen: number, abgelehnt: number } }}
 */
export function beschlussbuch({ Sitzungen = [], Tagesordnung = [], Beschluesse = [] } = {}, { suche = '', jahr = '', ergebnis = '' } = {}) {
  const sitzungen = new Map(Sitzungen.map((s) => [s.id, s]));
  const tops = new Map(Tagesordnung.map((t) => [t.id, t]));
  // TOP-Nummer wie auf der Sitzungsseite: Platz in der Tagesordnung (nicht die gespeicherte Nummer)
  const nummer = new Map();
  for (const s of Sitzungen) topsVon(Tagesordnung, s.id).forEach((t, i) => nummer.set(t.id, i + 1));
  const woerter = norm(suche).split(/\s+/).filter(Boolean);
  const alle = Beschluesse.filter((b) => sitzungen.has(b.sitzungId)).map((b, reihe) => {
    const sitzung = sitzungen.get(b.sitzungId);
    const top = tops.get(b.topId) || null;
    const datum = alsDatum(sitzung.beginn);
    return {
      ...b, sitzung, top, topNr: nummer.get(b.topId) || null, reihe, datum,
      jahr: datum ? datum.getFullYear() : null,
      abgelehnt: b.angenommen === 'nein',
      text: String(b.text || ''),
      such: norm([b.text, top?.titel, sitzung.titel, sitzung.art].filter(Boolean).join(' ')),
    };
  });
  const passtSuche = (x) => woerter.every((w) => x.such.includes(w));
  const passtJahr = (x) => !jahr || String(x.jahr) === String(jahr);
  const passtErgebnis = (x) => !ergebnis || (ergebnis === 'abgelehnt' ? x.abgelehnt : !x.abgelehnt);

  const jahre = [...new Set(alle.map((x) => x.jahr).filter((j) => j !== null))].sort((a, b) => b - a)
    .map((j) => ({ jahr: j, anzahl: alle.filter((x) => x.jahr === j && passtSuche(x) && passtErgebnis(x)).length }));
  const imJahr = alle.filter((x) => passtSuche(x) && passtJahr(x));
  const treffer = imJahr.filter(passtErgebnis);
  const nrVon = (x) => x.topNr || 999;
  treffer.sort((a, b) => ((b.datum || 0) - (a.datum || 0)) || String(b.sitzung.id).localeCompare(String(a.sitzung.id))
    || nrVon(a) - nrVon(b) || a.reihe - b.reihe);
  const gruppen = [];
  for (const x of treffer) {
    const letzte = gruppen[gruppen.length - 1];
    if (letzte?.sitzung.id === x.sitzung.id) letzte.beschluesse.push(x);
    else gruppen.push({ sitzung: x.sitzung, beschluesse: [x] });
  }
  return {
    gruppen, anzahl: treffer.length, gesamt: alle.length, jahre,
    ergebnisse: { angenommen: imJahr.filter((x) => !x.abgelehnt).length, abgelehnt: imJahr.filter((x) => x.abgelehnt).length },
  };
}
