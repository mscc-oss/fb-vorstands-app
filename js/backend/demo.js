// Demo-Modus: erfundene Daten im Nachbau der Google-Schnittstellen (V8)
// Alle Personen, Termine, Beträge und Verträge sind frei erfunden. Die Daten liegen nur im Speicher;
// Änderungen gelten bis zum Neuladen. Daten sind relativ zum heutigen Tag, damit die Demo immer aktuell wirkt.
import { googleNachbau, dokumentAus, dokumentAlsGoogle, dokumentAendern } from '../vorstand/nachbau.js';
import { assertWriteAllowed, zieleSetzen } from '../vorstand/waechter.js';
import { BLAETTER, blaetterIn, spaltenVon, datensatzZuZeile } from '../vorstand/schema.js';
import { topsVon, sitzungsBeschreibung } from '../vorstand/logik.js';
import {
  abschnittAnfragen, ersetzenAnfragen, bereicheVon, dokEnde, letzterAbsatzLeer, ueberschriftBei, anwesendText, ergebnisseText,
} from '../vorstand/protokolldok.js';
import { isoDate, addDays, startOfDay } from '../lib/dates.js';
import { eigeneRegeln, regelnStand } from '../vorstand/finanzen.js';
import { VorstandBackend } from './backend.js';

const DOMAIN = 'beispiel.de';
const mail = (name) => `${name}@${DOMAIN}`;

export const DEMO_VORSTAND = [
  ['carl.beispiel', 'Carl Beispiel', 'x – Sprecher'],
  ['jonas.muster', 'Jonas Muster', 'xx – Schriftwart'],
  ['felix.probe', 'Felix Probe', 'xxx – Kassenwart Aktivitas'],
  ['heinrich.vorbild', 'Dr. Heinrich Vorbild', 'Vorsitz AHV'],
  ['thomas.rechner', 'Thomas Rechner', 'Kassenwart AHV'],
  ['klaus.bauer', 'Klaus Bauer', 'Vorsitz HBV'],
  ['martin.zahl', 'Martin Zahl', 'Kassenwart HBV'],
  ['paul.hausmann', 'Paul Hausmann', 'Hauswart'],
];
const V = Object.fromEntries(DEMO_VORSTAND.map(([k]) => [k.split('.')[0], mail(k)]));

