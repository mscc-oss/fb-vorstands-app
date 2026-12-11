# Entwicklung der Vorstands-App

Leitfaden zur Weiterentwicklung (auch mit KI). Die verbindlichen Kurzregeln stehen in [AGENTS.md](../AGENTS.md), die Begründungen in [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md).

## 1. Überblick

Progressive Web App ohne Build-Schritt: `index.html` lädt `js/boot.js` und `js/app.js` als ES-Module, gehostet auf GitHub Pages. Es gibt keinen eigenen Server; die App spricht direkt mit Google (Sheets, Calendar, Drive nur lesen, People). Angemeldet wird per OAuth im Browser.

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
  W -->|nur lesen| R["Adressverzeichnis · Finanzübersicht · Kalender der Verbindung · Ordner"]
  KB[(Kassenbücher AHV / HBV)] -.->|Finanzuebersicht.gs, täglich, nur Summen| R
```

## 2. Aufbau

| Ort | Aufgabe |
|---|---|
| `index.html`, `js/boot.js` | Hülle, CSP, Schriftgröße und Darstellung vor dem ersten Zeichnen |
| `js/app.js` | Start, Anmeldung, Zugangsprüfung (V9), Demo, Navigation, `app.load()` mit Zwischenspeicher (Schlüssel der Vorstand-Daten je Aufbau, V13) |
| `js/router.js` | Seiten: `#/` Cockpit, `#/aufgaben`, `#/sitzungen`, `#/sitzung/<id>`, `#/sitzung/<id>/protokoll`, `#/termine`, `#/mitglieder`, `#/finanzen`, `#/vermietungen`, `#/mehr`, `#/einstellungen`, `#/ueber`, `#/einrichtung` |
| `js/auth.js` | OAuth (Weiterleitung), Token, Scopes (V4) |
| `js/google/client.js` | `api()`: Token, Wiederholungen, Fehler; ruft vor jeder ändernden Anfrage den Wächter |
| `js/vorstand/` | fachlicher Kern ohne Oberfläche (unten) |
| `js/backend/backend.js` | `VorstandBackend`: alle Zugriffe, ein Backend für Google und Demo (V8) |
| `js/backend/demo.js` | erfundene Demo-Daten und `erzeugeDemo()` |
| `js/views/*.js` | Seiten; gemeinsame Bausteine in `teile.js` (Laden, Formular-Fenster mit Rückfrage bei Eingaben, Aufgaben-Fenster, Schnelleingabe „Punkt einreichen“, Aufgaben-Zeilen, Fälligkeiten); `protokollfenster.js`: Protokoll in einem Fenster mit Entwurf und Konflikt-Abgleich (V15) |
| `js/ui.js`, `js/html.js`, `js/icons.js` | Oberfläche, sicheres HTML, Symbole |
| `js/lib/` | Datum, Text, Speicher (IndexedDB `fb-vorstand`, Schlüssel `fbv.*`), Schriftgröße, Darstellung, private Konfiguration |
| `sw.js` | Service Worker: zuerst Netz, ohne Netz Zwischenspeicher (V7); Dateiliste von `tools/update_sw.py` |
| `apps-script/Finanzuebersicht.gs` | läuft im Kassenbuch, schreibt Summen in die Finanzübersicht (V6) |

### Fachlicher Kern `js/vorstand/`

| Datei | Inhalt |
|---|---|
| `schema.js` | Datenmodell: Blätter, Spalten, Pflichtfelder, Wertelisten; `zeileZuDatensatz`, `datensatzZuZeile` |
| `waechter.js` | `assertWriteAllowed(method, url, body)`, `zieleSetzen(cfg)`, `zielePruefen(cfg)`, `inEinrichtung(fn)` |
| `tabelle.js` | `Tabelle`: `liste`, `mehrere` (ein `batchGet`), `anlegen`, `aendern`, `archivieren`; `KonfliktError` |
| `logik.js` | Datum, Fälligkeiten und Wiederholung, Sortierung, Sitzungen teilen, Beträge, Mitglieder zählen, runde Geburtstage, Bundesjubiläen |
| `zimmer.js` | Zimmer (V12): Stand (belegt, frei, Gästezimmer, Auszug bald, Nachmieter), Kennzahlen, Warmmiete, Mieterwechsel; Übernahme der bisherigen Zimmerliste (`zimmerAusTabelle`, Daten ohne Jahr) |
| `finanzen.js` | Finanzübersicht lesen (`finanzenAusZeilen`, `kategorienVon`, `jahreVon`) |
| `adressen.js` | Adressverzeichnis lesen (freie Spaltennamen, aus der Mitglieder-App) |
| `nachbau.js` | `googleNachbau(daten, { waechter })`: Nachbau der genutzten Google-APIs im Speicher |

