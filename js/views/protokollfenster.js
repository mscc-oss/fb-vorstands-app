// Protokoll in einem Fenster (V15): Anwesenheit, je Punkt Notizen, Ergebnis, Beschlüsse und Aufgaben, weitere Punkte
// und der Stand der Sitzung – ein „Speichern“. Leere Zeilen für neue Beschlüsse, Aufgaben und Punkte stehen schon da;
// sobald man darin tippt, kommt die nächste dazu (kein „Hinzufügen“-Klick).
// Was getippt ist, liegt bis zum Speichern als Entwurf auf diesem Gerät. Hat jemand anderes inzwischen etwas geändert,
// übernimmt das Fenster dessen Stand für alles, was man selbst nicht angefasst hat, und speichert gleich noch einmal;
// nur wenn dasselbe Feld auf beiden Seiten geändert wurde, fragt es nach (Stand-Prüfung V3 bleibt).
import { html, raw, setHtml, icon, openModal, toast, showError, notice, confirmDialog } from '../ui.js';
import { DATEN_SCHLUESSEL, nachAenderung, personFeld, element } from './teile.js';
import { topsVon, beschlussAngenommen, tageBis } from '../vorstand/logik.js';
import { BLAETTER } from '../vorstand/schema.js';
import { local } from '../lib/store.js';

const FELDER = {
  top: ['titel', 'notizen', 'ergebnis'],
  beschluss: ['text', 'ja', 'nein', 'enthaltung', 'angenommen'],
  aufgabe: ['titel', 'verantwortlich', 'faellig'],
};
const STATUS = BLAETTER.Sitzungen.werte.status;
const entwurfSchluessel = (id) => `fbv.entwurf.protokoll.${id}`;

/** Anwesende: E-Mail-Adressen oder Namen, durch Komma getrennt */
const anwesendeVon = (s) => String(s || '').split(/[,;]+/).map((x) => x.trim()).filter(Boolean);

/** Feste Reihenfolge: zuerst der Vorstand in seiner Reihenfolge, dann weitere wie eingetragen */
function anwesendText(liste, personen) {
  const klein = liste.map((x) => x.toLowerCase());
  const vorstand = personen.filter((p) => klein.includes(p.email)).map((p) => p.email);
  const weitere = liste.filter((x) => !personen.some((p) => p.email === x.toLowerCase()));
  return [...vorstand, ...weitere].join(', ');
}

const leereWerte = (art) => Object.fromEntries(FELDER[art].map((f) => [f, '']));
const neu = (art, extra = {}) => ({ id: '', werte: leereWerte(art), orig: leereWerte(art), ...extra });
const hatInhalt = (o) => Object.values(o.werte).some((v) => String(v ?? '').trim());
const zahlFeld = (v) => String(v ?? '').trim();
/** Ohne Stimmen gilt ein festgehaltener Beschluss als angenommen, sonst entscheiden die Stimmen */
const autoErgebnis = (b) => (!zahlFeld(b.werte.ja) && !zahlFeld(b.werte.nein) ? 'ja' : beschlussAngenommen(b.werte.ja, b.werte.nein));

/** Modell aus den geladenen Daten; jedes Objekt kennt seinen Stand (`stand`) und die Werte beim Öffnen (`orig`) */
export function modellAus(daten, sitzungId, personen = []) {
  const s = daten.Sitzungen.find((x) => x.id === sitzungId);
  const obj = (r, art) => {
    const werte = Object.fromEntries(FELDER[art].map((f) => [f, String(r[f] ?? '')]));
    return { id: r.id, stand: r.geaendert, zeile: r._zeile, werte, orig: { ...werte } };
  };
  const anwesend = anwesendText(anwesendeVon(s.anwesend), personen);
  return {
    sitzungId: s.id,
    sitzung: { id: s.id, stand: s.geaendert, zeile: s._zeile, werte: { anwesend, status: s.status || 'geplant' }, orig: { anwesend, status: s.status || 'geplant' } },
    tops: topsVon(daten.Tagesordnung, s.id).map((t) => ({
      ...obj(t, 'top'),
      beschluesse: daten.Beschluesse.filter((b) => b.sitzungId === s.id && b.topId === t.id).map((b) => ({ ...obj(b, 'beschluss'), manuell: true })),
      aufgaben: daten.Aufgaben.filter((a) => a.sitzungId === s.id && a.topId === t.id).map((a) => obj(a, 'aufgabe')),
    })),
  };
}

