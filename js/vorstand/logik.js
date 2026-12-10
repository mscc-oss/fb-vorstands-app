// Fachlogik ohne Oberfläche und ohne Google: Datumswerte, Fristen, Belegung, Kennzahlen.
// Alles hier ist rein (gleiche Eingabe → gleiches Ergebnis) und wird in tests/vorstand-logik.test.mjs geprüft.
import { parseFlexibleDate, isoDate, startOfDay } from '../lib/dates.js';
import { norm } from '../lib/text.js';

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

/** Läuft die Vermietung an diesem Tag? (zugesagt oder aktiv, von ≤ Tag ≤ bis; ohne „bis“ unbefristet) */
export function laeuftAm(v, tag = heute()) {
  if (!['aktiv', 'zugesagt'].includes(v.status)) return false;
  const von = alsDatum(v.von);
  const bis = alsDatum(v.bis);
  return !!von && startOfDay(von) <= tag && (!bis || startOfDay(bis) >= tag);
}

/** Belegung je Objekt: aktuelle Vermietung und die nächste, die noch kommt */
export function belegung(vermietungen, objekte, tag = heute()) {
  const namen = [...new Set([...(objekte || []), ...vermietungen.map((v) => v.objekt).filter(Boolean)])];
  return namen.map((objekt) => {
    const hier = vermietungen.filter((v) => v.objekt === objekt && v.status !== 'beendet');
    const aktuell = hier.find((v) => laeuftAm(v, tag)) || null;
    const naechste = hier
      .filter((v) => v !== aktuell && alsDatum(v.von) && startOfDay(alsDatum(v.von)) > tag)
      .sort((a, b) => alsDatum(a.von) - alsDatum(b.von))[0] || null;
    return { objekt, aktuell, naechste };
  });
}

/** Beendete Vermietungen mit Kaution, die noch nicht zurückgezahlt ist */
export const kautionenOffen = (vermietungen) =>
  vermietungen.filter((v) => v.status === 'beendet' && zahl(v.kaution) > 0 && !v.kautionZurueck);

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
export const euro = (v, { rund = false } = {}) => (rund ? EURO_RUND : EURO).format(zahl(v));

/** Statusgruppen zählen: { gesamt, gruppen: [{ name, anzahl, status: [{ name, anzahl }] }], ohne } */
export function mitgliederZaehlen(personen, statusGruppen = {}) {
  const k = (s) => norm(s).replace(/\bbursch\b/g, 'bursche');
  const gruppen = Object.entries(statusGruppen).map(([name, liste]) => {
    const status = liste.map((s) => ({ name: s, anzahl: personen.filter((p) => k(p.status) === k(s)).length }));
    return { name, anzahl: status.reduce((n, s) => n + s.anzahl, 0), status };
  });
  const bekannt = new Set(Object.values(statusGruppen).flat().map(k));
  const ohne = personen.filter((p) => !bekannt.has(k(p.status)));
  return { gesamt: personen.length, gruppen, ohne };
}

/** Runde Geburtstage in den nächsten `tage` Tagen: 20, 30, 40 und ab 50 alle fünf Jahre */
export function rundeGeburtstage(personen, { tage = 90, jetzt = heute() } = {}) {
  const out = [];
  for (const p of personen) {
    const g = alsDatum(p.geburtstag);
    if (!g || g.getFullYear() < 1900) continue;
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
export function rezeptionsJahr(v) {
  const d = typeof v === 'number' && v > 1000 && v < 80000 ? alsDatum(v) : null;
  if (d) return d.getFullYear();
  const m = String(v ?? '').match(/(19|20)\d{2}/);
  return m ? Number(m[0]) : null;
}

/** Bundesjubiläen (Jahre seit der Rezeption) in einem Jahr */
export function jubilaeen(personen, jahr = heute().getFullYear()) {
  return personen
    .map((p) => ({ person: p, rezeption: rezeptionsJahr(p.rezeption) }))
    .filter((x) => x.rezeption && JUBILAEEN.includes(jahr - x.rezeption))
    .map((x) => ({ ...x, jahre: jahr - x.rezeption }))
    .sort((a, b) => b.jahre - a.jahre || String(a.person.nachname).localeCompare(String(b.person.nachname), 'de'));
}
