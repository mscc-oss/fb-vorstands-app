// Datenmodell der Tabellen „Vorstand-Daten“ und „Vorstand-Finanzen“ (verbindliche Fassung; beschrieben in
// docs/ENTWICKLUNG.md, „Datenmodell“). Jedes Blatt beginnt mit den Verwaltungsspalten; Zeile 1 enthält die Spaltennamen.
// Gelöscht wird nie, nur archiviert. Welches Blatt in welcher Tabelle liegt, steht unten (TABELLEN, V30).

export const VERWALTUNG = ['id', 'erstellt', 'erstelltVon', 'geaendert', 'geaendertVon', 'archiviert'];

export const BEREICHE = ['Aktivitas', 'AHV', 'HBV', 'Haus', 'Allgemein'];

/** Verbände mit eigener Kasse – je einer Karte unter „Finanzen“ */
export const KASSEN = ['AHV', 'HBV'];

export const BLAETTER = {
  Aufgaben: {
    spalten: ['titel', 'beschreibung', 'verantwortlich', 'bereich', 'faellig', 'status', 'prioritaet', 'sitzungId', 'topId'],
    pflicht: ['titel'],
    werte: { status: ['offen', 'in Arbeit', 'erledigt'], prioritaet: ['niedrig', 'normal', 'hoch'], bereich: BEREICHE },
  },
  Sitzungen: {
    spalten: ['titel', 'art', 'beginn', 'ort', 'kalenderId', 'protokollId', 'status', 'anwesend'],
    pflicht: ['titel', 'beginn'],
    werte: { art: ['Vorstand', 'AHV', 'HBV', 'Konvent'], status: ['geplant', 'eingeladen', 'durchgeführt', 'protokolliert'] },
  },
  Tagesordnung: {
    spalten: ['sitzungId', 'nr', 'titel', 'eingereichtVon', 'dauerMin', 'beschreibung', 'notizen', 'ergebnis'],
    pflicht: ['sitzungId', 'titel'],
  },
  Beschluesse: {
    spalten: ['sitzungId', 'topId', 'text', 'ja', 'nein', 'enthaltung', 'angenommen'],
    pflicht: ['sitzungId', 'text'],
  },
  // Eine Zeile je Zimmer, wie die bisherige Zimmerliste (V12); Warmmiete = Miete + Nebenkosten + Internet rechnet die App
  Zimmer: {
    spalten: ['zimmer', 'lage', 'flaeche', 'art', 'bewohntVon', 'mietbeginn', 'mietende', 'miete', 'nebenkosten', 'internet', 'kaution',
      'folgemieter', 'folgeAb', 'vertragId', 'anmerkungen'],
    pflicht: ['zimmer'],
    werte: { art: ['Mietzimmer', 'Gästezimmer'] },
  },
  Fristen: {
    spalten: ['titel', 'bereich', 'faellig', 'wiederholung', 'verantwortlich', 'kalenderId', 'erledigtAm'],
    pflicht: ['titel', 'faellig'],
    werte: { bereich: BEREICHE, wiederholung: ['keine', 'monatlich', 'vierteljährlich', 'halbjährlich', 'jährlich'] },
  },
  // Kontoauszüge (V25, V26, V27): nur Summen, eine Zeile je Auszug und Kalendermonat – nie Buchungen, Namen oder
  // Verwendungszwecke. Konto: die letzten vier Stellen der IBAN („…1234“); Beträge in Euro mit Punkt („1234.56“), Tage
  // als JJJJ-MM-TT; kategorien: Summen je Kategorie als „Name=Einnahmen/Ausgaben; …“. Die App liest das PDF nur auf dem
  // Gerät (js/vorstand/kontoauszug.js).
  // regeln (V28): Kürzel der Stichworte, nach denen eingeordnet wurde – leer heißt: nur die eingebauten (vor V28).
  Kontoauszuege: {
    spalten: ['verband', 'konto', 'auszug', 'von', 'bis', 'alterSaldo', 'neuerSaldo', 'einnahmen', 'ausgaben', 'buchungen', 'kategorien', 'regeln'],
    pflicht: ['verband', 'von', 'bis', 'alterSaldo', 'neuerSaldo'],
    werte: { verband: KASSEN },
  },
  // Eigene Stichworte je Kasse (V28): je Zeile eine Kategorie mit ihren Stichworten („Getränke, Grillfest“), wahlweise nur
  // für Einnahmen oder Ausgaben. Gelten beim Einlesen vor den eingebauten; Wörter, keine Buchungen und keine Namen.
  Stichworte: {
    spalten: ['verband', 'kategorie', 'stichworte', 'nur'],
    pflicht: ['verband', 'kategorie', 'stichworte'],
    werte: { verband: KASSEN, nur: ['einnahmen', 'ausgaben'] },
  },
  // Änderungsprotokoll: schreibt nur die Tabellen-Schicht selbst, und nur durch Anhängen
  Verlauf: {
    spalten: ['wann', 'wer', 'blatt', 'datensatz', 'aktion', 'vorher', 'nachher'],
    nurAnhaengen: true,
    ohneVerwaltung: true,
  },
};

