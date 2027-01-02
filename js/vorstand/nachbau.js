// Nachbau der Google-Schnittstellen im Speicher
// ============================================
// Für den Demo-Modus und die Tests: Die App spricht mit dem Nachbau genau wie mit Google – dieselben
// Adressen, dieselben Antworten (Sheets-Werte, Kalender, Drive-Listen, Verzeichnis). Jede Anfrage läuft
// zuerst durch den Wächter, wie in der App vor dem Absenden. Was er sperrt, landet in `blockiert` und
// erreicht die Daten nie.
//
// daten = {
//   tabellen: { <id>: { _titel, <Blatt>: [[Kopf…], [Zeile…], …] } },
//   kalender: { <id>: { summary, accessRole, items: [Google-Termine] } },
//   dateien:  [{ id, name, mimeType, parents: [<Ordner-ID>], webViewLink, modifiedTime }],
//   personen: [{ email, name, photo }],
//   dokumente: { <id>: dokumentAus(titel, [[Text, Stil], …]) },   // Google Docs (V16): Text, Absatzstile, benannte Bereiche
// }

const fehler = (status, message) => Object.assign(new Error(message), { name: 'ApiError', status });
const kopie = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** „'Aufgaben'!A2:O“ → { blatt, nurA, von, bis } (Zeilen ab 1, bis = Infinity für „bis zum Ende“) */
export function bereichLesen(b) {
  const m = String(b).match(/^'?((?:[^']|'')+?)'?(?:!([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?)?$/);
  if (!m) throw fehler(400, `Unable to parse range: ${b}`);
  const [, name, s1, z1 = '', s2, z2 = ''] = m;
  const blatt = name.replace(/''/g, "'");
  const ganz = s1 === undefined;
  const von = z1 ? Number(z1) : 1;
  let bis = Infinity;
  if (!ganz && z2) bis = Number(z2);
  else if (!ganz && s2 === undefined && z1) bis = von;
  return { blatt, nurA: s1 === 'A' && s2 === 'A', von, bis };
}

/** Google lässt leere Zellen am Zeilenende und leere Zeilen am Ende weg */
function kuerzen(zeilen) {
  const out = zeilen.map((z) => {
    const r = [...z];
    while (r.length && (r[r.length - 1] === '' || r[r.length - 1] == null)) r.pop();
    return r;
  });
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}

/**
 * Google-Dokument für den Nachbau: der ganze Text (jeder Absatz endet mit „\n“, Positionen ab 1 wie bei Google),
 * je Absatz ein Stil, benannte Bereiche als Positionen und eine Revision für writeControl.
 */
export function dokumentAus(titel, absaetze = [['', 'NORMAL_TEXT']]) {
  return {
    titel,
    text: absaetze.map(([t]) => `${t}\n`).join(''),
    stile: absaetze.map(([, stil]) => ({ stil: stil || 'NORMAL_TEXT', headingId: '', liste: false })),
    benannt: {},
    revision: 1,
  };
}

// ---- Google Docs (V16) – rein, damit auch die Demo ihr Dokument vorab füllen kann
let dokZaehler = 0;
const dokKennung = (p) => `${p}${(++dokZaehler).toString(36)}`;
const zeilenenden = (s) => (s.match(/\n/g) || []).length;

function imDok(d, start, end) {
  if (!(Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end > start && end <= d.text.length + 1)) {
    throw fehler(400, `Invalid range ${start}-${end}`);
  }
}

/**
 * Text einfügen: neue Absätze übernehmen das Format des Absatzes, in den eingefügt wird (wie in Google Docs).
 * `grenzen`: Was genau am Rand eines benannten Bereichs eingefügt wird, bleibt draußen ('aussen') oder gehört dazu
 * ('innen') – Google beschreibt das nicht; die Tests prüfen beides.
 */
function einfuegen(d, index, text, grenzen = 'aussen') {
  const off = index - 1;
  if (!Number.isInteger(index) || off < 0 || off >= d.text.length) throw fehler(400, `Index ${index} must be less than the end index of the referenced segment.`);
  const p = zeilenenden(d.text.slice(0, off));
  const vorlage = d.stile[p] || { stil: 'NORMAL_TEXT', liste: false };
  const neu = Array.from({ length: zeilenenden(text) }, () => ({ stil: vorlage.stil, liste: vorlage.liste, headingId: '' }));
  d.stile.splice(p, 0, ...neu);
  d.text = d.text.slice(0, off) + text + d.text.slice(off);
  const innen = grenzen === 'innen';
  for (const liste of Object.values(d.benannt)) {
    for (const r of liste) {
      if (innen ? r.start > index : r.start >= index) { r.start += text.length; r.end += text.length; } else if (innen ? r.end >= index : r.end > index) r.end += text.length;
    }
  }
}

