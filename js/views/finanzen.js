// Finanzen: Kassenstände, Einnahmen und Ausgaben von AHV und HBV – nur Summen aus der Finanzübersicht (V6). Dazu der
// Verlauf der Jahre (V21): Einnahmen und Ausgaben, Guthaben und Darlehen am Jahresende, als Säulen mit Tabelle. Ein
// Verband ohne Kassenbuch in Google Tabellen (HBV) kommt mit seinen Jahresabrechnungen aus dem Blatt „Jahre“.
// Kontoauszüge (V25): Je Kasse lässt sich der PDF-Auszug der Postbank einlesen – nur auf dem Gerät gelesen, gespeichert
// werden nur Saldo und Summen in „Vorstand-Finanzen“ (V30 – ohne Zugang zu dieser Tabelle zeigt die Seite nichts). Ist er jünger als das Kassenbuch, gilt sein Saldo. Ebenso die Umsätze
// als PDF mit frei gewähltem Zeitraum, laufend zwischen zwei Auszügen (V27). Eigene Stichworte je Kasse ordnen die Buchungen
// beim Einlesen ein (V28, Fenster in js/views/stichworte.js); Auszüge nach älteren Stichworten nennt „Konto …“.
import { html, setHtml, icon, hero, sectionTitle, skeletonList, errorBox, on, toast, showError, confirmDialog, setBusy, notice } from '../ui.js';
import { fehltHinweis, fehltBlattHinweis, FINANZEN_SCHLUESSEL } from './teile.js';
import { euro, alsDatum } from '../vorstand/logik.js';
import {
  kategorienVon, jahreVon, kassen, verlaufVon, auszuegeAus, auszuegeVon, kontoMonate, kontoKategorien, kategorieMonate, kontoZeitraeume, NICHT_ZUGEORDNET,
  istUmsaetze, auszugTitel, auszuegeVeraltet, eigeneRegeln, regelnStand,
} from '../vorstand/finanzen.js';
import { local } from '../lib/store.js';
import { KASSEN } from '../vorstand/schema.js';
import { fDateShort } from '../lib/dates.js';
import { fmt, saeulen, zahlenTabelle, grafikenBedienen, balken } from './diagramm.js';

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

