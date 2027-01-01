// Datenzugriff der Vorstands-App – eine Schnittstelle für Google und den Demo-Modus (V8)
// ==================================================================================
// Die Ansichten sprechen nur mit dieser Klasse. Sie baut die Anfragen an Google (Sheets, Kalender,
// Drive, Verzeichnis) und schickt sie über `anfrage(method, url, body)`:
//   • Google: api() aus js/google/client.js – mit Anmeldung, Wiederholversuchen und dem Wächter
//   • Demo:   der Nachbau aus js/vorstand/nachbau.js – erfundene Daten im Speicher, derselbe Wächter
// So läuft im Demo-Modus genau der Code, der auch mit Google läuft.
//
// Geschrieben wird nur in „Vorstand-Daten“ (über die Tabellen-Schicht) und in den Vorstandskalender.
// Adressverzeichnis, Finanzübersicht, Kassenbücher, Drive und das Verzeichnis werden nur gelesen.

import { Tabelle } from '../vorstand/tabelle.js';
import { adressenAusZeilen, adressBlatt } from '../vorstand/adressen.js';
import { finanzenAusZeilen, FINANZ_BLAETTER, auszuegeAus } from '../vorstand/finanzen.js';
import { naechsteFaelligkeit, alsDatum, alsIso, heute, topsVon, sitzungsBeschreibung } from '../vorstand/logik.js';
import { ohneHilfsfelder, zimmerKopf } from '../vorstand/zimmer.js';
import { istBlatt } from '../vorstand/schema.js';
import { norm } from '../lib/text.js';
import { isoDate, addDays } from '../lib/dates.js';
import {
  TEILE, TEIL_NAMEN, abschnittAnfragen, ersetzenAnfragen, bereicheReparieren, bereicheVon, bereichePruefen, grenzenReparieren,
  dokEnde, dokLeer, letzterAbsatzLeer, ueberschriftBei, kopfText, tagesordnungText, anwesendText, ergebnisseText, abschnittLink,
} from '../vorstand/protokolldok.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const CAL = 'https://www.googleapis.com/calendar/v3';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const PEOPLE = 'https://people.googleapis.com/v1';
const DOCS = 'https://docs.googleapis.com/v1/documents';
// Vom Protokoll-Dokument nur, was die App braucht: Text mit Positionen, Absatzformat, benannte Bereiche (V16)
const DOK_FELDER = 'documentId,title,revisionId,namedRanges,body/content(startIndex,endIndex,sectionBreak,table/rows,'
  + 'paragraph(elements(startIndex,endIndex,textRun/content),paragraphStyle(namedStyleType,headingId),bullet/listId))';
const enc = encodeURIComponent;

/** Die Blätter, die die Ansichten brauchen – mit einer Anfrage geladen */
export const DATEN_BLAETTER = ['Aufgaben', 'Sitzungen', 'Tagesordnung', 'Beschluesse', 'Zimmer', 'Fristen'];

export function query(o) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
    else p.append(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

/**
 * Google Meet am Termin (V31): { link, telefon, pin, weitere, wartet } oder null. Die deutsche Nummer, sonst die erste;
 * `wartet`: Google legt die Besprechung gerade erst an.
 */
function meetAus(e) {
  const zugaenge = e.conferenceData?.entryPoints || [];
  const link = zugaenge.find((z) => z.entryPointType === 'video')?.uri || e.hangoutLink || '';
  if (!link) return e.conferenceData?.createRequest?.status?.statusCode === 'pending' ? { link: '', telefon: '', pin: '', weitere: '', wartet: true } : null;
  const nummern = zugaenge.filter((z) => z.entryPointType === 'phone');
  const tel = nummern.find((z) => z.regionCode === 'DE' || /^tel:\+49/.test(z.uri || '')) || nummern[0];
  return {
    link,
    telefon: tel ? tel.label || String(tel.uri || '').replace(/^tel:/, '') : '',
    pin: tel?.pin || '',
    weitere: zugaenge.find((z) => z.entryPointType === 'more')?.uri || '',
    wartet: false,
  };
}

/** Google-Termin → { id, quelle, titel, beginn, ende, ganztags, ort, beschreibung, link, meet }; ganztags: ende = Tag danach */
export function terminAus(e, quelle) {
  const ganztags = !!e.start?.date;
  const beginn = ganztags ? alsDatum(e.start.date) : new Date(e.start?.dateTime);
  const ende = ganztags ? alsDatum(e.end?.date || e.start.date) : new Date(e.end?.dateTime || e.start?.dateTime);
  return {
    id: e.id,
    quelle,
    titel: e.summary || '(ohne Titel)',
    beginn,
    ende,
    ganztags,
    ort: e.location || '',
    beschreibung: e.description || '',
    link: e.htmlLink || '',
    meet: meetAus(e),
  };
}

/**
 * Felder → Google-Termin (nur die übergebenen Felder, für PATCH).
 * beginn/ende: „2026-12-20“ oder „2026-12-20T19:30“ (Ortszeit); ganztags: ende = letzter Tag einschließlich.
 */
export function terminNachGoogle(t, { patch = false } = {}) {
  const ev = {};
  if ('titel' in t) ev.summary = t.titel;
  if ('ort' in t) ev.location = t.ort || '';
  if ('beschreibung' in t) ev.description = t.beschreibung || '';
  if ('beginn' in t) {
    const s = alsDatum(t.beginn);
    if (!s) throw Object.assign(new Error('Bitte ein gültiges Datum angeben.'), { code: 'eingabe' });
    // beim Ändern die jeweils andere Form ausdrücklich leeren (ganztägig ↔ mit Uhrzeit)
    if (t.ganztags) {
      const e = alsDatum(t.ende) || s;
      ev.start = { date: isoDate(s), ...(patch ? { dateTime: null, timeZone: null } : {}) };
      ev.end = { date: isoDate(addDays(e < s ? s : e, 1)), ...(patch ? { dateTime: null, timeZone: null } : {}) };
    } else {
      let e = alsDatum(t.ende);
      if (!e || e <= s) e = new Date(s.getTime() + (Number(t.dauerMin) || 120) * 60_000);
      ev.start = { dateTime: s.toISOString(), timeZone: 'Europe/Berlin', ...(patch ? { date: null } : {}) };
      ev.end = { dateTime: e.toISOString(), timeZone: 'Europe/Berlin', ...(patch ? { date: null } : {}) };
    }
  }
  return ev;
}

/** Auftrag an Google Kalender, eine neue Meet-Besprechung anzulegen; die Kennung macht ihn eindeutig */
const meetAnfrage = (requestId) => ({ createRequest: { requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } } });

