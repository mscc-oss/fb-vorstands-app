// Finanzübersicht lesen (nur Summen, V6)
// Die Tabelle „Finanzübersicht“ füllt apps-script/Finanzuebersicht.gs aus den Kassenbüchern:
//   Blatt „Stand“:      verband | stand | kontostand | einnahmenJahr | ausgabenJahr | offeneBeitraege | offenerBetrag
//   Blatt „Kategorien“: verband | jahr | kategorie | einnahmen | ausgaben
// Dazu von Hand (V21) – für einen Verband ohne Kassenbuch in Google Tabellen, aus der Jahresabrechnung:
//   Blatt „Jahre“:      verband | jahr | kontostand | darlehen | einnahmen | ausgaben   (Stand am 31.12. des Jahres)
// Einzelbuchungen und Namen stehen dort nie – sie bleiben im Kassenbuch.
// Dazu die Kontoauszüge (V25) aus „Vorstand-Daten“, Blatt „Kontoauszuege“: je Auszug und Kalenderjahr Zeitraum, alter
// und neuer Saldo, Einnahmen, Ausgaben und Zahl der Buchungen – nur Summen; das PDF liest die App nur auf dem Gerät.
import { zahl, alsIso } from './logik.js';
import { norm } from '../lib/text.js';

export const FINANZ_BLAETTER = {
  Stand: ['verband', 'stand', 'kontostand', 'einnahmenJahr', 'ausgabenJahr', 'offeneBeitraege', 'offenerBetrag'],
  Kategorien: ['verband', 'jahr', 'kategorie', 'einnahmen', 'ausgaben'],
  Jahre: ['verband', 'jahr', 'kontostand', 'darlehen', 'einnahmen', 'ausgaben'],
};

const k = (s) => norm(s).replace(/[^a-z0-9]/g, '');
const leer = (v) => String(v ?? '').trim() === '';
const gleich = (a, b) => k(a) === k(b);
const jahrVon = (v) => Number(String(v ?? '').match(/\d{4}/)?.[0]) || null;

/** Zeilen mit Kopfzeile → Objekte mit den bekannten Spalten (Groß-/Kleinschreibung egal) */
function objekte(zeilen, spalten) {
  const kopf = (zeilen[0] || []).map(k);
  const idx = Object.fromEntries(spalten.map((s) => [s, kopf.indexOf(k(s))]));
  return zeilen.slice(1)
    .filter((z) => z.some((v) => String(v ?? '').trim()))
    .map((z) => Object.fromEntries(spalten.map((s) => [s, idx[s] >= 0 ? z[idx[s]] ?? '' : ''])));
}

export function finanzenAusZeilen(standZeilen, kategorienZeilen, jahreZeilen = []) {
  const verbaende = objekte(standZeilen, FINANZ_BLAETTER.Stand).map((r) => ({
    verband: String(r.verband).trim(),
    stand: String(r.stand ?? '').trim(),
    kontostand: zahl(r.kontostand),
    einnahmenJahr: zahl(r.einnahmenJahr),
    ausgabenJahr: zahl(r.ausgabenJahr),
    offeneBeitraege: zahl(r.offeneBeitraege),
    offenerBetrag: zahl(r.offenerBetrag),
  })).filter((v) => v.verband);
  const kategorien = objekte(kategorienZeilen, FINANZ_BLAETTER.Kategorien).map((r) => ({
    verband: String(r.verband).trim(),
    jahr: jahrVon(r.jahr),
    kategorie: String(r.kategorie).trim() || 'Sonstiges',
    einnahmen: zahl(r.einnahmen),
    ausgaben: zahl(r.ausgaben),
  })).filter((r) => r.verband && r.jahr);
  // leere Zellen bleiben leer (null) – „0“ heißt wirklich null Euro
  const jahre = objekte(jahreZeilen, FINANZ_BLAETTER.Jahre).map((r) => ({
    verband: String(r.verband).trim(),
    jahr: jahrVon(r.jahr),
    kontostand: leer(r.kontostand) ? null : zahl(r.kontostand),
    darlehen: leer(r.darlehen) ? null : zahl(r.darlehen),
    einnahmen: leer(r.einnahmen) ? null : zahl(r.einnahmen),
    ausgaben: leer(r.ausgaben) ? null : zahl(r.ausgaben),
  })).filter((r) => r.verband && r.jahr);
  return { verbaende, kategorien, jahre };
}

