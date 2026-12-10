// Vermietungen: Belegung der Zimmer, Räume für Veranstaltungen, Kautionen – Verträge liegen in Drive und werden nur verlinkt
import { html, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, emptyState, on } from '../ui.js';
import { datenLaden, formDialog, eingabe, auswahl, textfeld, nachAenderung } from './teile.js';
import { alsDatum, alsIso, belegung, kautionenOffen, laeuftAm, euro, zahl, tageBis } from '../vorstand/logik.js';
import { BLAETTER } from '../vorstand/schema.js';
import { fDate, fDateNoYear } from '../lib/dates.js';

const STATUS = BLAETTER.Vermietungen.werte.status;
const STATUS_PILL = { Anfrage: 'pill-open', zugesagt: 'pill-maybe', aktiv: 'pill-yes', beendet: 'pill-no' };
const statusPill = (s) => html`<span class="pill ${STATUS_PILL[s] || 'pill-open'}">${s}</span>`;

const zeitraum = (v) => {
  const von = alsDatum(v.von);
  const bis = alsDatum(v.bis);
  if (!von) return '';
  if (v.art === 'Veranstaltung' && (!bis || +bis === +von)) return fDate(von);
  return bis ? `${fDateNoYear(von)} – ${fDate(bis)}` : `seit ${fDate(von)}`;
};

function vermietungDialog(app, { vermietung = null, objekte, vertraege }) {
  const v = vermietung || { art: 'Zimmer', status: 'Anfrage' };
  const vertragOpts = (vertraege || []).map((f) => ({ wert: f.id, text: f.name }));
  const inhalt = html`
    <div class="form-grid cols-2">
      ${auswahl('objekt', 'Zimmer oder Raum', objekte, { wert: v.objekt || objekte[0] || '' })}
      ${auswahl('art', 'Art', BLAETTER.Vermietungen.werte.art, { wert: v.art || 'Zimmer' })}
    </div>
    ${eingabe('mieter', 'Mieter bzw. Anlass', { wert: v.mieter || '', pflicht: true })}
    ${eingabe('kontakt', 'Kontakt', { wert: v.kontakt || '', platzhalter: 'E-Mail oder Telefon' })}
    <div class="form-grid cols-2">
      ${eingabe('von', 'Von', { wert: alsIso(v.von), typ: 'date', pflicht: true })}
      ${eingabe('bis', 'Bis', { wert: alsIso(v.bis), typ: 'date', hint: 'bei Zimmern leer = unbefristet' })}
      ${eingabe('miete', 'Miete (€)', { wert: v.miete || '', typ: 'number', step: '0.01' })}
      ${eingabe('kaution', 'Kaution (€)', { wert: v.kaution || '', typ: 'number', step: '0.01' })}
      ${auswahl('status', 'Stand', STATUS, { wert: v.status || 'Anfrage' })}
      ${eingabe('kautionZurueck', 'Kaution zurückgezahlt am', { wert: alsIso(v.kautionZurueck), typ: 'date' })}
    </div>
    ${vertraege ? auswahl('vertragId', 'Vertrag (aus dem Ordner „Verträge“)', vertragOpts, { wert: v.vertragId || '', leer: '– kein Vertrag –',
      hint: 'Neue Verträge legt ihr in Google Drive im Ordner „Verträge“ ab.' }) : ''}
    ${textfeld('bemerkung', 'Bemerkung', { wert: v.bemerkung || '', zeilen: 2 })}`;
  return formDialog(app, {
    titel: vermietung ? `${v.objekt}: ${v.mieter}` : 'Neue Vermietung',
    inhalt,
    speichernText: vermietung ? 'Speichern' : 'Anlegen',
    loeschen: vermietung ? {
      frage: 'Diesen Eintrag löschen? Er verschwindet aus der App; in der Tabelle bleibt er als archiviert nachvollziehbar.',
      fn: async () => {
        await app.backend.archivieren('Vermietungen', vermietung.id, { stand: vermietung.geaendert, zeile: vermietung._zeile });
        await nachAenderung(app, 'Gelöscht');
      },
    } : null,
    speichern: async (d) => {
      if (d.bis && d.von && alsDatum(d.bis) < alsDatum(d.von)) throw Object.assign(new Error('„Bis“ liegt vor „Von“.'), { code: 'eingabe' });
      if (vermietung) await app.backend.aendern('Vermietungen', vermietung.id, d, { stand: vermietung.geaendert, zeile: vermietung._zeile });
      else await app.backend.anlegen('Vermietungen', d);
      await nachAenderung(app, vermietung ? 'Gespeichert' : 'Vermietung angelegt');
    },
  });
}

const FILTER = [
  { id: 'aktuell', label: 'Aktuell und geplant', test: (v) => v.status !== 'beendet' },
  { id: 'anfragen', label: 'Anfragen', test: (v) => v.status === 'Anfrage' },
  { id: 'beendet', label: 'Beendet', test: (v) => v.status === 'beendet' },
  { id: 'alle', label: 'Alle', test: () => true },
];

