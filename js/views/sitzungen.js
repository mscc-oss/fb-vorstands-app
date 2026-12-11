// Sitzungen: planen, Tagesordnung sammeln, in der Sitzung Notizen, Beschlüsse und Aufgaben je TOP festhalten,
// danach das Protokoll als Druckansicht (V5). Termine landen zugleich im Vorstandskalender.
import { html, raw, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, emptyState, on, backLink, avatarStack, copyText, toast } from '../ui.js';
import {
  datenLaden, personenLaden, formDialog, eingabe, auswahl, textfeld, haken, nachAenderung, speicherFehler, DATEN_SCHLUESSEL,
  aufgabeZeile, aufgabenBedienen, aufgabeDialog, datumBlock, nameVon, personVon, mailLink,
} from './teile.js';
import { alsDatum, alsIso, alsUhrzeit, datumMitZeit, sitzungenTeilen, topsVon } from '../vorstand/logik.js';
import { BLAETTER } from '../vorstand/schema.js';
import { fDateLong, fTime, fDate } from '../lib/dates.js';
import { appBaseUrl } from '../config.js';

const ARTEN = BLAETTER.Sitzungen.werte.art;
const STATUS = BLAETTER.Sitzungen.werte.status;
const STATUS_PILL = { geplant: 'pill-open', eingeladen: 'pill-maybe', durchgeführt: 'pill-yes', protokolliert: 'pill-no' };
const statusPill = (s) => html`<span class="pill ${STATUS_PILL[s] || 'pill-open'}">${s || 'geplant'}</span>`;

/** Anwesende: E-Mail-Adressen oder Namen, durch Komma getrennt */
const anwesendeVon = (s) => String(s.anwesend || '').split(/[,;]+/).map((x) => x.trim()).filter(Boolean);

function sitzungDialog(app, { sitzung = null } = {}) {
  const s = sitzung || { titel: 'Vorstandssitzung', art: 'Vorstand', ort: 'Haus' };
  const inhalt = html`
    ${eingabe('titel', 'Titel', { wert: s.titel, pflicht: true })}
    <div class="form-grid cols-2">
      ${auswahl('art', 'Art', ARTEN, { wert: s.art || 'Vorstand' })}
      ${eingabe('ort', 'Ort', { wert: s.ort || '' })}
      ${eingabe('datum', 'Datum', { wert: alsIso(s.beginn), typ: 'date', pflicht: true })}
      ${eingabe('zeit', 'Beginn', { wert: alsUhrzeit(s.beginn) || '19:30', typ: 'time' })}
    </div>
    ${sitzung ? '' : html`<p class="hint">Die Sitzung wird zugleich im Vorstandskalender eingetragen.</p>`}`;
  return formDialog(app, {
    titel: sitzung ? 'Sitzung bearbeiten' : 'Neue Sitzung',
    inhalt,
    speichernText: sitzung ? 'Speichern' : 'Anlegen',
    loeschen: sitzung ? {
      label: 'Sitzung löschen',
      frage: 'Sitzung löschen? Der Termin im Vorstandskalender wird ebenfalls gelöscht. Tagesordnung und Beschlüsse bleiben in der Tabelle erhalten.',
      fn: async () => {
        await app.backend.sitzungArchivieren(sitzung);
        await app.forget(DATEN_SCHLUESSEL);
        toast('Sitzung gelöscht');
        app.navigate('#/sitzungen');
      },
    } : null,
    speichern: async (d) => {
      const felder = { titel: d.titel, art: d.art, ort: d.ort, beginn: datumMitZeit(d.datum, d.zeit) };
      if (sitzung) {
        await app.backend.sitzungAendern(sitzung, felder);
        await nachAenderung(app, 'Gespeichert');
      } else {
        const neu = await app.backend.sitzungAnlegen(felder);
        await app.forget(DATEN_SCHLUESSEL);
        toast('Sitzung angelegt und im Vorstandskalender eingetragen');
        app.navigate(`#/sitzung/${neu.id}`);
      }
    },
  });
}

