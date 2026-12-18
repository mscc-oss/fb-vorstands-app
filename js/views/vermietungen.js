// Vermietungen: die Zimmer im Haus (V12) – eine Zeile je Zimmer mit Bewohner, Warmmiete, Kaution und Nachmieter,
// wie die bisherige Zimmerliste. Die lässt sich einmal übernehmen (nur lesen); Verträge liegen in Drive und werden verlinkt.
import { html, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, emptyState, on, openModal, notice, confirmDialog, showError, formData } from '../ui.js';
import { datenLaden, formDialog, eingabe, auswahl, textfeld, nachAenderung, speicherFehler, fehltBlattHinweis } from './teile.js';
import { alsDatum, alsIso, euro, zahl } from '../vorstand/logik.js';
import {
  zimmerStand, zimmerKennzahlen, zimmerSortieren, brauchtNachmieter, warmmiete, mieterwechsel, auszug, zimmerAusTabelle, BALD,
  GAESTEZIMMER, flaecheText, flaechenAlsDatum,
} from '../vorstand/zimmer.js';
import { BLAETTER } from '../vorstand/schema.js';
import { fDateShort } from '../lib/dates.js';
import { idAus, norm } from '../lib/text.js';

const datum = (v) => (alsDatum(v) ? fDateShort(alsDatum(v)) : '');
const tage = (n) => (n === 0 ? 'heute' : n === 1 ? 'morgen' : `in ${n} Tagen`);

function zimmerDialog(app, { zimmer = null, alle = [], vertraege }) {
  const z = zimmer || { art: 'Mietzimmer' };
  const vertragOpts = (vertraege || []).map((f) => ({ wert: f.id, text: f.name }));
  const geld = (name, label) => eingabe(name, label, { wert: z[name] ?? '', typ: 'number', step: '0.01' });
  const inhalt = html`
    <div class="form-grid cols-2">
      ${eingabe('zimmer', 'Zimmer', { wert: z.zimmer || '', pflicht: true, platzhalter: 'z. B. 2/4' })}
      ${auswahl('art', 'Art', BLAETTER.Zimmer.werte.art, { wert: z.art || 'Mietzimmer' })}
      ${eingabe('lage', 'Lage', { wert: z.lage || '', platzhalter: 'z. B. 2. OG/Ost' })}
      ${eingabe('flaeche', 'Fläche (m²)', { wert: flaecheText(z.flaeche), platzhalter: 'z. B. 14,5' })}
    </div>
    <h3 class="form-titel">Bewohner</h3>
    ${eingabe('bewohntVon', 'Bewohnt von', { wert: z.bewohntVon || '', hint: 'leer = frei' })}
    <div class="form-grid cols-2">
      ${eingabe('mietbeginn', 'Mietbeginn', { wert: alsIso(z.mietbeginn), typ: 'date' })}
      ${eingabe('mietende', 'Mietende', { wert: alsIso(z.mietende), typ: 'date', hint: 'leer = unbefristet' })}
      ${geld('miete', 'Miete (€)')}
      ${geld('nebenkosten', 'Nebenkosten (€)')}
      ${geld('internet', 'Internet (€)')}
      ${geld('kaution', 'Kaution (€)')}
    </div>
    <p class="hint" style="margin:0">Die Warmmiete rechnet die App: Miete + Nebenkosten + Internet.</p>
    <h3 class="form-titel">Nachmieter</h3>
    <div class="form-grid cols-2">
      ${eingabe('folgemieter', 'Nachmieter', { wert: z.folgemieter || '' })}
      ${eingabe('folgeAb', 'Einzug ab', { wert: alsIso(z.folgeAb), typ: 'date' })}
    </div>
    ${vertraege ? auswahl('vertragId', 'Vertrag (aus dem Ordner „Verträge“)', vertragOpts, { wert: z.vertragId || '', leer: '– kein Vertrag –',
      hint: 'Neue Verträge legt ihr in Google Drive im Ordner „Verträge“ ab.' }) : ''}
    ${textfeld('anmerkungen', 'Anmerkungen', { wert: z.anmerkungen || '', zeilen: 2 })}`;
  return formDialog(app, {
    titel: zimmer ? `${z.zimmer}${z.bewohntVon ? ` · ${z.bewohntVon}` : ''}` : 'Neues Zimmer',
    inhalt,
    speichernText: zimmer ? 'Speichern' : 'Anlegen',
    loeschen: zimmer ? {
      label: 'Entfernen',
      frage: 'Dieses Zimmer aus der App entfernen? In der Tabelle bleibt es als archiviert nachvollziehbar.',
      fn: async () => {
        await app.backend.archivieren('Zimmer', zimmer.id, { stand: zimmer.geaendert, zeile: zimmer._zeile });
        await nachAenderung(app, 'Entfernt');
      },
    } : null,
    speichern: async (d) => {
      const name = norm(d.zimmer);
      if (alle.some((x) => x.id !== zimmer?.id && norm(x.zimmer) === name)) {
        throw Object.assign(new Error(`Ein Zimmer „${d.zimmer.trim()}“ gibt es schon.`), { code: 'eingabe' });
      }
      if (d.mietbeginn && d.mietende && alsDatum(d.mietende) < alsDatum(d.mietbeginn)) {
        throw Object.assign(new Error('Das Mietende liegt vor dem Mietbeginn.'), { code: 'eingabe' });
      }
      if (zimmer) await app.backend.aendern('Zimmer', zimmer.id, d, { stand: zimmer.geaendert, zeile: zimmer._zeile });
      else await app.backend.anlegen('Zimmer', d);
      await nachAenderung(app, zimmer ? 'Gespeichert' : 'Zimmer angelegt');
    },
  });
}

