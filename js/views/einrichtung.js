// Einrichtung (Admins): Google-Anmeldung, Tabellen, Kalender, Protokoll-Dokument und Ordner verbinden, prüfen,
// Konfiguration herunterladen.
// Die App schreibt die Konfiguration nicht selbst nach Drive (kein Drive-Schreibrecht, V4): config_vorstand.json wird
// heruntergeladen und von Hand in die geteilte Ablage gelegt, config.js ins Repository.
import { html, setHtml, icon, hero, sectionTitle, notice, on, toast, showError, setBusy, formData, downloadText, confirmDialog } from '../ui.js';
import {
  config, saveOverride, clearOverride, hasOverride, publicConfigContent, privateConfigContent, isGoogleConfigured, currentBaseUrl,
} from '../config.js';
import * as auth from '../auth.js';
import { blaetterIn, spaltenVon } from '../vorstand/schema.js';
import { finanzReste, finanzenTrennen, tabelleAlsAnfrage, TITEL_DATEN, TITEL_FINANZEN } from '../vorstand/trennen.js';
import { inEinrichtung, zielePruefen } from '../vorstand/waechter.js';
import { adressenAusZeilen, adressBlatt } from '../vorstand/adressen.js';
import { finanzenAusZeilen, FINANZ_BLAETTER, kassen } from '../vorstand/finanzen.js';
import { query } from '../backend/backend.js';
import { spalte } from '../vorstand/tabelle.js';
import { eingabe, textfeld, DATEN_SCHLUESSEL, FINANZEN_SCHLUESSEL } from './teile.js';
import { GOOGLE_G } from '../icons.js';
import { idAus } from '../lib/text.js';
import { privateConfigTesten, validatePrivateConfig } from '../lib/konfiguration.js';

export { idAus };

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const CAL = 'https://www.googleapis.com/calendar/v3';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const DOCS = 'https://docs.googleapis.com/v1/documents';
const ANLEITUNG = 'https://github.com/mscc-oss/fb-vorstands-app/blob/main/docs/EINRICHTUNG.md';
const enc = encodeURIComponent;