function topDialog(app, { top = null, sitzung, nr = 1 }) {
  const t = top || { dauerMin: '10' };
  const inhalt = html`
    ${eingabe('titel', 'Punkt der Tagesordnung', { wert: t.titel || '', pflicht: true })}
    ${textfeld('beschreibung', 'Worum geht es?', { wert: t.beschreibung || '', zeilen: 2 })}
    ${eingabe('dauerMin', 'Geschätzte Dauer (Minuten)', { wert: t.dauerMin || '', typ: 'number', step: '5' })}
    ${top ? html`
      ${textfeld('notizen', 'Notizen aus der Sitzung', { wert: t.notizen || '', zeilen: 8, platzhalter: 'Was wurde besprochen?' })}
      ${textfeld('ergebnis', 'Ergebnis', { wert: t.ergebnis || '', zeilen: 2, platzhalter: 'Kurz und knapp – erscheint im Protokoll' })}` : ''}`;
  return formDialog(app, {
    titel: top ? `TOP: ${top.titel}` : 'Punkt hinzufügen',
    inhalt,
    speichernText: top ? 'Speichern' : 'Hinzufügen',
    loeschen: top ? {
      frage: `„${top.titel}“ von der Tagesordnung nehmen?`,
      fn: async () => {
        await app.backend.archivieren('Tagesordnung', top.id, { stand: top.geaendert, zeile: top._zeile });
        await nachAenderung(app, 'Von der Tagesordnung genommen');
      },
    } : null,
    speichern: async (d) => {
      if (top) await app.backend.aendern('Tagesordnung', top.id, d, { stand: top.geaendert, zeile: top._zeile });
      else await app.backend.anlegen('Tagesordnung', { ...d, sitzungId: sitzung.id, nr: String(nr), eingereichtVon: app.user.email });
      await nachAenderung(app, top ? 'Gespeichert' : 'Punkt hinzugefügt');
    },
  });
}

function beschlussDialog(app, { beschluss = null, sitzung, top }) {
  const b = beschluss || { ja: '', nein: '0', enthaltung: '0', angenommen: 'ja' };
  const inhalt = html`
    ${textfeld('text', 'Wortlaut des Beschlusses', { wert: b.text || '', zeilen: 3, pflicht: true })}
    <div class="form-grid cols-3">
      ${eingabe('ja', 'Ja', { wert: b.ja, typ: 'number' })}
      ${eingabe('nein', 'Nein', { wert: b.nein, typ: 'number' })}
      ${eingabe('enthaltung', 'Enthaltungen', { wert: b.enthaltung, typ: 'number' })}
    </div>
    ${auswahl('angenommen', 'Ergebnis', [{ wert: 'ja', text: 'angenommen' }, { wert: 'nein', text: 'abgelehnt' }], { wert: b.angenommen || 'ja' })}`;
  return formDialog(app, {
    titel: beschluss ? 'Beschluss bearbeiten' : `Beschluss zu „${top.titel}“`,
    inhalt,
    loeschen: beschluss ? {
      frage: 'Diesen Beschluss löschen?',
      fn: async () => {
        await app.backend.archivieren('Beschluesse', beschluss.id, { stand: beschluss.geaendert, zeile: beschluss._zeile });
        await nachAenderung(app, 'Beschluss gelöscht');
      },
    } : null,
    speichern: async (d) => {
      if (beschluss) await app.backend.aendern('Beschluesse', beschluss.id, d, { stand: beschluss.geaendert, zeile: beschluss._zeile });
      else await app.backend.anlegen('Beschluesse', { ...d, sitzungId: sitzung.id, topId: top.id });
      await nachAenderung(app, beschluss ? 'Gespeichert' : 'Beschluss festgehalten');
    },
  });
}

