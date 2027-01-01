// Konfiguration = Standardwerte + config.js (öffentlich) + private Konfiguration „config_vorstand.json“ aus der
// geteilten Ablage des Vorstands (nach der Anmeldung, js/lib/konfiguration.js) + lokale Werte aus der Einrichtung

/** Was vor der Anmeldung gebraucht wird – nur das steht im öffentlichen config.js. Alles andere ist privat. */
export const PUBLIC_KEYS = ['appName', 'googleClientId', 'workspaceDomain', 'privateConfigId', 'demoErlaubt', 'debug'];

/** Schlüssel der privaten Konfiguration (config_vorstand.json) – Prüfung: js/lib/konfiguration.js */
export const PRIVATE_KEYS = ['admins', 'rollen', 'vorstandGruppe', 'gruppeOhneFinanzen', 'appUrl', 'vorstandDaten', 'finanzDaten', 'vorstandskalender', 'protokollDoc', 'verbindungskalender',
  'adressverzeichnis', 'adressenBlatt', 'finanzuebersicht', 'finanzen', 'ordner', 'statusGruppen'];

const DEFAULTS = {
  appName: 'Frankonia-Brunonia',
  googleClientId: '',
  workspaceDomain: '',
  // Drive-ID von config_vorstand.json (geteilte Ablage „Vorstand“); leer = noch nicht eingerichtet
  privateConfigId: '',
  demoErlaubt: true,
  // Nur für die Entwicklung auf localhost: private Konfiguration aus einer lokalen Datei statt aus Drive
  debug: { privateConfigFile: '' },

  // ---- private Konfiguration
  admins: [], // dürfen die Einrichtung öffnen
  rollen: {}, // { "e-mail": "Amt" } – Reihenfolge = Reihenfolge in der App
  vorstandGruppe: '', // Google-Gruppe des Vorstands, z. B. vorstand@… (Einladungen per E-Mail)
  // Google-Gruppe, die die App nutzt, aber keine Finanzen sieht, z. B. aktivenvorstand@… (V30): für Einladungen und die
  // Prüfung der Freigaben in der Einrichtung – den Zugang selbst regeln allein die Freigaben in Google
  gruppeOhneFinanzen: '',
  appUrl: '', // öffentliche Adresse der App (Links in Einladungen); leer = aktuelle Adresse
  vorstandDaten: '', // Tabelle „Vorstand-Daten“ – lesen und schreiben (V4)
  // Tabelle „Vorstand-Finanzen“ – lesen und schreiben (V30); leer = Finanzblätter wie früher in „Vorstand-Daten“
  finanzDaten: '',
  vorstandskalender: '', // Kalender-ID – lesen und schreiben (V4)
  protokollDoc: '', // fortlaufendes Protokoll-Dokument (Google Doc) – eigene Abschnitte anhängen und pflegen (V16); leer = aus
  verbindungskalender: '', // Kalender der Verbindung – nur lesen
  adressverzeichnis: '', // Tabelle – nur lesen
  adressenBlatt: '', // Blatt im Adressverzeichnis; leer = „Adressen“, sonst das erste
  finanzuebersicht: '', // Tabelle „Finanzübersicht“ (nur Summen, V6) – nur lesen
  finanzen: {}, // { "ahv": { "kassenbuch": "<ID>", "blatt": "Kassenbuch", "spalten": { … } }, "hbv": { … } } – nur lesen
  ordner: { protokolle: '', vertraege: '' }, // Drive-Ordner – nur lesen
  statusGruppen: {
    Aktivitas: ['Fux', 'Aktiver Bursche', 'Inaktiver Bursche'],
    Altherrenschaft: ['Alter Herr'],
    Ehrenmitglieder: ['Ehrenmitglied'],
    'Verkehrsgäste': ['Verkehrsgast'],
  },
};

const OVERRIDE_KEY = 'fbv.configOverride';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const leer = (v) => v === '' || (Array.isArray(v) && !v.length);

export function merge(base, extra) {
  const out = { ...base };
  for (const [k, v] of Object.entries(extra || {})) {
    if (v === undefined || v === null) continue;
    if (isObj(v) && isObj(base[k])) out[k] = merge(base[k], v);
    // leere Werte überschreiben nichts – auch keine leere Liste: Ein leeres Feld „Admins“ auf dem Gerät darf die Admins
    // aus config_vorstand.json nicht verdrängen (V14)
    else if (leer(v) && base[k] && !leer(base[k])) continue;
    else out[k] = v;
  }
  return out;
}

