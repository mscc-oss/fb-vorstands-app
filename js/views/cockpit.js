// Cockpit: der Überblick für den Vorstand – eigene Aufgaben, nächste Sitzung, Fristen, Haus, Kassen, Termine
import { html, setHtml, icon, sectionTitle, skeletonList, errorBox, emptyState, on } from '../ui.js';
import {
  datenLaden, personenLaden, aufgabeZeile, aufgabenBedienen, aufgabeDialog, nameVon, datumBlock, faelligMeta,
} from './teile.js';
import {
  aufgabenSortieren, offen, istUeberfaellig, fristOffen, fristenSortieren, tageBis, sitzungenTeilen, topsVon, belegung,
  kautionenOffen, euro, alsDatum,
} from '../vorstand/logik.js';
import { fTime, fDateNoYear, semesterLabel, addDays } from '../lib/dates.js';

function gruss() {
  const h = new Date().getHours();
  if (h < 11) return 'Guten Morgen';
  if (h < 17) return 'Hallo';
  return 'Guten Abend';
}

const kpi = (href, label, wert, sub = '', kind = '', klein = false) => html`<a class="card kpi" href="${href}">
  <span class="kpi-label">${label}</span><span class="kpi-wert${klein ? ' kpi-wert-klein' : ''}">${wert}</span>${sub ? html`<span class="kpi-sub ${kind ? `due-${kind}` : ''}">${sub}</span>` : ''}</a>`;

