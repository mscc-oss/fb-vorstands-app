// Bund in Zahlen (V20): Nachwuchs je Jahr, Altersstruktur mit der Lebenserwartung und Keilbedarf nach der Sterbetafel;
// dazu die Mitgliederstruktur (V22): Alte Herren je Aktivem, Wohnregionen und Berufsfelder – alles aus dem
// Adressverzeichnis, nur als Summen, ohne Namen. Verstorbene nimmt die Ansicht vorher heraus (`ohneVerstorbene`),
// Austritte kennt das Verzeichnis nicht.
import { heute, rezeptionsJahr, jahrAus, geburtstagInfo, statusSchluessel, aktivJahr, ahJahr } from './logik.js';
import { STERBETAFEL, sterbewahrscheinlichkeit, lebenserwartung } from './sterbetafel.js';
import { regionen, berufsfelder } from './merkmale.js';

const schnitt = (werte) => (werte.length ? werte.reduce((s, w) => s + w, 0) / werte.length : null);

/** Jahr der Rezeption, ohne Rezeption das Jahr aus „aktiv“ – wie bei den Jubiläen */
export const eintrittsJahr = (p) => rezeptionsJahr(p?.rezeption) ?? jahrAus(p?.aktiv);

/** Geburtsjahr, wenn das Geburtsdatum eins hat */
const geburtsjahr = (p, jetzt) => {
  const g = geburtstagInfo(p?.geburtstag, jetzt);
  return g?.mitJahr ? g.datum.getFullYear() : null;
};

/**
 * Rezeptionen je Jahr der letzten `jahre` Jahre (das laufende Jahr zählt bis heute) und der Schnitt der zehn vollen
 * Jahre davor. Es zählt, wer heute im Verzeichnis steht – wer ausgetreten ist, fehlt also.
 */
export function nachwuchsJeJahr(personen, { jahre = 15, jetzt = heute() } = {}) {
  const bis = jetzt.getFullYear();
  const von = bis - jahre + 1;
  const zahl = new Map();
  let ohneJahr = 0;
  for (const p of personen) {
    const j = eintrittsJahr(p);
    if (j == null) ohneJahr++;
    else zahl.set(j, (zahl.get(j) || 0) + 1);
  }
  return {
    jahre: Array.from({ length: jahre }, (_, i) => ({ jahr: von + i, anzahl: zahl.get(von + i) || 0, laufend: von + i === bis })),
    schnitt: zahl.size ? schnitt(Array.from({ length: 10 }, (_, i) => zahl.get(bis - 10 + i) || 0)) : null,
    schnittVon: bis - 10,
    schnittBis: bis - 1,
    ohneJahr,
  };
}

/** Name der Gruppe der Alten Herren in `statusGruppen` (die mit „Alter Herr“), sonst '' */
export function ahGruppe(statusGruppen = {}) {
  return Object.entries(statusGruppen).find(([, liste]) => (liste || []).some((s) => statusSchluessel(s) === 'alter herr'))?.[0] || '';
}

/**
 * Mitglieder nach Alter in Jahrzehnten, Durchschnittsalter aller und der Alten Herren, dazu aus der Sterbetafel die
 * Lebenserwartung bei Geburt und das Alter, das ein Alter Herr im Durchschnittsalter im Schnitt erreicht.
 */
export function altersstruktur(personen, { statusGruppen = {}, jetzt = heute(), tafel = STERBETAFEL } = {}) {
  const gruppe = ahGruppe(statusGruppen);
  const ahStatus = new Set((statusGruppen[gruppe] || []).map(statusSchluessel));
  const alle = [];
  const ah = [];
  for (const p of personen) {
    const a = geburtstagInfo(p.geburtstag, jetzt)?.alter;
    if (a == null || a < 0 || a > 120) continue;
    alle.push(a);
    if (ahStatus.has(statusSchluessel(p.status))) ah.push(a);
  }
  const ergebnis = { dekaden: [], mitAlter: alle.length, ohneAlter: personen.length - alle.length, schnitt: schnitt(alle), ahGruppe: gruppe,
    ahSchnitt: schnitt(ah), lebenserwartung: tafel.e[0], ahErreicht: null, tafel: tafel.zeitraum };
  if (!alle.length) return ergebnis;
  for (let d = Math.floor(Math.min(...alle) / 10) * 10; d <= Math.max(...alle); d += 10) {
    ergebnis.dekaden.push({ von: d, bis: d + 9, anzahl: alle.filter((a) => a >= d && a <= d + 9).length });
  }
  if (ergebnis.ahSchnitt != null) {
    const a = Math.round(ergebnis.ahSchnitt);
    ergebnis.ahErreicht = a + lebenserwartung(a, tafel);
  }
  return ergebnis;
}