export class VorstandBackend {
  /**
   * @param {object} o
   * @param {(method: string, url: string, body?: object) => Promise<object>} o.anfrage
   * @param {object} o.cfg   wirksame Konfiguration (IDs, Rollen …)
   * @param {object} o.user  { email, name, photo }
   * @param {'google'|'demo'} [o.modus]
   */
  /** appUrl: öffentliche Adresse der App – für den Link im Kalendertermin einer Sitzung (leer: ohne Link) */
  constructor({ anfrage, cfg, user, modus = 'google', appUrl = '' }) {
    this.anfrage = anfrage;
    this.cfg = cfg;
    this.user = user;
    this.modus = modus;
    this.appUrl = String(appUrl || cfg.appUrl || '').trim();
    this.tabelle = new Tabelle({ anfrage, tabellenId: cfg.vorstandDaten, wer: user.email });
  }

  /* ---------------------------------------------------------------- Vorstand-Daten */

  /** Alle Blätter der Ansichten: { Aufgaben, Sitzungen, Tagesordnung, Beschluesse, Zimmer, Fristen } */
  daten() {
    // „Verlauf“ nur mit der Kopfzeile: fehlt es, zeigt das Cockpit den Hinweis, bevor jemand speichert
    return this.tabelle.mehrere(DATEN_BLAETTER, { kopfAuch: ['Verlauf'] });
  }

  liste(blatt, opts) { return this.tabelle.liste(blatt, opts); }
  /** `opts`: { id, verlauf } – vorab vergebene Kennung, Sammelliste für den Verlauf (V18) */
  anlegen(blatt, daten, opts) { return this.tabelle.anlegen(blatt, daten, opts); }
  /** `stand`: { stand, zeile, verlauf } */
  aendern(blatt, id, felder, stand) { return this.tabelle.aendern(blatt, id, felder, stand); }
  archivieren(blatt, id, stand) { return this.tabelle.archivieren(blatt, id, stand); }
  /** Mehreres auf einmal (V15): je Blatt eine Anfrage; ändern auch über Blätter hinweg, Konflikte vorab */
  anlegenMehrere(blatt, liste, opts) { return this.tabelle.anlegenMehrere(blatt, liste, opts); }
  aendernMehrere(liste, opts) { return this.tabelle.aendernMehrere(liste, opts); }

  /**
   * Bisherige Zimmerliste lesen – nur lesen, für die einmalige Übernahme (V12). Ohne Blattangabe sucht die App das
   * Blatt mit einer Spalte „Zimmer“. „Vorstand-Daten“ selbst ist keine Quelle (außer einem eigenen, alten Blatt darin).
   * Echte Datumswerte kommen als Seriennummer, damit auch ein Datum mit verstecktem Jahr vollständig ankommt.
   * Liefert { titel, blatt, blaetter, werte }.
   */
  async zimmerQuelle(id, blatt = '') {
    const eingabe = (text) => Object.assign(new Error(text), { code: 'eingabe' });
    if (!id) throw eingabe('Bitte die Adresse oder ID der bisherigen Tabelle eintragen.');
    const meta = await this.anfrage('GET', `${SHEETS}/${enc(id)}${query({ fields: 'properties.title,sheets.properties.title' })}`);
    const titel = meta.properties?.title || '';
    const blaetter = (meta.sheets || []).map((s) => s.properties?.title).filter(Boolean);
    const eigene = id === this.cfg.vorstandDaten;
    const eigeneText = 'Das ist „Vorstand-Daten“, die Tabelle der App selbst. Hier gehört der Link zu eurer bisherigen Zimmerliste hin – '
      + 'der Tabelle, in der ihr die Zimmer bisher geführt habt.';
    let kandidaten = blaetter.filter((b) => !(eigene && istBlatt(b)));
    if (blatt) {
      const name = blaetter.find((b) => norm(b) === norm(blatt));
      if (!name) throw eingabe(`Ein Blatt „${blatt}“ gibt es in „${titel}“ nicht (vorhanden: ${blaetter.join(', ')}).`);
      if (eigene && istBlatt(name)) throw eingabe(eigeneText);
      kandidaten = [name];
    }
    kandidaten = kandidaten.slice(0, 25);
    const bereich = (b, bis = '') => `'${b.replace(/'/g, "''")}'!A1:AZ${bis}`;
    const kopf = kandidaten.length
      ? await this.anfrage('GET', `${SHEETS}/${enc(id)}/values:batchGet${query({ ranges: kandidaten.map((b) => bereich(b, 30)), valueRenderOption: 'UNFORMATTED_VALUE' })}`)
      : { valueRanges: [] };
    const i = kandidaten.findIndex((b, j) => zimmerKopf(kopf.valueRanges?.[j]?.values) >= 0);
    if (i < 0) {
      if (eigene) throw eingabe(eigeneText);
      throw eingabe(blatt
        ? `Im Blatt „${kandidaten[0]}“ von „${titel}“ gibt es keine Spalte „Zimmer“ (Blätter: ${blaetter.join(', ')}).`
        : `In „${titel}“ gibt es in keinem Blatt eine Spalte „Zimmer“ (Blätter: ${blaetter.join(', ')}). Ist das die Tabelle, in der ihr die Zimmer bisher geführt habt?`);
    }
    const name = kandidaten[i];
    const r = await this.anfrage('GET', `${SHEETS}/${enc(id)}/values/${enc(bereich(name))}${query({
      valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER',
    })}`);
    return { titel, blatt: name, blaetter, werte: r.values || [] };
  }

  /**
   * Zimmer aus der bisherigen Liste anlegen (über die Tabellen-Schicht, mit Verlauf). Zimmer, die es in der App schon
   * gibt (gleiche Bezeichnung), werden übersprungen – ein zweiter Lauf verdoppelt also nichts.
   * Liefert { angelegt: [Datensätze], uebersprungen: [Bezeichnungen] }.
   */
  async zimmerUebernehmen(liste, { fortschritt = null } = {}) {
    const vorhanden = new Set((await this.liste('Zimmer')).map((z) => norm(z.zimmer)));
    const angelegt = [];
    const uebersprungen = [];
    for (const z of liste) {
      const name = norm(z.zimmer);
      if (!name || vorhanden.has(name)) { uebersprungen.push(z.zimmer); continue; }
      angelegt.push(await this.anlegen('Zimmer', ohneHilfsfelder(z)));
      vorhanden.add(name);
      fortschritt?.(angelegt.length);
    }
    return { angelegt, uebersprungen };
  }

