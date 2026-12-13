# Entwicklung der Vorstands-App

Leitfaden zur Weiterentwicklung (auch mit KI). Die verbindlichen Kurzregeln stehen in [AGENTS.md](../AGENTS.md), die Begründungen in [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md).

## 1. Überblick

Progressive Web App ohne Build-Schritt: `index.html` lädt `js/boot.js` und `js/app.js` als ES-Module, gehostet auf GitHub Pages. Es gibt keinen eigenen Server; die App spricht direkt mit Google (Sheets, Calendar, Docs, Drive nur lesen, People). Angemeldet wird per OAuth im Browser.

```mermaid
flowchart LR
  subgraph Geraet["Gerät – PWA ohne Build"]
    V[Ansichten js/views] --> B[VorstandBackend]
    B --> T[Tabellen-Schicht]
    T --> A{{"anfrage(method, url, body)"}}
    B --> A
    A -->|Google| C["api() – client.js"]
    A -->|Demo, Tests| N["googleNachbau() – nachbau.js"]
    C --> W{Wächter}
    N --> W
  end
  W -->|lesen + schreiben| VD[(Vorstand-Daten)]
  W -->|lesen + schreiben| VK[Vorstandskalender]
  W -->|lesen + eigene Abschnitte| PD[Protokoll-Dokument]
  W -->|nur lesen| R["Adressverzeichnis · Finanzübersicht · Kalender der Verbindung · Ordner"]
  KB[(Kassenbücher AHV / HBV)] -.->|Finanzuebersicht.gs, täglich, nur Summen| R
  JA[Jahresabrechnung ohne Google-Kassenbuch] -.->|von Hand, einmal im Jahr: Blatt „Jahre“ V21| R
```

## 2. Aufbau

| Ort | Aufgabe |
|---|---|
| `index.html`, `js/boot.js` | Hülle, CSP, Schriftgröße und Darstellung vor dem ersten Zeichnen; Startmodule als `modulepreload` (erzeugt von `tools/update_sw.py`, V18) |
| `js/app.js` | Start, Anmeldung, Zugangsprüfung (V9), Demo, Navigation, `app.load()` mit Zwischenspeicher (Schlüssel der Vorstand-Daten je Aufbau, V13), `app.forget()`/`app.remember()` nach eigenen Änderungen; Service Worker anmelden (nach der ersten Anzeige) und Versionswechsel (V18) |
| `js/router.js` | Seiten: `#/` Cockpit, `#/aufgaben`, `#/sitzungen`, `#/sitzung/<id>`, `#/sitzung/<id>/protokoll`, `#/beschluesse` (Beschlussbuch), `#/termine`, `#/mitglieder` (Filter `?gruppe=…&status=…&auswahl=…&alter=…&aktiv=…&ahseit=…`), `#/finanzen`, `#/vermietungen`, `#/mehr`, `#/einstellungen`, `#/ueber`, `#/einrichtung` |
| `js/auth.js` | OAuth (Weiterleitung), Token, Scopes (V4) |
| `js/google/client.js` | `api()`: Token, Wiederholungen, Fehler; ruft vor jeder ändernden Anfrage den Wächter |
| `js/vorstand/` | fachlicher Kern ohne Oberfläche (unten) |
| `js/backend/backend.js` | `VorstandBackend`: alle Zugriffe, ein Backend für Google und Demo (V8) |
| `js/backend/demo.js` | erfundene Demo-Daten und `erzeugeDemo()` |
| `js/views/*.js` | Seiten; `cockpit.js` mit „Bund in Zahlen“ aus `bundgrafiken.js` (V20: drei Grafiken mit beschrifteten Achsen, erst geladen, wenn das Verzeichnis da ist); `diagramm.js`: Säulendiagramme aus HTML und CSS für Cockpit und Finanzen (V20, V21) – glatte Skala, eine oder zwei Reihen nebeneinander mit Legende, Bezugslinien und Marken, Antippen oder Zeigen zeigt den Wert, „Zahlen“ als Tabelle (Zahlen brechen nie um); `finanzen.js`: Kassen (aus dem Kassenbuch oder der letzten Jahresabrechnung), „Verlauf der Jahre“ je Verband (Einnahmen und Ausgaben, Guthaben und Darlehen; V21), Kategorien eines Jahres; gemeinsame Bausteine in `teile.js` (Laden, Formular-Fenster mit Rückfrage bei Eingaben, Aufgaben-Fenster, Schnelleingabe „Punkt einreichen“, Aufgaben-Zeilen, Fälligkeiten; Weg ins Protokoll-Dokument, Vorschau in der Demo, Meldungen dazu); `protokollfenster.js`: Protokoll in einem Fenster mit Entwurf und Konflikt-Abgleich (V15), Notizen im Protokoll-Dokument (V16); `beschluesse.js`: Beschlussbuch – Suche, Jahr, Ergebnis, Drucken; `mitglieder.js`: ohne Verstorbene (die erste Kachel nennt ihre Zahl), Zahlen (Kacheln wählen die Gruppe, „Sonstige“ für Status ohne Gruppe), runde Geburtstage, Jubiläen, Verzeichnis mit vorgefertigten Filtern als Chips (Gruppe, Status, Auswahl, aufklappbare Dekaden für Alter, aktiv und AH seit; in der Adresse; Zeilen mit „aktiv … · AH seit …“; Reihen behalten ihre Scrollposition; Hinweis an Admins zu Status ohne Gruppe) und Suche über alle Angaben; Antippen öffnet alle Angaben zu einer Person (`mitgliedFenster`, V19) |
| `js/ui.js`, `js/html.js`, `js/icons.js` | Oberfläche, sicheres HTML, Symbole |
| `js/lib/` | Datum, Text, Speicher (IndexedDB `fb-vorstand`, Schlüssel `fbv.*`; `cachedLoad` mit geteiltem Abruf, `invalidate` nach eigenen Änderungen), Schriftgröße, Darstellung, private Konfiguration |
| `sw.js` | Service Worker (V18): App-Dateien aus dem Speicher der Version (`fbv-<Version>`), Fehlendes bei Bedarf, neue Version erst auf Wunsch; auf `localhost` zuerst Netz. Dateiliste `CORE` von `tools/update_sw.py` (Abschnitt 3a) |
| `apps-script/Finanzuebersicht.gs` | läuft im Kassenbuch, schreibt Summen in die Finanzübersicht (V6) |

### Fachlicher Kern `js/vorstand/`

