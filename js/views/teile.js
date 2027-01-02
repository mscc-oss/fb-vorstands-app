// Gemeinsame Bausteine der Ansichten: Daten laden, Formulare im Dialog, Aufgaben-Zeilen, Fälligkeiten
import { html, raw, setHtml, icon, openModal, toast, showError, formData, confirmDialog, on, notice } from '../ui.js';
import { BEREICHE } from '../vorstand/schema.js';
import { alsDatum, alsIso, tageBis, topsAusText, textAusTops, topsVon, STANDARDPUNKTE } from '../vorstand/logik.js';
import { topsAusNachricht } from '../vorstand/nachricht.js';
import { norm } from '../lib/text.js';
import { abschnittLink, dokAbsaetze } from '../vorstand/protokolldok.js';
import { missingScopes } from '../auth.js';
import { fDateNoYear, fEventWhen, fWeekdayShort, fMonthShort } from '../lib/dates.js';
import { DATEN_BLAETTER } from '../backend/backend.js';

/* ------------------------------------------------------------------ Daten */

/** Schlüssel im Zwischenspeicher: enthält die Blätter, damit nach einem Update kein Stand im alten Aufbau erscheint */
export const DATEN_SCHLUESSEL = `daten:${DATEN_BLAETTER.join(',')}`;
/** dasselbe für die Finanzen: seit V25 mit den eingelesenen Kontoauszügen, seit V26 mit ihren Kategorien, seit V28 mit den eigenen Stichworten und dem Stand der Regeln – ein Stand ohne sie gehört nicht mehr dazu */
export const FINANZEN_SCHLUESSEL = 'finanzen:Stand,Kategorien,Jahre,Kontoauszuege(kategorien,regeln),Stichworte';

/** Jedes Blatt als Liste, auch wenn es (noch) fehlt; `_fehlend` nennt Blätter, die in der Tabelle fehlen, `_kurz` Blätter mit einer älteren Kopfzeile */
const vollstaendig = (d) => ({
  ...Object.fromEntries(DATEN_BLAETTER.map((b) => [b, Array.isArray(d?.[b]) ? d[b] : []])),
  _fehlend: Array.isArray(d?._fehlend) ? d._fehlend : [],
  _kurz: Array.isArray(d?._kurz) ? d._kurz : [],
});

/** Alle Vorstand-Daten (eine Anfrage); onData({ Aufgaben, Sitzungen, Tagesordnung, Beschluesse, Zimmer, Fristen, _fehlend }) */
export function datenLaden(app, onData) {
  return app.load(DATEN_SCHLUESSEL, () => app.backend.daten(), (d, info) => onData(vollstaendig(d), info), { maxAge: 20_000 });
}

/**
 * Hinweis, wenn in „Vorstand-Daten“ Blätter fehlen oder einem Blatt hinten neue Spalten fehlen (ältere Tabelle) –
 * Admins ergänzen beides in der Einrichtung mit einem Klick (V13)
 */
export function fehltBlattHinweis(app, fehlend = [], kurz = []) {
  if (!fehlend?.length && !kurz?.length) return '';
  const namen = (l) => l.map((b) => `„${b}“`).join(', ');
  const titel = fehlend?.length ? `In „Vorstand-Daten“ ${fehlend.length === 1 ? 'fehlt das Blatt' : 'fehlen die Blätter'} ${namen(fehlend)}`
    : `In „Vorstand-Daten“ fehlen neue Spalten (${kurz.length === 1 ? 'Blatt' : 'Blätter'} ${namen(kurz)})`;
  const auch = fehlend?.length && kurz?.length ? ` Außerdem fehlen neue Spalten in ${namen(kurz)}.` : '';
  return notice('gold', titel,
    `Die Tabelle stammt aus einer älteren Version der App.${auch} ${app.isAdmin() ? 'In der Einrichtung lässt sich das mit einem Klick ergänzen.'
      : 'Ein Admin kann das in der Einrichtung mit einem Klick ergänzen.'}`,
    app.isAdmin() ? html`<a class="btn btn-sm" href="#/einrichtung">${icon('tool', 'icon-sm')}Zur Einrichtung</a>` : '');
}

