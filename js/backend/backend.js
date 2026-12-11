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
import { finanzenAusZeilen } from '../vorstand/finanzen.js';
import { naechsteFaelligkeit, alsDatum, alsIso, heute } from '../vorstand/logik.js';
import { ohneHilfsfelder, zimmerKopf } from '../vorstand/zimmer.js';
import { istBlatt } from '../vorstand/schema.js';
import { norm } from '../lib/text.js';
import { isoDate, addDays } from '../lib/dates.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const CAL = 'https://www.googleapis.com/calendar/v3';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const PEOPLE = 'https://people.googleapis.com/v1';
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

/** Google-Termin → { id, quelle, titel, beginn, ende, ganztags, ort, beschreibung, link }; ganztags: ende = Tag danach */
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

export class VorstandBackend {
  /**
   * @param {object} o
   * @param {(method: string, url: string, body?: object) => Promise<object>} o.anfrage
   * @param {object} o.cfg   wirksame Konfiguration (IDs, Rollen …)
   * @param {object} o.user  { email, name, photo }
   * @param {'google'|'demo'} [o.modus]
   */
  constructor({ anfrage, cfg, user, modus = 'google' }) {
    this.anfrage = anfrage;
    this.cfg = cfg;
    this.user = user;
    this.modus = modus;
    this.tabelle = new Tabelle({ anfrage, tabellenId: cfg.vorstandDaten, wer: user.email });
  }

  /* ---------------------------------------------------------------- Vorstand-Daten */

  /** Alle Blätter der Ansichten: { Aufgaben, Sitzungen, Tagesordnung, Beschluesse, Zimmer, Fristen } */
  daten() {
    return this.tabelle.mehrere(DATEN_BLAETTER);
  }

  liste(blatt, opts) { return this.tabelle.liste(blatt, opts); }
  anlegen(blatt, daten) { return this.tabelle.anlegen(blatt, daten); }
  aendern(blatt, id, felder, stand) { return this.tabelle.aendern(blatt, id, felder, stand); }
  archivieren(blatt, id, stand) { return this.tabelle.archivieren(blatt, id, stand); }
  /** Mehreres auf einmal (V15): je Blatt eine Anfrage; ändern auch über Blätter hinweg, Konflikte vorab */
  anlegenMehrere(blatt, liste) { return this.tabelle.anlegenMehrere(blatt, liste); }
  aendernMehrere(liste) { return this.tabelle.aendernMehrere(liste); }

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