/* ---------------------------------------------------------------- Konto im Verlauf (V26) */
const MONAT_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const MONAT_LANG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** „2026-11“ → „Nov 26“ oder (lang) „November 2026“ */
const monatText = (m, lang = false) => {
  const [j, n] = m.split('-').map(Number);
  return lang ? `${MONAT_LANG[n - 1]} ${j}` : `${MONAT_KURZ[n - 1]} ${String(j).slice(2)}`;
};
/** Achse: bis zwölf Monate jeder dritte, sonst jeder sechste – vom jüngsten aus gezählt, damit er immer dabei ist */
const monatAchse = (monate) => {
  const schritt = monate.length <= 12 ? 3 : 6;
  return monate.map((m, i) => ({ pos: (i + 0.5) / monate.length, text: (monate.length - 1 - i) % schritt === 0 ? monatText(m) : '' })).filter((a) => a.text);
};
const mitVorzeichen = (x) => (x == null ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${euro(Math.abs(x), { rund: true })}`);
const SAMMEL = new Set(['Sonstige Einnahmen', 'Sonstige Ausgaben', NICHT_ZUGEORDNET]);

/** Kategorien als Balken, größte zuerst, Sammelzeilen („Sonstige …“) blass am Ende; ein Tipp wählt die Kategorie */
function kategorieBalken(liste, feld, { summe, gewaehlt, link, farbe }) {
  const zeilen = liste.filter((k) => k[feld] !== 0)
    .sort((a, b) => SAMMEL.has(a.name) - SAMMEL.has(b.name) || b[feld] - a[feld]);
  return balken(zeilen.map((k) => ({
    name: k.name, wert: k[feld], text: euro(k[feld], { rund: true }), farbe, blass: SAMMEL.has(k.name), aktiv: k.name === gewaehlt,
    unter: summe > 0 ? `${Math.round((100 * Math.max(0, k[feld])) / summe)} %` : '',
    href: link(k.name === gewaehlt ? {} : { kategorie: k.name }),
    aria: `${k.name}: ${euro(k[feld], { rund: true })} – ${k.name === gewaehlt ? 'wieder alle Kategorien zeigen' : 'je Monat zeigen'}`,
  })));
}

/**
 * Konto eines Verbands im Verlauf – nur aus den eingelesenen Kontoauszügen (V26): Kontostand am Monatsende, Einnahmen
 * und Ausgaben je Monat (oder einer gewählten Kategorie) und die Kategorien im Zeitraum. Zeitraum und Kategorie stehen
 * in der Adresse (`konto`, `zeitraum`, `kategorie`), damit Zurück im Browser funktioniert.
 */
function kontoBereich(f, verband, query, { kannEinlesen = false } = {}) {
  const monate = kontoMonate(f.auszuege, verband);
  if (!monate.length) return '';
  const id = verband.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const hier = query.konto === verband;
  const zeitraeume = kontoZeitraeume(monate);
  const zeitraum = zeitraeume.find((z) => hier && z.id === query.zeitraum) || zeitraeume[0];
  const im = monate.filter((m) => zeitraum.monate.includes(m.monat));
  const achse = monatAchse(zeitraum.monate);
  const kategorien = kontoKategorien(f.auszuege, verband, zeitraum.monate);
  const gewaehlt = hier && kategorien.some((k) => k.name === query.kategorie) ? query.kategorie : '';
  const link = (q) => `#/finanzen?${new URLSearchParams({ konto: verband, zeitraum: zeitraum.id, ...q })}`;
  const liste = auszuegeVon(f.auszuege, verband);
  const erster = liste.at(-1)?.von;
  const stichworte = kannEinlesen && !f.stichworteFehlt;
  // Hinweis auf Auszüge nach älteren Stichworten – ausgeblendet bleibt er, bis sich die Stichworte wieder ändern (nur auf diesem Gerät)
  const regelStand = regelnStand(eigeneRegeln(f.stichworte, verband));
  const veraltet = stichworte && local.get(`fbv.stichwortHinweis.${verband}`) !== regelStand ? auszuegeVeraltet(f.auszuege, verband, f.stichworte) : [];

  // Kontostand am Monatsende
  const ende = [...im].reverse().find((m) => m.kontostand != null);
  const anfang = im.find((m) => m.anfang != null);
  const seit = ende && anfang ? ende.kontostand - anfang.anfang : null;
  const standAm = (m) => (m.laufend ? `${tagText(m.stand)} (letzter Auszug)` : `Ende ${monatText(m.monat, true)}`);
  const stand = figur({
    id: `konto-${id}-stand`,
    titel: `${verband} · Kontostand`,
    kennzahl: ende ? html`${euro(ende.kontostand, { rund: true })} <span>${ende.laufend ? `am ${tagText(ende.stand)}` : `Ende ${monatText(ende.monat, true)}`}</span>` : '–',
    unter: seit != null ? `${mitVorzeichen(seit)} seit Anfang ${monatText(anfang.monat, true)}` : '',
    bild: saeulen({
      werte: im.map((m) => ({ wert: Math.max(0, m.kontostand ?? 0), blass: m.laufend,
        tip: m.kontostand == null ? `${monatText(m.monat, true)}\nnicht bekannt – es fehlt ein Auszug` : `${standAm(m)}\nKontostand ${eur(m.kontostand)}` })),
      linien: anfang ? [{ wert: Math.max(0, anfang.anfang), text: `Anfang ${monatText(anfang.monat)}: ${euro(anfang.anfang, { rund: true })}` }] : [],
      achse, titelY: 'Euro', titelX: 'Monatsende',
    }),
    fuss: `${anfang ? 'Gestrichelt: der Stand zu Beginn des Zeitraums. ' : ''}${im.some((m) => m.laufend) ? 'Der laufende Monat (blass) mit dem letzten Auszug. ' : ''}${
      im.some((m) => m.kontostand == null) ? 'Wo ein Auszug fehlt, bleibt die Säule leer. ' : ''}Aus den Kontoauszügen.`,
    kopf: ['Monat', 'Kontostand'],
    zeilen: [...im].reverse().map((m) => [m.laufend ? `${monatText(m.monat, true)} bis ${tagText(m.stand)}` : monatText(m.monat, true),
      m.kontostand == null ? 'unbekannt' : betrag(m.kontostand)]),
  });

  // Einnahmen und Ausgaben je Monat – oder die der gewählten Kategorie
  const reihe = gewaehlt ? kategorieMonate(f.auszuege, verband, gewaehlt, zeitraum.monate) : im;
  const summeE = reihe.reduce((n, m) => n + m.einnahmen, 0);
  const summeA = reihe.reduce((n, m) => n + m.ausgaben, 0);
  const nur = gewaehlt && !summeA ? 'einnahmen' : gewaehlt && !summeE ? 'ausgaben' : '';
  const tipMonat = (m) => `${monatText(m.monat, true)}${im.find((x) => x.monat === m.monat)?.laufend ? ' bis heute' : ''}`;
  const monatsFigur = figur({
    id: `konto-${id}-monate`,
    titel: gewaehlt ? `${verband} · ${gewaehlt} je Monat` : `${verband} · Einnahmen und Ausgaben je Monat`,
    kennzahl: nur ? html`${euro(nur === 'einnahmen' ? summeE : summeA, { rund: true })} <span>${nur === 'einnahmen' ? 'Einnahmen' : 'Ausgaben'} · ${zeitraum.text}</span>`
      : html`${mitVorzeichen(summeE - summeA)} <span>Ergebnis · ${zeitraum.text}</span>`,
    unter: nur ? '' : `Einnahmen ${eur(summeE)} · Ausgaben ${eur(summeA)}`,
    bild: saeulen({
      werte: reihe.map((m) => (nur ? { wert: Math.max(0, m[nur]), blass: im.find((x) => x.monat === m.monat)?.laufend, tip: `${tipMonat(m)}\n${nur === 'einnahmen' ? 'Einnahmen' : 'Ausgaben'} ${eur(m[nur])}` }
        : { teile: [Math.max(0, m.einnahmen), Math.max(0, m.ausgaben)], blass: im.find((x) => x.monat === m.monat)?.laufend,
          tip: `${tipMonat(m)}\nEinnahmen ${eur(m.einnahmen)}\nAusgaben ${eur(m.ausgaben)}` })),
      reihen: nur ? [] : ['Einnahmen', 'Ausgaben'], achse, titelY: 'Euro', titelX: 'Monat',
    }),
    fuss: gewaehlt ? html`Nur die Kategorie „${gewaehlt}“. <a href="${link({})}" data-alle-kategorien>Alle Kategorien zeigen</a>`
      : 'Rücklastschriften mindern die Einnahmen. Tippe rechts auf eine Kategorie, um nur sie zu sehen.',
    kopf: nur ? ['Monat', nur === 'einnahmen' ? 'Einnahmen' : 'Ausgaben'] : ['Monat', 'Einnahmen', 'Ausgaben', 'Ergebnis'],
    zeilen: [...reihe].reverse().map((m) => (nur ? [monatText(m.monat, true), betrag(m[nur])]
      : [monatText(m.monat, true), betrag(m.einnahmen), betrag(m.ausgaben), betrag(m.einnahmen - m.ausgaben)])),
  });

  // Gruppierung nach Kategorien – die Zeilen sind zugleich die Tabelle
  const alleE = kategorien.reduce((n, k) => n + Math.max(0, k.einnahmen), 0);
  const alleA = kategorien.reduce((n, k) => n + Math.max(0, k.ausgaben), 0);
  const groesste = kategorien.filter((k) => k.ausgaben > 0 && !SAMMEL.has(k.name)).sort((a, b) => b.ausgaben - a.ausgaben)[0];
  const opt = { gewaehlt, link };
  const kat = html`<figure class="card card-pad diagramm konto-kategorien" data-grafik="konto-${id}-kategorien" aria-labelledby="grafik-konto-${id}-kategorien">
    <div class="diagramm-kopf"><h3 id="grafik-konto-${id}-kategorien">${verband} · Nach Kategorien</h3>
      <p class="diagramm-kennzahl">${euro(alleA, { rund: true })} <span>Ausgaben · ${zeitraum.text}</span></p>
      ${groesste ? html`<p class="diagramm-unter">größter Posten: ${groesste.name} (${euro(groesste.ausgaben, { rund: true })})</p>` : ''}</div>
    ${alleE ? html`<h4 class="konto-teil">Einnahmen</h4>${kategorieBalken(kategorien, 'einnahmen', { ...opt, summe: alleE })}` : ''}
    ${alleA ? html`<h4 class="konto-teil">Ausgaben</h4>${kategorieBalken(kategorien, 'ausgaben', { ...opt, summe: alleA, farbe: 'aus' })}` : ''}
    <figcaption class="diagramm-fuss">Die App ordnet jede Buchung beim Einlesen nach Stichworten in Verwendungszweck, Vorgang und Gegenseite zu und
      behält nur die Summen. Rücklastschriften mindern die Einnahmen ihrer Kategorie.${kategorien.some((k) => k.name === NICHT_ZUGEORDNET)
      ? ` „${NICHT_ZUGEORDNET}“: Auszüge, die vor den Kategorien eingelesen wurden – noch einmal einlesen, dann ordnet die App sie zu.` : ''}${stichworte
      ? html` <button type="button" class="link" data-action="stichworte" data-verband="${verband}">Eigene Stichworte${eigeneRegeln(f.stichworte, verband).length
        ? ` (${eigeneRegeln(f.stichworte, verband).length})` : ''}</button>` : ''}</figcaption>
  </figure>`;

  return html`<section class="konto" data-konto="${verband}">
    ${sectionTitle(`Konto ${verband}`)}
    <p class="small muted konto-quelle">Aus ${herkunft(liste)}${erster ? ` vom ${tagText(erster)} bis ${tagText(monate.at(-1).stand)}` : ''} · nur Summen</p>
    ${veraltet.length ? html`<div class="konto-veraltet" data-veraltet="${verband}">
      <p class="small">${icon('info', 'icon-sm')} ${veraltet.length === 1 ? 'Ein Auszug ist' : `${veraltet.length} Auszüge sind`} nach älteren Stichworten eingeordnet
        (${tagText(veraltet.at(-1).von)} bis ${tagText(veraltet[0].bis)}, in der Liste markiert). Lies ${veraltet.length === 1 ? 'ihn' : 'sie'} noch einmal ein, dann
        ordnet die App ${veraltet.length === 1 ? 'ihn' : 'sie'} neu ein – doppelt zählt nichts.</p>
      <button type="button" class="btn btn-sm" data-action="neu-einlesen" data-verband="${verband}">${icon('upload', 'icon-sm')}Neu einlesen</button>
      <button type="button" class="btn btn-ghost btn-sm" data-action="hinweis-weg" data-verband="${verband}" data-stand="${regelStand}">Ausblenden</button>
    </div>` : ''}
    <div class="chips konto-zeitraum" role="group" aria-label="Zeitraum">${zeitraeume.map((z) => html`<a class="chip" href="${link({ zeitraum: z.id })}" aria-current="${z === zeitraum ? 'page' : 'false'}">${z.text}</a>`)}</div>
    <div class="grafiken">${stand}${monatsFigur}${kat}</div>
  </section>`;
}

