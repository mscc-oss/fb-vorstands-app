// Erfundener Kontoauszug als PDF für den Klicktest (V25): node tests/auszug-pdf.mjs <ziel.pdf> '<json>'
// json: { nummer, von, bis, altPer (alle „TT.MM.JJJJ“), alt (Cent), iban, buchungen: [{ tag: 'TT.MM.', jahr, cent, name, zweck }],
//         neu (Cent – nur für einen Auszug mit falscher Summe) }
// Umsätze aus dem Online-Banking (V27): { art: 'umsaetze', von, bis, erstellt (alle „TT.MM.JJJJ“), um ('HH:MM'), alt, iban,
//         buchungen: [{ tag: 'TT.MM.JJJJ', cent, name, zweck }] }
// Aufbau wie tests/pdf-bauen.mjs (Postbank); Namen, Konten und Beträge sind frei erfunden.
import { writeFileSync } from 'node:fs';
import { auszugBauen, umsaetzeBauen } from './pdf-bauen.mjs';

const [ziel, json] = process.argv.slice(2);
const a = JSON.parse(json);
writeFileSync(ziel, a.art === 'umsaetze' ? umsaetzeBauen(a) : auszugBauen({
  ...a,
  anlage: false,
  buchungen: a.buchungen.map((b) => ({
    tag: b.tag, jahr: b.jahr, cent: b.cent,
    zeilen: [b.cent < 0 ? 'SEPA Überweisung an' : 'SEPA Überweisung von', b.name || 'Beispiel GmbH', 'Verwendungszweck/ Kundenreferenz', b.zweck || 'Testbuchung'],
  })),
}));