/** Kategorien eines Verbands und Jahres, größte Beträge zuerst */
export function kategorienVon(finanzen, verband, jahr) {
  return finanzen.kategorien
    .filter((r) => gleich(r.verband, verband) && r.jahr === jahr)
    .sort((a, b) => Math.max(b.einnahmen, b.ausgaben) - Math.max(a.einnahmen, a.ausgaben));
}

export function jahreVon(finanzen) {
  return [...new Set(finanzen.kategorien.map((r) => r.jahr))].sort((a, b) => b - a);
}

/** Einnahmen und Ausgaben eines Jahres: aus „Jahre“, sonst die Summe der Kategorien (null, wenn es keine gibt) */
export function summenJahr(finanzen, verband, jahr) {
  const j = (finanzen.jahre || []).find((r) => gleich(r.verband, verband) && r.jahr === jahr);
  const kat = finanzen.kategorien.filter((r) => gleich(r.verband, verband) && r.jahr === jahr);
  const summe = (feld) => (kat.length ? kat.reduce((n, r) => n + r[feld], 0) : null);
  return { einnahmen: j?.einnahmen ?? summe('einnahmen'), ausgaben: j?.ausgaben ?? summe('ausgaben') };
}

const cent = (x) => Math.round(x * 100);
/** Nummer des Auszugs („12/2026“ → 12) – ordnet Auszüge desselben Tages */
const nummer = (a) => Number(String(a.auszug).split('/')[0]) || 0;

/**
 * Umsätze als PDF aus dem Online-Banking (V27): Sie tragen statt einer Nummer die Bezeichnung „Umsätze TT.MM.JJJJ HH:MM“
 * – Tag und Uhrzeit, zu denen die Liste erstellt wurde (ohne diese Angabe „Umsätze TT.MM.JJJJ–TT.MM.JJJJ“).
 */