function readOverride() {
  try {
    return JSON.parse(localStorage.getItem(OVERRIDE_KEY) || 'null') || {};
  } catch {
    return {};
  }
}

const fbConfig = typeof window !== 'undefined' ? window.FB_CONFIG || {} : {};
export const deployedConfig = merge(DEFAULTS, fbConfig);
export const config = merge(deployedConfig, readOverride());

let privateValues = {};

/** Geprüfte private Konfiguration übernehmen – vor dem Start der App. Lokale Werte der Einrichtung bleiben vorn. */
export function applyPrivateConfig(values) {
  privateValues = values || {};
  Object.assign(config, merge(merge(config, privateValues), readOverride()));
}

export const getPrivateValues = () => privateValues;

/** Einrichtung: Werte nur auf diesem Gerät übernehmen (zum Ausprobieren, bevor config_vorstand.json hochgeladen ist) */
export function saveOverride(partial) {
  const next = { ...readOverride(), ...partial };
  try { localStorage.setItem(OVERRIDE_KEY, JSON.stringify(next)); } catch { /* privater Modus */ }
  Object.assign(config, merge(config, partial));
}

export function clearOverride() {
  try { localStorage.removeItem(OVERRIDE_KEY); } catch { /* egal */ }
}

/**
 * Rückweg aus der Einrichtung: nur die auf diesem Gerät eingetragene Drive-ID von config_vorstand.json entfernen.
 * Danach startet die App wie vor dem Eintragen; alle anderen Einträge dieses Geräts bleiben.
 */
export function privateConfigIdVergessen() {
  const o = readOverride();
  if (!('privateConfigId' in o)) return false;
  delete o.privateConfigId;
  try {
    if (Object.keys(o).length) localStorage.setItem(OVERRIDE_KEY, JSON.stringify(o));
    else localStorage.removeItem(OVERRIDE_KEY);
  } catch { /* privater Modus */ }
  return true;
}

export const getOverride = () => readOverride();
export const hasOverride = () => Object.keys(readOverride()).length > 0;

/** Adresse, unter der die App gerade läuft (Verzeichnis von index.html) */
export function currentBaseUrl() {
  return location.origin + location.pathname.replace(/[^/]*$/, '');
}

/** Öffentliche Adresse der App – für Links in Einladungen */
export function appBaseUrl() {
  const u = String(config.appUrl || '').trim();
  return u ? u.replace(/\/?$/, '/') : currentBaseUrl();
}

export const isGoogleConfigured = () => !!String(config.googleClientId || '').trim();

/** Sind die beiden Schreibziele eingetragen? Ohne sie gibt es nur die Einrichtung. */
export const istEingerichtet = (c = config) => !!(c.vorstandDaten && c.vorstandskalender);

/** Admins dürfen die Einrichtung öffnen; vor der Einrichtung (keine Admins, keine private Konfiguration) jeder */
export function isAdminEmail(email, c = config) {
  const list = (c.admins || []).map((e) => String(e).toLowerCase().trim()).filter(Boolean);
  if (!list.length) return !String(c.privateConfigId || '').trim();
  return list.includes(String(email || '').toLowerCase());
}

export function amtVon(email, c = config) {
  const e = String(email || '').toLowerCase();
  const hit = Object.entries(c.rollen || {}).find(([k]) => k.toLowerCase() === e);
  return hit ? hit[1] : '';
}

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]));

/** Öffentliches config.js zum Herunterladen (Einrichtung) */
export function publicConfigContent(values = {}) {
  const c = merge(config, values);
  const obj = pick(c, ['appName', 'googleClientId', 'workspaceDomain', 'privateConfigId', 'demoErlaubt']);
  return `/*
 * Öffentliche Konfiguration der Vorstands-App – erzeugt am ${new Date().toLocaleString('de-DE')} über „Einrichtung“.
 * Hier steht nur, was vor der Anmeldung gebraucht wird. Alle weiteren Einstellungen liegen in der privaten
 * Konfiguration (config_vorstand.json) in der geteilten Ablage des Vorstands. Siehe docs/EINRICHTUNG.md.
 */
window.FB_CONFIG = ${JSON.stringify(obj, null, 2)};
`;
}

/** Private Konfiguration als Objekt (für config_vorstand.json) */
export function privateConfigObject(values = {}) {
  const c = merge(config, values);
  return pick(c, PRIVATE_KEYS);
}

export const privateConfigContent = (values = {}) => `${JSON.stringify(privateConfigObject(values), null, 2)}\n`;
