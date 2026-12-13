// Mitglieder: Zahlen nach Status, runde Geburtstage, Bundesjubiläen, Verzeichnis mit vorgefertigten Filtern und Suche –
// alles aus dem Adressverzeichnis, nur lesen. Ein Tipp auf eine Person zeigt alle ihre Angaben (V19); Bank- und
// Beitragsdaten liest die App gar nicht erst (V6). Die Filter stehen in der Adresse (#/mitglieder?gruppe=…&auswahl=…), auch
// Wohnregion und Berufsfeld (V22, ?region=…&beruf=…) – dorthin führen die Grafiken im Cockpit; `liste=1` springt zur Liste.
// Verstorbene (Spalte „verstorben“ mit „x“ oder Status wie „verstorben“) erscheinen nirgends; die erste Kachel nennt ihre Zahl.
import { html, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, emptyState, on, openModal, avatar, copyText } from '../ui.js';
import { fehltHinweis } from './teile.js';
import { mitgliederZaehlen, rundeGeburtstage, jubilaeen, alsDatum, geburtstagInfo, bundesjahre, mitgliederFiltern, jahrAus, aktivJahr, ahJahr, ohneVerstorbene } from '../vorstand/logik.js';
import { fDateNoYear, fDateShort, fDayMonth, relDay } from '../lib/dates.js';

const name = (p) => html`${p.nachname || p.name}${p.vorname ? html`<span class="vorname">, ${p.titel ? `${p.titel} ` : ''}${p.vorname}</span>` : ''}`;
const vollerName = (p) => [p.titel, p.vorname, p.nachname].filter(Boolean).join(' ') || p.name || 'Ohne Namen';
const vulgo = (p) => (p.kneipname ? `v/o ${p.kneipname}` : '');
const ziffern = (s) => String(s || '').replace(/[^\d+]/g, '');
const plzOrt = (p) => [p.plz, p.ort].filter(Boolean).join(' ');
// Anschrift in Zeilen: Straße, Zusatz („Zimmer 4“, „c/o …“), PLZ Ort; für die Karte ohne den Zusatz
const anschrift = (p) => [p.strasse, p.zusatz, plzOrt(p)].filter(Boolean);
const kartenAdresse = (p) => [p.strasse, plzOrt(p)].filter(Boolean).join(', ');

/** Karten-App: auf Apple-Geräten Apple Karten, sonst Google Maps */
const kartenLink = (adresse) => `${/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
  ? 'https://maps.apple.com/?q=' : 'https://www.google.com/maps/search/?api=1&query='}${encodeURIComponent(adresse)}`;

/** Eine Zeile mit allen Angaben öffnen; Mail und Anruf direkt daneben. `sub`: eine Zeile oder mehrere */
const personZeile = (p, sub, rechts = '') => html`<div class="person-row">
  <button type="button" class="grow person-open" data-person="${p.id}" aria-label="Alle Angaben zu ${vollerName(p)}">
    <span class="name">${name(p)}</span>${[sub].flat().filter(Boolean).map((z) => html`<span class="sub">${z}</span>`)}</button>
  ${rechts}</div>`;

/** „aktiv 1976 · AH seit 1982“ – Jahre, wie sie im Verzeichnis stehen (aktiv sonst aus der Rezeption) */
function jahreZeile(p) {
  const a = aktivJahr(p);
  const h = jahrAus(p.ahSeit);
  return [a ? `aktiv ${a}` : '', h ? `AH seit ${h}` : ''].filter(Boolean).join(' · ');
}

const chip = (art, wert, aktiv, label, zahl) => html`<button type="button" class="chip" data-chip="${art}" data-wert="${wert}" aria-pressed="${aktiv}">${label}<span class="count">${zahl}</span></button>`;

