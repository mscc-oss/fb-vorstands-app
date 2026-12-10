// Finanzen: Kassenstände, Einnahmen und Ausgaben von AHV und HBV – nur Summen aus der Finanzübersicht (V6)
import { html, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, emptyState, on } from '../ui.js';
import { fehltHinweis } from './teile.js';
import { euro, alsDatum } from '../vorstand/logik.js';
import { kategorienVon, jahreVon } from '../vorstand/finanzen.js';
import { fDate } from '../lib/dates.js';

export default async function finanzen(ctx) {
  const { el, app, query } = ctx;
  setHtml(el, html`${hero('Finanzen', 'Summen aus den Kassenbüchern · nur lesen')}<div data-inhalt>${skeletonList(2, 'sk-card')}</div>`);
  if (!app.cfg.finanzuebersicht) {
    setHtml(el.querySelector('[data-inhalt]'), html`${fehltHinweis(app, 'Die Finanzübersicht')}
      <p class="small muted" style="margin-top:1rem">Die Übersicht füllt ein kleines Skript in den Kassenbüchern (apps-script/Finanzuebersicht.gs): täglich Kontostand,
      Summen je Kategorie und die Zahl offener Beiträge – ohne Einzelbuchungen und Namen.</p>`);
    return;
  }

  const zeichnen = (f) => {
    if (!ctx.alive()) return;
    const box = el.querySelector('[data-inhalt]');
    if (!f || !f.verbaende.length) {
      setHtml(box, html`<div class="card">${emptyState('euro', 'Noch keine Zahlen', 'Die Finanzübersicht ist leer – läuft das Skript in den Kassenbüchern schon?')}</div>`);
      return;
    }
    const jahre = jahreVon(f);
    const jahr = jahre.includes(Number(query.jahr)) ? Number(query.jahr) : jahre[0];
    setHtml(box, html`
      <div class="grid-2">${f.verbaende.map((v) => {
        const saldo = v.einnahmenJahr - v.ausgabenJahr;
        const kassenbuch = app.cfg.finanzen?.[v.verband.toLowerCase()]?.kassenbuch;
        return html`<section class="card card-pad kasse">
          <div class="row between wrap"><h2 class="card-title">${v.verband}</h2>${v.stand ? html`<span class="small muted">Stand ${alsDatum(v.stand) ? fDate(alsDatum(v.stand)) : v.stand}</span>` : ''}</div>
          <p class="kasse-stand tabular">${euro(v.kontostand)}</p>
          <p class="small muted" style="margin-top:-.5rem">Kontostand</p>
          <dl class="kasse-zahlen">
            <div><dt>Einnahmen ${new Date().getFullYear()}</dt><dd class="tabular">${euro(v.einnahmenJahr)}</dd></div>
            <div><dt>Ausgaben ${new Date().getFullYear()}</dt><dd class="tabular">${euro(v.ausgabenJahr)}</dd></div>
            <div><dt>Saldo</dt><dd class="tabular ${saldo < 0 ? 'due-red' : ''}">${euro(saldo)}</dd></div>
            <div><dt>Offene Beiträge</dt><dd class="tabular ${v.offeneBeitraege ? 'due-gold' : ''}">${v.offeneBeitraege}${v.offenerBetrag ? ` · ${euro(v.offenerBetrag)}` : ''}</dd></div>
          </dl>
          ${kassenbuch ? html`<p style="margin:.75rem 0 0"><a class="small" href="https://docs.google.com/spreadsheets/d/${kassenbuch}/edit" target="_blank" rel="noopener">${icon('external', 'icon-sm')} Kassenbuch öffnen</a>
            <span class="tiny muted">– nur mit Freigabe (Kassenwart, Vorsitz)</span></p>` : ''}
        </section>`;
      })}</div>
      ${jahre.length ? html`
        ${sectionTitle('Nach Kategorien')}
        <div class="chips">${jahre.map((j) => html`<a class="chip" href="#/finanzen?jahr=${j}" aria-current="${j === jahr ? 'page' : 'false'}">${j}</a>`)}</div>
        <div class="grid-2">${f.verbaende.map((v) => {
          const kat = kategorienVon(f, v.verband, jahr);
          const max = Math.max(1, ...kat.map((k) => Math.max(k.einnahmen, k.ausgaben)));
          const summeE = kat.reduce((n, k) => n + k.einnahmen, 0);
          const summeA = kat.reduce((n, k) => n + k.ausgaben, 0);
          return html`<section class="card card-pad">
            <h3 class="card-title">${v.verband} ${jahr}</h3>
            ${kat.length ? html`<div class="balken">${kat.map((k) => html`<div class="balken-zeile">
              <span class="balken-name">${k.kategorie}</span>
              ${k.einnahmen ? html`<span class="balken-spur"><i class="ein" style="width:${(100 * k.einnahmen / max).toFixed(1)}%"></i></span><span class="balken-wert tabular">+${euro(k.einnahmen, { rund: true })}</span>` : ''}
              ${k.ausgaben ? html`<span class="balken-spur"><i class="aus" style="width:${(100 * k.ausgaben / max).toFixed(1)}%"></i></span><span class="balken-wert tabular">−${euro(k.ausgaben, { rund: true })}</span>` : ''}
            </div>`)}</div>
            <p class="small" style="margin:.75rem 0 0"><span class="legende ein"></span>Einnahmen ${euro(summeE, { rund: true })} · <span class="legende aus"></span>Ausgaben ${euro(summeA, { rund: true })}</p>`
              : html`<p class="small muted">Für ${jahr} gibt es keine Zahlen.</p>`}
          </section>`;
        })}</div>` : ''}
      <p class="small muted" style="margin-top:1.25rem">${icon('shield', 'icon-sm')} Die App zeigt nur Summen. Einzelbuchungen und Beitragsstände einzelner Personen bleiben im Kassenbuch.</p>`);
  };

  on(el, 'click', '[data-action=retry]', () => app.refresh());
  let geladen = false;
  try {
    await app.load('finanzen', () => app.backend.finanzen(), (f) => { geladen = true; zeichnen(f); }, { maxAge: 10 * 60_000 });
  } catch (e) {
    if (!geladen) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
  }
}
