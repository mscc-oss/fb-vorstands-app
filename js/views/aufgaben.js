// Aufgaben: wer macht was bis wann – abhaken, bearbeiten, nach Person, Stand und Bereich filtern
import { html, setHtml, icon, hero, skeletonList, errorBox, emptyState, on } from '../ui.js';
import { datenLaden, personenLaden, aufgabeZeile, aufgabenBedienen, aufgabenFenster } from './teile.js';
import { aufgabenSortieren, offen, tageBis } from '../vorstand/logik.js';
import { BEREICHE } from '../vorstand/schema.js';

const FILTER = [
  { id: 'meine', label: 'Meine' },
  { id: 'offen', label: 'Alle offenen' },
  { id: 'erledigt', label: 'Erledigt' },
];

function gruppieren(liste) {
  const g = { ueber: [], woche: [], spaeter: [], ohne: [] };
  for (const a of liste) {
    const t = tageBis(a.faellig);
    if (t === null) g.ohne.push(a);
    else if (t < 0) g.ueber.push(a);
    else if (t <= 7) g.woche.push(a);
    else g.spaeter.push(a);
  }
  return [['Überfällig', g.ueber, 'red'], ['In den nächsten 7 Tagen', g.woche, ''], ['Später', g.spaeter, ''], ['Ohne Datum', g.ohne, '']]
    .filter(([, l]) => l.length);
}

export default async function aufgaben(ctx) {
  const { el, app, query } = ctx;
  const filter = FILTER.some((f) => f.id === query.filter) ? query.filter : 'meine';
  const bereich = BEREICHE.includes(query.bereich) ? query.bereich : '';
  const link = (f, b) => `#/aufgaben?filter=${f}${b ? `&bereich=${encodeURIComponent(b)}` : ''}`;
  setHtml(el, html`
    ${hero('Aufgaben', 'Wer macht was bis wann', html`<button class="btn btn-primary" data-action="neu">${icon('plus', 'icon-sm')}Neue Aufgabe</button>`)}
    <div class="chips" data-filter></div>
    <div class="chips chips-sm">
      <a class="chip" href="${link(filter, '')}" aria-current="${bereich ? 'false' : 'page'}">Alle Bereiche</a>
      ${BEREICHE.map((b) => html`<a class="chip" href="${link(filter, b)}" aria-current="${b === bereich ? 'page' : 'false'}">${b}</a>`)}
    </div>
    <div data-liste>${skeletonList(4)}</div>`);

  let daten = null;
  let personen = [];
  aufgabenBedienen(el, app, () => ({ aufgaben: daten?.Aufgaben || [], personen }));
  on(el, 'click', '[data-action=neu]', () => aufgabenFenster(app, { personen, vorgaben: bereich ? { bereich } : {} }));

  const zeichnen = () => {
    if (!ctx.alive() || !daten) return;
    const alle = daten.Aufgaben.filter((a) => !bereich || a.bereich === bereich);
    const listen = {
      meine: aufgabenSortieren(alle.filter((a) => offen(a) && a.verantwortlich === app.user.email)),
      offen: aufgabenSortieren(alle.filter(offen)),
      erledigt: alle.filter((a) => !offen(a)).sort((a, b) => String(b.geaendert).localeCompare(String(a.geaendert))),
    };
    setHtml(el.querySelector('[data-filter]'), html`${FILTER.map((f) => html`
      <a class="chip" href="${link(f.id, bereich)}" aria-current="${f.id === filter ? 'page' : 'false'}">${f.label}<span class="count">${listen[f.id].length}</span></a>`)}`);
    const liste = listen[filter];
    const box = el.querySelector('[data-liste]');
    if (!liste.length) {
      setHtml(box, html`<div class="card">${emptyState('checkCircle', filter === 'erledigt' ? 'Noch nichts erledigt' : 'Keine offenen Aufgaben',
        filter === 'meine' ? 'Für dich steht gerade nichts an.' : '')}</div>`);
      return;
    }
    if (filter === 'erledigt') {
      setHtml(box, html`<div class="list">${liste.slice(0, 60).map((a) => aufgabeZeile(a, personen))}</div>`);
      return;
    }
    setHtml(box, html`${gruppieren(liste).map(([titel, l, kind]) => html`
      <h2 class="month-label${kind ? ` due-${kind}` : ''}">${titel} <span class="count">${l.length}</span></h2>
      <div class="list">${l.map((a) => aufgabeZeile(a, personen, { zeigeWer: filter !== 'meine' }))}</div>`)}`);
  };

  personenLaden(app, (p) => { personen = p; zeichnen(); }).catch((e) => console.warn('Personen nicht geladen', e));
  try {
    await datenLaden(app, (d) => { daten = d; zeichnen(); });
  } catch (e) {
    if (!daten) setHtml(el.querySelector('[data-liste]'), errorBox(e));
  }
  on(el, 'click', '[data-action=retry]', () => app.refresh());
}
