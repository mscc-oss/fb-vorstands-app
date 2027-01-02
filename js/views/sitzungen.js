// Sitzungen: planen, Tagesordnung sammeln, in der Sitzung Ergebnisse, Beschlüsse und Aufgaben je TOP festhalten,
// danach das Protokoll als Druckansicht (V5). Termine landen zugleich im Vorstandskalender, die Notizen schreiben alle
// gemeinsam im fortlaufenden Protokoll-Dokument (V16), in das die App für jede Sitzung einen Abschnitt setzt.
// Einladung per E-Mail oder als fertige Nachricht für WhatsApp, Einwahl über Google Meet am Kalendertermin (V31).
import { html, raw, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, emptyState, on, backLink, avatarStack, copyText, toast, showError } from '../ui.js';
import {
  datenLaden, personenLaden, formDialog, eingabe, auswahl, textfeld, nachAenderung, speicherFehler, DATEN_SCHLUESSEL,
  aufgabeZeile, aufgabenBedienen, datumBlock, nameVon, personVon, mailLink, punktFormular, punkteEinreichenBedienen, punktFokusSetzen,
  notizenKnopf, nachrichtEinfuegen, haken, dokVorschau, dokFehlerMelden, docsRechtHinweis, tagesordnungNachziehen,
} from './teile.js';
import { abschnittLink } from '../vorstand/protokolldok.js';
import {
  alsDatum, alsIso, alsUhrzeit, datumMitZeit, sitzungenTeilen, topsVon, topsAusText, mitStandardpunkten, offenePunkte, sitzungVorschlag,
} from '../vorstand/logik.js';
import { sitzungsNachricht, whatsappLink, meetZeilen, zeitText } from '../vorstand/nachricht.js';
import { BLAETTER } from '../vorstand/schema.js';
import { fDateLong, fTime, fDate } from '../lib/dates.js';
import { appBaseUrl } from '../config.js';
import { local } from '../lib/store.js';

const ARTEN = BLAETTER.Sitzungen.werte.art;
const STATUS = BLAETTER.Sitzungen.werte.status;
const STATUS_PILL = { geplant: 'pill-open', eingeladen: 'pill-maybe', durchgeführt: 'pill-yes', protokolliert: 'pill-no' };
const statusPill = (s) => html`<span class="pill ${STATUS_PILL[s] || 'pill-open'}">${s || 'geplant'}</span>`;

/** Anwesende: E-Mail-Adressen oder Namen, durch Komma getrennt */
const anwesendeVon = (s) => String(s.anwesend || '').split(/[,;]+/).map((x) => x.trim()).filter(Boolean);

const MEET_MERKER = 'fbv.meet'; // zuletzt mit Google Meet angelegt? Vorschlag für die nächste Sitzung (nur dieses Gerät)
const klingtOnline = (ort) => /\b(?:google )?meet\b|online|video/i.test(ort || '');
const terminSchluessel = (s) => `termin:${s.kalenderId}`;

/**
 * Neue Sitzung in einem Fenster (V15): Eckdaten mit Vorschlägen aus den bisherigen Sitzungen und die ganze
 * Tagesordnung als Zeilen; Standardpunkte und offene Punkte der letzten Sitzung mit einem Klick. Bearbeiten: nur Eckdaten.
 */