/** Der Vorstand mit Namen und Ämtern */
export function personenLaden(app, onData) {
  return app.load('personen', () => app.backend.personen(), onData, { maxAge: 6 * 3600_000 });
}

/**
 * Nach einer Änderung: Zwischenspeicher vergessen, Meldung zeigen, Seite neu aufbauen. `daten`: frischer Stand, den das
 * Speichern ohnehin gelesen hat – dann zeigt die Seite ihn sofort, ohne erneut zu laden (V18).
 */
export async function nachAenderung(app, text = '', { daten = null } = {}) {
  if (daten) await app.remember(DATEN_SCHLUESSEL, daten);
  else await app.forget(DATEN_SCHLUESSEL);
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

/** Rückfrage, bevor Eingaben verloren gehen (V15) – nur wenn wirklich etwas eingegeben wurde */
export const verwerfenFragen = (geaendert) => !geaendert || confirmDialog('Was du eingegeben hast, ist noch nicht gespeichert.',
  { title: 'Eingaben verwerfen?', ok: 'Verwerfen', danger: true, abbrechen: 'Weiter bearbeiten' });

/**
 * Formular im Dialog. speichern(daten) schreibt und baut die Seite neu auf; danach schließt der Dialog.
 * Pflichtfelder werden vorher geprüft. Bei einem Konflikt (jemand war schneller) schließt der Dialog und die Seite
 * zeigt den neuen Stand; andere Fehler bleiben im Dialog, damit nichts Getipptes verloren geht. Schließen über
 * Hintergrund, Esc, × oder „Abbrechen“ fragt nach, sobald etwas eingegeben wurde (V15).
 * onOpen(form, close, merken): `merken()` zählt eine Änderung, die nicht per Tastatur kam (etwa ein eingefügter Vorschlag).
 */
export function formDialog(app, { titel, inhalt, speichernText = 'Speichern', speichern, loeschen = null, onOpen = null, breit = false }) {
  const form = document.createElement('form');
  form.className = 'dialog-form';
  form.noValidate = true;
  setHtml(form, inhalt);
  let geaendert = false;
  const merken = () => { geaendert = true; };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    form.closest('.modal')?.querySelector('.modal-foot .btn-primary')?.click();
  });
  form.addEventListener('input', (e) => { e.target.classList?.remove('invalid'); merken(); });
  form.addEventListener('change', merken);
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
  actions.push({ label: 'Abbrechen', kind: 'ghost', value: null, onClick: async () => ((await verwerfenFragen(geaendert)) ? undefined : false) });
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
  return openModal({
    title: titel, body: form, actions, breit, vorSchliessen: () => verwerfenFragen(geaendert), onOpen: (_, close) => onOpen?.(form, close, merken),
  });
}

/* ------------------------------------------------------------------ Schnelleingaben (V15) */

/** Auswahl ohne Beschriftung über dem Feld – für Zeilen in Listen; die Beschriftung liest der Screenreader */
export function personFeld(name, label, personen, wert, { leer = '– offen –' } = {}) {
  const w = String(wert || '').toLowerCase();
  const vorhanden = personen.some((p) => p.email === w);
  return html`<select class="select" name="${name}" aria-label="${label}">
    <option value="">${leer}</option>
    ${!vorhanden && w ? html`<option value="${w}" selected>${w}</option>` : ''}
    ${personen.map((p) => html`<option value="${p.email}"${p.email === w ? raw(' selected') : ''}>${p.amt ? `${p.name} (${p.amt})` : p.name}</option>`)}
  </select>`;
}

/** Aus einem html-Baustein ein Element machen (zum Anhängen neuer Zeilen) */
export function element(baustein) {
  const box = document.createElement('div');
  setHtml(box, baustein);
  return box.firstElementChild;
}

