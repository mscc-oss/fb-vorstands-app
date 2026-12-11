// Gemeinsame Bausteine der Ansichten: Daten laden, Formulare im Dialog, Aufgaben-Zeilen, Fälligkeiten
import { html, raw, setHtml, icon, openModal, toast, showError, formData, confirmDialog, on, notice } from '../ui.js';
import { BEREICHE } from '../vorstand/schema.js';
import { alsDatum, alsIso, tageBis } from '../vorstand/logik.js';
import { fDateNoYear, fEventWhen, fWeekdayShort, fMonthShort } from '../lib/dates.js';
import { DATEN_BLAETTER } from '../backend/backend.js';

/* ------------------------------------------------------------------ Daten */

/** Schlüssel im Zwischenspeicher: enthält die Blätter, damit nach einem Update kein Stand im alten Aufbau erscheint */
export const DATEN_SCHLUESSEL = `daten:${DATEN_BLAETTER.join(',')}`;

/** Jedes Blatt als Liste, auch wenn es (noch) fehlt; `_fehlend` nennt Blätter, die in der Tabelle fehlen */
const vollstaendig = (d) => ({
  ...Object.fromEntries(DATEN_BLAETTER.map((b) => [b, Array.isArray(d?.[b]) ? d[b] : []])),
  _fehlend: Array.isArray(d?._fehlend) ? d._fehlend : [],
});

/** Alle Vorstand-Daten (eine Anfrage); onData({ Aufgaben, Sitzungen, Tagesordnung, Beschluesse, Zimmer, Fristen, _fehlend }) */
export function datenLaden(app, onData) {
  return app.load(DATEN_SCHLUESSEL, () => app.backend.daten(), (d, info) => onData(vollstaendig(d), info), { maxAge: 20_000 });
}

/** Hinweis, wenn in „Vorstand-Daten“ Blätter fehlen (ältere Tabelle) – Admins ergänzen sie in der Einrichtung (V13) */
export function fehltBlattHinweis(app, fehlend) {
  if (!fehlend?.length) return '';
  const namen = fehlend.map((b) => `„${b}“`).join(', ');
  return notice('gold', `In „Vorstand-Daten“ ${fehlend.length === 1 ? 'fehlt das Blatt' : 'fehlen die Blätter'} ${namen}`,
    app.isAdmin() ? 'Die Tabelle stammt aus einer älteren Version der App. In der Einrichtung lässt sich das mit einem Klick ergänzen.'
      : 'Die Tabelle stammt aus einer älteren Version der App. Ein Admin kann das in der Einrichtung mit einem Klick ergänzen.',
    app.isAdmin() ? html`<a class="btn btn-sm" href="#/einrichtung">${icon('tool', 'icon-sm')}Zur Einrichtung</a>` : '');
}

/** Der Vorstand mit Namen und Ämtern */
export function personenLaden(app, onData) {
  return app.load('personen', () => app.backend.personen(), onData, { maxAge: 6 * 3600_000 });
}

/** Nach einer Änderung: Zwischenspeicher vergessen, Meldung zeigen, Seite neu aufbauen */
export async function nachAenderung(app, text = '') {
  await app.forget(DATEN_SCHLUESSEL);
  if (text) toast(text);
  app.refresh();
}

/** Fehler beim Speichern zeigen; bei einem Konflikt gleich den neuen Stand laden */
export async function speicherFehler(app, err) {
  showError(err);
  if (err?.code === 'konflikt') await nachAenderung(app);
}

/* ------------------------------------------------------------------ Personen */

export function personVon(email, personen = []) {
  const e = String(email || '').toLowerCase();
  return personen.find((p) => p.email === e) || { email: e, name: e, amt: '' };
}

export const nameVon = (email, personen = []) => (email ? personVon(email, personen).name || email : '');

/* ------------------------------------------------------------------ Datum */

