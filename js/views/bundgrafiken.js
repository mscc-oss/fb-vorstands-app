// Bund in Zahlen (V20): drei Grafiken im Cockpit – Nachwuchs je Jahr, Altersstruktur mit der Lebenserwartung und
// Keilbedarf nach der Sterbetafel. Säulen aus HTML und CSS (keine Bibliothek); Bezugslinien gestrichelt mit Namen und
// Zahl; der Wert einer Säule erscheint beim Antippen oder Zeigen, alle Zahlen stehen außerdem in einer Tabelle („Zahlen“).
// Nur Summen aus dem Adressverzeichnis, keine Namen; Verstorbene zählen nicht mit.
import { html } from '../ui.js';
import { ohneVerstorbene } from '../vorstand/logik.js';
import { bundInZahlen } from '../vorstand/bund.js';
import { fmt, saeulen, zahlenTabelle } from './diagramm.js';

export { grafikenBedienen } from './diagramm.js';

const mehrzahl = (n, eins, viele) => `${fmt(n)} ${n === 1 ? eins : viele}`;

/** Eine Karte: Titel, Kennzahl, Grafik, Erläuterung und die Zahlen als Tabelle */
function karte({ id, titel, kennzahl, unter, bild, fuss, kopf, zeilen }) {
  return html`<figure class="card card-pad diagramm" data-grafik="${id}" aria-labelledby="grafik-${id}">
    <div class="diagramm-kopf">
      <h3 id="grafik-${id}">${titel}</h3>
      <p class="diagramm-kennzahl">${kennzahl}</p>
      ${unter ? html`<p class="diagramm-unter">${unter}</p>` : ''}
    </div>
    ${bild}
    <figcaption class="diagramm-fuss">${fuss}</figcaption>
    ${zahlenTabelle(kopf, zeilen)}
  </figure>`;
}

const leer = (id, titel, text) => html`<figure class="card card-pad diagramm" data-grafik="${id}" aria-labelledby="grafik-${id}">
  <div class="diagramm-kopf"><h3 id="grafik-${id}">${titel}</h3></div><p class="diagramm-leer">${text}</p></figure>`;

function nachwuchsKarte(n, bedarf) {
  if (n.schnitt == null) return leer('nachwuchs', 'Nachwuchs', 'Im Adressverzeichnis steht bei niemandem ein Jahr der Rezeption (Spalte „Rezeption“ oder „aktiv“).');
  const laufend = n.jahre.at(-1);
  const letzte = n.jahre.length - 1;
  return karte({
    id: 'nachwuchs',
    titel: 'Nachwuchs',
    kennzahl: html`Ø ${fmt(n.schnitt)} <span>Rezeptionen im Jahr</span>`,
    unter: `${n.schnittVon}–${n.schnittBis} · ${laufend.jahr} bis heute: ${laufend.anzahl}`,
    bild: saeulen({
      werte: n.jahre.map((j) => ({ wert: j.anzahl, blass: j.laufend, tip: `${j.jahr}${j.laufend ? ' bis heute' : ''}: ${mehrzahl(j.anzahl, 'Rezeption', 'Rezeptionen')}` })),
      linien: [{ wert: n.schnitt, text: `Ø ${fmt(n.schnitt)}` }, ...(bedarf.schnitt != null ? [{ wert: bedarf.schnitt, text: `Bedarf ${fmt(bedarf.schnitt)}` }] : [])],
      achse: n.jahre.map((j, i) => ({ pos: (i + 0.5) / n.jahre.length, text: i === 0 || (letzte - i) % 5 === 0 ? String(j.jahr) : '' })).filter((a) => a.text),
      titelY: 'Rezeptionen',
      ganz: true,
      titelX: 'Jahr der Rezeption',
    }),
    fuss: html`Gezählt nach dem Jahr der Rezeption (ersatzweise „aktiv“) – nur wer heute im Verzeichnis steht, Ausgetretene fehlen.${
      bedarf.schnitt != null ? ' „Bedarf“: siehe Keilbedarf.' : ''}${n.ohneJahr ? ` ${n.ohneJahr} ohne Jahr.` : ''}`,
    kopf: ['Jahr', 'Rezeptionen'],
    zeilen: [...n.jahre].reverse().map((j) => [`${j.jahr}${j.laufend ? ' (bis heute)' : ''}`, j.anzahl]),
  });
}