  /* ---------------------------------------------------------------- Kalender */

  async kalenderLesen(kalender, quelle, von, bis) {
    let items = [];
    let pageToken;
    for (let i = 0; i < 10; i++) {
      const r = await this.anfrage('GET', `${CAL}/calendars/${enc(kalender)}/events${query({
        timeMin: von.toISOString(), timeMax: bis.toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: 250, pageToken,
      })}`);
      items = items.concat(r.items || []);
      pageToken = r.nextPageToken;
      if (!pageToken) break;
    }
    return items.filter((e) => e.status !== 'cancelled' && e.start).map((e) => terminAus(e, quelle));
  }

  /** Termine im Zeitraum aus dem Vorstandskalender und (zum Mitlesen) dem Kalender der Verbindung */
  async termine({ von = heute(), bis = addDays(heute(), 90), verbindung = true } = {}) {
    const [v, b] = await Promise.all([
      this.cfg.vorstandskalender ? this.kalenderLesen(this.cfg.vorstandskalender, 'vorstand', von, bis) : [],
      verbindung && this.cfg.verbindungskalender
        ? this.kalenderLesen(this.cfg.verbindungskalender, 'verbindung', von, bis).catch((e) => { console.warn('Kalender der Verbindung nicht geladen', e); return []; })
        : [],
    ]);
    return [...v, ...b].sort((a, z) => a.beginn - z.beginn);
  }

  /**
   * Termin im Vorstandskalender; `meet: true` legt eine Google-Meet-Besprechung mit an (V31). Lässt der Kalender das nicht
   * zu, entsteht der Termin ohne – `meetFehler` sagt es, daran soll keine Sitzung scheitern.
   */
  async terminAnlegen(t, { meet = false } = {}) {
    const url = (v) => `${CAL}/calendars/${enc(this.cfg.vorstandskalender)}/events${query({ sendUpdates: 'none', conferenceDataVersion: v })}`;
    const felder = terminNachGoogle(t);
    if (!meet) return terminAus(await this.anfrage('POST', url(), felder), 'vorstand');
    try {
      return terminAus(await this.anfrage('POST', url(1), { ...felder, conferenceData: meetAnfrage(this.tabelle.id()) }), 'vorstand');
    } catch (e) {
      if (e?.status !== 400) throw e;
      console.warn('Google Meet nicht angelegt', e);
      return { ...terminAus(await this.anfrage('POST', url(), felder), 'vorstand'), meetFehler: true };
    }
  }

  /** Den Termin einer Sitzung lesen (Ende, Google Meet); null, wenn es keinen (mehr) gibt */
  async sitzungsTerminLesen(s) {
    if (!s?.kalenderId) return null;
    try {
      const e = await this.anfrage('GET', `${CAL}/calendars/${enc(this.cfg.vorstandskalender)}/events/${enc(s.kalenderId)}`);
      return e?.start && e.status !== 'cancelled' ? terminAus(e, 'vorstand') : null;
    } catch (e) {
      if (e?.status === 404 || e?.status === 410) return null;
      throw e;
    }
  }

  /** Google Meet zu einer bestehenden Sitzung (V31). Hat der Termin schon eins – auch in Google Kalender angelegt –, bleibt es. */
  async meetAnlegen(s) {
    const da = await this.sitzungsTerminLesen(s);
    if (!da) throw Object.assign(new Error('Zu dieser Sitzung gibt es keinen Termin im Vorstandskalender.'), { code: 'eingabe' });
    if (da.meet) return da;
    const ev = await this.anfrage('PATCH', `${CAL}/calendars/${enc(this.cfg.vorstandskalender)}/events/${enc(s.kalenderId)}${query({ sendUpdates: 'none', conferenceDataVersion: 1 })}`,
      { conferenceData: meetAnfrage(this.tabelle.id()) });
    return terminAus(ev, 'vorstand');
  }

  async terminAendern(id, t) {
    const ev = await this.anfrage('PATCH', `${CAL}/calendars/${enc(this.cfg.vorstandskalender)}/events/${enc(id)}${query({ sendUpdates: 'none' })}`, terminNachGoogle(t, { patch: true }));
    return terminAus(ev, 'vorstand');
  }

  terminLoeschen(id) {
    return this.anfrage('DELETE', `${CAL}/calendars/${enc(this.cfg.vorstandskalender)}/events/${enc(id)}${query({ sendUpdates: 'none' })}`);
  }

  /* ---------------------------------------------------------------- Sitzungen (Tabelle + Kalender) */

  /**
   * Neue Sitzung: Termin im Vorstandskalender, dann die Zeile; scheitert die Zeile, verschwindet der Termin wieder. Die
   * Kennung steht vorab fest – so trägt der Termin von Anfang an den Weg zur Sitzung (V18). `verlauf`: Sammelliste der
   * Tabellen-Schicht.
   */
  async sitzungAnlegen(d, { verlauf = null } = {}) {
    const id = this.tabelle.id();
    const t = await this.sitzungsTermin(d, id);
    try {
      return await this.anlegen('Sitzungen', this.sitzungsZeile(d, t), { id, verlauf });
    } catch (e) {
      await this.terminLoeschen(t.id).catch(() => {});
      throw e;
    }
  }

  /** Termin einer neuen Sitzung, deren Kennung schon feststeht: mit Tagesordnung und dem Weg zur Sitzung (V18) */
  sitzungsTermin(d, id, punkte = [], { meet = false } = {}) {
    return this.terminAnlegen({ titel: d.titel, beginn: d.beginn, ort: d.ort, beschreibung: sitzungsBeschreibung({ id }, punkte, { appUrl: this.appUrl }) }, { meet });
  }

  sitzungsZeile(d, termin) {
    return { ...d, kalenderId: termin?.id || '', status: d.status || 'geplant' };
  }