/** Fälligkeit als Text mit Farbe: rot = überfällig oder heute, gold = in den nächsten 7 Tagen */
export function faelligkeit(v, { erledigt = false } = {}) {
  if (erledigt) return null;
  const t = tageBis(v);
  if (t === null) return null;
  if (t < -1) return { text: `seit ${-t} Tagen fällig`, kind: 'red' };
  if (t === -1) return { text: 'seit gestern fällig', kind: 'red' };
  if (t === 0) return { text: 'heute fällig', kind: 'red' };
  if (t === 1) return { text: 'morgen fällig', kind: 'gold' };
  if (t <= 7) return { text: `in ${t} Tagen fällig`, kind: 'gold' };
  return { text: `bis ${fDateNoYear(alsDatum(v))}`, kind: '' };
}

export function faelligMeta(v, opts) {
  const f = faelligkeit(v, opts);
  return f ? html`<span class="due due-${f.kind || 'plain'}">${icon('clock')}${f.text}</span>` : '';
}

export function datumBlock(v) {
  const d = alsDatum(v);
  if (!d) return html`<div class="date-block"><span class="d">–</span></div>`;
  return html`<div class="date-block"><span class="wd">${fWeekdayShort(d)}</span><span class="d">${d.getDate()}</span><span class="m">${fMonthShort(d)}</span></div>`;
}

export const terminZeit = (t) => fEventWhen({ start: t.beginn, end: t.ende, allDay: t.ganztags });

/* ------------------------------------------------------------------ Formulare */

let feldNr = 0;
const fid = (name) => `f-${name}-${++feldNr}`;

export function eingabe(name, label, { wert = '', typ = 'text', pflicht = false, hint = '', step = '', platzhalter = '', liste = '' } = {}) {
  const id = fid(name);
  return html`<div class="field">
    <label for="${id}">${label}${pflicht ? html`<span class="pflicht" aria-hidden="true"> *</span>` : ''}</label>
    <input class="input" id="${id}" name="${name}" type="${typ}" value="${wert ?? ''}"${pflicht ? raw(' required') : ''}${step ? raw(` step="${step}"`) : ''}${platzhalter ? html` placeholder="${platzhalter}"` : ''}${liste ? html` list="${liste}"` : ''}${typ === 'email' ? raw(' autocomplete="email"') : ''}>
    ${hint ? html`<span class="hint">${hint}</span>` : ''}
  </div>`;
}

export function auswahl(name, label, optionen, { wert = '', leer = null, hint = '' } = {}) {
  const id = fid(name);
  const opts = optionen.map((o) => (typeof o === 'string' ? { wert: o, text: o } : o));
  const vorhanden = opts.some((o) => o.wert === wert);
  return html`<div class="field">
    <label for="${id}">${label}</label>
    <select class="select" id="${id}" name="${name}">
      ${leer !== null ? html`<option value="">${leer}</option>` : ''}
      ${!vorhanden && wert ? html`<option value="${wert}" selected>${wert}</option>` : ''}
      ${opts.map((o) => html`<option value="${o.wert}"${o.wert === wert ? raw(' selected') : ''}>${o.text}</option>`)}
    </select>
    ${hint ? html`<span class="hint">${hint}</span>` : ''}
  </div>`;
}

export function textfeld(name, label, { wert = '', zeilen = 4, hint = '', platzhalter = '', pflicht = false } = {}) {
  const id = fid(name);
  return html`<div class="field">
    <label for="${id}">${label}${pflicht ? html`<span class="pflicht" aria-hidden="true"> *</span>` : ''}</label>
    <textarea class="textarea" id="${id}" name="${name}" rows="${zeilen}"${pflicht ? raw(' required') : ''}${platzhalter ? html` placeholder="${platzhalter}"` : ''}>${wert ?? ''}</textarea>
    ${hint ? html`<span class="hint">${hint}</span>` : ''}
  </div>`;
}

export function haken(name, label, { an = false, hint = '' } = {}) {
  return html`<label class="checkbox field"><input type="checkbox" name="${name}"${an ? raw(' checked') : ''}><span>${label}${hint ? html`<br><span class="hint">${hint}</span>` : ''}</span></label>`;
}