function sitzungDialog(app, { sitzung = null, daten = null } = {}) {
  const v = sitzung ? null : sitzungVorschlag(daten?.Sitzungen || []);
  const s = sitzung || { titel: 'Vorstandssitzung', art: 'Vorstand', ort: v.ort, beginn: datumMitZeit(v.datum, v.zeit) };
  const offen = sitzung ? [] : offenePunkte(daten?.Sitzungen || [], daten?.Tagesordnung || [], daten?.Beschluesse || []);
  const inhalt = html`
    ${eingabe('titel', 'Titel', { wert: s.titel, pflicht: true })}
    <div class="form-grid cols-2">
      ${auswahl('art', 'Art', ARTEN, { wert: s.art || 'Vorstand' })}
      ${eingabe('ort', 'Ort', { wert: s.ort || '' })}
      ${eingabe('datum', 'Datum', { wert: alsIso(s.beginn), typ: 'date', pflicht: true })}
      ${eingabe('zeit', 'Beginn', { wert: alsUhrzeit(s.beginn) || '19:30', typ: 'time' })}
    </div>
    ${sitzung ? '' : html`
      ${haken('meet', 'Mit Google Meet', { an: local.get(MEET_MERKER) === true || klingtOnline(s.ort), hint: 'Videolink und Einwahl per Telefon, am Termin und in der Einladung' })}
      ${textfeld('tops', 'Tagesordnung', { zeilen: 6, platzhalter: 'Ein Punkt je Zeile, z. B.\nKassenbericht (15)', hint: 'Ein Punkt je Zeile, die Dauer in Minuten in Klammern. Eine Nachricht aus WhatsApp kannst du ganz einfügen – die App nimmt nur die Punkte. Weitere kann jeder später einreichen.' })}
      <div class="chips chips-sm einfuegen">
        <button type="button" class="chip" data-einfuegen="standard">${icon('plus', 'icon-sm')}Standardpunkte</button>
        ${offen.length ? html`<button type="button" class="chip" data-einfuegen="offen">${icon('plus', 'icon-sm')}${offen.length} offen${offen.length === 1 ? 'er Punkt' : 'e Punkte'} der letzten Sitzung</button>` : ''}
      </div>
      <p class="small muted" style="margin:0">Die Sitzung wird zugleich im Vorstandskalender eingetragen${app.cfg?.protokollDoc ? ' und bekommt einen Abschnitt im Protokoll-Dokument' : ''}.</p>`}`;
  return formDialog(app, {
    titel: sitzung ? 'Sitzung bearbeiten' : 'Neue Sitzung',
    inhalt,
    speichernText: sitzung ? 'Speichern' : 'Anlegen',
    onOpen: sitzung ? null : (form, close, merken) => {
      const feld = form.elements.tops;
      nachrichtEinfuegen(feld, merken);
      form.elements.ort.addEventListener('input', (e) => { if (klingtOnline(e.target.value)) form.elements.meet.checked = true; });
      form.addEventListener('click', (e) => {
        const b = e.target.closest('[data-einfuegen]');
        if (!b) return;
        const zeilen = feld.value.split(/\r?\n/).map((z) => z.trim()).filter(Boolean);
        let neu;
        if (b.dataset.einfuegen === 'standard') neu = mitStandardpunkten(zeilen);
        else {
          // offene Punkte vor „Verschiedenes“, falls es schon am Ende steht
          const ende = zeilen.length && /^verschiedenes$/i.test(topsAusText(zeilen[zeilen.length - 1])[0]?.titel || '') ? zeilen.splice(-1) : [];
          neu = [...zeilen, ...offen.filter((p) => !zeilen.includes(p)), ...ende];
        }
        feld.value = neu.join('\n');
        b.disabled = true;
        merken();
        feld.focus();
      });
    },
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
        await app.forget(terminSchluessel(sitzung));
        await nachAenderung(app, 'Gespeichert');
      } else {
        const tops = topsAusText(d.tops);
        const meet = !!d.meet;
        local.set(MEET_MERKER, meet);
        const neu = await app.backend.sitzungMitTagesordnung(felder, tops, { meet });
        await app.forget(DATEN_SCHLUESSEL);
        const was = tops.length ? `Sitzung mit ${tops.length} ${tops.length === 1 ? 'Punkt' : 'Punkten'} angelegt` : 'Sitzung angelegt';
        if (neu.dokFehler) dokFehlerMelden(app, neu.dokFehler, `${was}, der Abschnitt im Protokoll-Dokument aber nicht`);
        else toast(`${was} und im Vorstandskalender eingetragen${neu.sitzung.protokollId ? ', Abschnitt im Protokoll-Dokument steht' : ''}`);
        if (neu.meetFehler) toast('Google Meet lässt dieser Kalender nicht zu – die Sitzung steht ohne.', { type: 'err' });
        app.navigate(`#/sitzung/${neu.sitzung.id}`);
      }
    },
  });
}

/** Neue Sitzung – auch vom Cockpit aus; `daten` liefert die Vorschläge */
export const neueSitzung = (app, daten) => sitzungDialog(app, { daten });