  /**
   * Neue Sitzung samt Tagesordnung aus einem Fenster (V15): erst alles prüfen, dann der Termin (gleich mit Tagesordnung),
   * dann Zeile und Punkte gleichzeitig – verschiedene Blätter, die Kennung der Sitzung steht vorab fest (V18). Scheitert
   * eins davon, verschwindet das andere samt Termin wieder – ein zweiter Versuch legt nichts doppelt an. Der Verlauf geht
   * am Ende mit einer Anfrage hinaus, gleichzeitig mit dem Weg zum Abschnitt im Termin.
   */
  async sitzungMitTagesordnung(felder, tops = [], { meet = false } = {}) {
    let termin = null;
    const aus = await this.tabelle.mitVerlauf(async (verlauf) => {
      const id = this.tabelle.id();
      const punkte = tops.map((t, i) => ({ ...t, sitzungId: id, nr: String(i + 1), eingereichtVon: t.eingereichtVon || this.user.email }));
      this.tabelle.pruefen('Sitzungen', [this.sitzungsZeile(felder, { id: 'pruefen' })]);
      this.tabelle.pruefen('Tagesordnung', punkte);
      const t = await this.sitzungsTermin(felder, id, punkte, { meet });
      const [zeile, neu] = await Promise.allSettled([
        this.anlegen('Sitzungen', this.sitzungsZeile(felder, t), { id, verlauf }),
        punkte.length ? this.anlegenMehrere('Tagesordnung', punkte, { verlauf }) : Promise.resolve([]),
      ]);
      if (zeile.status === 'rejected' || neu.status === 'rejected') {
        if (neu.status === 'fulfilled' && neu.value.length) {
          await this.aendernMehrere(neu.value.map((x) => ({ blatt: 'Tagesordnung', id: x.id, stand: x.geaendert, zeile: x._zeile, archivieren: true })), { verlauf })
            .catch((e) => console.warn('Punkte der gescheiterten Sitzung nicht archiviert', e));
        }
        if (zeile.status === 'fulfilled') {
          await this.archivieren('Sitzungen', id, { stand: zeile.value.geaendert, zeile: zeile.value._zeile, verlauf })
            .catch((e) => console.warn('Gescheiterte Sitzung nicht archiviert', e));
        }
        await this.terminLoeschen(t.id).catch(() => {});
        throw zeile.status === 'rejected' ? zeile.reason : neu.reason;
      }
      const sitzung = zeile.value;
      const liste = neu.value;
      // Abschnitt im Protokoll-Dokument (V16): scheitert er, bleibt die Sitzung – die App bietet das Anlegen später an
      let s = sitzung;
      let dokFehler = null;
      if (this.cfg.protokollDoc) {
        try {
          s = await this.dokReihe(() => this.abschnittAnlegen(sitzung, liste, { verlauf }));
        } catch (e) {
          dokFehler = e;
          console.warn('Abschnitt im Protokoll-Dokument nicht angelegt', e);
        }
      }
      // Die Tagesordnung steht schon im Termin; jetzt kommt der Weg zum Abschnitt dazu
      if (s.protokollId) termin = this.terminBeschreibung(s, liste).catch((e) => console.warn('Weg zum Abschnitt nicht in den Termin übernommen', e));
      return { sitzung: s, tops: liste, dokFehler, meetFehler: !!t.meetFehler };
    });
    await termin;
    return aus;
  }

  /**
   * Protokoll aus einem Fenster speichern (V15). Erst alle Änderungen gebündelt – auch die Sitzung selbst (Anwesenheit,
   * Stand) –, mit Prüfung aller Stände vorab; dann neue Punkte, Beschlüsse und Aufgaben, je Blatt eine Anfrage.
   * Neue Beschlüsse und Aufgaben nennen ihren Punkt mit `top`: der Kennung eines vorhandenen oder dem `schluessel`
   * eines neuen. Nach jedem Schritt meldet `nachSchritt(schritt, ergebnisse)` das Geschriebene, damit ein zweiter
   * Versuch nach einem Fehler nichts doppelt anlegt.
   * @param {{ aendern?: object[], neueTops?: object[], neueBeschluesse?: object[], neueAufgaben?: object[] }} plan
   */
  async protokollSpeichern(sitzung, plan, { nachSchritt = () => {}, personen = [] } = {}) {
    const aus = { geaendert: [], tops: [], beschluesse: [], aufgaben: [] };
    // Der Verlauf sammelt sich und geht am Ende mit einer Anfrage hinaus (V18) – scheitert unterwegs etwas, für alles
    // bis dahin Geschriebene
    await this.tabelle.kopfPruefen('Verlauf');
    const verlauf = [];
    try {
      if (plan.aendern?.length) {
        aus.geaendert = await this.aendernMehrere(plan.aendern, { verlauf });
        nachSchritt('geaendert', aus.geaendert);
      }
      const neueIds = new Map();
      if (plan.neueTops?.length) {
        aus.tops = await this.anlegenMehrere('Tagesordnung', plan.neueTops.map(({ schluessel, ...t }) =>
          ({ ...t, sitzungId: sitzung.id, eingereichtVon: t.eingereichtVon || this.user.email })), { verlauf });
        plan.neueTops.forEach((t, i) => neueIds.set(t.schluessel, aus.tops[i].id));
        nachSchritt('tops', aus.tops);
      }
      const topId = (top) => neueIds.get(top) || top || '';
      // Beschlüsse und Aufgaben gleichzeitig – verschiedene Blätter, beide brauchen nur die Kennungen der Punkte
      const schritte = [];
      if (plan.neueBeschluesse?.length) {
        schritte.push(['beschluesse', this.anlegenMehrere('Beschluesse', plan.neueBeschluesse.map(({ top, ...b }) =>
          ({ ...b, sitzungId: sitzung.id, topId: topId(top) })), { verlauf })]);
      }
      if (plan.neueAufgaben?.length) {
        schritte.push(['aufgaben', this.anlegenMehrere('Aufgaben', plan.neueAufgaben.map(({ top, ...a }) =>
          ({ status: 'offen', prioritaet: 'normal', bereich: 'Allgemein', ...a, sitzungId: sitzung.id, topId: topId(top) })), { verlauf })]);
      }
      const fertig = await Promise.allSettled(schritte.map(([, p]) => p));
      fertig.forEach((r, i) => {
        if (r.status !== 'fulfilled') return;
        aus[schritte[i][0]] = r.value;
        nachSchritt(schritte[i][0], r.value);
      });
      const fehler = fertig.find((r) => r.status === 'rejected');
      if (fehler) throw fehler.reason;
    } catch (e) {
      await this.tabelle.verlaufNachtragen(verlauf);
      throw e;
    }
    // Verlauf schreiben, während die App den frischen Stand für Dokument und Termin liest
    const verlaufFertig = this.tabelle.verlaufNachtragen(verlauf);
    // Protokoll-Dokument (V16): Anwesend, Ergebnisse, Beschlüsse und Aufgaben in den Abschnitt der Sitzung –
    // mit dem frischen Stand aller Blätter; scheitert das, ist in der App trotzdem alles gespeichert
    // Kamen Punkte dazu oder wurden welche umbenannt, zeigt auch der Kalendertermin die neue Tagesordnung
    const tagesordnungNeu = !!plan.neueTops?.length || !!plan.aendern?.some((x) => x.blatt === 'Tagesordnung');
    if (this.cfg.protokollDoc || tagesordnungNeu) {
      try {
        await this.dokReihe(async () => {
          const dok = this.dokumentVorab(); // gleichzeitig mit dem frischen Stand der Blätter
          const d = await this.daten();
          const s = d.Sitzungen.find((x) => x.id === sitzung.id) || sitzung;
          // Termin und Dokument gleichzeitig – verschiedene Dienste
          const termin = tagesordnungNeu
            ? this.terminBeschreibung(s, d.Tagesordnung).catch((e) => console.warn('Tagesordnung nicht in den Termin übernommen', e)) : null;
          try {
            let s2 = s;
            if (this.cfg.protokollDoc) {
              s2 = await this.protokollAbschnittAktualisieren(s, { tagesordnung: d.Tagesordnung, beschluesse: d.Beschluesse, aufgaben: d.Aufgaben, personen }, { dok });
            }
            // Den frischen Stand bekommt die Seite gleich mit (V18) – mit der Sitzung, falls das Dokument sie geändert hat
            aus.daten = { ...d, Sitzungen: d.Sitzungen.map((x) => (x.id === s2?.id ? { ...x, ...s2 } : x)) };
          } finally {
            await termin;
          }
        });
      } catch (e) {
        if (this.cfg.protokollDoc) aus.dokFehler = e;
        console.warn('Protokoll-Dokument oder Termin nicht nachgezogen', e);
      }
    }
    await verlaufFertig;
    return aus;
  }