/**
 * Mehrere Aufgaben in einem Fenster (V15): je Zeile Was, Wer, bis wann. Beim Tippen entsteht die nächste Zeile von
 * selbst; Enter springt dorthin, Enter in einer leeren Zeile legt alle an.
 */
export function aufgabenFenster(app, { personen = [], vorgaben = {} } = {}) {
  const zeile = () => html`<div class="af-zeile leer">
    <input class="input" name="titel" placeholder="Was ist zu tun?" aria-label="Was ist zu tun?" autocomplete="off" enterkeyhint="next">
    <div class="af-details">
      ${personFeld('verantwortlich', 'Wer kümmert sich?', personen, vorgaben.verantwortlich ?? app.user.email)}
      <input class="input" type="date" name="faellig" aria-label="Bis wann?" title="Bis wann?">
    </div>
  </div>`;
  const inhalt = html`
    <div class="af-zeilen" data-zeilen>${zeile()}</div>
    <p class="hint" style="margin:.25rem 0 .875rem">Enter springt in die nächste Zeile, Enter in einer leeren Zeile legt alles an.</p>
    ${auswahl('bereich', 'Bereich', BEREICHE, { wert: vorgaben.bereich || 'Allgemein' })}`;
  return formDialog(app, {
    titel: 'Neue Aufgaben',
    inhalt,
    speichernText: 'Anlegen',
    onOpen: (form) => {
      const box = form.querySelector('[data-zeilen]');
      form.addEventListener('input', (e) => {
        const z = e.target.closest('.af-zeile');
        if (!z || e.target.name !== 'titel') return;
        z.classList.toggle('leer', !e.target.value.trim());
        if (z === box.lastElementChild && e.target.value.trim()) box.appendChild(element(zeile()));
      });
      // Enter: in die nächste Zeile; in einer leeren Zeile alles anlegen (ein Formular mit mehreren Feldern und ohne
      // eigenen Absende-Knopf schickt der Browser bei Enter nicht von selbst ab)
      form.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.target.name !== 'titel') return;
        e.preventDefault();
        if (e.target.value.trim()) e.target.closest('.af-zeile').nextElementSibling?.querySelector('[name=titel]')?.focus();
        else form.closest('.modal')?.querySelector('.modal-foot .btn-primary')?.click();
      });
    },
    speichern: async (d, form) => {
      const liste = [...form.querySelectorAll('.af-zeile')].map((z) => ({
        titel: z.querySelector('[name=titel]').value.trim(),
        verantwortlich: z.querySelector('[name=verantwortlich]').value,
        faellig: z.querySelector('[name=faellig]').value,
      })).filter((a) => a.titel);
      if (!liste.length) {
        form.querySelector('[name=titel]').classList.add('invalid');
        throw Object.assign(new Error('Bitte mindestens eine Aufgabe eintragen.'), { code: 'eingabe' });
      }
      await app.backend.anlegenMehrere('Aufgaben', liste.map((a) => ({ status: 'offen', prioritaet: 'normal', ...vorgaben, ...a, bereich: d.bereich })));
      await nachAenderung(app, liste.length === 1 ? 'Aufgabe angelegt' : `${liste.length} Aufgaben angelegt`);
    },
  });
}

/** Feld, in das nach dem Neuzeichnen wieder geschrieben wird – so lassen sich Punkte hintereinander einreichen.
 * Gilt einige Sekunden, weil eine Seite nach dem Speichern auch zweimal zeichnen kann (Daten, dann Personen). */
let punktFokus = { id: '', bis: 0 };

/** „Punkt einreichen“ ohne Dialog: tippen, Enter. Mehrere Punkte durch Zeilenumbruch (beim Einfügen). */
export const punktFormular = (sitzungId, { platzhalter = 'Punkt einreichen, z. B. Kassenbericht (15)' } = {}) => html`
  <form class="schnell" data-punkt="${sitzungId}" novalidate>
    <input class="input" name="punkt" placeholder="${platzhalter}" aria-label="Punkt für die Tagesordnung" autocomplete="off" enterkeyhint="send">
    <button class="btn" type="submit">${icon('plus', 'icon-sm')}<span>Einreichen</span></button>
  </form>`;