export default async function cockpit(ctx) {
  const { el, app } = ctx;
  const me = app.user;
  setHtml(el, html`
    <section class="home-hero">
      <img class="crest" src="assets/wappen.webp" alt="" width="150" height="142">
      <div class="welcome"><h1>${gruss()}, ${me.firstName || me.name}!</h1><p>${app.amt() || 'Vorstand'} · ${semesterLabel()}</p></div>
    </section>
    <div class="kpis" data-kpis>${Array.from({ length: 4 }, () => html`<div class="card kpi skeleton"></div>`)}</div>
    <div class="grid-2">
      <section data-meine>${sectionTitle('Meine Aufgaben')}${skeletonList(3)}</section>
      <section>
        <div data-sitzung>${sectionTitle('Nächste Sitzung')}${skeletonList(1)}</div>
        <div data-fristen></div>
      </section>
    </div>
    <div class="grid-2">
      <section data-haus></section>
      <section data-termine></section>
    </div>`);

  let daten = null;
  let personen = [];
  let finanzen = null;
  aufgabenBedienen(el, app, () => ({ aufgaben: daten?.Aufgaben || [], personen }));
  on(el, 'click', '[data-action=neue-aufgabe]', () => aufgabeDialog(app, { personen }));

  const zeichnen = () => {
    if (!ctx.alive() || !daten) return;
    const { Aufgaben, Sitzungen, Tagesordnung, Vermietungen, Fristen } = daten;
    const meine = aufgabenSortieren(Aufgaben.filter((a) => offen(a) && a.verantwortlich === me.email));
    const ueber = meine.filter((a) => istUeberfaellig(a)).length;
    const { kommend } = sitzungenTeilen(Sitzungen);
    const naechste = kommend[0];
    const fristen = fristenSortieren(Fristen.filter(fristOffen)).filter((f) => (tageBis(f.faellig) ?? 999) <= 30);
    const fristenUeber = fristen.filter((f) => tageBis(f.faellig) < 0).length;
    const zimmer = belegung(Vermietungen.filter((v) => v.art === 'Zimmer'), (app.cfg.objekte || []).filter((o) => /zimmer/i.test(o)));
    const belegt = zimmer.filter((z) => z.aktuell).length;
    const kasse = (v) => finanzen?.verbaende?.find((x) => x.verband === v);

    setHtml(el.querySelector('[data-kpis]'), html`
      ${kpi('#/aufgaben', 'Meine Aufgaben', meine.length, ueber ? `${ueber} überfällig` : 'nichts überfällig', ueber ? 'red' : '')}
      ${kpi(naechste ? `#/sitzung/${naechste.id}` : '#/sitzungen', 'Nächste Sitzung', naechste ? fDateNoYear(alsDatum(naechste.beginn)) : '–',
        naechste ? `${fTime(alsDatum(naechste.beginn))} Uhr · ${topsVon(Tagesordnung, naechste.id).length} TOPs` : 'keine geplant', '', true)}
      ${kpi('#/termine', 'Fristen 30 Tage', fristen.length, fristenUeber ? `${fristenUeber} überfällig` : 'alles im Plan', fristenUeber ? 'red' : '')}
      ${kpi('#/vermietungen', 'Zimmer belegt', zimmer.length ? `${belegt} / ${zimmer.length}` : '–', kautionenOffen(Vermietungen).length ? `${kautionenOffen(Vermietungen).length} Kaution offen` : '', 'gold')}
      ${['AHV', 'HBV'].map((v) => (kasse(v) ? kpi('#/finanzen', `Kasse ${v}`, euro(kasse(v).kontostand, { rund: true }),
        kasse(v).offeneBeitraege ? `${kasse(v).offeneBeitraege} Beiträge offen` : '') : ''))}`);

    setHtml(el.querySelector('[data-meine]'), html`
      ${sectionTitle('Meine Aufgaben', { href: '#/aufgaben', label: 'Alle Aufgaben' })}
      ${meine.length ? html`<div class="list">${meine.slice(0, 6).map((a) => aufgabeZeile(a, personen, { zeigeWer: false }))}</div>
        ${meine.length > 6 ? html`<p class="small muted" style="margin-top:.5rem">… und ${meine.length - 6} weitere</p>` : ''}`
        : html`<div class="card">${emptyState('checkCircle', 'Alles erledigt', 'Für dich steht gerade nichts an.')}</div>`}
      <p style="margin-top:.75rem"><button class="btn btn-sm" data-action="neue-aufgabe">${icon('plus', 'icon-sm')}Neue Aufgabe</button></p>`);

    setHtml(el.querySelector('[data-sitzung]'), html`
      ${sectionTitle('Nächste Sitzung', { href: '#/sitzungen', label: 'Alle Sitzungen' })}
      ${naechste ? html`<a class="card event" href="#/sitzung/${naechste.id}">
        ${datumBlock(naechste.beginn)}
        <div class="grow">
          <h3>${naechste.titel}</h3>
          <div class="meta"><span>${icon('clock')}${fTime(alsDatum(naechste.beginn))} Uhr</span>${naechste.ort ? html`<span>${icon('pin')}${naechste.ort}</span>` : ''}</div>
          <div class="meta" style="margin-top:.375rem"><span>${icon('list')}${topsVon(Tagesordnung, naechste.id).length} Punkte auf der Tagesordnung</span></div>
        </div></a>`
        : html`<div class="card">${emptyState('clipboard', 'Keine Sitzung geplant', '', html`<a class="btn btn-sm" href="#/sitzungen">Sitzung planen</a>`)}</div>`}`);

    setHtml(el.querySelector('[data-fristen]'), html`
      ${sectionTitle('Fristen', { href: '#/termine', label: 'Alle Fristen' })}
      ${fristen.length ? html`<div class="card menu-list">${fristen.slice(0, 5).map((f) => html`<a class="frist-row" href="#/termine">
        <span class="grow"><span class="name">${f.titel}</span><span class="meta">${faelligMeta(f.faellig)}${f.verantwortlich ? html`<span>${icon('user')}${nameVon(f.verantwortlich, personen)}</span>` : ''}</span></span>
      </a>`)}</div>` : html`<div class="card card-pad small muted">In den nächsten 30 Tagen ist keine Frist fällig.</div>`}`);

    const veranstaltungen = Vermietungen.filter((v) => v.art === 'Veranstaltung' && v.status !== 'beendet' && (tageBis(v.von) ?? -1) >= 0)
      .sort((a, b) => alsDatum(a.von) - alsDatum(b.von));
    const kautionen = kautionenOffen(Vermietungen);
    setHtml(el.querySelector('[data-haus]'), html`
      ${sectionTitle('Haus', { href: '#/vermietungen', label: 'Vermietungen' })}
      <div class="card card-pad stack">
        ${zimmer.length ? html`<div class="belegung-mini">${zimmer.map((z) => html`<span class="room-dot ${z.aktuell ? 'belegt' : 'frei'}" title="${z.objekt}: ${z.aktuell ? z.aktuell.mieter : 'frei'}">${z.objekt.replace(/^Zimmer\s*/i, '')}</span>`)}</div>
          <p class="small muted" style="margin:0">${belegt} von ${zimmer.length} Zimmern belegt${zimmer.find((z) => !z.aktuell && z.naechste) ? ' · Einzug geplant' : ''}</p>` : ''}
        ${veranstaltungen[0] ? html`<p style="margin:0">${icon('calendar', 'icon-sm')} <strong>${veranstaltungen[0].objekt}:</strong> ${veranstaltungen[0].mieter} · ${fDateNoYear(alsDatum(veranstaltungen[0].von))}
          ${veranstaltungen[0].status === 'Anfrage' ? html`<span class="badge badge-gold">Anfrage</span>` : ''}</p>` : ''}
        ${kautionen.length ? html`<p style="margin:0" class="due-gold">${icon('euro', 'icon-sm')} Kaution noch nicht zurückgezahlt: ${kautionen.map((k) => `${k.objekt} (${k.mieter})`).join(', ')}</p>` : ''}
      </div>`);
  };

  const termineZeichnen = (termine) => {
    if (!ctx.alive()) return;
    const zwei = termine.filter((t) => t.beginn < addDays(new Date(), 15)).slice(0, 6);
    setHtml(el.querySelector('[data-termine]'), html`
      ${sectionTitle('Termine der nächsten zwei Wochen', { href: '#/termine', label: 'Alle Termine' })}
      ${zwei.length ? html`<div class="card menu-list">${zwei.map((t) => html`<div class="termin-row">
        ${datumBlock(t.beginn)}
        <div class="grow"><span class="name">${t.titel}</span>
          <span class="meta"><span>${icon('clock')}${t.ganztags ? 'ganztägig' : `${fTime(t.beginn)} Uhr`}</span>${t.ort ? html`<span>${icon('pin')}${t.ort}</span>` : ''}
          <span class="badge ${t.quelle === 'vorstand' ? 'badge-black' : 'badge-outline'}">${t.quelle === 'vorstand' ? 'Vorstand' : 'Verbindung'}</span></span>
        </div></div>`)}</div>` : html`<div class="card card-pad small muted">Keine Termine in den nächsten zwei Wochen.</div>`}`);
  };

  personenLaden(app, (p) => { personen = p; zeichnen(); }).catch((e) => console.warn('Personen nicht geladen', e));
  app.load('finanzen', () => app.backend.finanzen(), (f) => { finanzen = f; zeichnen(); }, { maxAge: 10 * 60_000 })
    .catch((e) => console.warn('Finanzen nicht geladen', e));
  app.load('termine-14', () => app.backend.termine({ bis: addDays(new Date(), 15) }), termineZeichnen, { maxAge: 5 * 60_000 })
    .catch((e) => {
      if (ctx.alive()) setHtml(el.querySelector('[data-termine]'), html`${sectionTitle('Termine')}${errorBox(e, { retry: false })}`);
    });
  try {
    await datenLaden(app, (d) => { daten = d; zeichnen(); });
  } catch (e) {
    if (!daten && ctx.alive()) setHtml(el.querySelector('[data-kpis]'), errorBox(e));
  }
  on(el, 'click', '[data-action=retry]', () => app.refresh());
  on(el, 'click', '[data-action=relogin]', () => app.relogin());
}