| Datei | Inhalt |
|---|---|
| `schema.js` | Datenmodell: Blätter, Spalten, Pflichtfelder, Wertelisten; `zeileZuDatensatz`, `datensatzZuZeile` |
| `waechter.js` | `assertWriteAllowed(method, url, body)`, `zieleSetzen(cfg)`, `zielePruefen(cfg)`, `inEinrichtung(fn)` |
| `tabelle.js` | `Tabelle`: `liste`, `mehrere` (ein `batchGet`), `anlegen`, `aendern`, `archivieren`, gebündelt `anlegenMehrere`/`aendernMehrere`, Verlauf je Aktion (`mitVerlauf`), `pruefen`; `KonfliktError` |
| `logik.js` | Datum, Fälligkeiten und Wiederholung, Sortierung, Sitzungen teilen, Beträge, Mitglieder zählen, runde Geburtstage, Bundesjubiläen, Geburtstag und Jahre im Bund einer Person (`geburtstagInfo`, `bundesjahre`, V19), Mitgliederliste mit vorgefertigten Filtern (`mitgliederFiltern`, `MITGLIEDER_AUSWAHL`, `MITGLIEDER_DEKADEN`, `gruppeVon`, `hauptort`, `mitgliedSuchtext`), Jahre aus Verzeichnis-Angaben (`jahrAus`, `aktivJahr`, `ahJahr`), Status vergleichen mit Abkürzungen (`statusSchluessel`), Status wie im Verzeichnis zählen (`statusWerte`), Verstorbene erkennen und ausblenden (`verstorben`, `markiert` für Spalten mit „x“, `ohneVerstorbene`); Tagesordnung aus Text, Standardpunkte, Vorschläge (V15); Beschreibung des Sitzungstermins (`sitzungsBeschreibung`, `tagesordnungZeilen`); Beschlussbuch (`beschlussbuch`: Sortierung, Filter, Zahlen je Filter) |
| `zimmer.js` | Zimmer (V12): Stand (belegt, frei, Gästezimmer, Auszug bald, Nachmieter), Kennzahlen, Warmmiete, Mieterwechsel; Übernahme der bisherigen Zimmerliste (`zimmerAusTabelle`, Daten ohne Jahr) |
| `finanzen.js` | Finanzübersicht lesen (`finanzenAusZeilen` mit den Blättern „Stand“, „Kategorien“ und „Jahre“, `kategorienVon`, `jahreVon`); `summenJahr` (Einnahmen und Ausgaben eines Jahres: aus „Jahre“, sonst aus den Kategorien), `kassen` (je Verband der Stand aus dem Kassenbuch, sonst die letzte Jahresabrechnung mit Stichtag 31.12. und Darlehen), `verlaufVon` (Jahre aufsteigend mit Ergebnis, Guthaben, Darlehen und Saldo; ohne „Jahre“ das Guthaben vom heutigen Stand zurückgerechnet, solange die Jahre lückenlos sind; V21) |
| `bund.js` | Bund in Zahlen (V20), rein: Rezeptionen je Jahr und Schnitt der zehn vollen Jahre (`nachwuchsJeJahr`, `eintrittsJahr`), Jahrzehnte und Durchschnittsalter, Gruppe der Alten Herren (`altersstruktur`, `ahGruppe`), erwartete Sterbefälle der nächsten zehn Jahre nach der Sterbetafel, ohne Geburtsjahr hochgerechnet (`keilbedarf`), Stand in zehn Jahren (`bundBilanz`), alles zusammen (`bundInZahlen`) |
| `sterbetafel.js` | Sterbetafel 2023/25 für Männer (Statistisches Bundesamt, GENESIS 12621-0001, Datenlizenz Deutschland – Namensnennung 2.0) als feste Daten: `STERBETAFEL` (`q`, `e` für 0–100), `sterbewahrscheinlichkeit`, `lebenserwartung` |
| `adressen.js` | Adressverzeichnis lesen (freie Spaltennamen, aus der Mitglieder-App); „aktiv“ und „AH seit“ (auch „Philistrierung“) und die Markierung „verstorben“ (auch „†“, „Todestag“, „Sterbedatum“; Spalten ohne Überschrift nie) als eigene Felder; Geburtsdatum auch als „Gebdatum“, „Geb.-Datum“, „geboren am“ oder mit Zusatz (`muster`), Rezeption auch als „Rezdatum“, „Mitglied seit“; Daten mit Schrägstrichen in der Reihenfolge der Spalte (`monatZuerst`), zweistelliges Geburtsjahr in der Vergangenheit (`geburtsdatum`); alle übrigen Spalten mit ihrer Überschrift in `weitere`, Bank- und Beitragsspalten nie (`gesperrteSpalte`, V19) |
| `protokolldok.js` | Protokoll-Dokument (V16), rein: Texte der Bereiche (`kopfText`, `tagesordnungText`, `anwesendText`, `ergebnisseText`), Anfragen für einen neuen Abschnitt (`abschnittAnfragen`) und zum Neufüllen (`ersetzenAnfragen`), Prüfung vor dem Überschreiben (`bereichePruefen`), Reparatur danach (`bereicheReparieren`, `grenzenReparieren`), Auswertung von `documents.get` (`bereicheVon`, `textIn`, `dokAbsaetze`, `abschnittLink`) |
| `nachbau.js` | `googleNachbau(daten, { waechter, bereichNachErsetzen, grenzen })`: Nachbau der genutzten Google-APIs im Speicher; `dokumentAus`, `dokumentAlsGoogle`, `dokumentAendern` auch einzeln (die Demo füllt damit ihr Dokument) |

## 3. Start und Zugang

1. `config.js` (öffentlich) wird mit den Standardwerten aus `js/config.js` zusammengeführt; eine lokale Überschreibung aus der Einrichtung (`fbv.configOverride`) gilt nur auf diesem Gerät. Leere Werte – Text wie Liste – überschreiben dabei nichts (V14).
2. Ohne Anmeldung: Anmeldeseite, auf Wunsch Demo.
3. Nach der Anmeldung: Konto der Domain? → `config_vorstand.json` lesen (`loadPrivateConfig`). 403/404 → „Kein Zugang“, abmelden, Zwischenspeicher löschen. Ungültige Werte → „App-Einstellungen fehlerhaft“. Stammt die Drive-ID nur aus der lokalen Überschreibung, bietet die Anmeldeseite „Drive-ID entfernen“ an (`privateConfigIdVergessen`, V14).
4. Eingerichtet (`vorstandDaten` und `vorstandskalender` gesetzt)? → `zieleSetzen(config)` legt die Schreibziele für den Wächter fest (dazu `protokollDoc`, falls eingetragen); Nur-lesen-Ressourcen als Ziel → Abbruch. Nicht eingerichtet → nur Einrichtung und Mehr.
5. `VorstandBackend` mit `anfrage = api()`; in der Demo mit dem Nachbau (`app.nachbau`).

Admins: `admins` in der privaten Konfiguration. Ohne `privateConfigId` und ohne Admin-Liste ist jedes Konto der Domain Admin – nur für die Ersteinrichtung (V9). Ämter (`rollen`: E-Mail → Amt) erscheinen im Cockpit und bei Personen.

`config_vorstand.json` liest die App mit zwei gleichzeitigen Anfragen (Angaben und Inhalt, V18); verwendet wird der Inhalt erst nach der Prüfung der Angaben (`dateiartPruefen`), deren Meldung vorgeht.

## 3a. Service Worker und Laden (V18)