/** Nach dem Zeichnen: war gerade ein Punkt eingereicht, gleich wieder ins Feld */
export function punktFokusSetzen(el) {
  if (!punktFokus.id || Date.now() > punktFokus.bis) return;
  el.querySelector(`[data-punkt="${CSS.escape(punktFokus.id)}"] input`)?.focus({ preventScroll: true });
}

/** Punkte ans Ende der Tagesordnung; steht dort „Verschiedenes“, bleibt es am Ende. `liste`: die bisherige Tagesordnung der Sitzung */
async function punkteAnhaengen(app, sitzungId, liste, neu) {
  const letzter = liste[liste.length - 1];
  const ende = letzter && STANDARDPUNKTE.ende.some((p) => norm(p) === norm(letzter.titel)) ? letzter : null;
  const ab = ende ? Number(ende.nr) || liste.length : liste.length + 1;
  await app.backend.anlegenMehrere('Tagesordnung', neu.map((t, i) => ({ ...t, sitzungId, nr: String(ab + i), eingereichtVon: app.user.email })));
  if (ende) {
    await app.backend.aendern('Tagesordnung', ende.id, { nr: String(ab + neu.length) }, { stand: ende.geaendert, zeile: ende._zeile })
      .catch((err) => console.warn('„Verschiedenes“ nicht ans Ende gerückt', err));
  }
  tagesordnungNachziehen(app, sitzungId);
}

/**
 * Eine kopierte Nachricht (WhatsApp) in ein Textfeld mit einem Punkt je Zeile einfügen (V31): nur die Punkte, ohne
 * Begrüßung, Termin und Einwahl. Einzelne Zeilen fügt der Browser wie immer ein.
 */
export function nachrichtEinfuegen(feld, merken = () => {}) {
  feld.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text/plain') || '';
    if (!/\n/.test(text.trim())) return;
    const { punkte, weggelassen } = topsAusNachricht(text);
    if (!punkte.length) return;
    e.preventDefault();
    const da = feld.value.split(/\r?\n/).map((z) => z.trim()).filter(Boolean);
    const neu = punkte.filter((p) => !topsAusText(da.join('\n')).some((t) => norm(t.titel) === norm(p.titel)));
    feld.value = [...da, ...(neu.length ? [textAusTops(neu)] : [])].join('\n');
    merken();
    if (weggelassen) toast(`${punkte.length} ${punkte.length === 1 ? 'Punkt' : 'Punkte'} erkannt, der Rest der Nachricht bleibt weg`, { type: 'info' });
  });
}

/** Mehrere Punkte in einem Fenster, z. B. aus der WhatsApp-Gruppe (V31); schon Vorhandenes lässt es weg */
function punkteFenster(app, sitzungId, holen, text = '') {
  return formDialog(app, {
    titel: 'Punkte aus WhatsApp',
    inhalt: textfeld('tops', 'Punkte', {
      wert: textAusTops(topsAusNachricht(text).punkte), zeilen: 8, platzhalter: 'Nachricht hier einfügen',
      hint: 'Nachricht in WhatsApp kopieren und hier einfügen. Die App übernimmt die Punkte – einer je Zeile – und lässt Begrüßung, Termin und Einwahl weg.',
    }),
    speichernText: 'Einreichen',
    onOpen: (form, close, merken) => {
      nachrichtEinfuegen(form.elements.tops, merken);
      if (text) merken();
    },
    speichern: async (d) => {
      const liste = topsVon(holen() || [], sitzungId);
      const alle = topsAusText(d.tops);
      if (!alle.length) throw Object.assign(new Error('Bitte mindestens einen Punkt eintragen.'), { code: 'eingabe' });
      const neu = alle.filter((t) => !liste.some((x) => norm(x.titel) === norm(t.titel)));
      const doppelt = alle.length - neu.length;
      if (!neu.length) { toast('Diese Punkte stehen schon auf der Tagesordnung', { type: 'info' }); return; }
      await punkteAnhaengen(app, sitzungId, liste, neu);
      await nachAenderung(app, `${neu.length === 1 ? 'Punkt' : `${neu.length} Punkte`} eingereicht${doppelt ? `, ${doppelt} ${doppelt === 1 ? 'stand' : 'standen'} schon da` : ''}`);
    },
  });
}