/** Kleiner Zufallsgenerator mit festem Startwert: jedes Mal dieselben erfundenen Mitglieder */
function zufall(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function demoDaten(jetzt = new Date()) {
  const h = startOfDay(jetzt);
  const tag = (n) => isoDate(addDays(h, n));
  const um = (n, std, min = 0) => `${tag(n)}T${String(std).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  const zeitstempel = (n) => new Date(addDays(h, n).getTime() + 9 * 3600_000).toISOString();
  const ich = { email: V.carl, name: 'Carl Beispiel', photo: '', firstName: 'Carl', hd: DOMAIN };

  /* ------------------------------------------------------------ Vorstand-Daten */
  const blaetter = Object.fromEntries(Object.keys(BLAETTER).map((b) => [b, [spaltenVon(b)]]));
  const neu = (blatt, d, alter = -30, wer = V.carl) => {
    blaetter[blatt].push(datensatzZuZeile(blatt, {
      erstellt: zeitstempel(alter), erstelltVon: wer, geaendert: zeitstempel(alter), geaendertVon: wer, archiviert: '', ...d,
    }));
  };

  const sitzungen = [
    { id: 's1', titel: 'Vorstandssitzung', art: 'Vorstand', beginn: um(-35, 19, 30), ort: 'Haus, Kneipsaal', kalenderId: 'ev-s1', status: 'protokolliert',
      anwesend: [V.carl, V.jonas, V.felix, V.heinrich, V.thomas, V.klaus, V.paul].join(', ') },
    { id: 's2', titel: 'Vorstandssitzung', art: 'Vorstand', beginn: um(-7, 19, 30), ort: 'Haus, Kneipsaal', kalenderId: 'ev-s2', status: 'durchgeführt',
      anwesend: [V.carl, V.jonas, V.felix, V.heinrich, V.klaus, V.martin].join(', ') },
    { id: 's3', titel: 'Vorstandssitzung', art: 'Vorstand', beginn: um(9, 19, 30), ort: 'Haus, Kneipsaal', kalenderId: 'ev-s3', status: 'eingeladen', anwesend: '' },
    { id: 's4', titel: 'Mitgliederversammlung Hausbauverein', art: 'HBV', beginn: um(38, 18, 0), ort: 'Haus, Saal', kalenderId: 'ev-s4', status: 'geplant', anwesend: '' },
  ];
  const tops = [
    ['t11', 's1', 1, 'Begrüßung und Protokoll der letzten Sitzung', V.jonas, 5, '', 'Protokoll ohne Änderungen genehmigt.', 'Genehmigt.'],
    ['t12', 's1', 2, 'Berichte der Kassenwarte', V.thomas, 20, 'AHV und HBV berichten über das laufende Jahr.',
      'AHV: Beitragseingang wie im Vorjahr, sieben Beiträge offen. HBV: Heizung und Dachrinne belasten das Budget.', 'Zuschuss für das Sommerprogramm festgelegt.'],
    ['t13', 's1', 3, 'Semesterprogramm Sommer', V.carl, 25, '', 'Vorschläge gesammelt, Felix stimmt die Termine mit dem Chor ab.', ''],
    ['t14', 's1', 4, 'Zimmervergabe', V.paul, 15, 'Zimmer 2 wird frei.', 'Zwei Bewerbungen, Felix Probe bekommt das Zimmer.', 'Zimmer 2 an Felix Probe.'],
    ['t15', 's1', 5, 'Verschiedenes', V.carl, 10, '', 'Termin für die nächste Sitzung abgestimmt.', ''],
    ['t21', 's2', 1, 'Stiftungsfest 2027 – erste Planung', V.carl, 30, 'Festkommers, Ball, Frühschoppen; Räume und Budget.',
      'Ballsaal im Stadtpark anfragen, Budget aus dem Vorjahr als Rahmen.', ''],
    ['t22', 's2', 2, 'Heizungsanlage: Angebote zur Wartung', V.klaus, 20, 'Drei Angebote liegen vor.', 'Angebot Wärme & Co. am günstigsten bei gleichem Umfang.', 'Angebot Wärme & Co. angenommen.'],
    ['t23', 's2', 3, 'Mitgliederwerbung zum Sommersemester', V.felix, 15, '', 'Infostand an der Uni, Plakate bis Ende Januar.', ''],
    ['t24', 's2', 4, 'Verschiedenes', V.carl, 10, '', '', ''],
    ['t31', 's3', 1, 'Protokoll der letzten Sitzung', V.jonas, 5, '', '', ''],
    ['t32', 's3', 2, 'Kassenbericht AHV', V.thomas, 15, 'Stand der Beiträge, Mahnungen.', '', ''],
    ['t33', 's3', 3, 'Zimmer 3: Nachmieter und Kaution des Vormieters', V.martin, 15, '', '', ''],
    ['t34', 's3', 4, 'Stiftungsfest: Stand der Planung', V.carl, 20, '', '', ''],
    ['t35', 's3', 5, 'Verschiedenes', V.carl, 10, '', '', ''],
    ['t41', 's4', 1, 'Jahresabschluss und Bericht der Kassenprüfer', V.martin, 30, '', '', ''],
    ['t42', 's4', 2, 'Instandhaltungsplan für das Haus', V.klaus, 30, 'Dach, Heizung, Fenster im 2. OG.', '', ''],
    ['t43', 's4', 3, 'Entlastung des Vorstands', V.klaus, 10, '', '', ''],
  ];
  // Die Notizen (8. Wert) stehen seit V16 im Protokoll-Dokument, nicht mehr je Punkt in der Tabelle
  const topDaten = tops.map(([id, sitzungId, nr, titel, eingereichtVon, dauerMin, beschreibung, , ergebnis]) =>
    ({ id, sitzungId, nr: String(nr), titel, eingereichtVon, dauerMin: String(dauerMin), beschreibung, notizen: '', ergebnis }));
  topDaten.forEach((t) => neu('Tagesordnung', t, -40, t.eingereichtVon));

  const beschluesse = [
    ['b1', 's1', 't12', 'Der Zuschuss für das Sommerprogramm der Aktivitas wird auf 1.500 € festgelegt.', 6, 0, 1, 'ja'],
    ['b2', 's1', 't14', 'Zimmer 2 wird zum nächsten Monatsersten an Felix Probe vermietet.', 7, 0, 0, 'ja'],
    ['b3', 's2', 't22', 'Für die Wartung der Heizungsanlage wird das Angebot der Firma Wärme & Co. angenommen.', 5, 0, 1, 'ja'],
  ].map(([id, sitzungId, topId, text, ja, nein, enthaltung, angenommen]) =>
    ({ id, sitzungId, topId, text, ja: String(ja), nein: String(nein), enthaltung: String(enthaltung), angenommen }));
  beschluesse.forEach((b) => neu('Beschluesse', b, -30, V.jonas));

  const aufgaben = [
    ['a1', 'Protokoll der letzten Vorstandssitzung schreiben', V.jonas, 'Aktivitas', tag(3), 'offen', 'normal', 's2', ''],
    ['a2', 'Angebot zur Heizungswartung unterschreiben und zurückschicken', V.klaus, 'Haus', tag(-2), 'in Arbeit', 'hoch', 's2', 't22'],
    ['a3', 'Ballsaal für das Stiftungsfest anfragen', V.carl, 'Aktivitas', tag(12), 'offen', 'normal', 's2', 't21'],
    ['a4', 'Erinnerungen für offene Beiträge verschicken', V.thomas, 'AHV', tag(5), 'offen', 'normal', '', ''],
    ['a5', 'Rauchmelder im 2. OG tauschen', V.paul, 'Haus', tag(20), 'offen', 'normal', '', ''],
    ['a6', 'Einladung zur Mitgliederversammlung HBV verschicken', V.klaus, 'HBV', tag(8), 'offen', 'hoch', '', ''],
    ['a7', 'Semesterprogramm drucken lassen', V.carl, 'Aktivitas', tag(-10), 'erledigt', 'normal', 's1', 't13'],
    ['a8', 'Kaution für Zimmer 3 abrechnen', V.martin, 'Haus', tag(1), 'offen', 'normal', '', ''],
    ['a9', 'Plakate für die Mitgliederwerbung entwerfen', V.felix, 'Aktivitas', '', 'offen', 'niedrig', 's2', 't23'],
    ['a10', 'Kassenprüfer für den HBV ansprechen', V.carl, 'HBV', tag(15), 'offen', 'normal', '', ''],
  ].map(([id, titel, verantwortlich, bereich, faellig, status, prioritaet, sitzungId, topId]) =>
    ({ id, titel, beschreibung: '', verantwortlich, bereich, faellig, status, prioritaet, sitzungId, topId }));
  aufgaben.forEach((a) => neu('Aufgaben', a, -14));

  // Fortlaufendes Protokoll-Dokument (V16): je Sitzung ein Abschnitt, gebaut mit denselben Anfragen wie in der App.
  // Die HBV-Versammlung (s4) stammt aus der Zeit davor – dort bietet die App „Abschnitt anlegen“ an.
  const protokollDok = dokumentAus('Protokolle des Vorstands (Demo)', [
    ['Protokolle des Vorstands', 'TITLE'],
    ['Erfundene Beispieldaten. Für jede Sitzung hängt die App unten einen Abschnitt an; die Notizen schreibt ihr hier gemeinsam.', 'NORMAL_TEXT'],
  ]);
  const vorstand = DEMO_VORSTAND.map(([k, name]) => ({ email: mail(k), name }));
  for (const s of sitzungen.filter((x) => x.id !== 's4')) {
    s.protokollId = demoAbschnitt(protokollDok, s, {
      tops: topDaten, beschluesse, aufgaben, personen: vorstand, fertig: !['geplant', 'eingeladen'].includes(s.status),
      notizen: tops.filter((x) => x[1] === s.id && x[7]).map((x) => `${x[3]}: ${x[7]}`),
    });
  }
  sitzungen.forEach((s) => neu('Sitzungen', s, -60));

  // Zimmer im Haus (V12): eine Zeile je Zimmer – erfundene Bewohner und Beträge
  [
    ['z1', 'Zimmer 1', '1. OG links', '18', 'Mietzimmer', 'Lukas Fink', tag(-400), '', 250, 80, 15, 500, '', '', 'vertrag-1', ''],
    ['z2', 'Zimmer 2', '1. OG rechts', '16', 'Mietzimmer', 'Felix Probe', tag(-28), '', 240, 80, 15, 480, '', '', 'vertrag-2', 'Beschluss vom letzten Monat'],
    ['z3', 'Zimmer 3', '1. OG Mitte', '14', 'Mietzimmer', '', '', '', 230, 80, 15, 460, 'Ben Neu', tag(11), 'vertrag-3', 'Kaution des Vormieters noch abrechnen'],
    ['z4', 'Zimmer 4', '2. OG links', '20/6', 'Mietzimmer', 'Jakob Wendt', tag(-300), tag(45), 260, 85, 15, 520, '', '', '', 'mit Balkon'],
    ['z5', 'Zimmer 5', '2. OG rechts', '17', 'Mietzimmer', 'Moritz Kern', tag(-500), tag(75), 250, 80, 15, 500, 'Tim Frisch', tag(76), '', 'Bewerbung zum Sommersemester'],
    ['z6', 'Zimmer 6', 'Dachgeschoss', '22', 'Mietzimmer', 'Paul Lenz', tag(-200), '', 270, 90, 15, 540, '', '', '', 'Dachschräge'],
    ['z7', 'Zimmer 7', 'Untergeschoss', '12', 'Mietzimmer', '', '', '', 180, 70, 15, 360, '', '', '', 'Renovierungsbedürftig'],
    ['z8', 'Zimmer 8', '2. OG Mitte', '15', 'Mietzimmer', 'Niklas Alt', tag(-800), tag(-3), 240, 80, 15, 480, 'Ole Brandt', tag(-2), '', ''],
    ['z9', 'Gästezimmer', 'Erdgeschoss', '15', 'Gästezimmer', '', '', '', '', '', '', '', '', '', '', 'Für Besuch und Bundesbrüder auf der Durchreise'],
  ].forEach(([id, zimmer, lage, flaeche, art, bewohntVon, mietbeginn, mietende, miete, nebenkosten, internet, kaution, folgemieter, folgeAb, vertragId, anmerkungen]) =>
    neu('Zimmer', { id, zimmer, lage, flaeche, art, bewohntVon, mietbeginn, mietende, miete, nebenkosten, internet, kaution, folgemieter, folgeAb, vertragId, anmerkungen }, -20, V.paul));

  // Eine bisherige Zimmerliste, wie der Vorstand sie in Google Tabellen geführt hat – zum Ausprobieren der Übernahme
  const serie = (n) => { const d = addDays(h, n); return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000); };
  const alteListe = [
    ['Bewohnt von', 'Mietbeginn', 'Mietende', 'Zimmer', 'Lage', 'Fläche_m2', 'Miete_EUR', 'Nebenkosten_EUR', 'Internet_EUR', 'Warmmiete_EUR', 'Kaution_EUR', 'Folgemieter/Mieterin', 'Nächste Vermietung ab?', 'Anmerkungen'],
    ['Lukas Fink', '', '', 'Zimmer 1', '1. OG links', 18, 250, 80, 15, 345, 500, 'FREI', '', ''],
    ['Felix Probe', '', '', 'Zimmer 2', '1. OG rechts', 16, 240, 80, 15, 335, 480, 'FREI', '', ''],
    // Fläche „19.6“ getippt – Google Tabellen hat daraus den 19. Juni gemacht (Seriennummer); die Übernahme liest 19,6 m²
    ['Konrad Stein', serie(-100), '31. März', 'Zimmer 9', 'Dachgeschoss Nord', 46192, 255, 85, 15, 355, 510, 'FREI', '', 'Fenster undicht, Handwerker bestellt'],
    ['', '', '', 'Zimmer 10', 'UG Nord', '11/4', 170, 70, 15, 260, 340, 'Emil Rauch', '1. April', 'Renovierungsbedürftig'],
  ];

  const fristen = [
    ['f1', 'Gebäudeversicherung: Beitrag zahlen', 'HBV', tag(18), 'jährlich', V.martin, 'ev-f1'],
    ['f2', 'Steuererklärung Hausbauverein (Freistellungsbescheid)', 'HBV', tag(95), 'keine', V.martin, ''],
    ['f3', 'Mitgliedermeldung an die Deutsche Sängerschaft', 'Allgemein', tag(26), 'jährlich', V.carl, 'ev-f3'],
    ['f4', 'Vereinsregister: Vorstandswechsel anmelden', 'Allgemein', tag(-3), 'keine', V.heinrich, ''],
    ['f5', 'Grundsteuer', 'HBV', tag(40), 'vierteljährlich', V.martin, ''],
    ['f6', 'Rauchmelder prüfen lassen', 'Haus', tag(6), 'jährlich', V.paul, ''],
    ['f7', 'Heizungswartung', 'Haus', tag(30), 'jährlich', V.paul, ''],
    ['f8', 'Rechenschaftsbericht AHV', 'AHV', tag(150), 'jährlich', V.thomas, ''],
  ];
  fristen.forEach(([id, titel, bereich, faellig, wiederholung, verantwortlich, kalenderId]) =>
    neu('Fristen', { id, titel, bereich, faellig, wiederholung, verantwortlich, kalenderId, erledigtAm: '' }, -90));

  // Kontoauszüge (V25, V26, nur Summen je Monat und Kategorie), je Monat einer, der letzte bis vor drei Tagen. Der AHV
  // hat zwei Jahre Auszüge (dazu sein Kassenbuch, das jünger ist – es bleibt die Quelle seiner Karte); der HBV führt
  // seine Kasse nicht in Google Tabellen: Seinen Stand gibt es nur aus den Auszügen dieses Jahres, der erste schließt an
  // die Jahresabrechnung des Vorjahres an (Guthaben 36.739,60 € am 31.12.) und reicht mindestens bis zum 1. Januar.
  // Konten, Posten und Beträge sind erfunden.
  const ahvEnde = addDays(h, -3);
  const neujahr = new Date(h.getFullYear(), 0, 1);
  const hbvEnde = new Date(Math.max(ahvEnde, neujahr));
  // Eigene Stichworte (V28): eine Zeile für den AHV; die Auszüge sind nach ihnen eingeordnet (Stand in „regeln“)
  const stichworte = [{ id: 'sw1', verband: 'AHV', kategorie: 'Bundesbote', stichworte: 'Bundesbote, Rundbrief', nur: 'ausgaben' }];
  stichworte.forEach((z) => neu('Stichworte', z, -120, V.thomas));
  const euroText = (c) => (c / 100).toFixed(2);
  const katText = (posten) => Object.entries(posten).sort((a, b) => a[0].localeCompare(b[0], 'de'))
    .map(([name, [ein, aus]]) => `${name}=${euroText(ein)}/${euroText(aus)}`).join('; ');
  /** je Monat ein Auszug; `posten(jahr, monat 1–12, i)` → { Kategorie: [Einnahmen, Ausgaben] } in Cent */
  const auszuege = (verband, konto, kuerzel, ab, ende, saldoAnfang, posten, buchungen, wer) => {
    let saldo = saldoAnfang;
    let i = 0;
    for (let m = new Date(ab.getFullYear(), ab.getMonth(), 1); m <= ende; m = new Date(m.getFullYear(), m.getMonth() + 1, 1), i++) {
      const bis = m.getFullYear() === ende.getFullYear() && m.getMonth() === ende.getMonth() ? ende : new Date(m.getFullYear(), m.getMonth() + 1, 0);
      const p = posten(m.getFullYear(), m.getMonth() + 1, i);
      const ein = Object.values(p).reduce((n, [e]) => n + e, 0);
      const aus = Object.values(p).reduce((n, [, a]) => n + a, 0);
      neu('Kontoauszuege', {
        id: `${kuerzel}${i + 1}`, verband, konto, auszug: `${m.getMonth() + 1}/${m.getFullYear()}`, von: isoDate(m), bis: isoDate(bis),
        alterSaldo: euroText(saldo), neuerSaldo: euroText(saldo + ein - aus), einnahmen: euroText(ein), ausgaben: euroText(aus),
        buchungen: String(buchungen(m.getMonth() + 1, i)), kategorien: katText(p), regeln: regelnStand(eigeneRegeln(stichworte, verband)),
      }, Math.min(0, Math.round((startOfDay(bis) - h) / 86_400_000) + 1), wer);
      saldo += ein - aus;
    }
  };
  const ahvPosten = (j, n, i) => {
    const p = {};
    const dazu = (name, ein, aus) => { p[name] = [(p[name]?.[0] || 0) + ein, (p[name]?.[1] || 0) + aus]; };
    // Beiträge per Lastschrift im Januar (zwei Rücklastschriften mindern sie), Nachzügler im Februar, sonst einzelne
    dazu('Mitgliedsbeiträge', n === 1 ? 936000 : n === 2 ? 120000 : 12000 * (1 + (i % 3)), 0);
    if (n === 12) dazu('Spenden', 150000 + (j % 2) * 25000, 0);
    if (n === 6) dazu('Spenden', 40000, 0);
    if (n === 3) dazu('Beiträge an Verbände', 0, 198000);
    if (n === 6) dazu('Veranstaltungen', 0, 285000 + (j % 2) * 30000);
    if (n === 12) dazu('Veranstaltungen', 0, 60000);
    if (n % 3 === 1) dazu('Zuschüsse', 0, 75000);
    if (n === 4 || n === 11) dazu('Druck und Porto', 0, 40000);
    dazu('Bankgebühren', 0, 1240);
    dazu('Verwaltung', 0, 999);
    if (n === 8) dazu('Sonstige Ausgaben', 0, 15000);
    return p;
  };
  // Anfangssaldo so, dass der letzte Auszug knapp unter dem Stand im Kassenbuch endet
  const ahvAb = new Date(ahvEnde.getFullYear(), ahvEnde.getMonth() - 23, 1);
  let ahvSumme = 0;
  for (let m = new Date(ahvAb), i = 0; m <= ahvEnde; m = new Date(m.getFullYear(), m.getMonth() + 1, 1), i++) {
    ahvSumme += Object.values(ahvPosten(m.getFullYear(), m.getMonth() + 1, i)).reduce((n, [e, a]) => n + e - a, 0);
  }
  auszuege('AHV', '…2187', 'kahv', ahvAb, ahvEnde, 1843217 - 4800 - ahvSumme, ahvPosten, (n, i) => (n === 1 ? 84 : 6 + (i % 5)), V.thomas);
  const hbvPosten = (j, n) => {
    const m = n - 1;
    const p = { Mieten: [205000 + (m % 3) * 12000, 0], Energie: [0, 82000 + (m % 4) * 9550], Reinigung: [0, 73000], Instandhaltung: [0, 17000 + (m === 5 ? 240000 : 0)] };
    if (m === 3) p.Spenden = [50000, 0];
    return p;
  };
  auszuege('HBV', '…9172', 'ka', neujahr, hbvEnde, 3673960, hbvPosten, (n) => 9 + ((n - 1) % 4), V.martin);

  /* ------------------------------------------------------------ Kalender */
  const dt = (iso, std = 2) => {
    const s = new Date(iso);
    return { start: { dateTime: s.toISOString() }, end: { dateTime: new Date(s.getTime() + std * 3600_000).toISOString() } };
  };
  const ganz = (n, tage = 1) => ({ start: { date: tag(n) }, end: { date: tag(n + tage) } });
  const vorstandskalender = [
    ...sitzungen.map((s) => ({ id: s.kalenderId, summary: s.titel, location: s.ort, description: sitzungsBeschreibung(s, topDaten), ...dt(s.beginn) })),
    { id: 'ev-f1', summary: 'Frist: Gebäudeversicherung: Beitrag zahlen', ...ganz(18) },
    { id: 'ev-f3', summary: 'Frist: Mitgliedermeldung an die Deutsche Sängerschaft', ...ganz(26) },
    { id: 'ev-x1', summary: 'Treffen mit dem Architekten (Dachsanierung)', location: 'Haus', ...dt(um(15, 17, 0), 1.5) },
  ].map((e) => ({ ...e, status: 'confirmed', htmlLink: '' }));
  const verbindungskalender = [
    { id: 'vk1', summary: 'Convent', location: 'Haus', ...dt(um(2, 19, 0)) },
    { id: 'vk2', summary: 'Weihnachtskneipe', location: 'Haus, Kneipe', ...dt(um(4, 20, 0), 4) },
    { id: 'vk3', summary: 'Fuxenstunde', location: 'Haus', ...dt(um(9, 18, 0), 1) },
    { id: 'vk4', summary: 'Kneipe', location: 'Haus, Kneipe', ...dt(um(16, 20, 0), 4) },
    { id: 'vk5', summary: 'Vortragsabend', location: 'Haus, Saal', ...dt(um(23, 19, 30)) },
    { id: 'vk6', summary: 'Stiftungsfest', location: 'Braunschweig', ...ganz(60, 3) },
  ].map((e) => ({ ...e, status: 'confirmed', htmlLink: '' }));

  /* ------------------------------------------------------------ Adressverzeichnis (nur lesen) */
  const rnd = zufall(4711);
  const VORNAMEN = ['Alexander', 'Benedikt', 'Christian', 'Daniel', 'Erik', 'Florian', 'Georg', 'Hendrik', 'Ingo', 'Jan', 'Karl', 'Lukas', 'Matthias',
    'Niklas', 'Oliver', 'Philipp', 'Robert', 'Sebastian', 'Tobias', 'Ulrich', 'Valentin', 'Wolfgang', 'Hans', 'Peter', 'Friedrich', 'Werner', 'Dieter',
    'Bernd', 'Rainer', 'Jürgen', 'Konrad', 'Ludwig'];
  const NACHNAMEN = ['Albrecht', 'Bergmann', 'Brandt', 'Dietrich', 'Engel', 'Falk', 'Förster', 'Graf', 'Hahn', 'Hartmann', 'Jäger', 'Kaiser', 'Keller',
    'Krüger', 'Lange', 'Lorenz', 'Maurer', 'Neumann', 'Otto', 'Peters', 'Pohl', 'Reuter', 'Roth', 'Scholz', 'Seidel', 'Stein', 'Vogel', 'Walter', 'Weber',
    'Winkler', 'Ziegler', 'Zimmermann'];
  const ORTE = [['38106', 'Braunschweig'], ['38440', 'Wolfsburg'], ['30159', 'Hannover'], ['20095', 'Hamburg'], ['10115', 'Berlin'], ['80331', 'München'],
    ['50667', 'Köln'], ['37073', 'Göttingen'], ['39104', 'Magdeburg'], ['31134', 'Hildesheim'], ['60311', 'Frankfurt am Main'], ['04109', 'Leipzig']];
  const jahr = h.getFullYear();
  const geb = (alter, inTagen) => {
    const d = addDays(h, inTagen);
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear() - alter}`;
  };
  // Spalten wie in einem echten Verzeichnis, dazu eine, die die App nicht kennt (erscheint unter „Weitere Angaben“), und
  // „verstorben“ mit „x“ – diese Personen zeigt die App nicht. Das Geburtsdatum heißt „Gebdatum“ und steht so, wie Google
  // Tabellen in amerikanischer Einstellung schreibt („3/12/1956“, Monat zuerst) – wie im echten Verzeichnis; die Anschrift
  // steht wie dort in „Strasse1“, „Strasse2“ (Zimmer im Haus oder nur die Hausnummer), „PLZ “ (mit Leerzeichen) und „Ort“
  const usDatum = (s) => s.replace(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, (_, t, m, j) => `${Number(m)}/${Number(t)}/${j}`);
  const adressen = [['Nachname', 'Vorname', 'Titel', 'Kneipname', 'Status', 'Strasse1', 'Strasse2', 'PLZ ', 'Ort', 'E-Mail', 'Telefon', 'Mobil', 'Gebdatum', 'Rezeption',
    'aktiv', 'Beruf', 'AH seit', 'Bemerkung', 'verstorben']];
  const KNEIPNAMEN = ['Faust', 'Rabe', 'Kiesel', 'Lotse', 'Anker', 'Falke', 'Zirkel', 'Funke', 'Pfeil', 'Dachs', 'Kranich', 'Lupe', 'Hecht', 'Bär', 'Mops', 'Fips', 'Gral'];
  const STUDIUM = ['Maschinenbau', 'Informatik', 'Bauingenieurwesen', 'Elektrotechnik', 'Wirtschaftsingenieurwesen', 'Physik', 'Architektur'];
  const BERUFE = ['Bauingenieur', 'Lehrer', 'Arzt', 'Rechtsanwalt', 'Elektroingenieur', 'Apotheker', 'Architekt', 'Kaufmann', 'Physiker', 'Ingenieur im Ruhestand'];
  const statusPlan = [
    ...Array(4).fill('Fux'), ...Array(8).fill('Aktiver Bursche'), ...Array(5).fill('Inaktiver Bursche'),
    ...Array(26).fill('Alter Herr'), ...Array(2).fill('Ehrenmitglied'), 'Verkehrsgast',
  ];
  // feste Ereignisse, damit die Demo runde Geburtstage und Jubiläen zeigt
  const fest = {
    20: { geburt: geb(60, 12), rezeption: String(jahr - 40) },
    21: { geburt: geb(75, 33), rezeption: String(jahr - 50) },
    22: { geburt: geb(50, 64), rezeption: String(jahr - 25) },
    23: { geburt: geb(80, 85), rezeption: String(jahr - 60) },
    24: { rezeption: String(jahr - 50) },
    25: { rezeption: String(jahr - 25) },
    5: { geburt: geb(20, 40) },
  };
  statusPlan.forEach((status, i) => {
    const vor = VORNAMEN[Math.floor(rnd() * VORNAMEN.length)];
    const nach = NACHNAMEN[(i * 7 + Math.floor(rnd() * 5)) % NACHNAMEN.length];
    const aktiv = ['Fux', 'Aktiver Bursche', 'Inaktiver Bursche'].includes(status);
    const alter = aktiv ? 19 + Math.floor(rnd() * 7) : 28 + Math.floor(rnd() * 55);
    const [plz, ort] = aktiv ? ORTE[0] : ORTE[Math.floor(rnd() * ORTE.length)];
    const f = fest[i] || {};
    const geburt = f.geburt || `${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}.${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}.${jahr - alter}`;
    const rezZufall = f.rezeption || String(jahr - Math.max(0, alter - 20 - Math.floor(rnd() * 3)));
    // Aktivitas mit 18 bis 20 rezipiert, also über die letzten Jahre verteilt – für die Grafik „Nachwuchs“ im Cockpit;
    // die Zufallszahl oben wird trotzdem gezogen, damit die übrigen Demo-Daten gleich bleiben
    const rez = aktiv && !f.rezeption ? String(jahr - Math.max(0, alter - 18 - (i % 3))) : rezZufall;
    const email = `${vor}.${nach}`.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
    // ohne zusätzliche Zufallszahlen, damit die übrigen Demo-Daten gleich bleiben
    const titel = !aktiv && rnd() < 0.25 ? 'Dr.' : '';
    // Status, wie sie in echten Verzeichnissen stehen: eine Abkürzung („AH“), zwei ohne Gruppe in der Konfiguration, ein
    // Verstorbener nur über den Status (mit Geburtstag in einer Woche – die App zeigt ihn nirgends), einer mit „x“ in „verstorben“
    const geschrieben = { 3: 'Spefux', 29: 'AH', 33: 'Konkneipant', 38: 'verstorben' }[i] || status;
    const geburtAngabe = usDatum(i === 38 ? geb(77, 7) : geburt);
    // einige ohne E-Mail oder Anschrift – wie in jedem echten Verzeichnis (Filter „Ohne E-Mail“, „Ohne Anschrift“)
    const ohneMail = i % 13 === 5;
    const ohneAnschrift = i % 17 === 9;
    const strasse = ['Am Markt', 'Lindenweg', 'Bergstraße', 'Gartenstraße', 'Schulstraße'][i % 5];
    const nummer = String(1 + (i * 3) % 40);
    // „Strasse2“: bei einigen Aktiven das Zimmer im Haus, bei einigen Alten Herren nur die Hausnummer
    const getrennt = !aktiv && i % 9 === 1;
    const zweite = aktiv && i % 2 === 0 ? `Zimmer ${1 + (i % 12)}` : getrennt ? nummer : '';
    adressen.push([nach, vor, titel, status === 'Fux' || status === 'Verkehrsgast' ? '' : KNEIPNAMEN[i % KNEIPNAMEN.length], geschrieben,
      ohneAnschrift ? '' : getrennt ? strasse : `${strasse} ${nummer}`, ohneAnschrift ? '' : zweite,
      ohneAnschrift ? '' : plz, ohneAnschrift ? '' : ort, ohneMail ? '' : `${email}@example.org`, `0${150 + (i % 30)} ${1000000 + i * 7919}`, i % 3 ? `01${51 + (i % 9)} ${2000000 + i * 4111}` : '', geburtAngabe, rez,
      // „aktiv“ als Semester, wie es in vielen Verzeichnissen steht („WS 76/77“, „SS 86“)
      i % 2 ? `WS ${String(rez).slice(2)}/${String((Number(rez) + 1) % 100).padStart(2, '0')}` : `SS ${String(rez).slice(2)}`,
      aktiv ? `Student ${STUDIUM[i % STUDIUM.length]}` : BERUFE[i % BERUFE.length],
      ['Alter Herr', 'Ehrenmitglied'].includes(status) ? String(Number(rez) + 5) : '',
      i % 11 === 3 ? 'Post bitte nur per E-Mail' : '', i === 40 ? 'x' : '']);
  });

  /* ------------------------------------------------------------ Finanzübersicht (nur Summen) */
  // AHV mit Kassenbuch in Google Tabellen (das Skript schreibt „Stand“ und „Kategorien“), HBV ohne: seine Zahlen stehen
  // von Hand aus den Jahresabrechnungen in „Jahre“ und „Kategorien“ (V21). Alle Beträge sind erfunden.
  const finanzen = {
    _titel: 'Finanzübersicht (Demo)',
    Stand: [
      ['verband', 'stand', 'kontostand', 'einnahmenJahr', 'ausgabenJahr', 'offeneBeitraege', 'offenerBetrag'],
      ['AHV', tag(-1), 18432.17, 12840, 9315.4, 7, 840],
    ],
    Kategorien: [
      ['verband', 'jahr', 'kategorie', 'einnahmen', 'ausgaben'],
      ['AHV', jahr, 'Mitgliedsbeiträge', 11640, 0], ['AHV', jahr, 'Spenden', 1200, 0], ['AHV', jahr, 'Zuschuss Aktivitas', 0, 3000],
      ['AHV', jahr, 'Stiftungsfest', 0, 2850], ['AHV', jahr, 'Beitrag Deutsche Sängerschaft', 0, 1980], ['AHV', jahr, 'Bundesbote (Druck und Porto)', 0, 800],
      ['AHV', jahr, 'Verwaltung', 0, 685.4],
      ['AHV', jahr - 1, 'Mitgliedsbeiträge', 11880, 0], ['AHV', jahr - 1, 'Spenden', 2450, 0], ['AHV', jahr - 1, 'Zuschuss Aktivitas', 0, 3000],
      ['AHV', jahr - 1, 'Stiftungsfest', 0, 4120], ['AHV', jahr - 1, 'Beitrag Deutsche Sängerschaft', 0, 2010], ['AHV', jahr - 1, 'Bundesbote (Druck und Porto)', 0, 780],
      ['AHV', jahr - 2, 'Mitgliedsbeiträge', 11520, 0], ['AHV', jahr - 2, 'Spenden', 1800, 0], ['AHV', jahr - 2, 'Zuschuss Aktivitas', 0, 3000],
      ['AHV', jahr - 2, 'Stiftungsfest', 0, 3650], ['AHV', jahr - 2, 'Beitrag Deutsche Sängerschaft', 0, 1950], ['AHV', jahr - 2, 'Bundesbote (Druck und Porto)', 0, 760],
      ['AHV', jahr - 2, 'Verwaltung', 0, 610],
      ['HBV', jahr - 1, 'Mieteinnahmen', 19800, 0], ['HBV', jahr - 1, 'Umlagen', 3600, 0], ['HBV', jahr - 1, 'Spenden', 4200, 0],
      ['HBV', jahr - 1, 'Instandhaltung', 0, 7340.8], ['HBV', jahr - 1, 'Energie', 0, 9810], ['HBV', jahr - 1, 'Hausreinigung', 0, 8800],
      ['HBV', jahr - 1, 'Versicherung', 0, 1650], ['HBV', jahr - 1, 'Grundsteuer und Abgaben', 0, 1150], ['HBV', jahr - 1, 'Zinsen', 0, 1100],
      ['HBV', jahr - 2, 'Mieteinnahmen', 19200, 0], ['HBV', jahr - 2, 'Umlagen', 3500, 0], ['HBV', jahr - 2, 'Spenden', 6000, 0],
      ['HBV', jahr - 2, 'Instandhaltung', 0, 12480], ['HBV', jahr - 2, 'Energie', 0, 10120], ['HBV', jahr - 2, 'Hausreinigung', 0, 8600],
      ['HBV', jahr - 2, 'Versicherung', 0, 1610], ['HBV', jahr - 2, 'Grundsteuer und Abgaben', 0, 1150], ['HBV', jahr - 2, 'Zinsen', 0, 900],
      ['HBV', jahr - 3, 'Mieteinnahmen', 18600, 0], ['HBV', jahr - 3, 'Umlagen', 3400, 0], ['HBV', jahr - 3, 'Spenden', 2500, 0],
      ['HBV', jahr - 3, 'Instandhaltung', 0, 6200], ['HBV', jahr - 3, 'Energie', 0, 9800], ['HBV', jahr - 3, 'Hausreinigung', 0, 8400],
      ['HBV', jahr - 3, 'Versicherung', 0, 1580], ['HBV', jahr - 3, 'Grundsteuer und Abgaben', 0, 1120],
    ],
    // Stand am 31.12. aus der Jahresabrechnung; Einnahmen und Ausgaben leer = Summe der Kategorien
    Jahre: [
      ['verband', 'jahr', 'kontostand', 'darlehen', 'einnahmen', 'ausgaben'],
      ['HBV', jahr - 3, 32150.4, 0, '', ''],
      ['HBV', jahr - 2, 40990.4, 15000, '', ''],
      ['HBV', jahr - 1, 36739.6, 13000, '', ''],
    ],
  };

  /* ------------------------------------------------------------ Drive (nur lesen) */
  const datei = (id, name, ordner, n, mimeType = 'application/pdf') => ({ id, name, mimeType, parents: [ordner], modifiedTime: zeitstempel(n), webViewLink: '' });
  const dateien = [
    datei('vertrag-1', 'Mietvertrag Zimmer 1 – Fink.pdf', 'demo-ordner-vertraege', -400),
    datei('vertrag-2', 'Mietvertrag Zimmer 2 – Probe.pdf', 'demo-ordner-vertraege', -30),
    datei('vertrag-3', 'Mietvertrag Zimmer 3 – Neu.pdf', 'demo-ordner-vertraege', -5),
    datei('vertrag-muster', 'Muster: Mietvertrag Zimmer.docx', 'demo-ordner-vertraege', -900, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    datei('prot-1', `Protokoll Vorstandssitzung ${tag(-35)}`, 'demo-ordner-protokolle', -33, 'application/vnd.google-apps.document'),
  ];

  const personen = [
    ...DEMO_VORSTAND.map(([k, name]) => ({ email: mail(k), name, photo: '' })),
    { email: mail('chor'), name: 'Chor der Frankonia-Brunonia', photo: '' },
  ];

  const cfg = {
    vorstandDaten: 'demo-vorstand-daten',
    finanzDaten: 'demo-vorstand-finanzen', // eigene Tabelle: der Aktivenvorstand darf sie nicht öffnen (V30)
    vorstandskalender: 'vorstand@demo',
    verbindungskalender: 'verbindung@demo',
    adressverzeichnis: 'demo-adressen',
    adressenBlatt: '',
    finanzuebersicht: 'demo-finanzen',
    finanzen: { ahv: { kassenbuch: 'demo-kassenbuch-ahv' } }, // der HBV führt seine Kasse nicht in Google Tabellen (V21)
    ordner: { protokolle: 'demo-ordner-protokolle', vertraege: 'demo-ordner-vertraege' },
    protokollDoc: 'demo-protokoll',
    rollen: Object.fromEntries(DEMO_VORSTAND.map(([k, , amt]) => [mail(k), amt])),
    admins: [V.carl],
    vorstandGruppe: mail('vorstand'),
    gruppeOhneFinanzen: mail('aktivenvorstand'),
    workspaceDomain: DOMAIN,
  };

  const nurBlaetter = (liste) => Object.fromEntries(liste.map((b) => [b, blaetter[b]]));
  const gruppe = (name) => ({ type: 'group', emailAddress: mail(name), role: 'fileOrganizer' });
  const daten = {
    tabellen: {
      'demo-vorstand-daten': { _titel: 'Vorstand-Daten (Demo)', ...nurBlaetter(blaetterIn('daten')) },
      'demo-vorstand-finanzen': { _titel: 'Vorstand-Finanzen (Demo)', ...nurBlaetter(blaetterIn('finanzen')), Verlauf: [spaltenVon('Verlauf')] },
      'demo-adressen': { _titel: 'Adressverzeichnis (Demo)', Adressen: adressen },
      'demo-finanzen': finanzen,
      'demo-zimmerliste': { _titel: 'Zimmerliste (Demo)', Info: [['Zimmerliste des Hauses'], ['Stand: laufend gepflegt vom Hauswart']], Vermietung: alteListe },
    },
    kalender: {
      'vorstand@demo': { summary: 'Vorstand', accessRole: 'owner', items: vorstandskalender },
      'verbindung@demo': { summary: 'Frankonia-Brunonia', accessRole: 'reader', items: verbindungskalender },
    },
    dateien: [...dateien, {
      id: 'demo-protokoll', name: 'Protokolle des Vorstands (Demo)', mimeType: 'application/vnd.google-apps.document',
      webViewLink: '#', modifiedTime: new Date().toISOString(), capabilities: { canEdit: true },
    }],
    personen,
    freigaben: {
      'demo-vorstand-daten': [gruppe('vorstand'), gruppe('aktivenvorstand')],
      'demo-vorstand-finanzen': [gruppe('vorstand')],
      'demo-finanzen': [gruppe('vorstand')],
    },
    dokumente: { 'demo-protokoll': protokollDok },
  };
  return { cfg, daten, ich };
}

/** Abschnitt einer Demo-Sitzung im Protokoll-Dokument – mit Ergebnissen, wenn sie stattgefunden hat, und Notizen */
function demoAbschnitt(dok, sitzung, { tops, beschluesse, aufgaben, personen, notizen = [], fertig = false }) {
  const lesen = () => dokumentAlsGoogle('demo-protokoll', dok);
  let g = lesen();
  const { requests, kopfStart } = abschnittAnfragen({ sitzung, tops: topsVon(tops, sitzung.id), ende: dokEnde(g), leer: letzterAbsatzLeer(g) });
  dokumentAendern(dok, requests);
  if (fertig) {
    g = lesen();
    const texte = { anwesend: anwesendText(sitzung, personen), ergebnisse: ergebnisseText({ sitzung, tagesordnung: tops, beschluesse, aufgaben, personen }) };
    dokumentAendern(dok, ersetzenAnfragen(sitzung.id, bereicheVon(g, sitzung.id), texte).requests);
  }
  if (notizen.length) {
    g = lesen();
    const absaetze = g.body.content.filter((c) => c.paragraph && c.startIndex > kopfStart);
    const i = absaetze.findIndex((c) => c.paragraph.paragraphStyle.namedStyleType === 'HEADING_3' && c.paragraph.elements[0].textRun.content === 'Notizen\n');
    dokumentAendern(dok, [{ insertText: { location: { index: absaetze[i + 1].startIndex }, text: notizen.join('\n') } }]);
  }
  return `demo-protokoll#heading=${ueberschriftBei(lesen(), kopfStart)}`;
}

/**
 * Demo-Backend: derselbe Code wie mit Google, nur über den Nachbau (Tests können sein Verhalten wählen).
 * `ohneFinanzen`: als Mitglied des Aktivenvorstands (V30) – der Nachbau verweigert die Finanztabellen wie Google.
 */
export function erzeugeDemo(grundConfig = {}, nachbauOptionen = {}, { ohneFinanzen = false } = {}) {
  const { cfg: demoCfg, daten, ich: sprecher } = demoDaten();
  const ich = ohneFinanzen ? { email: V.jonas, name: 'Jonas Muster', photo: '', firstName: 'Jonas', hd: DOMAIN } : sprecher;
  const cfg = { ...grundConfig, ...demoCfg };
  zieleSetzen(cfg);
  const gesperrt = ohneFinanzen ? [cfg.finanzDaten, cfg.finanzuebersicht] : [];
  const nachbau = googleNachbau(daten, { gesperrt, ...nachbauOptionen, waechter: assertWriteAllowed });
  const backend = new VorstandBackend({ anfrage: nachbau.anfrage, cfg, user: ich, modus: 'demo' });
  return { backend, user: ich, cfg, nachbau };
}
