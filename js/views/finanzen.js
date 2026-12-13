// Finanzen: Kassenstände, Einnahmen und Ausgaben von AHV und HBV – nur Summen aus der Finanzübersicht (V6). Dazu der
// Verlauf der Jahre (V21): Einnahmen und Ausgaben, Guthaben und Darlehen am Jahresende, als Säulen mit Tabelle. Ein
// Verband ohne Kassenbuch in Google Tabellen (HBV) kommt mit seinen Jahresabrechnungen aus dem Blatt „Jahre“.
import { html, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, emptyState, on } from '../ui.js';
import { fehltHinweis } from './teile.js';
import { euro, alsDatum } from '../vorstand/logik.js';
import { kategorienVon, jahreVon, kassen, verlaufVon } from '../vorstand/finanzen.js';
import { fDate } from '../lib/dates.js';
import { fmt, saeulen, zahlenTabelle, grafikenBedienen } from './diagramm.js';

const eur = (x) => (x == null ? '–' : euro(x, { rund: true }));
/** Betrag in der Tabelle: ganze Euro ohne Zeichen – die Einheit steht über der Tabelle */
const betrag = (x) => (x == null ? '–' : fmt(Math.round(x) || 0, 0));
const IN_EURO = { hinweis: 'Beträge in Euro' };

/** Achse: jedes Jahr, bei vielen nur jedes zweite (das letzte immer) */
const jahrAchse = (zeilen) => zeilen.map((z, i) => ({ pos: (i + 0.5) / zeilen.length, text: zeilen.length <= 6 || (zeilen.length - 1 - i) % 2 === 0 ? String(z.jahr) : '' }))
  .filter((a) => a.text);

const figur = ({ id, titel, kennzahl, unter, bild, fuss, kopf, zeilen }) => html`<figure class="card card-pad diagramm" data-grafik="${id}" aria-labelledby="grafik-${id}">
  <div class="diagramm-kopf"><h3 id="grafik-${id}">${titel}</h3><p class="diagramm-kennzahl">${kennzahl}</p>${unter ? html`<p class="diagramm-unter">${unter}</p>` : ''}</div>
  ${bild}
  ${fuss ? html`<figcaption class="diagramm-fuss">${fuss}</figcaption>` : ''}
  ${zahlenTabelle(kopf, zeilen, IN_EURO)}
</figure>`;

/** Verlauf eines Verbands: Einnahmen und Ausgaben je Jahr, Guthaben und Darlehen am Jahresende (ab zwei Jahren) */
function verlaufGrafiken(verband, zeilen) {
  if (zeilen.length < 2) return '';
  const id = verband.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const bisHeute = (z) => (z.laufend ? ' bis heute' : '');
  const fertig = zeilen.filter((z) => !z.laufend && z.ergebnis != null);
  const letzte = fertig.at(-1);
  const ergebnis = figur({
    id: `${id}-ergebnis`,
    titel: `${verband} · Einnahmen und Ausgaben`,
    kennzahl: letzte ? html`${eur(letzte.ergebnis)} <span>Ergebnis ${letzte.jahr}</span>` : '–',
    unter: letzte ? `Einnahmen ${eur(letzte.einnahmen)} · Ausgaben ${eur(letzte.ausgaben)}` : '',
    bild: saeulen({
      werte: zeilen.map((z) => ({ teile: [z.einnahmen ?? 0, z.ausgaben ?? 0], blass: z.laufend,
        tip: `${z.jahr}${bisHeute(z)}\nEinnahmen ${eur(z.einnahmen)}\nAusgaben ${eur(z.ausgaben)}` })),
      reihen: ['Einnahmen', 'Ausgaben'], achse: jahrAchse(zeilen), titelY: 'Euro', titelX: 'Jahr',
    }),
    fuss: zeilen.some((z) => z.laufend) ? 'Das laufende Jahr (blass) zählt bis heute.' : '',
    kopf: ['Jahr', 'Einnahmen', 'Ausgaben', 'Ergebnis'],
    zeilen: [...zeilen].reverse().map((z) => [`${z.jahr}${bisHeute(z)}`, betrag(z.einnahmen), betrag(z.ausgaben), betrag(z.ergebnis)]),
  });
  const mitStand = zeilen.filter((z) => z.kontostand != null);
  if (mitStand.length < 2) return ergebnis;
  const mitDarlehen = mitStand.some((z) => z.darlehen != null);
  const ende = mitStand.filter((z) => !z.laufend).at(-1) || mitStand.at(-1);
  const stichtag = (z) => (z.laufend ? 'heute' : `31.12.${z.jahr}`);
  const vermoegen = figur({
    id: `${id}-vermoegen`,
    titel: mitDarlehen ? `${verband} · Guthaben und Darlehen` : `${verband} · Guthaben`,
    kennzahl: html`${eur(mitDarlehen ? ende.saldo : ende.kontostand)} <span>${mitDarlehen ? 'Saldo' : 'Guthaben'} am ${stichtag(ende)}</span>`,
    unter: mitDarlehen ? `Guthaben ${eur(ende.kontostand)} · Darlehen ${eur(ende.darlehen ?? 0)}` : '',
    bild: saeulen({
      werte: mitStand.map((z) => (mitDarlehen
        ? { teile: [z.kontostand, z.darlehen ?? 0], blass: z.laufend, tip: `${stichtag(z)}\nGuthaben ${eur(z.kontostand)}\nDarlehen ${eur(z.darlehen ?? 0)}` }
        : { wert: z.kontostand, blass: z.laufend, tip: `${stichtag(z)}\nGuthaben ${eur(z.kontostand)}` })),
      reihen: mitDarlehen ? ['Guthaben', 'Darlehen'] : [], achse: jahrAchse(mitStand), titelY: 'Euro', titelX: 'Jahresende',
    }),
    fuss: `${mitDarlehen ? 'Saldo = Guthaben auf allen Konten und in der Kasse minus Restschuld der Darlehen. ' : ''}${
      zeilen.some((z) => z.abschluss) ? 'Aus den Jahresabrechnungen' : 'Aus dem Kassenbuch zurückgerechnet'}${mitStand.some((z) => z.laufend) ? '; das laufende Jahr (blass) mit dem Stand von heute' : ''}.`,
    kopf: mitDarlehen ? ['Jahresende', 'Guthaben', 'Darlehen', 'Saldo'] : ['Jahresende', 'Guthaben'],
    zeilen: [...mitStand].reverse().map((z) => {
      const ende = z.laufend ? 'heute' : String(z.jahr);
      return mitDarlehen ? [ende, betrag(z.kontostand), betrag(z.darlehen ?? 0), betrag(z.saldo)] : [ende, betrag(z.kontostand)];
    }),
  });
  return html`${ergebnis}${vermoegen}`;
}

