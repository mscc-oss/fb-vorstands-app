// Ausführen: node tests/vorstand-bund.test.mjs
// Bund in Zahlen (V20): Sterbetafel, Nachwuchs je Jahr, Altersstruktur, Keilbedarf – ohne Oberfläche;
// Mitgliederstruktur (V22): Alte Herren je Aktivem, Wohnregionen, Berufsfelder
import { STERBETAFEL, sterbewahrscheinlichkeit, lebenserwartung } from '../js/vorstand/sterbetafel.js';
import { nachwuchsJeJahr, altersstruktur, keilbedarf, bundBilanz, bundInZahlen, ahGruppe, eintrittsJahr, aktivGruppe, traeger } from '../js/vorstand/bund.js';
import { regionen, berufsfeld, berufsfelder } from '../js/vorstand/merkmale.js';
import { ohneVerstorbene } from '../js/vorstand/logik.js';
import { erzeugeDemo } from '../js/backend/demo.js';

let ok = 0;
let fehler = 0;
const pruefe = (name, b, info = '') => (b ? ok++ : (fehler++, console.error('✗', name, info)));
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);
const nah = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

const GRUPPEN = { Aktivitas: ['Fux', 'Aktiver Bursche', 'Inaktiver Bursche'], Altherrenschaft: ['Alter Herr'], Ehrenmitglieder: ['Ehrenmitglied'] };
const JETZT = new Date(2026, 11, 13); // 13.12.2026

// ---- Sterbetafel 2023/25 (Destatis, Männer): vollständig, wie veröffentlicht, in sich stimmig
const { q, e } = STERBETAFEL;
pruefe('Sterbetafel: Alter 0 bis 100, Wahrscheinlichkeiten zwischen 0 und 1', q.length === 101 && e.length === 101 && q.every((x) => x > 0 && x < 1));
gleich('… Eckwerte wie veröffentlicht: Lebenserwartung bei Geburt und mit 65', [e[0], e[65], STERBETAFEL.zeitraum], [78.82, 17.97, '2023/25']);
pruefe('… ab 35 steigt die Sterbewahrscheinlichkeit mit jedem Jahr', q.slice(35).every((x, i, a) => i === 0 || x > a[i - 1]));
// e(x) aus q(x) nachrechnen (Tod im Mittel nach einem halben Jahr) – so fällt ein Tippfehler in einer Zahl auf
const l = [1];
for (let x = 0; x < 100; x++) l.push(l[x] * (1 - q[x]));
let rest = l[100] * e[100];
let abweichung = 0;
for (let x = 99; x >= 0; x--) {
  rest += (l[x] + l[x + 1]) / 2;
  abweichung = Math.max(abweichung, Math.abs(rest / l[x] - e[x]));
}
pruefe('… Lebenserwartung passt zu den Sterbewahrscheinlichkeiten (höchstens 0,01 Jahre daneben)', abweichung < 0.01, abweichung);
gleich('… außerhalb 0 bis 100 die Randwerte', [sterbewahrscheinlichkeit(120), sterbewahrscheinlichkeit(-3), sterbewahrscheinlichkeit('63'), lebenserwartung(63.9)], [q[100], q[0], q[63], e[63]]);
pruefe('… unveränderlich', Object.isFrozen(STERBETAFEL) && Object.isFrozen(q));