export const istUmsaetze = (auszug) => /^Umsätze\b/.test(String(auszug ?? '').trim());
/** Stand einer Umsatzliste aus ihrer Bezeichnung: { tag: 'JJJJ-MM-TT', zeit: 'HH:MM' } oder null */
export function umsaetzeStand(auszug) {
  const m = String(auszug ?? '').trim().match(/^Umsätze (\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/);
  return m ? { tag: `${m[3]}-${m[2]}-${m[1]}`, zeit: `${m[4]}:${m[5]}` } : null;
}
/** Überschrift eines eingelesenen Auszugs: „Auszug 11/2026“, „Umsätze“ oder „Auszug“ */
export const auszugTitel = (a) => (istUmsaetze(a.auszug) ? 'Umsätze' : a.auszug ? `Auszug ${a.auszug}` : 'Auszug');

/** Name einer Sammelzeile für Auszüge, die vor V26 ohne Kategorien eingelesen wurden */
export const NICHT_ZUGEORDNET = 'Nicht zugeordnet';

/**
 * Eingebaute Kategorien (V26): Stichworte in Vorgang, Gegenseite und Verwendungszweck, die erste passende Regel gilt;
 * `nur` trennt Einnahmen und Ausgaben. Eine Rücklastschrift zählt zu den Einnahmen, die sie zurückbucht (wie im
 * Kassenbuch, V24). Die ersten drei sind die Regeln aus apps-script/Kontoauszuege.gs; was nichts trifft, zählt als
 * „Sonstige …“. Eigene Stichworte je Kasse (V28) gelten davor.
 */
export const STANDARD_REGELN = [
  { kategorie: 'Mitgliedsbeiträge', stichworte: ['Beitrag'], nur: 'einnahmen' },
  { kategorie: 'Spenden', stichworte: ['Spende', 'Zuwendung'], nur: 'einnahmen' },
  { kategorie: 'Mieten', stichworte: ['Miete', 'Nebenkosten'], nur: 'einnahmen' },
  { kategorie: 'Zinsen', stichworte: ['Zinsen', 'Habenzins'], nur: 'einnahmen' },
  { kategorie: 'Steuern und Abgaben', stichworte: ['Grundsteuer', 'Finanzamt', 'Rundfunkbeitrag', 'Abfall', 'Müllgebühr'], nur: 'ausgaben' },
  { kategorie: 'Versicherungen', stichworte: ['Versicherung'], nur: 'ausgaben' },
  { kategorie: 'Bankgebühren', stichworte: ['Abschlussposten', 'Entgelt', 'Kontoführung', 'Gebühr'], nur: 'ausgaben' },
  { kategorie: 'Beiträge an Verbände', stichworte: ['Beitrag', 'Dachverband'], nur: 'ausgaben' },
  { kategorie: 'Veranstaltungen', stichworte: ['Stiftungsfest', 'Kommers', 'Kneipe', 'Feier', 'Veranstaltung'], nur: 'ausgaben' },
  { kategorie: 'Zuschüsse', stichworte: ['Zuschuss', 'Aktivitas'], nur: 'ausgaben' },
  { kategorie: 'Druck und Porto', stichworte: ['Druck', 'Porto', 'Briefmarke', 'Versand'], nur: 'ausgaben' },
  { kategorie: 'Energie', stichworte: ['Strom', 'Abschlag', 'Stadtwerke', 'Energie', 'Fernwärme', 'Heizöl'], nur: 'ausgaben' },
  { kategorie: 'Instandhaltung', stichworte: ['Reparatur', 'Handwerker', 'Instandhaltung', 'Wartung', 'Sanitär'], nur: 'ausgaben' },
  { kategorie: 'Reinigung', stichworte: ['Reinigung'], nur: 'ausgaben' },
  { kategorie: 'Internet und Telefon', stichworte: ['Telekom', 'Vodafone', 'Internet', 'Telefon', 'Mobilfunk'], nur: 'ausgaben' },
  { kategorie: 'Verwaltung', stichworte: ['Hosting', 'Domain', 'Webhoster', 'Software', 'Lizenz', 'Büromaterial'], nur: 'ausgaben' },
];
export const SONSTIGE = { ein: 'Sonstige Einnahmen', aus: 'Sonstige Ausgaben' };

/** Ein eigenes Stichwort braucht mindestens so viele Zeichen – sonst träfe es fast jede Buchung */
export const STICHWORT_MIN = 3;
/** Stichworte einer Zeile: durch Komma, Semikolon oder Zeilenumbruch getrennt, für den Vergleich vereinheitlicht */
export const stichworteAus = (text) => [...new Set(String(text ?? '').split(/[,;\n]+/).map((w) => norm(w).replace(/\s+/g, ' '))
  .filter((w) => w.length >= STICHWORT_MIN))].sort();

/**
 * Eigene Stichworte eines Verbands (V28) aus den Zeilen des Blatts „Stichworte“: [{ kategorie, stichworte, nur }], die
 * Stichworte vereinheitlicht (klein, ä → ae, ß → ss) und – wie die Regeln selbst – sortiert, damit Reihenfolge und
 * Schreibweise in der Tabelle nichts ändern. Zeilen ohne Kategorie oder ohne gültiges Stichwort fallen weg.
 */
export function eigeneRegeln(zeilen = [], verband = '') {
  const regeln = [];
  for (const z of zeilen || []) {
    if (verband && !gleich(z.verband, verband)) continue;
    const kategorie = String(z.kategorie ?? '').replace(/[;=]/g, ' ').replace(/\s+/g, ' ').trim();
    const stichworte = stichworteAus(z.stichworte);
    const nur = z.nur === 'einnahmen' || z.nur === 'ausgaben' ? z.nur : '';
    if (kategorie && stichworte.length) regeln.push({ kategorie, stichworte, nur });
  }
  return regeln.sort((a, b) => a.kategorie.localeCompare(b.kategorie, 'de') || a.stichworte.join(',').localeCompare(b.stichworte.join(',')) || a.nur.localeCompare(b.nur));
}

/**
 * Stand der Regeln (V28): ein kurzes Kürzel aus den eigenen Stichworten eines Verbands und den eingebauten. Jede Zeile in
 * „Kontoauszuege“ trägt den Stand, nach dem sie eingeordnet wurde (`regeln`); weicht er vom jetzigen ab, ist sie nach
 * älteren Stichworten eingeordnet. Leer (vor V28) = nur die eingebauten.
 */
export function regelnStand(eigene = [], regeln = STANDARD_REGELN) {
  const t = JSON.stringify(['V28', eigene.map((r) => [r.kategorie, r.stichworte, r.nur || '']), regeln.map((r) => [r.kategorie, r.stichworte, r.nur || ''])]);
  let a = 0x811c9dc5;
  let b = 0x5bd1e995;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 2246822507);
  }
  return ((a >>> 0).toString(36) + (b >>> 0).toString(36)).slice(0, 10);
}
/** Stand nur mit den eingebauten Regeln – so gelten Zeilen von vor V28 */
export const STANDARD_STAND = regelnStand([]);