/**
 * Frischer Stand + eigene Eingaben: Was man selbst geändert hat, bleibt; alles andere kommt aus dem frischen Stand.
 * Hat jemand anderes dasselbe Feld geändert, bleibt die eigene Fassung, und das Feld steht in `doppelt`.
 */
export function ueberlagern(frisch, eigen) {
  const doppelt = [];
  const mische = (f, e, name) => {
    if (!f || !e) return;
    for (const k of Object.keys(e.werte)) {
      if (e.werte[k] === e.orig[k]) continue;
      if (f.orig[k] !== e.orig[k] && f.orig[k] !== e.werte[k]) doppelt.push(name);
      f.werte[k] = e.werte[k];
    }
    if (e.weg) f.weg = true;
    if (e.manuell !== undefined) f.manuell = e.manuell;
  };
  mische(frisch.sitzung, eigen.sitzung, 'Anwesenheit und Stand');
  for (const et of eigen.tops || []) {
    if (et.entfernt) continue;
    let ft = et.id ? frisch.tops.find((t) => t.id === et.id) : null;
    if (et.id && !ft) continue; // Punkt inzwischen von der Tagesordnung genommen
    if (!et.id) {
      if (!hatInhalt(et) && !et.beschluesse.some(hatInhalt) && !et.aufgaben.some(hatInhalt)) continue;
      ft = { ...et, beschluesse: [], aufgaben: [] };
      frisch.tops.push(ft);
    } else mische(ft, et, `„${ft.werte.titel}“`);
    for (const art of ['beschluesse', 'aufgaben']) {
      for (const ex of et[art] || []) {
        if (ex.entfernt) continue;
        if (!ex.id) {
          if (hatInhalt(ex)) ft[art].push(ex);
          continue;
        }
        mische(ft[art].find((x) => x.id === ex.id), ex, `„${ft.werte.titel}“`);
      }
    }
  }
  return { modell: frisch, doppelt: [...new Set(doppelt)] };
}

/** Leere Zeilen für Neues: je Punkt ein Beschluss und eine Aufgabe, am Ende ein weiterer Punkt */
function vorlagen(m) {
  const schluessel = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  for (const t of m.tops) {
    if (!t.beschluesse.length || hatInhalt(t.beschluesse[t.beschluesse.length - 1]) || t.beschluesse[t.beschluesse.length - 1].id) t.beschluesse.push(neu('beschluss'));
    if (!t.aufgaben.length || hatInhalt(t.aufgaben[t.aufgaben.length - 1]) || t.aufgaben[t.aufgaben.length - 1].id) t.aufgaben.push(neu('aufgabe'));
  }
  const letzter = m.tops[m.tops.length - 1];
  if (!letzter || letzter.id || hatInhalt(letzter)) m.tops.push(neu('top', { schluessel: schluessel(), beschluesse: [neu('beschluss')], aufgaben: [neu('aufgabe')] }));
  return m;
}

