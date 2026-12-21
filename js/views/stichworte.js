// Eigene Stichworte je Kasse (V28): ein Fenster mit einer Zeile je Kategorie – Stichworte, Kategorie und ob sie für
// Einnahmen, Ausgaben oder beides gilt. Beim Tippen wächst die nächste Zeile nach (V15); entfernte Zeilen werden beim
// Speichern archiviert (V3). Gespeichert wird in „Vorstand-Daten“ (Blatt „Stichworte“) über das Backend – Wörter, keine
// Buchungen. Lädt erst beim Öffnen (import() in js/views/finanzen.js).
import { html, raw, icon } from '../ui.js';
import { formDialog, element } from './teile.js';
import { STANDARD_REGELN, NICHT_ZUGEORDNET, SONSTIGE, STICHWORT_MIN, stichworteAus } from '../vorstand/finanzen.js';
import { norm } from '../lib/text.js';

const NUR = [{ wert: '', text: 'Ein- und Ausgaben' }, { wert: 'ausgaben', text: 'nur Ausgaben' }, { wert: 'einnahmen', text: 'nur Einnahmen' }];
const gleich = (a, b) => norm(a).replace(/[^a-z0-9]/g, '') === norm(b).replace(/[^a-z0-9]/g, '');
const eingabeFehler = (text) => Object.assign(new Error(text), { code: 'eingabe' });

/**
 * Fenster „Stichworte AHV“. `zeilen`: alle Zeilen des Blatts „Stichworte“ (mit id, Stand und Zeile), `kategorien`: Namen,
 * die im Konto schon vorkommen (für die Vorschläge). `gespeichert()` läuft nach dem Speichern (neu laden, Meldung).
 */