/** „2026-12-15“ → „15.12.2026“ */
const tagText = (s) => (alsDatum(s) ? fDateShort(alsDatum(s)) : s);
const QUELLE = { kassenbuch: 'Kassenbuch', jahresabschluss: 'Jahresabrechnung', kontoauszug: 'Kontoauszug' };

/** „einem Kontoauszug“, „3 Kontoauszügen und einer Umsatzliste“ … (V27) */
function herkunft(liste) {
  const u = liste.filter((a) => istUmsaetze(a.auszug)).length;
  const k = liste.length - u;
  const teile = [k ? (k === 1 ? 'einem Kontoauszug' : `${k} Kontoauszügen`) : '', u ? (u === 1 ? 'einer Umsatzliste' : `${u} Umsatzlisten`) : ''];
  return teile.filter(Boolean).join(' und ');
}

/** Knopf zum Einlesen (V25): ein Feld für PDF-Dateien hinter einem Knopf – Tastatur und Bildschirmleser erreichen das Feld */
const einleseKnopf = (verband) => html`<label class="btn btn-sm datei-knopf">
  <input type="file" accept="application/pdf,.pdf" multiple class="sr-only" data-auszug="${verband}">
  <span data-zeichen>${icon('upload', 'icon-sm')}</span><span data-text>Kontoauszug einlesen</span></label>`;