function anwesenheitDialog(app, sitzung, personen) {
  const da = new Set(anwesendeVon(sitzung).map((x) => x.toLowerCase()));
  const weitere = anwesendeVon(sitzung).filter((x) => !personen.some((p) => p.email === x.toLowerCase()));
  const inhalt = html`
    <div class="stack">${personen.map((p) => haken(`p:${p.email}`, p.amt ? `${p.name} (${p.amt})` : p.name, { an: da.has(p.email) }))}</div>
    ${eingabe('weitere', 'Weitere Teilnehmer', { wert: weitere.join(', '), hint: 'Namen durch Komma getrennt, z. B. Gäste' })}`;
  return formDialog(app, {
    titel: 'Anwesenheit',
    inhalt,
    speichern: async (d) => {
      const liste = [
        ...personen.filter((p) => d[`p:${p.email}`]).map((p) => p.email),
        ...String(d.weitere || '').split(',').map((x) => x.trim()).filter(Boolean),
      ];
      await app.backend.sitzungAendern(sitzung, { anwesend: liste.join(', ') });
      await nachAenderung(app, 'Anwesenheit gespeichert');
    },
  });
}

function einladungsLink(app, s, tops, personen) {
  const d = alsDatum(s.beginn);
  const an = app.cfg.vorstandGruppe ? [app.cfg.vorstandGruppe] : personen.map((p) => p.email);
  const text = [
    'Hallo zusammen,',
    '',
    `hiermit lade ich zur ${s.titel} ein:`,
    `${d ? `${fDateLong(d)}, ${fTime(d)} Uhr` : ''}${s.ort ? ` · ${s.ort}` : ''}`,
    '',
    'Tagesordnung:',
    ...tops.map((t, i) => `${i + 1}. ${t.titel}`),
    '',
    `Weitere Punkte bitte in der Vorstands-App einreichen: ${appBaseUrl()}#/sitzung/${s.id}`,
    '',
    'Viele Grüße',
    app.user.name,
  ].join('\n');
  return mailLink(an, `Einladung: ${s.titel}${d ? ` am ${fDate(d)}` : ''}`, text);
}

const stimmen = (b) => `${b.ja || 0} ja · ${b.nein || 0} nein · ${b.enthaltung || 0} Enth.`;

/* ------------------------------------------------------------------ Liste */

export default async function sitzungen(ctx) {
  const { el, app } = ctx;
  setHtml(el, html`
    ${hero('Sitzungen', 'Tagesordnung, Notizen, Beschlüsse und Protokoll', html`<button class="btn btn-primary" data-action="neu">${icon('plus', 'icon-sm')}Neue Sitzung</button>`)}
    <div data-liste>${skeletonList(3)}</div>`);
  on(el, 'click', '[data-action=neu]', () => sitzungDialog(app));
  on(el, 'click', '[data-action=retry]', () => app.refresh());
  let geladen = false;
  try {
    await datenLaden(app, (d) => {
      geladen = true;
      if (!ctx.alive()) return;
      const { kommend, vergangen } = sitzungenTeilen(d.Sitzungen);
      const karte = (s) => {
        const tops = topsVon(d.Tagesordnung, s.id).length;
        const besch = d.Beschluesse.filter((b) => b.sitzungId === s.id).length;
        const dd = alsDatum(s.beginn);
        return html`<a class="card event" href="#/sitzung/${s.id}">
          ${datumBlock(s.beginn)}
          <div class="grow">
            <h3>${s.titel}</h3>
            <div class="meta">${dd ? html`<span>${icon('clock')}${fTime(dd)} Uhr</span>` : ''}${s.ort ? html`<span>${icon('pin')}${s.ort}</span>` : ''}
              <span>${icon('list')}${tops} TOPs</span>${besch ? html`<span>${icon('gavel')}${besch} ${besch === 1 ? 'Beschluss' : 'Beschlüsse'}</span>` : ''}</div>
            <div class="event-badges">${statusPill(s.status)}${s.art !== 'Vorstand' ? html`<span class="badge badge-outline">${s.art}</span>` : ''}
              ${s.status === 'durchgeführt' ? html`<span class="badge badge-gold">Protokoll offen</span>` : ''}</div>
          </div></a>`;
      };
      setHtml(el.querySelector('[data-liste]'), html`
        ${sectionTitle('Kommende')}
        ${kommend.length ? html`<div class="list">${kommend.map(karte)}</div>`
          : html`<div class="card">${emptyState('clipboard', 'Keine Sitzung geplant', 'Lege die nächste Sitzung an – sie landet auch im Vorstandskalender.')}</div>`}
        ${vergangen.length ? html`${sectionTitle('Vergangene')}<div class="list">${vergangen.map(karte)}</div>` : ''}`);
    });
  } catch (e) {
    if (!geladen) setHtml(el.querySelector('[data-liste]'), errorBox(e));
  }
}