function loeschen(d, start, end) {
  const a = start - 1;
  const b = end - 1;
  d.stile.splice(zeilenenden(d.text.slice(0, a)), zeilenenden(d.text.slice(a, b)));
  d.text = d.text.slice(0, a) + d.text.slice(b);
  const n = end - start;
  for (const [name, liste] of Object.entries(d.benannt)) {
    d.benannt[name] = liste.map((r) => {
      if (r.end <= start) return r;
      if (r.start >= end) return { ...r, start: r.start - n, end: r.end - n };
      const s = Math.min(r.start, start);
      const e = r.end > end ? r.end - n : start;
      return e > s ? { ...r, start: s, end: e } : null;
    }).filter(Boolean);
  }
}

function absatzweise(d, range, fn) {
  imDok(d, range?.startIndex, range?.endIndex);
  let pos = 1;
  d.text.split('\n').slice(0, -1).forEach((t, i) => {
    const s = pos;
    const e = pos + t.length + 1;
    if (e > range.startIndex && s < range.endIndex) fn(d.stile[i]);
    pos = e;
  });
}

/** Wie documents.get: Absätze mit Positionen, Formaten, Überschriften-Kennung und benannten Bereichen */
export function dokumentAlsGoogle(id, d) {
  let pos = 1;
  const content = [{ endIndex: 1, sectionBreak: {} }];
  d.text.split('\n').slice(0, -1).forEach((t, i) => {
    const st = d.stile[i];
    if (st.stil.startsWith('HEADING') && !st.headingId) st.headingId = dokKennung('h.');
    const s = pos;
    const e = pos + t.length + 1;
    content.push({
      startIndex: s,
      endIndex: e,
      paragraph: {
        elements: [{ startIndex: s, endIndex: e, textRun: { content: `${t}\n` } }],
        paragraphStyle: { namedStyleType: st.stil, ...(st.headingId ? { headingId: st.headingId } : {}) },
        ...(st.liste ? { bullet: { listId: 'kix.liste' } } : {}),
      },
    });
    pos = e;
  });
  const namedRanges = Object.fromEntries(Object.entries(d.benannt).filter(([, l]) => l.length).map(([name, l]) => [name, {
    name, namedRanges: l.map((r) => ({ namedRangeId: r.id, name, ranges: [{ startIndex: r.start, endIndex: r.end }] })),
  }]));
  return { documentId: id, title: d.titel, revisionId: String(d.revision), body: { content }, namedRanges };
}

/**
 * Wie documents.batchUpdate: alles oder nichts (auf einer Kopie), danach eine neue Revision.
 * @param {'behalten'|'weg'} [o.bereichNachErsetzen] siehe googleNachbau
 * @param {'aussen'|'innen'} [o.grenzen] siehe einfuegen
 */
export function dokumentAendern(d, requests, { bereichNachErsetzen = 'behalten', grenzen = 'aussen' } = {}) {
  const k = kopie(d);
  for (const r of requests) {
    const [art] = Object.keys(r);
    const x = r[art] || {};
    if (art === 'insertText') einfuegen(k, x.endOfSegmentLocation ? k.text.length : x.location?.index, String(x.text ?? ''), grenzen);
    else if (art === 'updateParagraphStyle') {
      absatzweise(k, x.range, (st) => {
        if (!x.paragraphStyle?.namedStyleType) return;
        st.stil = x.paragraphStyle.namedStyleType;
        if (!st.stil.startsWith('HEADING')) st.headingId = '';
        else if (!st.headingId) st.headingId = dokKennung('h.');
      });
    } else if (art === 'updateTextStyle') imDok(k, x.range?.startIndex, x.range?.endIndex);
    else if (art === 'createParagraphBullets') absatzweise(k, x.range, (st) => { st.liste = true; });
    else if (art === 'deleteParagraphBullets') absatzweise(k, x.range, (st) => { st.liste = false; });
    else if (art === 'createNamedRange') {
      imDok(k, x.range?.startIndex, x.range?.endIndex);
      (k.benannt[x.name] = k.benannt[x.name] || []).push({ id: dokKennung('kix.'), start: x.range.startIndex, end: x.range.endIndex });
    } else if (art === 'deleteNamedRange') {
      if (!k.benannt[x.name]?.length) throw fehler(400, `No named range with name ${x.name} exists.`);
      delete k.benannt[x.name];
    } else if (art === 'replaceNamedRangeContent') {
      const liste = [...(k.benannt[x.namedRangeName] || [])].sort((a, b) => a.start - b.start);
      if (!liste.length) throw fehler(400, `No named range with name ${x.namedRangeName} exists.`);
      const [erste, ...rest] = liste;
      for (const r of rest.sort((a, b) => b.start - a.start)) loeschen(k, r.start, r.end);
      loeschen(k, erste.start, erste.end);
      einfuegen(k, erste.start, String(x.text ?? ''), grenzen);
      if (bereichNachErsetzen === 'weg' || !x.text) delete k.benannt[x.namedRangeName];
      else k.benannt[x.namedRangeName] = [{ id: erste.id, start: erste.start, end: erste.start + String(x.text).length }];
    } else throw fehler(400, `Nachbau kennt ${art} nicht`);
  }
  Object.assign(d, k, { revision: d.revision + 1 });
  return d;
}

