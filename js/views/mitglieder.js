// Mitglieder: Zahlen nach Status, runde Geburtstage, Bundesjubiläen, Suche – alles aus dem Adressverzeichnis, nur lesen.
// Ein Tipp auf eine Person zeigt alle ihre Angaben (V19); Bank- und Beitragsdaten liest die App gar nicht erst (V6).
import { html, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, emptyState, on, openModal, avatar, copyText } from '../ui.js';
import { fehltHinweis } from './teile.js';
import { mitgliederZaehlen, rundeGeburtstage, jubilaeen, alsDatum, geburtstagInfo, bundesjahre } from '../vorstand/logik.js';
import { matchesQuery } from '../lib/text.js';
import { fDateNoYear, fDateShort, fDayMonth, relDay } from '../lib/dates.js';

const name = (p) => html`${p.nachname || p.name}${p.vorname ? html`<span class="vorname">, ${p.titel ? `${p.titel} ` : ''}${p.vorname}</span>` : ''}`;
const vollerName = (p) => [p.titel, p.vorname, p.nachname].filter(Boolean).join(' ') || p.name || 'Ohne Namen';
const vulgo = (p) => (p.kneipname ? `v/o ${p.kneipname}` : '');
const ziffern = (s) => String(s || '').replace(/[^\d+]/g, '');
const plzOrt = (p) => [p.plz, p.ort].filter(Boolean).join(' ');
const anschrift = (p) => [p.strasse, plzOrt(p)].filter(Boolean);

/** Karten-App: auf Apple-Geräten Apple Karten, sonst Google Maps */
const kartenLink = (adresse) => `${/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
  ? 'https://maps.apple.com/?q=' : 'https://www.google.com/maps/search/?api=1&query='}${encodeURIComponent(adresse)}`;

/** Alles, wonach man suchen kann – auch Telefonnummern ohne Leerzeichen */
const suchtext = (p) => [p.name, p.kneipname, p.status, p.strasse, p.plz, p.ort, p.email, p.telefon, p.mobil, ziffern(p.telefon), ziffern(p.mobil),
  p.beruf, p.rezeption, ...(p.weitere || []).map((w) => w.wert)].join(' ');

/** Eine Zeile mit allen Angaben öffnen; Mail und Anruf direkt daneben */
const personZeile = (p, sub, rechts = '') => html`<div class="person-row">
  <button type="button" class="grow person-open" data-person="${p.id}" aria-label="Alle Angaben zu ${vollerName(p)}">
    <span class="name">${name(p)}</span><span class="sub">${sub}</span></button>
  ${rechts}</div>`;

function angabe(feld, wert) {
  return wert ? html`<div><dt>${feld}</dt><dd>${wert}</dd></div>` : '';
}

function gruppe(titel, inhalt) {
  const teile = inhalt.filter(Boolean);
  return teile.length ? html`<section class="mitglied-gruppe"><h3>${titel}</h3><dl class="angaben">${teile}</dl></section>` : '';
}