// ---- Nachwuchs je Jahr
const leute = [
  { id: 'a', rezeption: '2016' }, { id: 'b', rezeption: 'WS 18/19' }, { id: 'c', rezeption: '12.05.2020' }, { id: 'd', rezeption: '', aktiv: 'SS 22' },
  { id: 'e', rezeption: '2024' }, { id: 'f', rezeption: '2024' }, { id: 'g', rezeption: '2026' }, { id: 'h', rezeption: '1980' }, { id: 'i' },
  { id: 'j', rezeption: 2025 },
];
gleich('Eintrittsjahr: Rezeption, sonst „aktiv“', leute.map(eintrittsJahr), [2016, 2018, 2020, 2022, 2024, 2024, 2026, 1980, null, 2025]);
let n = nachwuchsJeJahr(leute, { jetzt: JETZT });
gleich('Nachwuchs: 15 Jahre bis heute, das laufende markiert', [n.jahre.length, n.jahre[0].jahr, n.jahre.at(-1).jahr, n.jahre.filter((j) => j.laufend).map((j) => j.jahr)], [15, 2012, 2026, [2026]]);
gleich('… Anzahl je Jahr', n.jahre.filter((j) => j.anzahl).map((j) => `${j.jahr}:${j.anzahl}`), ['2016:1', '2018:1', '2020:1', '2022:1', '2024:2', '2025:1', '2026:1']);
gleich('… Schnitt der zehn vollen Jahre davor (2016–2025), ohne Jahr gezählt', [n.schnitt, n.schnittVon, n.schnittBis, n.ohneJahr], [0.7, 2016, 2025, 1]);
gleich('… ohne jede Angabe kein Schnitt', nachwuchsJeJahr([{ id: 'x' }], { jetzt: JETZT }).schnitt, null);
gleich('… kürzerer Zeitraum', nachwuchsJeJahr(leute, { jetzt: JETZT, jahre: 5 }).jahre.map((j) => j.anzahl), [1, 0, 2, 1, 1]);

// ---- Altersstruktur
gleich('Gruppe der Alten Herren: die mit „Alter Herr“, auch abgekürzt', [ahGruppe(GRUPPEN), ahGruppe({ AH: ['A.H.'] }), ahGruppe({ Aktive: ['Fux'] }), ahGruppe()], ['Altherrenschaft', 'AH', '', '']);
const alt = [
  { status: 'Fux', geburtstag: '2007-03-01' }, // 19
  { status: 'Aktiver Bursche', geburtstag: '2004-12-20' }, // 21 (Geburtstag erst in einer Woche)
  { status: 'AH', geburtstag: '1961-06-01' }, // 65
  { status: 'Alter Herr', geburtstag: '1946-01-10' }, // 80
  { status: 'Alter Herr', geburtstag: '1990-12-13' }, // 36 (heute Geburtstag)
  { status: 'Ehrenmitglied', geburtstag: '1950-05-05' }, // 76
  { status: 'Alter Herr', geburtstag: '1900-05-12' }, // ohne Jahr (so legt das Verzeichnis „12.05.“ ab)
  { status: 'Alter Herr' }, // ohne Datum
];
const a = altersstruktur(alt, { statusGruppen: GRUPPEN, jetzt: JETZT });
gleich('Altersstruktur: Jahrzehnte vom jüngsten bis zum ältesten', a.dekaden.map((d) => `${d.von}–${d.bis}:${d.anzahl}`),
  ['10–19:1', '20–29:1', '30–39:1', '40–49:0', '50–59:0', '60–69:1', '70–79:1', '80–89:1']);
gleich('… Durchschnitt aller und der Alten Herren („AH“ zählt mit), ohne Alter gezählt', [a.schnitt, a.ahSchnitt, a.mitAlter, a.ohneAlter, a.ahGruppe], [(19 + 21 + 65 + 80 + 36 + 76) / 6, (65 + 80 + 36) / 3, 6, 2, 'Altherrenschaft']);
gleich('… Lebenserwartung bei Geburt und was ein Alter Herr im Durchschnittsalter erreicht', [a.lebenserwartung, a.ahErreicht], [78.82, 60 + e[60]]);
gleich('… ohne Geburtsdaten leer', altersstruktur([{ status: 'Fux' }], { statusGruppen: GRUPPEN, jetzt: JETZT }).dekaden, []);
gleich('… ohne Gruppe der Alten Herren kein Schnitt für sie', altersstruktur(alt, { statusGruppen: { Aktivitas: ['Fux'] }, jetzt: JETZT }).ahSchnitt, null);

