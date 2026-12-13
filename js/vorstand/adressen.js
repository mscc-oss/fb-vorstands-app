// Adressverzeichnis lesen (nur lesen – gepflegt wird es vom Schriftwart in Google Tabellen)
// Übernommen aus der Mitglieder-App (js/backend/common.js): freie Spaltennamen werden auf bekannte
// Felder abgebildet, die Kopfzeile darf in einer der ersten zehn Zeilen stehen. Alle übrigen Spalten kommen mit ihrer
// Überschrift unter `weitere` mit (V19) – außer Bank- und Beitragsdaten, die die App nie übernimmt (V6).
import { norm } from '../lib/text.js';
import { parseFlexibleDate, isoDate } from '../lib/dates.js';

const FELDER = [
  { key: 'vorname', names: ['Vorname', 'Rufname', 'First name'] },
  { key: 'nachname', names: ['Nachname', 'Familienname', 'Last name', 'Zuname'] },
  { key: 'name', names: ['Name', 'Vollständiger Name', 'Mitglied'] },
  { key: 'titel', names: ['Titel', 'Akad. Titel', 'Anrede'] },
  { key: 'kneipname', names: ['Kneipname', 'Vulgo', 'v/o', 'Biername', 'Couleurname'] },
  { key: 'status', names: ['Status', 'Mitgliedsstatus', 'Stand'] },
  { key: 'strasse', names: ['Straße', 'Strasse', 'Adresse', 'Anschrift', 'Straße und Hausnummer', 'Straße/Nr.', 'Straße Nr.'] },
  { key: 'hausnummer', names: ['Hausnummer', 'Hausnr', 'Hausnr.', 'Haus-Nr.'] },
  { key: 'plzOrt', names: ['PLZ Ort', 'PLZ/Ort', 'PLZ und Ort', 'PLZ, Ort'] },
  { key: 'plz', names: ['PLZ', 'Postleitzahl'] },
  { key: 'ort', names: ['Ort', 'Wohnort', 'Stadt'] },
  { key: 'telefon', names: ['Telefon', 'Tel', 'Tel.', 'Festnetz', 'Telefon privat'] },
  { key: 'mobil', names: ['Mobil', 'Handy', 'Mobiltelefon', 'Mobilnummer'] },
  { key: 'email', names: ['E-Mail', 'Email', 'Mail', 'E-Mail-Adresse'] },
  { key: 'geburtstag', names: ['Geburtstag', 'Geburtsdatum', 'Geb.', 'Geboren'] },
  { key: 'rezeption', names: ['Rezeption', 'Aufnahme', 'Eintritt', 'Rezipiert'] },
  { key: 'aktiv', names: ['aktiv', 'aktiv seit', 'aktiv ab', 'aktiv von', 'Aktivzeit', 'Aktivenzeit', 'aktiviert', 'Aktivierung'] },
  { key: 'ahSeit', names: ['AH seit', 'AH ab', 'Alter Herr seit', 'AH-Datum', 'Philistrierung', 'philistriert', 'philistriert am', 'Philistrierungsdatum', 'Philister seit'] },
  { key: 'beruf', names: ['Beruf', 'Studium', 'Studium/Beruf', 'Tätigkeit'] },
  // Markierung für Verstorbene („x“, „ja“, ein Datum) – sie erscheinen in der App nicht (V19)
  { key: 'verstorben', names: ['verstorben', 'verstorben am', '†', 'gestorben', 'gestorben am', 'gest.', 'verst.', 'tot', 'Todestag', 'Todesdatum',
    'Todesjahr', 'Sterbedatum', 'Sterbetag', 'Sterbejahr'] },
];

// „†“ bleibt erhalten, damit eine Spalte „†“ nicht wie eine ohne Überschrift aussieht
const schluessel = (s) => norm(s).replace(/[^a-z0-9†]/g, '');

// Bank- und Beitragsdaten einzelner Personen gehören nicht in die App (V6) – solche Spalten fallen ganz weg
const GESPERRT = /iban|bic|swift|bank|konto|blz|lastschrift|sepa|mandat|einzugserm|beitrag|zahlung|saldo|schulden|rueckstand|mahnung|kreditkarte/;

/** Spalte mit Bank- oder Beitragsdaten? Die App liest sie nicht mit (V6, V19) */
export const gesperrteSpalte = (kopf) => GESPERRT.test(schluessel(kopf));

/** Zellwert als Text: Häkchen als „ja“/„nein“, Zahlen wie sie sind */
const alsText = (v) => (v === true ? 'ja' : v === false ? 'nein' : String(v ?? '').trim());