  /* ---------------------------------------------------------------- Protokoll-Dokument (V16) */

  /** Das fortlaufende Protokoll-Dokument (erster Reiter) – nur die nötigen Felder; lehnt Google die Auswahl ab, alles */
  async dokument() {
    const url = `${DOCS}/${enc(this.cfg.protokollDoc)}`;
    if (this.dokOhneAuswahl) return this.anfrage('GET', url);
    try {
      // Vorschläge im Text mitzählen – nur dann passen die Positionen zu documents.batchUpdate
      return await this.anfrage('GET', `${url}${query({ fields: DOK_FELDER, suggestionsViewMode: 'SUGGESTIONS_INLINE' })}`);
    } catch (e) {
      if (e?.status !== 400 || !/field/i.test(String(e.message))) throw e;
      this.dokOhneAuswahl = true;
      return this.anfrage('GET', url);
    }
  }

  /** Das Dokument schon anfragen, während anderes läuft (V18); null ohne Protokoll-Dokument. Fehler zählen erst beim Warten. */
  dokumentVorab() {
    if (!this.cfg.protokollDoc) return null;
    const p = this.dokument();
    p.catch(() => {});
    return p;
  }

  /** Liegt der Abschnitt der Sitzung in einem früheren Protokoll-Dokument? Dann bleibt er dort, wie er ist. */
  anderesDokument(s) {
    const doc = String(s?.protokollId || '').split('#')[0];
    return !!doc && doc !== this.cfg.protokollDoc;
  }

  /** batchUpdate auf dem Stand, auf dem die Anfragen beruhen – hat jemand dazwischen geschrieben, lehnt Google ab */
  dokumentAendern(requests, revisionId) {
    if (!requests?.length) return Promise.resolve(null);
    return this.anfrage('POST', `${DOCS}/${enc(this.cfg.protokollDoc)}:batchUpdate`,
      { requests, writeControl: { requiredRevisionId: revisionId } });
  }

  /** Änderungen am Dokument von diesem Gerät nacheinander – sonst könnte eine ältere Fassung eine neuere überholen */
  dokReihe(fn) {
    const p = (this._dokReihe || Promise.resolve()).then(fn, fn);
    this._dokReihe = p.catch(() => {});
    return p;
  }

  /**
   * Nach Änderungen an der Tagesordnung (Punkt eingereicht, geändert, verschoben, entfernt): die Tagesordnung im
   * Kalendertermin nachziehen und – wenn es den Abschnitt schon gibt – im Protokoll-Dokument. Liest die Daten frisch.
   */
  tagesordnungNachziehen(sitzungId) {
    if (!sitzungId) return Promise.resolve(null);
    return this.dokReihe(async () => {
      const dok = this.dokumentVorab(); // gleichzeitig mit dem frischen Stand der Blätter
      const d = await this.daten();
      const s = d.Sitzungen.find((x) => x.id === sitzungId);
      if (!s) return null;
      // Termin und Dokument gleichzeitig – verschiedene Dienste
      const termin = this.terminBeschreibung(s, d.Tagesordnung).catch((e) => console.warn('Tagesordnung nicht in den Termin übernommen', e));
      try {
        if (!this.cfg.protokollDoc || !s.protokollId) return s;
        return await this.protokollAbschnittAktualisieren(s, { tagesordnung: d.Tagesordnung }, { teile: ['tagesordnung'], anlegen: false, dok });
      } finally {
        await termin;
      }
    });
  }

  /** Kalendertermin der Sitzung: Tagesordnung und Wege zur Sitzung und zum Protokoll-Dokument in die Beschreibung */
  async terminBeschreibung(s, tagesordnung = []) {
    if (!s?.kalenderId) return null;
    const beschreibung = sitzungsBeschreibung(s, tagesordnung, { appUrl: this.appUrl, dokLink: s.protokollId ? abschnittLink(s.protokollId) : '' });
    return this.terminAendern(s.kalenderId, { beschreibung });
  }