- **Speicher je Version:** Beim Installieren legt `sw.js` alle Dateien aus `CORE` in `fbv-<Version>` – mit `cache.addAll` (alles oder nichts) und `cache: 'no-cache'` (beim Server nachgefragt; GitHub Pages erlaubt sonst 10 Minuten ungeprüftes Wiederverwenden, und eine Datei der Vorversion rutschte in den neuen Speicher). Beim Aktivieren verschwinden ältere `fbv-…`-Speicher.
- **Abrufe:** Aufruf der App (`./`, `./index.html`, auch mit `#/…` oder `?nosw`) → gespeicherte `index.html`; eigene Dateien aus dem Speicher; Fehlendes vom Server, danach gespeichert (nur erfolgreiche Antworten). Andere Seiten im Bereich (etwa eine PDF) kommen vom Server und ersetzen offline nie die App. Google und fremde Adressen, Schreibanfragen: unberührt.
- **Neue Version:** Der Browser prüft `sw.js` bei jedem Start, die App zusätzlich stündlich. Die neue Version installiert sich im Hintergrund und wartet (`skipWaiting` nur auf die Nachricht `'skipWaiting'`). Die App zeigt „Neue Version der App verfügbar – Neu laden“. Wartet beim Start schon eine, bittet sie den Service Worker per `skipWaitingWennAllein` um den Wechsel – er übernimmt nur, wenn kein anderes Fenster der App offen ist (`clients.matchAll` mit `includeUncontrolled`), sonst bleibt es beim Hinweis; höchstens ein Versuch je Minute (`sessionStorage`); nach einer Pause von über fünf Minuten ohne offenen Dialog wechselt sie von selbst (`watchVisibility`); hat ein anderes Fenster gewechselt, bietet sie das Neuladen an. Beim allerersten Besuch übernimmt der Service Worker still.
- **Auf dem eigenen Rechner** (`localhost`, `127.0.0.1`) zuerst das Netz, sofort übernehmen, Vorab-Speicher ohne Abbruch bei fehlenden Dateien – Änderungen sind sofort zu sehen. Der Klicktest prüft deshalb zusätzlich eine Kopie wie veröffentlicht (`versionswechsel`).
- **`tools/update_sw.py`** erzeugt `CORE` (ohne App-Symbole, großes Wappen und `wappen-klein.png` – die kommen bei Bedarf) und in `index.html` zwischen `<!-- Startmodule vorab laden … -->` und `<!-- /Startmodule -->` je ein `<link rel="modulepreload">` für jedes Modul, das `js/app.js` statisch lädt (hinter dem Startbild, damit die erste Anzeige nicht wartet). `--version` setzt die Version; das macht `pages.yml` bei jeder Veröffentlichung, die Listen entstehen dabei neu.
- **Erst bei Bedarf geladen:** Ansichten über den Router; das Cockpit lädt `sitzungen.js` erst für „Sitzung planen“, die Sitzungsseite `protokollfenster.js` erst beim Öffnen des Protokolls. Den Service Worker meldet die App erst nach der ersten Anzeige an, damit er beim ersten Besuch der Seite nicht die Leitung wegnimmt.

## 4. Datenmodell (Tabelle „Vorstand-Daten“)

Jedes Blatt beginnt mit den Verwaltungsspalten `id`, `erstellt`, `erstelltVon`, `geaendert`, `geaendertVon`, `archiviert`; Zeile 1 enthält die Spaltennamen. Verbindlich ist `js/vorstand/schema.js`.

| Blatt | Fachliche Spalten | Pflicht | Feste Werte |
|---|---|---|---|
| **Aufgaben** | titel, beschreibung, verantwortlich (E-Mail), bereich, faellig, status, prioritaet, sitzungId, topId | titel | status: offen / in Arbeit / erledigt · prioritaet: niedrig / normal / hoch · bereich: Aktivitas / AHV / HBV / Haus / Allgemein |
| **Sitzungen** | titel, art, beginn, ort, kalenderId, protokollId, status, anwesend | titel, beginn | art: Vorstand / AHV / HBV / Konvent · status: geplant / eingeladen / durchgeführt / protokolliert |
| **Tagesordnung** | sitzungId, nr, titel, eingereichtVon, dauerMin, beschreibung, notizen, ergebnis | sitzungId, titel | – |
| **Beschluesse** | sitzungId, topId, text, ja, nein, enthaltung, angenommen | sitzungId, text | – |
| **Zimmer** | zimmer, lage, flaeche, art, bewohntVon, mietbeginn, mietende, miete, nebenkosten, internet, kaution, folgemieter, folgeAb, vertragId, anmerkungen | zimmer | art: Mietzimmer / Gästezimmer |
| **Fristen** | titel, bereich, faellig, wiederholung, verantwortlich, kalenderId, erledigtAm | titel, faellig | wiederholung: keine / monatlich / vierteljährlich / halbjährlich / jährlich |
| **Verlauf** | wann, wer, blatt, datensatz, aktion, vorher, nachher (ohne Verwaltungsspalten) | – | nur anhängen |

Datumswerte stehen als `JJJJ-MM-TT`, Zeitpunkte als `JJJJ-MM-TTTHH:MM`, Beträge als Zahl. `anwesend` ist eine kommagetrennte Liste (E-Mail-Adressen des Vorstands, dazu frei eingetragene Gäste), `vertragId` die Drive-ID einer Datei im Ordner „Verträge“.

**Ein Feld ergänzen:** Spalte in `schema.js` **hinten** anfügen; in vorhandenen Tabellen ergänzt ein Admin die Kopfzeile in der Einrichtung mit „Tabelle ergänzen“ (V13); Demo-Daten, Formular und Tests nachziehen, hier dokumentieren. Spalten rechts neben dem Schema ignoriert die App.

## 5. Tabellen-Schicht

`new Tabelle({ anfrage, tabellenId, wer, jetzt, id })`:
- `liste(blatt)` / `mehrere(blaetter)` lesen ab Zeile 2 (archivierte nur mit `{ mitArchiv: true }`) und vergleichen die Kopfzeile mit dem Schema. Fehlt bei `mehrere` ein Blatt, kommen die übrigen trotzdem; das fehlende ist leer und steht in `_fehlend` (V13). Mit `kopfAuch` liest `mehrere` von weiteren Blättern nur die Kopfzeile – das Backend so für „Verlauf“, damit ein fehlender Verlauf schon beim Laden auffällt.
- `anlegen` und `aendern` prüfen vor dem Schreiben auch die Kopfzeile von „Verlauf“: Fehlt er, wird nichts geschrieben – sonst stünde die Zeile schon da und ein zweiter Versuch legte sie doppelt an.
- `anlegen(blatt, daten)` prüft Pflichtfelder und Wertelisten, hängt die Zeile an (`INSERT_ROWS`, `RAW`) und schreibt „Verlauf“.
- `aendern(blatt, id, felder, { stand, zeile })` liest die Zeile frisch (zuerst am Hinweis `zeile`, sonst per `id`-Suche), vergleicht `geaendert` mit `stand` (sonst `KonfliktError`, `code: 'konflikt'`), schreibt genau diese eine Zeile und im Verlauf nur die geänderten Felder.
- `archivieren(blatt, id, { stand })` setzt `archiviert`.
- `anlegenMehrere(blatt, liste)` prüft alle Einträge, bevor etwas geschrieben wird, hängt sie mit einer Anfrage an und schreibt den Verlauf mit einer zweiten (V15).
- **Ein Verlauf je Aktion (V18):** Alle schreibenden Methoden nehmen `{ verlauf }` – eine Liste, in der die Einträge (mit eigenem Zeitpunkt) gesammelt statt gleich angehängt werden. `mitVerlauf(async (verlauf) => …)` prüft die Kopfzeile von „Verlauf“, reicht die Liste weiter und hängt am Ende alles mit einer Anfrage an – auch wenn ein Schritt scheitert (dann für das bis dahin Geschriebene; gemeldet wird der Fehler des Schritts). Scheitert nur dieses Anhängen (`verlaufNachtragen`), gilt das Speichern mit einer Warnung in der Konsole: Die Daten stehen, ein zweiter Versuch legte sonst alles doppelt an.
- `anlegen(blatt, daten, { id })` nimmt eine vorab vergebene Kennung (`neueId()`); `pruefen(blatt, liste)` prüft Pflichtfelder und Wertelisten wie `anlegen`, ohne eine Anfrage – für Abläufe, die sonst etwas zurücknehmen müssten.
- `aendernMehrere([{ blatt, id, felder, stand, zeile, archivieren }])` ändert oder archiviert auch über Blätter hinweg: alle Zeilen mit einer Anfrage frisch lesen (`values:batchGet`, Hinweis `zeile`, sonst `id`-Suche), alle Stände vorher prüfen – weicht einer ab, wird nichts geschrieben und der `KonfliktError` nennt in `konflikte` alle betroffenen Einträge mit ihrem aktuellen Stand –, dann eine Anfrage für alle Zeilen (`values:batchUpdate`) und eine für den Verlauf (V15).
- Lange Texte werden auf 20 000 Zeichen je Zelle begrenzt.

