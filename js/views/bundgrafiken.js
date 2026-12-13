// Bund in Zahlen (V20): drei Grafiken im Cockpit – Nachwuchs je Jahr, Altersstruktur mit der Lebenserwartung und
// Keilbedarf nach der Sterbetafel. Säulen aus HTML und CSS (keine Bibliothek); Bezugslinien gestrichelt mit Namen und
// Zahl; der Wert einer Säule erscheint beim Antippen oder Zeigen, alle Zahlen stehen außerdem in einer Tabelle („Zahlen“).
// Nur Summen aus dem Adressverzeichnis, keine Namen; Verstorbene zählen nicht mit.
import { html, on } from '../ui.js';
import { ohneVerstorbene } from '../vorstand/logik.js';
import { bundInZahlen } from '../vorstand/bund.js';

const fmt = (x, stellen = 1) => (x == null ? '–' : Number(x).toLocaleString('de-DE', { maximumFractionDigits: stellen }));
const prozent = (anteil) => `${(100 * Math.min(1, Math.max(0, anteil))).toFixed(2)}%`;
const mehrzahl = (n, eins, viele) => `${fmt(n)} ${n === 1 ? eins : viele}`;

/** Glatte Skala für Anzahlen: Schritt 1, 2, 5, 10 … mit höchstens vier Abschnitten */
export function skala(max) {
  const schritt = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => Math.ceil(max / s) <= 4) || Math.ceil(max / 4);
  const oben = Math.max(schritt, Math.ceil(max / schritt) * schritt);
  return { oben, ticks: Array.from({ length: Math.round(oben / schritt) + 1 }, (_, i) => i * schritt) };
}

/**
 * Säulendiagramm. `werte` [{ wert, tip, blass }], waagerechte Bezugslinien `linien` [{ wert, text }], senkrechte `marken`
 * [{ pos 0…1, text }], Beschriftungen der Achse `achse` [{ pos 0…1, text }] und die Achsentitel `titelY` (über der
 * senkrechten Achse: was gezählt wird) und `titelX` (unter der waagerechten). Für Bildschirmleser zählt die Tabelle.
 */
function saeulen({ werte, linien = [], marken = [], achse = [], titelX = '', titelY = '' }) {
  const { oben, ticks } = skala(Math.max(0, ...werte.map((w) => w.wert), ...linien.map((l) => l.wert)) || 1);
  // liegen zwei Linien dicht beieinander, steht der Name der unteren links statt rechts
  const sortiert = [...linien].sort((a, b) => b.wert - a.wert).map((l, i, alle) => ({ ...l, links: i > 0 && (alle[i - 1].wert - l.wert) / oben < 0.16 }));
  return html`<div class="diagramm-bild" aria-hidden="true">
    ${titelY ? html`<div class="diagramm-titel-y">${titelY}</div>` : ''}
    ${marken.length ? html`<div class="diagramm-marken">${marken.map((m) => html`<div class="diagramm-marke-text"><span style="${
      m.pos > 0.5 ? `right:${prozent(1 - m.pos)}` : `left:${prozent(m.pos)}`}">${m.text}</span></div>`)}</div>` : ''}
    <div class="diagramm-ticks">${ticks.map((t) => html`<span style="bottom:${prozent(t / oben)}">${fmt(t)}</span>`)}</div>
    <div class="diagramm-plot">
      ${ticks.map((t) => html`<i class="diagramm-raster" style="bottom:${prozent(t / oben)}"></i>`)}
      <div class="diagramm-saeulen" style="--n:${werte.length}">${werte.map((w) => html`<span class="saeule-feld" data-tip="${w.tip}"><span
        class="saeule${w.blass ? ' blass' : ''}" style="height:${prozent(w.wert / oben)}"></span></span>`)}</div>
      ${sortiert.map((l) => html`<div class="diagramm-bezug${l.links ? ' links' : ''}" style="bottom:${prozent(l.wert / oben)}"><span>${l.text}</span></div>`)}
      ${marken.map((m) => html`<div class="diagramm-marke" style="left:${prozent(m.pos)}"></div>`)}
      <span class="diagramm-tip" hidden></span>
    </div>
    <div class="diagramm-achse">${achse.map((a) => html`<span style="left:${prozent(a.pos)}">${a.text}</span>`)}</div>
    ${titelX ? html`<div class="diagramm-titel-x">${titelX}</div>` : ''}
  </div>`;
}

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
    <details class="diagramm-zahlen"><summary>Zahlen</summary>
      <table><thead><tr>${kopf.map((k) => html`<th scope="col">${k}</th>`)}</tr></thead>
        <tbody>${zeilen.map((z) => html`<tr>${z.map((c, i) => (i ? html`<td>${c}</td>` : html`<th scope="row">${c}</th>`))}</tr>`)}</tbody></table>
    </details>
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

/** Wert einer Säule beim Antippen (noch einmal: weg) und beim Zeigen mit der Maus; einmal je Bereich aufrufen */
export function grafikenBedienen(root) {
  const weg = () => {
    root.querySelectorAll('.saeule-feld.aktiv').forEach((f) => f.classList.remove('aktiv'));
    root.querySelectorAll('.diagramm-tip').forEach((t) => { t.hidden = true; });
  };
  const zeigen = (feld) => {
    const plot = feld.closest('.diagramm-plot');
    const tip = plot?.querySelector('.diagramm-tip');
    if (!tip) return;
    weg();
    feld.classList.add('aktiv');
    tip.textContent = feld.dataset.tip || '';
    tip.hidden = false;
    // mittig über der Säule, aber nie über den Rand der Grafik hinaus
    const p = plot.getBoundingClientRect();
    const f = feld.getBoundingClientRect();
    const halb = tip.offsetWidth / 2;
    tip.style.left = `${Math.max(halb, Math.min(p.width - halb, f.left - p.left + f.width / 2))}px`;
  };
  // mit der Maus zeigt schon das Darüberfahren den Wert – ein Klick nimmt ihn dann nicht wieder weg
  let maus = false;
  root.addEventListener('pointerdown', (e) => { maus = e.pointerType === 'mouse'; });
  on(root, 'click', '.saeule-feld', (e, feld) => (feld.classList.contains('aktiv') && !maus ? weg() : zeigen(feld)));
  root.addEventListener('click', (e) => { if (!e.target.closest?.('.saeule-feld')) weg(); });
  root.addEventListener('pointerover', (e) => {
    const feld = e.pointerType === 'mouse' && e.target.closest?.('.saeule-feld');
    if (feld && root.contains(feld) && !feld.classList.contains('aktiv')) zeigen(feld);
  });
  root.addEventListener('pointerout', (e) => {
    if (e.pointerType === 'mouse' && e.target.closest?.('.diagramm-plot') && !e.relatedTarget?.closest?.('.diagramm-plot')) weg();
  });
}
