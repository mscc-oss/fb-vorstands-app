// Sitzung ↔ WhatsApp und Google Meet (V31): Nachricht für die Gruppe, Punkte aus einer kopierten Nachricht, Besprechung am
// Kalendertermin gegen den Google-Nachbau mit Wächter. Nur erfundene Inhalte.
import { sitzungsNachricht, topsAusNachricht, whatsappLink, meetZeilen, zeitText } from '../js/vorstand/nachricht.js';
import { erzeugeDemo } from '../js/backend/demo.js';
import { terminAus } from '../js/backend/backend.js';

let ok = 0;
let fehler = 0;
const pruefe = (name, bedingung, info = '') => {
  if (bedingung) ok++;
  else { fehler++; console.error('✗', name, String(info).slice(0, 400)); }
};
const gleich = (name, ist, soll) => pruefe(name, JSON.stringify(ist) === JSON.stringify(soll), `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`);
const titel = (text) => topsAusNachricht(text).punkte.map((p) => p.titel);

// ---- Herein: Punkte aus einer Nachricht
const gruppe = `Moin zusammen. Hier die Einwahl für Montag.
Punkte bis jetzt:
- Sommerfest 2031
- 200€ für Farbe
- Dachrinne (10)
Fehlt noch was?

Große Sitzung
Montag, 3. Mai • 19:00–21:00 Uhr
Google Meet-Teilnahmeinformationen
Link für Videoanruf: https://meet.google.com/abc-defg-hij
Oder telefonisch: +49 30 23125 000
PIN: 123 456 789#`;
gleich('Ganze Nachricht: nur die Aufzählung, mit Dauer', topsAusNachricht(gruppe), {
  punkte: [{ titel: 'Sommerfest 2031', dauerMin: '' }, { titel: '200€ für Farbe', dauerMin: '' }, { titel: 'Dachrinne', dauerMin: '10' }], weggelassen: 9,
});
for (const z of ['•', '*', '–', '▪', '◦', '·']) gleich(`Aufzählung mit „${z}“`, titel(`Agenda\n${z} Eins\n${z} Zwei`), ['Eins', 'Zwei']);
gleich('Nummeriert, auch ohne Leerzeichen und mit Jahreszahl', titel('1. Budget Ausflug\n2.Orga\n3) 2031 planen\nTOP 4: Haus'), ['Budget Ausflug', 'Orga', '2031 planen', 'Haus']);
gleich('Mehrere Nachrichten kopiert (iPhone): Zeit und Absender weg', titel('[01.02.31, 15:16:03] Carla B.: 1. Budget\n2. Orga\n\u200e[01.02.31, 15:20:03] Jonas: • Dach'), ['Budget', 'Orga', 'Dach']);
gleich('… und Android', titel('01.02.31, 15:16 - Carla B.: - Budget\n01.02.31, 15:20 - Jonas: - Dach'), ['Budget', 'Dach']);
gleich('Datum und Uhrzeit am Zeilenanfang sind keine Nummern', titel('1. Mai-Feier\n2. Haus\n3. Mai 2031\n3. Mai • 19:00\n3.5.2031\n20.30 Uhr'), ['Mai-Feier', 'Haus']);
gleich('Ohne Aufzählung: jede Zeile außer Anrede, Überschrift, Link, Nummer und Gruß', titel('Hallo zusammen,\nAgenda:\nDachrinne\nKeller\nhttps://beispiel.de\n+49 30 23125 000\nViele Grüße'), ['Dachrinne', 'Keller']);
gleich('Fett, kursiv, durchgestrichen: ohne die Zeichen, die WhatsApp mitkopiert', titel('*Agenda:*\n- *Kasse* (10)\n- _Haus_ und ~Hof~\n- 5*3 Stühle\n* *_Dach_*'), ['Kasse', 'Haus und Hof', '5*3 Stühle', 'Dach']);
gleich('… auch ohne Aufzählung: die fette Überschrift ist kein Punkt', titel('*Agenda:*\n*Dachrinne*\nKeller'), ['Dachrinne', 'Keller']);
gleich('Doppelte nur einmal, geschützte Leerzeichen', titel('- Haus\n-\u00a0Haus\n- haus'), ['Haus']);
gleich('Nichts zu holen', topsAusNachricht(''), { punkte: [], weggelassen: 0 });

