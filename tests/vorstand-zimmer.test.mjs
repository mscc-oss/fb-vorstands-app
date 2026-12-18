// Ausführen: node tests/vorstand-zimmer.test.mjs
// Zimmer im Haus (V12): Stand, Kennzahlen, Mieterwechsel und die Übernahme aus einer bisherigen Zimmerliste.
// Alle Namen und Beträge sind erfunden; die Spaltennamen entsprechen einer echten Liste.
import {
  zimmerStand, zimmerKennzahlen, zimmerSortieren, brauchtNachmieter, warmmiete, mieterwechsel, auszug, datumAusListe,
  zimmerAusTabelle, ohneHilfsfelder, GAESTEZIMMER, datumAlsKommazahl, flaecheText, flaechenAlsDatum,
} from '../js/vorstand/zimmer.js';
import { datensatzZuZeile } from '../js/vorstand/schema.js';
import { euro } from '../js/vorstand/logik.js';

let ok = 0;
let fehler = 0;
const pruefe = (name, b, info = '') => (b ? ok++ : (fehler++, console.error('✗', name, info)));
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);
const wirft = (name, fn, muster) => {
  try { fn(); pruefe(name, false, 'kein Fehler'); } catch (e) { pruefe(name, muster.test(e.message), e.message); }
};

const H = new Date(2026, 11, 11); // 11.12.2026

// ---- Stand eines Zimmers
gleich('belegt ohne Mietende', zimmerStand({ bewohntVon: 'A. Beispiel' }, H), { status: 'belegt', auszugIn: null, nachmieter: '', ueberfaellig: false });
gleich('belegt mit Mietende in 20 Tagen', zimmerStand({ bewohntVon: 'A', mietende: '2026-12-31' }, H).auszugIn, 20);
gleich('frei ohne Bewohner', zimmerStand({ bewohntVon: '', folgemieter: 'B' }, H), { status: 'frei', auszugIn: null, nachmieter: 'B', ueberfaellig: false });
gleich('Mietende vorbei: frei, aber nachzutragen', zimmerStand({ bewohntVon: 'A', mietende: '2026-12-01' }, H), { status: 'frei', auszugIn: null, nachmieter: '', ueberfaellig: true });
gleich('Gästezimmer', zimmerStand({ art: GAESTEZIMMER, bewohntVon: '' }, H).status, 'gast');
pruefe('braucht Nachmieter: frei', brauchtNachmieter(zimmerStand({}, H)));
pruefe('braucht Nachmieter: Auszug bald', brauchtNachmieter(zimmerStand({ bewohntVon: 'A', mietende: '2027-02-01' }, H)));
pruefe('braucht keinen: Auszug erst in einem Jahr', !brauchtNachmieter(zimmerStand({ bewohntVon: 'A', mietende: '2027-12-01' }, H)));
pruefe('braucht keinen: Nachmieter steht fest', !brauchtNachmieter(zimmerStand({ bewohntVon: '', folgemieter: 'B' }, H)));
gleich('Warmmiete = Miete + Nebenkosten + Internet', warmmiete({ miete: '250', nebenkosten: '80,50', internet: 15 }), 345.5);

// ---- Kennzahlen
const liste = [
  { zimmer: '1/10', bewohntVon: 'A', miete: 250, nebenkosten: 80, internet: 15 },
  { zimmer: '1/2', bewohntVon: 'B', mietende: '2027-01-31', miete: 240, nebenkosten: 80, internet: 15 },
  { zimmer: '1/3', bewohntVon: '', folgemieter: 'C', folgeAb: '2027-01-01' },
  { zimmer: 'UG West (K3)', bewohntVon: '' },
  { zimmer: 'Gästezimmer', art: GAESTEZIMMER },
];
const k = zimmerKennzahlen(liste, H);
gleich('Kennzahlen: vermietbar, belegt, frei, Gästezimmer', [k.gesamt, k.belegt, k.frei, k.gast], [4, 2, 2, 1]);
gleich('Kennzahlen: Auszüge bald', k.auszuege.map((z) => z.zimmer), ['1/2']);
gleich('Kennzahlen: ohne Nachmieter', k.ohneNachmieter.map((z) => z.zimmer), ['1/2', 'UG West (K3)']);
gleich('Kennzahlen: Warmmiete belegter Zimmer im Monat', k.warmmieteMonat, 680);
gleich('Sortierung natürlich (1/2 vor 1/10), Gästezimmer zuletzt', zimmerSortieren(liste).map((z) => z.zimmer), ['1/2', '1/3', '1/10', 'UG West (K3)', 'Gästezimmer']);

// ---- Mieterwechsel und Auszug
gleich('Nachmieter zieht ein', mieterwechsel({ bewohntVon: 'A', mietende: '2026-12-31', folgemieter: 'C', folgeAb: '2027-01-01' }, H),
  { bewohntVon: 'C', mietbeginn: '2027-01-01', mietende: '', folgemieter: '', folgeAb: '' });
