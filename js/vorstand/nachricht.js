// Sitzung ↔ WhatsApp (V31), rein und ohne Oberfläche
// ==================================================
// Hinaus: eine fertige Nachricht mit Termin, Agenda und Einwahl – WhatsApp öffnet sich damit, abschicken muss ein Mensch.
// Herein: Punkte aus einer kopierten Nachricht; Begrüßung, Termin und Einwahldaten bleiben weg.
// Die App selbst spricht nicht mit WhatsApp: kein Server, kein Zugang, kein fremdes Skript.

import { alsDatum, topsAusText } from './logik.js';
import { fDateLong, fTime } from '../lib/dates.js';

/** WhatsApp mit vorbereitetem Text öffnen; den Chat oder die Gruppe wählt man dort */
export const whatsappLink = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** „123456789“ → „123 456 789#“, so wie Google Meet die PIN am Telefon erwartet */
const pinText = (pin) => `${String(pin).replace(/\D/g, '').replace(/(\d{3})(?=\d)/g, '$1 ')}#`;

/** Einwahl zu Google Meet als Zeilen; ohne Meet keine */
export function meetZeilen(meet) {
  if (!meet?.link) return [];
  return [
    `Google Meet: ${meet.link}`,
    ...(meet.telefon ? [`Oder telefonisch: ${meet.telefon}${meet.pin ? `, PIN: ${pinText(meet.pin)}` : ''}`] : []),
    ...(meet.weitere ? [`Weitere Telefonnummern: ${meet.weitere}`] : []),
  ];
}

/** „19:30–21:30 Uhr“ – das Ende nur, wenn der Kalendertermin zum Beginn der Sitzung passt und am selben Tag endet */
export function zeitText(sitzung, termin = null) {
  const d = alsDatum(sitzung.beginn);
  if (!d) return '';
  const e = termin?.ende && !termin.ganztags ? new Date(termin.ende) : null;
  const passt = e && Math.abs(new Date(termin.beginn) - d) < 60_000 && e > d && e.toDateString() === d.toDateString();
  return `${fTime(d)}${passt ? `–${fTime(e)}` : ''} Uhr`;
}

/**
 * Nachricht für die Gruppe. Nur Titel der Punkte – keine Beschreibungen, Ergebnisse oder Beschlüsse, denn WhatsApp ist
 * ein fremder Dienst. Nach der Sitzung ohne die Frage nach weiteren Punkten.
 */
export function sitzungsNachricht({ sitzung, tops = [], termin = null, adresse = '', jetzt = new Date() }) {
  const d = alsDatum(sitzung.beginn);
  const kommt = !d || d >= jetzt;
  const meet = meetZeilen(termin?.meet);
  return [
    `*${sitzung.titel}*`,
    ...(d ? [`${fDateLong(d)} · ${zeitText(sitzung, termin)}`] : []),
    ...(sitzung.ort ? [sitzung.ort] : []),
    '',
    ...(tops.length ? [kommt ? 'Agenda bis jetzt:' : 'Agenda:', ...tops.map((t) => `- ${t.titel}`)] : ['Die Agenda ist noch offen.']),
    ...(kommt ? ['', tops.length ? 'Sonst noch jemand was?' : 'Was soll drauf?'] : []),
    ...(adresse ? [...(kommt ? [] : ['']), `${kommt ? 'Punkte einreichen' : 'In der App'}: ${adresse}`] : []),
    ...(meet.length && kommt ? ['', ...meet] : []),
  ].join('\n');
}

// „[01.02.27, 15:16:03] Name: …“ (iPhone) und „01.02.27, 15:16 - Name: …“ (Android), wenn mehrere Nachrichten kopiert sind
const ABSENDER = /^(?:\[\d{1,2}\.\d{1,2}\.\d{2,4},? \d{1,2}:\d{2}(?::\d{2})?\]|\d{1,2}\.\d{1,2}\.\d{2,4},? \d{1,2}:\d{2}(?::\d{2})? -) [^:]{1,60}: ?/;
// WhatsApp kopiert Auszeichnungen als Zeichen mit: „*fett*“, „_kursiv_“, „~durchgestrichen~“, auch ineinander
const AUSZEICHNUNG = /(^|[\s(„"])([*_~])(?=\S)(.*?\S)\2(?=$|[\s).,:;!?“"])/g;
const ohneAuszeichnung = (z) => z.replace(AUSZEICHNUNG, '$1$3').replace(AUSZEICHNUNG, '$1$3');
const AUFZAEHLUNG = /^(?:TOP\s*\d+\s*[.):]?\s+|\d{1,2}[.)](?:\s+|(?=\D))|[-–•*·▪◦‣●]\s+)\S/i;
const DATUM = /^\d{1,2}\.\s*(?:\d{1,2}\.|(?:jan|feb|mär|maer|apr|mai|jun|jul|aug|sep|okt|nov|dez)[a-zä]*\.?(?:$|,|\s+(?:\d{4}|\d{1,2}[:.]\d{2}|um\b|ab\b|[•·–-])))/i;
// Was ohne Aufzählungszeichen sicher kein Punkt ist: Links, Einwahl, Anrede und Gruß, Überschriften wie „Agenda:“
const KEIN_PUNKT = [
  /https?:\/\/|meet\.google|tel\.meet/i, /\bPIN\b/, /^(?:oder )?(?:telefonisch|telefon|tel\.?)\b/i, /^\+?[\d\s()/-]{7,}$/, /:$/,
  /^(?:hallo|hi|hey|moin|servus|liebe|lieber|guten (?:morgen|tag|abend)|frohes neues|viele grüße|beste grüße|lg|vg)(?=[\s,!.]|$)/i,
];

/**
 * Punkte aus einer kopierten Nachricht: { punkte: [{ titel, dauerMin }], weggelassen: Zahl der übrigen Zeilen }.
 * Hat sie eine Aufzählung, zählt nur die; sonst jede Zeile, die nicht erkennbar Anrede, Gruß, Link oder Einwahl ist.
 */
export function topsAusNachricht(text) {
  const zeilen = String(text || '')
    .replace(/[\u200b\u200e\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .split(/\r?\n/).map((z) => ohneAuszeichnung(z.trim().replace(ABSENDER, '').trim())).filter(Boolean);
  const aufgezaehlt = zeilen.filter((z) => AUFZAEHLUNG.test(z) && !DATUM.test(z));
  const nehmen = aufgezaehlt.length ? aufgezaehlt : zeilen.filter((z) => !DATUM.test(z) && !KEIN_PUNKT.some((r) => r.test(z)));
  const gesehen = new Set();
  const punkte = topsAusText(nehmen.map((z) => z.replace(/^[▪◦‣●]/, '•')).join('\n')).filter((t) => {
    const k = t.titel.toLowerCase();
    if (gesehen.has(k)) return false;
    gesehen.add(k);
    return true;
  });
  return { punkte, weggelassen: zeilen.length - nehmen.length };
}