/** Einmalige Übernahme der bisherigen Zimmerliste: erst Vorschau, dann anlegen (Vorhandenes wird übersprungen) */
function uebernahmeDialog(app, { alle }) {
  const vorhanden = new Set(alle.map((z) => norm(z.zimmer)));
  let neu = null;
  const body = html`
    <p class="small" style="margin-top:0">Die App liest eure bisherige Zimmerliste aus Google Tabellen – nur lesen – und legt jedes Zimmer einmal an.
      Zimmer, die es hier schon gibt, werden übersprungen. Danach pflegt ihr die Zimmer nur noch in der App; die alte Tabelle könnt ihr archivieren.</p>
    <form class="dialog-form" data-form="quelle" novalidate>
      ${eingabe('quelle', 'Bisherige Zimmerliste (Adresse oder ID)', { wert: app.mode === 'demo' ? 'demo-zimmerliste' : '', pflicht: true,
        platzhalter: 'https://docs.google.com/spreadsheets/d/…', hint: 'die Tabelle, in der ihr die Zimmer bisher führt – nicht „Vorstand-Daten“' })}
      ${eingabe('blatt', 'Blatt', { hint: 'leer = die App sucht das Blatt mit der Spalte „Zimmer“' })}
    </form>
    <div data-vorschau></div>`;
  const knopf = () => modal.el.closest('.modal').querySelector('.modal-foot .btn-primary');
  const modal = openModal({
    title: 'Zimmer übernehmen',
    body,
    actions: [
      { label: 'Abbrechen', kind: 'ghost', value: null },
      {
        label: 'Vorschau',
        kind: 'primary',
        onClick: async (el, close) => {
          if (neu === null) {
            const d = formData(el.querySelector('[data-form=quelle]'));
            const quelle = await app.backend.zimmerQuelle(idAus(d.quelle), d.blatt);
            const p = zimmerAusTabelle(quelle.werte);
            neu = p.zimmer.filter((z) => !vorhanden.has(norm(z.zimmer)));
            setHtml(el.querySelector('[data-vorschau]'), vorschau(quelle, p, vorhanden, neu.length));
            knopf().textContent = neu.length ? `${neu.length} Zimmer übernehmen` : 'Schließen';
            return false;
          }
          if (!neu.length) return undefined;
          const r = await app.backend.zimmerUebernehmen(neu, { fortschritt: (n) => { knopf().textContent = `Übernehme … ${n} / ${neu.length}`; } });
          close();
          await nachAenderung(app, `${r.angelegt.length} Zimmer übernommen`);
          return undefined;
        },
      },
    ],
  });
  // Neue Eingabe → neue Vorschau
  modal.el.querySelector('[data-form=quelle]').addEventListener('input', () => {
    if (neu === null) return;
    neu = null;
    setHtml(modal.el.querySelector('[data-vorschau]'), '');
    knopf().textContent = 'Vorschau';
  });
}