// ---- Hinaus: Nachricht für die Gruppe
const meet = { link: 'https://meet.google.com/abc-defg-hij', telefon: '+49 30 23125 000', pin: '123456789', weitere: 'https://tel.meet/abc-defg-hij?pin=1', wartet: false };
const sitzung = { id: 's9', titel: 'Große Sitzung', beginn: '2031-05-05T19:00', ort: 'Haus' };
const termin = { beginn: new Date(2031, 4, 5, 19, 0), ende: new Date(2031, 4, 5, 21, 0), ganztags: false, meet };
const tops = [{ titel: 'Dachrinne', beschreibung: 'Angebot über 999 €', ergebnis: 'vertagt' }, { titel: 'Keller' }];
const vorher = new Date(2031, 4, 1);
gleich('Nachricht: Termin, Agenda, Frage, Weg zur App, Einwahl', sitzungsNachricht({ sitzung, tops, termin, adresse: 'https://app.beispiel.de/#/sitzung/s9', jetzt: vorher }), `*Große Sitzung*
Montag, 5. Mai 2031 · 19:00–21:00 Uhr
Haus

Agenda bis jetzt:
- Dachrinne
- Keller

Sonst noch jemand was?
Punkte einreichen: https://app.beispiel.de/#/sitzung/s9

Google Meet: https://meet.google.com/abc-defg-hij
Oder telefonisch: +49 30 23125 000, PIN: 123 456 789#
Weitere Telefonnummern: https://tel.meet/abc-defg-hij?pin=1`);
const nachher = sitzungsNachricht({ sitzung, tops, termin, adresse: 'https://app.beispiel.de/', jetzt: new Date(2031, 4, 9) });
pruefe('Nach der Sitzung: keine Frage, keine Einwahl', !/Sonst noch|meet\.google/.test(nachher) && /^Agenda:$/m.test(nachher), nachher);
pruefe('Nie Beschreibung oder Ergebnis', !/999|vertagt/.test(sitzungsNachricht({ sitzung, tops, termin, jetzt: vorher }) + nachher));
pruefe('Ohne Punkte und ohne Termin', /noch offen/.test(sitzungsNachricht({ sitzung, jetzt: vorher })) && !/Google Meet/.test(sitzungsNachricht({ sitzung, jetzt: vorher })));
gleich('Eigene Nachricht wieder einfügen: dieselben Punkte', titel(sitzungsNachricht({ sitzung, tops, termin, adresse: 'https://app.beispiel.de/', jetzt: vorher })), ['Dachrinne', 'Keller']);
gleich('Ende nur, wenn der Termin zum Beginn passt', [zeitText(sitzung, termin), zeitText({ beginn: '2031-05-05T18:00' }, termin), zeitText(sitzung)], ['19:00–21:00 Uhr', '18:00 Uhr', '19:00 Uhr']);
gleich('Meet ohne Telefon: nur der Link', meetZeilen({ link: 'https://meet.google.com/x' }), ['Google Meet: https://meet.google.com/x']);
gleich('Link zu WhatsApp: ohne Nummer, Text kodiert', whatsappLink('A & B\n- C'), 'https://wa.me/?text=A%20%26%20B%0A-%20C');

// ---- Google Meet am Termin
{
  const { backend, nachbau, cfg } = erzeugeDemo();
  const kal = nachbau.daten.kalender[cfg.vorstandskalender];
  const felder = { titel: 'Große Sitzung', art: 'Vorstand', ort: 'online', beginn: '2031-05-05T19:00' };
  const mit = await backend.sitzungMitTagesordnung(felder, [{ titel: 'Dach' }], { meet: true });
  const t = await backend.sitzungsTerminLesen(mit.sitzung);
  gleich('Neue Sitzung mit Meet: Link, deutsche Nummer und PIN am Termin', [t.meet.link, t.meet.telefon, t.meet.pin, mit.meetFehler], ['https://meet.google.com/abc-defg-hij', '+49 30 23125 000', '123456789', false]);
  await backend.sitzungAendern(mit.sitzung, { titel: 'Umbenannt' });
  pruefe('Sitzung geändert: Meet bleibt am Termin', (await backend.sitzungsTerminLesen(mit.sitzung)).meet?.link && kal.items.at(-1).summary === 'Umbenannt');
  const ohne = await backend.sitzungMitTagesordnung(felder, []);
  gleich('Ohne Haken: kein Meet', (await backend.sitzungsTerminLesen(ohne.sitzung)).meet, null);
  const dazu = await backend.meetAnlegen(ohne.sitzung);
  pruefe('Nachträglich hinzugefügt', !!dazu.meet.link);
  const zahl = nachbau.anfragen.filter((a) => a.method === 'PATCH').length;
  await backend.meetAnlegen(ohne.sitzung);
  gleich('Schon eins da (auch von Hand angelegt): bleibt, keine Änderung', nachbau.anfragen.filter((a) => a.method === 'PATCH').length, zahl);
  kal.ohneMeet = true;
  const n = kal.items.length;
  const warn = console.warn;
  console.warn = () => {};
  const trotz = await backend.sitzungMitTagesordnung(felder, [], { meet: true });
  console.warn = warn;
  pruefe('Kalender lässt Meet nicht zu: Sitzung steht trotzdem, genau ein Termin', trotz.meetFehler && !!trotz.sitzung.id && kal.items.length === n + 1);
  gleich('Termin gelöscht: null statt Fehler', await backend.sitzungsTerminLesen({ kalenderId: 'gibt-es-nicht' }), null);
  gleich('Ohne Termin: null ohne Anfrage', await backend.sitzungsTerminLesen({ kalenderId: '' }), null);
  gleich('Nichts blockiert', nachbau.blockiert, []);
}
const ev = { id: 'x', start: { dateTime: '2031-05-05T17:00:00Z' }, end: { dateTime: '2031-05-05T19:00:00Z' } };
gleich('Google legt Meet noch an: wartet', terminAus({ ...ev, conferenceData: { createRequest: { status: { statusCode: 'pending' } } } }, 'vorstand').meet.wartet, true);
gleich('Nur der alte hangoutLink: Link ohne Telefon', terminAus({ ...ev, hangoutLink: 'https://meet.google.com/x' }, 'vorstand').meet, { link: 'https://meet.google.com/x', telefon: '', pin: '', weitere: '', wartet: false });

console.log(`WhatsApp und Meet: ${ok} bestanden, ${fehler} fehlgeschlagen`);
process.exit(fehler ? 1 : 0);