## 6. Wächter

Erlaubt ist nur, was hier steht (`js/vorstand/waechter.js`); alles andere wirft `WriteBlockedError` (`code: 'write_blocked'`), bevor die Anfrage das Gerät verlässt:

1. **„Vorstand-Daten“** (`spreadsheets/<vorstandDaten>`): `values:append` mit `valueInputOption=RAW` und `insertDataOption=INSERT_ROWS` in ein Blatt des Schemas; `PUT values/'Blatt'!A<n>:<Spalte><n>` mit `RAW` für genau eine ganze Zeile ab Zeile 2 (nicht „Verlauf“); `values:batchUpdate` nur aus solchen Zeilen. Kein `:clear`, kein `batchClear`, kein `spreadsheets:batchUpdate`.
2. **Einrichtung** nur innerhalb von `inEinrichtung()`: eine neue Tabelle (`POST /v4/spreadsheets`, V10); mit `{ tabelle }` in genau dieser Tabelle fehlende Schema-Blätter (`spreadsheets:batchUpdate` nur mit `addSheet`) und Zeile 1 eines Schema-Blatts mit genau den Spaltennamen des Schemas (RAW) (V13).
3. **Vorstandskalender** (`calendars/<vorstandskalender>/events…`): `POST`, `PATCH`, `PUT`, `DELETE` auf Termine; kein Verschieben (`move`), keine Kalender, keine Freigaben (`acl`).
4. **Eigene Zu-/Absage:** `PATCH calendars/primary/events/<id>` nur mit `attendees`.
5. **Protokoll-Dokument** (`documents/<protokollDoc>:batchUpdate`, V16): Body nur `requests` und `writeControl.requiredRevisionId`; je Anfrage genau eine dieser Arten mit genau diesen Feldern: `insertText` (`text`, `location.index` ≥ 1, kein `segmentId`), `updateParagraphStyle` (`namedStyleType` NORMAL_TEXT, HEADING_2 oder HEADING_3), `updateTextStyle` (nur `bold`, `italic`, `underline`, `strikethrough`), `deleteParagraphBullets`, `createNamedRange`, `deleteNamedRange` (nach Namen) und `replaceNamedRangeContent` (nach Namen) – Namen nur `fbv:<id>:<teil>`; ein Bereich, der in derselben Anfrage angelegt wird, darf dort nicht ersetzt werden. Kein Löschen von Text, keine Bilder, Tabellen, Links, Listen, Kopf- oder Fußzeilen, kein anderes Dokument. In der Einrichtung: `POST /v1/documents` nur mit `title`.
6. **Drive:** nichts.

Getestet in `tests/vorstand-waechter.test.mjs` (jede Regel erlaubt und gesperrt).

## 7. Backend-Schnittstelle

`new VorstandBackend({ anfrage, cfg, user, modus })` – für die Ansichten die einzige Schnittstelle:

| Methode | Zweck |
|---|---|
| `daten()` | alle Blätter von „Vorstand-Daten“ mit einer Anfrage |
| `liste`, `anlegen`, `aendern`, `archivieren`, `anlegenMehrere`, `aendernMehrere` | Datensätze (über die Tabellen-Schicht), auch gebündelt (V15) |
| `termine({ von, bis, verbindung })` | Termine aus Vorstandskalender und (nur lesen) Kalender der Verbindung, mit Quelle |
| `terminAnlegen`, `terminAendern`, `terminLoeschen` | Termine im Vorstandskalender |
| `sitzungAnlegen`, `sitzungAendern`, `sitzungArchivieren` | Sitzung in Tabelle und Kalender zugleich (V11) |
| `sitzungMitTagesordnung(felder, tops)` | neue Sitzung samt Tagesordnung aus einem Fenster (V15): alles vorab prüfen (`pruefen`), Kennung vorab, Termin gleich mit Tagesordnung und Weg zur Sitzung (`sitzungsTermin`), dann Zeile und Punkte gleichzeitig; scheitert eins, verschwinden das andere und der Termin wieder. Danach der Abschnitt im Protokoll-Dokument (`dokFehler`, wenn er scheitert – die Sitzung bleibt) und der Weg dorthin im Termin; Verlauf mit einer Anfrage (V18) |
| `protokollSpeichern(sitzung, plan, { nachSchritt, personen })` | Protokoll aus einem Fenster: erst alle Änderungen gebündelt (auch Anwesenheit und Stand, Konflikte vorab), dann neue Punkte, danach Beschlüsse und Aufgaben gleichzeitig; `nachSchritt` meldet das Geschriebene, damit ein zweiter Versuch nichts doppelt anlegt (V15). Danach – gleichzeitig mit dem Verlauf – frischer Stand und Dokument, dann Termin und Abschnitt im Protokoll-Dokument gleichzeitig; scheitert der Abschnitt, steht der Fehler in `dokFehler` (V16). Den frischen Stand gibt es in `daten` zurück – die Seite zeigt ihn ohne erneutes Laden (`nachAenderung(app, text, { daten })`, V18) |
| `dokument()`, `dokumentAendern(requests, revisionId)` | Protokoll-Dokument lesen (nur die nötigen Felder) und auf dem gelesenen Stand ändern (V16); `dokumentVorab()` fragt es schon an, während anderes läuft (V18) |
| `protokollAbschnittAnlegen(sitzung, tops)` | Abschnitt unten anhängen (einmal je Sitzung), Bereiche davor prüfen, Link in `protokollId` |
| `protokollAbschnittAktualisieren(sitzung, daten, { teile, anlegen, dok })` | Bereiche prüfen (`bereichePruefen`), neu füllen, nachkontrollieren, Link prüfen; Fremdes mittendrin → Fehler `dokFremd` nach allem anderen; `dok`: schon angefragtes Dokument |
| `tagesordnungNachziehen(sitzungId)` | nach Änderungen an der Tagesordnung den Kalendertermin nachziehen und – wenn es den Abschnitt gibt – die Tagesordnung im Protokoll-Dokument (beides gleichzeitig) |
| `terminBeschreibung(sitzung, tagesordnung)` | Beschreibung des Sitzungstermins: Tagesordnung, Link zur Sitzung (`appUrl` aus dem Konstruktor) und zum Abschnitt im Protokoll-Dokument (V11) |
| `fristAnlegen(d, { kalender })`, `fristAendern`, `fristErledigt`, `fristArchivieren` | Fristen, auf Wunsch als ganztägiger Termin; wiederkehrende rücken weiter |
| `mitglieder()` | Personen aus dem Adressverzeichnis mit allen Angaben außer Bank- und Beitragsdaten (`null`, wenn keines eingetragen ist); liest das eingetragene Blatt oder „Adressen“ direkt und schlägt die Blätter nur nach, wenn es das nicht gibt (V18) |
| `finanzen()` | Finanzübersicht (`null` ohne Eintrag): alle drei Blätter mit einer Anfrage; fehlt eines (ältere Übersicht ohne „Jahre“, Verband nur mit Jahresabrechnung), liest es die Blattnamen und dann nur die vorhandenen Blätter (V21) |
| `zimmerQuelle(id, blatt)`, `zimmerUebernehmen(liste)` | bisherige Zimmerliste lesen (nur lesen, Datumswerte als Seriennummer; ohne Blattangabe das erste Blatt mit einer Spalte „Zimmer“; „Vorstand-Daten“ selbst wird abgelehnt) und einmal übernehmen; vorhandene Zimmer werden übersprungen (V12) |
| `dateien(art)` | Dateien im Ordner `protokolle` oder `vertraege` (nur lesen) |
| `verzeichnis()`, `personen()` | Workspace-Verzeichnis; der Vorstand mit Namen, Fotos und Ämtern |