// ---- Keilbedarf: mit einer gleichmäßigen Tafel nachrechenbar
const glatt = { zeitraum: 'Test', q: Array(101).fill(0.1), e: Array(101).fill(5) };
const zehn = Array.from({ length: 10 }, () => ({ geburtstag: '1950-06-01' }));
let k = keilbedarf(zehn, { jetzt: JETZT, tafel: glatt });
gleich('Keilbedarf: zehn Jahre ab dem nächsten', [k.jahre.length, k.jahre[0].jahr, k.jahre.at(-1).jahr, k.bestand, k.mitAlter, k.tafel], [10, 2027, 2036, 10, 10, 'Test']);
pruefe('… im ersten Jahr 10 % von zehn, danach von den Übrigen', nah(k.jahre[0].erwartet, 1) && nah(k.jahre[1].erwartet, 0.9) && nah(k.jahre[9].erwartet, 10 * 0.1 * 0.9 ** 9));
pruefe('… Summe und Schnitt', nah(k.summe, 10 * (1 - 0.9 ** 10)) && nah(k.schnitt, (1 - 0.9 ** 10)));
k = keilbedarf([...zehn, { geburtstag: '' }, { geburtstag: '1900-05-12' }, {}, { geburtstag: '1950-06-01' }, { geburtstag: '1950-06-01' }], { jetzt: JETZT, tafel: glatt });
pruefe('… ohne Geburtsjahr hochgerechnet (15 im Verzeichnis, 12 mit Jahr)', k.bestand === 15 && k.mitAlter === 12 && k.ohneAlter === 3 && nah(k.jahre[0].erwartet, 1.5), JSON.stringify(k.jahre[0]));
gleich('… ohne jedes Geburtsjahr kein Bedarf', [keilbedarf([{}, {}], { jetzt: JETZT }).schnitt, keilbedarf([], { jetzt: JETZT }).summe], [null, 0]);
// mit der echten Tafel: 100 Achtzigjährige – im ersten Jahr zwischen q(80) und q(81)
k = keilbedarf(Array.from({ length: 100 }, () => ({ geburtstag: '1946-06-01' })), { jetzt: JETZT });
pruefe('… mit der Sterbetafel: 100 Männer, die 2027 81 werden', k.jahre[0].erwartet > 100 * q[80] && k.jahre[0].erwartet < 100 * q[81], k.jahre[0].erwartet);
pruefe('… Jüngere: kaum Bedarf', keilbedarf([{ geburtstag: '2005-01-01' }], { jetzt: JETZT }).summe < 0.02);

// ---- Bilanz: so viele wie in den letzten zehn Jahren weiter dazu
const b = bundBilanz({ schnitt: 3 }, { schnitt: 2, summe: 20, bestand: 100, jahre: Array.from({ length: 10 }, (_, i) => ({ jahr: 2027 + i })) });
gleich('Bilanz: heute, in zehn Jahren, reicht der Nachwuchs?', b, { jahr: 2036, heute: 100, spaeter: 110, reicht: true });
gleich('… schrumpft, wenn weniger dazukommen', bundBilanz({ schnitt: 1 }, { schnitt: 2, summe: 20, bestand: 100, jahre: [{ jahr: 2036 }] }).reicht, false);
gleich('… ohne Zahlen keine Bilanz', [bundBilanz({ schnitt: null }, { schnitt: 2, jahre: [{}] }), bundBilanz({ schnitt: 1 }, { schnitt: null, jahre: [] })], [null, null]);

// ---- Alte Herren je Aktivem (V22): ohne Sterbefälle nachrechenbar
const ohneTod = { zeitraum: 'Null', q: Array(101).fill(0), e: Array(101).fill(50) };
const bund = [
  // Alte Herren mit „aktiv“ und „AH seit“: 5, 6, 4, 5, 5 Jahre aktiv → Median 5
  { status: 'Alter Herr', aktiv: '1990', ahSeit: '1995' }, { status: 'AH', aktiv: '1980', ahSeit: '1986' }, { status: 'Alter Herr', aktiv: '1970', ahSeit: '1974' },
  { status: 'Alter Herr', aktiv: '2000', ahSeit: '2005' }, { status: 'Alter Herr', aktiv: '2010', ahSeit: '2015' }, { status: 'Alter Herr' },
  // Aktive: wird in 5, 2, 1 Jahren Alter Herr – ohne Angabe nach der halben Aktivenzeit (3)
  { status: 'Fux', aktiv: '2026' }, { status: 'aB', rezeption: '2023' }, { status: 'Inaktiver Bursche', aktiv: 'WS 19/20' }, { status: 'Aktiver Bursche' },
  { status: 'Ehrenmitglied' }, { status: 'Spefux' },
];
let t = traeger(bund, { statusGruppen: GRUPPEN, rezeptionen: 2, jetzt: JETZT, tafel: ohneTod });
gleich('AH je Aktivem: Gruppen erkannt, Aktivenzeit aus dem Verzeichnis', [t.ahGruppe, t.aktivGruppe, t.aktivenzeit, t.ausVerzeichnis, t.heute], ['Altherrenschaft', 'Aktivitas', 5, true,
  { jahr: 2026, ah: 6, aktive: 4, verhaeltnis: 1.5 }]);
