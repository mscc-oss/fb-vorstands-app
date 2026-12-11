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

export function googleNachbau(daten, { waechter = null } = {}) {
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
    throw fehler(404, `Nachbau kennt ${method} ${pfad} nicht`);
  }

  return { anfrage, blockiert, anfragen, daten };
}