gleich('Nachmieter ohne Datum zieht heute ein', mieterwechsel({ folgemieter: 'C' }, H).mietbeginn, '2026-12-11');
wirft('Mieterwechsel ohne Nachmieter', () => mieterwechsel({ bewohntVon: 'A' }, H), /kein Nachmieter/);
gleich('Auszug: Zimmer frei', auszug(), { bewohntVon: '', mietbeginn: '', mietende: '' });

// ---- Datum aus der bisherigen Liste
gleich('Datum: Seriennummer (echtes Datum mit verstecktem Jahr)', datumAusListe(46327, { tag: H }), { iso: '2026-11-01', angenommen: false });
gleich('Datum: deutsch mit Jahr', datumAusListe('01.11.2026', { tag: H }).iso, '2026-11-01');
gleich('Datum: ohne Jahr, Mietende → nächstes', datumAusListe('1. November', { richtung: 'vor', tag: H }), { iso: '2027-11-01', angenommen: true });
gleich('Datum: ohne Jahr, Mietbeginn → letztes', datumAusListe('1. November', { richtung: 'zurueck', tag: H }), { iso: '2026-11-01', angenommen: true });
gleich('Datum: ohne Jahr, kommt noch in diesem Jahr', datumAusListe('31. Dez.', { richtung: 'vor', tag: H }).iso, '2026-12-31');
gleich('Datum: „01.04.“', datumAusListe('01.04.', { richtung: 'vor', tag: H }).iso, '2027-04-01');
gleich('Datum: „1. März 2027“', datumAusListe('1. März 2027', { tag: H }), { iso: '2027-03-01', angenommen: false });
gleich('Datum: unlesbar', datumAusListe('Sommersemester', { tag: H }).unlesbar, 'Sommersemester');

// ---- Übernahme: Spaltennamen wie in der bisherigen Liste, erfundene Werte
const werte = [
  ['Bewohnt von', 'Mietbeginn', 'Mietende', 'Zimmer', 'Lage', 'Fläche_m2', 'Miete_EUR', 'Nebenkosten_EUR', 'Internet_EUR', 'Warmmiete_EUR',
    'Kaution_EUR', 'Folgemieter/Mieterin', 'Nächste Vermietung ab?', 'Anmerkungen', 'Interne Notiz'],
  ['Anton Beispiel', '1. Oktober', '', 'UG West (K3)', 'Keller/West', 20, 220, 75, 15, 310, 440, 'FREI', '', 'Renovierungsbedürftig', 'x'],
  ['Gästezimmer', '', '', '1/1', '2. OG/Ost', '20/8', '', '', '', '', '', '', '', '', ''],
  ['Bruno Muster', 46327, '31. März', '1/3', '1. OG/Nord', 16, '240', '80', '15', '350', '480', 'Carla Probe', '1. April', 'Warmmiete Sonderabsprache', ''],
  ['', '', '', '', '', '', '', '', '', '', '', '', '', 'Summe', ''],
  ['', '', '', '2/1', '2. OG/Links', 14, 200, 70, 15, 285, 400, 'frei', '', '', ''],
  ['Doppelt', '', '', '1/3', '', '', '', '', '', '', '', '', '', '', ''],
  [],
];
const p = zimmerAusTabelle(werte, { tag: H });
gleich('Übernahme: vier Zimmer erkannt', p.zimmer.map((z) => z.zimmer), ['UG West (K3)', '1/1', '1/3', '2/1']);
gleich('Übernahme: alle bekannten Spalten zugeordnet', Object.keys(p.spalten).length, 14);
gleich('Übernahme: unbekannte Spalte gemeldet', p.unbekannt, ['Interne Notiz']);
gleich('Übernahme: Zeile ohne Zimmer und Doppeltes gemeldet', p.hinweise.length, 2);
const [k1, gast, z13, z21] = p.zimmer;
gleich('Übernahme: belegtes Zimmer', ohneHilfsfelder(k1), {
  zimmer: 'UG West (K3)', lage: 'Keller/West', flaeche: '20', art: 'Mietzimmer', bewohntVon: 'Anton Beispiel', mietbeginn: '2026-10-01', mietende: '',
  miete: '220', nebenkosten: '75', internet: '15', kaution: '440', folgemieter: '', folgeAb: '', vertragId: '', anmerkungen: 'Renovierungsbedürftig',
});
gleich('Übernahme: „Gästezimmer“ als Bewohner wird zur Art', [gast.art, gast.bewohntVon, gast.flaeche], [GAESTEZIMMER, '', '20/8']);
gleich('Übernahme: Seriennummer und Daten ohne Jahr', [z13.mietbeginn, z13.mietende, z13.folgeAb], ['2026-11-01', '2027-03-31', '2027-04-01']);
pruefe('Übernahme: angenommenes Jahr steht im Hinweis', z13._hinweise.some((h) => h.includes('ohne Jahr') && h.includes('31.03.2027')), z13._hinweise.join(' | '));
pruefe('Übernahme: abweichende Warmmiete steht im Hinweis', z13._hinweise.some((h) => h.includes('Warmmiete laut Liste')), z13._hinweise.join(' | '));
pruefe('Übernahme: passende Warmmiete ohne Hinweis', !k1._hinweise.some((h) => h.includes('Warmmiete')));
gleich('Übernahme: „FREI“ heißt kein Nachmieter, leeres Zimmer ist frei', [k1.folgemieter, z21.folgemieter, z21.bewohntVon], ['', '', '']);
gleich('Übernahme: Quellzeile gemerkt', [k1._quelle, z21._quelle], [2, 6]);
pruefe('Übernahme: jeder Datensatz passt ins Blatt „Zimmer“', p.zimmer.every((z) => datensatzZuZeile('Zimmer', { id: 'x', ...ohneHilfsfelder(z) }).length === 21));
wirft('Übernahme: falsches Blatt ohne „Zimmer“', () => zimmerAusTabelle([['Name', 'Betrag'], ['A', 1]], { tag: H }), /keine Spalte „Zimmer“/);
gleich('Übernahme: Kopfzeile weiter unten wird gefunden', zimmerAusTabelle([['Zimmerliste Stand Dezember'], [], ['Zimmer', 'Mieter'], ['3/1', 'Eva']], { tag: H }).zimmer[0].bewohntVon, 'Eva');

