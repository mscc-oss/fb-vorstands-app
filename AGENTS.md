# Leitfaden für KI-Assistenten und Entwickler

Vorstands-App der Frankonia-Brunonia: eine PWA ohne Build-Schritt, die direkt gegen Google Workspace läuft. Sie ist aus der Mitglieder-App entstanden, schreibt aber – eng begrenzt – in eine Tabelle, einen Kalender und ihre Abschnitte im Protokoll-Dokument. Ausführlich: [docs/ENTWICKLUNG.md](docs/ENTWICKLUNG.md) (Aufbau, Datenmodell, Wächter, Tests) und [docs/ENTSCHEIDUNGEN.md](docs/ENTSCHEIDUNGEN.md) (warum es so ist, V1–V24). Diese Datei ist die verbindliche Kurzfassung.

## Unverhandelbare Regeln

1. **Schreiben nur in drei Ziele** (V4, V16): die Tabelle „Vorstand-Daten“, den Vorstandskalender und – nur in eigenen benannten Bereichen und durch Anhängen – das Protokoll-Dokument (`protokollDoc`), dazu die eigene Zu-/Absage. Text, den Menschen ins Protokoll-Dokument schreiben, wird nie gelöscht oder überschrieben. Jede ändernde Anfrage läuft durch den Wächter `js/vorstand/waechter.js` – in der App über `api()` in `js/google/client.js`, in Demo und Tests über den Nachbau `js/vorstand/nachbau.js`. Google Drive, Adressverzeichnis, Finanzübersicht, Kassenbücher und der Kalender der Verbindung werden **nur gelesen**. Eine neue Schreibfunktion braucht eine **enge** Wächter-Regel und Tests (erlaubt **und** gesperrt) in `tests/vorstand-waechter.test.mjs`; im Klicktest muss `blockiert` leer bleiben.
2. **In „Vorstand-Daten“ nur über die Tabellen-Schicht** `js/vorstand/tabelle.js` (V3): feste `id`, nie löschen, nur archivieren; Ändern nur mit Stand (`geaendert`) gegen gleichzeitiges Bearbeiten; „Verlauf“ nur anhängen. Das Datenmodell steht allein in `js/vorstand/schema.js`; neue Spalten nur hinten anfügen und die Einrichtung/Doku nachziehen.
3. **Keine neuen OAuth-Scopes** (`js/auth.js`), kein Drive-Schreibrecht und keine Aufweichung der CSP (`index.html`) ohne dokumentierte Entscheidung (zuletzt `documents`, V16).
4. **Finanzen nur als Summen** (V6): Die App liest nur die „Finanzübersicht“. Einzelbuchungen, Namen oder Beitragsstände einzelner Personen kommen nie in die App oder die Ablage; aus dem Adressverzeichnis bleiben Bank- und Beitragsspalten draußen (`gesperrteSpalte`, V19).
5. **Ein Backend, zwei Übertragungswege** (V8): Alle Zugriffe stehen in `js/backend/backend.js` (`VorstandBackend`). Braucht es eine neue Google-Schnittstelle, muss `js/vorstand/nachbau.js` sie ebenfalls können, damit Demo und Tests denselben Weg nehmen.
6. **Kein Build, keine Laufzeit-Abhängigkeiten.** Reines ES-Modul-JavaScript.
7. **Sicheres HTML:** nur über `html``…`` aus `js/html.js` (maskiert automatisch); kein `innerHTML` mit fremden Daten, kein `eval`.
8. **Oberfläche auf Deutsch, du-Form.** Barrierearm: Größen in `rem`, Raster mit `minmax(0, 1fr)`. Bei 375 px und Schriftstufe „Sehr groß“ sowie auf Tablets darf nichts seitlich überstehen.
9. **Öffentlich nur das Nötigste** (V9): `config.js` enthält nur `PUBLIC_KEYS`. Alles Weitere steht in `config_vorstand.json` in der geteilten Ablage „Vorstand“ – nur als JSON gelesen und geprüft (`RULES` in `js/lib/konfiguration.js`), nie als Code ausgeführt. `config_vorstand.json` nie ins Repository.
10. **Demo-Daten sind frei erfunden** (`js/backend/demo.js`, Adressen `@beispiel.de`). Keine echten Namen, Adressen, Beträge oder Verträge in Code, Tests oder Doku.
11. **Wenige Klicks** (V15): Was zusammengehört, steht in einem Fenster (Neue Sitzung samt Tagesordnung, Protokoll, mehrere Aufgaben). Leere Zeilen wachsen beim Tippen nach statt „Hinzufügen“-Knöpfen, die App schlägt vor statt nachzufragen, Rückfragen nur, wo Eingaben verloren gingen oder etwas gelöscht wird. Mehrere Datensätze speichert die Tabellen-Schicht gebündelt (`anlegenMehrere`, `aendernMehrere`). Jedes neue Fenster kommt in den Klicktest, auch bei 375 px und „Sehr groß“.

## Arbeitsablauf

1. `python3 tools/serve.py` starten, unter http://localhost:8080 „Demo mit erfundenen Daten ansehen“.
2. Ändern; neue oder entfernte App-Dateien oder geänderte Importe beim Start → `python3 tools/update_sw.py` (Dateiliste des Service Workers und Startmodule in `index.html`, V18).
3. Prüfen (alles muss grün sein):
   - `for t in tests/*.test.mjs; do node "$t"; done` – Wächter, Tabellen-Schicht, Fachlogik, Zimmer, Backend gegen den Nachbau, `Finanzuebersicht.gs`, Kontoauszüge (`Kontoauszuege.gs`, `PdfText.gs`), Service Worker, Zwischenspeicher
   - `python3 tests/klicktest.py` – Klicktest im Browser (Handy, Tablet, Computer, Schriftstufe „Sehr groß“), 0 blockierte Anfragen, Service Worker wie veröffentlicht; Bildschirmfotos landen in `tests/ausgabe/`
   - Beides läuft auch bei jedem Pull Request (`.github/workflows/tests.yml`); veröffentlicht wird nur bei Grün (V17)
4. **Dokumentation mitpflegen** (Pflicht bei jeder Änderung):
   - `docs/ENTWICKLUNG.md` – Aufbau, Schnittstellen, Datenmodell, Tests, offene Punkte
   - `docs/ENTSCHEIDUNGEN.md` – jede grundlegende Entscheidung als neuer Eintrag (Kontext, Entscheidung, Folgen); geänderte als „ersetzt durch“ markieren
   - je nach Änderung `README.md` und `docs/EINRICHTUNG.md` (Admins)

## Wo finde ich was?

- Start, Anmeldung, Zugangsprüfung, Navigation: `js/app.js`, `js/router.js`, `js/auth.js`, `js/views/login.js`; Startbild (V23): `#intro` in `index.html`, Ablauf in `js/boot.js`, Gestaltung in `css/app.css`
- Konfiguration: `config.js` (öffentlich), `js/config.js` (Standardwerte, Zusammenführen, Admins und Ämter), private Konfiguration laden und prüfen: `js/lib/konfiguration.js`, Vorlage `config_vorstand.beispiel.json`
- Fachlicher Kern ohne Oberfläche: `js/vorstand/` – `schema.js` (Datenmodell), `waechter.js` (Schreibregeln), `tabelle.js` (Tabellen-Schicht), `logik.js` (Fälligkeiten, Zählungen, Jubiläen), `zimmer.js` (Zimmer, Kennzahlen, Übernahme der bisherigen Zimmerliste), `finanzen.js` (Finanzübersicht: Kassen, Verlauf der Jahre, V21), `adressen.js` (Adressverzeichnis lesen), `bund.js` (Nachwuchs, Altersstruktur, Keilbedarf, V20; Alte Herren je Aktivem, V22), `merkmale.js` (Wohnregion und Berufsfeld je Person, V22), `sterbetafel.js` (Sterbetafel des Statistischen Bundesamts), `protokolldok.js` (Abschnitte und Bereiche im Protokoll-Dokument, V16), `nachbau.js` (Google-Nachbau für Demo und Tests)
- Backend: `js/backend/backend.js`; Demo-Daten: `js/backend/demo.js`
- Seiten: `js/views/<bereich>.js` – `cockpit` (mit `bundgrafiken`: Bund in Zahlen und Mitgliederstruktur, V20, V22), `aufgaben`, `sitzungen` (Liste, Sitzung, Druckansicht des Protokolls), `protokollfenster` (Protokoll schreiben), `beschluesse` (Beschlussbuch), `termine` (Fristen und Termine), `mitglieder`, `finanzen` (mit „Verlauf der Jahre“, V21), `vermietungen`, `mehr` (Mehr, Einstellungen, Über), `einrichtung`, `login`; gemeinsame Bausteine: `js/views/teile.js` (Laden, Formular-Fenster, Aufgaben-Fenster, Schnelleingabe „Punkt einreichen“, Weg ins Protokoll-Dokument), `js/views/diagramm.js` (Säulen samt Tabelle „Zahlen“ und Balken für Kategorien, für Cockpit und Finanzen)
- Skripte für die Kassenwarte – laufen im Kassenbuch, nicht in der App: `apps-script/Finanzuebersicht.gs` (Summen in die Finanzübersicht), `apps-script/Kontoauszuege.gs` mit `apps-script/PdfText.gs` (Kontoauszüge der Postbank ins Kassenbuch, V24; Testauszüge mit erfundenen Inhalten: `tests/pdf-bauen.mjs`)
- Gestaltung: `css/app.css` (Tokens in `:root`, dunkle Darstellung unter `html[data-theme="dunkel"]` – neue Farbliterale brauchen dort einen Gegenpart; eigene Bausteine im Block „Vorstands-App“ am Ende)
- Service Worker und Laden (V18): `sw.js` (App aus dem Speicher der Version, neue Version erst auf Wunsch), `tools/update_sw.py` (Dateiliste, Startmodule); schwere Fenster per `import()` erst beim Öffnen; mehrere Schreibschritte mit einem Verlauf (`tabelle.mitVerlauf`), Unabhängiges gleichzeitig
- Tests: `tests/`; Werkzeuge: `tools/`