function vorschau(quelle, p, vorhanden, anzahlNeu) {
  const schon = p.zimmer.length - anzahlNeu;
  const fehlt = [['bewohntVon', 'Bewohnt von'], ['miete', 'Miete'], ['mietende', 'Mietende'], ['kaution', 'Kaution']].filter(([f]) => !p.spalten[f]).map(([, t]) => t);
  return html`
    ${notice(anzahlNeu ? 'green' : 'gold', `${p.zimmer.length} Zimmer in „${quelle.titel}“ (Blatt „${quelle.blatt}“)`,
      anzahlNeu ? `${anzahlNeu} neu${schon ? ` · ${schon} gibt es schon und werden übersprungen` : ''}` : 'Alle Zimmer gibt es schon in der App – es gibt nichts zu übernehmen.')}
    <ul class="uebernahme">${p.zimmer.map((z) => {
      const da = vorhanden.has(norm(z.zimmer));
      return html`<li class="${da ? 'muted' : ''}"><span class="name">${z.zimmer}${da ? ' – schon vorhanden' : ''}</span>
        <span class="small">${z.art === GAESTEZIMMER ? 'Gästezimmer' : z.bewohntVon || 'frei'}${warmmiete(z) ? ` · ${euro(warmmiete(z))} warm` : ''}${z.folgemieter ? ` · Nachmieter ${z.folgemieter}` : ''}</span>
        ${!da && z._hinweise.length ? html`<span class="small due-gold">${z._hinweise.join(' · ')}</span>` : ''}</li>`;
    })}</ul>
    ${fehlt.length ? html`<p class="small due-gold">Nicht gefunden: ${fehlt.join(', ')} – diese Angaben bleiben leer.</p>` : ''}
    ${p.unbekannt.length ? html`<p class="small muted">Nicht übernommen (unbekannte Spalten): ${p.unbekannt.join(', ')}</p>` : ''}
    ${p.hinweise.length ? html`<p class="small muted">${p.hinweise.join(' · ')}</p>` : ''}`;
}

function zimmerKarte(z, vertrag) {
  const s = zimmerStand(z);
  const art = s.status === 'gast' ? 'gast' : s.status;
  const bald = s.status === 'belegt' && s.auszugIn !== null && s.auszugIn <= BALD;
  const badge = s.status === 'gast' ? html`<span class="badge badge-outline">Gästezimmer</span>`
    : bald ? html`<span class="badge badge-gold">Auszug ${tage(s.auszugIn)}</span>`
      : s.status === 'belegt' ? html`<span class="badge badge-green">belegt</span>` : html`<span class="badge badge-outline">frei</span>`;
  const warm = warmmiete(z);
  const ort = [z.lage, flaecheText(z.flaeche) ? `${flaecheText(z.flaeche)} m²` : ''].filter(Boolean).join(' · ');
  const ab = alsDatum(z.folgeAb);
  const einziehen = !!s.nachmieter && (s.status === 'frei' || (!!ab && ab <= new Date()));
  return html`<article class="card room room-${art}">
    <button type="button" class="room-main" data-zimmer="${z.id}">
      <span class="room-head"><span class="room-name">${z.zimmer}</span>${badge}</span>
      ${ort ? html`<span class="small muted">${ort}</span>` : ''}
      ${s.status === 'belegt' || s.ueberfaellig ? html`<span class="room-wer">${z.bewohntVon}</span>
        <span class="small muted">${[z.mietbeginn ? `seit ${datum(z.mietbeginn)}` : '', z.mietende ? `bis ${datum(z.mietende)}` : 'unbefristet'].filter(Boolean).join(' · ')}</span>` : ''}
      ${s.ueberfaellig ? html`<span class="small room-next due-red">${icon('alert', 'icon-sm')}<span>Mietende war am ${datum(z.mietende)} – bitte nachtragen</span></span>` : ''}
      ${warm || zahl(z.kaution) ? html`<span class="meta">${warm ? html`<span>${icon('euro')}${euro(warm)} warm</span>` : ''}${zahl(z.kaution) ? html`<span>Kaution ${euro(z.kaution)}</span>` : ''}</span>` : ''}
      ${s.nachmieter ? html`<span class="small room-next">${icon('user', 'icon-sm')}<span>Nachmieter: ${s.nachmieter}${z.folgeAb ? ` ab ${datum(z.folgeAb)}` : ''}</span></span>`
        : brauchtNachmieter(s) ? html`<span class="small room-next due-gold">${icon('user', 'icon-sm')}<span>noch kein Nachmieter</span></span>` : ''}
      ${z.anmerkungen ? html`<span class="small muted room-notiz">${z.anmerkungen}</span>` : ''}
    </button>
    ${einziehen || (s.ueberfaellig && !s.nachmieter) || vertrag?.webViewLink ? html`<div class="room-aktionen">
      ${einziehen ? html`<button type="button" class="btn btn-sm" data-einzug="${z.id}">${icon('check', 'icon-sm')}Nachmieter zieht ein</button>` : ''}
      ${s.ueberfaellig && !s.nachmieter ? html`<button type="button" class="btn btn-sm" data-frei="${z.id}">Als frei eintragen</button>` : ''}
      ${vertrag?.webViewLink ? html`<a class="btn btn-ghost btn-sm" href="${vertrag.webViewLink}" target="_blank" rel="noopener" title="${vertrag.name}">${icon('file', 'icon-sm')}Vertrag</a>` : ''}
    </div>` : ''}
  </article>`;
}