function kopfZuordnen(kopf) {
  const map = {};
  const used = new Set();
  for (const f of FELDER) {
    const wanted = f.names.map(schluessel);
    const idx = kopf.findIndex((h, i) => !used.has(i) && schluessel(h) && wanted.includes(schluessel(h)));
    if (idx >= 0) { map[f.key] = idx; used.add(idx); }
  }
  return map;
}

function kopfZeileFinden(zeilen) {
  for (let i = 0; i < Math.min(zeilen.length, 10); i++) {
    const kopf = (zeilen[i] || []).map((h) => String(h ?? '').trim());
    if (Object.keys(kopfZuordnen(kopf)).length >= 2) return i;
  }
  return 0;
}

/** Welches Blatt ist das Adressverzeichnis? Eingetragenes Blatt, sonst „Adressen“, sonst das erste */
export function adressBlatt(meta, gewuenscht = '') {
  const blaetter = (meta?.sheets || []).map((s) => s.properties?.title).filter(Boolean);
  const w = String(gewuenscht || '').trim();
  if (w) {
    if (!blaetter.includes(w)) {
      throw Object.assign(new Error(`Tabellenblatt „${w}“ gibt es im Adressverzeichnis nicht (vorhanden: ${blaetter.join(', ')}).`), { code: 'not_configured' });
    }
    return w;
  }
  return blaetter.includes('Adressen') ? 'Adressen' : blaetter[0];
}

/** Nur akademische Titel („Dr.“, „Prof. Dr.“); „Herr“ oder „Frau“ fällt weg */
function akadTitel(v) {
  return String(v || '').replace(/(^|\s)(herrn?|frau|hr\.|fr\.)(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Zeilen des Adressverzeichnisses → Personen { id, name, vorname, nachname, status, ort, email, geburtstag, rezeption, …,
 * verstorben, weitere: [{ feld, wert }] } – `verstorben` ist der Wert der Markierungs-Spalte wie geschrieben (ob er zählt,
 * entscheidet `verstorben()` in logik.js), `weitere` sind alle übrigen Spalten mit ihrer Überschrift, ohne Bank- und Beitragsdaten.
 */
export function adressenAusZeilen(zeilen) {
  const kz = kopfZeileFinden(zeilen);
  const kopf = (zeilen[kz] || []).map((h) => String(h ?? '').trim());
  const map = kopfZuordnen(kopf);
  const bekannt = new Set(Object.values(map));
  const uebrige = kopf.map((h, i) => i).filter((i) => kopf[i] && !bekannt.has(i) && !gesperrteSpalte(kopf[i]));
  const out = [];
  zeilen.slice(kz + 1).forEach((r, i) => {
    const get = (k) => (map[k] >= 0 ? String(r[map[k]] ?? '').trim() : '');
    if (!r.some((v) => String(v ?? '').trim())) return;
    let vorname = get('vorname');
    let nachname = get('nachname');
    let name = get('name');
    if (!vorname && !nachname && name) {
      const komma = name.match(/^([^,]+),\s*(.+)$/);
      if (komma) {
        nachname = komma[1].trim();
        vorname = komma[2].trim();
        name = `${vorname} ${nachname}`;
      } else {
        const teile = name.split(/\s+/);
        nachname = teile.pop();
        vorname = teile.join(' ');
      }
    }
    if (vorname && name && !nachname) {
      if (norm(name).startsWith(`${norm(vorname)} `)) nachname = name.slice(vorname.length).trim();
      else { nachname = name; name = ''; }
    }
    const titel = akadTitel(get('titel'));
    if (!name) name = [titel, vorname, nachname].filter(Boolean).join(' ');
    let plz = get('plz');
    let ort = get('ort');
    const plzOrt = get('plzOrt').match(/^(?:D-)?(\d{4,5})\s+(.+)$/i);
    if (plzOrt && !plz && !ort) {
      plz = plzOrt[1];
      ort = plzOrt[2].trim();
    } else if (!ort && get('plzOrt')) {
      ort = get('plzOrt');
    }
    const geb = parseFlexibleDate(map.geburtstag >= 0 ? r[map.geburtstag] : '');
    out.push({
      id: `r${kz + i + 2}`,
      name,
      vorname,
      nachname,
      titel,
      kneipname: get('kneipname'),
      status: get('status'),
      strasse: [get('strasse'), get('hausnummer')].filter(Boolean).join(' '),
      plz,
      ort,
      telefon: get('telefon'),
      mobil: get('mobil'),
      email: get('email').toLowerCase(),
      geburtstag: geb ? isoDate(geb) : '',
      rezeption: get('rezeption'),
      aktiv: get('aktiv'),
      ahSeit: get('ahSeit'),
      beruf: get('beruf'),
      verstorben: get('verstorben'),
      weitere: uebrige.map((j) => ({ feld: kopf[j], wert: alsText(r[j]) })).filter((x) => x.wert),
    });
  });
  return out;
}