## 3. Start und Zugang

1. `config.js` (öffentlich) wird mit den Standardwerten aus `js/config.js` zusammengeführt; eine lokale Überschreibung aus der Einrichtung (`fbv.configOverride`) gilt nur auf diesem Gerät. Leere Werte – Text wie Liste – überschreiben dabei nichts (V14).
2. Ohne Anmeldung: Anmeldeseite, auf Wunsch Demo.
3. Nach der Anmeldung: Konto der Domain? → `config_vorstand.json` lesen (`loadPrivateConfig`). 403/404 → „Kein Zugang“, abmelden, Zwischenspeicher löschen. Ungültige Werte → „App-Einstellungen fehlerhaft“. Stammt die Drive-ID nur aus der lokalen Überschreibung, bietet die Anmeldeseite „Drive-ID entfernen“ an (`privateConfigIdVergessen`, V14).
4. Eingerichtet (`vorstandDaten` und `vorstandskalender` gesetzt)? → `zieleSetzen(config)` legt die beiden Schreibziele für den Wächter fest; Nur-lesen-Ressourcen als Ziel → Abbruch. Nicht eingerichtet → nur Einrichtung und Mehr.
5. `VorstandBackend` mit `anfrage = api()`; in der Demo mit dem Nachbau (`app.nachbau`).

Admins: `admins` in der privaten Konfiguration. Ohne `privateConfigId` und ohne Admin-Liste ist jedes Konto der Domain Admin – nur für die Ersteinrichtung (V9). Ämter (`rollen`: E-Mail → Amt) erscheinen im Cockpit und bei Personen.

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
- `liste(blatt)` / `mehrere(blaetter)` lesen ab Zeile 2 (archivierte nur mit `{ mitArchiv: true }`) und vergleichen die Kopfzeile mit dem Schema. Fehlt bei `mehrere` ein Blatt, kommen die übrigen trotzdem; das fehlende ist leer und steht in `_fehlend` (V13).
- `anlegen(blatt, daten)` prüft Pflichtfelder und Wertelisten, hängt die Zeile an (`INSERT_ROWS`, `RAW`) und schreibt „Verlauf“.
- `aendern(blatt, id, felder, { stand, zeile })` liest die Zeile frisch (zuerst am Hinweis `zeile`, sonst per `id`-Suche), vergleicht `geaendert` mit `stand` (sonst `KonfliktError`, `code: 'konflikt'`), schreibt genau diese eine Zeile und im Verlauf nur die geänderten Felder.
- `archivieren(blatt, id, { stand })` setzt `archiviert`.
- `anlegenMehrere(blatt, liste)` prüft alle Einträge, bevor etwas geschrieben wird, hängt sie mit einer Anfrage an und schreibt den Verlauf mit einer zweiten (V15).
- `aendernMehrere([{ blatt, id, felder, stand, zeile, archivieren }])` ändert oder archiviert auch über Blätter hinweg: alle Zeilen mit einer Anfrage frisch lesen (`values:batchGet`, Hinweis `zeile`, sonst `id`-Suche), alle Stände vorher prüfen – weicht einer ab, wird nichts geschrieben und der `KonfliktError` nennt in `konflikte` alle betroffenen Einträge mit ihrem aktuellen Stand –, dann eine Anfrage für alle Zeilen (`values:batchUpdate`) und eine für den Verlauf (V15).
- Lange Texte werden auf 20 000 Zeichen je Zelle begrenzt.

## 6. Wächter

Erlaubt ist nur, was hier steht (`js/vorstand/waechter.js`); alles andere wirft `WriteBlockedError` (`code: 'write_blocked'`), bevor die Anfrage das Gerät verlässt:

