// Mitglieder: Zahlen nach Status, runde Geburtstage, Bundesjubiläen, Suche – alles aus dem Adressverzeichnis, nur lesen
import { html, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, emptyState, on } from '../ui.js';
import { fehltHinweis } from './teile.js';
import { mitgliederZaehlen, rundeGeburtstage, jubilaeen, alsDatum } from '../vorstand/logik.js';
import { matchesQuery } from '../lib/text.js';
import { fDateNoYear, relDay } from '../lib/dates.js';

const name = (p) => html`${p.nachname || p.name}${p.vorname ? html`<span class="vorname">, ${p.titel ? `${p.titel} ` : ''}${p.vorname}</span>` : ''}`;

export default async function mitglieder(ctx) {
  const { el, app } = ctx;
  setHtml(el, html`${hero('Mitglieder', 'aus dem Adressverzeichnis · nur lesen')}<div data-inhalt>${skeletonList(4)}</div>`);
  if (!app.cfg.adressverzeichnis) {
    setHtml(el.querySelector('[data-inhalt]'), fehltHinweis(app, 'Das Adressverzeichnis'));
    return;
  }
  let personen = [];
  let suche = '';

  const trefferZeichnen = () => {
    const box = el.querySelector('[data-treffer]');
    if (!box) return;
    const treffer = personen
      .filter((p) => matchesQuery(`${p.name} ${p.kneipname} ${p.status} ${p.ort} ${p.beruf}`, suche))
      .sort((a, b) => String(a.nachname).localeCompare(String(b.nachname), 'de') || String(a.vorname).localeCompare(String(b.vorname), 'de'));
    setHtml(box, treffer.length ? html`<div class="card menu-list">${treffer.slice(0, 80).map((p) => html`<div class="person-row">
      <div class="grow"><span class="name">${name(p)}</span><span class="sub">${[p.status, p.ort].filter(Boolean).join(' · ')}</span></div>
      <div class="person-actions">
        ${p.email ? html`<a class="btn btn-ghost btn-icon btn-sm" href="mailto:${p.email}" aria-label="E-Mail an ${p.name}">${icon('mail')}</a>` : ''}
        ${p.mobil || p.telefon ? html`<a class="btn btn-ghost btn-icon btn-sm" href="tel:${String(p.mobil || p.telefon).replace(/[^\d+]/g, '')}" aria-label="${p.name} anrufen">${icon('phone')}</a>` : ''}
      </div></div>`)}</div>
      ${treffer.length > 80 ? html`<p class="small muted">… und ${treffer.length - 80} weitere – bitte die Suche eingrenzen.</p>` : ''}`
      : html`<div class="card">${emptyState('search', 'Niemand gefunden')}</div>`);
  };

  const zeichnen = (liste) => {
    if (!ctx.alive()) return;
    personen = liste || [];
    const z = mitgliederZaehlen(personen, app.cfg.statusGruppen || {});
    const geburtstage = rundeGeburtstage(personen, { tage: 90 });
    const jahr = new Date().getFullYear();
    const jubi = jubilaeen(personen, jahr);
    setHtml(el.querySelector('[data-inhalt]'), html`
      <div class="kpis">
        <div class="card kpi"><span class="kpi-label">Im Verzeichnis</span><span class="kpi-wert">${z.gesamt}</span></div>
        ${z.gruppen.filter((g) => g.anzahl).map((g) => html`<div class="card kpi"><span class="kpi-label">${g.name}</span><span class="kpi-wert">${g.anzahl}</span>
          <span class="kpi-sub">${g.status.filter((s) => s.anzahl).map((s) => `${s.anzahl} ${s.name}`).join(' · ')}</span></div>`)}
        ${z.ohne.length ? html`<div class="card kpi"><span class="kpi-label">Ohne bekannten Status</span><span class="kpi-wert">${z.ohne.length}</span></div>` : ''}
      </div>
      <div class="grid-2">
        <section>
          ${sectionTitle('Runde Geburtstage', null)}
          <p class="small muted" style="margin-top:-.25rem">in den nächsten 90 Tagen</p>
          ${geburtstage.length ? html`<div class="card menu-list">${geburtstage.map((g) => html`<div class="person-row">
            <div class="grow"><span class="name">${name(g.person)}</span><span class="sub">${g.person.status || ''}</span></div>
            <div class="when"><strong>${g.alter}</strong><span class="small muted">${fDateNoYear(alsDatum(g.datum))} · ${relDay(alsDatum(g.datum))}</span></div></div>`)}</div>`
            : html`<div class="card card-pad small muted">Keine runden Geburtstage in den nächsten 90 Tagen.</div>`}
        </section>
        <section>
          ${sectionTitle(`Bundesjubiläen ${jahr}`)}
          <p class="small muted" style="margin-top:-.25rem">Jahre seit der Rezeption</p>
          ${jubi.length ? html`<div class="card menu-list">${jubi.map((j) => html`<div class="person-row">
            <div class="grow"><span class="name">${name(j.person)}</span><span class="sub">rezipiert ${j.rezeption}</span></div>
            <div class="when"><strong>${j.jahre} Jahre</strong></div></div>`)}</div>`
            : html`<div class="card card-pad small muted">Keine Jubiläen in diesem Jahr (oder keine Spalte „Rezeption“ im Verzeichnis).</div>`}
        </section>
      </div>
      ${sectionTitle('Suchen')}
      <div class="search" style="margin-bottom:.75rem">${icon('search')}<input class="input" type="search" data-suche placeholder="Name, Status, Ort …" value="${suche}" aria-label="Im Adressverzeichnis suchen"></div>
      <div data-treffer></div>`);
    trefferZeichnen();
  };

  on(el, 'input', '[data-suche]', (e, input) => { suche = input.value; trefferZeichnen(); });
  on(el, 'click', '[data-action=retry]', () => app.refresh());
  let geladen = false;
  try {
    await app.load('mitglieder', () => app.backend.mitglieder(), (l) => { geladen = true; zeichnen(l); }, { maxAge: 30 * 60_000 });
  } catch (e) {
    if (!geladen) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
  }
}