/* ------------------------------------------------------------------ Einzelne Sitzung */

export async function detail(ctx) {
  const { el, app, params } = ctx;
  setHtml(el, html`${backLink('#/sitzungen', 'Sitzungen')}<div data-inhalt>${skeletonList(4)}</div>`);
  let daten = null;
  let personen = [];
  const sitzung = () => daten?.Sitzungen.find((s) => s.id === params.id);
  const tops = () => topsVon(daten?.Tagesordnung || [], params.id);
  const topVon = (id) => tops().find((t) => t.id === id);
  aufgabenBedienen(el, app, () => ({ aufgaben: daten?.Aufgaben || [], personen }));

  const zeichnen = () => {
    if (!ctx.alive() || !daten) return;
    const box = el.querySelector('[data-inhalt]');
    const s = sitzung();
    if (!s) {
      setHtml(box, html`<div class="card">${emptyState('clipboard', 'Sitzung nicht gefunden', 'Vielleicht wurde sie gelöscht.')}</div>`);
      return;
    }
    const d = alsDatum(s.beginn);
    const liste = tops();
    const beschluesse = daten.Beschluesse.filter((b) => b.sitzungId === s.id);
    const aufgaben = daten.Aufgaben.filter((a) => a.sitzungId === s.id);
    const anwesend = anwesendeVon(s).map((e) => personVon(e, personen));
    const dauer = liste.reduce((n, t) => n + (Number(t.dauerMin) || 0), 0);
    const topKarte = (t, i) => {
      const b = beschluesse.filter((x) => x.topId === t.id);
      const a = aufgaben.filter((x) => x.topId === t.id);
      return html`<li class="card top">
        <div class="top-head">
          <span class="top-nr" aria-hidden="true">${i + 1}</span>
          <div class="grow">
            <h3><span class="sr-only">TOP ${i + 1}: </span>${t.titel}</h3>
            <div class="meta">${t.eingereichtVon ? html`<span>${icon('user')}${nameVon(t.eingereichtVon, personen)}</span>` : ''}${t.dauerMin ? html`<span>${icon('clock')}${t.dauerMin} Min.</span>` : ''}</div>
          </div>
          <div class="top-move">
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-hoch="${t.id}" aria-label="Nach oben"${i === 0 ? raw(' disabled') : ''}>${icon('arrowUp')}</button>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-runter="${t.id}" aria-label="Nach unten"${i === liste.length - 1 ? raw(' disabled') : ''}>${icon('arrowDown')}</button>
          </div>
        </div>
        ${t.beschreibung ? html`<p class="description small top-text">${t.beschreibung}</p>` : ''}
        ${t.notizen ? html`<div class="top-notizen"><span class="label">Notizen</span><p class="description">${t.notizen}</p></div>` : ''}
        ${t.ergebnis ? html`<p class="top-ergebnis">${icon('checkCircle', 'icon-sm')}<span>${t.ergebnis}</span></p>` : ''}
        ${b.map((x) => html`<button type="button" class="beschluss" data-beschluss="${x.id}">
          <span class="beschluss-kopf">${icon('gavel', 'icon-sm')}<strong>Beschluss</strong>
            <span class="badge ${x.angenommen === 'nein' ? 'badge-red' : 'badge-green'}">${x.angenommen === 'nein' ? 'abgelehnt' : 'angenommen'}</span>
            <span class="small muted">${stimmen(x)}</span></span>
          <span class="beschluss-text">${x.text}</span></button>`)}
        ${a.length ? html`<div class="list top-aufgaben">${a.map((x) => aufgabeZeile(x, personen))}</div>` : ''}
        <div class="top-actions">
          <button type="button" class="btn btn-sm" data-top="${t.id}">${icon('edit', 'icon-sm')}Notizen</button>
          <button type="button" class="btn btn-sm" data-beschluss-neu="${t.id}">${icon('gavel', 'icon-sm')}Beschluss</button>
          <button type="button" class="btn btn-sm" data-aufgabe-neu="${t.id}">${icon('plus', 'icon-sm')}Aufgabe</button>
        </div>
      </li>`;
    };
    setHtml(box, html`
      ${hero(s.titel, d ? `${fDateLong(d)} · ${fTime(d)} Uhr${s.ort ? ` · ${s.ort}` : ''}` : '', html`
        <button class="btn" data-action="bearbeiten">${icon('edit', 'icon-sm')}Bearbeiten</button>
        <a class="btn" href="${einladungsLink(app, s, liste, personen)}" data-action="einladung">${icon('mail', 'icon-sm')}Einladung</a>
        <a class="btn btn-primary" href="#/sitzung/${s.id}/protokoll">${icon('file', 'icon-sm')}Protokoll</a>`)}
      <div class="card card-pad stack">
        <div class="chips status-wahl" role="group" aria-label="Stand der Sitzung">
          ${STATUS.map((st) => html`<button type="button" class="chip" data-status="${st}" aria-pressed="${st === (s.status || 'geplant')}">${st}</button>`)}
        </div>
        <div class="row wrap">
          <span class="label">Anwesend</span>
          ${anwesend.length ? html`${avatarStack(anwesend, 8, 30)}<span class="small muted">${anwesend.length} Personen</span>` : html`<span class="small muted">noch nicht erfasst</span>`}
          <button type="button" class="btn btn-sm btn-ghost" data-action="anwesend">${icon('users', 'icon-sm')}Anwesenheit</button>
        </div>
        ${s.protokollId ? html`<p style="margin:0"><a href="https://docs.google.com/document/d/${s.protokollId}/edit" target="_blank" rel="noopener">${icon('external', 'icon-sm')} Protokoll in Google Docs</a></p>` : ''}
      </div>
      ${sectionTitle(`Tagesordnung${dauer ? ` · ca. ${dauer} Min.` : ''}`)}
      ${liste.length ? html`<ol class="tops">${liste.map(topKarte)}</ol>`
        : html`<div class="card">${emptyState('list', 'Noch keine Punkte', 'Jeder im Vorstand kann Punkte einreichen.')}</div>`}
      <p style="margin-top:.75rem"><button type="button" class="btn" data-action="top-neu">${icon('plus', 'icon-sm')}Punkt hinzufügen</button></p>
      ${aufgaben.filter((a) => !a.topId).length ? html`${sectionTitle('Weitere Aufgaben aus dieser Sitzung')}
        <div class="list">${aufgaben.filter((a) => !a.topId).map((a) => aufgabeZeile(a, personen))}</div>` : ''}`);
  };

  on(el, 'click', '[data-action=bearbeiten]', () => sitzungDialog(app, { sitzung: sitzung() }));
  on(el, 'click', '[data-action=anwesend]', () => anwesenheitDialog(app, sitzung(), personen));
  on(el, 'click', '[data-action=top-neu]', () => topDialog(app, { sitzung: sitzung(), nr: tops().length + 1 }));
  on(el, 'click', '[data-top]', (e, b) => topDialog(app, { top: topVon(b.dataset.top), sitzung: sitzung() }));
  on(el, 'click', '[data-beschluss-neu]', (e, b) => beschlussDialog(app, { sitzung: sitzung(), top: topVon(b.dataset.beschlussNeu) }));
  on(el, 'click', '[data-beschluss]', (e, b) => {
    const x = daten.Beschluesse.find((y) => y.id === b.dataset.beschluss);
    if (x) beschlussDialog(app, { beschluss: x, sitzung: sitzung(), top: topVon(x.topId) || { titel: '' } });
  });
  on(el, 'click', '[data-aufgabe-neu]', (e, b) => {
    const t = topVon(b.dataset.aufgabeNeu);
    aufgabeDialog(app, { personen, vorgaben: { sitzungId: params.id, topId: t.id, titel: '', beschreibung: `Aus der Sitzung, TOP „${t.titel}“` } });
  });
  on(el, 'click', '[data-status]', async (e, b) => {
    const s = sitzung();
    if (b.dataset.status === s.status) return;
    try {
      await app.backend.sitzungAendern(s, { status: b.dataset.status });
      await nachAenderung(app, `Stand: ${b.dataset.status}`);
    } catch (err) { await speicherFehler(app, err); }
  });
  on(el, 'click', '[data-action=einladung]', async () => {
    const s = sitzung();
    if (s.status && s.status !== 'geplant') return;
    try {
      await app.backend.sitzungAendern(s, { status: 'eingeladen' });
      await nachAenderung(app, 'Einladung vorbereitet – Stand: eingeladen');
    } catch (err) { await speicherFehler(app, err); }
  });
  const verschieben = async (id, richtung) => {
    const liste = tops();
    const i = liste.findIndex((t) => t.id === id);
    const j = i + richtung;
    if (i < 0 || j < 0 || j >= liste.length) return;
    try {
      await app.backend.aendern('Tagesordnung', liste[i].id, { nr: String(j + 1) }, { stand: liste[i].geaendert, zeile: liste[i]._zeile });
      await app.backend.aendern('Tagesordnung', liste[j].id, { nr: String(i + 1) }, { stand: liste[j].geaendert, zeile: liste[j]._zeile });
      await nachAenderung(app);
    } catch (err) { await speicherFehler(app, err); }
  };
  on(el, 'click', '[data-hoch]', (e, b) => verschieben(b.dataset.hoch, -1));
  on(el, 'click', '[data-runter]', (e, b) => verschieben(b.dataset.runter, 1));
  on(el, 'click', '[data-action=retry]', () => app.refresh());

  personenLaden(app, (p) => { personen = p; zeichnen(); }).catch((e) => console.warn('Personen nicht geladen', e));
  try {
    await datenLaden(app, (d) => { daten = d; zeichnen(); });
  } catch (e) {
    if (!daten) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
  }
}