/**
 * Summen je Kategorie eines Teils als Text (V26): „Name=Einnahmen/Ausgaben; …“ in Euro mit Punkt, nach Namen sortiert –
 * so ist derselbe Auszug immer derselbe Text. `kategorien`: Map oder Objekt Name → { ein, aus } in Cent.
 */
export function kategorienText(kategorien) {
  const liste = kategorien instanceof Map ? [...kategorien] : Object.entries(kategorien || {});
  return liste.map(([name, k]) => [String(name).replace(/[;=]/g, ' ').trim() || 'Ohne Namen', k])
    .sort((a, b) => a[0].localeCompare(b[0], 'de'))
    .map(([name, k]) => `${name}=${(k.ein / 100).toFixed(2)}/${(k.aus / 100).toFixed(2)}`).join('; ');
}

/** „Name=Einnahmen/Ausgaben; …“ → [{ name, ein, aus }] in Euro; Unlesbares fällt weg */
export function kategorienAus(text) {
  return String(text ?? '').split(';').map((t) => t.trim()).filter(Boolean).flatMap((t) => {
    const i = t.lastIndexOf('=');
    if (i <= 0) return [];
    const [ein = '', aus = ''] = t.slice(i + 1).split('/');
    return [{ name: t.slice(0, i).trim(), ein: zahl(ein), aus: zahl(aus) }];
  });
}

/** Kontoauszüge (Datensätze aus „Vorstand-Daten“) → Summen als Zahlen, ältester zuerst */
export function auszuegeAus(liste = []) {
  return (liste || []).map((d) => ({
    id: d.id, verband: String(d.verband ?? '').trim(), konto: String(d.konto ?? '').trim(), auszug: String(d.auszug ?? '').trim(),
    von: alsIso(d.von), bis: alsIso(d.bis), alterSaldo: zahl(d.alterSaldo), neuerSaldo: zahl(d.neuerSaldo),
    einnahmen: zahl(d.einnahmen), ausgaben: zahl(d.ausgaben), buchungen: Math.round(zahl(d.buchungen)),
    kategorien: kategorienAus(d.kategorien), kategorienText: String(d.kategorien ?? '').trim(), regeln: String(d.regeln ?? '').trim(),
    geaendert: d.geaendert || '', _zeile: d._zeile,
  })).filter((a) => a.verband && a.von && a.bis)
    .sort((a, b) => a.bis.localeCompare(b.bis) || a.von.localeCompare(b.von) || nummer(a) - nummer(b));
}