gleich('… nachgerechnet: Aktive wechseln, Neue sind fünf Jahre aktiv', [1, 2, 3, 5, 6, 10].map((k) => { const j = t.jahre[k - 1]; return [j.jahr, j.ah, j.aktive]; }),
  [[2027, 7, 5], [2028, 8, 6], [2029, 9, 7], [2031, 10, 10], [2032, 12, 10], [2036, 20, 10]]);
gleich('… Verhältnis je Jahr', [t.jahre[0].verhaeltnis, t.jahre.at(-1).verhaeltnis], [1.4, 2]);
t = traeger(bund.slice(4), { statusGruppen: GRUPPEN, jetzt: JETZT, tafel: ohneTod });
gleich('… weniger als fünf Angaben: fünf Jahre angenommen; ohne Nachwuchs schrumpft die Aktivitas', [t.aktivenzeit, t.ausVerzeichnis, t.jahre.at(-1).aktive, t.jahre.at(-1).verhaeltnis], [5, false, 0, null]);
const alte = [...Array(2)].map(() => ({ status: 'Alter Herr', geburtstag: '1946-06-01' }));
t = traeger([...alte, { status: 'Alter Herr' }, { status: 'Alter Herr' }, { status: 'Fux', aktiv: '2026' }], { statusGruppen: GRUPPEN, jetzt: JETZT });
pruefe('… mit der Sterbetafel: Alte Herren werden weniger, ohne Geburtsjahr hochgerechnet', t.ohneAlter === 2 && t.jahre[0].ah < 4 && t.jahre[0].ah > 4 * (1 - q[81]) && t.jahre[3].ah < t.jahre[0].ah, JSON.stringify(t.jahre.slice(0, 4)));
gleich('… ohne Gruppe der Aktivitas oder der Alten Herren: nichts', [traeger(bund, { statusGruppen: { Altherrenschaft: ['Alter Herr'] } }), traeger(bund, { statusGruppen: {} })], [null, null]);
gleich('… Aktivitas auch mit Abkürzungen in der Konfiguration', aktivGruppe({ Alte: ['AH'], Junge: ['F', 'aB'] }), 'Junge');

// ---- Wohnregionen (V22): Leitregion der Postleitzahl, benannt nach dem häufigsten Ort
const wohnen = [
  { plz: '38100', ort: 'Braunschweig' }, { plz: '38106', ort: 'braunschweig' }, { plz: '38440', ort: 'Wolfsburg' }, { plz: 'D-38300', ort: 'Wolfenbüttel' },
  { plz: '10115', ort: 'Berlin' }, { plz: '12049', ort: 'Berlin' }, { plz: '13353', ort: 'Berlin' },
  { plz: '', ort: 'Braunschweig' }, { plz: '38102', ort: '' }, { plz: '1010', ort: 'Wien' },
  { plz: '10001', ort: 'New York', weitere: [{ feld: 'Land', wert: 'USA' }] }, { plz: '99084', ort: '' }, { plz: '', ort: '' },
  { plz: '20095', ort: 'Hamburg', weitere: [{ feld: 'Land', wert: 'Deutschland' }] },
];
const rg = regionen(wohnen);
gleich('Regionen: Leitregion, gleich benannte zusammen, Ort ohne PLZ dazu, „Raum“ bei mehreren Orten', rg.liste.map((r) => [r.id, r.label, r.anzahl]),
  [['braunschweig', 'Raum Braunschweig', 6], ['berlin', 'Berlin', 3], ['hamburg', 'Hamburg', 1], ['new-york', 'New York', 1], ['plz-99', 'PLZ 99…', 1], ['wien', 'Wien', 1]]);