  async terminAnlegen(t) {
    const ev = await this.anfrage('POST', `${CAL}/calendars/${enc(this.cfg.vorstandskalender)}/events${query({ sendUpdates: 'none' })}`, terminNachGoogle(t));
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

  /** Neue Sitzung: Termin im Vorstandskalender, dann die Zeile; scheitert die Zeile, verschwindet der Termin wieder */
  async sitzungAnlegen(d) {
    const t = await this.terminAnlegen({ titel: d.titel, beginn: d.beginn, ort: d.ort, beschreibung: 'Tagesordnung und Protokoll in der Vorstands-App' });
    try {
      return await this.anlegen('Sitzungen', { ...d, kalenderId: t.id, status: d.status || 'geplant' });
    } catch (e) {
      await this.terminLoeschen(t.id).catch(() => {});
      throw e;
    }
  }

  /**
   * Neue Sitzung samt Tagesordnung aus einem Fenster (V15): Termin und Zeile wie oben, dann alle Punkte mit einer
   * Anfrage. Scheitern die Punkte, wird die Sitzung samt Termin wieder entfernt – ein zweiter Versuch legt nichts doppelt an.
   */
  async sitzungMitTagesordnung(felder, tops = []) {
    const sitzung = await this.sitzungAnlegen(felder);
    try {
      const liste = await this.anlegenMehrere('Tagesordnung',
        tops.map((t, i) => ({ ...t, sitzungId: sitzung.id, nr: String(i + 1), eingereichtVon: t.eingereichtVon || this.user.email })));
      return { sitzung, tops: liste };
    } catch (e) {
      await this.sitzungArchivieren(sitzung).catch(() => {});
      throw e;
    }
  }

  /**
   * Protokoll aus einem Fenster speichern (V15). Erst alle Änderungen gebündelt – auch die Sitzung selbst (Anwesenheit,
   * Stand) –, mit Prüfung aller Stände vorab; dann neue Punkte, Beschlüsse und Aufgaben, je Blatt eine Anfrage.
   * Neue Beschlüsse und Aufgaben nennen ihren Punkt mit `top`: der Kennung eines vorhandenen oder dem `schluessel`
   * eines neuen. Nach jedem Schritt meldet `nachSchritt(schritt, ergebnisse)` das Geschriebene, damit ein zweiter
   * Versuch nach einem Fehler nichts doppelt anlegt.
   * @param {{ aendern?: object[], neueTops?: object[], neueBeschluesse?: object[], neueAufgaben?: object[] }} plan
   */
  async protokollSpeichern(sitzung, plan, { nachSchritt = () => {} } = {}) {
    const aus = { geaendert: [], tops: [], beschluesse: [], aufgaben: [] };
    if (plan.aendern?.length) {
      aus.geaendert = await this.aendernMehrere(plan.aendern);
      nachSchritt('geaendert', aus.geaendert);
    }
    const neueIds = new Map();
    if (plan.neueTops?.length) {
      aus.tops = await this.anlegenMehrere('Tagesordnung', plan.neueTops.map(({ schluessel, ...t }) =>
        ({ ...t, sitzungId: sitzung.id, eingereichtVon: t.eingereichtVon || this.user.email })));
      plan.neueTops.forEach((t, i) => neueIds.set(t.schluessel, aus.tops[i].id));
      nachSchritt('tops', aus.tops);
    }
    const topId = (top) => neueIds.get(top) || top || '';
    if (plan.neueBeschluesse?.length) {
      aus.beschluesse = await this.anlegenMehrere('Beschluesse', plan.neueBeschluesse.map(({ top, ...b }) =>
        ({ ...b, sitzungId: sitzung.id, topId: topId(top) })));
      nachSchritt('beschluesse', aus.beschluesse);
    }
    if (plan.neueAufgaben?.length) {
      aus.aufgaben = await this.anlegenMehrere('Aufgaben', plan.neueAufgaben.map(({ top, ...a }) =>
        ({ status: 'offen', prioritaet: 'normal', bereich: 'Allgemein', ...a, sitzungId: sitzung.id, topId: topId(top) })));
      nachSchritt('aufgaben', aus.aufgaben);
    }
    return aus;
  }

  async sitzungAendern(s, felder) {
    const neu = await this.aendern('Sitzungen', s.id, felder, { stand: s.geaendert, zeile: s._zeile });
    const kalender = ['titel', 'beginn', 'ort'].filter((k) => k in felder && felder[k] !== s[k]);
    if (s.kalenderId && kalender.length) {
      await this.terminAendern(s.kalenderId, { titel: neu.titel, beginn: neu.beginn, ort: neu.ort })
        .catch((e) => console.warn('Termin der Sitzung nicht angepasst', e));
    }
    return neu;
  }

  async sitzungArchivieren(s) {
    await this.archivieren('Sitzungen', s.id, { stand: s.geaendert, zeile: s._zeile });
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
    const meta = await this.anfrage('GET', `${SHEETS}/${enc(id)}${query({ fields: 'sheets.properties.title' })}`);
    const blatt = adressBlatt(meta, this.cfg.adressenBlatt);
    const r = await this.anfrage('GET', `${SHEETS}/${enc(id)}/values/${enc(`'${blatt.replace(/'/g, "''")}'!A1:AZ`)}${query({
      valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING',
    })}`);
    return adressenAusZeilen(r.values || []);
  }

  /** Finanzübersicht (nur Summen); null, wenn keine eingetragen ist */
  async finanzen() {
    const id = this.cfg.finanzuebersicht;
    if (!id) return null;
    const r = await this.anfrage('GET', `${SHEETS}/${enc(id)}/values:batchGet${query({
      ranges: ["'Stand'!A1:Z", "'Kategorien'!A1:Z"], valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING',
    })}`);
    return finanzenAusZeilen(r.valueRanges?.[0]?.values || [], r.valueRanges?.[1]?.values || []);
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