/* ------------------------------------------------------------------ Protokoll (Druckansicht) */

function protokollText(app, s, liste, beschluesse, aufgaben, personen) {
  const d = alsDatum(s.beginn);
  const zeilen = [
    `Protokoll: ${s.titel}`,
    `${app.cfg.appName}`,
    `Datum: ${d ? `${fDateLong(d)}, ${fTime(d)} Uhr` : '–'}${s.ort ? ` · Ort: ${s.ort}` : ''}`,
    `Anwesend: ${anwesendeVon(s).map((e) => nameVon(e, personen)).join(', ') || '–'}`,
    `Protokoll: ${app.user.name}`,
    '',
  ];
  liste.forEach((t, i) => {
    zeilen.push(`TOP ${i + 1}: ${t.titel}`);
    if (t.notizen) zeilen.push(t.notizen);
    if (t.ergebnis) zeilen.push(`Ergebnis: ${t.ergebnis}`);
    for (const b of beschluesse.filter((x) => x.topId === t.id)) {
      zeilen.push(`Beschluss: ${b.text} (${b.ja || 0} ja, ${b.nein || 0} nein, ${b.enthaltung || 0} Enthaltungen – ${b.angenommen === 'nein' ? 'abgelehnt' : 'angenommen'})`);
    }
    for (const a of aufgaben.filter((x) => x.topId === t.id)) {
      zeilen.push(`Aufgabe: ${a.titel} – ${nameVon(a.verantwortlich, personen) || 'offen'}${a.faellig ? `, bis ${fDate(alsDatum(a.faellig))}` : ''}`);
    }
    zeilen.push('');
  });
  return zeilen.join('\n');
}