/**
 * Keilbedarf: Wie viele Rezeptionen braucht es je Jahr, damit der Bund so groß bleibt wie heute? Für jedes Mitglied mit
 * Geburtsjahr gilt in jedem der nächsten `jahre` Jahre die Sterbewahrscheinlichkeit der Sterbetafel für die Alter, die es
 * im Lauf des Jahres hat, fortgeschrieben mit der Wahrscheinlichkeit, bis dahin zu leben. Wer kein Geburtsjahr hat, wird
 * hochgerechnet (wie die übrigen). Austritte sind nicht eingerechnet.
 */
export function keilbedarf(personen, { jahre = 10, jetzt = heute(), tafel = STERBETAFEL } = {}) {
  const start = jetzt.getFullYear() + 1;
  const jahrgaenge = personen.map((p) => geburtsjahr(p, jetzt)).filter((j) => j != null && j > start - 121 && j < start);
  const erwartet = Array(jahre).fill(0);
  for (const gj of jahrgaenge) {
    let leben = 1;
    for (let k = 0; k < jahre; k++) {
      const alter = start + k - gj - 1; // vollendet am 1. Januar; im Lauf des Jahres ein Jahr mehr
      const q = (sterbewahrscheinlichkeit(alter, tafel) + sterbewahrscheinlichkeit(alter + 1, tafel)) / 2;
      erwartet[k] += leben * q;
      leben *= 1 - q;
    }
  }
  const faktor = jahrgaenge.length ? personen.length / jahrgaenge.length : 0;
  const reihe = erwartet.map((w, k) => ({ jahr: start + k, erwartet: w * faktor }));
  const summe = reihe.reduce((s, r) => s + r.erwartet, 0);
  return {
    jahre: reihe, summe, schnitt: jahrgaenge.length ? summe / jahre : null,
    bestand: personen.length, mitAlter: jahrgaenge.length, ohneAlter: personen.length - jahrgaenge.length, tafel: tafel.zeitraum,
  };
}

/** Wie viele es in `jahre` Jahren wären, wenn weiter so viele dazukommen wie im Schnitt der letzten zehn Jahre */
export function bundBilanz(nachwuchs, bedarf) {
  if (nachwuchs?.schnitt == null || bedarf?.schnitt == null || !bedarf.jahre.length) return null;
  const spaeter = bedarf.bestand + nachwuchs.schnitt * bedarf.jahre.length - bedarf.summe;
  return { jahr: bedarf.jahre.at(-1).jahr, heute: bedarf.bestand, spaeter, reicht: nachwuchs.schnitt >= bedarf.schnitt };
}

/** Name der Gruppe der Aktivitas in `statusGruppen` (die mit „Fux“ oder „Aktiver Bursche“), sonst '' */
export function aktivGruppe(statusGruppen = {}) {
  return Object.entries(statusGruppen).find(([, liste]) => (liste || []).some((s) => ['fux', 'aktiver bursche'].includes(statusSchluessel(s))))?.[0] || '';
}