const monatVon = (tag) => tag.slice(0, 7);
const naechsterMonat = (m) => {
  const [j, n] = m.split('-').map(Number);
  return n === 12 ? `${j + 1}-01` : `${j}-${String(n + 1).padStart(2, '0')}`;
};
/** letzter Tag eines Monats „JJJJ-MM“ als „JJJJ-MM-TT“ */
export const monatsEnde = (m) => {
  const [j, n] = m.split('-').map(Number);
  return `${m}-${String(new Date(j, n, 0).getDate()).padStart(2, '0')}`;
};

/**
 * Konto im Verlauf (V26): je Kalendermonat vom ersten bis zum jüngsten eingelesenen Auszug eines Verbands Einnahmen,
 * Ausgaben, Kontostand am Anfang (`anfang`) und am Ende (`kontostand`). Ein Teil zählt zum Monat seines letzten Tags.
 * Den Stand kennt die App, solange die Kette lückenlos ist (alter Saldo = neuer Saldo davor); ein Monat ohne Auszug,
 * an den der nächste lückenlos anschließt, hatte keine Buchungen. `luecke`: hier fehlt ein Auszug. `laufend`: der Monat
 * des jüngsten Auszugs, solange der nicht bis zum Monatsende reicht. Beträge in Euro.
 */
export function kontoMonate(auszuege, verband) {
  const eigene = (auszuege || []).filter((a) => gleich(a.verband, verband));
  if (!eigene.length) return [];
  const letzter = monatVon(eigene.at(-1).bis);
  const monate = [];
  let i = 0;
  let stand = null; // Cent: Stand nach dem letzten Teil davor
  for (let m = monatVon(eigene[0].bis); m <= letzter; m = naechsterMonat(m)) {
    const teile = [];
    while (i < eigene.length && monatVon(eigene[i].bis) === m) teile.push(eigene[i++]);
    let luecke = false;
    let anfang = stand;
    if (teile.length) {
      if (stand == null || cent(teile[0].alterSaldo) !== stand) {
        luecke = stand != null;
        anfang = cent(teile[0].alterSaldo);
      }
      teile.forEach((t, k) => { if (k && cent(t.alterSaldo) !== cent(teile[k - 1].neuerSaldo)) luecke = true; });
      stand = cent(teile.at(-1).neuerSaldo);
    } else if (stand == null || i >= eigene.length || cent(eigene[i].alterSaldo) !== stand) {
      // kein Auszug, und der nächste schließt nicht an: Stand unbekannt
      luecke = stand != null;
      stand = null;
      anfang = null;
    }
    const summe = (feld) => teile.reduce((n, t) => n + cent(t[feld]), 0) / 100;
    monate.push({
      monat: m, einnahmen: summe('einnahmen'), ausgaben: summe('ausgaben'), anfang: anfang == null ? null : anfang / 100,
      kontostand: stand == null ? null : stand / 100, luecke, ohneAuszug: !teile.length, laufend: false,
    });
  }
  const ende = monate.at(-1);
  ende.laufend = eigene.at(-1).bis < monatsEnde(ende.monat);
  ende.stand = eigene.at(-1).bis;
  return monate;
}

/**
 * Summen je Kategorie in den Monaten `monate` (Liste „JJJJ-MM“), größte zuerst: [{ name, einnahmen, ausgaben }] in Euro.
 * Zeilen von vor V26 ohne Kategorien zählen als „Nicht zugeordnet“.
 */
export function kontoKategorien(auszuege, verband, monate) {
  const im = new Set(monate);
  const summen = new Map();
  for (const a of (auszuege || []).filter((x) => gleich(x.verband, verband) && im.has(monatVon(x.bis)))) {
    const liste = a.kategorien?.length ? a.kategorien : [{ name: NICHT_ZUGEORDNET, ein: a.einnahmen, aus: a.ausgaben }];
    for (const k of liste) {
      const s = summen.get(k.name) || { ein: 0, aus: 0 };
      s.ein += cent(k.ein);
      s.aus += cent(k.aus);
      summen.set(k.name, s);
    }
  }
  return [...summen].map(([name, s]) => ({ name, einnahmen: s.ein / 100, ausgaben: s.aus / 100 }))
    .sort((a, b) => Math.max(b.einnahmen, b.ausgaben) - Math.max(a.einnahmen, a.ausgaben) || a.name.localeCompare(b.name, 'de'));
}