export async function protokoll(ctx) {
  const { el, app, params } = ctx;
  setHtml(el, html`${backLink(`#/sitzung/${params.id}`, 'Zur Sitzung')}<div data-inhalt>${skeletonList(3)}</div>`);
  let daten = null;
  let personen = [];
  const teile = () => {
    const s = daten.Sitzungen.find((x) => x.id === params.id);
    return s ? {
      s,
      liste: topsVon(daten.Tagesordnung, s.id),
      beschluesse: daten.Beschluesse.filter((b) => b.sitzungId === s.id),
      aufgaben: daten.Aufgaben.filter((a) => a.sitzungId === s.id),
    } : null;
  };
  const zeichnen = () => {
    if (!ctx.alive() || !daten) return;
    const box = el.querySelector('[data-inhalt]');
    const t = teile();
    if (!t) {
      setHtml(box, html`<div class="card">${emptyState('clipboard', 'Sitzung nicht gefunden')}</div>`);
      return;
    }
    const { s, liste, beschluesse, aufgaben } = t;
    const d = alsDatum(s.beginn);
    const anw = anwesendeVon(s).map((e) => nameVon(e, personen));
    setHtml(box, html`
      <div class="row wrap protokoll-aktionen">
        <button type="button" class="btn btn-primary" data-action="drucken">${icon('printer', 'icon-sm')}Drucken oder als PDF sichern</button>
        <button type="button" class="btn" data-action="kopieren">${icon('copy', 'icon-sm')}Als Text kopieren</button>
        ${s.status !== 'protokolliert' ? html`<button type="button" class="btn" data-action="fertig">${icon('check', 'icon-sm')}Als protokolliert markieren</button>` : ''}
      </div>
      <article class="card protokoll">
        <header class="prot-kopf">
          <p class="prot-verbindung">${app.cfg.appName}</p>
          <h1>Protokoll: ${s.titel}</h1>
          <dl class="kv">
            <dt>Datum</dt><dd>${d ? fDateLong(d) : '–'}</dd>
            <dt>Beginn</dt><dd>${d ? `${fTime(d)} Uhr` : '–'}</dd>
            ${s.ort ? html`<dt>Ort</dt><dd>${s.ort}</dd>` : ''}
            <dt>Anwesend</dt><dd>${anw.length ? anw.join(', ') : '–'}</dd>
            <dt>Protokoll</dt><dd>${app.user.name}</dd>
          </dl>
        </header>
        ${liste.length ? liste.map((top, i) => {
          const b = beschluesse.filter((x) => x.topId === top.id);
          const a = aufgaben.filter((x) => x.topId === top.id);
          return html`<section class="prot-top">
            <h2>TOP ${i + 1}: ${top.titel}</h2>
            ${top.notizen ? html`<p class="description">${top.notizen}</p>` : html`<p class="muted small">Keine Notizen.</p>`}
            ${top.ergebnis ? html`<p><strong>Ergebnis:</strong> ${top.ergebnis}</p>` : ''}
            ${b.map((x) => html`<p class="prot-beschluss"><strong>Beschluss:</strong> ${x.text}<br>
              <span class="small">Abstimmung: ${x.ja || 0} ja, ${x.nein || 0} nein, ${x.enthaltung || 0} Enthaltungen – ${x.angenommen === 'nein' ? 'abgelehnt' : 'angenommen'}</span></p>`)}
            ${a.length ? html`<p class="prot-label"><strong>Aufgaben</strong></p><ul>${a.map((x) => html`<li>${x.titel} – ${nameVon(x.verantwortlich, personen) || 'offen'}${x.faellig ? `, bis ${fDate(alsDatum(x.faellig))}` : ''}</li>`)}</ul>` : ''}
          </section>`;
        }) : html`<p class="muted">Die Tagesordnung ist leer.</p>`}
        <footer class="prot-fuss"><div><span class="linie"></span>Protokoll</div><div><span class="linie"></span>Sitzungsleitung</div></footer>
      </article>`);
  };
  on(el, 'click', '[data-action=drucken]', () => window.print());
  on(el, 'click', '[data-action=kopieren]', () => {
    const t = teile();
    if (t) copyText(protokollText(app, t.s, t.liste, t.beschluesse, t.aufgaben, personen));
  });
  on(el, 'click', '[data-action=fertig]', async () => {
    try {
      await app.backend.sitzungAendern(teile().s, { status: 'protokolliert' });
      await nachAenderung(app, 'Stand: protokolliert');
    } catch (err) { await speicherFehler(app, err); }
  });
  on(el, 'click', '[data-action=retry]', () => app.refresh());
  personenLaden(app, (p) => { personen = p; zeichnen(); }).catch((e) => console.warn('Personen nicht geladen', e));
  try {
    await datenLaden(app, (d) => { daten = d; zeichnen(); });
  } catch (e) {
    if (!daten) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
  }
}