/** Was zu speichern ist – nur geänderte Felder, neue Einträge mit Inhalt; `_ziel` zeigt auf das Objekt im Modell */
export function planAus(m, sitzungTitel = '') {
  const plan = { aendern: [], ziele: [], neueTops: [], neueBeschluesse: [], neueAufgaben: [] };
  const diff = (o) => Object.fromEntries(Object.keys(o.werte).filter((k) => o.werte[k] !== o.orig[k]).map((k) => [k, o.werte[k]]));
  const aendern = (blatt, o) => {
    if (o.weg) {
      plan.aendern.push({ blatt, id: o.id, archivieren: true, stand: o.stand, zeile: o.zeile });
      plan.ziele.push(o);
      return;
    }
    const felder = diff(o);
    if (!Object.keys(felder).length) return;
    plan.aendern.push({ blatt, id: o.id, felder, stand: o.stand, zeile: o.zeile });
    plan.ziele.push(o);
  };
  aendern('Sitzungen', m.sitzung);
  let nr = m.tops.filter((t) => t.id && !t.entfernt).length;
  for (const t of m.tops) {
    if (t.entfernt) continue;
    if (t.id) aendern('Tagesordnung', t);
    else if (t.werte.titel.trim()) {
      plan.neueTops.push({ schluessel: t.schluessel, nr: String(++nr), titel: t.werte.titel.trim(), notizen: t.werte.notizen, ergebnis: t.werte.ergebnis, _ziel: t });
    } else continue;
    const top = t.id || t.schluessel;
    for (const b of t.beschluesse) {
      if (b.entfernt) continue;
      if (b.id) aendern('Beschluesse', b);
      else if (b.werte.text.trim()) {
        plan.neueBeschluesse.push({ top, text: b.werte.text.trim(), ja: zahlFeld(b.werte.ja), nein: zahlFeld(b.werte.nein),
          enthaltung: zahlFeld(b.werte.enthaltung), angenommen: b.werte.angenommen || autoErgebnis(b), _ziel: b });
      }
    }
    for (const a of t.aufgaben) {
      if (a.entfernt) continue;
      if (a.id) aendern('Aufgaben', a);
      else if (a.werte.titel.trim()) {
        plan.neueAufgaben.push({ top, titel: a.werte.titel.trim(), verantwortlich: a.werte.verantwortlich, faellig: a.werte.faellig,
          beschreibung: `Aus der Sitzung „${sitzungTitel}“, TOP „${t.werte.titel.trim()}“`, _ziel: a });
      }
    }
  }
  plan.leer = !plan.aendern.length && !plan.neueTops.length && !plan.neueBeschluesse.length && !plan.neueAufgaben.length;
  return plan;
}

/** Was nach einem Schritt geschrieben ist, im Modell festhalten – ein zweiter Versuch legt dann nichts doppelt an */
function uebernehmen(plan, schritt, ergebnisse) {
  const setzen = (o, r) => {
    Object.assign(o, { id: r.id, stand: r.geaendert, zeile: r._zeile, orig: { ...o.werte } });
  };
  if (schritt === 'geaendert') {
    plan.aendern.forEach((x, i) => {
      if (x.archivieren) plan.ziele[i].entfernt = true;
      else setzen(plan.ziele[i], ergebnisse[i]);
    });
  }
  const liste = { tops: plan.neueTops, beschluesse: plan.neueBeschluesse, aufgaben: plan.neueAufgaben }[schritt];
  liste?.forEach((x, i) => setzen(x._ziel, ergebnisse[i]));
}

/** Pflichtangaben: Wo Inhalt steht, braucht es den Titel bzw. Wortlaut. Liefert den Pfad des ersten Mangels. */
function mangel(m) {
  for (const [i, t] of m.tops.entries()) {
    if (t.entfernt) continue;
    const titelFehlt = !t.id && !t.werte.titel.trim() && (hatInhalt(t) || t.beschluesse.some(hatInhalt) || t.aufgaben.some(hatInhalt));
    if (titelFehlt) return { sel: `[data-t="${i}"] [data-f=titel]`, text: 'Bitte dem weiteren Punkt einen Titel geben.' };
    for (const [j, b] of t.beschluesse.entries()) {
      if (!b.entfernt && !b.weg && hatInhalt(b) && !b.werte.text.trim()) return { sel: `[data-t="${i}"] [data-b="${j}"] [data-f=text]`, text: 'Bitte den Wortlaut des Beschlusses eintragen – oder ihn mit × entfernen.' };
    }
    for (const [j, a] of t.aufgaben.entries()) {
      if (!a.entfernt && !a.weg && hatInhalt(a) && !a.werte.titel.trim()) return { sel: `[data-t="${i}"] [data-a="${j}"] [data-f=titel]`, text: 'Bitte eintragen, was zu tun ist – oder die Aufgabe mit × entfernen.' };
    }
  }
  return null;
}

/* ------------------------------------------------------------------ Darstellung */