const zeilen = (s) => String(s || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

/** Formular → Werte der privaten Konfiguration */
export function werteAusFormular(d, basis = config) {
  const rollen = {};
  for (const z of zeilen(d.rollen)) {
    const m = z.match(/^([^\s=:,;]+@[^\s=:,;]+)\s*[=:,;]?\s*(.*)$/);
    if (m) rollen[m[1].toLowerCase()] = m[2].trim();
  }
  const finanzen = {};
  for (const [k, feld] of [['ahv', 'kassenbuchAhv'], ['hbv', 'kassenbuchHbv']]) {
    if (d[feld]) finanzen[k] = { ...(basis.finanzen?.[k] || {}), kassenbuch: idAus(d[feld]) };
  }
  return {
    vorstandDaten: idAus(d.vorstandDaten),
    finanzDaten: idAus(d.finanzDaten),
    vorstandskalender: String(d.vorstandskalender || '').trim(),
    protokollDoc: idAus(d.protokollDoc),
    verbindungskalender: String(d.verbindungskalender || '').trim(),
    adressverzeichnis: idAus(d.adressverzeichnis),
    adressenBlatt: String(d.adressenBlatt || '').trim(),
    finanzuebersicht: idAus(d.finanzuebersicht),
    finanzen,
    ordner: { protokolle: idAus(d.ordnerProtokolle), vertraege: idAus(d.ordnerVertraege) },
    vorstandGruppe: String(d.vorstandGruppe || '').trim().toLowerCase(),
    gruppeOhneFinanzen: String(d.gruppeOhneFinanzen || '').trim().toLowerCase(),
    admins: zeilen(String(d.admins || '').replace(/[,;]/g, '\n')).map((x) => x.toLowerCase()),
    rollen,
  };
}

function fehlerText(e) {
  const text = `${e?.message || ''} ${e?.reason || ''}`;
  if (e?.status === 403 && /has not been used|is disabled|not enabled/i.test(text)) {
    return 'Diese Google-Schnittstelle ist im Cloud-Projekt noch nicht eingeschaltet (Google Cloud Console → „APIs & Dienste“ → „Bibliothek“).';
  }
  if (e?.code === 'scope' || (e?.status === 403 && /insufficient|scope/i.test(text))) return 'Dir fehlt die Berechtigung – einmal ab- und wieder anmelden und alles erlauben.';
  if (e?.status === 403) return 'Kein Zugriff – ist sie für die Gruppe des Vorstands freigegeben?';
  if (e?.status === 404) return 'Nicht gefunden – bitte die ID prüfen.';
  if (e?.status === 0) return 'Keine Verbindung.';
  return e?.message || String(e);
}

/** Sind in einer Tabelle alle Blätter mit passender Kopfzeile da? → { ok, text, details, reparatur, blaetter: [alle Titel] } */
async function aufbauPruefen(anfrage, id, soll) {
  const meta = await anfrage('GET', `${SHEETS}/${enc(id)}${query({ fields: 'properties.title,sheets.properties.title' })}`);
  const blaetter = (meta.sheets || []).map((s) => s.properties?.title);
  const titel = meta.properties?.title || id;
  const fehlen = soll.filter((b) => !blaetter.includes(b));
  const da = soll.filter((b) => blaetter.includes(b));
  const r = da.length ? await anfrage('GET', `${SHEETS}/${enc(id)}/values:batchGet${query({ ranges: da.map((b) => `'${b}'!1:1`) })}`) : { valueRanges: [] };
  const kopf = (i) => (r.valueRanges?.[i]?.values?.[0] || []).map((v) => String(v ?? '').trim());
  const falsch = da.filter((b, i) => spaltenVon(b).some((k, j) => kopf(i)[j] !== k));
  // Kopfzeile aus einer älteren Version: stimmt, nur fehlen hinten neue Spalten – lässt sich ergänzen
  const kurz = falsch.filter((b) => {
    const ist = kopf(da.indexOf(b)).filter(Boolean);
    return ist.length > 0 && ist.length < spaltenVon(b).length && ist.every((k, j) => k === spaltenVon(b)[j]);
  });
  if (!fehlen.length && !falsch.length) return { ok: 'ok', text: `„${titel}“: alle ${da.length} Blätter mit passender Kopfzeile.`, details: [], reparatur: null, blaetter };
  return {
    ok: 'err',
    text: 'Die Tabelle passt nicht zum Aufbau der App.',
    details: [
      ...fehlen.map((b) => `Blatt „${b}“ fehlt`),
      ...falsch.map((b) => `Kopfzeile von „${b}“ passt nicht – erwartet: ${spaltenVon(b).join(', ')}`),
    ],
    reparatur: fehlen.length || kurz.length ? { tabelle: id, soll, fehlen, kurz } : null,
    blaetter,
  };
}

/** Kann die Gruppe ohne Finanzen diese Datei öffnen (V30)? 'ja' | 'nein' | '' (für dieses Konto nicht zu sehen) */
async function gruppeDarf(anfrage, id, gruppe) {
  try {
    const r = await anfrage('GET', `${DRIVE}/files/${enc(id)}/permissions${query({ fields: 'permissions(type,emailAddress,domain,role)', pageSize: 100, supportsAllDrives: true })}`);
    // für alle in der Domain oder mit dem Link freigegeben heißt: auch für diese Gruppe
    return (r.permissions || []).some((p) => ['domain', 'anyone'].includes(p.type) || String(p.emailAddress || '').toLowerCase() === gruppe) ? 'ja' : 'nein';
  } catch {
    return '';
  }
}

/** Alles lesend prüfen. Liefert [{ name, ok: 'ok'|'warn'|'err'|'aus', text, details }] */
export async function pruefen(anfrage, w) {
  const out = [];
  const add = (name, ok, text, details = [], reparatur = null) => out.push({ name, ok, text, details, reparatur });

  try {
    zielePruefen(w);
  } catch (e) {
    add('Schreibschutz', 'err', e.message);
  }

  if (!w.vorstandDaten) {
    add('Vorstand-Daten', 'err', 'Nicht eingetragen – ohne diese Tabelle startet die App nicht.');
  } else {
    try {
      const r = await aufbauPruefen(anfrage, w.vorstandDaten, blaetterIn('daten', { finanzGetrennt: !!w.finanzDaten }));
      // Getrennt (V30) heißt: in „Vorstand-Daten“ steht nichts mehr über Finanzen – sonst sähe es jeder mit Zugang zur App
      const reste = w.finanzDaten ? await finanzReste(anfrage, w.vorstandDaten, r.blaetter) : { blaetter: [], verlauf: 0 };
      if (reste.blaetter.length || reste.verlauf) {
        add('Vorstand-Daten', 'err', 'Hier stehen noch Finanzdaten – wer die App nutzt, kann sie in Google lesen. „Finanzen trennen“ legt eine Tabelle ohne sie an.', [
          ...reste.blaetter.map((b) => `Blatt „${b}“`), ...(reste.verlauf ? [`${reste.verlauf} Einträge über Finanzen im „Verlauf“`] : []), ...r.details,
        ], r.reparatur);
      } else add('Vorstand-Daten', r.ok, r.text, r.details, r.reparatur);
    } catch (e) {
      add('Vorstand-Daten', 'err', fehlerText(e));
    }
  }

  // Eigene Tabelle für die Finanzen (V30): Zugang regelt allein ihre Freigabe
  if (w.finanzDaten) {
    try {
      const r = await aufbauPruefen(anfrage, w.finanzDaten, blaetterIn('finanzen'));
      add('Vorstand-Finanzen', r.ok, r.text, r.details, r.reparatur);
    } catch (e) {
      const zu = e?.status === 403 || e?.status === 404;
      add('Vorstand-Finanzen', zu ? 'warn' : 'err', zu ? 'Für dich nicht lesbar – richtig so, wenn du die Finanzen nicht sehen sollst; sonst ID und Freigabe prüfen.' : fehlerText(e));
    }
  } else if (w.gruppeOhneFinanzen) {
    add('Vorstand-Finanzen', 'err', `Nicht eingetragen: Kontoauszüge und Stichworte liegen in „Vorstand-Daten“ und wären für ${w.gruppeOhneFinanzen} lesbar. Erst „Finanzen trennen“, dann die Gruppe freigeben.`);
  } else add('Vorstand-Finanzen', 'aus', 'Nicht eingetragen (freiwillig) – dann sehen alle mit Zugang zur App auch die Finanzen.');

  // Gruppe ohne Finanzen (V30): Die Dateien mit Finanzen dürfen für sie nicht freigegeben sein
  if (w.gruppeOhneFinanzen) {
    if (w.gruppeOhneFinanzen === w.vorstandGruppe) add('Gruppe ohne Finanzen', 'err', 'Das ist dieselbe Gruppe wie die des Vorstands – bitte die Gruppe eintragen, die keine Finanzen sehen soll.');
    else {
      const dateien = [['Vorstand-Finanzen', w.finanzDaten], ['Finanzübersicht', w.finanzuebersicht],
        ...Object.entries(w.finanzen || {}).map(([k, f]) => [`Kassenbuch ${k.toUpperCase()}`, f?.kassenbuch])].filter(([, id]) => id);
      const darf = await Promise.all(dateien.map(([, id]) => gruppeDarf(anfrage, id, w.gruppeOhneFinanzen)));
      const namen = (antwort) => dateien.filter((_, i) => darf[i] === antwort).map(([n]) => `„${n}“`);
      const offen = namen('ja');
      const unklar = namen('');
      if (offen.length) {
        add('Gruppe ohne Finanzen', 'err', `${w.gruppeOhneFinanzen} kann ${offen.join(' und ')} öffnen – legt sie in eine eigene Ablage, die nur für den Vorstand mit Finanzen freigegeben ist.`);
      } else {
        const daten = w.vorstandDaten ? await gruppeDarf(anfrage, w.vorstandDaten, w.gruppeOhneFinanzen) : '';
        add('Gruppe ohne Finanzen', unklar.length || daten === 'nein' ? 'warn' : 'ok', [
          unklar.length < dateien.length ? `${w.gruppeOhneFinanzen} ist für keine lesbare Finanzdatei freigegeben.` : '',
          unklar.length ? `Freigaben für dich nicht zu sehen: ${unklar.join(', ')}.` : '',
          daten === 'nein' ? '„Vorstand-Daten“ ist für sie noch nicht freigegeben – ohne Zugriff auf die Ablage „Vorstand“ startet die App dort nicht.' : '',
          'Wer zugleich in der Gruppe des Vorstands ist, sieht die Finanzen trotzdem.',
        ].filter(Boolean).join(' '));
      }
    }
  }

  // Protokoll-Dokument (V16): lesbar, nicht im Papierkorb, und für dich bearbeitbar
  if (w.protokollDoc) {
    try {
      const d = await anfrage('GET', `${DOCS}/${enc(w.protokollDoc)}${query({ fields: 'documentId,title' })}`);
      let datei = null;
      try {
        datei = await anfrage('GET', `${DRIVE}/files/${enc(w.protokollDoc)}${query({ fields: 'trashed,capabilities(canEdit)', supportsAllDrives: true })}`);
      } catch { /* ohne Drive-Angaben reicht, dass es sich lesen lässt */ }
      if (datei?.trashed) add('Protokoll-Dokument', 'err', `„${d.title}“ liegt im Papierkorb – bitte wiederherstellen oder ein neues eintragen.`);
      else if (datei?.capabilities?.canEdit === false) add('Protokoll-Dokument', 'err', `„${d.title}“ ist für dich nur lesbar. Gebt es der Gruppe des Vorstands als „Bearbeiter“ frei.`);
      else add('Protokoll-Dokument', 'ok', `„${d.title}“ – je Sitzung hängt die App unten einen Abschnitt an, Notizen schreibt ihr selbst.`);
    } catch (e) {
      add('Protokoll-Dokument', 'err', e?.status === 404 ? 'Nicht gefunden – ist es ein Google-Dokument, und stimmt die ID?' : fehlerText(e));
    }
  } else add('Protokoll-Dokument', 'aus', 'Nicht eingetragen (freiwillig) – dann gibt es keine gemeinsamen Notizen im Dokument.');

  const kalender = async (id) => anfrage('GET', `${CAL}/calendars/${enc(id)}/events${query({ maxResults: 1, timeMin: new Date().toISOString(), singleEvents: true })}`);
  if (!w.vorstandskalender) {
    add('Vorstandskalender', 'err', 'Nicht eingetragen.');
  } else {
    try {
      const r = await kalender(w.vorstandskalender);
      const darf = ['writer', 'owner'].includes(r.accessRole);
      add('Vorstandskalender', darf ? 'ok' : 'err', darf ? `„${r.summary || w.vorstandskalender}“ – du darfst Termine eintragen.`
        : `„${r.summary || w.vorstandskalender}“ ist für dich nur lesbar. Gebt ihn der Gruppe des Vorstands mit „Änderungen an Terminen vornehmen“ frei.`);
    } catch (e) {
      add('Vorstandskalender', 'err', fehlerText(e));
    }
  }

  if (w.verbindungskalender) {
    try {
      const r = await kalender(w.verbindungskalender);
      add('Kalender der Verbindung', 'ok', `„${r.summary || w.verbindungskalender}“ – wird nur gelesen.`);
    } catch (e) {
      add('Kalender der Verbindung', 'warn', fehlerText(e));
    }
  } else add('Kalender der Verbindung', 'aus', 'Nicht eingetragen (freiwillig).');

  if (w.adressverzeichnis) {
    try {
      const meta = await anfrage('GET', `${SHEETS}/${enc(w.adressverzeichnis)}${query({ fields: 'sheets.properties.title' })}`);
      const blatt = adressBlatt(meta, w.adressenBlatt);
      const r = await anfrage('GET', `${SHEETS}/${enc(w.adressverzeichnis)}/values/${enc(`'${blatt.replace(/'/g, "''")}'!A1:AZ`)}${query({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING' })}`);
      const p = adressenAusZeilen(r.values || []);
      add('Adressverzeichnis', p.length ? 'ok' : 'warn',
        `Blatt „${blatt}“: ${p.length} Personen, davon ${p.filter((x) => x.status).length} mit Status und ${p.filter((x) => x.geburtstag).length} mit Geburtsdatum – wird nur gelesen.`);
    } catch (e) {
      add('Adressverzeichnis', 'err', fehlerText(e));
    }
  } else add('Adressverzeichnis', 'aus', 'Nicht eingetragen (freiwillig) – dann fehlt der Bereich „Mitglieder“.');

  if (w.finanzuebersicht) {
    try {
      // „Stand“ und „Kategorien“ füllt das Skript, „Jahre“ trägt man aus der Jahresabrechnung ein (V21) – jedes ist freiwillig
      const meta = await anfrage('GET', `${SHEETS}/${enc(w.finanzuebersicht)}${query({ fields: 'sheets.properties.title' })}`);
      const da = new Set((meta.sheets || []).map((x) => x.properties?.title));
      const blaetter = Object.keys(FINANZ_BLAETTER).filter((b) => da.has(b));
      if (!blaetter.length) throw new Error('Keines der Blätter „Stand“, „Kategorien“ oder „Jahre“ gefunden.');
      const r = await anfrage('GET', `${SHEETS}/${enc(w.finanzuebersicht)}/values:batchGet${query({ ranges: blaetter.map((b) => `'${b}'!A1:Z`), valueRenderOption: 'UNFORMATTED_VALUE' })}`);
      const werte = (b) => (blaetter.includes(b) ? r.valueRanges?.[blaetter.indexOf(b)]?.values || [] : []);
      const f = finanzenAusZeilen(werte('Stand'), werte('Kategorien'), werte('Jahre'));
      const k = kassen(f);
      add('Finanzübersicht', k.length ? 'ok' : 'warn', k.length
        ? `${k.map((v) => `${v.verband} (${v.quelle === 'kassenbuch' ? 'Kassenbuch' : v.quelle === 'jahresabschluss' ? `Jahresabrechnung ${v.jahr}` : 'nur Kategorien'})`).join(', ')}, ${f.kategorien.length} Zeilen nach Kategorien, ${f.jahre.length} Jahresabschlüsse – wird nur gelesen.`
        : 'Lesbar, aber noch leer – läuft das Skript in den Kassenbüchern schon, oder fehlen die Jahre aus der Jahresabrechnung?');
    } catch (e) {
      add('Finanzübersicht', 'err', `${fehlerText(e)} Erwartet werden die Blätter „Stand“ und „Kategorien“ (vom Skript) und/oder „Jahre“ (aus der Jahresabrechnung).`);
    }
  } else add('Finanzübersicht', 'aus', 'Nicht eingetragen (freiwillig).');

  for (const [k, f] of Object.entries(w.finanzen || {})) {
    if (!f?.kassenbuch) continue;
    try {
      const m = await anfrage('GET', `${SHEETS}/${enc(f.kassenbuch)}${query({ fields: 'properties.title' })}`);
      add(`Kassenbuch ${k.toUpperCase()}`, 'ok', `„${m.properties?.title || f.kassenbuch}“ – für dich lesbar; die App schreibt nie hinein.`);
    } catch (e) {
      add(`Kassenbuch ${k.toUpperCase()}`, 'aus', e?.status === 403 || e?.status === 404
        ? 'Für dich nicht lesbar – richtig so, wenn nur Kassenwart und Vorsitz Zugriff haben.' : fehlerText(e));
    }
  }

  for (const [k, name] of [['protokolle', 'Ordner „Protokolle“'], ['vertraege', 'Ordner „Verträge“']]) {
    const id = w.ordner?.[k];
    if (!id) { add(name, 'aus', 'Nicht eingetragen (freiwillig).'); continue; }
    try {
      const r = await anfrage('GET', `${DRIVE}/files${query({ q: `'${id}' in parents and trashed = false`, fields: 'files(id)', pageSize: 200, supportsAllDrives: true, includeItemsFromAllDrives: true })}`);
      add(name, 'ok', `${(r.files || []).length} Dateien – wird nur gelesen.`);
    } catch (e) {
      add(name, 'err', fehlerText(e));
    }
  }

  add('Admins', w.admins.length ? 'ok' : 'err', w.admins.length ? w.admins.join(', ') : 'Mindestens eine E-Mail-Adresse eintragen.');
  const n = Object.keys(w.rollen || {}).length;
  add('Rollen', n ? 'ok' : 'warn', n ? `${n} Personen mit Amt.` : 'Noch keine Rollen – dann bietet die App bei „Wer kümmert sich?“ nur dich selbst an.');
  return out;
}

const ZEICHEN = { ok: 'checkCircle', warn: 'alert', err: 'x', aus: 'minus' };

function ergebnisListe(liste) {
  return html`<ul class="res-status">${liste.map((r) => html`<li class="${r.ok === 'ok' ? 'is-set' : ''} res-${r.ok}">${icon(ZEICHEN[r.ok])}<span><strong>${r.name}:</strong> ${r.text}
    ${r.details.length ? html`<ul class="check-lines">${r.details.map((d) => html`<li>${d}</li>`)}</ul>` : ''}
    ${r.reparatur ? html`<span class="row wrap" style="margin-top:.5rem"><button type="button" class="btn btn-sm btn-primary" data-action="tabelle-ergaenzen" data-name="${r.name}">${icon('tool', 'icon-sm')}Tabelle ergänzen</button>
      <span class="small muted">${[...r.reparatur.fehlen.map((b) => `Blatt „${b}“ anlegen`), ...r.reparatur.kurz.map((b) => `Kopfzeile von „${b}“ ergänzen`)].join(' · ')}</span></span>` : ''}</span></li>`)}</ul>`;
}

/**
 * Fehlende Blätter des Schemas anlegen und Kopfzeilen schreiben (V13) – nur auf Klick, nur in der eingetragenen
 * Tabelle, nur genau die Spaltennamen des Schemas. Vorhandene Daten bleiben unberührt.
 */
async function tabelleErgaenzen(anfrage, { tabelle, soll: blaetter, fehlen, kurz }) {
  await inEinrichtung(async () => {
    if (fehlen.length) {
      await anfrage('POST', `${SHEETS}/${enc(tabelle)}:batchUpdate`, {
        requests: fehlen.map((b) => ({ addSheet: { properties: { title: b, gridProperties: { frozenRowCount: 1 } } } })),
      });
    }
    for (const b of [...fehlen, ...kurz]) {
      const soll = spaltenVon(b);
      await anfrage('PUT', `${SHEETS}/${enc(tabelle)}/values/${enc(`'${b}'!A1:${spalte(soll.length)}1`)}${query({ valueInputOption: 'RAW' })}`, { values: [soll] });
    }
  }, { tabelle, blaetter });
}

/** Admins vorbelegen: Wer die App zum ersten Mal einrichtet (noch keine Admins), ist selbst Admin. */
export function adminsVorschlag(c, app) {
  if (c.admins?.length) return c.admins;
  return app.mode !== 'demo' && app.user?.email ? [app.user.email] : [];
}

export default async function einrichtung(ctx) {
  const { el, app } = ctx;
  const c = app.cfg || config;

  // Schritt 1: Google-Anmeldung (Client-ID) – auch ohne Anmeldung erreichbar
  if (!app.user) {
    setHtml(el, html`
      ${hero('Einrichtung', 'für Admins')}
      <div class="steps">
        <section class="card step${isGoogleConfigured() ? ' done' : ''}">
          <h3>Google-Anmeldung</h3>
          <p>Die Vorstands-App braucht eine eigene OAuth-Client-ID (Google Cloud Console → „Google Auth Platform“ → „Clients“, Typ „Webanwendung“, Zielgruppe „Intern“), angelegt mit dem Admin-Konto der Verbindung. Dort eintragen:</p>
          <dl class="facts">
            <div><dt>Autorisierte JavaScript-Quelle</dt><dd><code data-quelle>${location.origin}</code></dd></div>
            <div><dt>Autorisierte Weiterleitungs-URI</dt><dd><code data-weiterleitung>${currentBaseUrl()}</code></dd></div>
          </dl>
          <form class="row wrap" data-form="client" style="align-items:flex-end">
            <div class="grow">${eingabe('googleClientId', 'Client-ID', { wert: config.googleClientId || '', platzhalter: '…apps.googleusercontent.com' })}</div>
            <button class="btn btn-primary" type="submit" style="margin-bottom:.875rem">Auf diesem Gerät übernehmen</button>
          </form>
          <p class="small muted">Dauerhaft für alle gilt die Client-ID erst, wenn sie in <code>config.js</code> im Repository steht (Schritt „Konfiguration herunterladen“ nach der Anmeldung).</p>
        </section>
        <section class="card step">
          <h3>Anmelden und Daten verbinden</h3>
          ${isGoogleConfigured() ? html`<p><button class="google-btn" data-action="login">${GOOGLE_G}<span>Mit Google anmelden</span></button></p>`
            : html`<p class="muted">Zuerst die Client-ID eintragen.</p>`}
          <p class="small">Ausführliche Anleitung: <a href="${ANLEITUNG}" target="_blank" rel="noopener">docs/EINRICHTUNG.md</a></p>
        </section>
      </div>`);
    on(el, 'submit', '[data-form=client]', (e, form) => {
      e.preventDefault();
      const id = String(new FormData(form).get('googleClientId') || '').trim();
      if (!/\.apps\.googleusercontent\.com$/.test(id)) { toast('Das sieht nicht wie eine Client-ID aus (…apps.googleusercontent.com).', { type: 'err' }); return; }
      saveOverride({ googleClientId: id });
      toast('Client-ID übernommen');
      app.refresh();
    });
    on(el, 'click', '[data-action=login]', () => auth.login({ returnTo: '#/einrichtung', selectAccount: true }));
    return;
  }

  if (!app.isAdmin()) {
    setHtml(el, html`${hero('Einrichtung')}${notice('gold', 'Nur für Admins', 'Die Einrichtung können nur die Admins der App öffnen.')}`);
    return;
  }

  const kb = (k) => c.finanzen?.[k]?.kassenbuch || '';
  setHtml(el, html`
    ${hero('Einrichtung', app.mode === 'demo' ? 'Demo – mit den erfundenen Daten ausprobieren' : 'Tabellen, Kalender und Ordner verbinden')}
    ${app.mode === 'demo' ? notice('info', 'Demo', 'Hier lässt sich die Prüfung gefahrlos ausprobieren – sie liest die erfundenen Daten. Gespeichert wird nichts.') : ''}
    ${!app.eingerichtet && app.mode !== 'demo' ? notice('gold', 'Noch nicht eingerichtet', 'Trage mindestens die Tabelle „Vorstand-Daten“ und den Vorstandskalender ein. Alles liegt am besten in der geteilten Ablage „Vorstand“.') : ''}
    <form data-form="einrichtung" novalidate>
      ${sectionTitle('Lesen und schreiben')}
      <div class="card card-pad">
        <p class="small muted" style="margin-top:0">Hier schreibt die App – sonst nirgends. Ins Protokoll-Dokument nur ihre eigenen Abschnitte.</p>
        <div class="row wrap" style="align-items:flex-end">
          <div class="grow">${eingabe('vorstandDaten', 'Tabelle „Vorstand-Daten“', { wert: c.vorstandDaten, platzhalter: 'ID oder Adresse der Tabelle', hint: 'Aufbau: ein Blatt je Bereich, Kopfzeile wie in der App' })}</div>
          <button type="button" class="btn" data-action="tabelle-anlegen" style="margin-bottom:.875rem">${icon('plus', 'icon-sm')}Neu anlegen</button>
        </div>
        <div data-neu-tabelle></div>
        <div class="row wrap" style="align-items:flex-end">
          <div class="grow">${eingabe('finanzDaten', 'Tabelle „Vorstand-Finanzen“ (freiwillig)', { wert: c.finanzDaten || '', platzhalter: 'ID oder Adresse der Tabelle', hint: 'Kontoauszüge und Stichworte getrennt vom Rest – nur wer diese Tabelle öffnen darf, sieht die Finanzen' })}</div>
          <button type="button" class="btn" data-action="finanzen-trennen" style="margin-bottom:.875rem">${icon('lock', 'icon-sm')}Finanzen trennen</button>
        </div>
        <div data-neu-finanzen></div>
        ${eingabe('vorstandskalender', 'Vorstandskalender (Kalender-ID)', { wert: c.vorstandskalender, platzhalter: '…@group.calendar.google.com', hint: 'Google Kalender → Einstellungen des Kalenders → „Kalender integrieren“' })}
        <div class="row wrap" style="align-items:flex-end">
          <div class="grow">${eingabe('protokollDoc', 'Protokoll-Dokument (Google Docs, freiwillig)', { wert: c.protokollDoc || '', platzhalter: 'ID oder Adresse des Dokuments', hint: 'ein fortlaufendes Dokument für alle Sitzungen – Notizen schreibt ihr dort gemeinsam' })}</div>
          <button type="button" class="btn" data-action="dok-anlegen" style="margin-bottom:.875rem">${icon('plus', 'icon-sm')}Neu anlegen</button>
        </div>
        <div data-neu-dok></div>
      </div>
      ${sectionTitle('Nur lesen')}
      <div class="card card-pad form-grid cols-2">
        ${eingabe('verbindungskalender', 'Kalender der Verbindung', { wert: c.verbindungskalender })}
        ${eingabe('adressverzeichnis', 'Adressverzeichnis (Tabelle)', { wert: c.adressverzeichnis })}
        ${eingabe('adressenBlatt', 'Blatt im Adressverzeichnis', { wert: c.adressenBlatt, hint: 'leer = „Adressen“, sonst das erste Blatt' })}
        ${eingabe('finanzuebersicht', 'Finanzübersicht (Tabelle)', { wert: c.finanzuebersicht, hint: 'Blätter „Stand“ und „Kategorien“ (gefüllt von Finanzuebersicht.gs), „Jahre“ von Hand aus der Jahresabrechnung' })}
        ${eingabe('kassenbuchAhv', 'Kassenbuch AHV', { wert: kb('ahv'), hint: 'nur für den Link und die Prüfung – die App liest daraus keine Einzelbuchungen' })}
        ${eingabe('kassenbuchHbv', 'Kassenbuch HBV', { wert: kb('hbv') })}
        ${eingabe('ordnerProtokolle', 'Ordner „Protokolle“', { wert: c.ordner?.protokolle })}
        ${eingabe('ordnerVertraege', 'Ordner „Verträge“', { wert: c.ordner?.vertraege })}
      </div>
      ${sectionTitle('Vorstand')}
      <div class="card card-pad">
        ${eingabe('vorstandGruppe', 'Google-Gruppe des Vorstands', { wert: c.vorstandGruppe, typ: 'email', hint: 'für Einladungen per E-Mail; dieselbe Gruppe bekommt die Ablage „Vorstand“ freigegeben' })}
        ${eingabe('gruppeOhneFinanzen', 'Google-Gruppe ohne Finanzen (freiwillig)', { wert: c.gruppeOhneFinanzen || '', typ: 'email', platzhalter: 'aktivenvorstand@…', hint: 'nutzt die App, sieht aber keine Finanzen; bekommt die Ablage „Vorstand“ freigegeben, nicht die der Finanzen, und die Einladungen zu Sitzungen' })}
        ${textfeld('admins', 'Admins (eine E-Mail-Adresse je Zeile)', { wert: adminsVorschlag(c, app).join('\n'), zeilen: 2, hint: 'dürfen die Einrichtung öffnen – mindestens du selbst' })}
        ${textfeld('rollen', 'Ämter (je Zeile: E-Mail-Adresse = Amt)', { wert: Object.entries(c.rollen || {}).map(([e, a]) => `${e} = ${a}`).join('\n'), zeilen: 6, platzhalter: 'x@frankonia-brunonia.de = x – Sprecher' })}
      </div>
      ${sectionTitle('Öffentlich (config.js)')}
      <div class="card card-pad form-grid cols-2">
        ${eingabe('googleClientId', 'Google-Client-ID', { wert: config.googleClientId })}
        ${eingabe('privateConfigId', 'Drive-ID von config_vorstand.json', { wert: config.privateConfigId, hint: 'nach dem Hochladen in die Ablage „Vorstand“' })}
      </div>
      <div class="form-actions" style="margin-top:1rem;justify-content:flex-start">
        <button type="button" class="btn btn-primary" data-action="pruefen">${icon('check', 'icon-sm')}Verbindung prüfen</button>
        ${app.mode !== 'demo' ? html`<button type="button" class="btn" data-action="uebernehmen">${icon('smartphone', 'icon-sm')}Auf diesem Gerät übernehmen</button>` : ''}
        <button type="button" class="btn" data-action="privat">${icon('download', 'icon-sm')}config_vorstand.json</button>
        <button type="button" class="btn" data-action="oeffentlich">${icon('download', 'icon-sm')}config.js</button>
        ${hasOverride() && app.mode !== 'demo' ? html`<button type="button" class="btn btn-ghost" data-action="vergessen">Lokale Einstellungen löschen</button>` : ''}
      </div>
      <div data-probe></div>
    </form>
    <section data-ergebnis></section>
    ${sectionTitle('So geht es weiter')}
    <ol class="card card-pad install-steps">
      <li><span>Prüfen, bis alles grün ist (gelb heißt: freiwillig oder nur ein Hinweis).</span></li>
      <li><span><strong>config_vorstand.json</strong> herunterladen und in die geteilte Ablage „Vorstand“ hochladen. Ihre Drive-ID oben eintragen. Später geänderte Einstellungen in Drive über „Versionen verwalten“ → „Neue Version hochladen“ ersetzen – dann bleibt die ID gleich.</span></li>
      <li><span><strong>config.js</strong> herunterladen und im Repository ersetzen – danach gilt alles für den ganzen Vorstand.</span></li>
    </ol>
    <p class="small" style="margin-top:.75rem">Ausführlich: <a href="${ANLEITUNG}" target="_blank" rel="noopener">docs/EINRICHTUNG.md</a></p>`);

  const form = el.querySelector('[data-form=einrichtung]');
  const werte = () => werteAusFormular(formData(form), c);

  let ergebnis = [];
  const konfigId = () => idAus(formData(form).privateConfigId);
  const pruefenZeigen = async () => {
    ergebnis = await pruefen(app.backend.anfrage, werte());
    // config_vorstand.json liest die App direkt aus Drive (wie beim Start) – in der Demo gibt es sie nicht
    if (app.mode !== 'demo') {
      ergebnis.push(konfigId()
        ? { name: 'config_vorstand.json', reparatur: null, ...(await privateConfigTesten(konfigId())) }
        : { name: 'config_vorstand.json', ok: 'aus', text: 'Noch nicht eingetragen – erst wenn alles andere grün ist: herunterladen, in die Ablage „Vorstand“ hochladen und den Link der Datei eintragen.', details: [], reparatur: null });
    }
    const fehler = ergebnis.filter((r) => r.ok === 'err').length;
    setHtml(el.querySelector('[data-ergebnis]'), html`${sectionTitle('Ergebnis')}
      ${fehler ? notice('red', `${fehler} ${fehler === 1 ? 'Punkt muss' : 'Punkte müssen'} noch geklärt werden`, '') : notice('green', 'Alles bereit', 'Die App kann mit diesen Einstellungen arbeiten.')}
      <div class="card card-pad">${ergebnisListe(ergebnis)}</div>`);
    el.querySelector('[data-ergebnis]').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  on(el, 'click', '[data-action=pruefen]', async (e, btn) => {
    setBusy(btn, true, 'Prüfe …');
    try {
      await pruefenZeigen();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(btn, false);
    }
  });

  on(el, 'click', '[data-action=tabelle-ergaenzen]', async (e, btn) => {
    const r = ergebnis.find((x) => x.reparatur && x.name === btn.dataset.name)?.reparatur;
    if (!r) return;
    const was = [...r.fehlen.map((b) => `das Blatt „${b}“ anlegen`), ...r.kurz.map((b) => `die Kopfzeile von „${b}“ ergänzen`)].join(', ');
    if (!(await confirmDialog(`In „${btn.dataset.name}“ ${was}? Vorhandene Einträge bleiben unverändert.`, { title: 'Tabelle ergänzen', ok: 'Ergänzen' }))) return;
    setBusy(btn, true, 'Ergänze …');
    try {
      await tabelleErgaenzen(app.backend.anfrage, r);
      await Promise.all([app.forget(DATEN_SCHLUESSEL), app.forget(FINANZEN_SCHLUESSEL)]);
      toast('Tabelle ergänzt');
      await pruefenZeigen();
    } catch (err) {
      showError(err);
      setBusy(btn, false);
    }
  });

  on(el, 'click', '[data-action=tabelle-anlegen]', async (e, btn) => {
    if (!(await confirmDialog('Eine neue Tabelle „Vorstand-Daten“ mit allen Blättern und Kopfzeilen in deinem Google Drive anlegen? Danach verschiebst du sie in die Ablage „Vorstand“.', { title: 'Tabelle anlegen', ok: 'Anlegen' }))) return;
    setBusy(btn, true, 'Lege an …');
    try {
      const blaetter = blaetterIn('daten', { finanzGetrennt: !!werte().finanzDaten });
      const r = await inEinrichtung(() => app.backend.anfrage('POST', SHEETS, tabelleAlsAnfrage('Vorstand-Daten', Object.fromEntries(blaetter.map((b) => [b, [spaltenVon(b)]])))));
      form.elements.vorstandDaten.value = r.spreadsheetId;
      setHtml(el.querySelector('[data-neu-tabelle]'), notice('green', 'Tabelle angelegt',
        'Sie liegt in deinem Google Drive. Verschiebe sie jetzt in die geteilte Ablage „Vorstand“ – die ID bleibt dabei gleich und ist schon eingetragen.',
        r.spreadsheetUrl ? html`<p style="margin-top:.5rem"><a href="${r.spreadsheetUrl}" target="_blank" rel="noopener">${icon('external', 'icon-sm')} Tabelle öffnen</a></p>` : ''));
    } catch (err) {
      showError(err);
    } finally {
      setBusy(btn, false);
    }
  });

  // Finanzen trennen (V30): zwei neue Tabellen aus der bisherigen; sie selbst bleibt unverändert
  on(el, 'click', '[data-action=finanzen-trennen]', async (e, btn) => {
    const w = werte();
    if (!w.vorstandDaten) { toast('Bitte zuerst „Vorstand-Daten“ eintragen.', { type: 'err' }); return; }
    if (!(await confirmDialog(`Die App legt in deinem Google Drive neue Tabellen an: „${TITEL_FINANZEN}“ mit Kontoauszügen und Stichworten und, falls „Vorstand-Daten“ Finanzdaten enthält, „${TITEL_DATEN}“ mit allem anderen. Eure bisherige Tabelle bleibt unverändert. Bis zum Wechsel sollte niemand etwas eintragen.`,
      { title: 'Finanzen trennen', ok: 'Trennen' }))) return;
    setBusy(btn, true, 'Trenne …');
    try {
      const r = await inEinrichtung(() => finanzenTrennen(app.backend.anfrage, w.vorstandDaten));
      form.elements.finanzDaten.value = r.finanzen.id;
      if (r.daten) form.elements.vorstandDaten.value = r.daten.id;
      const link = (url, name) => (url && app.mode !== 'demo' ? html`<a href="${url}" target="_blank" rel="noopener">${name}</a>` : html`<strong>${name}</strong>`);
      setHtml(el.querySelector('[data-neu-finanzen]'), notice('green', 'Finanzen getrennt',
        `${r.daten ? `Alle Zeilen geprüft: ${r.daten.zeilen} ohne Finanzen, ${r.finanzen.zeilen} mit.` : 'Die Finanztabelle ist angelegt.'} Die neuen IDs sind oben eingetragen. So geht es weiter:`,
        html`<ol class="check-lines" data-schritte>
          <li>In Google Drive eine geteilte Ablage „Vorstand-Finanzen“ anlegen, nur für ${w.vorstandGruppe || 'die Gruppe des Vorstands'} freigeben und ${link(r.finanzen.url, TITEL_FINANZEN)} dorthin verschieben – auch die Finanzübersicht.</li>
          ${r.daten ? html`<li>${link(r.daten.url, TITEL_DATEN)} in die Ablage „Vorstand“ verschieben. Die bisherige ${link(`https://docs.google.com/spreadsheets/d/${w.vorstandDaten}/edit`, 'Vorstand-Daten')} aus dieser Ablage heraus zu den Finanzen verschieben – sie enthält noch alles.</li>` : ''}
          <li>Unten <strong>config_vorstand.json</strong> herunterladen und in Drive als neue Version hochladen. Danach starten alle die App neu.</li>
          <li>Erst jetzt ${w.gruppeOhneFinanzen || 'die Gruppe ohne Finanzen'} zur Ablage „Vorstand“ hinzufügen, ihr den Vorstandskalender („Änderungen an Terminen vornehmen“) und das Adressverzeichnis (nur lesen) freigeben und hier noch einmal prüfen.</li>
        </ol>
        ${r.weitere.length ? html`<p class="small">Nicht mitgenommen, weil sie nicht zur App gehören: ${r.weitere.map((b) => `„${b}“`).join(', ')}.</p>` : ''}`));
    } catch (err) {
      showError(err, 'Finanzen nicht getrennt');
    } finally {
      setBusy(btn, false);
    }
  });

  on(el, 'click', '[data-action=dok-anlegen]', async (e, btn) => {
    if (!(await confirmDialog('Ein neues, leeres Google-Dokument „Protokolle des Vorstands“ in deinem Google Drive anlegen? Danach verschiebst du es in die Ablage „Vorstand“.', { title: 'Protokoll-Dokument anlegen', ok: 'Anlegen' }))) return;
    setBusy(btn, true, 'Lege an …');
    try {
      const r = await inEinrichtung(() => app.backend.anfrage('POST', DOCS, { title: 'Protokolle des Vorstands' }));
      form.elements.protokollDoc.value = r.documentId;
      setHtml(el.querySelector('[data-neu-dok]'), notice('green', 'Dokument angelegt',
        'Es liegt in deinem Google Drive. Verschiebe es jetzt in die geteilte Ablage „Vorstand“ – die ID bleibt dabei gleich und ist schon eingetragen. Die erste Sitzung setzt oben eine kurze Erklärung hinein.',
        app.mode === 'demo' ? '' : html`<p style="margin-top:.5rem"><a href="https://docs.google.com/document/d/${r.documentId}/edit" target="_blank" rel="noopener">${icon('external', 'icon-sm')} Dokument öffnen</a></p>`));
    } catch (err) {
      showError(err);
    } finally {
      setBusy(btn, false);
    }
  });

  on(el, 'click', '[data-action=uebernehmen]', async (e, btn) => {
    const d = formData(form);
    const id = idAus(d.privateConfigId);
    const probe = el.querySelector('[data-probe]');
    setHtml(probe, '');
    // Eine neue Drive-ID von config_vorstand.json erst probelesen – mit einer falschen käme hier niemand mehr hinein (V14)
    if (id && id !== String(config.privateConfigId || '')) {
      setBusy(btn, true, 'Prüfe config_vorstand.json …');
      const r = await privateConfigTesten(id);
      setBusy(btn, false);
      if (r.ok === 'err') {
        setHtml(probe, html`<div style="margin-top:1rem">${notice('red', 'Nicht übernommen: config_vorstand.json', `${r.text} Auf diesem Gerät bleibt alles, wie es war.`,
          r.details.length ? html`<ul class="check-lines">${r.details.map((x) => html`<li>${x}</li>`)}</ul>` : '')}</div>`);
        probe.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (r.ok === 'warn' && !(await confirmDialog(`${r.text} Trotzdem übernehmen?`, { title: 'config_vorstand.json', ok: 'Übernehmen' }))) return;
    }
    saveOverride({ ...werte(), googleClientId: d.googleClientId, privateConfigId: id });
    toast('Auf diesem Gerät übernommen – die App startet neu');
    setTimeout(() => location.reload(), 900);
  });
  on(el, 'click', '[data-action=privat]', () => {
    // Nur eine Datei herunterladen, mit der die App auch startet – eine unvollständige sperrt den ganzen Vorstand aus (V14)
    const inhalt = privateConfigContent(werte());
    const { errors } = validatePrivateConfig(JSON.parse(inhalt));
    const probe = el.querySelector('[data-probe]');
    if (errors.length) {
      setHtml(probe, html`<div style="margin-top:1rem">${notice('red', 'config_vorstand.json noch nicht vollständig', 'Mit dieser Datei würde die App nicht starten. Bitte zuerst ergänzen:',
        html`<ul class="check-lines">${errors.map((x) => html`<li>${x}</li>`)}</ul>`)}</div>`);
      probe.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setHtml(probe, '');
    downloadText('config_vorstand.json', inhalt, 'application/json');
  });
  on(el, 'click', '[data-action=oeffentlich]', () => {
    const d = formData(form);
    downloadText('config.js', publicConfigContent({ googleClientId: d.googleClientId, privateConfigId: idAus(d.privateConfigId) }), 'text/javascript');
  });
  on(el, 'click', '[data-action=vergessen]', async () => {
    if (!(await confirmDialog('Die nur auf diesem Gerät übernommenen Einstellungen löschen?', { ok: 'Löschen', danger: true }))) return;
    clearOverride();
    location.reload();
  });
}