/** Eine angelegte Meet-Besprechung, wie Google sie zurückgibt – Adresse und Nummer erfunden */
function meetNachbau(createRequest) {
  return {
    createRequest: { ...createRequest, status: { statusCode: 'success' } },
    conferenceSolution: { key: { type: 'hangoutsMeet' }, name: 'Google Meet' },
    conferenceId: 'abc-defg-hij',
    entryPoints: [
      { entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij', label: 'meet.google.com/abc-defg-hij' },
      { entryPointType: 'phone', uri: 'tel:+1-202-555-0100', label: '+1 202-555-0100', pin: '111222333', regionCode: 'US' },
      { entryPointType: 'phone', uri: 'tel:+49-30-23125-000', label: '+49 30 23125 000', pin: '123456789', regionCode: 'DE' },
      { entryPointType: 'more', uri: 'https://tel.meet/abc-defg-hij?pin=123456789', pin: '123456789' },
    ],
  };
}

function beginnVon(e) {
  if (e.start?.dateTime) return new Date(e.start.dateTime);
  const [y, m, d] = String(e.start?.date || '').split('-').map(Number);
  return new Date(y, m - 1, d);
}

function endeVon(e) {
  if (e.end?.dateTime) return new Date(e.end.dateTime);
  if (e.end?.date) {
    const [y, m, d] = e.end.date.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return beginnVon(e);
}

/**
 * @param {object} [o]
 * @param {Function} [o.waechter]
 * @param {'behalten'|'weg'} [o.bereichNachErsetzen] wie ein benannter Bereich nach replaceNamedRangeContent aussieht –
 *   Google beschreibt das nicht genau; die App kommt mit beidem zurecht (Nachkontrolle), die Tests prüfen beides
 * @param {'aussen'|'innen'} [o.grenzen] ob Text genau am Rand eines benannten Bereichs dazugehört (siehe einfuegen)
 */
export function googleNachbau(daten, { waechter = null, bereichNachErsetzen = 'behalten', grenzen = 'aussen' } = {}) {
  const blockiert = [];
  const anfragen = [];
  let zaehler = 0;
  const neueId = (p) => `${p}${Date.now().toString(36)}${(++zaehler).toString(36)}`;

  const tabelleVon = (id) => {
    const t = daten.tabellen?.[id];
    if (!t) throw fehler(404, 'Requested entity was not found.');
    return t;
  };
  const blattVon = (t, blatt) => {
    if (!Array.isArray(t[blatt])) throw fehler(400, `Unable to parse range: ${blatt}`);
    return t[blatt];
  };

  function lesen(t, bereich) {
    const { blatt, nurA, von, bis } = bereichLesen(bereich);
    const rows = blattVon(t, blatt);
    const teil = rows.slice(von - 1, bis === Infinity ? undefined : bis).map((z) => (nurA ? [z[0] ?? ''] : [...z]));
    return kuerzen(teil);
  }

  function schreiben(t, bereich, werte) {
    const { blatt, von } = bereichLesen(bereich);
    const rows = blattVon(t, blatt);
    werte.forEach((z, i) => { rows[von - 1 + i] = [...z]; });
  }

  function tabellen(method, pfad, sp, body) {
    // neue Tabelle (nur in der Einrichtung erlaubt)
    if (pfad === '/v4/spreadsheets' && method === 'POST') {
      const id = neueId('tab');
      const t = { _titel: body?.properties?.title || 'Neue Tabelle' };
      for (const s of body?.sheets || []) {
        const kopf = (s.data?.[0]?.rowData?.[0]?.values || []).map((v) => v.userEnteredValue?.stringValue ?? '');
        t[s.properties.title] = kopf.length ? [kopf] : [];
      }
      daten.tabellen[id] = t;
      return { spreadsheetId: id, spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${id}/edit`, properties: { title: t._titel } };
    }
    const m = pfad.match(/^\/v4\/spreadsheets\/([^/:]+)(.*)$/);
    if (!m) throw fehler(404, 'Not Found');
    const t = tabelleVon(m[1]);
    const rest = m[2];
    if (rest === '' && method === 'GET') {
      return {
        spreadsheetId: m[1],
        properties: { title: t._titel || m[1] },
        sheets: Object.keys(t).filter((k) => !k.startsWith('_')).map((title) => ({ properties: { title } })),
      };
    }
    if (rest === ':batchUpdate' && method === 'POST') {
      // nur „addSheet“ (Einrichtung ergänzt fehlende Blätter, V13)
      const replies = [];
      for (const r of body?.requests || []) {
        const title = r?.addSheet?.properties?.title;
        if (!title || Object.keys(r).length !== 1) throw fehler(400, 'Nachbau kennt in batchUpdate nur addSheet');
        if (Array.isArray(t[title])) throw fehler(400, `A sheet with the name "${title}" already exists.`);
        t[title] = [];
        replies.push({ addSheet: { properties: { title } } });
      }
      return { spreadsheetId: m[1], replies };
    }
    if (rest === '/values:batchGet' && method === 'GET') {
      return { spreadsheetId: m[1], valueRanges: sp.getAll('ranges').map((r) => ({ range: r, values: lesen(t, r) })) };
    }
    if (rest === '/values:batchUpdate' && method === 'POST') {
      for (const d of body?.data || []) schreiben(t, d.range, d.values || []);
      return { spreadsheetId: m[1], totalUpdatedRows: (body?.data || []).length };
    }
    const v = rest.match(/^\/values\/(.+?)(:append)?$/);
    if (v && method === 'GET' && !v[2]) return { range: v[1], values: lesen(t, v[1]) };
    if (v && method === 'POST' && v[2]) {
      const { blatt } = bereichLesen(v[1]);
      const rows = blattVon(t, blatt);
      const erste = rows.length + 1;
      rows.push(...(body?.values || []).map((z) => [...z]));
      const n = (body?.values || []).length;
      return { spreadsheetId: m[1], updates: { updatedRange: `'${blatt}'!A${erste}:A${erste + n - 1}`, updatedRows: n } };
    }
    if (v && method === 'PUT' && !v[2]) {
      schreiben(t, v[1], body?.values || []);
      return { spreadsheetId: m[1], updatedRange: v[1] };
    }
    throw fehler(400, `Nachbau kennt ${method} ${pfad} nicht`);
  }

  function kalender(method, pfad, sp, body) {
    const m = pfad.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/);
    if (!m) throw fehler(404, 'Not Found');
    const kal = daten.kalender?.[m[1]];
    if (!kal) throw fehler(404, 'Not Found');
    // Google Meet (V31): wie Google nur mit conferenceDataVersion=1, sonst bleibt die Angabe unbeachtet
    if (body && 'conferenceData' in body) {
      const { conferenceData, ...rest } = body;
      if (sp.get('conferenceDataVersion') !== '1') body = rest;
      else if (kal.ohneMeet) throw fehler(400, 'Invalid conference type value.');
      else body = { ...rest, conferenceData: meetNachbau(conferenceData.createRequest) };
    }
    if (!m[2] && method === 'GET') {
      const von = sp.get('timeMin') ? new Date(sp.get('timeMin')) : null;
      const bis = sp.get('timeMax') ? new Date(sp.get('timeMax')) : null;
      const items = kal.items
        .filter((e) => e.status !== 'cancelled' && (!bis || beginnVon(e) < bis) && (!von || endeVon(e) > von))
        .sort((a, b) => beginnVon(a) - beginnVon(b));
      return { summary: kal.summary, accessRole: kal.accessRole || 'owner', items: kopie(items.slice(0, Number(sp.get('maxResults')) || 250)) };
    }
    if (!m[2] && method === 'POST') {
      const id = neueId('ev');
      const ev = { ...kopie(body), id, status: 'confirmed', htmlLink: `https://calendar.google.com/calendar/event?eid=${id}` };
      kal.items.push(ev);
      return kopie(ev);
    }
    const i = kal.items.findIndex((e) => e.id === m[2]);
    if (i < 0) throw fehler(404, 'Not Found');
    if (method === 'GET') return kopie(kal.items[i]);
    if (method === 'PATCH') {
      kal.items[i] = { ...kal.items[i], ...kopie(body) };
      return kopie(kal.items[i]);
    }
    if (method === 'PUT') {
      kal.items[i] = { ...kopie(body), id: m[2], htmlLink: kal.items[i].htmlLink };
      return kopie(kal.items[i]);
    }
    if (method === 'DELETE') {
      kal.items.splice(i, 1);
      return null;
    }
    throw fehler(400, `Nachbau kennt ${method} ${pfad} nicht`);
  }

  function drive(method, pfad, sp) {
    if (method !== 'GET') throw fehler(403, 'Nachbau: Drive nur lesen');
    if (pfad === '/drive/v3/files') {
      const q = sp.get('q') || '';
      const eltern = [...q.matchAll(/'([^']+)' in parents/g)].map((x) => x[1]);
      const files = (daten.dateien || []).filter((f) => !f.trashed && (!eltern.length || (f.parents || []).some((p) => eltern.includes(p))));
      return { files: kopie(files) };
    }
    const m = pfad.match(/^\/drive\/v3\/files\/([^/]+)$/);
    const f = m && (daten.dateien || []).find((x) => x.id === m[1]);
    if (!f) throw fehler(404, 'File not found');
    return kopie(f);
  }

  // ---- Google Docs (V16): lesen, anlegen (Einrichtung) und batchUpdate – die Arbeit machen die Funktionen unten
  function dokumente(method, pfad, body) {
    if (pfad === '/v1/documents' && method === 'POST') {
      const id = neueId('dok');
      daten.dokumente = daten.dokumente || {};
      daten.dokumente[id] = dokumentAus(body?.title || 'Unbenanntes Dokument');
      return { documentId: id, title: daten.dokumente[id].titel };
    }
    const m = pfad.match(/^\/v1\/documents\/([^/:]+)(:batchUpdate)?$/);
    if (!m) throw fehler(404, 'Not Found');
    const d = daten.dokumente?.[m[1]];
    if (!d) throw fehler(404, 'Requested entity was not found.');
    if (!m[2] && method === 'GET') return dokumentAlsGoogle(m[1], d);
    if (!(m[2] && method === 'POST')) throw fehler(400, `Nachbau kennt ${method} ${pfad} nicht`);
    const soll = body?.writeControl?.requiredRevisionId;
    if (soll && soll !== String(d.revision)) throw fehler(400, 'The required revision ID does not match the latest revision of the document.');
    dokumentAendern(d, body?.requests || [], { bereichNachErsetzen, grenzen });
    return { documentId: m[1], replies: [], writeControl: { requiredRevisionId: String(d.revision) } };
  }

  function personen() {
    return {
      people: (daten.personen || []).map((p) => ({
        resourceName: `people/${p.email}`,
        names: [{ displayName: p.name }],
        emailAddresses: [{ value: p.email, metadata: { primary: true } }],
        photos: p.photo ? [{ url: p.photo }] : [],
      })),
    };
  }

  async function anfrage(method, url, body) {
    if (waechter) {
      try {
        waechter(method, url, body);
      } catch (e) {
        blockiert.push(`${method} ${decodeURIComponent(new URL(url).pathname)}`);
        throw e;
      }
    }
    anfragen.push({ method, url });
    const u = new URL(url);
    const pfad = decodeURIComponent(u.pathname);
    if (u.hostname === 'sheets.googleapis.com') return tabellen(method, pfad, u.searchParams, body);
    if (pfad.startsWith('/calendar/v3/')) return kalender(method, pfad, u.searchParams, body);
    if (pfad.startsWith('/drive/v3/')) return drive(method, pfad, u.searchParams);
    if (u.hostname === 'people.googleapis.com') return personen();
    if (u.hostname === 'docs.googleapis.com') return dokumente(method, pfad, body);
    throw fehler(404, `Nachbau kennt ${method} ${pfad} nicht`);
  }

  return { anfrage, blockiert, anfragen, daten };
}
