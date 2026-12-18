// Diagramme aus HTML und CSS (V20–V22) – ohne Bibliothek, für das Cockpit („Bund in Zahlen“) und die Finanzen.
// Säulen: schmal, eine oder zwei Reihen nebeneinander, ruhiges Raster, beschriftete Achsen, Bezugslinien gestrichelt mit
// Namen und Zahl; der Wert einer Säule erscheint beim Antippen oder Zeigen, für Bildschirmleser zählt die Tabelle
// („Zahlen“) unter jeder Grafik. Balken: waagerecht für Kategorien (Wohnregionen, Berufsfelder), Name und Zahl als Text,
// auf Wunsch je Zeile ein Link. Farben: Reihe 1 `--diagramm`, Reihe 2 `--diagramm-2` (hell und dunkel geprüft).
import { html, on } from '../ui.js';

export const fmt = (x, stellen = 1) => (x == null ? '–' : Number(x).toLocaleString('de-DE', { maximumFractionDigits: stellen }));
export const prozent = (anteil) => `${(100 * Math.min(1, Math.max(0, anteil))).toFixed(2)}%`;

/**
 * Glatte Skala mit höchstens vier Abschnitten: Schritte 1, 2, 2,5 oder 5 mal einer Zehnerpotenz (also auch 25.000);
 * `ganz` für Anzahlen – dann nie kleiner als 1.
 */
export function skala(max, { ganz = false } = {}) {
  const roh = Math.max(max, ganz ? 1 : Number.EPSILON) / 4;
  const p = 10 ** Math.floor(Math.log10(roh));
  let schritt = [1, 2, 2.5, 5, 10].map((f) => f * p).find((s) => s >= roh - 1e-9);
  if (ganz) schritt = Math.max(1, Math.ceil(schritt));
  const oben = Math.max(schritt, Math.ceil(max / schritt - 1e-9) * schritt);
  const n = Math.round(oben / schritt);
  return { oben, ticks: Array.from({ length: n + 1 }, (_, i) => Number((i * schritt).toPrecision(12))) };
}

/**
 * Säulendiagramm. `werte` [{ wert, tip, blass }] – oder je Säule mehrere Reihen nebeneinander: [{ teile: [w1, w2], tip }];
 * waagerechte Bezugslinien `linien` [{ wert, text }], senkrechte `marken` [{ pos 0…1, text }], Beschriftungen der Achse
 * `achse` [{ pos 0…1, text }], die Achsentitel `titelY` (über der senkrechten Achse: was gezählt wird) und `titelX`
 * (unter der waagerechten) und für zwei Reihen deren Namen `reihen` (Legende).
 */
