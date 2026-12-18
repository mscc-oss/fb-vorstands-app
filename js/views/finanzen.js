// Finanzen: Kassenstände, Einnahmen und Ausgaben von AHV und HBV – nur Summen aus der Finanzübersicht (V6). Dazu der
// Verlauf der Jahre (V21): Einnahmen und Ausgaben, Guthaben und Darlehen am Jahresende, als Säulen mit Tabelle. Ein
// Verband ohne Kassenbuch in Google Tabellen (HBV) kommt mit seinen Jahresabrechnungen aus dem Blatt „Jahre“.
// Kontoauszüge (V25): Je Kasse lässt sich der PDF-Auszug der Postbank einlesen – nur auf dem Gerät gelesen, gespeichert
// werden nur Saldo und Summen in „Vorstand-Daten“. Ist er jünger als das Kassenbuch, gilt sein Saldo.
import { html, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, on, toast, showError, confirmDialog, setBusy } from '../ui.js';
import { fehltHinweis, fehltBlattHinweis, FINANZEN_SCHLUESSEL } from './teile.js';
import { euro, alsDatum } from '../vorstand/logik.js';
import { kategorienVon, jahreVon, kassen, verlaufVon, auszuegeAus, auszuegeVon } from '../vorstand/finanzen.js';
import { KASSEN } from '../vorstand/schema.js';
import { fDateShort } from '../lib/dates.js';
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

/** „2026-12-15“ → „15.12.2026“ */
const tagText = (s) => (alsDatum(s) ? fDateShort(alsDatum(s)) : s);
const QUELLE = { kassenbuch: 'Kassenbuch', jahresabschluss: 'Jahresabrechnung', kontoauszug: 'Kontoauszug' };

/** Knopf zum Einlesen (V25): ein Feld für PDF-Dateien hinter einem Knopf – Tastatur und Bildschirmleser erreichen das Feld */
const einleseKnopf = (verband) => html`<label class="btn btn-sm datei-knopf">
  <input type="file" accept="application/pdf,.pdf" multiple class="sr-only" data-auszug="${verband}">
  <span data-zeichen>${icon('upload', 'icon-sm')}</span><span data-text>Kontoauszug einlesen</span></label>`;

/** Eingelesene Auszüge eines Verbands (nur Summen), jüngster zuerst; ältere hinter „… und N ältere“ */
function auszugListe(f, verband) {
  const liste = auszuegeVon(f.auszuege, verband);
  if (!liste.length) return '';
  const zeigen = liste.slice(0, 12);
  return html`<details class="auszuege" data-auszuege="${verband}">
    <summary>Eingelesene Kontoauszüge (${liste.length})</summary>
    <ul>${zeigen.map((a) => html`<li>
      <div class="grow"><strong>${a.auszug ? `Auszug ${a.auszug}` : 'Auszug'}</strong> <span class="muted">${tagText(a.von)} – ${tagText(a.bis)}</span>
        <span class="small tabular">Saldo ${euro(a.neuerSaldo)} · +${euro(a.einnahmen)} · −${euro(a.ausgaben)} · ${a.buchungen === 1 ? '1\u00a0Buchung' : `${a.buchungen}\u00a0Buchungen`}</span></div>
      <button type="button" class="btn btn-ghost btn-sm" data-action="auszug-entfernen" data-verband="${verband}" data-id="${a.id}"
        aria-label="${a.auszug ? `Auszug ${a.auszug}` : `Auszug ${tagText(a.von)} – ${tagText(a.bis)}`} entfernen">Entfernen</button>
    </li>`)}</ul>
    ${liste.length > zeigen.length ? html`<p class="small muted">… und ${liste.length - zeigen.length} ältere</p>` : ''}
  </details>`;
}