## 8. Google-Nachbau

`googleNachbau({ tabellen, kalender, dateien, personen, dokumente }, { waechter, bereichNachErsetzen, grenzen })` liefert `{ anfrage, blockiert, anfragen, daten }`. Nachgebaut ist genau das, was das Backend nutzt: Sheets (`values` lesen, `append`, `PUT`, `batchGet`, `batchUpdate`, Metadaten, neue Tabelle), Calendar (Liste, anlegen, lesen, `PATCH`, `PUT`, löschen), Drive (Liste, Metadaten), Docs (`documents.get` mit Absätzen, Überschriften-Kennungen und benannten Bereichen, `documents.batchUpdate` mit `requiredRevisionId` und „alles oder nichts“, neues Dokument) und das People-Verzeichnis. Wo Google sein Verhalten nicht beschreibt, lässt es sich wählen: ob ein benannter Bereich nach `replaceNamedRangeContent` bleibt (`bereichNachErsetzen: 'behalten' | 'weg'`) und ob Text genau an seinem Rand dazugehört (`grenzen: 'aussen' | 'innen'`); die Tests prüfen alle vier Spielarten. Jede ändernde Anfrage geht zuerst durch den übergebenen Wächter; Verstöße landen in `blockiert` und werfen wie in echt. Unbekannte Adressen werfen ebenfalls – so fällt auf, wenn das Backend etwas Neues braucht.

## 9. Konfiguration

| Datei | Schlüssel |
|---|---|
| `config.js` (öffentlich, im Repository) | `appName`, `googleClientId`, `workspaceDomain`, `privateConfigId`, `demoErlaubt` |
| `config_vorstand.json` (privat, in der Ablage „Vorstand“) | `admins`, `rollen`, `vorstandGruppe`, `appUrl`, `vorstandDaten`, `vorstandskalender`, `protokollDoc` (V16, freiwillig), `verbindungskalender`, `adressverzeichnis`, `adressenBlatt`, `finanzuebersicht`, `finanzen.{ahv,hbv}.kassenbuch`, `ordner.{protokolle,vertraege}`, `statusGruppen` (Status wie im Adressverzeichnis; AH, aB, iaB, EM, VG und Fuchs erkennt die App auch so) |

Vorlage: `config_vorstand.beispiel.json`. Geprüft wird die private Konfiguration in `js/lib/konfiguration.js` (`RULES`); sie wird nur als JSON gelesen. Die Einrichtung lädt sie nur herunter, wenn sie die Prüfung besteht, und liest eine neue Drive-ID vor „Auf diesem Gerät übernehmen“ probehalber (`privateConfigTesten`, auch als Zeile in „Verbindung prüfen“; V14).

## 10. Finanzübersicht

Tabelle „Finanzübersicht“ in der Ablage, gefüllt von `apps-script/Finanzuebersicht.gs` (eine Kopie je Kassenbuch in Google Tabellen, V6) und – für einen Verband ohne solches Kassenbuch – einmal im Jahr von Hand aus der Jahresabrechnung (V21):

| Blatt | Spalten | Wer schreibt |
|---|---|---|
| **Stand** | verband (AHV/HBV), stand (Datum), kontostand, einnahmenJahr, ausgabenJahr, offeneBeitraege (Anzahl), offenerBetrag | Skript, täglich |
| **Kategorien** | verband, jahr, kategorie, einnahmen, ausgaben | Skript (laufendes und Vorjahre) oder von Hand aus der Jahresabrechnung |
| **Jahre** (freiwillig) | verband, jahr, kontostand (alle Konten und Kasse am 31.12.), darlehen (Restschuld am 31.12.), einnahmen, ausgaben | von Hand aus der Jahresabrechnung; das Skript fasst es nicht an |

Das Skript liest Datum, Betrag (eine Spalte mit Vorzeichen oder zwei Spalten Einnahme/Ausgabe) und Kategorie über die Spaltennamen in `EINSTELLUNGEN`, dazu optional einen Beitragsabgleich (nur Anzahl und Summe offener Beträge). Es ersetzt nur die Zeilen seines Verbands.

Kopfzeilen dürfen beliebig geschrieben sein („Kontostand“, „kontostand“); leere Zellen bleiben leer, „0“ ist null Euro. In „Jahre“ dürfen Einnahmen und Ausgaben leer bleiben – dann zählen die Kategorien des Jahres. Umbuchungen zwischen den Kassen des Verbands, die die Jahresabrechnung nicht in ihre Summe der Einnahmen zählt, gehören auch nicht in die Kategorien. Ein Verband ohne Zeile in „Stand“ erscheint mit seiner letzten Jahresabrechnung („Stand 31.12.JJJJ · Jahresabrechnung“, Darlehen statt offener Beiträge). Für den „Verlauf der Jahre“ braucht es mindestens zwei Jahre.

## 11. Tests

