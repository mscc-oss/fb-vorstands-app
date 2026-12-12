// Ausführen: node tests/zwischenspeicher.test.mjs
// Zwischenspeicher (js/lib/store.js): ein Abruf je Schlüssel wird geteilt – aber nicht mehr nach einer eigenen Änderung
// (V18). Ohne IndexedDB (Node) liegt alles im Arbeitsspeicher; die Logik ist dieselbe.
import { cachedLoad, invalidate, kv } from '../js/lib/store.js';

let ok = 0;
let fehler = 0;
const pruefe = (name, bedingung) => (bedingung ? ok++ : (fehler++, console.error('✗', name)));

/** Abruf, der erst auf Zuruf fertig wird: { fetcher, fertig(wert), anzahl } */
function langsam() {
  const offen = [];
  return {
    get anzahl() { return offen.length; },
    fetcher: () => new Promise((r) => { offen.push(r); }),
    fertig: (i, wert) => offen[i](wert),
  };
}
const tick = () => new Promise((r) => { setTimeout(r, 0); });

// ---- Gleichzeitige Aufrufe teilen sich einen Abruf
{
  const a = langsam();
  const gesehen = [];
  const p1 = cachedLoad('k1', a.fetcher, (v) => gesehen.push(['eins', v]));
  const p2 = cachedLoad('k1', a.fetcher, (v) => gesehen.push(['zwei', v]));
  await tick();
  pruefe('ein Abruf für zwei gleichzeitige Aufrufe', a.anzahl === 1);
  a.fertig(0, 'A');
  pruefe('beide bekommen das Ergebnis', (await p1) === 'A' && (await p2) === 'A' && gesehen.length === 2);
  pruefe('… und es ist gespeichert', (await kv.get('k1'))?.v === 'A');
}

// ---- Nach einer eigenen Änderung: kein Teilen mit dem älteren Abruf, der ältere speichert nicht
{
  const a = langsam();
  await kv.del('k2');
  const alt = cachedLoad('k2', a.fetcher, () => {});
  await tick();
  invalidate('k2'); // eigene Änderung, während der Abruf läuft
  await kv.del('k2');
  const neu = cachedLoad('k2', a.fetcher, () => {});
  await tick();
  pruefe('nach dem Verwerfen ein eigener Abruf', a.anzahl === 2);
  a.fertig(1, 'NEU');
  await neu;
  a.fertig(0, 'ALT'); // der ältere kommt zuletzt an
  await alt;
  pruefe('der ältere überschreibt den neuen Stand nicht', (await kv.get('k2'))?.v === 'NEU');
  const b = langsam();
  const v = await cachedLoad('k2', b.fetcher, () => {}, { maxAge: 60_000 });
  pruefe('danach gilt der neue Stand als frisch (kein Abruf)', v === 'NEU' && b.anzahl === 0);
}

console.log(`Zwischenspeicher: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