/** Was zur gewählten Auswahl passt, unter dem Namen: wann der Geburtstag ist, wie lange im Bund */
function zusatz(p, auswahl) {
  if (auswahl === 'geburtstag') {
    const g = geburtstagInfo(p.geburtstag);
    if (!g) return '';
    return `${g.inTagen === 0 ? 'hat heute Geburtstag' : `Geburtstag ${relDay(g.naechster)} (${fDayMonth(g.naechster)})`}${g.wird ? `, wird ${g.wird}` : ''}`;
  }
  if (auswahl === 'jubilaeum') {
    const jahre = bundesjahre(p.rezeption);
    return jahre != null ? `${jahre} Jahre im Bund · rezipiert ${p.rezeption}` : '';
  }
  return '';
}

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
  const ah = ahJahr(p);
  const ahJahre = ah && ah <= new Date().getFullYear() ? new Date().getFullYear() - ah : null;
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
      ${adresse.length ? html`<a class="btn btn-sm" href="${kartenLink(kartenAdresse(p))}" target="_blank" rel="noopener">${icon('pin', 'icon-sm')}Karte</a>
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
      angabe('Aktiv', p.aktiv),
      angabe('AH seit', p.ahSeit && html`${p.ahSeit}${ahJahre != null ? html`<span class="angabe-zusatz">${ahJahre === 0 ? 'seit diesem Jahr' : ahJahre === 1 ? 'seit einem Jahr' : `seit ${ahJahre} Jahren`} Alter Herr</span>` : ''}`),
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
  const { el, app, query } = ctx;
  setHtml(el, html`${hero('Mitglieder', 'aus dem Adressverzeichnis · nur lesen')}<div data-inhalt>${skeletonList(4)}</div>`);
  if (!app.cfg.adressverzeichnis) {
    setHtml(el.querySelector('[data-inhalt]'), fehltHinweis(app, 'Das Adressverzeichnis'));
    return;
  }
  let personen = [];
  let suche = '';
  // vorgefertigte Filter aus der Adresse; Unbekanntes verwirft mitgliederFiltern
  const LEER = { gruppe: '', status: '', auswahl: '', alter: '', aktiv: '', ahseit: '', region: '', beruf: '' };
  let filter = Object.fromEntries(Object.keys(LEER).map((k) => [k, query[k] || '']));
  // welche Reihe aufgeklappt ist (Dekaden für Alter, aktiv, AH seit; Region, Beruf) – nur auf dem Bildschirm; aus dem Cockpit
  // kommend die gewählte Region oder das Berufsfeld, damit man gleich daneben weiterschauen kann
  let offen = query.region ? 'region' : query.beruf ? 'beruf' : '';
  let zurListe = !!query.liste;
  const statusGruppen = app.cfg.statusGruppen || {};

  /** Filter in die Adresse schreiben, ohne die Seite neu aufzubauen (Neuladen und Zurück behalten ihn) */
  const adresseSetzen = () => {
    const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
    const neu = `#/mitglieder${q ? `?${q}` : ''}`;
    if (location.hash !== neu) history.replaceState(history.state, '', neu);
  };

  const MAX = 500;
  const trefferZeichnen = () => {
    const box = el.querySelector('[data-treffer]');
    if (!box) return;
    const r = mitgliederFiltern(personen, { ...filter, suche }, { statusGruppen });
    filter = r.filter;
    adresseSetzen();
    // Die Chip-Reihen behalten beim Neuzeichnen ihre Scrollposition, der gewählte Chip bleibt sichtbar
    const filterBox = el.querySelector('[data-filter]');
    const vorher = Object.fromEntries([...filterBox.querySelectorAll('.chips')].map((c) => [c.getAttribute('aria-label'), c.scrollLeft]));
    setHtml(filterBox, html`
      <div class="chips chips-sm" role="group" aria-label="Gruppe">${r.gruppen.map((g) => chip('gruppe', g.id, g.id === filter.gruppe, g.label, g.anzahl))}</div>
      ${r.status.length ? html`<div class="chips chips-sm" role="group" aria-label="Status">${r.status.map((x) => chip('status', x.id, x.id === filter.status, x.label, x.anzahl))}</div>` : ''}
      <div class="chips chips-sm" role="group" aria-label="Auswahl">${r.auswahl.map((a) => chip('auswahl', a.id, a.id === filter.auswahl, a.label, a.anzahl))}</div>
      ${r.dekaden.length || r.merkmale.length ? html`<div class="chips chips-sm" role="group" aria-label="Weitere Filter">${r.dekaden.map((d) => html`<button type="button" class="chip chip-dekade"
        data-dekaden="${d.id}" aria-expanded="${offen === d.id}" aria-pressed="${!!d.gewaehlt}">${d.gewaehlt ? `${d.label}: ${d.gewaehlt}` : d.label}${icon('chevronDown', 'icon-sm')}</button>`)}${
        r.merkmale.map((m) => html`<button type="button" class="chip chip-dekade" data-merkmal="${m.id}" aria-expanded="${offen === m.id}" aria-pressed="${!!m.gewaehlt}">${
          m.gewaehlt ? `${m.label}: ${m.gewaehlt}` : m.label}${icon('chevronDown', 'icon-sm')}</button>`)}</div>` : ''}
      ${r.dekaden.filter((d) => d.id === offen).map((d) => html`<div class="chips chips-sm" role="group" aria-label="${d.label} nach Dekaden">${d.chips.map((c) => chip(d.id, c.id, c.id === filter[d.id], c.label, c.anzahl))}</div>`)}
      ${r.merkmale.filter((m) => m.id === offen).map((m) => html`<div class="chips chips-sm" role="group" aria-label="${m.reihe}">${m.chips.map((c) => chip(m.id, c.id, c.id === filter[m.id], c.label, c.anzahl))}</div>`)}
      ${app.isAdmin() && r.unbekannt.length ? html`<p class="small muted mitglieder-hinweis">Diese Status gehören zu keiner Gruppe und stehen unter „Sonstige“:
        ${r.unbekannt.map((w) => `„${w.label}“ (${w.anzahl})`).join(', ')}. Wer zu einer Gruppe gehört, kommt in <code>config_vorstand.json</code> unter
        <code>statusGruppen</code> dazu – dann zählt er auch in den Kacheln oben.</p>` : ''}`);
    for (const reihe of filterBox.querySelectorAll('.chips')) {
      reihe.scrollLeft = vorher[reihe.getAttribute('aria-label')] || 0;
      const gewaehlt = reihe.querySelector('[aria-pressed="true"]');
      if (!gewaehlt) continue;
      const a = reihe.getBoundingClientRect();
      const b = gewaehlt.getBoundingClientRect();
      if (b.left < a.left) reihe.scrollLeft -= a.left - b.left + 16;
      else if (b.right > a.right) reihe.scrollLeft += b.right - a.right + 16;
    }
    for (const k of el.querySelectorAll('[data-kpi-gruppe]')) k.setAttribute('aria-pressed', String(k.dataset.kpiGruppe === filter.gruppe && !filter.status));
    const gefiltert = !!(Object.values(filter).some(Boolean) || suche.trim());
    const zuruecksetzen = gefiltert ? html` · <button type="button" class="link" data-action="zuruecksetzen">Filter zurücksetzen</button>` : '';
    const n = r.treffer.length;
    setHtml(box, n ? html`<p class="small muted mitglieder-anzahl">${gefiltert ? `${n} von ${personen.length}` : `${n} ${n === 1 ? 'Person' : 'Personen'}`}${zuruecksetzen}</p>
      <div class="card menu-list">${r.treffer.slice(0, MAX).map((p) => personZeile(p,
      [[vulgo(p), p.status, p.ort].filter(Boolean).join(' · '), jahreZeile(p), filter.beruf ? p.beruf : '', zusatz(p, filter.auswahl)],
      html`<div class="person-actions">
        ${p.email ? html`<a class="btn btn-ghost btn-icon btn-sm" href="mailto:${p.email}" aria-label="E-Mail an ${p.name}">${icon('mail')}</a>` : ''}
        ${p.mobil || p.telefon ? html`<a class="btn btn-ghost btn-icon btn-sm" href="tel:${ziffern(p.mobil || p.telefon)}" aria-label="${p.name} anrufen">${icon('phone')}</a>` : ''}
      </div>`))}</div>
      ${n > MAX ? html`<p class="small muted">… und ${n - MAX} weitere – bitte die Suche eingrenzen.</p>` : ''}`
      : html`<div class="card">${emptyState('search', 'Niemand gefunden', '', gefiltert ? html`<button type="button" class="btn btn-sm" data-action="zuruecksetzen">Filter zurücksetzen</button>` : '')}</div>`);
  };

  const zeichnen = (liste) => {
    if (!ctx.alive()) return;
    const { personen: lebende, verstorbene } = ohneVerstorbene(liste || []);
    personen = lebende;
    const ohneTote = verstorbene ? `ohne ${verstorbene} ${verstorbene === 1 ? 'Verstorbenen' : 'Verstorbene'}` : '';
    const z = mitgliederZaehlen(personen, app.cfg.statusGruppen || {});
    const geburtstage = rundeGeburtstage(personen, { tage: 90 });
    const jahr = new Date().getFullYear();
    const jubi = jubilaeen(personen, jahr);
    setHtml(el.querySelector('[data-inhalt]'), html`
      <div class="kpis">
        <button type="button" class="card kpi kpi-knopf" data-kpi-gruppe="" aria-label="Alle ${z.gesamt} im Verzeichnis zeigen${ohneTote ? ` (${ohneTote})` : ''}"><span class="kpi-label">Im Verzeichnis</span><span class="kpi-wert">${z.gesamt}</span>
          ${ohneTote ? html`<span class="kpi-sub" data-verstorbene>${ohneTote}</span>` : ''}</button>
        ${z.gruppen.filter((g) => g.anzahl).map((g) => html`<button type="button" class="card kpi kpi-knopf" data-kpi-gruppe="${g.name}" aria-label="${g.name} zeigen"><span class="kpi-label">${g.name}</span><span class="kpi-wert">${g.anzahl}</span>
          <span class="kpi-sub">${g.status.filter((s) => s.anzahl).map((s) => `${s.anzahl} ${s.name}`).join(' · ')}</span></button>`)}
        ${z.ohne.length ? html`<button type="button" class="card kpi kpi-knopf" data-kpi-gruppe="_ohne" aria-label="Sonstige zeigen"><span class="kpi-label">Sonstige</span><span class="kpi-wert">${z.ohne.length}</span>
          <span class="kpi-sub">${z.ohneStatus.slice(0, 3).map((w) => `${w.anzahl} ${w.label}`).join(' · ')}${z.ohneStatus.length > 3 ? ' …' : ''}</span></button>` : ''}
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
      <section class="mitglieder-liste" data-liste>
        ${sectionTitle('Verzeichnis')}
        <p class="small muted" style="margin-top:-.25rem">Filter und Suche lassen sich kombinieren · Antippen zeigt alle Angaben</p>
        <div class="search" style="margin-bottom:.625rem">${icon('search')}<input class="input" type="search" data-suche placeholder="Name, Ort, Telefon, Beruf …" value="${suche}" aria-label="Im Adressverzeichnis suchen"></div>
        <div class="mitglieder-filter" data-filter></div>
        <div data-treffer></div>
      </section>`);
    trefferZeichnen();
    // aus dem Cockpit (Region, Berufsfeld): gleich zur Liste – einmal, nicht bei jeder Aktualisierung
    if (zurListe) {
      zurListe = false;
      requestAnimationFrame(() => el.querySelector('[data-liste]')?.scrollIntoView({ block: 'start' }));
    }
  };

  on(el, 'input', '[data-suche]', (e, input) => { suche = input.value; trefferZeichnen(); });
  // Chips: antippen wählt, noch einmal antippen hebt auf; „Alle“ hebt die Gruppe auf
  // Dekaden, Region, Beruf: Reihe auf- und zuklappen (immer nur eine)
  on(el, 'click', '[data-dekaden], [data-merkmal]', (e, b) => {
    const reihe = b.dataset.dekaden || b.dataset.merkmal;
    offen = offen === reihe ? '' : reihe;
    trefferZeichnen();
  });
  on(el, 'click', '[data-chip]', (e, b) => {
    const { chip: art, wert } = b.dataset;
    if (art === 'gruppe') filter = { ...filter, gruppe: wert === filter.gruppe ? '' : wert, status: '' };
    else filter = { ...filter, [art]: wert === filter[art] ? '' : wert };
    trefferZeichnen();
  });
  // Kacheln oben: gleich die Gruppe zeigen
  on(el, 'click', '[data-kpi-gruppe]', (e, b) => {
    filter = { ...filter, gruppe: b.dataset.kpiGruppe, status: '' };
    trefferZeichnen();
    el.querySelector('[data-liste]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  on(el, 'click', '[data-action=zuruecksetzen]', () => {
    filter = { ...LEER };
    offen = '';
    suche = '';
    const feld = el.querySelector('[data-suche]');
    if (feld) feld.value = '';
    trefferZeichnen();
  });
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