/** Punkt planen (Titel, Worum geht es, Dauer); Ergebnis und Beschlüsse stehen im Protokoll-Fenster, Notizen im Protokoll-Dokument */
function topDialog(app, { top }) {
  const inhalt = html`
    ${eingabe('titel', 'Punkt der Tagesordnung', { wert: top.titel || '', pflicht: true })}
    ${textfeld('beschreibung', 'Worum geht es?', { wert: top.beschreibung || '', zeilen: 2 })}
    ${eingabe('dauerMin', 'Geschätzte Dauer (Minuten)', { wert: top.dauerMin || '', typ: 'number', step: '5' })}
    <p class="hint">Ergebnis, Beschlüsse und Aufgaben kommen ins Protokoll-Fenster, Notizen ins Protokoll-Dokument.</p>`;
  return formDialog(app, {
    titel: `TOP: ${top.titel}`,
    inhalt,
    loeschen: {
      frage: `„${top.titel}“ von der Tagesordnung nehmen?`,
      fn: async () => {
        await app.backend.archivieren('Tagesordnung', top.id, { stand: top.geaendert, zeile: top._zeile });
        tagesordnungNachziehen(app, top.sitzungId);
        await nachAenderung(app, 'Von der Tagesordnung genommen');
      },
    },
    speichern: async (d) => {
      await app.backend.aendern('Tagesordnung', top.id, d, { stand: top.geaendert, zeile: top._zeile });
      if (d.titel !== top.titel || String(d.dauerMin) !== String(top.dauerMin || '')) tagesordnungNachziehen(app, top.sitzungId);
      await nachAenderung(app, 'Gespeichert');
    },
  });
}

const sitzungsAdresse = (s) => `${appBaseUrl()}#/sitzung/${s.id}`;