/**
 * Eingereichte Punkte anhängen; steht „Verschiedenes“ am Ende, bleibt es dort. holen() liefert die Tagesordnung.
 * Mehrere Zeilen ins Feld eingefügt: ein Fenster mit den erkannten Punkten, zum Prüfen vor dem Einreichen (V31).
 */
export function punkteEinreichenBedienen(el, app, holen) {
  on(el, 'paste', '[data-punkt] input', (e, feld) => {
    const text = e.clipboardData?.getData('text/plain') || '';
    if (!/\n/.test(text.trim()) || !topsAusNachricht(text).punkte.length) return;
    e.preventDefault();
    punkteFenster(app, feld.closest('[data-punkt]').dataset.punkt, holen, text);
  });
  on(el, 'click', '[data-action=punkte-einfuegen]', (e, b) => punkteFenster(app, b.dataset.sitzung, holen));
  on(el, 'submit', '[data-punkt]', async (e, form) => {
    e.preventDefault();
    const feld = form.elements.punkt;
    const neu = topsAusText(feld.value);
    if (!neu.length) { feld.focus(); return; }
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const sitzungId = form.dataset.punkt;
      await punkteAnhaengen(app, sitzungId, topsVon(holen() || [], sitzungId), neu);
      punktFokus = { id: sitzungId, bis: Date.now() + 4000 };
      await nachAenderung(app, neu.length === 1 ? 'Punkt eingereicht' : `${neu.length} Punkte eingereicht`);
    } catch (err) {
      btn.disabled = false;
      await speicherFehler(app, err);
    }
  });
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

/* ------------------------------------------------------------------ Protokoll-Dokument (V16) */

export const DOCS_SCOPE = 'https://www.googleapis.com/auth/documents';

/** Fehlt der Zugriff auf Google Docs? (Wer vor V16 angemeldet war, muss einmal neu zustimmen.) */
const docsRechtFehlt = (e = null) => (e
  ? e.code === 'scope' || (e.status === 403 && /insufficient|scope/i.test(`${e.message} ${e.reason}`))
  : missingScopes([DOCS_SCOPE]).length > 0);

/** Warum das Protokoll-Dokument nicht geschrieben wurde – in der App ist dann trotzdem alles gespeichert */
export function dokHinweis(e) {
  const text = `${e?.message || ''} ${e?.reason || ''}`;
  if (e?.code === 'dokFremd') return `${e.message} Diesen Teil hat die App nicht überschrieben – bitte dort aufräumen; beim nächsten Speichern trägt sie ihn wieder ein.`;
  if (docsRechtFehlt(e)) return 'Für das Protokoll-Dokument bitte einmal neu anmelden und den Zugriff auf Google Docs erlauben.';
  if (e?.status === 403 && /not enabled|has not been used|disabled/i.test(text)) {
    return 'Die Google-Docs-Schnittstelle ist im Cloud-Projekt noch nicht eingeschaltet – das erledigen die Admins.';
  }
  if (e?.status === 404 || e?.status === 403) return 'Das Protokoll-Dokument ist für dich nicht erreichbar – die Admins prüfen es in der Einrichtung.';
  if (e?.status === 400 && /revision/i.test(text)) return 'Im Protokoll-Dokument wird gerade geschrieben. Beim nächsten Speichern trägt die App alles nach.';
  return e?.message || String(e);
}

/** Tagesordnung im Protokoll-Dokument nachziehen, ohne auf Google zu warten – das nächste Speichern holt Versäumtes nach */
export function tagesordnungNachziehen(app, sitzungId) {
  app.backend.tagesordnungNachziehen?.(sitzungId)?.catch((e) => console.warn('Tagesordnung im Protokoll-Dokument nicht nachgezogen', e));
}

