// Lokaler Zwischenspeicher: IndexedDB (große Daten) und localStorage (Kleinkram)

const DB_NAME = 'fb-vorstand';
const STORE = 'kv';
let dbPromise = null;
const memory = new Map();

function openDb() {
  if (!('indexedDB' in self)) return Promise.reject(new Error('no idb'));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('blocked'));
    }).catch((e) => { dbPromise = null; throw e; });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    const r = fn(store);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const kv = {
  async get(key) {
    try { return await tx('readonly', (s) => s.get(key)); } catch { return memory.get(key); }
  },
  async set(key, value) {
    memory.set(key, value);
    try { await tx('readwrite', (s) => s.put(value, key)); } catch { /* nur im Speicher */ }
  },
  async del(key) {
    memory.delete(key);
    try { await tx('readwrite', (s) => s.delete(key)); } catch { /* egal */ }
  },
  async clear() {
    memory.clear();
    try { await tx('readwrite', (s) => s.clear()); } catch { /* egal */ }
  },
};

export const local = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* voll oder gesperrt */ }
  },
  del(key) {
    try { localStorage.removeItem(key); } catch { /* egal */ }
  },
};

/** Abrufe, die gerade laufen – je Schlüssel einer (E66) */
const inflight = new Map();

/**
 * Neu laden und speichern. Läuft für den Schlüssel schon ein Abruf (z. B. die Startseite lädt die Galerie, und man tippt
 * währenddessen auf „Galerie“), wartet der zweite Aufruf darauf, statt alles ein zweites Mal zu holen (E66).
 * `force` startet immer einen eigenen Abruf – etwa nach einer eigenen Änderung, die ein älterer Abruf noch nicht kennt.
 */
function refetch(key, fetcher, force) {
  const running = inflight.get(key);
  if (running && !force) return running;
  const p = (async () => {
    const v = await fetcher();
    await kv.set(key, { t: Date.now(), v });
    return v;
  })();
  inflight.set(key, p);
  const done = () => { if (inflight.get(key) === p) inflight.delete(key); };
  p.then(done, done);
  return p;
}

/**
 * Daten laden mit Zwischenspeicher („stale while revalidate“):
 * zeigt sofort den letzten Stand und lädt im Hintergrund neu.
 *   onData(data, { cached, stale })
 */
export async function cachedLoad(key, fetcher, onData, { maxAge = 60_000, force = false } = {}) {
  let cached = force ? null : await kv.get(key);
  if (cached) {
    try {
      onData(cached.v, { cached: true, stale: Date.now() - cached.t >= maxAge, time: cached.t });
    } catch (e) {
      // Ein Stand aus einer älteren App-Version passt nicht mehr zur Anzeige: verwerfen und frisch laden
      console.warn('Zwischenspeicher verworfen:', key, e);
      await kv.del(key).catch(() => {});
      cached = null;
    }
  }
  const fresh = cached && Date.now() - cached.t < maxAge;
  if (fresh) return cached.v;
  try {
    const v = await refetch(key, fetcher, force);
    if (!cached || JSON.stringify(cached.v) !== JSON.stringify(v)) onData(v, { cached: false, stale: false, time: Date.now() });
    return v;
  } catch (e) {
    if (cached) {
      e.usedCache = true;
      e.cacheTime = cached.t;
    }
    throw e;
  }
}
