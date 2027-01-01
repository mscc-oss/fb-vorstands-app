// Private Konfiguration „config_vorstand.json“ (wie E43 der Mitglieder-App)
// =======================================================================
// Im öffentlichen config.js steht nur, was vor der Anmeldung gebraucht wird. Alles Weitere – Admins, Rollen,
// Tabellen-, Kalender- und Ordner-IDs – liegt als JSON-Datei in der geteilten Ablage „Vorstand“. Lesen können sie
// nur, wer Zugriff auf die Ablage hat (Gruppe vorstand@, V30 auch der Aktivenvorstand) – das ist zugleich die Zugangsprüfung der App.
//
// Bewusst JSON: Die Datei wird nur gelesen und geprüft, nie ausgeführt (kein eval, die strenge CSP bleibt).
// Sie gilt nur, wenn sie in einer geteilten Ablage liegt oder einem Admin gehört (Inhaber laut Google).
// Offline gilt der zuletzt geprüfte Stand auf dem Gerät.
import { config, applyPrivateConfig, PUBLIC_KEYS } from '../config.js';
import * as drive from '../google/drive.js';
import { local } from './store.js';

const CACHE = 'fbv.privateKonfig';
const MAX_BYTES = 200_000;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string';
const isEmail = (v) => isStr(v) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const emails = (v) => Array.isArray(v) && v.every(isEmail);
const texts = (v) => Array.isArray(v) && v.every((x) => isStr(x) && !!x.trim());
const driveId = (v) => isStr(v) && (v === '' || /^[\w-]{10,}$/.test(v));
const kalenderId = (v) => isStr(v) && (v === '' || /^\S+@\S+$/.test(v));
const orEmpty = (test) => (v) => v === '' || test(v);

const RULES = {
  admins: [(v) => emails(v) && v.length > 0, 'eine Liste mit mindestens einer E-Mail-Adresse'],
  rollen: [(v) => isObj(v) && Object.entries(v).every(([k, x]) => isEmail(k) && isStr(x)), '{ "e-mail@…": "Amt", … }'],
  vorstandGruppe: [orEmpty(isEmail), 'die E-Mail-Adresse der Google-Gruppe oder ""'],
  gruppeOhneFinanzen: [orEmpty(isEmail), 'die E-Mail-Adresse der Google-Gruppe oder ""'],
  appUrl: [orEmpty((v) => isStr(v) && /^https:\/\/\S+$/.test(v)), 'eine Adresse (https://…) oder ""'],
  vorstandDaten: [driveId, 'die ID der Tabelle „Vorstand-Daten“'],
  finanzDaten: [driveId, 'die ID der Tabelle „Vorstand-Finanzen“ oder ""'],
  protokollDoc: [driveId, 'die ID eines Google-Dokuments oder ""'],
  vorstandskalender: [kalenderId, 'eine Kalender-ID (…@group.calendar.google.com)'],
  verbindungskalender: [kalenderId, 'eine Kalender-ID oder ""'],
  adressverzeichnis: [driveId, 'eine Tabellen-ID oder ""'],
  adressenBlatt: [isStr, 'den Namen eines Tabellenblatts oder ""'],
  finanzuebersicht: [driveId, 'eine Tabellen-ID oder ""'],
  finanzen: [(v) => isObj(v) && Object.values(v).every((f) => isObj(f) && driveId(f.kassenbuch ?? '')
    && (f.blatt === undefined || isStr(f.blatt)) && (f.spalten === undefined || isObj(f.spalten))),
  '{ "ahv": { "kassenbuch": "<ID>", "blatt": "…", "spalten": { … } }, "hbv": { … } }'],
  ordner: [(v) => isObj(v) && Object.entries(v).every(([k, x]) => ['protokolle', 'vertraege'].includes(k) && driveId(x)),
    '{ "protokolle": "<Ordner-ID>", "vertraege": "<Ordner-ID>" }'],
  statusGruppen: [(v) => isObj(v) && Object.values(v).every(texts), '{ "Gruppe": [Status …] }'],
};

const lower = (v) => (Array.isArray(v) ? v.map((x) => String(x).trim().toLowerCase()) : String(v).trim().toLowerCase());

/**
 * Prüfen. Fehler = Datei wird nicht verwendet; Hinweise = Einträge werden ignoriert.
 * owner: Inhaber laut Google (leer in einer geteilten Ablage) – muss unter „admins“ stehen.
 */