export function personAuswahl(name, label, personen, wert, { leer = '– offen –' } = {}) {
  const opts = personen.map((p) => ({ wert: p.email, text: p.amt ? `${p.name} (${p.amt})` : p.name }));
  return auswahl(name, label, opts, { wert: String(wert || '').toLowerCase(), leer });
}

/**
 * Formular im Dialog. speichern(daten) schreibt und baut die Seite neu auf; danach schließt der Dialog.
 * Pflichtfelder werden vorher geprüft. Bei einem Konflikt (jemand war schneller) schließt der Dialog und die Seite
 * zeigt den neuen Stand; andere Fehler bleiben im Dialog, damit nichts Getipptes verloren geht.
 */
export function formDialog(app, { titel, inhalt, speichernText = 'Speichern', speichern, loeschen = null, onOpen = null }) {
  const form = document.createElement('form');
  form.className = 'dialog-form';
  form.noValidate = true;
  setHtml(form, inhalt);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    form.closest('.modal')?.querySelector('.modal-foot .btn-primary')?.click();
  });
  form.addEventListener('input', (e) => e.target.classList?.remove('invalid'));
  const ausfuehren = async (fn, close) => {
    try {
      await fn();
    } catch (e) {
      if (e?.code !== 'konflikt') throw e;
      showError(e);
      close();
      await nachAenderung(app);
    }
  };
  const actions = [];
  if (loeschen) {
    actions.push({
      label: loeschen.label || 'Löschen',
      kind: 'danger',
      onClick: async (_, close) => {
        if (!(await confirmDialog(loeschen.frage || 'Wirklich löschen?', { ok: loeschen.label || 'Löschen', danger: true }))) return false;
        await ausfuehren(loeschen.fn, close);
        return undefined;
      },
    });
  }
  actions.push({ label: 'Abbrechen', kind: 'ghost', value: null });
  actions.push({
    label: speichernText,
    kind: 'primary',
    onClick: async (_, close) => {
      const fehlt = [...form.querySelectorAll('[required]')].find((el) => !String(el.value).trim());
      if (fehlt) {
        fehlt.classList.add('invalid');
        fehlt.focus();
        toast('Bitte die Pflichtfelder (*) ausfüllen.', { type: 'err' });
        return false;
      }
      await ausfuehren(() => speichern(formData(form), form), close);
      return undefined;
    },
  });
  return openModal({ title: titel, body: form, actions, onOpen: (_, close) => onOpen?.(form, close) });
}

/* ------------------------------------------------------------------ Aufgaben */

export function aufgabeDialog(app, { aufgabe = null, vorgaben = {}, personen = [] } = {}) {
  const a = aufgabe || { status: 'offen', prioritaet: 'normal', bereich: 'Allgemein', verantwortlich: app.user.email, ...vorgaben };
  const inhalt = html`
    ${eingabe('titel', 'Was ist zu tun?', { wert: a.titel || '', pflicht: true })}
    ${textfeld('beschreibung', 'Einzelheiten', { wert: a.beschreibung || '', zeilen: 3 })}
    <div class="form-grid cols-2">
      ${personAuswahl('verantwortlich', 'Wer kümmert sich?', personen, a.verantwortlich)}
      ${eingabe('faellig', 'Bis wann?', { wert: alsIso(a.faellig), typ: 'date' })}
      ${auswahl('bereich', 'Bereich', BEREICHE, { wert: a.bereich || 'Allgemein' })}
      ${auswahl('prioritaet', 'Priorität', ['hoch', 'normal', 'niedrig'], { wert: a.prioritaet || 'normal' })}
      ${auswahl('status', 'Stand', ['offen', 'in Arbeit', 'erledigt'], { wert: a.status || 'offen' })}
    </div>`;
  return formDialog(app, {
    titel: aufgabe ? 'Aufgabe bearbeiten' : 'Neue Aufgabe',
    inhalt,
    speichernText: aufgabe ? 'Speichern' : 'Anlegen',
    loeschen: aufgabe ? {
      frage: `„${a.titel}“ löschen? Sie verschwindet aus der App; in der Tabelle bleibt sie als archiviert nachvollziehbar.`,
      fn: async () => {
        await app.backend.archivieren('Aufgaben', a.id, { stand: a.geaendert, zeile: a._zeile });
        await nachAenderung(app, 'Aufgabe gelöscht');
      },
    } : null,
    speichern: async (d) => {
      if (aufgabe) await app.backend.aendern('Aufgaben', a.id, d, { stand: a.geaendert, zeile: a._zeile });
      else await app.backend.anlegen('Aufgaben', { ...vorgaben, ...d });
      await nachAenderung(app, aufgabe ? 'Gespeichert' : 'Aufgabe angelegt');
    },
  });
}