function kassenKarte(app, f, v, kannEinlesen) {
  const kassenbuch = app.cfg.finanzen?.[v.verband.toLowerCase()]?.kassenbuch;
  const kasse = KASSEN.find((k) => k === v.verband.toUpperCase()); // Auszüge nur für AHV und HBV (Schema)
  const fuss = html`${kannEinlesen && kasse ? html`<p class="kasse-knoepfe">${einleseKnopf(kasse)}</p>` : ''}${auszugListe(f, v.verband)}
    ${kassenbuch ? html`<p style="margin:.75rem 0 0"><a class="small" href="https://docs.google.com/spreadsheets/d/${kassenbuch}/edit" target="_blank" rel="noopener">${icon('external', 'icon-sm')} Kassenbuch öffnen</a>
      <span class="tiny muted">– nur mit Freigabe (Kassenwart, Vorsitz)</span></p>` : ''}`;
  if (v.quelle === 'leer' || v.quelle === 'kategorien') {
    return html`<section class="card card-pad kasse" data-kasse="${v.verband}">
      <h2 class="card-title">${v.verband}</h2>
      <p class="kasse-stand tabular">–</p>
      <p class="small muted">${kannEinlesen && kasse ? 'Noch kein Kontostand. Lies den Kontoauszug als PDF ein – die App liest ihn nur auf diesem Gerät und behält nur die Summen.'
        : 'Noch kein Kontostand.'}</p>
      ${fuss}
    </section>`;
  }
  const abschluss = v.quelle === 'jahresabschluss';
  const auszug = v.quelle === 'kontoauszug';
  const jahrText = v.jahr ?? new Date().getFullYear();
  const zeitraum = auszug && v.ab !== `${v.jahr}-01-01` ? `seit ${tagText(v.ab)}` : jahrText;
  const ergebnis = v.einnahmenJahr != null && v.ausgabenJahr != null ? v.einnahmenJahr - v.ausgabenJahr : null;
  const quelle = `${QUELLE[v.quelle] || ''}${auszug && v.auszug?.konto ? ` · Konto ${v.auszug.konto}` : ''}`;
  const luecke = auszug ? v.auszug?.luecke : null;
  return html`<section class="card card-pad kasse" data-kasse="${v.verband}" data-quelle="${v.quelle}">
    <div class="row between wrap"><h2 class="card-title">${v.verband}</h2>${v.stand ? html`<span class="small muted">Stand ${tagText(v.stand)}${quelle ? ` · ${quelle}` : ''}</span>` : ''}</div>
    <p class="kasse-stand tabular">${v.kontostand != null ? euro(v.kontostand) : '–'}</p>
    <p class="small muted" style="margin-top:-.5rem">${abschluss ? 'Guthaben am Jahresende' : 'Kontostand'}</p>
    <dl class="kasse-zahlen">
      <div><dt>Einnahmen ${zeitraum}</dt><dd class="tabular">${v.einnahmenJahr != null ? euro(v.einnahmenJahr) : '–'}</dd></div>
      <div><dt>Ausgaben ${zeitraum}</dt><dd class="tabular">${v.ausgabenJahr != null ? euro(v.ausgabenJahr) : '–'}</dd></div>
      <div><dt>Ergebnis</dt><dd class="tabular ${ergebnis < 0 ? 'due-red' : ''}">${ergebnis != null ? euro(ergebnis) : '–'}</dd></div>
      ${abschluss || v.darlehen != null ? html`<div><dt>Darlehen${!abschluss && v.darlehenJahr ? ` 31.12.${v.darlehenJahr}` : ''}</dt><dd class="tabular">${v.darlehen != null ? euro(v.darlehen) : '–'}</dd></div>`
        : v.mitKassenbuch ? html`<div><dt>Offene Beiträge</dt><dd class="tabular ${v.offeneBeitraege ? 'due-gold' : ''}">${v.offeneBeitraege}${v.offenerBetrag ? ` · ${euro(v.offenerBetrag)}` : ''}</dd></div>` : ''}
    </dl>
    ${luecke ? html`<p class="small due-gold" style="margin:.75rem 0 0">${icon('alert', 'icon-sm')} Zwischen ${tagText(luecke.nach)} und ${tagText(luecke.vor)} fehlt wohl ein Auszug – der alte Saldo passt nicht.
      Die Summen zählen darum erst ab ${tagText(luecke.vor)}.</p>` : ''}
    ${fuss}
  </section>`;
}