export function validatePrivateConfig(data, { owner = '' } = {}) {
  const errors = [];
  const warnings = [];
  const values = {};
  if (!isObj(data)) return { values, errors: ['Die Datei enthält kein JSON-Objekt ({ … }).'], warnings };
  for (const [k, v] of Object.entries(data)) {
    if (k.startsWith('_')) continue; // Anmerkungen, z. B. "_hinweis"
    if (PUBLIC_KEYS.includes(k)) { warnings.push(`„${k}“ gehört in das öffentliche config.js und wird hier ignoriert.`); continue; }
    const rule = RULES[k];
    if (!rule) { warnings.push(`Unbekannte Einstellung „${k}“ wird ignoriert.`); continue; }
    if (!rule[0](v)) { errors.push(`„${k}“: erwartet ${rule[1]}.`); continue; }
    if (k === 'admins') values[k] = lower(v);
    else if (k === 'vorstandGruppe' || k === 'gruppeOhneFinanzen') values[k] = lower(v);
    else if (k === 'rollen') values[k] = Object.fromEntries(Object.entries(v).map(([e, amt]) => [lower(e), String(amt).trim()]));
    else values[k] = v;
  }
  if (!('admins' in data)) errors.push('„admins“ fehlt: mindestens eine E-Mail-Adresse eintragen.');
  if (!data.vorstandDaten || !data.vorstandskalender) errors.push('„vorstandDaten“ und „vorstandskalender“ müssen eingetragen sein.');
  const o = lower(owner || '');
  if (o && values.admins && !values.admins.includes(o)) {
    errors.push(`Die Datei gehört ${o}, und dieses Konto steht nicht unter „admins“. Sie muss in der geteilten Ablage liegen oder einem Admin gehören.`);
  }
  return { values, errors, warnings };
}

function configError(message, errors = []) {
  return Object.assign(new Error(message), { code: 'config_invalid', errors });
}

function parse(text) {
  try {
    return JSON.parse(String(text || '').replace(/^﻿/, ''));
  } catch (e) {
    throw configError(`Die private Konfiguration ist kein gültiges JSON (${e.message}).`);
  }
}

let status = { status: 'aus' };
export const privateConfigStatus = () => status;

const isLocalhost = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

/** Unter der Drive-ID muss eine kleine JSON-Datei liegen – kein Ordner, kein Google-Dokument, nicht im Papierkorb. */
export function dateiartPruefen(meta) {
  // Gelöschte Dateien bleiben 30 Tage über ihre ID lesbar – ohne diese Prüfung liest die App unbemerkt eine alte Fassung
  if (meta?.trashed) {
    throw configError('Die config_vorstand.json unter dieser Drive-ID liegt im Papierkorb. In Drive wiederherstellen – oder die Drive-ID der neuen Datei eintragen.');
  }
  if (meta?.mimeType === 'application/vnd.google-apps.folder') {
    throw configError('Unter dieser Drive-ID liegt ein Ordner, nicht die Datei „config_vorstand.json“ – bitte den Link der Datei selbst eintragen.');
  }
  if (String(meta?.mimeType || '').startsWith('application/vnd.google-apps.')) {
    throw configError('Die private Konfiguration ist ein Google-Dokument – bitte als JSON-Datei „config_vorstand.json“ hochladen.');
  }
  if (Number(meta?.size || 0) > MAX_BYTES) throw configError('Die private Konfiguration ist ungewöhnlich groß und wird nicht verwendet.');
}

async function readDrive(id) {
  // Angaben und Inhalt gleichzeitig anfragen – ein Weg übers Netz statt zwei bei jedem Start (V18). Verwendet wird der
  // Inhalt erst nach der Prüfung der Angaben; deren Meldung geht einem Fehler beim Inhalt vor (etwa bei einem Google-Dokument).
  const inhalt = drive.downloadText(id);
  inhalt.catch(() => {});
  const meta = await drive.getFile(id, 'id,name,mimeType,size,modifiedTime,owners(emailAddress),driveId,trashed');
  dateiartPruefen(meta);
  const text = await inhalt;
  return { text, meta, owner: meta.driveId ? '' : String(meta.owners?.[0]?.emailAddress || '') };
}