function alterKarte(a) {
  if (!a.dekaden.length) return leer('alter', 'Altersstruktur', 'Im Adressverzeichnis steht bei niemandem ein Geburtsdatum mit Jahr.');
  // die Achse reicht mindestens bis zur Lebenserwartung, damit ihre Linie im Bild liegt
  const dekaden = [...a.dekaden];
  while (dekaden.at(-1).bis < a.lebenserwartung) dekaden.push({ von: dekaden.at(-1).von + 10, bis: dekaden.at(-1).bis + 10, anzahl: 0 });
  const von = dekaden[0].von;
  const breite = dekaden.length * 10;
  const pos = (alter) => (alter - von) / breite;
  const ah = a.ahSchnitt != null ? Math.round(a.ahSchnitt) : null;
  return karte({
    id: 'alter',
    titel: 'Altersstruktur',
    kennzahl: html`Ø ${fmt(a.schnitt, 0)} <span>Jahre</span>`,
    unter: `${ah != null ? `Alte Herren Ø ${ah} · ` : ''}Lebenserwartung Männer ${fmt(a.lebenserwartung)} Jahre`,
    bild: saeulen({
      werte: dekaden.map((d) => ({ wert: d.anzahl, tip: `${d.von}–${d.bis} Jahre: ${d.anzahl}` })),
      marken: [...(ah != null ? [{ pos: pos(a.ahSchnitt), text: `Ø AH ${ah}` }] : []), { pos: pos(a.lebenserwartung), text: `Lebenserwartung ${fmt(a.lebenserwartung)}` }],
      achse: [...dekaden.map((d, i) => ({ pos: i / dekaden.length, text: String(d.von) })), { pos: 1, text: String(dekaden.at(-1).bis + 1) }],
      titelY: 'Mitglieder',
      ganz: true,
      titelX: 'Alter in Jahren',
    }),
    fuss: html`Männer in Deutschland werden im Schnitt ${fmt(a.lebenserwartung)} Jahre alt${ah != null
      ? `, wer heute ${ah} ist, im Schnitt etwa ${fmt(a.ahErreicht, 0)}` : ''} (Sterbetafel ${a.tafel} des Statistischen Bundesamts).${
      a.ohneAlter ? ` ${a.ohneAlter} ohne Geburtsjahr.` : ''}`,
    kopf: ['Alter', 'Mitglieder'],
    zeilen: [...a.dekaden.map((d) => [`${d.von}–${d.bis}`, d.anzahl]), ['Ø alle', fmt(a.schnitt)], ...(ah != null ? [['Ø Alte Herren', fmt(a.ahSchnitt)]] : []),
      ['Lebenserwartung Männer', fmt(a.lebenserwartung)]],
  });
}

/** „Bleibt es dabei, sind es 2036 etwa 61 statt heute 44.“ */
function bilanzSatz(b) {
  const spaeter = Math.round(b.spaeter);
  return spaeter === b.heute ? `Bleibt es dabei, sind es ${b.jahr} weiter etwa ${b.heute}.` : `Bleibt es dabei, sind es ${b.jahr} etwa ${spaeter} statt heute ${b.heute}.`;
}

function bedarfKarte(k, n, bilanz) {
  if (k.schnitt == null) return leer('keilbedarf', 'Keilbedarf', 'Ohne Geburtsdaten im Adressverzeichnis lässt sich der Bedarf nicht schätzen.');
  return karte({
    id: 'keilbedarf',
    titel: 'Keilbedarf',
    kennzahl: html`Ø ${fmt(k.schnitt)} <span>Rezeptionen im Jahr</span>`,
    unter: `nötig, um die ${k.bestand} im Verzeichnis zu halten${n.schnitt != null ? ` · zuletzt Ø ${fmt(n.schnitt)} gekeilt` : ''}`,
    bild: saeulen({
      werte: k.jahre.map((j) => ({ wert: j.erwartet, tip: `${j.jahr}: ${fmt(j.erwartet)} nötig` })),
      linien: n.schnitt != null ? [{ wert: n.schnitt, text: `Ø gekeilt ${fmt(n.schnitt)}` }] : [],
      achse: k.jahre.map((j, i) => ({ pos: (i + 0.5) / k.jahre.length, text: i % 3 === 0 ? String(j.jahr) : '' })).filter((a) => a.text),
      titelY: 'Rezeptionen nötig',
      titelX: 'Jahr',
    }),
    fuss: html`${bilanz ? html`<strong>${bilanzSatz(bilanz)}</strong> ` : ''}Die Säulen zeigen, wie viele Mitglieder nach der Sterbetafel ${k.tafel}
      für Männer (Statistisches Bundesamt) im Jahr voraussichtlich versterben – so viele Rezeptionen braucht es, damit der Bund
      gleich groß bleibt. Austritte sind nicht eingerechnet.${k.ohneAlter ? ` ${k.ohneAlter} ohne Geburtsjahr hochgerechnet.` : ''}`,
    kopf: ['Jahr', 'nötig'],
    zeilen: k.jahre.map((j) => [j.jahr, fmt(j.erwartet)]),
  });
}

/** Die drei Grafiken aus dem Adressverzeichnis (Verstorbene zählen nicht mit) */
export function bundGrafiken(liste, { statusGruppen = {}, jetzt } = {}) {
  const { personen } = ohneVerstorbene(liste || []);
  const z = bundInZahlen(personen, { statusGruppen, ...(jetzt ? { jetzt } : {}) });
  return html`<div class="bund-grafiken">${nachwuchsKarte(z.nachwuchs, z.bedarf)}${alterKarte(z.alter)}${bedarfKarte(z.bedarf, z.nachwuchs, z.bilanz)}</div>`;
}

/** Platzhalter, solange das Verzeichnis lädt – gleich hoch, damit nichts springt */
export const grafikenPlatzhalter = () => html`<div class="bund-grafiken">${[1, 2, 3].map(() => html`<div class="card skeleton diagramm-platz"></div>`)}</div>`;