1. **„Vorstand-Daten“** (`spreadsheets/<vorstandDaten>`): `values:append` mit `valueInputOption=RAW` und `insertDataOption=INSERT_ROWS` in ein Blatt des Schemas; `PUT values/'Blatt'!A<n>:<Spalte><n>` mit `RAW` für genau eine ganze Zeile ab Zeile 2 (nicht „Verlauf“); `values:batchUpdate` nur aus solchen Zeilen. Kein `:clear`, kein `batchClear`, kein `spreadsheets:batchUpdate`.
2. **Einrichtung** nur innerhalb von `inEinrichtung()`: eine neue Tabelle (`POST /v4/spreadsheets`, V10); mit `{ tabelle }` in genau dieser Tabelle fehlende Schema-Blätter (`spreadsheets:batchUpdate` nur mit `addSheet`) und Zeile 1 eines Schema-Blatts mit genau den Spaltennamen des Schemas (RAW) (V13).
3. **Vorstandskalender** (`calendars/<vorstandskalender>/events…`): `POST`, `PATCH`, `PUT`, `DELETE` auf Termine; kein Verschieben (`move`), keine Kalender, keine Freigaben (`acl`).
4. **Eigene Zu-/Absage:** `PATCH calendars/primary/events/<id>` nur mit `attendees`.
5. **Drive:** nichts.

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
| `sitzungMitTagesordnung(felder, tops)` | neue Sitzung samt Tagesordnung aus einem Fenster; scheitern die Punkte, wird die Sitzung samt Termin wieder entfernt (V15) |
| `protokollSpeichern(sitzung, plan, { nachSchritt })` | Protokoll aus einem Fenster: erst alle Änderungen gebündelt (auch Anwesenheit und Stand, Konflikte vorab), dann neue Punkte, Beschlüsse und Aufgaben je Blatt; `nachSchritt` meldet das Geschriebene, damit ein zweiter Versuch nichts doppelt anlegt (V15) |
| `fristAnlegen(d, { kalender })`, `fristAendern`, `fristErledigt`, `fristArchivieren` | Fristen, auf Wunsch als ganztägiger Termin; wiederkehrende rücken weiter |
| `mitglieder()` | Personen aus dem Adressverzeichnis (`null`, wenn keines eingetragen ist) |
| `finanzen()` | Finanzübersicht (`null` ohne Eintrag) |
| `zimmerQuelle(id, blatt)`, `zimmerUebernehmen(liste)` | bisherige Zimmerliste lesen (nur lesen, Datumswerte als Seriennummer; ohne Blattangabe das erste Blatt mit einer Spalte „Zimmer“; „Vorstand-Daten“ selbst wird abgelehnt) und einmal übernehmen; vorhandene Zimmer werden übersprungen (V12) |
| `dateien(art)` | Dateien im Ordner `protokolle` oder `vertraege` (nur lesen) |
| `verzeichnis()`, `personen()` | Workspace-Verzeichnis; der Vorstand mit Namen, Fotos und Ämtern |

## 8. Google-Nachbau

`googleNachbau({ tabellen, kalender, dateien, personen }, { waechter })` liefert `{ anfrage, blockiert, anfragen, daten }`. Nachgebaut ist genau das, was das Backend nutzt: Sheets (`values` lesen, `append`, `PUT`, `batchGet`, `batchUpdate`, Metadaten, neue Tabelle), Calendar (Liste, anlegen, lesen, `PATCH`, `PUT`, löschen), Drive (Liste, Metadaten) und das People-Verzeichnis. Jede ändernde Anfrage geht zuerst durch den übergebenen Wächter; Verstöße landen in `blockiert` und werfen wie in echt. Unbekannte Adressen werfen ebenfalls – so fällt auf, wenn das Backend etwas Neues braucht.

## 9. Konfiguration

| Datei | Schlüssel |
|---|---|
| `config.js` (öffentlich, im Repository) | `appName`, `googleClientId`, `workspaceDomain`, `privateConfigId`, `demoErlaubt` |
| `config_vorstand.json` (privat, in der Ablage „Vorstand“) | `admins`, `rollen`, `vorstandGruppe`, `appUrl`, `vorstandDaten`, `vorstandskalender`, `verbindungskalender`, `adressverzeichnis`, `adressenBlatt`, `finanzuebersicht`, `finanzen.{ahv,hbv}.kassenbuch`, `ordner.{protokolle,vertraege}`, `statusGruppen` |