export function saeulen({ werte, linien = [], marken = [], achse = [], titelX = '', titelY = '', reihen = [], ganz = false }) {
  const teile = (w) => w.teile || [w.wert];
  const { oben, ticks } = skala(Math.max(0, ...werte.flatMap(teile), ...linien.map((l) => l.wert)) || 1, { ganz });
  const tickText = ticks.map((t) => fmt(t, 2));
  // liegen zwei Linien dicht beieinander, steht der Name der unteren links statt rechts
  const sortiert = [...linien].sort((a, b) => b.wert - a.wert).map((l, i, alle) => ({ ...l, links: i > 0 && (alle[i - 1].wert - l.wert) / oben < 0.16 }));
  // die Spalte der Zahlen an der Achse so breit wie die längste („100.000“)
  const breite = `${(Math.max(...tickText.map((t) => t.length)) * 0.4 + 0.625).toFixed(2)}rem`;
  return html`<div class="diagramm-bild" aria-hidden="true" style="--ticks:${breite}">
    ${titelY ? html`<div class="diagramm-titel-y">${titelY}</div>` : ''}
    ${reihen.length > 1 ? html`<div class="diagramm-legende">${reihen.map((r, i) => html`<span><i class="reihe-${i + 1}"></i>${r}</span>`)}</div>` : ''}
    ${marken.length ? html`<div class="diagramm-marken">${marken.map((m) => html`<div class="diagramm-marke-text"><span style="${
      m.pos > 0.5 ? `right:${prozent(1 - m.pos)}` : `left:${prozent(m.pos)}`}">${m.text}</span></div>`)}</div>` : ''}
    <div class="diagramm-ticks">${ticks.map((t, i) => html`<span style="bottom:${prozent(t / oben)}">${tickText[i]}</span>`)}</div>
    <div class="diagramm-plot">
      ${ticks.map((t) => html`<i class="diagramm-raster" style="bottom:${prozent(t / oben)}"></i>`)}
      <div class="diagramm-saeulen" style="--n:${werte.length}">${werte.map((w) => html`<span class="saeule-feld${w.teile ? ' gruppe' : ''}" data-tip="${w.tip}">${
        teile(w).map((t, i) => html`<span class="saeule reihe-${i + 1}${w.blass ? ' blass' : ''}" style="height:${prozent((t || 0) / oben)}"></span>`)}</span>`)}</div>
      ${sortiert.map((l) => html`<div class="diagramm-bezug${l.links ? ' links' : ''}" style="bottom:${prozent(l.wert / oben)}"><span>${l.text}</span></div>`)}
      ${marken.map((m) => html`<div class="diagramm-marke" style="left:${prozent(m.pos)}"></div>`)}
      <span class="diagramm-tip" hidden></span>
    </div>
    <div class="diagramm-achse">${achse.map((a) => html`<span style="left:${prozent(a.pos)}">${a.text}</span>`)}</div>
    ${titelX ? html`<div class="diagramm-titel-x">${titelX}</div>` : ''}
  </div>`;
}

/** Tabelle unter einer Grafik zum Aufklappen, auch für Bildschirmleser; Zahlen brechen nie um, Kopf und erste Spalte schon. `hinweis` steht über der Tabelle (etwa die Einheit) */
export const zahlenTabelle = (kopf, zeilen, { hinweis = '' } = {}) => html`<details class="diagramm-zahlen"><summary>Zahlen</summary>
  <table>${hinweis ? html`<caption>${hinweis}</caption>` : ''}<thead><tr>${kopf.map((k) => html`<th scope="col">${k}</th>`)}</tr></thead>
    <tbody>${zeilen.map((z) => html`<tr>${z.map((c, i) => (i ? html`<td>${c}</td>` : html`<th scope="row">${c}</th>`))}</tr>`)}</tbody></table>
</details>`;

/**
 * Waagerechte Balken für Kategorien (V22): je Zeile der Name (darunter klein `unter`), Balken und Zahl; `blass` für Sammelzeilen
 * wie „Sonstige“; mit `href` ist die ganze Zeile ein Link (etwa zur gefilterten Mitgliederliste), `aria` ist dann ihr Name,
 * `aktiv` die gewählte Zeile. `text` statt der Zahl (etwa ein Betrag in Euro), `farbe` 'aus' für die zweite Reihe (V26).
 * Namen und Zahlen stehen als Text da – die Zeilen sind zugleich die Tabelle der Grafik.
 */
export function balken(zeilen) {
  const max = Math.max(1, ...zeilen.map((z) => z.wert));
  return html`<ul class="balken balken-liste">${zeilen.map((z) => {
    const inhalt = html`<span class="balken-name">${z.name}${z.unter ? html`<span class="balken-unter">${z.unter}</span>` : ''}</span>
      <span class="balken-spur" aria-hidden="true"><i class="${z.blass ? 'blass' : z.farbe === 'aus' ? 'aus' : 'ein'}" style="width:${prozent(Math.max(0, z.wert) / max)}"></i></span>
      <span class="balken-wert balken-anzahl">${z.text ?? fmt(z.wert, 0)}</span>`;
    return html`<li>${z.href ? html`<a class="balken-zeile balken-link${z.aktiv ? ' aktiv' : ''}" href="${z.href}" aria-label="${z.aria || z.name}" aria-current="${z.aktiv ? 'true' : 'false'}">${inhalt}</a>`
      : html`<div class="balken-zeile">${inhalt}</div>`}</li>`;
  })}</ul>`;
}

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