gleich('… Orte einer Region, Schreibweise wie meist geschrieben', rg.liste[0].orte, [{ ort: 'Braunschweig', anzahl: 3 }, { ort: 'Wolfenbüttel', anzahl: 1 }, { ort: 'Wolfsburg', anzahl: 1 }]);
gleich('… je Person die Region, ohne Anschrift gezählt', [rg.von.get(wohnen[3]), rg.von.get(wohnen[8]), rg.von.get(wohnen[10]), rg.von.get(wohnen[12]), rg.ohneAnschrift, rg.mitAnschrift],
  ['braunschweig', 'braunschweig', 'new-york', undefined, 1, 13]);
gleich('… leer ohne Angaben', regionen([{}, { plz: '' }]).liste, []);

// ---- Berufsfelder (V22): Stichwörter, das erste passende Feld zählt
const feld = (t) => berufsfeld(t);
gleich('Berufsfeld aus dem Text', ['Dipl.-Ing. Maschinenbau', 'Wirtschaftsingenieur', 'Wirtschaftsinformatik', 'Kirchenmusiker', 'Lehrer für Musik', 'Studienrat', 'Ingenieur i. R.',
  'Rechtsanwalt und Notar', 'Dr. med.', 'Zahnärztin', 'Architektin', 'Pfarrer', 'Oberst a. D.', 'Bankkaufmann', 'Steuerberater', 'Landwirt', 'IT-Berater', 'Medizintechnik',
  'Student Physik', 'Bürgermeister'].map(feld),
['ingenieurwesen', 'ingenieurwesen', 'informatik', 'musik', 'musik', 'lehre', 'ingenieurwesen', 'recht', 'medizin', 'medizin', 'architektur', 'theologie', 'verwaltung',
  'wirtschaft', 'wirtschaft', 'naturwissenschaften', 'informatik', 'ingenieurwesen', 'naturwissenschaften', 'verwaltung']);
gleich('… ohne Fach, Sonstiges, ohne Angabe; keine Treffer mitten im Wort', ['Student', 'Rentner', 'Pensionär', 'Koch', 'Mitarbeiter', 'Training', '', '  '].map(feld),
  ['ohne-fach', 'ohne-fach', 'ohne-fach', 'sonstige', 'sonstige', 'sonstige', '', '']);
const bf = berufsfelder(['Koch', 'Bäcker', 'Gärtner', 'Lehrer', 'Lehrerin', 'Jurist', '', 'Student'].map((beruf) => ({ beruf })));
gleich('Berufsfelder gezählt, „Sonstige“ am Ende', [bf.liste.map((f) => `${f.label}:${f.anzahl}`), bf.ohneAngabe, bf.ohneFach, bf.mitFach],
  [['Schule und Hochschule:2', 'Recht:1', 'Sonstige:3'], 1, 1, 6]);

// ---- Demo: alles zusammen, Verstorbene vorher heraus
const m = ohneVerstorbene(await erzeugeDemo({}).backend.mitglieder()).personen;
const z = bundInZahlen(m, { statusGruppen: GRUPPEN, jetzt: JETZT });
pruefe('Demo: Nachwuchs in mehreren Jahren, Schnitt über null', z.nachwuchs.jahre.filter((j) => j.anzahl).length >= 5 && z.nachwuchs.schnitt > 0, JSON.stringify(z.nachwuchs.jahre));
pruefe('Demo: Alte Herren älter als der Schnitt, alle mit Alter', z.alter.ahSchnitt > z.alter.schnitt && z.alter.ohneAlter === 0 && z.alter.dekaden.length >= 6);
pruefe('Demo: Keilbedarf und Bilanz', z.bedarf.schnitt > 0 && z.bedarf.bestand === m.length && z.bilanz && z.bilanz.heute === m.length);
pruefe('Demo: Alte Herren je Aktivem, Regionen und Berufsfelder', z.traeger?.heute.aktive > 0 && z.traeger.heute.ah > z.traeger.heute.aktive && z.traeger.jahre.length === 10
  && z.regionen.liste[0].label === 'Raum Braunschweig' && z.regionen.liste.length >= 8 && z.berufe.liste[0].id === 'ingenieurwesen', JSON.stringify([z.traeger?.heute, z.regionen.liste[0]]));

console.log(`Bund in Zahlen: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