/** Eingelesene Auszüge eines Verbands (nur Summen), jüngster zuerst; ältere hinter „… und N ältere“ */
function auszugListe(f, verband, { kannEinlesen = false } = {}) {
  const liste = auszuegeVon(f.auszuege, verband);
  if (!liste.length) return '';
  const zeigen = liste.slice(0, 12);
  const alt = new Set(kannEinlesen && !f.stichworteFehlt ? auszuegeVeraltet(f.auszuege, verband, f.stichworte).map((g) => g.id) : []);
  return html`<details class="auszuege" data-auszuege="${verband}">
    <summary>Eingelesene Kontoauszüge (${liste.length})</summary>
    <ul>${zeigen.map((a) => html`<li data-art="${istUmsaetze(a.auszug) ? 'umsaetze' : 'auszug'}">
      <div class="grow"><strong>${auszugTitel(a)}</strong> <span class="muted">${tagText(a.von)} – ${tagText(a.bis)}</span>${alt.has(a.id)
        ? html` <span class="badge badge-gold" data-alt-stichworte>ältere Stichworte</span>` : ''}
        <span class="small tabular">Saldo ${euro(a.neuerSaldo)} · +${euro(a.einnahmen)} · −${euro(a.ausgaben)} · ${a.buchungen === 1 ? '1\u00a0Buchung' : `${a.buchungen}\u00a0Buchungen`}</span></div>
      <button type="button" class="btn btn-ghost btn-sm" data-action="auszug-entfernen" data-verband="${verband}" data-id="${a.id}"
        aria-label="${auszugTitel(a)} ${tagText(a.von)} – ${tagText(a.bis)} entfernen">Entfernen</button>
    </li>`)}</ul>
    ${liste.length > zeigen.length ? html`<p class="small muted">… und ${liste.length - zeigen.length} ältere</p>` : ''}
  </details>`;
}