/**
 * Welche Blätter in welcher Tabelle liegen (V30). „Vorstand-Daten“ öffnet jeder mit Zugang zur App, auch der
 * Aktivenvorstand; „Vorstand-Finanzen“ nur, wer die Finanzen sehen darf – Google prüft das, nicht die App (V6). Jede
 * führt ihren eigenen „Verlauf“, denn auch der hält Beträge fest. Solange keine „Vorstand-Finanzen“ eingetragen ist
 * (vor dem Umzug), liegen die Finanzblätter wie bisher in „Vorstand-Daten“.
 */
export const FINANZBLAETTER = ['Kontoauszuege', 'Stichworte'];
export const TABELLEN = {
  daten: ['Aufgaben', 'Sitzungen', 'Tagesordnung', 'Beschluesse', 'Zimmer', 'Fristen', 'Verlauf'],
  finanzen: [...FINANZBLAETTER, 'Verlauf'],
};

/** Liegt das Blatt in „Vorstand-Finanzen“? */
export const istFinanzblatt = (blatt) => FINANZBLAETTER.includes(blatt);

/** Blätter einer Tabelle; „Vorstand-Daten“ ohne eigene Finanztabelle mit den Finanzblättern (wie vor V30) */
export function blaetterIn(tabelle, { finanzGetrennt = true } = {}) {
  if (tabelle === 'finanzen') return [...TABELLEN.finanzen];
  return finanzGetrennt ? [...TABELLEN.daten] : [...TABELLEN.daten.slice(0, -1), ...FINANZBLAETTER, 'Verlauf'];
}

/** Ist das ein Blatt aus dem Schema – auf Wunsch: eines aus dieser Liste? */
export function istBlatt(blatt, liste = null) {
  return Object.prototype.hasOwnProperty.call(BLAETTER, blatt) && (!liste || liste.includes(blatt));
}

/** Alle Spalten eines Blatts in der Reihenfolge der Tabelle */
export function spaltenVon(blatt) {
  if (!istBlatt(blatt)) throw new Error(`Unbekanntes Blatt: ${blatt}`);
  const b = BLAETTER[blatt];
  return b.ohneVerwaltung ? [...b.spalten] : [...VERWALTUNG, ...b.spalten];
}

/** Zeile (Array) → Datensatz (Objekt) */
export function zeileZuDatensatz(blatt, zeile = []) {
  return Object.fromEntries(spaltenVon(blatt).map((k, i) => [k, zeile[i] ?? '']));
}

/** Datensatz → Zeile; prüft Pflichtfelder und feste Wertelisten */
export function datensatzZuZeile(blatt, d) {
  const spalten = spaltenVon(blatt);
  const { pflicht = [], werte = {} } = BLAETTER[blatt];
  for (const k of pflicht) {
    if (String(d[k] ?? '').trim() === '') throw new Error(`${blatt}: „${k}“ fehlt.`);
  }
  for (const [k, erlaubt] of Object.entries(werte)) {
    if (d[k] && !erlaubt.includes(d[k])) throw new Error(`${blatt}.${k}: „${d[k]}“ ist nicht erlaubt.`);
  }
  return spalten.map((k) => String(d[k] ?? ''));
}