/** Einnahmen und Ausgaben einer Kategorie je Monat (Liste „JJJJ-MM“): [{ monat, einnahmen, ausgaben }] in Euro */
export function kategorieMonate(auszuege, verband, name, monate) {
  return monate.map((m) => {
    let ein = 0;
    let aus = 0;
    for (const a of (auszuege || []).filter((x) => gleich(x.verband, verband) && monatVon(x.bis) === m)) {
      const liste = a.kategorien?.length ? a.kategorien : [{ name: NICHT_ZUGEORDNET, ein: a.einnahmen, aus: a.ausgaben }];
      for (const k of liste.filter((x) => x.name === name)) {
        ein += cent(k.ein);
        aus += cent(k.aus);
      }
    }
    return { monat: m, einnahmen: ein / 100, ausgaben: aus / 100 };
  });
}

/** Zeiträume für die Auswahl: „12 Monate“, „24 Monate“ (wenn es mehr gibt) und jedes Kalenderjahr mit Auszügen, jüngstes zuerst */
export function kontoZeitraeume(monate) {
  const alle = monate.map((m) => m.monat);
  const jahre = [...new Set(alle.map((m) => m.slice(0, 4)))].sort().reverse();
  return [
    { id: '12', text: '12 Monate', monate: alle.slice(-12) },
    ...(alle.length > 12 ? [{ id: '24', text: '24 Monate', monate: alle.slice(-24) }] : []),
    ...jahre.map((j) => ({ id: j, text: j, monate: alle.filter((m) => m.startsWith(j)) })),
  ];
}

/**
 * Stand eines Verbands aus seinen Kontoauszügen (V25): der neue Saldo des jüngsten Auszugs; Einnahmen und Ausgaben im
 * Jahr dieses Auszugs über die lückenlose Kette davor (alter Saldo = neuer Saldo des Auszugs davor). Beginnt die Kette am
 * 1. Januar oder schließt sie lückenlos an das Vorjahr an, gelten die Summen fürs ganze Jahr (`ab` = 1. Januar), sonst
 * ab ihrem ersten Tag. `luecke`: Vor der Kette fehlt ein Auszug – der alte Saldo passt nicht zum Auszug davor.
 * `umsaetze`: Der jüngste ist eine Umsatzliste (V27); `zeit`: ihre Uhrzeit, wenn sie am letzten Tag erstellt wurde.
 */
export function auszugStand(auszuege, verband) {
  const eigene = (auszuege || []).filter((a) => gleich(a.verband, verband));
  if (!eigene.length) return null;
  const letzter = eigene.at(-1);
  const jahr = Number(letzter.bis.slice(0, 4));
  let k = eigene.length - 1;
  while (k > 0 && eigene[k - 1].bis.startsWith(`${jahr}-`) && cent(eigene[k - 1].neuerSaldo) === cent(eigene[k].alterSaldo)) k--;
  const kette = eigene.slice(k);
  const vorher = eigene[k - 1];
  const anschluss = !!vorher && cent(vorher.neuerSaldo) === cent(kette[0].alterSaldo);
  const ganzesJahr = kette[0].von <= `${jahr}-01-01` || (anschluss && !vorher.bis.startsWith(`${jahr}-`));
  const summe = (feld) => kette.reduce((n, a) => n + cent(a[feld]), 0) / 100;
  const erstellt = umsaetzeStand(letzter.auszug);
  return {
    verband, konto: letzter.konto, stand: letzter.bis, kontostand: letzter.neuerSaldo, jahr, ab: ganzesJahr ? `${jahr}-01-01` : kette[0].von,
    einnahmenJahr: summe('einnahmen'), ausgabenJahr: summe('ausgaben'), luecke: vorher && !anschluss ? { nach: vorher.bis, vor: kette[0].von } : null,
    anzahl: eigene.length, umsaetze: istUmsaetze(letzter.auszug), zeit: erstellt?.tag === letzter.bis ? erstellt.zeit : '',
  };
}