export function aufgabeZeile(a, personen, { zeigeWer = true } = {}) {
  const erledigt = a.status === 'erledigt';
  return html`<div class="card task${erledigt ? ' done' : ''}${a.prioritaet === 'hoch' && !erledigt ? ' prio-hoch' : ''}">
    <button type="button" class="task-check${a.status === 'in Arbeit' ? ' laeuft' : ''}" data-erledigt="${a.id}" aria-pressed="${erledigt}"
      aria-label="${erledigt ? 'Wieder öffnen' : 'Als erledigt abhaken'}: ${a.titel}" title="${erledigt ? 'Wieder öffnen' : 'Abhaken'}">${icon('check')}</button>
    <button type="button" class="task-main" data-aufgabe="${a.id}">
      <span class="task-title">${a.titel}</span>
      <span class="meta">
        ${zeigeWer && a.verantwortlich ? html`<span>${icon('user')}${nameVon(a.verantwortlich, personen)}</span>` : ''}
        ${faelligMeta(a.faellig, { erledigt })}
        ${a.status === 'in Arbeit' ? html`<span>${icon('refresh')}in Arbeit</span>` : ''}
        ${a.bereich && a.bereich !== 'Allgemein' ? html`<span>${icon('tag')}${a.bereich}</span>` : ''}
        ${a.prioritaet === 'hoch' && !erledigt ? html`<span class="due-red">${icon('flag')}wichtig</span>` : ''}
      </span>
    </button>
  </div>`;
}

/** Klicks auf Aufgaben-Zeilen: Haken = erledigt/wieder offen, Zeile = bearbeiten. holen() liefert { aufgaben, personen }. */
export function aufgabenBedienen(el, app, holen) {
  on(el, 'click', '[data-erledigt]', async (e, btn) => {
    const a = holen().aufgaben.find((x) => x.id === btn.dataset.erledigt);
    if (!a || btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('busy');
    try {
      const wieder = a.status === 'erledigt';
      await app.backend.aendern('Aufgaben', a.id, { status: wieder ? 'offen' : 'erledigt' }, { stand: a.geaendert, zeile: a._zeile });
      await nachAenderung(app, wieder ? 'Wieder offen' : 'Erledigt – gut gemacht!');
    } catch (err) {
      btn.disabled = false;
      btn.classList.remove('busy');
      await speicherFehler(app, err);
    }
  });
  on(el, 'click', '[data-aufgabe]', (e, btn) => {
    const { aufgaben, personen } = holen();
    const a = aufgaben.find((x) => x.id === btn.dataset.aufgabe);
    if (a) aufgabeDialog(app, { aufgabe: a, personen });
  });
}

/* ------------------------------------------------------------------ Sonstiges */

/** mailto-Link (Adressen unverändert, Betreff und Text kodiert) */
export function mailLink(an, betreff, text) {
  return `mailto:${an.filter(Boolean).join(',')}?subject=${encodeURIComponent(betreff)}&body=${encodeURIComponent(text)}`;
}

/** Hinweis, wenn eine Datenquelle noch nicht eingetragen ist */
export function fehltHinweis(app, was) {
  return html`<div class="notice notice-gold">${icon('info')}<div class="grow"><h3>${was} ist noch nicht eingetragen</h3>
    <p>Das erledigen die Admins in der Einrichtung.</p>
    ${app.isAdmin() ? html`<p><a class="btn btn-sm" href="#/einrichtung">${icon('tool', 'icon-sm')}Zur Einrichtung</a></p>` : ''}</div></div>`;
}
