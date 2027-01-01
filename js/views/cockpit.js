// Cockpit: der Überblick für den Vorstand – eigene Aufgaben, nächste Sitzung, Fristen, Haus, Kassen, Termine und darunter
// „Bund in Zahlen“: Nachwuchs, Altersstruktur und Keilbedarf als Grafiken (V20, erst geladen, wenn das Verzeichnis da ist)
import { html, setHtml, icon, sectionTitle, skeletonList, errorBox, emptyState, on, showError } from '../ui.js';
import {
  datenLaden, personenLaden, aufgabeZeile, aufgabenBedienen, aufgabenFenster, nameVon, datumBlock, faelligMeta, fehltBlattHinweis,
  punktFormular, punkteEinreichenBedienen, punktFokusSetzen, FINANZEN_SCHLUESSEL,
} from './teile.js';
import {
  aufgabenSortieren, offen, istUeberfaellig, fristOffen, fristenSortieren, tageBis, sitzungenTeilen, topsVon, euro, alsDatum,
} from '../vorstand/logik.js';
import { zimmerKennzahlen, zimmerSortieren, zimmerStand, GAESTEZIMMER } from '../vorstand/zimmer.js';
import { kassen } from '../vorstand/finanzen.js';
import { fTime, fDateNoYear, fDateShort, semesterLabel, addDays } from '../lib/dates.js';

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
    <div data-hinweis></div>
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
    </div>
    <section class="bund" data-bund></section>`);

  let daten = null;
  let personen = [];
  let finanzen = null;
  aufgabenBedienen(el, app, () => ({ aufgaben: daten?.Aufgaben || [], personen }));
  punkteEinreichenBedienen(el, app, () => daten?.Tagesordnung);
  on(el, 'click', '[data-action=neue-aufgabe]', () => aufgabenFenster(app, { personen }));
  // Sitzungen samt Protokoll-Fenster erst bei Bedarf laden – das Cockpit startet ohne sie (V18)
  on(el, 'click', '[data-action=sitzung-planen]', () => import('./sitzungen.js').then((m) => m.neueSitzung(app, daten)).catch(showError));

  const zeichnen = () => {
    if (!ctx.alive() || !daten) return;
    const { Aufgaben, Sitzungen, Tagesordnung, Zimmer, Fristen } = daten;
    const meine = aufgabenSortieren(Aufgaben.filter((a) => offen(a) && a.verantwortlich === me.email));
    const ueber = meine.filter((a) => istUeberfaellig(a)).length;
    const { kommend } = sitzungenTeilen(Sitzungen);
    const naechste = kommend[0];
    const fristen = fristenSortieren(Fristen.filter(fristOffen)).filter((f) => (tageBis(f.faellig) ?? 999) <= 30);
    const fristenUeber = fristen.filter((f) => tageBis(f.faellig) < 0).length;
    const haus = zimmerKennzahlen(Zimmer);
    setHtml(el.querySelector('[data-hinweis]'), fehltBlattHinweis(app, daten._fehlend, daten._kurz));
    const alleKassen = finanzen && app.finanzen ? kassen(finanzen) : [];
    const kasse = (v) => alleKassen.find((x) => x.verband.toUpperCase() === v && x.kontostand != null);
    const kasseSub = (k) => (k.quelle === 'jahresabschluss' ? `Stand 31.12.${k.jahr}`
      : k.quelle === 'kontoauszug' ? `Stand ${fDateShort(alsDatum(k.stand))} · ${k.auszug?.umsaetze ? 'Umsätze' : 'Kontoauszug'}`
        : k.offeneBeitraege ? `${k.offeneBeitraege} Beiträge offen` : '');

    setHtml(el.querySelector('[data-kpis]'), html`
      ${kpi('#/aufgaben', 'Meine Aufgaben', meine.length, ueber ? `${ueber} überfällig` : 'nichts überfällig', ueber ? 'red' : '')}
      ${kpi(naechste ? `#/sitzung/${naechste.id}` : '#/sitzungen', 'Nächste Sitzung', naechste ? fDateNoYear(alsDatum(naechste.beginn)) : '–',
        naechste ? `${fTime(alsDatum(naechste.beginn))} Uhr · ${topsVon(Tagesordnung, naechste.id).length} TOPs` : 'keine geplant', '', true)}
      ${kpi('#/termine', 'Fristen 30 Tage', fristen.length, fristenUeber ? `${fristenUeber} überfällig` : 'alles im Plan', fristenUeber ? 'red' : '')}
      ${kpi('#/vermietungen', 'Zimmer belegt', haus.gesamt ? `${haus.belegt} / ${haus.gesamt}` : '–',
        haus.ohneNachmieter.length ? `${haus.ohneNachmieter.length} ohne Nachmieter` : haus.frei ? `${haus.frei} frei` : '', haus.ohneNachmieter.length ? 'gold' : '')}
      ${['AHV', 'HBV'].map((v) => (kasse(v) ? kpi('#/finanzen', `Kasse ${v}`, euro(kasse(v).kontostand, { rund: true }), kasseSub(kasse(v))) : ''))}`);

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
        </div></a>
        <div style="margin-top:.5rem">${punktFormular(naechste.id, { platzhalter: 'Punkt für diese Sitzung einreichen …' })}</div>`
        : html`<div class="card">${emptyState('clipboard', 'Keine Sitzung geplant', '', html`<button type="button" class="btn btn-sm" data-action="sitzung-planen">${icon('plus', 'icon-sm')}Sitzung planen</button>`)}</div>`}`);
    punktFokusSetzen(el);

    setHtml(el.querySelector('[data-fristen]'), html`
      ${sectionTitle('Fristen', { href: '#/termine', label: 'Alle Fristen' })}
      ${fristen.length ? html`<div class="card menu-list">${fristen.slice(0, 5).map((f) => html`<a class="frist-row" href="#/termine">
        <span class="grow"><span class="name">${f.titel}</span><span class="meta">${faelligMeta(f.faellig)}${f.verantwortlich ? html`<span>${icon('user')}${nameVon(f.verantwortlich, personen)}</span>` : ''}</span></span>
      </a>`)}</div>` : html`<div class="card card-pad small muted">In den nächsten 30 Tagen ist keine Frist fällig.</div>`}`);

    const zimmer = zimmerSortieren(Zimmer).filter((z) => z.art !== GAESTEZIMMER);
    setHtml(el.querySelector('[data-haus]'), html`
      ${sectionTitle('Haus', { href: '#/vermietungen', label: 'Vermietungen' })}
      <div class="card card-pad stack">
        ${zimmer.length ? html`<div class="belegung-mini">${zimmer.map((z) => {
          const belegt = zimmerStand(z).status === 'belegt';
          return html`<span class="room-dot ${belegt ? 'belegt' : 'frei'}" title="${z.zimmer}: ${belegt ? z.bewohntVon : 'frei'}">${String(z.zimmer).replace(/^Zimmer\s*/i, '')}</span>`;
        })}</div>
          <p class="small muted" style="margin:0">${haus.belegt} von ${haus.gesamt} Zimmern belegt${haus.frei ? ` · ${haus.frei} frei` : ''}</p>`
          : html`<p class="small muted" style="margin:0">Noch keine Zimmer eingetragen.</p>`}
        ${haus.auszuege.slice(0, 3).map((z) => {
          const s = zimmerStand(z);
          return html`<p style="margin:0" class="${s.nachmieter ? '' : 'due-gold'}">${icon('door', 'icon-sm')} <strong>${z.zimmer}:</strong> Auszug ${fDateNoYear(alsDatum(z.mietende))} · ${s.nachmieter ? `Nachmieter ${s.nachmieter}` : 'noch kein Nachmieter'}</p>`;
        })}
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
  // Kassenstände nur für Konten, die die Finanzen öffnen dürfen (V30); ist das noch unbekannt, erst Google fragen
  const kassenLaden = () => app.load(FINANZEN_SCHLUESSEL, () => app.backend.finanzen(), (f) => { finanzen = f; zeichnen(); }, { maxAge: 10 * 60_000 });
  (app.finanzen ? kassenLaden() : app.finanzZugang().then((ja) => (ja && ctx.alive() ? kassenLaden() : null)))
    .catch((e) => console.warn('Finanzen nicht geladen', e));
  app.load('termine-14', () => app.backend.termine({ bis: addDays(new Date(), 15) }), termineZeichnen, { maxAge: 5 * 60_000 })
    .catch((e) => {
      if (ctx.alive()) setHtml(el.querySelector('[data-termine]'), html`${sectionTitle('Termine')}${errorBox(e, { retry: false })}`);
    });
  bundLaden(ctx);
  try {
    await datenLaden(app, (d) => { daten = d; zeichnen(); });
  } catch (e) {
    if (!daten && ctx.alive()) setHtml(el.querySelector('[data-kpis]'), errorBox(e));
  }
  on(el, 'click', '[data-action=retry]', () => app.refresh());
  on(el, 'click', '[data-action=relogin]', () => app.relogin());
}

/** „Bund in Zahlen“: drei Grafiken aus dem Adressverzeichnis – gleicher Zwischenspeicher wie die Mitglieder-Seite */
function bundLaden(ctx) {
  const { el, app } = ctx;
  const box = el.querySelector('[data-bund]');
  if (!box || !app.cfg.adressverzeichnis) return;
  const titel = sectionTitle('Bund in Zahlen', { href: '#/mitglieder', label: 'Mitglieder' });
  let gezeichnet = false;
  let bedient = false;
  import('./bundgrafiken.js').then((g) => {
    if (!gezeichnet && ctx.alive()) setHtml(box, html`${titel}${g.grafikenPlatzhalter()}`);
    return app.load('mitglieder', () => app.backend.mitglieder(), (liste) => {
      if (!ctx.alive()) return;
      setHtml(box, html`${titel}${g.bundGrafiken(liste, { statusGruppen: app.cfg.statusGruppen || {} })}`);
      gezeichnet = true;
      if (!bedient) g.grafikenBedienen(box);
      bedient = true;
    }, { maxAge: 30 * 60_000 });
  }).catch((e) => {
    if (!gezeichnet && ctx.alive()) setHtml(box, html`${titel}${errorBox(e, { retry: false })}`);
  });
}
