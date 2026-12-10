// Termine und Fristen: Fristen mit Fälligkeit und Wiederholung; Termine aus dem Vorstandskalender
// (schreiben) und dem Kalender der Verbindung (nur mitlesen)
import { html, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, emptyState, on } from '../ui.js';
import {
  datenLaden, personenLaden, formDialog, eingabe, auswahl, textfeld, haken, personAuswahl, nachAenderung, speicherFehler,
  datumBlock, faelligMeta, nameVon,
} from './teile.js';
import { alsDatum, alsIso, alsUhrzeit, datumMitZeit, fristOffen, fristenSortieren } from '../vorstand/logik.js';
import { BLAETTER, BEREICHE } from '../vorstand/schema.js';
import { fDate, fMonthYear, addDays, fTime, isoDate } from '../lib/dates.js';

const WIEDERHOLUNG = BLAETTER.Fristen.werte.wiederholung;
const TERMINE_KEY = 'termine-90';

async function termineVergessen(app) {
  await Promise.all([app.forget(TERMINE_KEY), app.forget('termine-14')]);
}

function fristDialog(app, { frist = null, personen }) {
  const f = frist || { bereich: 'Allgemein', wiederholung: 'keine', verantwortlich: app.user.email };
  const inhalt = html`
    ${eingabe('titel', 'Frist', { wert: f.titel || '', pflicht: true, platzhalter: 'z. B. Gebäudeversicherung zahlen' })}
    <div class="form-grid cols-2">
      ${eingabe('faellig', 'Fällig am', { wert: alsIso(f.faellig), typ: 'date', pflicht: true })}
      ${auswahl('wiederholung', 'Wiederholung', WIEDERHOLUNG, { wert: f.wiederholung || 'keine' })}
      ${auswahl('bereich', 'Bereich', BEREICHE, { wert: f.bereich || 'Allgemein' })}
      ${personAuswahl('verantwortlich', 'Wer kümmert sich?', personen, f.verantwortlich)}
    </div>
    ${frist ? '' : haken('kalender', 'Im Vorstandskalender eintragen', { an: true, hint: 'als ganztägiger Termin am Fälligkeitstag' })}`;
  return formDialog(app, {
    titel: frist ? 'Frist bearbeiten' : 'Neue Frist',
    inhalt,
    speichernText: frist ? 'Speichern' : 'Anlegen',
    loeschen: frist ? {
      frage: `„${frist.titel}“ löschen?${frist.kalenderId ? ' Der Termin im Vorstandskalender wird ebenfalls gelöscht.' : ''}`,
      fn: async () => {
        await app.backend.fristArchivieren(frist);
        await termineVergessen(app);
        await nachAenderung(app, 'Frist gelöscht');
      },
    } : null,
    speichern: async (d) => {
      const { kalender, ...felder } = d;
      if (frist) await app.backend.fristAendern(frist, felder);
      else await app.backend.fristAnlegen({ ...felder, erledigtAm: '' }, { kalender });
      await termineVergessen(app);
      await nachAenderung(app, frist ? 'Gespeichert' : 'Frist angelegt');
    },
  });
}