export default async function finanzen(ctx) {
  const { el, app, query } = ctx;
  setHtml(el, html`${hero('Finanzen', 'Summen aus den Kassenbüchern · nur lesen')}<div data-inhalt>${skeletonList(2, 'sk-card')}</div>`);
  if (!app.cfg.finanzuebersicht) {
    setHtml(el.querySelector('[data-inhalt]'), html`${fehltHinweis(app, 'Die Finanzübersicht')}
      <p class="small muted" style="margin-top:1rem">Die Übersicht füllt ein kleines Skript in den Kassenbüchern (apps-script/Finanzuebersicht.gs): täglich Kontostand,
      Summen je Kategorie und die Zahl offener Beiträge – ohne Einzelbuchungen und Namen.</p>`);
    return;
  }

  const zeichnen = (f) => {
    if (!ctx.alive()) return;
    const box = el.querySelector('[data-inhalt]');
    const alle = f ? kassen(f) : [];
    if (!alle.length) {
      setHtml(box, html`<div class="card">${emptyState('euro', 'Noch keine Zahlen', 'Die Finanzübersicht ist leer – läuft das Skript in den Kassenbüchern schon, oder fehlen die Jahre aus der Jahresabrechnung?')}</div>`);
      return;
    }
    const jahre = jahreVon(f);
    const jahr = jahre.includes(Number(query.jahr)) ? Number(query.jahr) : jahre[0];
    const verlauf = alle.map((v) => verlaufGrafiken(v.verband, verlaufVon(f, v.verband))).filter(Boolean);
    setHtml(box, html`
      <div class="grid-2">${alle.map((v) => {
        const abschluss = v.quelle === 'jahresabschluss';
        const jahrText = v.jahr ?? new Date().getFullYear();
        const ergebnis = v.einnahmenJahr != null && v.ausgabenJahr != null ? v.einnahmenJahr - v.ausgabenJahr : null;
        const kassenbuch = app.cfg.finanzen?.[v.verband.toLowerCase()]?.kassenbuch;
        return html`<section class="card card-pad kasse" data-kasse="${v.verband}">
          <div class="row between wrap"><h2 class="card-title">${v.verband}</h2>${v.stand ? html`<span class="small muted">Stand ${alsDatum(v.stand) ? fDate(alsDatum(v.stand)) : v.stand}${abschluss ? ' · Jahresabrechnung' : ''}</span>` : ''}</div>
          <p class="kasse-stand tabular">${v.kontostand != null ? euro(v.kontostand) : '–'}</p>
          <p class="small muted" style="margin-top:-.5rem">${abschluss ? 'Guthaben am Jahresende' : 'Kontostand'}</p>
          <dl class="kasse-zahlen">
            <div><dt>Einnahmen ${jahrText}</dt><dd class="tabular">${v.einnahmenJahr != null ? euro(v.einnahmenJahr) : '–'}</dd></div>
            <div><dt>Ausgaben ${jahrText}</dt><dd class="tabular">${v.ausgabenJahr != null ? euro(v.ausgabenJahr) : '–'}</dd></div>
            <div><dt>Ergebnis</dt><dd class="tabular ${ergebnis < 0 ? 'due-red' : ''}">${ergebnis != null ? euro(ergebnis) : '–'}</dd></div>
            ${abschluss || v.darlehen != null ? html`<div><dt>Darlehen</dt><dd class="tabular">${v.darlehen != null ? euro(v.darlehen) : '–'}</dd></div>`
              : html`<div><dt>Offene Beiträge</dt><dd class="tabular ${v.offeneBeitraege ? 'due-gold' : ''}">${v.offeneBeitraege}${v.offenerBetrag ? ` · ${euro(v.offenerBetrag)}` : ''}</dd></div>`}
          </dl>
          ${kassenbuch ? html`<p style="margin:.75rem 0 0"><a class="small" href="https://docs.google.com/spreadsheets/d/${kassenbuch}/edit" target="_blank" rel="noopener">${icon('external', 'icon-sm')} Kassenbuch öffnen</a>
            <span class="tiny muted">– nur mit Freigabe (Kassenwart, Vorsitz)</span></p>` : ''}
        </section>`;
      })}</div>
      ${verlauf.length ? html`${sectionTitle('Verlauf der Jahre')}<div class="grafiken" data-verlauf>${verlauf}</div>` : ''}
      ${jahre.length ? html`
        ${sectionTitle('Nach Kategorien')}
        <div class="chips">${jahre.map((j) => html`<a class="chip" href="#/finanzen?jahr=${j}" aria-current="${j === jahr ? 'page' : 'false'}">${j}</a>`)}</div>
        <div class="grid-2">${alle.filter((v) => f.kategorien.some((r) => r.verband.toUpperCase() === v.verband.toUpperCase())).map((v) => {
          const kat = kategorienVon(f, v.verband, jahr);
          const max = Math.max(1, ...kat.map((k) => Math.max(k.einnahmen, k.ausgaben)));
          const summeE = kat.reduce((n, k) => n + k.einnahmen, 0);
          const summeA = kat.reduce((n, k) => n + k.ausgaben, 0);
          return html`<section class="card card-pad">
            <h3 class="card-title">${v.verband} ${jahr}</h3>
            ${kat.length ? html`<div class="balken">${kat.map((k) => html`<div class="balken-zeile">
              <span class="balken-name">${k.kategorie}</span>
              ${k.einnahmen ? html`<span class="balken-spur"><i class="ein" style="width:${(100 * k.einnahmen / max).toFixed(1)}%"></i></span><span class="balken-wert tabular">+${euro(k.einnahmen, { rund: true })}</span>` : ''}
              ${k.ausgaben ? html`<span class="balken-spur"><i class="aus" style="width:${(100 * k.ausgaben / max).toFixed(1)}%"></i></span><span class="balken-wert tabular">−${euro(k.ausgaben, { rund: true })}</span>` : ''}
            </div>`)}</div>
            <p class="small" style="margin:.75rem 0 0"><span class="legende ein"></span>Einnahmen ${euro(summeE, { rund: true })} · <span class="legende aus"></span>Ausgaben ${euro(summeA, { rund: true })}</p>`
              : html`<p class="small muted">Für ${jahr} gibt es keine Zahlen.</p>`}
          </section>`;
        })}</div>` : ''}
      <p class="small muted" style="margin-top:1.25rem">${icon('shield', 'icon-sm')} Die App zeigt nur Summen. Einzelbuchungen und Beitragsstände einzelner Personen bleiben im Kassenbuch.</p>`);
  };

  on(el, 'click', '[data-action=retry]', () => app.refresh());
  grafikenBedienen(el);
  let geladen = false;
  try {
    await app.load('finanzen', () => app.backend.finanzen(), (f) => { geladen = true; zeichnen(f); }, { maxAge: 10 * 60_000 });
  } catch (e) {
    if (!geladen) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
  }
}