const FILTER = [
  { id: 'alle', label: 'Alle', test: () => true },
  { id: 'frei', label: 'Frei', test: (z, s) => s.status === 'frei' },
  { id: 'auszug', label: 'Auszug bald', test: (z, s) => s.status === 'belegt' && s.auszugIn !== null && s.auszugIn <= BALD },
  { id: 'nachmieter', label: 'Ohne Nachmieter', test: (z, s) => s.status !== 'gast' && brauchtNachmieter(s) },
];

export default async function vermietungen(ctx) {
  const { el, app, query } = ctx;
  const filter = FILTER.find((f) => f.id === query.filter) || FILTER[0];
  setHtml(el, html`
    ${hero('Vermietungen', 'Zimmer im Haus', html`<button class="btn btn-primary" data-action="neu">${icon('plus', 'icon-sm')}Neues Zimmer</button>`)}
    <div data-inhalt>${skeletonList(3)}</div>`);
  let daten = null;
  let vertraege = null;
  const vertragVon = (id) => (id ? (vertraege || []).find((f) => f.id === id) : null);

  const zeichnen = () => {
    if (!ctx.alive() || !daten) return;
    const alle = daten.Zimmer || [];
    if (daten._fehlend?.includes('Zimmer')) {
      // Ältere „Vorstand-Daten“ ohne Blatt „Zimmer“: erst ergänzen, dann übernehmen (V13)
      setHtml(el.querySelector('[data-inhalt]'), fehltBlattHinweis(app, ['Zimmer']));
      return;
    }
    if (!alle.length) {
      setHtml(el.querySelector('[data-inhalt]'), html`<div class="card">${emptyState('door', 'Noch keine Zimmer eingetragen',
        'Führt ihr die Zimmer schon in einer Google-Tabelle? Dann übernimm sie einmal – oder lege die Zimmer einzeln an.',
        html`<button class="btn btn-primary btn-sm" data-action="uebernehmen">${icon('download', 'icon-sm')}Aus Tabelle übernehmen</button>`)}</div>`);
      return;
    }
    const k = zimmerKennzahlen(alle);
    const alsDatum = flaechenAlsDatum(alle);
    const mit = zimmerSortieren(alle).map((z) => ({ z, s: zimmerStand(z) }));
    const liste = mit.filter((x) => filter.test(x.z, x.s));
    if (filter.id === 'auszug') liste.sort((a, b) => a.s.auszugIn - b.s.auszugIn);
    setHtml(el.querySelector('[data-inhalt]'), html`
      <div class="card card-pad zimmer-summe">
        <span><strong>${k.belegt}</strong> von ${k.gesamt} Zimmern belegt</span>
        <span><strong>${k.frei}</strong> frei</span>
        <span><strong>${euro(k.warmmieteMonat, { rund: true })}</strong> Warmmiete im Monat</span>
      </div>
      ${alsDatum.length ? notice('gold', `Fläche bei ${alsDatum.length === 1 ? 'einem Zimmer' : `${alsDatum.length} Zimmern`} als Datum gespeichert`,
        'Beim Übernehmen hat Google Tabellen Kommazahlen wie 12.5 als Datum gelesen (12. Mai) – in „Vorstand-Daten“ steht deshalb eine Seriennummer. Hier steht schon die richtige Fläche; „Korrigieren“ trägt sie auch in die Tabelle ein.',
        html`<button type="button" class="btn btn-sm" data-action="flaechen">${icon('check', 'icon-sm')}Korrigieren</button>`) : ''}
      <div class="chips">${FILTER.map((f) => html`<a class="chip" href="#/vermietungen?filter=${f.id}" aria-current="${f.id === filter.id ? 'page' : 'false'}">${f.label}<span class="count">${mit.filter((x) => f.test(x.z, x.s)).length}</span></a>`)}</div>
      ${liste.length ? html`<div class="belegung">${liste.map(({ z }) => zimmerKarte(z, vertragVon(z.vertragId)))}</div>`
        : html`<div class="card">${emptyState('door', 'Keine Zimmer in dieser Auswahl', '')}</div>`}
      <p class="small" style="margin-top:1rem"><button type="button" class="link" data-action="uebernehmen">Zimmer aus einer bisherigen Tabelle übernehmen</button></p>`);
  };

  const zimmerVon = (id) => daten?.Zimmer.find((z) => z.id === id);
  on(el, 'click', '[data-action=neu]', () => zimmerDialog(app, { alle: daten?.Zimmer || [], vertraege }));
  on(el, 'click', '[data-action=uebernehmen]', () => uebernahmeDialog(app, { alle: daten?.Zimmer || [] }));
  on(el, 'click', '[data-zimmer]', (e, b) => {
    const z = zimmerVon(b.dataset.zimmer);
    if (z) zimmerDialog(app, { zimmer: z, alle: daten.Zimmer, vertraege });
  });
  on(el, 'click', '[data-einzug]', async (e, b) => {
    const z = zimmerVon(b.dataset.einzug);
    if (!z) return;
    const frage = `${z.folgemieter} zieht in ${z.zimmer} ein?${z.bewohntVon ? ` ${z.bewohntVon} wird als Bewohner ersetzt – im Verlauf bleibt nachvollziehbar, wer dort gewohnt hat.` : ''}`;
    if (!(await confirmDialog(frage, { title: 'Nachmieter zieht ein', ok: 'Eintragen' }))) return;
    try {
      await app.backend.aendern('Zimmer', z.id, mieterwechsel(z), { stand: z.geaendert, zeile: z._zeile });
      await nachAenderung(app, `${z.folgemieter} wohnt jetzt in ${z.zimmer}`);
    } catch (err) {
      await speicherFehler(app, err);
    }
  });
  on(el, 'click', '[data-frei]', async (e, b) => {
    const z = zimmerVon(b.dataset.frei);
    if (!z || !(await confirmDialog(`${z.zimmer} als frei eintragen? ${z.bewohntVon} wird als Bewohner entfernt.`, { title: 'Zimmer frei', ok: 'Eintragen' }))) return;
    try {
      await app.backend.aendern('Zimmer', z.id, auszug(), { stand: z.geaendert, zeile: z._zeile });
      await nachAenderung(app, `${z.zimmer} ist frei`);
    } catch (err) {
      await speicherFehler(app, err);
    }
  });
  on(el, 'click', '[data-action=flaechen]', async (e, b) => {
    const liste = flaechenAlsDatum(daten?.Zimmer);
    if (!liste.length) return;
    b.disabled = true;
    try {
      await app.backend.aendernMehrere(liste.map(({ zimmer: z, flaeche }) => ({ blatt: 'Zimmer', id: z.id, stand: z.geaendert, zeile: z._zeile, felder: { flaeche } })));
      await nachAenderung(app, liste.length === 1 ? 'Fläche korrigiert' : `${liste.length} Flächen korrigiert`);
    } catch (err) {
      b.disabled = false;
      await speicherFehler(app, err);
    }
  });
  on(el, 'click', '[data-action=retry]', () => app.refresh());

  app.load('vertraege', () => app.backend.dateien('vertraege'), (l) => { vertraege = l; zeichnen(); }, { maxAge: 10 * 60_000 })
    .catch((e) => console.warn('Verträge nicht geladen', e));
  try {
    await datenLaden(app, (d) => { daten = d; zeichnen(); });
  } catch (e) {
    if (!daten) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
    else showError(e);
  }
}