function terminDialog(app, { termin = null } = {}) {
  const t = termin || { ganztags: false };
  const letzterTag = t.ganztags && t.ende ? addDays(t.ende, -1) : null;
  const inhalt = html`
    ${eingabe('titel', 'Titel', { wert: t.titel || '', pflicht: true })}
    <div class="form-grid cols-2">
      ${eingabe('datum', 'Datum', { wert: alsIso(t.beginn), typ: 'date', pflicht: true })}
      ${eingabe('bisDatum', 'Bis einschließlich', { wert: letzterTag ? isoDate(letzterTag) : '', typ: 'date', hint: 'nur bei mehreren Tagen' })}
      ${eingabe('von', 'Von', { wert: t.ganztags ? '' : (alsUhrzeit(t.beginn) || '19:00'), typ: 'time' })}
      ${eingabe('bis', 'Bis', { wert: t.ganztags ? '' : alsUhrzeit(t.ende), typ: 'time' })}
    </div>
    ${haken('ganztags', 'Ganztägig', { an: !!t.ganztags })}
    ${eingabe('ort', 'Ort', { wert: t.ort || '' })}
    ${textfeld('beschreibung', 'Beschreibung', { wert: t.beschreibung || '', zeilen: 3 })}`;
  return formDialog(app, {
    titel: termin ? 'Termin bearbeiten' : 'Neuer Termin im Vorstandskalender',
    inhalt,
    speichernText: termin ? 'Speichern' : 'Eintragen',
    onOpen: (form) => {
      const sync = () => {
        const g = form.elements.ganztags.checked;
        for (const n of ['von', 'bis']) form.elements[n].closest('.field').classList.toggle('hidden', g);
        form.elements.bisDatum.closest('.field').classList.toggle('hidden', !g);
      };
      form.elements.ganztags.addEventListener('change', sync);
      sync();
    },
    loeschen: termin ? {
      frage: `Termin „${termin.titel}“ aus dem Vorstandskalender löschen?`,
      fn: async () => {
        await app.backend.terminLoeschen(termin.id);
        await termineVergessen(app);
        await nachAenderung(app, 'Termin gelöscht');
      },
    } : null,
    speichern: async (d) => {
      const basis = { titel: d.titel, ort: d.ort, beschreibung: d.beschreibung };
      let felder;
      if (d.ganztags) {
        felder = { ...basis, ganztags: true, beginn: d.datum, ende: d.bisDatum || d.datum };
      } else {
        // „bis“ vor „von“: über Mitternacht
        const ueberNacht = d.bis && d.von && d.bis <= d.von;
        felder = { ...basis, ganztags: false, beginn: datumMitZeit(d.datum, d.von),
          ende: d.bis ? datumMitZeit(ueberNacht ? isoDate(addDays(alsDatum(d.datum), 1)) : d.datum, d.bis) : '' };
      }
      if (termin) await app.backend.terminAendern(termin.id, felder);
      else await app.backend.terminAnlegen(felder);
      await termineVergessen(app);
      await nachAenderung(app, termin ? 'Gespeichert' : 'Termin eingetragen');
    },
  });
}

const QUELLEN = [{ id: 'alle', label: 'Alle' }, { id: 'vorstand', label: 'Vorstand' }, { id: 'verbindung', label: 'Verbindung' }];