/**
 * Eingelesene Auszüge eines Verbands für die Liste, jüngster zuerst: Teile eines Auszugs über den Jahreswechsel (gleiche
 * Nummer) zusammengefasst – mit Zeitraum, neuem Saldo, Summen und den Zeilen, die beim Entfernen archiviert werden.
 */
export function auszuegeVon(auszuege, verband) {
  const gruppen = [];
  for (const a of (auszuege || []).filter((x) => gleich(x.verband, verband))) {
    const g = a.auszug ? gruppen.find((x) => x.konto === a.konto && x.auszug === a.auszug) : null;
    if (g) g.teile.push(a);
    else gruppen.push({ konto: a.konto, auszug: a.auszug, teile: [a] });
  }
  const summe = (g, feld) => g.teile.reduce((n, a) => n + cent(a[feld]), 0) / 100;
  return gruppen.map((g) => ({
    ...g, id: g.teile[0].id, von: g.teile[0].von, bis: g.teile.at(-1).bis, neuerSaldo: g.teile.at(-1).neuerSaldo,
    einnahmen: summe(g, 'einnahmen'), ausgaben: summe(g, 'ausgaben'), buchungen: g.teile.reduce((n, a) => n + a.buchungen, 0),
  })).reverse();
}

/**
 * Eingelesene Auszüge eines Verbands, die nach anderen Stichworten eingeordnet sind als jetzt (V28) – oder mit Buchungen,
 * aber ohne Kategorien (vor V26; ein Teil ohne Buchungen hat keine). Wie `auszuegeVon` (jüngster zuerst); noch einmal
 * einlesen ordnet sie neu ein.
 */
export function auszuegeVeraltet(auszuege, verband, stichworte = []) {
  const stand = regelnStand(eigeneRegeln(stichworte, verband));
  return auszuegeVon(auszuege, verband).filter((g) => g.teile.some((t) => (!t.kategorien?.length && t.buchungen > 0) || (t.regeln || STANDARD_STAND) !== stand));
}

/**
 * Alle Verbände mit ihrem letzten Stand – aus „Stand“ (Kassenbuch, täglich), sonst aus dem letzten Jahr in „Jahre“
 * (Jahresabrechnung, Stand 31.12.). Ist ein eingelesener Kontoauszug jünger (V25), gelten sein Saldo und seine Summen;
 * offene Beiträge kennt weiter nur das Kassenbuch, Darlehen nur die Jahresabrechnung (`darlehenJahr`).
 * `immer`: Verbände, die auch ohne Zahlen erscheinen (quelle 'leer'). Reihenfolge: wie in „Stand“, dann `immer`, dann
 * die übrigen nach dem Namen.
 */