/** Meldung, wenn das Protokoll-Dokument nicht nachgezogen wurde; fehlt nur der Zugriff, gleich mit „Neu anmelden“ */
export function dokFehlerMelden(app, e, vorne = 'In der App gespeichert, das Protokoll-Dokument aber nicht') {
  const recht = docsRechtFehlt(e);
  toast(e?.code === 'dokFremd' ? dokHinweis(e) : `${vorne}: ${dokHinweis(e)}`, {
    type: 'err', timeout: 9000,
    ...(recht && app.mode === 'google' ? { action: 'Neu anmelden', onAction: () => app.relogin({ consent: true }) } : {}),
  });
}

/** Hinweis für alle, die vor V16 angemeldet waren: ohne Zugriff auf Google Docs kann die App nicht mitschreiben */
export function docsRechtHinweis(app) {
  if (app.mode !== 'google' || !app.cfg?.protokollDoc || !docsRechtFehlt()) return '';
  return notice('gold', 'Zugriff auf Google Docs fehlt',
    'Damit die App Tagesordnung, Ergebnisse, Beschlüsse und Aufgaben ins Protokoll-Dokument schreibt, melde dich einmal neu an und erlaube den Zugriff.',
    html`<p style="margin:.5rem 0 0"><button type="button" class="btn btn-sm" data-action="docs-anmelden">${icon('refresh', 'icon-sm')}Neu anmelden</button></p>`);
}

/**
 * Wo die gemeinsamen Notizen stehen: Link zum Abschnitt (auch in einem früheren Dokument), in der Demo eine Vorschau;
 * ohne Abschnitt „Abschnitt anlegen“, wenn ein Protokoll-Dokument eingetragen ist
 */
export function notizenKnopf(app, sitzung, { klein = false } = {}) {
  const k = `${klein ? ' btn-sm' : ''} notiz-knopf`;
  if (!sitzung.protokollId) {
    return app.cfg?.protokollDoc
      ? html`<button type="button" class="btn${k}" data-action="abschnitt-anlegen">${icon('file', 'icon-sm')}Abschnitt im Protokoll-Dokument anlegen</button>` : '';
  }
  if (app.mode === 'demo') return html`<button type="button" class="btn${k}" data-action="dok-vorschau">${icon('file', 'icon-sm')}Im Protokoll-Dokument schreiben</button>`;
  return html`<a class="btn${k}" href="${abschnittLink(sitzung.protokollId)}" target="_blank" rel="noopener">${icon('external', 'icon-sm')}Im Protokoll-Dokument schreiben</a>`;
}

/** Demo: so sähe das Protokoll-Dokument aus (in echt öffnet sich Google Docs) */
export async function dokVorschau(app, sitzung = null) {
  const dok = await app.backend.dokument();
  const anker = String(sitzung?.protokollId || '').split('#heading=')[1] || '';
  const body = html`<div class="dok-vorschau">
    <p class="small muted" style="margin-top:0">Demo: In echt öffnet sich hier das Google-Dokument, und alle schreiben gemeinsam darin.</p>
    ${dokAbsaetze(dok).map((a) => {
      if (a.stil === 'TITLE') return html`<h1>${a.text}</h1>`;
      if (a.stil === 'HEADING_2') return html`<h2${a.headingId === anker && anker ? raw(' data-hier') : ''}>${a.text}</h2>`;
      if (a.stil === 'HEADING_3') return html`<h3>${a.text}</h3>`;
      return html`<p class="${a.liste ? 'dok-liste' : ''}">${a.text || raw('&nbsp;')}</p>`;
    })}
  </div>`;
  openModal({
    title: 'Protokoll-Dokument (Demo)', body, breit: true, actions: [{ label: 'Schließen', kind: 'primary' }],
    onOpen: (el) => setTimeout(() => el.querySelector('[data-hier]')?.scrollIntoView({ block: 'start' }), 50),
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