| Befehl | Prüft | Stand |
|---|---|---|
| `node tests/vorstand-waechter.test.mjs` | jede Wächter-Regel erlaubt und gesperrt, Konfigurationsprüfung, Einrichtung (neue Tabelle, Blatt und Kopfzeile ergänzen, leeres Protokoll-Dokument), Protokoll-Dokument (eigene Bereiche, kein Löschen, kein Einfangen fremden Texts, nur erlaubte Formate) | 106 |
| `node tests/vorstand-protokolldok.test.mjs` | Protokoll-Dokument (V16) gegen den Nachbau, in allen vier Spielarten von Google: Texte, neuer Abschnitt mit Leerzeile, Bereiche decken genau ihren Text ab, zweimal ersetzen (mehr und weniger Punkte), Notizen bleiben, veraltete Revision; leeres Dokument mit Erklärung; durch das Backend: Abschnitt ohne Leerzeile davor, Menschen schreiben am Rand und mittendrin, zerteilter Bereich, gelöschte Überschrift (kein zweiter Abschnitt), frühere Dokumente, abgelehnte Feldauswahl, gerade besetztes Dokument (Pause, neuer Versuch) | 124 |
| `node tests/vorstand-tabelle.test.mjs` | Tabellen-Schicht gegen den Nachbau: anlegen, ändern, Konflikt, Archiv, Verlauf, Formeln bleiben Text, Kopfzeile, fehlendes Blatt (Lesen läuft weiter, Schreiben meldet es klar), fehlender „Verlauf“ (beim Laden genannt, nichts halb gespeichert – auch nicht beim Sammel-Schreiben), Sortieren in Google, Nur-lesen-Tabelle unverändert; mehrere auf einmal (zwei Anfragen, ungültig → nichts geschrieben, über Blätter hinweg, falscher Zeilenhinweis, Konflikt nennt genau die geänderten Einträge); ein Verlauf je Aktion (eine Anfrage, Reihenfolge, eigene Zeitpunkte, scheiternder Schritt), vorab vergebene Kennung, Prüfen ohne Anfrage; 0 Verstöße | 62 |
| `node tests/vorstand-logik.test.mjs` | Datum, Fälligkeiten, Wiederholungen, Sortierung, Beträge, Zählungen, Geburtstage, Jubiläen, Finanzübersicht und Adressverzeichnis lesen; Tagesordnung aus Text, Standardpunkte, offene Punkte der letzten Sitzung, Vorschlag für die nächste Sitzung, Ergebnis aus den Stimmen; Beschreibung des Sitzungstermins; Beschlussbuch (Reihenfolge, gelöschte Sitzungen, Suche mit Umlauten, Jahr, Ergebnis, Zahlen an den Filtern); alle Angaben je Person (weitere Spalten mit Überschrift, Häkchen als „ja“, Bank- und Beitragsspalten nie), Geburtstag mit Alter (heute, vorbei, ohne Jahr), Jahre im Bund; vorgefertigte Filter (Gruppe aus dem Status, Hauptort, Zahlen an den Chips, Status in der Gruppe, Geburtstag und Jubiläum sortiert, kombiniert mit der Suche, Unbekanntes aus der Adresse gilt als „alle“); echte Verzeichnisse: Abkürzungen (AH, A.H., aB, iaB, EM, VG, Fuchs), „Sonstige“ mit den Status wie geschrieben, leere Gruppen ausgeblendet, Verstorbene (Status oder Todestag) ohne Geburtstage und Jubiläen; Jahre aus Jahreszahl, Datum, Zeitraum, Semester („WS 76/77“), Spalten „aktiv“ und „AH seit“, aktiv aus der Rezeption, Dekaden mit Zahlen, kombiniert und aus der Adresse geprüft, Jubiläum aus „aktiv“; Spalte „verstorben“ (zählt mit „x“, „ja“, Häkchen, Datum – nicht leer, „nein“, „0“, „-“, leeres Häkchen; auch „†“, „Sterbedatum“; Spalte ohne Überschrift nie), Verstorbene ausblenden (Kacheln und „Sonstige“ danach ohne sie); Geburtsdatum unter „Gebdatum“ und anderen Überschriften (nicht „Geburtsort“), Schrägstriche mit Monat oder Tag vorn je Spalte, zweistelliges Geburtsjahr, ungültiges Datum leer, Rezeption unter anderen Überschriften, Jahr aus Daten mit Schrägstrichen; Euro ohne „-0“; Finanzübersicht mit „Jahre“ (V21): leere Zellen, Summen eines Jahres aus „Jahre“ oder den Kategorien, Kassen (Reihenfolge, Kassenbuch vor Jahresabrechnung, Stichtag 31.12., Darlehen), Verlauf aus der Jahresabrechnung (Ergebnis, Guthaben, Darlehen, Saldo) und aus dem Kassenbuch zurückgerechnet (laufendes Jahr, Lücke beendet das Rechnen, Jahre nach heute zählen nicht) | 143 |
| `node tests/vorstand-bund.test.mjs` | Bund in Zahlen (V20): Sterbetafel vollständig, Eckwerte wie veröffentlicht (78,82 und 17,97), Lebenserwartung aus den Sterbewahrscheinlichkeiten nachgerechnet, Randwerte; Rezeptionen je Jahr (Rezeption, sonst „aktiv“; laufendes Jahr, Schnitt der zehn vollen Jahre); Jahrzehnte, Durchschnittsalter, Gruppe der Alten Herren auch abgekürzt, Geburtstag ohne Jahr; Keilbedarf mit gleichmäßiger Tafel nachgerechnet, Hochrechnung ohne Geburtsjahr, mit der echten Tafel; Bilanz; Demo ohne Verstorbene | 31 |
| `node tests/vorstand-zimmer.test.mjs` | Zimmer: Stand, Kennzahlen, Warmmiete, Mieterwechsel; Übernahme mit den Spaltennamen der echten Liste (erfundene Werte): „FREI“, Gästezimmer, Seriennummern, Daten ohne Jahr, abweichende Warmmiete, unbekannte Spalten, Doppeltes | 42 |
| `node tests/vorstand-backend.test.mjs` | Backend gegen den Nachbau: alle Blätter mit einer Anfrage, beide Kalender, Sitzung und Frist mit Termin (wandert mit, wird mit gelöscht, Rücknahme bei Fehler), wiederkehrende Fristen, ganztägig ↔ Uhrzeit, Mitglieder, Finanzen, Verträge; Zimmer übernehmen (nur lesen, nichts doppelt, richtiges Blatt gefunden, „Vorstand-Daten“ abgelehnt, klare Meldungen); kein Weg am Wächter vorbei; Prüfung der privaten Konfiguration, Probelesen vor dem Übernehmen (nicht lesbar, Ordner, Papierkorb, ungültig, eigenes Drive), lokale Werte zusammenführen; Sitzung samt Tagesordnung (mit Rücknahme), Protokoll in Schritten, Konflikt; Protokoll-Dokument: Abschnitt beim Anlegen, Ergebnisse nach dem Protokoll, Notiz bleibt bei neuer Uhrzeit, nichts doppelt, Tagesordnung zieht nach, fehlendes Dokument; `protokollDoc` in der Konfiguration; Kalendertermin mit Tagesordnung und Links (neue Sitzung, Punkt nachgereicht, Punkt aus dem Protokoll); weniger Wege übers Netz (V18): Termin gleich vollständig, Verlauf je Aktion mit einer Anfrage, Gleichzeitiges, Rücknahme bei Funkloch in beide Richtungen, Ungültiges ohne eine Anfrage, scheiternder Verlauf am Ende, Adressverzeichnis direkt und mit Nachschlagen; Mitglieder mit allen Angaben und weiteren Spalten (V19), Verstorbene im Verzeichnis (Spalte „verstorben“ und Status); Finanzübersicht (V21): AHV aus dem Kassenbuch, HBV aus den Jahresabrechnungen, alle drei Blätter mit einer Anfrage, ohne „Jahre“ nur die vorhandenen Blätter, nur „Jahre“, gar kein Blatt → klare Meldung | 122 |
| `node tests/service-worker.test.mjs` | `sw.js` in einer nachgebauten Umgebung (V18): Dateiliste und Startmodule passen zu den Dateien, Installieren alles oder nichts und beim Server nachgefragt, kein Wechsel ohne Wunsch (beim Start nur, wenn kein anderes Fenster offen ist), alte Versionen weg, App aus dem Speicher ohne Netz, Fehlendes nachladen, Funkloch, fremde Seiten und Google unberührt, Entwicklungsmodus | 43 |
| `node tests/zwischenspeicher.test.mjs` | `cachedLoad`: gleichzeitige Aufrufe teilen einen Abruf; nach `invalidate` eigener Abruf, der ältere überschreibt den neuen Stand nicht | 6 |
| `node tests/finanzuebersicht.test.mjs` | `Finanzuebersicht.gs` mit nachgebauten Tabellen: Summen, keine Namen, anderer Verband bleibt, zweiter Lauf verdoppelt nichts | 8 |
| `python3 tests/klicktest.py` | die ganze App im Browser (Handy, Tablet, Computer, „Sehr groß“): Seiten, Abläufe (Aufgaben – mehrere in einem Fenster, Enter springt weiter –, Sitzung samt Tagesordnung in einem Fenster mit Vorschlägen und Standardpunkten, Punkt einreichen auf der Sitzungsseite und im Cockpit, Protokoll-Fenster mit Fokus, Ergebnis, Beschluss aus den Stimmen, Aufgabe, weiterem Punkt und Anwesenheit, Entwurf wiederherstellen und verwerfen, Rückfrage vor dem Verwerfen von Eingaben, Protokoll-Dokument in der Vorschau – neuer Abschnitt, nach dem Speichern gefüllt, Abschnitt nachträglich –, Tagesordnung im Kalendertermin, Druckansicht, Beschlussbuch (Suche, Ergebnis-Filter, zurücksetzen), Frist, Termin, Zimmer anlegen, Nachmieter zieht ein, Filter, Übernahme samt zweitem Lauf und abgelehnter „Vorstand-Daten“; „Zimmer“ und „Verlauf“ fehlen → Hinweis → Einrichtung ergänzt → Speichern geht wieder), alter Zwischenspeicher wird verworfen, kein seitlicher Überstand – auch in den großen Fenstern bei 375 px und „Sehr groß“ –, 0 blockierte Anfragen; Hinweis zum Zugangsschlüssel in der Einrichtung; mit vorgetäuschter Google-Sitzung (Antworten von Playwright): falsche Drive-ID → „Drive-ID entfernen“, Probe vor dem Übernehmen (auch Ordner und Papierkorb), `config_vorstand.json` nur vollständig, leere Admins auf dem Gerät; Einrichtung prüft und legt das Protokoll-Dokument an; Service Worker wie veröffentlicht (Kopie ohne Entwicklungsmodus, Server wie GitHub Pages): erneutes Öffnen ohne Anfrage, neue Version gefunden – Seite und weiteres Fenster bleiben bei der alten –, „Neu laden“ wechselt und räumt auf, offline, nächste Version übernimmt beim erneuten Öffnen von selbst; Mitglieder (V19): Suche nach der Mobilnummer ohne Leerzeichen, Zeile mit Kneipname, Fenster mit allen Angaben und Links, Anschrift kopieren, auch aus Geburtstagen und Jubiläen, bei 375 px „Sehr groß“ ohne Überstand; Filter: Gruppe mit Zahl am Chip, Status in der Gruppe, Geburtstag in 30 Tagen mit Datum, „Ohne E-Mail“, Filter in der Adresse übersteht Neuladen, „Filter zurücksetzen“, Kachel wählt die Gruppe und springt zur Liste, mit Filtern bei 375 px „Sehr groß“ ohne Überstand; „AH“ in der Altherrenschaft, keine Glückwünsche an Verstorbene, „Sonstige“ mit Status wie im Verzeichnis und Filter danach, Hinweis an Admins, gewählter Chip rechts außen bleibt sichtbar (auch bei 375 px „Sehr groß“); ein Fenster nimmt einem Feld, in dem schon getippt wird, nicht den Fokus; Dekaden: Alter aufklappen und wählen (Zahl am Chip, in der Adresse), nur eine Reihe offen, AH seit nur aus der Dekade, Zurücksetzen klappt zu, aufgeklappt bei 375 px „Sehr groß“ ohne Überstand; Zeile und Fenster mit aktiv und AH seit; Verstorbene nirgends – weder in der Liste noch bei Geburtstagen und Jubiläen, die Suche findet sie nicht, die Kachel „Im Verzeichnis“ nennt ihre Zahl; Cockpit „Bund in Zahlen“ (V20): drei Grafiken unter den bisherigen Inhalten, Kennzahlen wie in der Fachlogik, ohne Verstorbene, 15 Jahre Nachwuchs mit blassem laufendem Jahr, Bezugslinien und Marken mit Namen und Zahl, Achsen beschriftet, Antippen zeigt den Wert (bleibt in der Grafik) und blendet ihn wieder aus, Tabelle „Zahlen“, bei 375 px „Sehr groß“ und dunkel ohne Überstand mit eigener Säulenfarbe, am Computer drei nebeneinander und Wert beim Zeigen; Geburtsdatum aus „Gebdatum“ im Format von Google Tabellen (3/12/1956) im Personenfenster deutsch mit Alter; Finanzen (V21): Kachel „Kasse HBV“ mit Stand der Jahresabrechnung, HBV mit Guthaben, Ergebnis und Darlehen, AHV mit offenen Beiträgen, „Verlauf der Jahre“ je Verband mit zwei Reihen und Legende, Kennzahlen wie in der Fachlogik, Guthaben aus dem Kassenbuch zurückgerechnet mit blassem laufendem Jahr, Antippen zeigt alle Werte untereinander (in der Grafik), Tabelle mit Jahr und Beträgen in Euro, bei 375 px „Sehr groß“ und dunkel ohne Überstand, Beträge in einer Zeile, eigene Farbe der zweiten Reihe | 371 |