// ---- Fläche: wie im Deutschen geschrieben; was Google Tabellen als Datum gespeichert hat („12.5“ → 12. Mai), als die gemeinte
// Kommazahl – in einer deutschen Tabelle wird eine Kommazahl mit Punkt zum Datum, im Wert steht dann die Seriennummer
gleich('Datum als Kommazahl: Seriennummer als Zahl und als Text', [46154, '46192', 46278].map((v) => datumAlsKommazahl(v)),
  [{ text: '12,5', datum: '12.05.', tag: 12, monat: 5 }, { text: '19,6', datum: '19.06.', tag: 19, monat: 6 }, { text: '13,9', datum: '13.09.', tag: 13, monat: 9 }]);
gleich('Datum als Kommazahl: nur Seriennummern 1990–2099', [20, 12.5, 32873, 73051, 46154.5, 'abc', '1/1', '', null].map(datumAlsKommazahl),
  [null, null, null, null, null, null, null, null, null]);
gleich('Fläche: Seriennummer → Kommazahl, Punkt → Komma, Rundung, Text bleibt',
  [46154, '46192', 12.5, '12.5', 13.280000000000001, 14, '14', '14,5', '20/8', 'ca. 15', '', null].map(flaecheText),
  ['12,5', '19,6', '12,5', '12,5', '13,28', '14', '14', '14,5', '20/8', 'ca. 15', '', '']);
gleich('Zimmer mit Fläche als Datum: nur diese, mit der richtigen Fläche',
  flaechenAlsDatum([{ id: 'a', flaeche: '46154' }, { id: 'b', flaeche: '14' }, { id: 'c', flaeche: '12,5' }, { id: 'd', flaeche: '' }]).map((x) => [x.zimmer.id, x.flaeche]),
  [['a', '12,5']]);
gleich('Zimmer mit Fläche als Datum: keine Liste', flaechenAlsDatum(undefined), []);
{
  // Übernahme: Zimmer „1/1“ als 1. Januar, Fläche „19.6“ als 19. Juni, Internet „12.5“ als 12. Mai gespeichert
  const q = zimmerAusTabelle([
    ['Zimmer', 'Fläche_m2', 'Miete_EUR', 'Internet_EUR', 'Warmmiete_EUR'],
    [46023, 46192, 300, 46154, 312.5],
    ['2/1', 14.5, 250, 15, 265],
  ], { tag: H });
  const [a, b] = q.zimmer;
  gleich('Übernahme: Zimmer, Fläche und Betrag aus dem Datum zurückgeholt', [a.zimmer, a.flaeche, a.internet, warmmiete(a)], ['1/1', '19,6', '12.5', 312.5]);
  gleich('Übernahme: je ein Hinweis, Warmmiete passt', a._hinweise, [
    'Zimmer stand in der Liste als Datum (01.01.) – übernommen als „1/1“, bitte prüfen',
    'Fläche stand in der Liste als Datum (19.06.) – übernommen als 19,6 m², bitte prüfen',
    `Internet stand in der Liste als Datum (12.05.) – übernommen als ${euro(12.5)}, bitte prüfen`,
  ]);
  gleich('Übernahme: Kommazahl als Zahl wird deutsch geschrieben, ohne Hinweis', [b.zimmer, b.flaeche, b._hinweise], ['2/1', '14,5', []]);
}

console.log(`Zimmer: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