const median = (werte) => {
  const s = [...werte].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Alte Herren je Aktivem – heute und, wenn es so weitergeht, in den nächsten `jahre` Jahren (V22): Alte Herren versterben
 * nach der Sterbetafel (wer kein Geburtsjahr hat, wird wie die übrigen hochgerechnet), Aktive werden nach der üblichen
 * Aktivenzeit Alte Herren, und jedes Jahr kommen `rezeptionen` neue Aktive dazu (im Cockpit: der Schnitt der letzten zehn
 * Jahre). Die Aktivenzeit ist der Median der Jahre von „aktiv“ bis „AH seit“ im Verzeichnis (bei mindestens fünf
 * Angaben, sonst 5 Jahre). Aktive und Neue versterben in dieser Rechnung nicht (in ihrem Alter verschwindend selten),
 * Austritte sind nicht eingerechnet. Ohne Gruppe der Alten Herren oder der Aktivitas in `statusGruppen`: `null`.
 */
export function traeger(personen, { statusGruppen = {}, rezeptionen = 0, jahre = 10, jetzt = heute(), tafel = STERBETAFEL } = {}) {
  const gAh = ahGruppe(statusGruppen);
  const gAktiv = aktivGruppe(statusGruppen);
  if (!gAh || !gAktiv) return null;
  const inGruppe = (g) => {
    const s = new Set((statusGruppen[g] || []).map(statusSchluessel));
    return personen.filter((p) => s.has(statusSchluessel(p.status)));
  };
  const ah = inGruppe(gAh);
  const aktive = inGruppe(gAktiv);
  const jahr = jetzt.getFullYear();
  const dauern = personen.map((p) => {
    const a = aktivJahr(p);
    const h = ahJahr(p);
    return a && h && h > a && h - a <= 15 ? h - a : null;
  }).filter((d) => d != null);
  const ausVerzeichnis = dauern.length >= 5;
  const aktivenzeit = ausVerzeichnis ? Math.round(median(dauern)) : 5;
  // Alte Herren, die im Jahr jahr + k (k = 1 … jahre) voraussichtlich noch leben – Rechnung wie beim Keilbedarf
  const leben = Array(jahre + 1).fill(0);
  const jahrgaenge = ah.map((p) => geburtsjahr(p, jetzt)).filter((j) => j != null && j > jahr - 120 && j <= jahr);
  for (const gj of jahrgaenge) {
    let l = 1;
    for (let k = 1; k <= jahre; k++) {
      const alter = jahr + k - gj - 1;
      l *= 1 - (sterbewahrscheinlichkeit(alter, tafel) + sterbewahrscheinlichkeit(alter + 1, tafel)) / 2;
      leben[k] += l;
    }
  }
  const faktor = jahrgaenge.length ? ah.length / jahrgaenge.length : 1;
  // wann die heutigen Aktiven Alte Herren werden: Aktivenzeit nach „aktiv“ (mindestens nächstes Jahr), ohne Angabe nach der halben
  const wechsel = aktive.map((p) => {
    const a = aktivJahr(p);
    return a ? Math.max(1, a + aktivenzeit - jahr) : Math.ceil(aktivenzeit / 2);
  });
  const zeile = (k, ahZahl, aktivZahl) => ({ jahr: jahr + k, ah: ahZahl, aktive: aktivZahl, verhaeltnis: aktivZahl > 0 ? ahZahl / aktivZahl : null });
  const reihe = [];
  for (let k = 1; k <= jahre; k++) {
    const gewechselt = wechsel.filter((w) => w <= k).length;
    const ahK = (jahrgaenge.length ? leben[k] * faktor : ah.length) + gewechselt + rezeptionen * Math.max(0, k - aktivenzeit);
    const aktivK = aktive.length - gewechselt + rezeptionen * Math.min(k, aktivenzeit);
    reihe.push(zeile(k, ahK, aktivK));
  }
  return {
    ahGruppe: gAh, aktivGruppe: gAktiv, heute: zeile(0, ah.length, aktive.length), jahre: reihe,
    aktivenzeit, ausVerzeichnis, rezeptionen, ohneAlter: ah.length - jahrgaenge.length, tafel: tafel.zeitraum,
  };
}

/** Alles für die Grafiken im Cockpit aus den (lebenden) Personen des Verzeichnisses */
export function bundInZahlen(personen, { statusGruppen = {}, jetzt = heute(), tafel = STERBETAFEL } = {}) {
  const nachwuchs = nachwuchsJeJahr(personen, { jetzt });
  const alter = altersstruktur(personen, { statusGruppen, jetzt, tafel });
  const bedarf = keilbedarf(personen, { jetzt, tafel });
  return {
    nachwuchs, alter, bedarf, bilanz: bundBilanz(nachwuchs, bedarf),
    traeger: traeger(personen, { statusGruppen, rezeptionen: nachwuchs.schnitt ?? 0, jetzt, tafel }),
    regionen: regionen(personen),
    berufe: berufsfelder(personen),
  };
}