export default async function vermietungen(ctx) {
  const { el, app, query } = ctx;
  const filter = FILTER.find((f) => f.id === query.filter) || FILTER[0];
  setHtml(el, html`
    ${hero('Vermietungen', 'Zimmer im Haus und Räume für Veranstaltungen', html`<button class="btn btn-primary" data-action="neu">${icon('plus', 'icon-sm')}Neue Vermietung</button>`)}
    <div data-inhalt>${skeletonList(3)}</div>`);
  let daten = null;
  let vertraege = null;
  const objekte = () => [...new Set([...(app.cfg.objekte || []), ...(daten?.Vermietungen || []).map((v) => v.objekt).filter(Boolean)])];
  const vertragVon = (id) => (vertraege || []).find((f) => f.id === id);

  const zeichnen = () => {
    if (!ctx.alive() || !daten) return;
    const alle = daten.Vermietungen;
    const plan = belegung(alle, objekte());
    const kautionen = kautionenOffen(alle);
    const liste = alle.filter(filter.test).sort((a, b) => (alsDatum(a.von) || 0) - (alsDatum(b.von) || 0));
    setHtml(el.querySelector('[data-inhalt]'), html`
      ${sectionTitle('Belegung heute')}
      <div class="belegung">${plan.map(({ objekt, aktuell, naechste }) => {
        const art = aktuell ? (aktuell.art === 'Veranstaltung' ? 'event' : 'belegt') : 'frei';
        return html`<button type="button" class="card room room-${art}" data-vermietung="${(aktuell || naechste)?.id || ''}" data-objekt="${objekt}">
          <span class="room-head"><span class="room-name">${objekt}</span>
            <span class="badge ${art === 'frei' ? 'badge-outline' : art === 'event' ? 'badge-gold' : 'badge-green'}">${art === 'frei' ? 'frei' : art === 'event' ? 'heute vermietet' : 'belegt'}</span></span>
          ${aktuell ? html`<span class="room-wer">${aktuell.mieter}</span><span class="small muted">${zeitraum(aktuell)}</span>` : ''}
          ${naechste ? html`<span class="small room-next">${icon('calendar', 'icon-sm')}${naechste.art === 'Zimmer' ? 'Einzug' : 'Veranstaltung'} ${fDateNoYear(alsDatum(naechste.von))}: ${naechste.mieter}
            ${naechste.status === 'Anfrage' ? html`<span class="badge badge-gold">Anfrage</span>` : ''}</span>` : ''}
        </button>`;
      })}</div>
      ${kautionen.length ? html`<div class="notice notice-gold" style="margin-top:1rem">${icon('euro')}<div class="grow"><h3>Kaution noch nicht zurückgezahlt</h3>
        <p>${kautionen.map((k) => html`<button type="button" class="link" data-vermietung="${k.id}">${k.objekt}: ${k.mieter} (${euro(k.kaution)})</button> `)}</p></div></div>` : ''}
      ${sectionTitle('Einträge')}
      <div class="chips">${FILTER.map((f) => html`<a class="chip" href="#/vermietungen?filter=${f.id}" aria-current="${f.id === filter.id ? 'page' : 'false'}">${f.label}<span class="count">${alle.filter(f.test).length}</span></a>`)}</div>
      ${liste.length ? html`<div class="list">${liste.map((v) => {
        const vertrag = vertragVon(v.vertragId);
        const laeuft = laeuftAm(v);
        return html`<div class="card vermietung">
          <button type="button" class="vermietung-main" data-vermietung="${v.id}">
            <span class="name">${v.objekt} · ${v.mieter}</span>
            <span class="meta"><span>${icon('calendar')}${zeitraum(v)}</span>${zahl(v.miete) ? html`<span>${icon('euro')}${euro(v.miete)}${v.art === 'Zimmer' ? ' im Monat' : ''}</span>` : ''}
              ${laeuft ? html`<span class="due-green">${icon('check')}läuft</span>` : ''}
              ${v.art === 'Veranstaltung' && (tageBis(v.von) ?? -1) >= 0 && (tageBis(v.von) ?? 99) <= 14 ? html`<span class="due-gold">${icon('clock')}bald</span>` : ''}</span>
          </button>
          <span class="vermietung-seite">${statusPill(v.status)}
            ${vertrag?.webViewLink ? html`<a class="btn btn-ghost btn-icon btn-sm" href="${vertrag.webViewLink}" target="_blank" rel="noopener" aria-label="Vertrag öffnen" title="${vertrag.name}">${icon('file')}</a>`
              : v.vertragId ? html`<span class="muted" title="Vertrag hinterlegt">${icon('file')}</span>` : ''}</span>
        </div>`;
      })}</div>` : html`<div class="card">${emptyState('door', 'Keine Einträge', '')}</div>`}`);
  };

  on(el, 'click', '[data-action=neu]', () => vermietungDialog(app, { objekte: objekte(), vertraege }));
  on(el, 'click', '[data-vermietung]', (e, b) => {
    const v = daten?.Vermietungen.find((x) => x.id === b.dataset.vermietung);
    if (v) vermietungDialog(app, { vermietung: v, objekte: objekte(), vertraege });
    else if (b.dataset.objekt) vermietungDialog(app, { vermietung: null, objekte: [b.dataset.objekt, ...objekte().filter((o) => o !== b.dataset.objekt)], vertraege });
  });
  on(el, 'click', '[data-action=retry]', () => app.refresh());

  app.load('vertraege', () => app.backend.dateien('vertraege'), (l) => { vertraege = l; zeichnen(); }, { maxAge: 10 * 60_000 })
    .catch((e) => console.warn('Verträge nicht geladen', e));
  try {
    await datenLaden(app, (d) => { daten = d; zeichnen(); });
  } catch (e) {
    if (!daten) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
  }
}