Vorlage: `config_vorstand.beispiel.json`. Geprüft wird die private Konfiguration in `js/lib/konfiguration.js` (`RULES`); sie wird nur als JSON gelesen. Die Einrichtung lädt sie nur herunter, wenn sie die Prüfung besteht, und liest eine neue Drive-ID vor „Auf diesem Gerät übernehmen“ probehalber (`privateConfigTesten`, auch als Zeile in „Verbindung prüfen“; V14).

## 10. Finanzübersicht

Tabelle „Finanzübersicht“ in der Ablage, gefüllt von `apps-script/Finanzuebersicht.gs` (eine Kopie je Kassenbuch, V6):

| Blatt | Spalten |
|---|---|
| **Stand** | verband (AHV/HBV), stand (Datum), kontostand, einnahmenJahr, ausgabenJahr, offeneBeitraege (Anzahl), offenerBetrag |
| **Kategorien** | verband, jahr, kategorie, einnahmen, ausgaben |

Das Skript liest Datum, Betrag (eine Spalte mit Vorzeichen oder zwei Spalten Einnahme/Ausgabe) und Kategorie über die Spaltennamen in `EINSTELLUNGEN`, dazu optional einen Beitragsabgleich (nur Anzahl und Summe offener Beträge). Es ersetzt nur die Zeilen seines Verbands.

## 11. Tests

| Befehl | Prüft | Stand |
|---|---|---|
| `node tests/vorstand-waechter.test.mjs` | jede Wächter-Regel erlaubt und gesperrt, Konfigurationsprüfung, Einrichtung (neue Tabelle, Blatt und Kopfzeile ergänzen) | 75 |
| `node tests/vorstand-tabelle.test.mjs` | Tabellen-Schicht gegen den Nachbau: anlegen, ändern, Konflikt, Archiv, Verlauf, Formeln bleiben Text, Kopfzeile, fehlendes Blatt (Lesen läuft weiter, Schreiben meldet es klar), Sortieren in Google, Nur-lesen-Tabelle unverändert; mehrere auf einmal (zwei Anfragen, ungültig → nichts geschrieben, über Blätter hinweg, falscher Zeilenhinweis, Konflikt nennt genau die geänderten Einträge); 0 Verstöße | 44 |
| `node tests/vorstand-logik.test.mjs` | Datum, Fälligkeiten, Wiederholungen, Sortierung, Beträge, Zählungen, Geburtstage, Jubiläen, Finanzübersicht und Adressverzeichnis lesen; Tagesordnung aus Text, Standardpunkte, offene Punkte der letzten Sitzung, Vorschlag für die nächste Sitzung, Ergebnis aus den Stimmen | 45 |
| `node tests/vorstand-zimmer.test.mjs` | Zimmer: Stand, Kennzahlen, Warmmiete, Mieterwechsel; Übernahme mit den Spaltennamen der echten Liste (erfundene Werte): „FREI“, Gästezimmer, Seriennummern, Daten ohne Jahr, abweichende Warmmiete, unbekannte Spalten, Doppeltes | 42 |
| `node tests/vorstand-backend.test.mjs` | Backend gegen den Nachbau: alle Blätter mit einer Anfrage, beide Kalender, Sitzung und Frist mit Termin (wandert mit, wird mit gelöscht, Rücknahme bei Fehler), wiederkehrende Fristen, ganztägig ↔ Uhrzeit, Mitglieder, Finanzen, Verträge; Zimmer übernehmen (nur lesen, nichts doppelt, richtiges Blatt gefunden, „Vorstand-Daten“ abgelehnt, klare Meldungen); kein Weg am Wächter vorbei; Prüfung der privaten Konfiguration, Probelesen vor dem Übernehmen (nicht lesbar, Ordner, Papierkorb, ungültig, eigenes Drive), lokale Werte zusammenführen; Sitzung samt Tagesordnung (mit Rücknahme), Protokoll in Schritten, Konflikt | 77 |
| `node tests/finanzuebersicht.test.mjs` | `Finanzuebersicht.gs` mit nachgebauten Tabellen: Summen, keine Namen, anderer Verband bleibt, zweiter Lauf verdoppelt nichts | 8 |
| `python3 tests/klicktest.py` | die ganze App im Browser (Handy, Tablet, Computer, „Sehr groß“): Seiten, Abläufe (Aufgaben – mehrere in einem Fenster, Enter springt weiter –, Sitzung samt Tagesordnung in einem Fenster mit Vorschlägen und Standardpunkten, Punkt einreichen auf der Sitzungsseite und im Cockpit, Protokoll-Fenster mit Fokus, Notizen, Ergebnis, Beschluss aus den Stimmen, Aufgabe, weiterem Punkt und Anwesenheit, Entwurf wiederherstellen und verwerfen, Rückfrage vor dem Verwerfen von Eingaben, Druckansicht, Frist, Termin, Zimmer anlegen, Nachmieter zieht ein, Filter, Übernahme samt zweitem Lauf und abgelehnter „Vorstand-Daten“; Blatt fehlt → Hinweis → Einrichtung ergänzt), alter Zwischenspeicher wird verworfen, kein seitlicher Überstand – auch in den großen Fenstern bei 375 px und „Sehr groß“ –, 0 blockierte Anfragen; Hinweis zum Zugangsschlüssel in der Einrichtung; mit vorgetäuschter Google-Sitzung (Antworten von Playwright): falsche Drive-ID → „Drive-ID entfernen“, Probe vor dem Übernehmen (auch Ordner und Papierkorb), `config_vorstand.json` nur vollständig, leere Admins auf dem Gerät | 253 |