Der Klicktest braucht Python mit Playwright und Chrome (`--chrome PFAD`, Standard `/usr/bin/google-chrome`; ohne gültigen Pfad Playwrights eigenes Chromium); Bildschirmfotos landen in `tests/ausgabe/` (nicht im Repository).

**Automatisch (V17):** `.github/workflows/tests.yml` führt alle Node-Tests und den Klicktest bei jedem Pull Request aus; `pages.yml` ruft ihn vor dem Veröffentlichen auf und veröffentlicht nur bei Grün. Bei einem Fehler hängen die Bildschirmfotos des Klicktests am Lauf (Actions → Lauf → „Artifacts“).

## 12. Typische Aufgaben

- **Neue Seite:** Ansicht in `js/views/`, Eintrag in `ROUTES` (`js/router.js`), ggf. in `NAV`/`TABS` (`js/app.js`) oder unter Mehr; `python3 tools/update_sw.py`; Klicktest ergänzen.
- **Neue oder entfernte Datei, geänderte Importe beim Start:** `python3 tools/update_sw.py` (Dateiliste und Startmodule); große Dateien, die nicht jede Seite braucht, in `BEI_BEDARF` eintragen. Schwere Module, die eine Seite erst auf Klick braucht, mit `import()` im Klick laden statt oben importieren (V18).
- **Mehrere Schreibschritte in einem Ablauf:** in `tabelle.mitVerlauf(…)` oder mit einer eigenen `verlauf`-Liste, damit der Verlauf eine Anfrage bleibt; was nicht aufeinander wartet (verschiedene Blätter oder Dienste), mit `Promise.all`/`allSettled` gleichzeitig – nie zwei Anhänge-Anfragen an dasselbe Blatt gleichzeitig (V18).
- **Neues Blatt:** Schema, `DATEN_BLAETTER` in `js/backend/backend.js` (ändert auch den Schlüssel im Zwischenspeicher), Wächter-Test (Blatt erlaubt), Demo-Daten, Doku. Neue Tabellen bekommen es beim Anlegen, vorhandene per „Tabelle ergänzen“ in der Einrichtung (V13).
- **Neue Google-Schnittstelle:** Methode im `VorstandBackend`, dieselbe Adresse im Nachbau, Backend-Test; schreibt sie, zuerst eine enge Wächter-Regel mit Tests und eine Entscheidung (V4).
- **Mehr im Protokoll-Dokument (V16):** Ein neuer Teil bekommt einen eigenen benannten Bereich (`TEILE`, `TEIL_NAMEN`, Zeilen-Muster in `bereichePruefen`) und wird in `abschnittAnfragen` angelegt; nur Anfragen-Arten, die der Wächter schon erlaubt – jede weitere braucht eine Regel samt Tests. Nie Text außerhalb der eigenen Bereiche löschen oder ersetzen.
- **Neuer Mitglieder-Filter:** Eintrag in `MITGLIEDER_AUSWAHL` (`js/vorstand/logik.js`, `id`, `label`, `test`; `nurMit` blendet ihn aus, wenn er nicht passt) und Prüfung in `tests/vorstand-logik.test.mjs` – der Chip erscheint von selbst.
- **Spalte im Adressverzeichnis, die nicht in die App gehört (V19):** Muster `GESPERRT` in `js/vorstand/adressen.js` ergänzen und in `tests/vorstand-logik.test.mjs` prüfen; Bank- und Beitragsspalten sind schon gesperrt.
- **Neue Sterbetafel (jedes Jahr im Juli, V20):** in GENESIS-Online Tabelle 12621-0001, männlich, neuester Zeitraum – `q` (Sterbewahrscheinlichkeit) und `e` (Lebenserwartung) für 0 bis 100 und `zeitraum` in `js/vorstand/sterbetafel.js` ersetzen, die Eckwerte (Lebenserwartung bei Geburt und mit 65) in `tests/vorstand-bund.test.mjs` auf die veröffentlichten Werte setzen; der Test rechnet die Lebenserwartung aus den Wahrscheinlichkeiten nach und findet so Tippfehler.
- **Neue Grafik (V20, V21):** Säulen mit `saeulen` aus `js/views/diagramm.js` (eine Reihe `wert`, zwei Reihen `teile` mit `reihen` für die Legende; `achse`, `titelX`, `titelY`, `linien`, `marken`, `ganz` für Anzahlen), darunter `zahlenTabelle(kopf, zeilen, { hinweis })`; einmal je Bereich `grafikenBedienen(el)` für Antippen und Zeigen. Eine dritte Reihe oder neue Farben erst nach dem Palettenprüfer des dataviz-Werkzeugs (hell und dunkel) und mit Gegenpart unter `html[data-theme="dunkel"]`. Im Klicktest: Kennzahl gegen die Fachlogik, Antippen, Tabelle, 375 px „Sehr groß“ und dunkel.
- **Neues Jahr der Jahresabrechnung (V21):** nichts im Code – der Kassenwart oder ein Admin trägt die Zeile in „Jahre“ und die Kategorien ein ([EINRICHTUNG.md](EINRICHTUNG.md), Abschnitt 6).
- **Neue Einstellung:** `PRIVATE_KEYS` und Standardwert in `js/config.js`, Regel in `RULES`, Feld in der Einrichtung, Vorlage `config_vorstand.beispiel.json`.
- **Neues Formular oder Fenster (V15):** über `formDialog` (fragt bei Eingaben vor dem Schließen nach); Zusammengehöriges in ein Fenster statt mehrerer Dialoge; mehrere gleichartige Einträge als Zeilen, die beim Tippen nachwachsen (Vorbild: `aufgabenFenster` in `teile.js`), gespeichert mit `anlegenMehrere`/`aendernMehrere`; Vorgaben aus vorhandenen Daten vorschlagen; im Klicktest auch mit `fenster_ueberstand` bei 375 px und „Sehr groß“ prüfen.