async function readLocal(file) {
  const res = await fetch(file, { cache: 'no-store' });
  if (!res.ok) throw configError(`Lokale Konfiguration „${file}“ nicht gefunden (${res.status}).`);
  return { text: await res.text(), meta: { name: file }, owner: '' };
}

/**
 * Laden, prüfen und übernehmen – vor dem Start der App (app.js). Ohne privateConfigId passiert nichts.
 * 403/404 heißt: Dieses Konto gehört nicht zum Vorstand (code „kein_zugang“).
 */
export async function loadPrivateConfig() {
  const id = String(config.privateConfigId || '').trim();
  const file = isLocalhost() ? String(config.debug?.privateConfigFile || '').trim() : '';
  if (!id && !file) {
    status = { status: 'aus' };
    return status;
  }
  const quelle = file ? `datei:${file}` : id;
  const cache = local.get(CACHE, null);
  const cacheOk = cache?.quelle === quelle && isObj(cache.values);
  const fromCache = (error) => {
    applyPrivateConfig(cache.values);
    status = { status: 'cache', quelle, error, geladen: cache.geladen, warnings: cache.warnings || [] };
    return status;
  };
  if (!file && cacheOk && !navigator.onLine) return fromCache(Object.assign(new Error('Keine Verbindung'), { status: 0 }));
  let error;
  try {
    const { text, meta, owner } = file ? await readLocal(file) : await readDrive(id);
    const res = validatePrivateConfig(parse(text), { owner });
    if (!res.errors.length) {
      applyPrivateConfig(res.values);
      const geladen = new Date().toISOString();
      local.set(CACHE, { quelle, values: res.values, geladen, warnings: res.warnings });
      status = { status: 'ok', quelle, geladen, warnings: res.warnings, meta };
      if (res.warnings.length) console.warn('Private Konfiguration:', res.warnings.join(' '));
      return status;
    }
    error = configError(`Die App-Einstellungen sind fehlerhaft: ${res.errors.join(' ')}`, res.errors);
  } catch (e) {
    error = e?.status === 403 || e?.status === 404 ? Object.assign(e, { code: 'kein_zugang' }) : e;
  }
  console.warn('Private Konfiguration nicht geladen', error);
  // kein Zugang ist kein Grund, einen alten Stand zu benutzen
  if (cacheOk && error?.code !== 'kein_zugang') return fromCache(error);
  status = { status: 'fehler', quelle, error };
  throw error;
}

/**
 * Probelesen in der Einrichtung (V14): config_vorstand.json mit dem angemeldeten Konto lesen und prüfen, ohne etwas zu
 * übernehmen. Läuft vor „Auf diesem Gerät übernehmen“ – eine falsche Drive-ID sperrt dieses Gerät sonst aus.
 * Liefert { ok: 'ok'|'warn'|'err', text, details } wie eine Zeile von „Verbindung prüfen“.
 */
export async function privateConfigTesten(id, { lesen = readDrive } = {}) {
  try {
    const { text, meta, owner } = await lesen(id);
    const res = validatePrivateConfig(parse(text), { owner });
    if (res.errors.length) return { ok: 'err', text: 'Lesbar, aber fehlerhaft – so würde die App nicht starten.', details: res.errors };
    const name = meta?.name ? `„${meta.name}“` : 'Die Datei';
    if (!meta?.driveId) {
      return {
        ok: 'warn',
        text: `${name} ist gültig, liegt aber nicht in einer geteilten Ablage. Die anderen im Vorstand können sich nur anmelden, wenn sie die Datei lesen können – am einfachsten in der Ablage „Vorstand“.`,
        details: res.warnings,
      };
    }
    return { ok: 'ok', text: `${name} ist lesbar und gültig.`, details: res.warnings };
  } catch (e) {
    if (e?.status === 403 || e?.status === 404) {
      return {
        ok: 'err',
        text: 'Mit deinem Konto ist unter dieser Drive-ID keine Datei lesbar. Ist es der Link der Datei config_vorstand.json (nicht der des Ordners), und liegt sie in der geteilten Ablage „Vorstand“?',
        details: [],
      };
    }
    if (e?.status === 0) return { ok: 'err', text: 'Keine Verbindung – bitte gleich noch einmal versuchen.', details: [] };
    return { ok: 'err', text: e?.message || String(e), details: [] };
  }
}

export function clearPrivateConfigCache() {
  local.del(CACHE);
}