  /**
   * fn(dok) mit frischem Stand (beim ersten Mal ggf. dem schon geladenen). Verlangt fn es (`nochmal`), gleich noch
   * einmal; schreibt gerade jemand im Dokument (Google lehnt die Revision ab), nach einer kurzen, wachsenden Pause –
   * wer mitschreibt, macht irgendwann eine. Höchstens fünf Versuche.
   */
  async mitDokument(fn, geladen = null, { pause = 250 } = {}) {
    for (let versuch = 0; ; versuch++) {
      const dok = versuch === 0 && geladen ? geladen : await this.dokument();
      try {
        return await fn(dok);
      } catch (e) {
        const besetzt = e?.status === 400 && /revision/i.test(String(e.message));
        if (versuch >= 4 || !(e?.nochmal || besetzt)) throw e;
        if (besetzt && pause) await new Promise((r) => { setTimeout(r, pause * 2 ** versuch); });
      }
    }
  }

  /**
   * Abschnitt einer Sitzung unten im Protokoll-Dokument anlegen – nur einmal je Sitzung. Danach steht der Link zum
   * Abschnitt in der Sitzung (`protokollId` = „<Dokument>#heading=h.…“). Gibt die Sitzung mit neuem Stand zurück.
   */
  protokollAbschnittAnlegen(sitzung, tops = []) {
    return this.dokReihe(async () => {
      const neu = await this.abschnittAnlegen(sitzung, tops);
      // Der Termin bekommt den Weg zum neuen Abschnitt
      if (neu.protokollId !== sitzung.protokollId) await this.terminBeschreibung(neu, tops).catch((e) => console.warn('Termin nicht ergänzt', e));
      return neu;
    });
  }

  async abschnittAnlegen(sitzung, tops = [], { verlauf = null } = {}) {
    if (!this.cfg.protokollDoc || this.anderesDokument(sitzung)) return sitzung;
    let vorher = null;
    let rev = '';
    const kopfStart = await this.mitDokument(async (dok) => {
      // Gibt es schon einen Teil des Abschnitts (auch wenn jemand die Überschrift gelöscht hat), kein zweiter
      const da = bereicheVon(dok, sitzung.id);
      if (Object.keys(da).length) return da.kopf?.start ?? null;
      const { requests, kopfStart: start } = abschnittAnfragen({
        sitzung, tops, ende: dokEnde(dok), leer: letzterAbsatzLeer(dok), einleitung: dokLeer(dok),
      });
      rev = (await this.dokumentAendern(requests, dok.revisionId))?.writeControl?.requiredRevisionId || '';
      vorher = dok;
      return start;
    });
    let dok = await this.dokument();
    // Hat Google einen Bereich davor bis in den neuen Abschnitt verlängert? Dann zurücksetzen – aber nur, wenn
    // seitdem niemand sonst geschrieben hat (sonst stimmen die alten Positionen nicht mehr).
    if (vorher && rev && dok.revisionId === rev) {
      const reparatur = grenzenReparieren(vorher, dok);
      if (reparatur.length) {
        await this.dokumentAendern(reparatur, dok.revisionId);
        dok = await this.dokument();
      }
    }
    if (kopfStart === null && sitzung.protokollId) return sitzung;
    const hid = kopfStart === null ? '' : ueberschriftBei(dok, kopfStart);
    const protokollId = `${this.cfg.protokollDoc}${hid ? `#heading=${hid}` : ''}`;
    if (sitzung.protokollId === protokollId) return sitzung;
    return this.aendern('Sitzungen', sitzung.id, { protokollId }, { stand: sitzung.geaendert, zeile: sitzung._zeile, verlauf });
  }

  /**
   * Die Bereiche der App im Abschnitt neu füllen: Überschrift, Tagesordnung, Anwesend, Ergebnisse/Beschlüsse/Aufgaben.
   * Die Notizen dazwischen schreiben Menschen; die bleiben unberührt. Fehlt der Abschnitt, legt die App ihn an (`anlegen`).
   */
  async protokollAbschnittAktualisieren(sitzung, { tagesordnung = [], beschluesse = [], aufgaben = [], personen = [] } = {},
    { teile = TEILE, anlegen = true, dok: vorab = null } = {}) {
    if (!this.cfg.protokollDoc || this.anderesDokument(sitzung)) return sitzung;
    let s = sitzung;
    let dok = await (vorab || this.dokument()); // `dok`: schon angefragt (dokumentVorab)
    if (!Object.keys(bereicheVon(dok, s.id)).length) {
      if (!anlegen) return s;
      s = await this.abschnittAnlegen(s, topsVon(tagesordnung, s.id));
      dok = null;
    }
    const alle = {
      kopf: () => kopfText(s),
      tagesordnung: () => tagesordnungText(topsVon(tagesordnung, s.id)),
      anwesend: () => anwesendText(s, personen),
      ergebnisse: () => ergebnisseText({ sitzung: s, tagesordnung, beschluesse, aufgaben, personen }),
    };
    const texte = Object.fromEntries(teile.map((t) => [t, alle[t]()]));
    // Vor dem Überschreiben prüfen: Fremde Zeilen am Rand eines Bereichs kommen erst aus dem Bereich heraus – in einer
    // eigenen Anfrage (der Wächter lässt einen Bereich nicht in derselben Anfrage setzen und überschreiben), danach
    // geht es mit dem neuen Stand weiter. Teile mit Fremdem mittendrin bleiben, wie sie sind (`fremd`).
    let fremd = [];
    const ersetzt = await this.mitDokument(async (d) => {
      const p = bereichePruefen(d, s.id, teile);
      fremd = p.fremd;
      if (p.kuerzen.length) {
        await this.dokumentAendern(p.kuerzen, d.revisionId);
        throw Object.assign(new Error('Die Bereiche der App im Protokoll-Dokument ließen sich nicht sauber abgrenzen – bitte dort prüfen.'), { nochmal: true });
      }
      const { requests, nachher } = ersetzenAnfragen(s.id, p.bereiche, Object.fromEntries(Object.entries(texte).filter(([t]) => p.bereiche[t])));
      const antwort = await this.dokumentAendern(requests, d.revisionId);
      return { nachher, rev: antwort?.writeControl?.requiredRevisionId };
    }, dok);
    // Nachkontrolle: Decken die Bereiche genau den neuen Text ab? (Google beschreibt das Ersetzen nicht genau.)
    // Hat inzwischen jemand im Dokument geschrieben, stimmen die erwarteten Positionen nicht mehr – dann nicht anfassen.
    dok = await this.dokument();
    if (!ersetzt.rev || dok.revisionId === ersetzt.rev) await this.dokumentAendern(bereicheReparieren(dok, s.id, ersetzt.nachher), dok.revisionId);
    s = await this.linkPruefen(s, dok, ersetzt.nachher.kopf?.start ?? bereicheVon(dok, s.id).kopf?.start);
    if (fremd.length) {
      throw Object.assign(new Error(`Im Protokoll-Dokument steht bei ${fremd.map((t) => `„${TEIL_NAMEN[t]}“`).join(', ')} Text, der nicht von der App stammt.`),
        { code: 'dokFremd', teile: fremd });
    }
    return s;
  }