export default async function finanzen(ctx) {
  const { el, app, query } = ctx;
  setHtml(el, html`${hero('Finanzen', 'Kontostände und Summen – keine Einzelbuchungen')}<div data-inhalt>${skeletonList(2, 'sk-card')}</div>`);
  let stand = null;

  const zeichnen = (f) => {
    if (!ctx.alive()) return;
    stand = f;
    const box = el.querySelector('[data-inhalt]');
    const alle = kassen(f, { immer: KASSEN });
    const kannEinlesen = !f.auszuegeFehlt;
    const jahre = jahreVon(f);
    const jahr = jahre.includes(Number(query.jahr)) ? Number(query.jahr) : jahre[0];
    const verlauf = alle.map((v) => verlaufGrafiken(v.verband, verlaufVon(f, v.verband))).filter(Boolean);
    setHtml(box, html`
      ${f.auszuegeFehlt ? fehltBlattHinweis(app, ['Kontoauszuege']) : ''}
      <div class="grid-2">${alle.map((v) => kassenKarte(app, f, v, kannEinlesen))}</div>
      ${f.uebersicht ? '' : html`<div style="margin-top:1rem">${fehltHinweis(app, 'Die Finanzübersicht')}</div>
        <p class="small muted" style="margin-top:.75rem">Die Übersicht füllt ein kleines Skript in den Kassenbüchern (apps-script/Finanzuebersicht.gs): täglich Kontostand,
        Summen je Kategorie und die Zahl offener Beiträge – ohne Einzelbuchungen und Namen.</p>`}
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
      <p class="small muted" style="margin-top:1.25rem">${icon('shield', 'icon-sm')} Die App zeigt nur Summen. Einen Kontoauszug liest sie nur auf diesem Gerät und
        behält davon nur Saldo und Summen – keine Buchungen, keine Namen. Einzelbuchungen und Beitragsstände einzelner Personen bleiben im Kassenbuch.</p>`);
  };

  const neuLaden = async () => {
    await app.forget(FINANZEN_SCHLUESSEL);
    app.refresh();
  };

  on(el, 'click', '[data-action=retry]', () => app.refresh());
  on(el, 'change', 'input[data-auszug]', async (e, input) => {
    const dateien = [...(input.files || [])];
    const knopf = input.closest('.datei-knopf');
    input.value = '';
    if (!dateien.length) return;
    knopfBeschaeftigt(knopf, true);
    try {
      if (await einlesen(app, input.dataset.auszug, dateien)) await neuLaden();
    } catch (err) {
      showError(err, 'Kontoauszug nicht eingelesen');
    } finally {
      if (knopf.isConnected) knopfBeschaeftigt(knopf, false);
    }
  });
  on(el, 'click', '[data-action=auszug-entfernen]', async (e, btn) => {
    const a = auszuegeVon(stand?.auszuege, btn.dataset.verband).find((x) => x.id === btn.dataset.id);
    if (!a) return;
    const name = `${a.auszug ? `Auszug ${a.auszug}` : 'Den Auszug'} (${tagText(a.von)} – ${tagText(a.bis)})`;
    if (!(await confirmDialog(`${name} entfernen? Der Kontostand und die Summen zählen dann ohne ihn. Er lässt sich jederzeit wieder einlesen.`,
      { title: 'Kontoauszug entfernen', ok: 'Entfernen', danger: true }))) return;
    setBusy(btn, true);
    try {
      await archivieren(app, a.teile);
      toast(`${a.auszug ? `Auszug ${a.auszug}` : 'Auszug'} entfernt`);
      await neuLaden();
    } catch (err) {
      setBusy(btn, false);
      showError(err);
      if (err?.code === 'konflikt') await neuLaden();
    }
  });
  grafikenBedienen(el);
  let geladen = false;
  try {
    await app.load(FINANZEN_SCHLUESSEL, () => app.backend.finanzen(), (f) => { geladen = true; zeichnen(f); }, { maxAge: 10 * 60_000 });
  } catch (e) {
    if (!geladen) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
  }
}

/** Zeilen archivieren – nie löschen (V3) */
const archivieren = (app, zeilen) => app.backend.aendernMehrere(zeilen.map((d) => ({ blatt: 'Kontoauszuege', id: d.id, stand: d.geaendert, zeile: d._zeile, archivieren: true })));