function einladungsLink(app, s, tops, personen, termin = null) {
  const d = alsDatum(s.beginn);
  const an = app.cfg.vorstandGruppe ? [app.cfg.vorstandGruppe] : personen.map((p) => p.email);
  const text = [
    'Hallo zusammen,',
    '',
    `hiermit lade ich zur ${s.titel} ein:`,
    `${d ? `${fDateLong(d)}, ${zeitText(s, termin)}` : ''}${s.ort ? ` · ${s.ort}` : ''}`,
    ...meetZeilen(termin?.meet),
    '',
    'Tagesordnung:',
    ...tops.map((t, i) => `${i + 1}. ${t.titel}`),
    '',
    `Weitere Punkte bitte in der Vorstands-App einreichen: ${sitzungsAdresse(s)}`,
    ...(s.protokollId ? [`Gemeinsame Notizen im Protokoll-Dokument: ${abschnittLink(s.protokollId)}`] : []),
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
    ${hero('Sitzungen', 'Tagesordnung, Notizen, Beschlüsse und Protokoll', html`<button class="btn btn-primary" data-action="neu">${icon('plus', 'icon-sm')}Neue Sitzung</button>
      <a class="btn" href="#/beschluesse">${icon('gavel', 'icon-sm')}Beschlussbuch</a>`)}
    <div data-liste>${skeletonList(3)}</div>`);
  let daten = null;
  on(el, 'click', '[data-action=neu]', () => sitzungDialog(app, { daten }));
  on(el, 'click', '[data-action=retry]', () => app.refresh());
  let geladen = false;
  try {
    await datenLaden(app, (d) => {
      geladen = true;
      daten = d;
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
  // Der Kalendertermin liefert Ende und Google Meet (V31); undefined: noch nicht gelesen
  let termin;
  let terminId = null;
  let nachfragen = 5;
  const sitzung = () => daten?.Sitzungen.find((s) => s.id === params.id);
  const terminLaden = (s) => app.load(terminSchluessel(s), () => app.backend.sitzungsTerminLesen(s), (t) => {
    termin = t;
    zeichnen();
  }, { maxAge: 60_000 }).then((t) => {
    // Google legt die Besprechung manchmal erst kurz danach an
    if (t?.meet?.wartet && nachfragen-- > 0) setTimeout(() => { if (ctx.alive()) app.forget(terminSchluessel(s)).then(() => terminLaden(s)); }, 2000);
  }).catch((e) => {
    console.warn('Termin der Sitzung nicht geladen', e);
    if (termin === undefined) { termin = null; zeichnen(); }
  });
  const tops = () => topsVon(daten?.Tagesordnung || [], params.id);
  const topVon = (id) => tops().find((t) => t.id === id);
  aufgabenBedienen(el, app, () => ({ aufgaben: daten?.Aufgaben || [], personen }));
  punkteEinreichenBedienen(el, app, () => daten?.Tagesordnung);
  // Das Protokoll-Fenster erst beim Öffnen laden (V18)
  const protokoll = (fokus = null) => import('./protokollfenster.js')
    .then((m) => m.protokollFenster(app, { sitzung: sitzung(), daten, personen, fokus })).catch(showError);

  const zeichnen = () => {
    if (!ctx.alive() || !daten) return;
    const box = el.querySelector('[data-inhalt]');
    const s = sitzung();
    if (!s) {
      setHtml(box, html`<div class="card">${emptyState('clipboard', 'Sitzung nicht gefunden', 'Vielleicht wurde sie gelöscht.')}</div>`);
      return;
    }
    if (terminId !== s.kalenderId) {
      terminId = s.kalenderId;
      if (s.kalenderId) terminLaden(s);
      else termin = null;
    }
    const d = alsDatum(s.beginn);
    const liste = tops();
    const meet = termin?.meet;
    const kommt = !d || d >= new Date();
    // ohne Ziel, bis der Termin gelesen ist – sonst fehlte in der Nachricht unbemerkt die Einwahl
    const wa = termin === undefined ? '' : whatsappLink(sitzungsNachricht({ sitzung: s, tops: liste, termin, adresse: sitzungsAdresse(s) }));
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
            <h3><span class="sr-only">TOP ${i + 1}: </span><button type="button" class="top-titel" data-top-bearbeiten="${t.id}" title="Punkt bearbeiten">${t.titel}</button></h3>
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
          <button type="button" class="btn btn-sm" data-fokus="ergebnis" data-fokus-top="${t.id}">${icon('edit', 'icon-sm')}Ergebnis</button>
          <button type="button" class="btn btn-sm" data-fokus="beschluss" data-fokus-top="${t.id}">${icon('gavel', 'icon-sm')}Beschluss</button>
          <button type="button" class="btn btn-sm" data-fokus="aufgabe" data-fokus-top="${t.id}">${icon('plus', 'icon-sm')}Aufgabe</button>
        </div>
      </li>`;
    };
    // Wird beim Nachladen neu gezeichnet, bleibt ein angefangener Punkt stehen
    const angefangen = box.querySelector('[data-punkt] input');
    const text = angefangen?.value || '';
    const fokus = angefangen && document.activeElement === angefangen;
    setHtml(box, html`
      ${hero(s.titel, d ? `${fDateLong(d)} · ${zeitText(s, termin)}${s.ort ? ` · ${s.ort}` : ''}` : '', html`
        <button class="btn btn-primary" data-action="protokoll">${icon('edit', 'icon-sm')}Protokoll schreiben</button>
        <a class="btn" href="${einladungsLink(app, s, liste, personen, termin)}" data-action="einladung">${icon('mail', 'icon-sm')}Einladung</a>
        ${wa ? html`<a class="btn" href="${wa}" target="_blank" rel="noopener" data-action="whatsapp">${icon('chat', 'icon-sm')}WhatsApp</a>`
          : html`<button class="btn" disabled>${icon('chat', 'icon-sm')}WhatsApp</button>`}
        <a class="btn" href="#/sitzung/${s.id}/protokoll?drucken=1">${icon('printer', 'icon-sm')}Drucken</a>
        <button class="btn btn-ghost" data-action="bearbeiten">${icon('edit', 'icon-sm')}Bearbeiten</button>`)}
      ${docsRechtHinweis(app)}
      <div class="card card-pad stack">
        <div class="chips status-wahl" role="group" aria-label="Stand der Sitzung">
          ${STATUS.map((st) => html`<button type="button" class="chip" data-status="${st}" aria-pressed="${st === (s.status || 'geplant')}">${st}</button>`)}
        </div>
        <div class="row wrap">
          <span class="label">Anwesend</span>
          ${anwesend.length ? html`${avatarStack(anwesend, 8, 30)}<span class="small muted">${anwesend.length} Personen</span>` : html`<span class="small muted">noch nicht erfasst</span>`}
          <button type="button" class="btn btn-sm btn-ghost" data-action="anwesend">${icon('users', 'icon-sm')}Anwesenheit</button>
        </div>
        ${meet?.link || (s.kalenderId && termin && kommt) ? html`<div class="row wrap" data-meet>
          <span class="label">Google Meet</span>
          ${meet?.link ? html`${app.mode === 'demo' ? html`<strong class="small">${meet.link.replace('https://', '')}</strong>`
            : html`<a class="btn btn-sm" href="${meet.link}" target="_blank" rel="noopener">${icon('external', 'icon-sm')}Teilnehmen</a>`}
            ${meet.telefon ? html`<span class="small muted">oder ${app.mode === 'demo' ? meet.telefon : html`<a href="tel:${meet.telefon.replace(/[^\d+]/g, '')}">${meet.telefon}</a>`}${meet.pin ? ` · PIN ${meet.pin}#` : ''}</span>` : ''}`
            : meet?.wartet ? html`<span class="small muted">wird gerade angelegt …</span>`
              : html`<button type="button" class="btn btn-sm btn-ghost" data-action="meet">${icon('plus', 'icon-sm')}Google Meet hinzufügen</button>`}
        </div>` : ''}
        ${app.cfg?.protokollDoc || s.protokollId ? html`<div class="row wrap">
          <span class="label">Notizen</span>
          ${notizenKnopf(app, s, { klein: true })}
        </div>` : ''}
      </div>
      ${sectionTitle(`Tagesordnung${dauer ? ` · ca. ${dauer} Min.` : ''}`)}
      ${liste.length ? html`<ol class="tops">${liste.map(topKarte)}</ol>`
        : html`<div class="card">${emptyState('list', 'Noch keine Punkte', 'Jeder im Vorstand kann Punkte einreichen.')}</div>`}
      <div style="margin-top:.75rem">${punktFormular(s.id)}
        <button type="button" class="btn btn-sm btn-ghost" style="margin-top:.375rem" data-action="punkte-einfuegen" data-sitzung="${s.id}">${icon('chat', 'icon-sm')}Punkte aus WhatsApp einfügen</button></div>
      ${aufgaben.filter((a) => !a.topId).length ? html`${sectionTitle('Weitere Aufgaben aus dieser Sitzung')}
        <div class="list">${aufgaben.filter((a) => !a.topId).map((a) => aufgabeZeile(a, personen))}</div>` : ''}`);
    if (text) {
      const feld = box.querySelector('[data-punkt] input');
      feld.value = text;
      if (fokus) feld.focus({ preventScroll: true });
    }
    punktFokusSetzen(el);
  };

  on(el, 'click', '[data-action=bearbeiten]', () => sitzungDialog(app, { sitzung: sitzung() }));
  on(el, 'click', '[data-action=protokoll]', () => protokoll());
  on(el, 'click', '[data-action=anwesend]', () => protokoll({ bereich: 'anwesend' }));
  on(el, 'click', '[data-action=dok-vorschau]', () => dokVorschau(app, sitzung()).catch(showError));
  on(el, 'click', '[data-action=docs-anmelden]', () => app.relogin({ consent: true }));
  on(el, 'click', '[data-action=abschnitt-anlegen]', async (e, b) => {
    b.disabled = true;
    try {
      await app.backend.protokollAbschnittAnlegen(sitzung(), tops());
      await nachAenderung(app, 'Abschnitt im Protokoll-Dokument angelegt');
    } catch (err) {
      b.disabled = false;
      if (err?.code === 'konflikt') await speicherFehler(app, err);
      else dokFehlerMelden(app, err, 'Abschnitt nicht angelegt');
    }
  });
  on(el, 'click', '[data-top-bearbeiten]', (e, b) => topDialog(app, { top: topVon(b.dataset.topBearbeiten) }));
  on(el, 'click', '[data-fokus]', (e, b) => protokoll({ top: b.dataset.fokusTop, feld: b.dataset.fokus }));
  on(el, 'click', '[data-beschluss]', (e, b) => {
    const x = daten.Beschluesse.find((y) => y.id === b.dataset.beschluss);
    if (x) protokoll({ top: x.topId, feld: 'beschluss', id: x.id });
  });
  on(el, 'click', '[data-status]', async (e, b) => {
    const s = sitzung();
    if (b.dataset.status === s.status) return;
    try {
      await app.backend.sitzungAendern(s, { status: b.dataset.status });
      await nachAenderung(app, `Stand: ${b.dataset.status}`);
    } catch (err) { await speicherFehler(app, err); }
  });
  on(el, 'click', '[data-action=meet]', async (e, b) => {
    b.disabled = true;
    try {
      const s = sitzung();
      await app.backend.meetAnlegen(s);
      await app.forget(terminSchluessel(s));
      await terminLaden(s);
      toast('Google Meet steht im Termin');
    } catch (err) {
      b.disabled = false;
      showError(err, 'Google Meet nicht angelegt');
    }
  });
  on(el, 'click', '[data-action=einladung], [data-action=whatsapp]', async () => {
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
      tagesordnungNachziehen(app, params.id);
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
    ...(s.protokollId ? [`Notizen: ${abschnittLink(s.protokollId)}`] : []),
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
  const { el, app, params, query } = ctx;
  let drucken = !!query.drucken; // „Drucken“ auf der Sitzungsseite: gleich den Druckdialog öffnen (V15)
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
            ${s.protokollId ? html`<dt>Notizen</dt><dd>${app.mode === 'demo' ? 'im Protokoll-Dokument'
              : html`<a href="${abschnittLink(s.protokollId)}" target="_blank" rel="noopener">im Protokoll-Dokument</a>`}</dd>` : ''}
          </dl>
        </header>
        ${liste.length ? liste.map((top, i) => {
          const b = beschluesse.filter((x) => x.topId === top.id);
          const a = aufgaben.filter((x) => x.topId === top.id);
          return html`<section class="prot-top">
            <h2>TOP ${i + 1}: ${top.titel}</h2>
            ${top.notizen ? html`<p class="description">${top.notizen}</p>` : ''}
            ${top.ergebnis ? html`<p><strong>Ergebnis:</strong> ${top.ergebnis}</p>` : ''}
            ${b.map((x) => html`<p class="prot-beschluss"><strong>Beschluss:</strong> ${x.text}<br>
              <span class="small">Abstimmung: ${x.ja || 0} ja, ${x.nein || 0} nein, ${x.enthaltung || 0} Enthaltungen – ${x.angenommen === 'nein' ? 'abgelehnt' : 'angenommen'}</span></p>`)}
            ${a.length ? html`<p class="prot-label"><strong>Aufgaben</strong></p><ul>${a.map((x) => html`<li>${x.titel} – ${nameVon(x.verantwortlich, personen) || 'offen'}${x.faellig ? `, bis ${fDate(alsDatum(x.faellig))}` : ''}</li>`)}</ul>` : ''}
          </section>`;
        }) : html`<p class="muted">Die Tagesordnung ist leer.</p>`}
        <footer class="prot-fuss"><div><span class="linie"></span>Protokoll</div><div><span class="linie"></span>Sitzungsleitung</div></footer>
      </article>`);
    if (drucken && personenFertig) { // erst mit Namen statt E-Mail-Adressen drucken
      drucken = false;
      history.replaceState(null, '', `${location.pathname}${location.search}#/sitzung/${params.id}/protokoll`);
      setTimeout(() => { if (ctx.alive()) window.print(); }, 400);
    }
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
  let personenFertig = false;
  personenLaden(app, (p) => { personen = p; personenFertig = true; zeichnen(); })
    .catch((e) => { personenFertig = true; console.warn('Personen nicht geladen', e); zeichnen(); });
  try {
    await datenLaden(app, (d) => { daten = d; zeichnen(); });
  } catch (e) {
    if (!daten) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
  }
}