  /** Führt der Link der Sitzung noch zur Überschrift ihres Abschnitts? Sonst den neuen eintragen (Fehler nur melden). */
  async linkPruefen(s, dok, kopfStart) {
    const hid = Number.isInteger(kopfStart) ? ueberschriftBei(dok, kopfStart) : '';
    const protokollId = `${this.cfg.protokollDoc}#heading=${hid}`;
    if (!hid || s.protokollId === protokollId) return s;
    try {
      return await this.aendern('Sitzungen', s.id, { protokollId }, { stand: s.geaendert, zeile: s._zeile });
    } catch (e) {
      console.warn('Link zum Abschnitt nicht angepasst', e);
      return s;
    }
  }

  async sitzungAendern(s, felder) {
    const neu = await this.aendern('Sitzungen', s.id, felder, { stand: s.geaendert, zeile: s._zeile });
    const kalender = ['titel', 'beginn', 'ort'].filter((k) => k in felder && felder[k] !== s[k]);
    if (s.kalenderId && kalender.length) {
      await this.terminAendern(s.kalenderId, { titel: neu.titel, beginn: neu.beginn, ort: neu.ort })
        .catch((e) => console.warn('Termin der Sitzung nicht angepasst', e));
    }
    if (this.cfg.protokollDoc && neu.protokollId && kalender.length) {
      await this.dokReihe(() => this.protokollAbschnittAktualisieren(neu, {}, { teile: ['kopf'], anlegen: false }))
        .catch((e) => console.warn('Überschrift im Protokoll-Dokument nicht angepasst', e));
    }
    return neu;
  }

  async sitzungArchivieren(s, { verlauf = null } = {}) {
    await this.archivieren('Sitzungen', s.id, { stand: s.geaendert, zeile: s._zeile, verlauf });
    if (s.kalenderId) await this.terminLoeschen(s.kalenderId).catch((e) => console.warn('Termin der Sitzung nicht gelöscht', e));
  }

  /* ---------------------------------------------------------------- Fristen */

  async fristAnlegen(d, { kalender = false } = {}) {
    let kalenderId = '';
    if (kalender) {
      const t = await this.terminAnlegen({ titel: `Frist: ${d.titel}`, beginn: d.faellig, ganztags: true, beschreibung: 'Frist aus der Vorstands-App' });
      kalenderId = t.id;
    }
    try {
      return await this.anlegen('Fristen', { ...d, kalenderId });
    } catch (e) {
      if (kalenderId) await this.terminLoeschen(kalenderId).catch(() => {});
      throw e;
    }
  }

  async fristAendern(f, felder) {
    const neu = await this.aendern('Fristen', f.id, felder, { stand: f.geaendert, zeile: f._zeile });
    if (f.kalenderId && (neu.faellig !== f.faellig || neu.titel !== f.titel)) {
      await this.terminAendern(f.kalenderId, { titel: `Frist: ${neu.titel}`, beginn: neu.faellig, ganztags: true })
        .catch((e) => console.warn('Termin der Frist nicht angepasst', e));
    }
    return neu;
  }

  /** Erledigt: einmalige Fristen bekommen „erledigtAm“, wiederkehrende rücken auf die nächste Fälligkeit */
  fristErledigt(f) {
    const jetzt = alsIso(heute());
    const wieder = f.wiederholung && f.wiederholung !== 'keine';
    return this.fristAendern(f, wieder ? { erledigtAm: jetzt, faellig: naechsteFaelligkeit(f.faellig, f.wiederholung) } : { erledigtAm: jetzt });
  }

  async fristArchivieren(f) {
    await this.archivieren('Fristen', f.id, { stand: f.geaendert, zeile: f._zeile });
    if (f.kalenderId) await this.terminLoeschen(f.kalenderId).catch((e) => console.warn('Termin der Frist nicht gelöscht', e));
  }

  /* ---------------------------------------------------------------- nur lesen */