function knopfBeschaeftigt(knopf, an) {
  if (!knopf) return;
  knopf.querySelector('input').disabled = an;
  knopf.classList.toggle('beschaeftigt', an);
  knopf.setAttribute('aria-busy', String(an));
  setHtml(knopf.querySelector('[data-zeichen]'), an ? html`<span class="spinner"></span>` : icon('upload', 'icon-sm'));
  knopf.querySelector('[data-text]').textContent = an ? 'Lese Kontoauszug …' : 'Kontoauszug einlesen';
}

/**
 * Kontoauszüge einlesen (V25): jede Datei nur im Speicher lesen und auf den Cent prüfen, dann einordnen (schon
 * eingelesen? anderes Konto?) und alle neuen mit einer Anfrage speichern – nur die Summen. Meldet alles mit kurzen
 * Hinweisen; „Rückgängig“ archiviert, was gerade gespeichert wurde. true, wenn etwas gespeichert wurde.
 */
async function einlesen(app, verband, dateien) {
  const [k] = await Promise.all([import('../vorstand/kontoauszug.js'), new Promise((r) => setTimeout(r, 40))]); // erst den Knopf zeichnen
  const gelesen = [];
  const hinweise = [];
  for (const d of dateien) {
    try {
      gelesen.push(k.auszugLesen(new Uint8Array(await d.arrayBuffer())));
    } catch (err) {
      hinweise.push({ fehler: true, text: dateien.length > 1 ? `${d.name}: ${err.message}` : err.message });
    }
  }
  gelesen.sort((x, y) => x.von.localeCompare(y.von));
  const vorhandene = gelesen.length ? auszuegeAus(await app.backend.liste('Kontoauszuege')) : [];
  const neu = [];
  const ziel = new Map();
  for (const s of gelesen) {
    const e = k.einordnen(s, verband, [...vorhandene, ...auszuegeAus(neu)]);
    const name = k.auszugName(s);
    if (e.status === 'doppelt') hinweise.push({ text: `${name} ist schon eingelesen.` });
    else if (e.status === 'ueberschneidet') {
      hinweise.push({ fehler: true, text: `${name} überschneidet sich mit dem Auszug vom ${k.datumText(e.mit.von)} bis ${k.datumText(e.mit.bis)} – nicht gespeichert.` });
    } else if (e.status === 'anderesKonto') {
      hinweise.push({ fehler: true, text: `${name} ist vom Konto ${s.konto}, der ${e.verband} hat schon Auszüge vom Konto ${e.konto}. Ein zweites Konto je Verband kennt die App noch nicht – nicht gespeichert.` });
    } else {
      neu.push(...k.zeilenFuer(s, e.verband));
      ziel.set(e.verband, s);
      if (e.umgeleitet) hinweise.push({ text: `Das Konto ${s.konto} gehört zum ${e.verband} – ${name} dort eingelesen.` });
      if (e.luecke) hinweise.push({ text: `Vor ${name} fehlt wohl ein Auszug: Der alte Saldo passt nicht zum Auszug bis ${k.datumText(e.luecke.nach)}.` });
    }
  }
  let angelegt = [];
  if (neu.length) angelegt = await app.backend.anlegenMehrere('Kontoauszuege', neu);
  for (const h of hinweise) {
    if (h.fehler) showError(Object.assign(new Error(h.text), { code: 'eingabe' }), 'Kontoauszug');
    else toast(h.text, { type: 'info', timeout: 7000 });
  }
  if (!angelegt.length) return false;
  const stuecke = new Set(neu.map((z) => `${z.konto}|${z.auszug || z.von}`)).size;
  const [v, s] = [...ziel].at(-1);
  toast(`${stuecke === 1 ? k.auszugName(s) : `${stuecke} Auszüge`} eingelesen – ${v}: ${euro(s.teile.at(-1).neuerSaldo / 100)} am ${k.datumText(s.bis)}`, {
    action: 'Rückgängig',
    onAction: () => archivieren(app, angelegt)
      .then(async () => { toast('Rückgängig gemacht'); await app.forget(FINANZEN_SCHLUESSEL); app.refresh(); })
      .catch((err) => showError(err)),
  });
  return true;
}
