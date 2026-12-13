// Bund in Zahlen im Cockpit: Nachwuchs je Jahr, Altersstruktur mit der Lebenserwartung und Keilbedarf nach der
// Sterbetafel (V20), dazu die Mitgliederstruktur (V22): Alte Herren je Aktivem, Wohnorte und Berufe – ein Tipp auf eine
// Region oder ein Berufsfeld zeigt die Mitglieder dort. Säulen und Balken aus HTML und CSS (keine Bibliothek); der Wert
// einer Säule erscheint beim Antippen oder Zeigen, die Zahlen stehen außerdem in einer Tabelle („Zahlen“).
// Nur Summen aus dem Adressverzeichnis, keine Namen; Verstorbene zählen nicht mit.
import { html } from '../ui.js';
import { ohneVerstorbene } from '../vorstand/logik.js';
import { bundInZahlen } from '../vorstand/bund.js';
import { fmt, saeulen, zahlenTabelle, balken } from './diagramm.js';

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
    ${kopf ? zahlenTabelle(kopf, zeilen) : ''}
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

const ganz = (x) => Math.round(x).toLocaleString('de-DE');
const satz = (teile) => teile.filter(Boolean).join(', ');

function traegerKarte(t) {
  const titel = 'Alte Herren je Aktivem';
  if (!t) return leer('traeger', titel, 'Dafür braucht es in der Konfiguration (statusGruppen) eine Gruppe mit „Alter Herr“ und eine mit „Fux“ oder „Aktiver Bursche“.');
  if (!t.heute.aktive) return leer('traeger', titel, 'Im Adressverzeichnis steht niemand mit einem Status der Aktivitas.');
  const alle = [t.heute, ...t.jahre];
  const letzte = t.jahre.at(-1);
  const je = (z) => (z.verhaeltnis == null ? '–' : fmt(z.verhaeltnis));
  return karte({
    id: 'traeger',
    titel,
    kennzahl: html`${fmt(t.heute.verhaeltnis)} <span>Alte Herren je Aktivem</span>`,
    unter: `heute ${t.heute.ah} Alte Herren, ${t.heute.aktive} Aktive · ${letzte.jahr} voraussichtlich ${je(letzte)}`,
    bild: saeulen({
      werte: alle.map((z, i) => ({ teile: [z.ah, z.aktive],
        tip: `${i ? `${z.jahr} (voraussichtlich)` : 'heute'}\nAlte Herren ${ganz(z.ah)} · Aktive ${ganz(z.aktive)}\n${je(z)} je Aktivem` })),
      reihen: ['Alte Herren', 'Aktive'],
      achse: alle.map((z, i) => ({ pos: (i + 0.5) / alle.length, text: i === 0 ? 'heute' : i % 5 === 0 ? String(z.jahr) : '' })).filter((a) => a.text),
      titelY: 'Mitglieder',
      ganz: true,
      titelX: 'Jahr',
    }),
    fuss: html`Heute nach dem Status im Verzeichnis. Danach, wenn es so weitergeht: im Jahr ${fmt(t.rezeptionen)} Rezeptionen (Ø der letzten
      zehn Jahre), nach ${t.aktivenzeit} Jahren aktiv Alter Herr (${t.ausVerzeichnis ? 'so lange wie meist im Verzeichnis' : 'angenommen'}),
      Sterbefälle nach der Sterbetafel ${t.tafel}; Austritte nicht eingerechnet. Je mehr Alte Herren auf einen Aktiven kommen, desto mehr
      Schultern tragen ihn – steigt die Zahl aber, weil die Aktivitas schrumpft, fehlt Nachwuchs (siehe Keilbedarf).${
      t.ohneAlter ? ` ${t.ohneAlter} Alte Herren ohne Geburtsjahr hochgerechnet.` : ''}`,
    kopf: ['Jahr', 'Alte Herren', 'Aktive', 'je Aktivem'],
    zeilen: alle.map((z, i) => [i ? String(z.jahr) : 'heute', ganz(z.ah), ganz(z.aktive), je(z)]),
  });
}