  /** Adressverzeichnis → Personen; null, wenn keines eingetragen ist */
  async mitglieder() {
    const id = this.cfg.adressverzeichnis;
    if (!id) return null;
    const lesen = (blatt) => this.anfrage('GET', `${SHEETS}/${enc(id)}/values/${enc(`'${blatt.replace(/'/g, "''")}'!A1:AZ`)}${query({
      valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING',
    })}`);
    // Das Blatt heißt meist wie eingetragen oder „Adressen“: gleich lesen. Nur wenn es das nicht gibt, die Blätter
    // nachschlagen – dann mit der genauen Meldung, welche es gibt (V18).
    let r;
    try {
      r = await lesen(String(this.cfg.adressenBlatt || '').trim() || 'Adressen');
    } catch (e) {
      if (e?.status !== 400 || !/parse range/i.test(String(e.message))) throw e;
      const meta = await this.anfrage('GET', `${SHEETS}/${enc(id)}${query({ fields: 'sheets.properties.title' })}`);
      r = await lesen(adressBlatt(meta, this.cfg.adressenBlatt));
    }
    return adressenAusZeilen(r.values || []);
  }

  /**
   * Finanzen (nur Summen): die Finanzübersicht und aus „Vorstand-Daten“ die eingelesenen Kontoauszüge (V25) samt den
   * eigenen Stichworten (V28) – beides gleichzeitig, „Vorstand-Daten“ mit einer Anfrage. { verbaende, kategorien, jahre,
   * uebersicht, auszuege, auszuegeFehlt, auszuegeAlt, stichworte, stichworteFehlt } – `uebersicht`: false, wenn keine
   * Finanzübersicht eingetragen ist; `…Fehlt`: In „Vorstand-Daten“ fehlt das Blatt, `auszuegeAlt`: ihm fehlen hinten neue
   * Spalten (ältere Tabelle, V13) – gelesen wird trotzdem, gespeichert erst danach.
   */
  async finanzen() {
    const [f, a] = await Promise.all([this.finanzuebersicht(), this.tabelle.mehrere(['Kontoauszuege', 'Stichworte'])]);
    return {
      ...(f || { verbaende: [], kategorien: [], jahre: [] }), uebersicht: !!f,
      auszuege: auszuegeAus(a.Kontoauszuege), auszuegeFehlt: !!a._fehlend?.includes('Kontoauszuege'), auszuegeAlt: !!a._kurz?.includes('Kontoauszuege'),
      stichworte: a.Stichworte, stichworteFehlt: !!a._fehlend?.includes('Stichworte'),
    };
  }

  /** Zum Einlesen frisch, mit einer Anfrage: die gespeicherten Zeilen in „Kontoauszuege“ und die eigenen Stichworte (V28) */
  async einleseStand() {
    const a = await this.tabelle.mehrere(['Kontoauszuege', 'Stichworte']);
    return { auszuege: a.Kontoauszuege, stichworte: a.Stichworte };
  }

  /**
   * Eigene Stichworte eines Verbands speichern (V28) – aus einem Fenster: neue anlegen, geänderte ändern, entfernte
   * archivieren, mit einem Verlauf. Erst alles prüfen, dann schreiben. `neu`: [{ kategorie, stichworte, nur }];
   * `aendern`: [{ id, stand, zeile, felder }]; `entfernen`: [{ id, stand, zeile }]
   */
  async stichworteSpeichern(verband, { neu = [], aendern = [], entfernen = [] } = {}) {
    const zeilen = neu.map((x) => ({ ...x, verband }));
    this.tabelle.pruefen('Stichworte', [...zeilen, ...aendern.map((x) => ({ verband, ...x.felder }))]);
    return this.tabelle.mitVerlauf(async (verlauf) => {
      const liste = [...aendern.map((x) => ({ blatt: 'Stichworte', id: x.id, stand: x.stand, zeile: x.zeile, felder: x.felder })),
        ...entfernen.map((x) => ({ blatt: 'Stichworte', id: x.id, stand: x.stand, zeile: x.zeile, archivieren: true }))];
      const geaendert = liste.length ? await this.aendernMehrere(liste, { verlauf }) : [];
      const angelegt = zeilen.length ? await this.anlegenMehrere('Stichworte', zeilen, { verlauf }) : [];
      return { angelegt, geaendert };
    });
  }

  /** Finanzübersicht (nur Summen); null, wenn keine eingetragen ist */
  async finanzuebersicht() {
    const id = this.cfg.finanzuebersicht;
    if (!id) return null;
    const lesen = (blaetter) => this.anfrage('GET', `${SHEETS}/${enc(id)}/values:batchGet${query({
      ranges: blaetter.map((b) => `'${b}'!A1:Z`), valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING',
    })}`);
    // alle drei Blätter mit einer Anfrage; fehlt eins (ältere Übersicht ohne „Jahre“, Verband nur mit Jahresabrechnung
    // ohne „Stand“), die vorhandenen nachschlagen und nur diese lesen (V21)
    let blaetter = Object.keys(FINANZ_BLAETTER);
    let r;
    try {
      r = await lesen(blaetter);
    } catch (e) {
      if (e?.status !== 400 || !/parse range/i.test(String(e.message))) throw e;
      const meta = await this.anfrage('GET', `${SHEETS}/${enc(id)}${query({ fields: 'sheets.properties.title' })}`);
      const da = new Set((meta.sheets || []).map((s) => s.properties?.title));
      blaetter = blaetter.filter((b) => da.has(b));
      if (!blaetter.length) throw Object.assign(new Error('In der Finanzübersicht gibt es keines der Blätter „Stand“, „Kategorien“ oder „Jahre“.'), { code: 'not_configured' });
      r = await lesen(blaetter);
    }
    const werte = (b) => r.valueRanges?.[blaetter.indexOf(b)]?.values || [];
    return finanzenAusZeilen(blaetter.includes('Stand') ? werte('Stand') : [], blaetter.includes('Kategorien') ? werte('Kategorien') : [],
      blaetter.includes('Jahre') ? werte('Jahre') : []);
  }

  /** Dateien im Ordner „protokolle“ oder „vertraege“ (neueste zuerst); null ohne Ordner */
  async dateien(art) {
    const ordner = this.cfg.ordner?.[art];
    if (!ordner) return null;
    const r = await this.anfrage('GET', `${DRIVE}/files${query({
      q: `'${ordner}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
      fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
      orderBy: 'modifiedTime desc',
      pageSize: 200,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    })}`);
    return r.files || [];
  }

  /** Workspace-Verzeichnis: Namen und Fotos */
  async verzeichnis() {
    let out = [];
    let pageToken;
    for (let i = 0; i < 10; i++) {
      const r = await this.anfrage('GET', `${PEOPLE}/people:listDirectoryPeople${query({
        readMask: 'names,photos,emailAddresses', sources: 'DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE', pageSize: 1000, pageToken,
      })}`);
      out = out.concat(r.people || []);
      pageToken = r.nextPageToken;
      if (!pageToken) break;
    }
    return out.map((p) => ({
      email: String((p.emailAddresses?.find((e) => e.metadata?.primary) || p.emailAddresses?.[0])?.value || '').toLowerCase(),
      name: p.names?.[0]?.displayName || '',
      photo: p.photos?.find((x) => !x.default)?.url || '',
    })).filter((p) => p.email);
  }

  /** Der Vorstand laut Konfiguration (rollen: E-Mail → Amt), mit Namen und Fotos aus dem Verzeichnis */
  async personen() {
    const rollen = this.cfg.rollen || {};
    let verzeichnis = [];
    if (this.modus === 'demo' || this.cfg.workspaceDomain) {
      verzeichnis = await this.verzeichnis().catch((e) => { console.warn('Verzeichnis nicht geladen', e); return []; });
    }
    const nach = new Map(verzeichnis.map((p) => [p.email, p]));
    const liste = Object.entries(rollen).map(([email, amt]) => {
      const e = String(email).toLowerCase();
      return { email: e, amt: String(amt || ''), name: nach.get(e)?.name || e, photo: nach.get(e)?.photo || '' };
    });
    const ich = String(this.user.email || '').toLowerCase();
    if (ich && !liste.some((p) => p.email === ich)) liste.push({ email: ich, amt: '', name: this.user.name || ich, photo: this.user.photo || '' });
    return liste;
  }
}