export default async function termine(ctx) {
  const { el, app, query } = ctx;
  const quelle = QUELLEN.some((q) => q.id === query.quelle) ? query.quelle : 'alle';
  setHtml(el, html`
    ${hero('Termine und Fristen', 'Was wann ansteht', html`
      <button class="btn" data-action="frist-neu">${icon('flag', 'icon-sm')}Neue Frist</button>
      <button class="btn btn-primary" data-action="termin-neu">${icon('calendarPlus', 'icon-sm')}Neuer Termin</button>`)}
    <section data-fristen>${sectionTitle('Fristen')}${skeletonList(3)}</section>
    <section>
      ${sectionTitle('Termine der nächsten drei Monate')}
      <div class="chips">${QUELLEN.map((q) => html`<a class="chip" href="#/termine?quelle=${q.id}" aria-current="${q.id === quelle ? 'page' : 'false'}">${q.label}</a>`)}</div>
      <div data-termine>${skeletonList(4)}</div>
    </section>`);

  let daten = null;
  let personen = [];
  let liste = [];

  const fristenZeichnen = () => {
    if (!ctx.alive() || !daten) return;
    const offenListe = fristenSortieren(daten.Fristen.filter(fristOffen));
    const erledigt = daten.Fristen.filter((f) => !fristOffen(f)).sort((a, b) => String(b.erledigtAm).localeCompare(String(a.erledigtAm)));
    const zeile = (f) => html`<div class="card frist${fristOffen(f) ? '' : ' done'}">
      <button type="button" class="frist-main" data-frist="${f.id}">
        <span class="name">${f.titel}</span>
        <span class="meta">
          ${fristOffen(f) ? faelligMeta(f.faellig) : html`<span>${icon('check')}erledigt am ${fDate(alsDatum(f.erledigtAm))}</span>`}
          ${f.wiederholung && f.wiederholung !== 'keine' ? html`<span>${icon('refresh')}${f.wiederholung}</span>` : ''}
          ${f.verantwortlich ? html`<span>${icon('user')}${nameVon(f.verantwortlich, personen)}</span>` : ''}
          ${f.kalenderId ? html`<span>${icon('calendar')}im Kalender</span>` : ''}
          ${f.erledigtAm && fristOffen(f) ? html`<span class="muted">zuletzt erledigt ${fDate(alsDatum(f.erledigtAm))}</span>` : ''}
        </span>
      </button>
      ${fristOffen(f) ? html`<button type="button" class="btn btn-sm btn-green" data-erledigt-frist="${f.id}">${icon('check', 'icon-sm')}Erledigt</button>` : ''}
    </div>`;
    setHtml(el.querySelector('[data-fristen]'), html`
      ${sectionTitle('Fristen')}
      ${offenListe.length ? html`<div class="list">${offenListe.map(zeile)}</div>`
        : html`<div class="card">${emptyState('flag', 'Keine offenen Fristen', 'Wiederkehrende Fristen wie Versicherungen oder Meldungen lassen sich hier anlegen.')}</div>`}
      ${erledigt.length ? html`<details class="erledigt-liste"><summary>Erledigte Fristen (${erledigt.length})</summary><div class="list">${erledigt.map(zeile)}</div></details>` : ''}`);
  };

  const termineZeichnen = () => {
    if (!ctx.alive()) return;
    const sichtbar = liste.filter((t) => quelle === 'alle' || t.quelle === quelle);
    const box = el.querySelector('[data-termine]');
    if (!sichtbar.length) {
      setHtml(box, html`<div class="card">${emptyState('calendar', 'Keine Termine', 'In den nächsten drei Monaten steht nichts im Kalender.')}</div>`);
      return;
    }
    const monate = [];
    for (const t of sichtbar) {
      const m = fMonthYear(t.beginn);
      if (!monate.length || monate[monate.length - 1].m !== m) monate.push({ m, l: [] });
      monate[monate.length - 1].l.push(t);
    }
    setHtml(box, html`${monate.map(({ m, l }) => html`<h3 class="month-label">${m}</h3><div class="list">${l.map((t) => {
      const inhalt = html`${datumBlock(t.beginn)}
        <div class="grow">
          <h3>${t.titel}</h3>
          <div class="meta"><span>${icon('clock')}${t.ganztags ? 'ganztägig' : `${fTime(t.beginn)}–${fTime(t.ende)} Uhr`}</span>${t.ort ? html`<span>${icon('pin')}${t.ort}</span>` : ''}</div>
          <div class="event-badges"><span class="badge ${t.quelle === 'vorstand' ? 'badge-black' : 'badge-outline'}">${t.quelle === 'vorstand' ? 'Vorstand' : 'Verbindung'}</span></div>
        </div>`;
      if (t.quelle === 'vorstand') return html`<button type="button" class="card event clickable" data-termin="${t.id}">${inhalt}</button>`;
      return t.link ? html`<a class="card event" href="${t.link}" target="_blank" rel="noopener">${inhalt}</a>` : html`<div class="card event">${inhalt}</div>`;
    })}</div>`)}`);
  };

  on(el, 'click', '[data-action=frist-neu]', () => fristDialog(app, { personen }));
  on(el, 'click', '[data-action=termin-neu]', () => terminDialog(app));
  on(el, 'click', '[data-frist]', (e, b) => {
    const f = daten?.Fristen.find((x) => x.id === b.dataset.frist);
    if (f) fristDialog(app, { frist: f, personen });
  });
  on(el, 'click', '[data-termin]', (e, b) => {
    const t = liste.find((x) => x.id === b.dataset.termin);
    if (t) terminDialog(app, { termin: t });
  });
  on(el, 'click', '[data-erledigt-frist]', async (e, b) => {
    const f = daten?.Fristen.find((x) => x.id === b.dataset.erledigtFrist);
    if (!f || b.disabled) return;
    b.disabled = true;
    try {
      const neu = await app.backend.fristErledigt(f);
      await termineVergessen(app);
      await nachAenderung(app, neu.wiederholung !== 'keine' ? `Erledigt – nächste Fälligkeit ${fDate(alsDatum(neu.faellig))}` : 'Erledigt');
    } catch (err) {
      b.disabled = false;
      await speicherFehler(app, err);
    }
  });
  on(el, 'click', '[data-action=retry]', () => app.refresh());

  personenLaden(app, (p) => { personen = p; fristenZeichnen(); }).catch((e) => console.warn('Personen nicht geladen', e));
  app.load(TERMINE_KEY, () => app.backend.termine({ bis: addDays(new Date(), 92) }), (l) => { liste = l; termineZeichnen(); }, { maxAge: 5 * 60_000 })
    .catch((e) => { if (ctx.alive() && !liste.length) setHtml(el.querySelector('[data-termine]'), errorBox(e)); });
  try {
    await datenLaden(app, (d) => { daten = d; fristenZeichnen(); });
  } catch (e) {
    if (!daten) setHtml(el.querySelector('[data-fristen]'), html`${sectionTitle('Fristen')}${errorBox(e)}`);
  }
}