function kassenKarte(app, f, v, kannEinlesen) {
  const kassenbuch = app.cfg.finanzen?.[v.verband.toLowerCase()]?.kassenbuch;
  const kasse = KASSEN.find((k) => k === v.verband.toUpperCase()); // Auszüge nur für AHV und HBV (Schema)
  const fuss = html`${kannEinlesen && kasse ? html`<p class="kasse-knoepfe">${einleseKnopf(kasse)}${f.stichworteFehlt ? ''
    : html`<button type="button" class="btn btn-ghost btn-sm" data-action="stichworte" data-verband="${kasse}">${icon('edit', 'icon-sm')}Stichworte</button>`}</p>` : ''}${auszugListe(f, v.verband, { kannEinlesen })}
    ${kassenbuch ? html`<p style="margin:.75rem 0 0"><a class="small" href="https://docs.google.com/spreadsheets/d/${kassenbuch}/edit" target="_blank" rel="noopener">${icon('external', 'icon-sm')} Kassenbuch öffnen</a>
      <span class="tiny muted">– nur mit Freigabe (Kassenwart, Vorsitz)</span></p>` : ''}`;
  if (v.quelle === 'leer' || v.quelle === 'kategorien') {
    return html`<section class="card card-pad kasse" data-kasse="${v.verband}">
      <h2 class="card-title">${v.verband}</h2>
      <p class="kasse-stand tabular">–</p>
      <p class="small muted">${kannEinlesen && kasse ? 'Noch kein Kontostand. Lies den Kontoauszug oder die Umsätze als PDF ein – die App liest sie nur auf diesem Gerät und behält nur die Summen.'
        : 'Noch kein Kontostand.'}</p>
      ${fuss}
    </section>`;
  }
  const abschluss = v.quelle === 'jahresabschluss';
  const auszug = v.quelle === 'kontoauszug';
  const jahrText = v.jahr ?? new Date().getFullYear();
  const zeitraum = auszug && v.ab !== `${v.jahr}-01-01` ? `seit ${tagText(v.ab)}` : jahrText;
  const ergebnis = v.einnahmenJahr != null && v.ausgabenJahr != null ? v.einnahmenJahr - v.ausgabenJahr : null;
  const quelle = auszug && v.auszug?.umsaetze ? 'Umsätze' : QUELLE[v.quelle] || '';
  const konto = auszug && v.auszug?.konto ? v.auszug.konto : '';
  const zeit = auszug && v.auszug?.zeit ? `, ${v.auszug.zeit} Uhr` : '';
  const luecke = auszug ? v.auszug?.luecke : null;
  return html`<section class="card card-pad kasse" data-kasse="${v.verband}" data-quelle="${v.quelle}">
    <div class="row between wrap"><h2 class="card-title">${v.verband}</h2>${v.stand ? html`<span class="small muted">Stand ${tagText(v.stand)}${zeit}${quelle ? ` · ${quelle}` : ''}${konto
      ? html` · <span class="nowrap">Konto ${konto}</span>` : ''}</span>` : ''}</div>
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

let letzterSprung = '';

export default async function finanzen(ctx) {
  const { el, app, query } = ctx;
  setHtml(el, html`${hero('Finanzen', 'Kontostände und Summen – keine Einzelbuchungen')}<div data-inhalt>${skeletonList(2, 'sk-card')}</div>`);
  // Wer „Vorstand-Finanzen“ in Google nicht öffnen darf, sieht hier nichts (V30)
  if (!app.finanzen) {
    on(el, 'click', '[data-action=retry]', () => app.refresh());
    let ja;
    try {
      ja = await app.finanzZugang();
    } catch (e) {
      if (ctx.alive()) setHtml(el.querySelector('[data-inhalt]'), errorBox(e));
      return;
    }
    if (!ctx.alive()) return;
    if (!ja) {
      setHtml(el.querySelector('[data-inhalt]'), notice('info', 'Kein Zugang zu den Finanzen',
        'Die Kassen von AHV und HBV sieht nur, wer in Google für die Tabelle „Vorstand-Finanzen“ freigegeben ist. Brauchst du sie für dein Amt, frag die Admins der App.'));
      return;
    }
  }
  let stand = null;
  // nach einem Tipp auf Zeitraum oder Kategorie zurück zum Konto – einmal, nicht nach dem Neuladen derselben Adresse
  let springen = !!query.konto && location.hash !== letzterSprung;
  letzterSprung = location.hash;

  const zeichnen = (f) => {
    if (!ctx.alive()) return;
    stand = f;
    const box = el.querySelector('[data-inhalt]');
    const alle = kassen(f, { immer: KASSEN });
    const kannEinlesen = !f.auszuegeFehlt && !f.auszuegeAlt;
    const jahre = jahreVon(f);
    const jahr = jahre.includes(Number(query.jahr)) ? Number(query.jahr) : jahre[0];
    const verlauf = alle.map((v) => verlaufGrafiken(v.verband, verlaufVon(f, v.verband))).filter(Boolean);
    setHtml(box, html`
      ${fehltBlattHinweis(app, [f.auszuegeFehlt && 'Kontoauszuege', f.stichworteFehlt && 'Stichworte', f.verlaufFehlt && 'Verlauf'].filter(Boolean), f.auszuegeAlt ? ['Kontoauszuege'] : [],
        app.cfg.finanzDaten ? 'Vorstand-Finanzen' : 'Vorstand-Daten')}
      <div class="grid-2">${alle.map((v) => kassenKarte(app, f, v, kannEinlesen))}</div>
      ${f.uebersicht ? '' : html`<div style="margin-top:1rem">${fehltHinweis(app, 'Die Finanzübersicht')}</div>
        <p class="small muted" style="margin-top:.75rem">Die Übersicht füllt ein kleines Skript in den Kassenbüchern (apps-script/Finanzuebersicht.gs): täglich Kontostand,
        Summen je Kategorie und die Zahl offener Beiträge – ohne Einzelbuchungen und Namen.</p>`}
      ${KASSEN.map((v) => kontoBereich(f, v, query, { kannEinlesen }))}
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
      <p class="small muted" style="margin-top:1.25rem">${icon('shield', 'icon-sm')} Die App zeigt nur Summen. Einen Kontoauszug oder die Umsätze liest sie nur auf diesem
        Gerät und behält davon nur Saldo und Summen je Monat und Kategorie – keine Buchungen, keine Namen, keine Verwendungszwecke. Einzelbuchungen und
        Beitragsstände einzelner Personen bleiben im Kassenbuch.</p>
      ${kannEinlesen ? html`<p class="small muted">${icon('info', 'icon-sm')} Zwischen zwei Kontoauszügen: die Umsätze im Online-Banking ab dem Monatsersten als PDF
        speichern und einlesen. Jede neue Liste ersetzt die vorige, der Kontoauszug später alle; was schon eingelesen ist, zählt die App nie doppelt.</p>` : ''}`);
    if (springen) {
      springen = false;
      const ziel = el.querySelector(query.kategorie ? `[data-konto="${CSS.escape(query.konto)}"] [data-grafik$="-monate"]` : `[data-konto="${CSS.escape(query.konto)}"]`);
      if (ziel) requestAnimationFrame(() => ziel.scrollIntoView({ block: 'start' }));
    }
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
  // Eigene Stichworte (V28): Fenster erst beim Öffnen laden; danach neu zeichnen und das Neu-Einlesen anbieten
  on(el, 'click', '[data-action=stichworte]', async (e, btn) => {
    const verband = btn.dataset.verband;
    const { stichworteFenster } = await import('./stichworte.js');
    const eigene = (stand?.auszuege || []).filter((a) => a.verband.toUpperCase() === verband.toUpperCase());
    stichworteFenster(app, verband, {
      zeilen: stand?.stichworte || [],
      kategorien: [...new Set(eigene.flatMap((a) => a.kategorien.map((k) => k.name)))],
      gespeichert: async () => {
        const da = eigene.length > 0;
        await app.forget(FINANZEN_SCHLUESSEL);
        app.refresh();
        toast('Stichworte gespeichert – sie gelten ab dem nächsten Einlesen.', da ? { action: 'Auszüge neu einlesen', onAction: () => dateiWaehlen(verband), timeout: 9000 } : {});
      },
    });
  });
  on(el, 'click', '[data-action=neu-einlesen]', (e, btn) => dateiWaehlen(btn.dataset.verband));
  on(el, 'click', '[data-action=hinweis-weg]', (e, btn) => {
    local.set(`fbv.stichwortHinweis.${btn.dataset.verband}`, btn.dataset.stand);
    btn.closest('[data-veraltet]')?.remove();
  });
  on(el, 'click', '[data-action=auszug-entfernen]', async (e, btn) => {
    const a = auszuegeVon(stand?.auszuege, btn.dataset.verband).find((x) => x.id === btn.dataset.id);
    if (!a) return;
    const name = `${a.auszug ? auszugTitel(a) : 'Den Auszug'} (${tagText(a.von)} – ${tagText(a.bis)})`;
    if (!(await confirmDialog(`${name} entfernen? Der Kontostand und die Summen zählen dann ohne ${istUmsaetze(a.auszug) ? 'sie. Sie lassen' : 'ihn. Er lässt'} sich jederzeit wieder einlesen.`,
      { title: 'Kontoauszug entfernen', ok: 'Entfernen', danger: true }))) return;
    setBusy(btn, true);
    try {
      await archivieren(app, a.teile);
      toast(`${auszugTitel(a)} entfernt`);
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

/** Das Dateifeld einer Kasse öffnen (aus einem Tipp heraus – sonst lässt der Browser es nicht zu) */
const dateiWaehlen = (verband) => document.querySelector(`[data-kasse="${CSS.escape(verband)}"] input[data-auszug]`)?.click();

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
 * Kontoauszüge und Umsätze einlesen (V25, V27): jede Datei nur im Speicher lesen und auf den Cent prüfen, eingeordnet nach
 * den eigenen Stichworten der Kasse (V28), dann einordnen – der ältere Stand zuerst, so gewinnt der neueste: schon
 * eingelesen? ersetzt sie Eingelesenes? anderes Konto? – und alle neuen mit einer Anfrage speichern, nur die Summen.
 * Meldet alles mit kurzen Hinweisen; „Rückgängig“ archiviert, was gerade gespeichert wurde. true, wenn etwas gespeichert
 * oder ersetzt wurde.
 */
async function einlesen(app, verband, dateien) {
  const [k, frisch] = await Promise.all([import('../vorstand/kontoauszug.js'), app.backend.einleseStand(),
    new Promise((r) => setTimeout(r, 40))]); // erst den Knopf zeichnen
  const regelnFuer = (v) => eigeneRegeln(frisch.stichworte, v);
  const gelesen = [];
  const hinweise = [];
  for (const d of dateien) {
    try {
      gelesen.push(k.auszugLesen(new Uint8Array(await d.arrayBuffer()), { eigene: regelnFuer(verband) }));
    } catch (err) {
      hinweise.push({ fehler: true, text: dateien.length > 1 ? `${d.name}: ${err.message}` : err.message });
    }
  }
  gelesen.sort(k.reihenfolge);
  const roh = frisch.auszuege;
  let neu = []; // { id: 'neu:…', zeile } – noch nicht gespeichert; eine spätere Datei kann sie wieder ersetzen
  let nr = 0;
  const ersetzt = new Set();
  const ziel = new Map();
  const zeitraum = (zeilen) => `vom ${k.datumText(zeilen[0].von)} bis ${k.datumText(zeilen.reduce((m, x) => (x.bis > m ? x.bis : m), zeilen[0].bis))}`;
  const vorhanden = () => auszuegeAus([...roh.filter((r) => !ersetzt.has(r.id)), ...neu.map((n) => ({ ...n.zeile, id: n.id }))]);
  for (let s of gelesen) {
    let e = k.einordnen(s, verband, vorhanden());
    if (e.umgeleitet) { // das Konto gehört zur anderen Kasse: mit deren Stichworten einordnen
      s = k.neuEingeordnet(s, regelnFuer(e.verband));
      e = { ...k.einordnen(s, e.verband, vorhanden()), umgeleitet: true };
    }
    const name = k.auszugName(s);
    if (e.status === 'doppelt') hinweise.push({ text: `${name} ist schon eingelesen.` });
    else if (e.status === 'enthalten') {
      hinweise.push({ text: `${name} liegt im schon eingelesenen Zeitraum ${zeitraum([e.mit])} – nichts Neues.` });
    } else if (e.status === 'ueberschneidet') {
      hinweise.push({
        fehler: true,
        text: `${name} überschneidet sich mit dem Eingelesenen ${zeitraum([e.mit])}, und die Kontostände passen nicht zusammen – nicht gespeichert. `
          + `Ein Zeitraum ab dem ${k.datumText(e.mit.von)} ersetzt ihn.`,
      });
    } else if (e.status === 'anderesKonto') {
      hinweise.push({ fehler: true, text: `${name} ist vom Konto ${s.konto}, der ${e.verband} hat schon Auszüge vom Konto ${e.konto}. Ein zweites Konto je Verband kennt die App noch nicht – nicht gespeichert.` });
    } else {
      const raus = new Set(e.alte.map((x) => x.id));
      neu = neu.filter((n) => !raus.has(n.id));
      e.alte.forEach((x) => { if (!String(x.id).startsWith('neu:')) ersetzt.add(x.id); });
      neu.push(...k.zeilenFuer(e.s, e.verband).map((zeile) => ({ id: `neu:${nr++}`, zeile })));
      ziel.set(e.verband, e.s);
      if (e.gleicherAuszug) {
        hinweise.push({ text: e.alte.some((x) => x.kategorienText) ? `${name} neu eingeordnet – nach den aktuellen Stichworten.`
          : `${name} war schon eingelesen – Summen je Monat und Kategorie sind jetzt dabei.` });
      }
      else if (e.alte.length) hinweise.push({ text: `${name} ersetzt das Eingelesene ${zeitraum(e.alte)}.` });
      if (e.gekuerzt?.vorn) hinweise.push({ text: `${name}: bis ${k.datumText(e.gekuerzt.vorn)} war schon eingelesen – übernommen ab ${k.datumText(e.s.von)}.` });
      if (e.gekuerzt?.hinten) hinweise.push({ text: `${name}: ab ${k.datumText(e.gekuerzt.hinten)} war schon eingelesen – übernommen bis ${k.datumText(e.s.bis)}.` });
      if (e.umgeleitet) hinweise.push({ text: `Das Konto ${s.konto} gehört zum ${e.verband} – ${name} dort eingelesen.` });
      if (e.luecke) hinweise.push({ text: `Vor ${name} fehlt wohl ein Auszug: Der alte Saldo passt nicht zum Auszug bis ${k.datumText(e.luecke.nach)}.` });
    }
  }
  // erst die alten Zeilen eines ersetzten Auszugs archivieren, dann die neuen anlegen: Scheitert das Anlegen, fehlt der
  // Auszug (noch einmal einlesen) – doppelt gezählt wird er nie
  const alte = roh.filter((r) => ersetzt.has(r.id));
  if (alte.length) await archivieren(app, alte);
  let angelegt = [];
  if (neu.length) angelegt = await app.backend.anlegenMehrere('Kontoauszuege', neu.map((n) => n.zeile));
  for (const h of hinweise) {
    if (h.fehler) showError(Object.assign(new Error(h.text), { code: 'eingabe' }), 'Kontoauszug');
    else toast(h.text, { type: 'info', timeout: 7000 });
  }
  if (!angelegt.length) return !!alte.length;
  const stuecke = new Set(neu.map((n) => `${n.zeile.konto}|${n.zeile.auszug || n.zeile.von}`)).size;
  const [v, s] = [...ziel].at(-1);
  const text = `${stuecke === 1 ? k.auszugName(s) : `${stuecke} Auszüge`} eingelesen – ${v}: ${euro(s.teile.at(-1).neuerSaldo / 100)} am ${k.datumText(s.bis)}`;
  // „Rückgängig“ nur für ganz neue Auszüge – ein ersetzter alter lässt sich nicht zurückholen (archiviert ist archiviert)
  if (alte.length) toast(text);
  else {
    toast(text, {
      action: 'Rückgängig',
      onAction: () => archivieren(app, angelegt)
        .then(async () => { toast('Rückgängig gemacht'); await app.forget(FINANZEN_SCHLUESSEL); app.refresh(); })
        .catch((err) => showError(err)),
    });
  }
  return true;
}