const wegKnopf = (o, was) => (o.id ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-weg
  aria-pressed="${!!o.weg}" aria-label="${o.weg ? `${was} doch behalten` : `${was} entfernen`}" title="${o.weg ? 'Doch behalten' : 'Entfernen'}">${icon(o.weg ? 'refresh' : 'x')}</button>` : '');

function beschlussHtml(b, j) {
  return html`<div class="pf-zeile${!b.id && !hatInhalt(b) ? ' leer' : ''}${b.weg ? ' weg' : ''}" data-b="${j}">
    <div class="pf-kopf">${icon('gavel', 'icon-sm')}
      <textarea class="textarea" data-f="text" rows="1" placeholder="Beschluss …" aria-label="Wortlaut des Beschlusses">${b.werte.text}</textarea>
      ${wegKnopf(b, 'Beschluss')}</div>
    <div class="pf-details pf-stimmen">
      <label><span>Ja</span><input class="input" type="number" min="0" inputmode="numeric" data-f="ja" value="${b.werte.ja}"></label>
      <label><span>Nein</span><input class="input" type="number" min="0" inputmode="numeric" data-f="nein" value="${b.werte.nein}"></label>
      <label><span>Enth.</span><input class="input" type="number" min="0" inputmode="numeric" data-f="enthaltung" value="${b.werte.enthaltung}"></label>
      <select class="select" data-f="angenommen" aria-label="Ergebnis der Abstimmung">
        ${[['ja', 'angenommen'], ['nein', 'abgelehnt']].map(([w, t]) => html`<option value="${w}"${(b.werte.angenommen || autoErgebnis(b)) === w ? raw(' selected') : ''}>${t}</option>`)}
      </select>
    </div>
  </div>`;
}

function aufgabeHtml(a, j, personen) {
  return html`<div class="pf-zeile${!a.id && !hatInhalt(a) ? ' leer' : ''}${a.weg ? ' weg' : ''}" data-a="${j}">
    <div class="pf-kopf">${icon('check', 'icon-sm')}
      <input class="input" data-f="titel" value="${a.werte.titel}" placeholder="Aufgabe …" aria-label="Aufgabe" autocomplete="off">
      ${wegKnopf(a, 'Aufgabe')}</div>
    <div class="pf-details pf-wer">
      ${personFeld('verantwortlich', 'Wer kümmert sich?', personen, a.werte.verantwortlich)}
      <input class="input" type="date" data-f="faellig" value="${a.werte.faellig}" aria-label="Bis wann?" title="Bis wann?">
    </div>
  </div>`;
}

function topHtml(t, i, personen) {
  const neuerPunkt = !t.id;
  const leer = neuerPunkt && !hatInhalt(t) && !t.beschluesse.some(hatInhalt) && !t.aufgaben.some(hatInhalt);
  return html`<section class="pf-block pf-top${leer ? ' leer' : ''}" data-t="${i}">
    <h3 class="pf-titel"><span class="top-nr" aria-hidden="true">${neuerPunkt ? '+' : i + 1}</span>
      ${neuerPunkt ? html`<input class="input" data-f="titel" value="${t.werte.titel}" placeholder="Weiterer Punkt …" aria-label="Weiterer Punkt" autocomplete="off">`
        : html`<span><span class="sr-only">TOP ${i + 1}: </span>${t.werte.titel}</span>`}</h3>
    <div class="pf-inhalt">
      <textarea class="textarea" data-f="notizen" rows="2" placeholder="Notizen – was wurde besprochen?" aria-label="Notizen">${t.werte.notizen}</textarea>
      <input class="input" data-f="ergebnis" value="${t.werte.ergebnis}" placeholder="Ergebnis – kurz, erscheint im Protokoll" aria-label="Ergebnis" autocomplete="off">
      <div class="pf-liste" data-art="beschluesse">${t.beschluesse.map((b, j) => (b.entfernt ? '' : beschlussHtml(b, j)))}</div>
      <div class="pf-liste" data-art="aufgaben">${t.aufgaben.map((a, j) => (a.entfernt ? '' : aufgabeHtml(a, j, personen)))}</div>
    </div>
  </section>`;
}

function inhaltHtml(m, personen, oben) {
  const da = new Set(anwesendeVon(m.sitzung.werte.anwesend).map((x) => x.toLowerCase()));
  const weitere = anwesendeVon(m.sitzung.werte.anwesend).filter((x) => !personen.some((p) => p.email === x.toLowerCase()));
  return html`
    <div data-oben>${oben || ''}</div>
    <section class="pf-block" data-bereich="anwesend">
      <h3 class="pf-titel">${icon('users', 'icon-sm')}Anwesend</h3>
      ${personen.length ? html`<div class="chips pf-anwesend" role="group" aria-label="Anwesend">${personen.map((p) => html`
        <button type="button" class="chip" data-anwesend="${p.email}" aria-pressed="${da.has(p.email)}">${p.name}</button>`)}</div>` : ''}
      <input class="input" name="weitere" value="${weitere.join(', ')}" placeholder="Weitere, z. B. Gäste – durch Komma getrennt" aria-label="Weitere Anwesende" autocomplete="off">
    </section>
    ${m.tops.map((t, i) => (t.entfernt ? '' : topHtml(t, i, personen)))}
    <section class="pf-block" data-bereich="stand">
      <h3 class="pf-titel">${icon('flag', 'icon-sm')}Stand der Sitzung</h3>
      <div class="chips status-wahl" role="group" aria-label="Stand der Sitzung">
        ${STATUS.map((st) => html`<button type="button" class="chip" data-status="${st}" aria-pressed="${st === m.sitzung.werte.status}">${st}</button>`)}
      </div>
    </section>`;
}

/** Textfeld wächst mit dem Inhalt – versteckte (leere Vorlagen) behalten ihre Grundhöhe */
const autoHoehe = (ta) => {
  if (!ta.offsetParent) return;
  ta.style.height = 'auto';
  ta.style.height = `${ta.scrollHeight + 2}px`;
};

/* ------------------------------------------------------------------ Fenster */

/**
 * @param {object} o
 * @param {object} o.sitzung   die Sitzung (Datensatz)
 * @param {object} o.daten     alle Blätter (wie datenLaden sie liefert)
 * @param {object[]} o.personen
 * @param {object} [o.fokus]   { bereich: 'anwesend' } oder { top, feld: 'notizen'|'beschluss'|'aufgabe', id? }
 */
export function protokollFenster(app, { sitzung, daten, personen = [], fokus = null }) {
  if (!sitzung || !daten) return null;
  const schluessel = entwurfSchluessel(sitzung.id);
  // Ist die Sitzung vorbei, ist sie wohl durchgeführt – ein Vorschlag, den man mit einem Klick ändern kann
  const vorschlagen = (x) => {
    if (x.sitzung.werte.status === x.sitzung.orig.status && ['geplant', 'eingeladen'].includes(x.sitzung.orig.status) && (tageBis(sitzung.beginn) ?? 1) <= 0) {
      x.sitzung.werte.status = 'durchgeführt';
    }
    return vorlagen(x);
  };
  let m = modellAus(daten, sitzung.id, personen);
  let oben = null;
  const entwurf = local.get(schluessel);
  if (entwurf?.m?.sitzungId === sitzung.id) {
    const { modell, doppelt } = ueberlagern(m, entwurf.m);
    m = modell;
    oben = notice('gold', 'Entwurf wiederhergestellt', doppelt.length
      ? `Deine Eingaben von vorhin sind wieder da. Inzwischen hat auch jemand anderes geändert: ${doppelt.join(', ')} – bitte prüfen.`
      : 'Deine Eingaben von vorhin sind wieder da.',
    html`<p style="margin:.5rem 0 0"><button type="button" class="btn btn-sm" data-action="entwurf-verwerfen">${icon('x', 'icon-sm')}Entwurf verwerfen</button></p>`);
  }
  vorschlagen(m);

  let geaendert = false;
  const body = document.createElement('div');
  body.className = 'pf';
  const zeichnen = () => {
    setHtml(body, inhaltHtml(m, personen, oben));
    body.querySelectorAll('textarea').forEach(autoHoehe);
  };

  let merkenTimer = 0;
  const entwurfSpeichern = () => {
    clearTimeout(merkenTimer);
    local.set(schluessel, { m, zeit: new Date().toISOString() });
  };
  const merken = () => {
    geaendert = true;
    clearTimeout(merkenTimer);
    merkenTimer = setTimeout(entwurfSpeichern, 400);
  };
  const entwurfLoeschen = () => {
    clearTimeout(merkenTimer);
    local.del(schluessel);
  };

  const anwesendNeu = () => {
    const gewaehlt = [...body.querySelectorAll('[data-anwesend][aria-pressed="true"]')].map((b) => b.dataset.anwesend);
    const weitere = anwesendeVon(body.querySelector('[name=weitere]')?.value);
    m.sitzung.werte.anwesend = anwesendText([...gewaehlt, ...weitere], personen);
  };

  const objektVon = (ziel) => {
    const tEl = ziel.closest('[data-t]');
    if (!tEl) return null;
    const t = m.tops[+tEl.dataset.t];
    const bEl = ziel.closest('[data-b]');
    const aEl = ziel.closest('[data-a]');
    if (bEl) return { t, o: t.beschluesse[+bEl.dataset.b], el: bEl, liste: t.beschluesse, art: 'beschluss', tEl };
    if (aEl) return { t, o: t.aufgaben[+aEl.dataset.a], el: aEl, liste: t.aufgaben, art: 'aufgabe', tEl };
    return { t, o: t, el: tEl, liste: m.tops, art: 'top', tEl };
  };

  /** Wird in einer leeren Zeile getippt, kommt die nächste leere dazu */
  const nachwachsen = (x) => {
    if (x.o.id || !hatInhalt(x.o)) return;
    x.el.classList.remove('leer');
    if (x.liste[x.liste.length - 1] !== x.o) return;
    if (x.art === 'top') {
      x.o.beschluesse = x.o.beschluesse.length ? x.o.beschluesse : [neu('beschluss')];
      x.o.aufgaben = x.o.aufgaben.length ? x.o.aufgaben : [neu('aufgabe')];
      const t = neu('top', { schluessel: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, beschluesse: [neu('beschluss')], aufgaben: [neu('aufgabe')] });
      m.tops.push(t);
      x.tEl.after(element(topHtml(t, m.tops.length - 1, personen)));
      return;
    }
    const n = neu(x.art);
    x.liste.push(n);
    x.el.parentElement.appendChild(element(x.art === 'beschluss' ? beschlussHtml(n, x.liste.length - 1) : aufgabeHtml(n, x.liste.length - 1, personen)));
  };

  const feldGeaendert = (ziel) => {
    if (ziel.name === 'weitere') {
      anwesendNeu();
      merken();
      return;
    }
    const f = ziel.dataset.f || ziel.name;
    const x = f && objektVon(ziel);
    if (!x?.o || !(f in x.o.werte)) return;
    x.o.werte[f] = ziel.value;
    if (x.art === 'beschluss') {
      if (f === 'angenommen') x.o.manuell = true;
      else if ((f === 'ja' || f === 'nein') && !x.o.manuell) {
        x.o.werte.angenommen = autoErgebnis(x.o);
        const sel = x.el.querySelector('[data-f=angenommen]');
        if (sel) sel.value = x.o.werte.angenommen;
      }
    }
    if (ziel.tagName === 'TEXTAREA') autoHoehe(ziel);
    nachwachsen(x);
    merken();
  };
  body.addEventListener('input', (e) => feldGeaendert(e.target));
  body.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT' || e.target.type === 'date') feldGeaendert(e.target); });
  body.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action=entwurf-verwerfen]')) {
      if (!(await confirmDialog('Die Eingaben von vorhin gehen verloren; das Fenster zeigt wieder den gespeicherten Stand.',
        { title: 'Entwurf verwerfen?', ok: 'Verwerfen', danger: true, abbrechen: 'Behalten' }))) return;
      entwurfLoeschen();
      m = vorschlagen(modellAus(daten, sitzung.id, personen));
      geaendert = false;
      oben = null;
      zeichnen();
      return;
    }
    const chip = e.target.closest('[data-anwesend]');
    if (chip) {
      chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true'));
      anwesendNeu();
      merken();
      return;
    }
    const st = e.target.closest('[data-status]');
    if (st) {
      m.sitzung.werte.status = st.dataset.status;
      body.querySelectorAll('[data-status]').forEach((b) => b.setAttribute('aria-pressed', String(b === st)));
      merken();
      return;
    }
    const weg = e.target.closest('[data-weg]');
    if (weg) {
      const x = objektVon(weg);
      if (!x?.o) return;
      x.o.weg = !x.o.weg;
      x.el.classList.toggle('weg', x.o.weg);
      setHtml(weg, icon(x.o.weg ? 'refresh' : 'x'));
      weg.setAttribute('aria-pressed', String(x.o.weg));
      weg.setAttribute('aria-label', `${x.art === 'beschluss' ? 'Beschluss' : 'Aufgabe'} ${x.o.weg ? 'doch behalten' : 'entfernen'}`);
      weg.title = x.o.weg ? 'Doch behalten' : 'Entfernen';
      merken();
    }
  });

  const obenZeigen = (inhalt) => {
    oben = inhalt;
    const box = body.querySelector('[data-oben]');
    if (box) setHtml(box, inhalt || '');
    box?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  let versuche = 0;
  const speichern = async () => {
    const fehlt = mangel(m);
    if (fehlt) {
      const feld = body.querySelector(fehlt.sel);
      feld?.classList.add('invalid');
      feld?.focus();
      toast(fehlt.text, { type: 'err' });
      return false;
    }
    const plan = planAus(m, sitzung.titel);
    if (plan.leer) {
      entwurfLoeschen();
      toast('Nichts geändert');
      return undefined;
    }
    try {
      await app.backend.protokollSpeichern(sitzung, plan, {
        nachSchritt: (schritt, ergebnisse) => {
          uebernehmen(plan, schritt, ergebnisse);
          entwurfSpeichern();
        },
      });
    } catch (e) {
      if (e?.code !== 'konflikt' || versuche >= 2) {
        showError(e);
        entwurfSpeichern();
        return false;
      }
      // Jemand war schneller: frischen Stand holen, eigene Eingaben darüberlegen
      versuche++;
      await app.forget(DATEN_SCHLUESSEL);
      const frisch = await app.backend.daten();
      const { modell, doppelt } = ueberlagern(modellAus(frisch, sitzung.id, personen), m);
      m = vorlagen(modell);
      entwurfSpeichern();
      if (!doppelt.length) return speichern();
      oben = notice('gold', 'Inzwischen geändert', `Jemand anderes hat gerade auch etwas eingetragen: ${doppelt.join(', ')}. Alles andere ist jetzt auf dem neuen Stand, deine Eingaben sind noch da. Prüf die Stellen und speichere noch einmal – dann gilt deine Fassung.`);
      zeichnen();
      obenZeigen(oben);
      return false;
    }
    entwurfLoeschen();
    await nachAenderung(app, 'Protokoll gespeichert');
    return undefined;
  };

  const spaeter = () => {
    if (geaendert) {
      entwurfSpeichern();
      toast('Entwurf auf diesem Gerät gemerkt – beim nächsten Öffnen ist alles wieder da');
    }
    return true;
  };

  zeichnen();
  const fenster = openModal({
    title: `Protokoll: ${sitzung.titel}`,
    body,
    breit: true,
    autofokus: false,
    vorSchliessen: async () => spaeter(),
    actions: [
      // „Später“ schließt und behält, was getippt ist; verwerfen lässt sich ein Entwurf beim nächsten Öffnen
      { label: 'Später', kind: 'ghost', onClick: async () => { spaeter(); } },
      { label: 'Speichern', kind: 'primary', onClick: async () => speichern() },
    ],
    onOpen: () => {
      setTimeout(() => {
        let ziel = null;
        if (fokus?.bereich === 'anwesend') ziel = body.querySelector('[data-bereich=anwesend] [data-anwesend], [name=weitere]');
        else if (fokus?.top) {
          const i = m.tops.findIndex((t) => t.id === fokus.top);
          const tEl = body.querySelector(`[data-t="${i}"]`);
          if (tEl && fokus.feld === 'notizen') ziel = tEl.querySelector('[data-f=notizen]');
          else if (tEl && fokus.feld === 'beschluss') {
            const j = fokus.id ? m.tops[i].beschluesse.findIndex((b) => b.id === fokus.id) : m.tops[i].beschluesse.length - 1;
            ziel = tEl.querySelector(`[data-b="${j}"] [data-f=text]`);
          } else if (tEl && fokus.feld === 'aufgabe') ziel = tEl.querySelector(`[data-a="${m.tops[i].aufgaben.length - 1}"] [data-f=titel]`);
        }
        if (ziel) {
          ziel.scrollIntoView({ block: 'center' });
          ziel.focus({ preventScroll: true });
        }
      }, 60);
    },
  });
  return fenster;
}
