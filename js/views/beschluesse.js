// Beschlussbuch: alle Beschlüsse aus den Sitzungen – durchsuchen, nach Jahr und Ergebnis filtern, drucken.
// Die Daten kommen aus „Vorstand-Daten“ (Beschlüsse, Sitzungen, Tagesordnung); die Auswahl rechnet beschlussbuch()
// in js/vorstand/logik.js. Filter gelten nur auf dieser Seite (kein Speichern, keine Rückfrage).
import { html, raw, setHtml, icon, hero, skeletonList, errorBox, emptyState, on } from '../ui.js';
import { datenLaden } from './teile.js';
import { beschlussbuch } from '../vorstand/logik.js';
import { fDateLong } from '../lib/dates.js';

const stimmen = (b) => `${b.ja || 0} ja · ${b.nein || 0} nein · ${b.enthaltung || 0} Enth.`;

/** Wonach gerade gefiltert ist – als Kopf für den Ausdruck */
function filterText(filter) {
  const teile = [filter.jahr || 'alle Jahre'];
  if (filter.ergebnis) teile.push(filter.ergebnis);
  if (filter.suche.trim()) teile.push(`Suche „${filter.suche.trim()}“`);
  return teile.join(' · ');
}

function facettenHtml(bb, filter) {
  const chip = (attr, wert, aktiv, label, zahl) => html`<button type="button" class="chip" ${raw(attr)}="${wert}" aria-pressed="${aktiv}">${label}<span class="count">${zahl}</span></button>`;
  const alleJahre = bb.jahre.reduce((n, j) => n + j.anzahl, 0);
  return html`
    ${bb.jahre.length > 1 ? html`<div class="chips chips-sm" role="group" aria-label="Jahr">
      ${chip('data-jahr', '', !filter.jahr, 'Alle Jahre', alleJahre)}
      ${bb.jahre.map((j) => chip('data-jahr', String(j.jahr), String(j.jahr) === filter.jahr, String(j.jahr), j.anzahl))}
    </div>` : ''}
    <div class="chips chips-sm" role="group" aria-label="Ergebnis">
      ${chip('data-ergebnis', '', !filter.ergebnis, 'Alle', bb.ergebnisse.angenommen + bb.ergebnisse.abgelehnt)}
      ${chip('data-ergebnis', 'angenommen', filter.ergebnis === 'angenommen', 'angenommen', bb.ergebnisse.angenommen)}
      ${chip('data-ergebnis', 'abgelehnt', filter.ergebnis === 'abgelehnt', 'abgelehnt', bb.ergebnisse.abgelehnt)}
    </div>`;
}

function listeHtml(bb, filter) {
  if (!bb.gesamt) {
    return html`<div class="card">${emptyState('gavel', 'Noch keine Beschlüsse', 'Beschlüsse kommen aus dem Protokoll der Sitzungen.')}</div>`;
  }
  if (!bb.anzahl) {
    return html`<div class="card">${emptyState('search', 'Nichts gefunden', 'Andere Suchwörter oder ein anderes Jahr probieren.',
      html`<button type="button" class="btn btn-sm" data-action="zuruecksetzen">${icon('x', 'icon-sm')}Filter zurücksetzen</button>`)}</div>`;
  }
  return html`
    <p class="bb-druckkopf">Beschlussbuch · ${filterText(filter)}</p>
    <p class="small muted bb-anzahl" aria-live="polite">${bb.anzahl === 1 ? '1 Beschluss' : `${bb.anzahl} Beschlüsse`}</p>
    <div class="stack">${bb.gruppen.map((g) => html`
      <section class="card bb-sitzung">
        <a class="bb-kopf" href="#/sitzung/${g.sitzung.id}">
          <span class="grow"><strong>${g.sitzung.titel}</strong><span class="small muted">${g.beschluesse[0].datum ? fDateLong(g.beschluesse[0].datum) : 'ohne Datum'}</span></span>
          ${icon('chevronRight', 'chev')}
        </a>
        <ul class="bb-liste">${g.beschluesse.map((b) => html`
          <li class="bb-eintrag">
            <span class="badge ${b.abgelehnt ? 'badge-red' : 'badge-green'}">${b.abgelehnt ? 'abgelehnt' : 'angenommen'}</span>
            <p class="bb-text">${b.text}</p>
            <p class="small muted bb-info">${b.top ? `TOP ${b.topNr || '–'}: ${b.top.titel} · ` : ''}${stimmen(b)}</p>
          </li>`)}
        </ul>
      </section>`)}
    </div>`;
}

export default async function beschluesse(ctx) {
  const { el, app } = ctx;
  const filter = { suche: '', jahr: '', ergebnis: '' };
  let daten = null;
  setHtml(el, html`
    ${hero('Beschlussbuch', 'Alle Beschlüsse aus den Sitzungen', html`<button class="btn" data-action="drucken">${icon('printer', 'icon-sm')}Drucken</button>`)}
    <div class="bb-filter">
      <input class="input" type="search" name="suche" placeholder="Suchen, z. B. Heizung" aria-label="Beschlüsse durchsuchen" autocomplete="off" enterkeyhint="search">
      <div data-facetten></div>
    </div>
    <div data-liste>${skeletonList(3)}</div>`);

  const zeichnen = () => {
    if (!ctx.alive() || !daten) return;
    const bb = beschlussbuch(daten, filter);
    setHtml(el.querySelector('[data-facetten]'), bb.gesamt ? facettenHtml(bb, filter) : '');
    setHtml(el.querySelector('[data-liste]'), listeHtml(bb, filter));
  };

  on(el, 'input', '[name=suche]', (e, feld) => { filter.suche = feld.value; zeichnen(); });
  on(el, 'click', '[data-jahr]', (e, b) => { filter.jahr = b.dataset.jahr; zeichnen(); });
  on(el, 'click', '[data-ergebnis]', (e, b) => { filter.ergebnis = b.dataset.ergebnis; zeichnen(); });
  on(el, 'click', '[data-action=zuruecksetzen]', () => {
    Object.assign(filter, { suche: '', jahr: '', ergebnis: '' });
    el.querySelector('[name=suche]').value = '';
    zeichnen();
  });
  on(el, 'click', '[data-action=drucken]', () => window.print());
  on(el, 'click', '[data-action=retry]', () => app.refresh());

  try {
    await datenLaden(app, (d) => { daten = d; zeichnen(); });
  } catch (e) {
    if (!daten) setHtml(el.querySelector('[data-liste]'), errorBox(e));
  }
}