/** Alle Angaben zu einer Person in einem Fenster */
export function mitgliedFenster(p) {
  const g = geburtstagInfo(p.geburtstag);
  const jahre = bundesjahre(p.rezeption);
  const adresse = anschrift(p);
  const nummer = p.mobil || p.telefon;
  const geburtstag = g && html`${g.mitJahr ? fDateShort(g.datum) : fDayMonth(g.datum)}${g.alter != null ? ` · ${g.alter} Jahre` : ''}<span class="angabe-zusatz">${
    g.inTagen === 0 ? 'hat heute Geburtstag'
      : `nächster Geburtstag ${relDay(g.naechster)}${g.inTagen > 2 ? ` (${fDateNoYear(g.naechster)})` : ''}${g.wird ? `, wird ${g.wird}` : ''}`}</span>`;
  const body = html`
    <div class="mitglied-kopf">
      ${avatar({ name: vollerName(p) }, 56)}
      <div class="grow">
        ${vulgo(p) ? html`<p class="mitglied-vulgo">${vulgo(p)}</p>` : ''}
        <p>${[p.status, p.ort].filter(Boolean).join(' · ') || 'Ohne Status'}</p>
      </div>
    </div>
    <div class="mitglied-aktionen">
      ${nummer ? html`<a class="btn btn-sm" href="tel:${ziffern(nummer)}">${icon('phone', 'icon-sm')}Anrufen</a>` : ''}
      ${p.email ? html`<a class="btn btn-sm" href="mailto:${p.email}">${icon('mail', 'icon-sm')}E-Mail</a>` : ''}
      ${adresse.length ? html`<a class="btn btn-sm" href="${kartenLink(adresse.join(', '))}" target="_blank" rel="noopener">${icon('pin', 'icon-sm')}Karte</a>
        <button type="button" class="btn btn-sm" data-action="anschrift-kopieren">${icon('copy', 'icon-sm')}Anschrift kopieren</button>` : ''}
    </div>
    ${gruppe('Kontakt', [
      angabe('Mobil', p.mobil && html`<a href="tel:${ziffern(p.mobil)}">${p.mobil}</a>`),
      angabe('Telefon', p.telefon && html`<a href="tel:${ziffern(p.telefon)}">${p.telefon}</a>`),
      angabe('E-Mail', p.email && html`<a href="mailto:${p.email}">${p.email}</a>`),
      angabe('Anschrift', adresse.length && adresse.join('\n')),
    ])}
    ${gruppe('Persönliches', [
      angabe('Geburtstag', geburtstag),
      angabe('Rezeption', p.rezeption && html`${p.rezeption}${jahre != null ? html`<span class="angabe-zusatz">${jahre === 1 ? 'seit einem Jahr' : `seit ${jahre} Jahren`} im Bund</span>` : ''}`),
      angabe('Status', p.status),
      angabe('Kneipname', p.kneipname),
      angabe('Beruf / Studium', p.beruf),
    ])}
    ${gruppe('Weitere Angaben', (p.weitere || []).map((w) => angabe(w.feld, w.wert)))}
    <p class="small muted mitglied-quelle">Aus dem Adressverzeichnis – Änderungen trägt der Schriftwart dort ein.</p>`;
  return openModal({
    title: vollerName(p),
    body,
    autofokus: false,
    onOpen: (el) => on(el, 'click', '[data-action=anschrift-kopieren]', () => copyText([vollerName(p), ...adresse].join('\n'))),
  });
}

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
      .filter((p) => matchesQuery(suchtext(p), suche))
      .sort((a, b) => String(a.nachname).localeCompare(String(b.nachname), 'de') || String(a.vorname).localeCompare(String(b.vorname), 'de'));
    setHtml(box, treffer.length ? html`<div class="card menu-list">${treffer.slice(0, 80).map((p) => personZeile(p,
      [vulgo(p), p.status, p.ort].filter(Boolean).join(' · '),
      html`<div class="person-actions">
        ${p.email ? html`<a class="btn btn-ghost btn-icon btn-sm" href="mailto:${p.email}" aria-label="E-Mail an ${p.name}">${icon('mail')}</a>` : ''}
        ${p.mobil || p.telefon ? html`<a class="btn btn-ghost btn-icon btn-sm" href="tel:${ziffern(p.mobil || p.telefon)}" aria-label="${p.name} anrufen">${icon('phone')}</a>` : ''}
      </div>`))}</div>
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
          ${geburtstage.length ? html`<div class="card menu-list">${geburtstage.map((g) => personZeile(g.person, g.person.status || '',
            html`<div class="when"><strong>${g.alter}</strong><span class="small muted">${fDateNoYear(alsDatum(g.datum))} · ${relDay(alsDatum(g.datum))}</span></div>`))}</div>`
            : html`<div class="card card-pad small muted">Keine runden Geburtstage in den nächsten 90 Tagen.</div>`}
        </section>
        <section>
          ${sectionTitle(`Bundesjubiläen ${jahr}`)}
          <p class="small muted" style="margin-top:-.25rem">Jahre seit der Rezeption</p>
          ${jubi.length ? html`<div class="card menu-list">${jubi.map((j) => personZeile(j.person, `rezipiert ${j.rezeption}`,
            html`<div class="when"><strong>${j.jahre} Jahre</strong></div>`))}</div>`
            : html`<div class="card card-pad small muted">Keine Jubiläen in diesem Jahr (oder keine Spalte „Rezeption“ im Verzeichnis).</div>`}
        </section>
      </div>
      ${sectionTitle('Suchen')}
      <p class="small muted" style="margin-top:-.25rem">Antippen zeigt alle Angaben</p>
      <div class="search" style="margin-bottom:.75rem">${icon('search')}<input class="input" type="search" data-suche placeholder="Name, Ort, Telefon, Beruf …" value="${suche}" aria-label="Im Adressverzeichnis suchen"></div>
      <div data-treffer></div>`);
    trefferZeichnen();
  };

  on(el, 'input', '[data-suche]', (e, input) => { suche = input.value; trefferZeichnen(); });
  on(el, 'click', '[data-person]', (e, b) => {
    const p = personen.find((x) => x.id === b.dataset.person);
    if (p) mitgliedFenster(p);
  });
  on(el, 'click', '[data-action=retry]', () => app.refresh());
  let geladen = false;
  try {
    await app.load('mitglieder', () => app.backend.mitglieder(), (l) => { geladen = true; zeichnen(l); }, { maxAge: 30 * 60_000 });
  } catch (e) {
    if (!geladen) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
  }
}