/** Regionen als Balken; die größten acht einzeln, der Rest zusammen */
function wohnorteKarte(rg) {
  const titel = 'Wohnorte';
  if (!rg.liste.length) return leer('wohnorte', titel, 'Im Adressverzeichnis stehen keine Postleitzahlen oder Orte.');
  const oben = rg.liste.slice(0, 8);
  const rest = rg.liste.slice(8);
  const top = rg.liste[0];
  const orte = (r) => (r.raum ? `${r.orte.slice(0, 3).map((o) => `${o.ort} ${o.anzahl}`).join(' · ')}${r.orte.length > 3 ? ' …' : ''}` : '');
  return karte({
    id: 'wohnorte',
    titel,
    kennzahl: html`${top.anzahl} <span>${top.anzahl === 1 ? 'wohnt' : 'wohnen'} ${top.raum ? 'im' : 'in'} ${top.label}</span>`,
    unter: `${Math.round((100 * top.anzahl) / rg.mitAnschrift)} % aller mit Anschrift · ${rg.liste.length} ${rg.liste.length === 1 ? 'Region' : 'Regionen'}`,
    bild: balken([
      ...oben.map((r) => ({ name: r.label, unter: orte(r), wert: r.anzahl, href: `#/mitglieder?region=${encodeURIComponent(r.id)}&liste=1`,
        aria: `${r.label}: ${r.anzahl} – Mitglieder zeigen` })),
      ...(rest.length ? [{ name: `übrige ${rest.length} ${rest.length === 1 ? 'Region' : 'Regionen'}`, wert: rest.reduce((s, r) => s + r.anzahl, 0), blass: true,
        unter: `${rest.slice(0, 4).map((r) => r.label).join(', ')}${rest.length > 4 ? ' …' : ''}` }] : []),
    ]),
    fuss: html`Nach Postleitzahl: Orte mit denselben ersten zwei Ziffern zählen zusammen, benannt nach dem häufigsten Ort; ohne deutsche
      Postleitzahl zählt der Ort. Antippen zeigt die Mitglieder dort – etwa für einen Stammtisch.${rg.ohneAnschrift ? ` ${rg.ohneAnschrift} ohne Anschrift.` : ''}`,
  });
}

/** Berufsfelder als Balken, „Sonstige“ am Ende */
function berufeKarte(bf) {
  const titel = 'Berufe';
  if (!bf.mitFach) {
    return leer('berufe', titel, bf.ohneFach ? 'Aus den Angaben zum Beruf lässt sich kein Berufsfeld ablesen.'
      : 'Im Adressverzeichnis steht bei niemandem ein Beruf (Spalte „Beruf“ oder „Studium“).');
  }
  const top = bf.liste[0];
  const felder = bf.liste.filter((f) => f.id !== 'sonstige').length;
  const fehlt = satz([bf.ohneAngabe ? `${bf.ohneAngabe} ohne Angabe` : '', bf.ohneFach ? `${bf.ohneFach} ohne Fach („Rentner“, „Student“ …)` : '']);
  return karte({
    id: 'berufe',
    titel,
    kennzahl: html`${top.anzahl} <span>${top.label}</span>`,
    unter: `${bf.mitFach} mit Berufsangabe · ${felder} ${felder === 1 ? 'Berufsfeld' : 'Berufsfelder'}`,
    bild: balken(bf.liste.map((f) => ({ name: f.label, wert: f.anzahl, blass: f.id === 'sonstige', href: `#/mitglieder?beruf=${f.id}&liste=1`,
      aria: `${f.label}: ${f.anzahl} – Mitglieder zeigen` }))),
    fuss: html`Berufsfeld aus dem Text der Spalte „Beruf“ geschätzt (Stichwörter wie „Ing.“, „Jurist“, „Lehrer“); Studierende zählen nach ihrem
      Fach. Antippen zeigt die Mitglieder – etwa um Mentoren für ein Studienfach zu finden.${fehlt ? ` ${fehlt}.` : ''}`,
  });
}

/** Die Grafiken aus dem Adressverzeichnis (Verstorbene zählen nicht mit) */
export function bundGrafiken(liste, { statusGruppen = {}, jetzt } = {}) {
  const { personen } = ohneVerstorbene(liste || []);
  const z = bundInZahlen(personen, { statusGruppen, ...(jetzt ? { jetzt } : {}) });
  return html`<div class="bund-grafiken">${nachwuchsKarte(z.nachwuchs, z.bedarf)}${alterKarte(z.alter)}${bedarfKarte(z.bedarf, z.nachwuchs, z.bilanz)}${
    traegerKarte(z.traeger)}${wohnorteKarte(z.regionen)}${berufeKarte(z.berufe)}</div>`;
}

/** Platzhalter, solange das Verzeichnis lädt – gleich hoch, damit nichts springt */
export const grafikenPlatzhalter = () => html`<div class="bund-grafiken">${[1, 2, 3, 4, 5, 6].map(() => html`<div class="card skeleton diagramm-platz"></div>`)}</div>`;