## 13. Offene Punkte

- Protokoll-Dokument (V16): wie Google benannte Bereiche an ihren Rändern behandelt, mit dem echten Dokument beobachten (die App ist auf beide Verhalten vorbereitet); ein Abschnitt für gelöschte Sitzungen bleibt stehen.
- Erinnerungen an Aufgaben und Fristen per Push oder E-Mail (eigene Entscheidung, V1).
- Aufgaben als Spalten (offen / in Arbeit / erledigt) zusätzlich zur Liste.
- Termine, die direkt in Google verschoben wurden, mit der Sitzung abgleichen (V11).
- Datenschutz: Eintrag im Verzeichnis der Verarbeitungstätigkeiten, Löschfristen für Mieterdaten und „Verlauf“ (siehe Lösungsvorschlag, Abschnitt 6).
- Zimmer: frühere Bewohner nur im Verlauf; eine eigene Mieterhistorie je Zimmer wäre ein eigenes Blatt (V12).
- Finanzen (V21): Die Zahlen der Jahresabrechnung kommen von Hand in die Übersicht. Führt der HBV sein Kassenbuch später in Google Tabellen, übernimmt `Finanzuebersicht.gs` „Stand“ und „Kategorien“; „Jahre“ bleibt für die abgeschlossenen Jahre mit Darlehen.
- Start mit Google (V18): Die App wartet beim Start auf das Lesen von `config_vorstand.json` (ein Weg übers Netz) – bewusst, denn das ist zugleich die Zugangsprüfung (V9). Mit den gespeicherten Einstellungen sofort zu starten und im Hintergrund zu prüfen, wäre schneller, bräuchte aber eine eigene Entscheidung (was gilt, wenn sich Einstellungen oder Zugang inzwischen geändert haben).