Der Klicktest braucht Python mit Playwright und Chrome (`--chrome PFAD`, Standard `/usr/bin/google-chrome`); Bildschirmfotos landen in `tests/ausgabe/` (nicht im Repository).

## 12. Typische Aufgaben

- **Neue Seite:** Ansicht in `js/views/`, Eintrag in `ROUTES` (`js/router.js`), ggf. in `NAV`/`TABS` (`js/app.js`) oder unter Mehr; `python3 tools/update_sw.py`; Klicktest ergänzen.
- **Neues Blatt:** Schema, `DATEN_BLAETTER` in `js/backend/backend.js` (ändert auch den Schlüssel im Zwischenspeicher), Wächter-Test (Blatt erlaubt), Demo-Daten, Doku. Neue Tabellen bekommen es beim Anlegen, vorhandene per „Tabelle ergänzen“ in der Einrichtung (V13).
- **Neue Google-Schnittstelle:** Methode im `VorstandBackend`, dieselbe Adresse im Nachbau, Backend-Test; schreibt sie, zuerst eine enge Wächter-Regel mit Tests und eine Entscheidung (V4).
- **Neue Einstellung:** `PRIVATE_KEYS` und Standardwert in `js/config.js`, Regel in `RULES`, Feld in der Einrichtung, Vorlage `config_vorstand.beispiel.json`.
- **Neues Formular oder Fenster (V15):** über `formDialog` (fragt bei Eingaben vor dem Schließen nach); Zusammengehöriges in ein Fenster statt mehrerer Dialoge; mehrere gleichartige Einträge als Zeilen, die beim Tippen nachwachsen (Vorbild: `aufgabenFenster` in `teile.js`), gespeichert mit `anlegenMehrere`/`aendernMehrere`; Vorgaben aus vorhandenen Daten vorschlagen; im Klicktest auch mit `fenster_ueberstand` bei 375 px und „Sehr groß“ prüfen.

## 13. Offene Punkte

- `apps-script/Protokoll.gs` (optional, V5): Google-Dokument aus der Vorlage, sobald eine Sitzung „protokolliert“ ist; trägt `protokollId` ein.
- Erinnerungen an Aufgaben und Fristen per Push oder E-Mail (eigene Entscheidung, V1).
- Aufgaben als Spalten (offen / in Arbeit / erledigt) zusätzlich zur Liste.
- Termine, die direkt in Google verschoben wurden, mit der Sitzung abgleichen (V11).
- Datenschutz: Eintrag im Verzeichnis der Verarbeitungstätigkeiten, Löschfristen für Mieterdaten und „Verlauf“ (siehe Lösungsvorschlag, Abschnitt 6).
- Zimmer: frühere Bewohner nur im Verlauf; eine eigene Mieterhistorie je Zimmer wäre ein eigenes Blatt (V12).