export function stichworteFenster(app, verband, { zeilen = [], kategorien = [], gespeichert = null } = {}) {
  const eigene = zeilen.filter((z) => gleich(z.verband, verband));
  const liste = `sw-kategorien-${verband.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const namen = [...new Set([...eigene.map((z) => z.kategorie), ...STANDARD_REGELN.map((r) => r.kategorie), ...kategorien]
    .map((n) => String(n || '').trim()).filter((n) => n && n !== NICHT_ZUGEORDNET && n !== SONSTIGE.ein && n !== SONSTIGE.aus))]
    .sort((a, b) => a.localeCompare(b, 'de'));
  const zeile = (z = null) => html`<div class="sw-zeile${z ? '' : ' leer'}" data-id="${z?.id || ''}">
    <input class="input" name="stichworte" value="${z?.stichworte || ''}" placeholder="Stichworte, z. B. Getränke, Grillfest" aria-label="Stichworte, mit Komma getrennt"
      autocomplete="off" enterkeyhint="next">
    <div class="sw-details">
      <input class="input" name="kategorie" value="${z?.kategorie || ''}" list="${liste}" placeholder="Kategorie" aria-label="Kategorie" autocomplete="off">
      <select class="select" name="nur" aria-label="Gilt für">${NUR.map((o) => html`<option value="${o.wert}"${(z?.nur || '') === o.wert ? raw(' selected') : ''}>${o.text}</option>`)}</select>
      ${z ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-entfernen aria-label="Zeile „${z.kategorie}“ entfernen" title="Entfernen">${icon('x', 'icon-sm')}</button>` : ''}
    </div>
  </div>`;
  const inhalt = html`
    <p class="small muted" style="margin:0 0 .75rem">Deine Stichworte gelten vor den eingebauten. Die App sucht sie beim Einlesen in Verwendungszweck, Vorgang und
      Gegenseite – Groß- und Kleinschreibung egal, auch als Teil eines Worts. Treffen mehrere, gilt das längste. Mindestens ${STICHWORT_MIN} Zeichen.</p>
    <div class="sw-zeilen" data-zeilen>${eigene.map((z) => zeile(z))}${zeile()}</div>
    <datalist id="${liste}">${namen.map((n) => html`<option value="${n}"></option>`)}</datalist>
    <p class="hint" style="margin:.5rem 0 .75rem">${icon('shield', 'icon-sm')} Keine Namen von Personen – alle im Vorstand sehen die Stichworte. Neue gelten ab dem nächsten
      Einlesen; schon eingelesene Auszüge ordnet die App neu ein, wenn du sie noch einmal einliest.</p>
    <details class="sw-eingebaut">
      <summary>Eingebaute Stichworte</summary>
      <ul>${STANDARD_REGELN.map((r) => html`<li><strong>${r.kategorie}</strong> <span class="muted">${r.nur === 'einnahmen' ? '(Einnahmen)' : r.nur === 'ausgaben' ? '(Ausgaben)' : ''}</span>
        ${r.stichworte.join(', ')}</li>`)}</ul>
    </details>`;
  return formDialog(app, {
    titel: `Stichworte ${verband}`,
    inhalt,
    onOpen: (form, close, merken) => {
      const box = form.querySelector('[data-zeilen]');
      form.addEventListener('input', (e) => {
        const z = e.target.closest('.sw-zeile');
        if (!z || e.target.name !== 'stichworte') return;
        z.classList.toggle('leer', !e.target.value.trim() && !z.dataset.id);
        if (z === box.lastElementChild && e.target.value.trim()) box.appendChild(element(zeile()));
      });
      form.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || !e.target.closest('.sw-zeile')) return;
        e.preventDefault();
        const z = e.target.closest('.sw-zeile');
        if (e.target.name === 'stichworte' && e.target.value.trim()) z.querySelector('[name=kategorie]').focus();
        else if (e.target.name === 'kategorie') z.nextElementSibling?.querySelector('[name=stichworte]')?.focus();
        else form.closest('.modal')?.querySelector('.modal-foot .btn-primary')?.click();
      });
      form.addEventListener('click', (e) => {
        const knopf = e.target.closest('[data-entfernen]');
        if (!knopf) return;
        const z = knopf.closest('.sw-zeile');
        z.classList.add('entfernt');
        merken();
        (z.nextElementSibling?.querySelector('[name=stichworte]') || box.lastElementChild?.querySelector('[name=stichworte]'))?.focus();
      });
    },
    speichern: async (_, form) => {
      const neu = [];
      const aendern = [];
      const entfernen = [];
      for (const z of form.querySelectorAll('.sw-zeile')) {
        const alt = eigene.find((x) => x.id === z.dataset.id);
        const feld = (n) => z.querySelector(`[name=${n}]`);
        const stichworte = feld('stichworte').value.split(/[,;\n]+/).map((w) => w.trim()).filter(Boolean).join(', ');
        const kategorie = feld('kategorie').value.replace(/[;=]/g, ' ').replace(/\s+/g, ' ').trim();
        const nur = feld('nur').value;
        if (z.classList.contains('entfernt') || (!stichworte && !kategorie)) {
          if (alt) entfernen.push({ id: alt.id, stand: alt.geaendert, zeile: alt._zeile });
          continue;
        }
        if (!kategorie || !stichworte) {
          const leer = feld(kategorie ? 'stichworte' : 'kategorie');
          leer.classList.add('invalid');
          leer.focus();
          throw eingabeFehler(kategorie ? `Zur Kategorie „${kategorie}“ fehlen die Stichworte.` : 'Zu diesen Stichworten fehlt die Kategorie.');
        }
        if (!stichworteAus(stichworte).length) {
          feld('stichworte').classList.add('invalid');
          feld('stichworte').focus();
          throw eingabeFehler(`Stichworte brauchen mindestens ${STICHWORT_MIN} Zeichen.`);
        }
        if (!alt) neu.push({ kategorie, stichworte, nur });
        else if (alt.kategorie !== kategorie || alt.stichworte !== stichworte || (alt.nur || '') !== nur) {
          aendern.push({ id: alt.id, stand: alt.geaendert, zeile: alt._zeile, felder: { kategorie, stichworte, nur } });
        }
      }
      if (!neu.length && !aendern.length && !entfernen.length) return;
      await app.backend.stichworteSpeichern(verband, { neu, aendern, entfernen });
      await gespeichert?.({ neu: neu.length, geaendert: aendern.length, entfernt: entfernen.length });
    },
  });
}