export function kassen(finanzen, { immer = [] } = {}) {
  const jahre = finanzen.jahre || [];
  const auszuege = finanzen.auszuege || [];
  const namen = [];
  for (const n of [...finanzen.verbaende.map((v) => v.verband), ...immer, ...[...jahre, ...finanzen.kategorien, ...auszuege].map((r) => r.verband).sort()]) {
    if (!namen.some((x) => gleich(x, n))) namen.push(n);
  }
  return namen.map((name) => {
    const s = finanzen.verbaende.find((v) => gleich(v.verband, name));
    const letztes = jahre.filter((r) => gleich(r.verband, name)).sort((a, b) => b.jahr - a.jahr)[0];
    const darlehen = { darlehen: letztes?.darlehen ?? null, darlehenJahr: letztes?.darlehen != null ? letztes.jahr : null, mitKassenbuch: !!s };
    let k;
    if (s) k = { ...s, quelle: 'kassenbuch', jahr: null, ...darlehen };
    else if (letztes) {
      const sj = summenJahr(finanzen, name, letztes.jahr);
      k = {
        verband: name, quelle: 'jahresabschluss', jahr: letztes.jahr, stand: `31.12.${letztes.jahr}`, kontostand: letztes.kontostand,
        ...darlehen, einnahmenJahr: sj.einnahmen, ausgabenJahr: sj.ausgaben, offeneBeitraege: 0, offenerBetrag: 0,
      };
    } else {
      k = {
        verband: name, quelle: finanzen.kategorien.some((r) => gleich(r.verband, name)) ? 'kategorien' : 'leer', stand: '', kontostand: null, jahr: null,
        ...darlehen, einnahmenJahr: null, ausgabenJahr: null, offeneBeitraege: 0, offenerBetrag: 0,
      };
    }
    const a = auszugStand(auszuege, name);
    if (!a) return k;
    const bisher = k.quelle === 'kassenbuch' ? alsIso(k.stand) : k.quelle === 'jahresabschluss' ? `${k.jahr}-12-31` : '';
    if (bisher && bisher >= a.stand) return { ...k, auszug: a };
    return {
      ...k, quelle: 'kontoauszug', stand: a.stand, kontostand: a.kontostand, jahr: a.jahr, ab: a.ab,
      einnahmenJahr: a.einnahmenJahr, ausgabenJahr: a.ausgabenJahr, auszug: a,
    };
  });
}

/**
 * Verlauf eines Verbands je Jahr (aufsteigend): Einnahmen, Ausgaben, Ergebnis, Guthaben und Darlehen am Jahresende,
 * Saldo (Guthaben − Darlehen). Das Guthaben steht in „Jahre“; fehlt es und gibt es einen Stand aus dem Kassenbuch,
 * rechnet die App zurück: Kontostand heute minus alles, was seitdem ein- und ausging (laut „Kategorien“) – nur über
 * lückenlose Jahre. Das laufende Jahr ohne Abschluss ist `laufend` (Guthaben = heute).
 */
export function verlaufVon(finanzen, verband, { jetzt = new Date() } = {}) {
  const aktuell = jetzt.getFullYear();
  const jahre = [...new Set([...(finanzen.jahre || []), ...finanzen.kategorien].filter((r) => gleich(r.verband, verband)).map((r) => r.jahr))]
    .filter((j) => j <= aktuell).sort((a, b) => a - b);
  const zeilen = jahre.map((jahr) => {
    const j = (finanzen.jahre || []).find((r) => gleich(r.verband, verband) && r.jahr === jahr);
    const { einnahmen, ausgaben } = summenJahr(finanzen, verband, jahr);
    return {
      jahr, einnahmen, ausgaben, ergebnis: einnahmen != null && ausgaben != null ? einnahmen - ausgaben : null,
      kontostand: j?.kontostand ?? null, darlehen: j?.darlehen ?? null, laufend: jahr === aktuell && !j, abschluss: !!j,
    };
  });
  const stand = finanzen.verbaende.find((v) => gleich(v.verband, verband));
  if (stand) {
    let k = stand.kontostand; // heute, dann jeweils am Ende des Jahres davor
    // ohne Buchungen im laufenden Jahr ist der Stand von heute der vom Jahresende
    let erwartet = zeilen.at(-1)?.jahr === aktuell - 1 ? aktuell - 1 : aktuell;
    for (let i = zeilen.length - 1; i >= 0; i--) {
      const z = zeilen[i];
      if (z.jahr !== erwartet || z.ergebnis == null) break; // Lücke: weiter zurück lässt sich nicht rechnen
      if (z.kontostand == null) z.kontostand = k;
      k = z.kontostand - z.ergebnis;
      erwartet--;
    }
  }
  for (const z of zeilen) z.saldo = z.kontostand != null ? z.kontostand - (z.darlehen ?? 0) : null;
  return zeilen;
}
