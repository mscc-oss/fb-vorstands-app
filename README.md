# Frankonia-Brunonia – Vorstands-App

Die App für den Vorstand: **Aufgaben, Vorstandssitzungen mit Tagesordnung, gemeinsamen Notizen, Beschlüssen und Protokoll, wichtige Termine und Fristen, Vermietungen im Haus** – dazu der **Überblick über den Bund** mit Mitgliederzahlen, runden Geburtstagen und Jubiläen sowie den **Finanzen von AHV und HBV**. Sie läuft auf Handy, Tablet und PC und lässt sich ohne App-Store installieren. Alle Daten liegen im **Google Workspace der Verbindung**, in einer geteilten Ablage „Vorstand“, die dem Verein gehört und nicht dem jeweiligen Amtsinhaber.

**Grundsatz:** Die App schreibt nur in wenige Ziele – die Tabellen „Vorstand-Daten“ und „Vorstand-Finanzen“, den Vorstandskalender und ihre eigenen Abschnitte im Protokoll-Dokument. Alles andere (Adressverzeichnis, Kassenbücher, Finanzübersicht, Kalender der Verbindung, Verträge, frühere Protokolle) liest sie nur ([Schreibschutz](#schreibschutz)).

<p>
  <img src="docs/bilder/handy-cockpit.jpg" alt="Cockpit auf dem Handy" width="250">
  <img src="docs/bilder/computer-sitzung.jpg" alt="Vorstandssitzung mit Tagesordnung am Computer" width="560">
</p>

## Funktionen

| Bereich | Umsetzung |
|---|---|
| **Cockpit** | Startseite: meine Aufgaben, nächste Sitzung, Fristen der nächsten 30 Tage (überfällige rot), belegte und freie Zimmer, anstehende Auszüge ohne Nachmieter, Kassenstände AHV/HBV, nächste Termine; darunter **Bund in Zahlen**: Nachwuchs je Jahr, Altersstruktur mit der Lebenserwartung und der Keilbedarf nach der Sterbetafel des Statistischen Bundesamts als Grafiken, dazu die **Mitgliederstruktur**: Alte Herren je Aktivem heute und in zehn Jahren, Wohnorte nach Region und Berufsfelder – ein Tipp auf eine Region oder ein Berufsfeld zeigt die Mitglieder dort (Stammtisch, Mentoren) |
| **Aufgaben** | Wer macht was bis wann: Titel, Beschreibung, verantwortlich, Bereich (Aktivitas, AHV, HBV, Haus, Allgemein), Fälligkeit, Priorität. Mehrere Aufgaben in einem Fenster anlegen. Filter „meine“, „offen“, „erledigt“ und nach Bereich; gruppiert nach überfällig, nächste 7 Tage, später und ohne Datum. Abhaken mit einem Tipp |
| **Sitzungen** | Neue Sitzung samt Tagesordnung in einem Fenster – Datum, Uhrzeit und Ort vorgeschlagen, Standardpunkte und offene Punkte der letzten Sitzung mit einem Klick; trägt sich gleich in den Vorstandskalender ein, mit der Tagesordnung und Links zur Sitzung und zum Protokoll-Dokument im Termin. Einladung per E-Mail an die Gruppe, Punkte einreichen ohne Dialog (auch im Cockpit), Reihenfolge und Dauer; Stand von „geplant“ bis „protokolliert“ |
| **Protokoll** | Notizen schreiben alle gemeinsam in **ein fortlaufendes Google-Dokument** – wie die Besprechungsnotizen im Google Kalender: Für jede Sitzung hängt die App unten einen Abschnitt an (Überschrift, Tagesordnung, Anwesend, Notizen, Ergebnisse). In der App in einem Fenster: Anwesenheit, je TOP Ergebnis, Beschlüsse mit Abstimmung und Aufgaben, spontane Punkte – ein Speichern, und die App trägt alles in den Abschnitt ein; Ungespeichertes bleibt als Entwurf auf dem Gerät. Dazu die Druckansicht zum Drucken oder als PDF, als Text kopieren |
| **Beschlussbuch** | Alle Beschlüsse aus den Sitzungen auf einer Seite: Suche, Filter nach Jahr und Ergebnis, Abstimmung und Punkt, Weg zur Sitzung, druckbar |
| **Termine und Fristen** | Vorstandskalender (anlegen, ändern, ganztägig) und – nur lesend – der Kalender der Verbindung. Fristen wie Vereinsregister, Steuer, Versicherungen oder DS-Meldung mit Zuständigkeit, auf Wunsch im Kalender; wiederkehrende rücken nach „Erledigt“ automatisch weiter |
| **Mitglieder** | Aus dem Adressverzeichnis, nur lesend und ohne Verstorbene (Spalte „verstorben“ mit „x“): Zahlen nach Statusgruppen, runde Geburtstage der nächsten 90 Tage, Bundesjubiläen, Suche über alle Angaben, vorgefertigte Filter (Gruppe und Status, Geburtstag in 30 Tagen, Jubiläum, am Ort, ohne E-Mail, ohne Anschrift, Dekaden für Alter, aktiv und AH seit, Wohnregion, Berufsfeld); in der Liste „aktiv“ und „AH seit“. Je Person alles auf einen Tipp: Kontakt, Anschrift (Karte, kopieren), Geburtstag und Alter, Rezeption und Jahre im Bund, Kneipname, Beruf und weitere Spalten des Verzeichnisses – ohne Bank- und Beitragsdaten |
| **Finanzen** | AHV und HBV: Kontostand, Einnahmen, Ausgaben und Ergebnis des Jahres, offene Beiträge (nur Anzahl und Summe) oder Darlehen, Summen nach Kategorie und Jahr und der **Verlauf der Jahre** als Grafik (Einnahmen und Ausgaben, Guthaben und Darlehen am Jahresende) – aus einer Übersicht, die ein Skript täglich aus den Kassenbüchern erzeugt; ein Verband ohne Kassenbuch in Google Tabellen trägt einmal im Jahr seine Jahresabrechnung ein. Ins Kassenbuch des AHV liest ein zweites Skript die Kontoauszüge der Postbank (PDF oder CSV) – geprüft auf den Cent, ohne Doppelte, Kategorien vorgeschlagen. Den **aktuellen Kontostand** gibt es auch ohne Skript: den PDF-Auszug der Postbank in der App **einlesen** – gelesen nur auf dem Gerät, gespeichert nur Saldo und Summen; dazwischen **laufend die Umsätze** als PDF (jede neue Liste ersetzt die vorige, nichts zählt doppelt). Daraus das **Konto im Verlauf** als Grafiken: Kontostand je Monat, Einnahmen und Ausgaben je Monat und nach Kategorien, die die App aus dem Verwendungszweck ableitet – nach eingebauten und **eigenen Stichworten je Kasse**, gepflegt in der App. Keine Einzelbuchungen, keine Namen in der App. Wer die Finanzen in Google nicht öffnen darf (etwa der Aktivenvorstand), nutzt die App **ohne Finanzen** |
| **Vermietungen** | Zimmerliste wie bisher in Google Tabellen: je Zimmer Bewohner, Mietbeginn und -ende, Lage, Fläche, Miete, Nebenkosten, Internet, Warmmiete (gerechnet), Kaution, Nachmieter und Anmerkungen; Filter frei, Auszug bald, ohne Nachmieter; „Nachmieter zieht ein“ mit einem Tipp; Verweis auf den Vertrag in Drive. Die bisherige Liste lässt sich einmal übernehmen |
| **Einrichtung** | Für Admins: Tabellen, Kalender, Protokoll-Dokument und Ordner verbinden, „Vorstand-Daten“ mit allen Blättern und ein leeres Protokoll-Dokument anlegen, Finanzen in eine eigene Tabelle trennen, alles samt Freigaben lesend prüfen, Konfiguration herunterladen |
| **Für alle** | Schriftgröße bis „Sehr groß“, hell oder dunkel, installierbar, startet sofort aus dem Speicher und ist offline lesbar, Demo mit erfundenen Daten |

## Schreibschutz

Dreifach abgesichert:

1. **Google-Freigaben:** Die Gruppe des Vorstands bearbeitet die Ablage „Vorstand“; die Finanzen liegen auf Wunsch in einer eigenen Ablage, die nur ein Teil öffnen darf (V30); Kassenbücher sind nur für Kassenwarte und Vorsitz freigegeben, das Adressverzeichnis ist für den Vorstand nur lesbar.
2. **Angefragte Berechtigungen:** Drive nur lesen (`drive.readonly`), dazu Tabellen (`spreadsheets`), Kalendertermine (`calendar.events`) und Google-Dokumente (`documents`, für das Protokoll-Dokument). Die App legt in Drive nichts an – außer auf Wunsch in der Einrichtung neue Tabellen und ein leeres Protokoll-Dokument.
3. **Sperre im Code** (`js/vorstand/waechter.js`): Jede ändernde Anfrage wird geprüft, bevor sie das Gerät verlässt. In „Vorstand-Daten“ und „Vorstand-Finanzen“ nur ganze einzelne Zeilen ihrer eigenen Blätter, nur Werte (nie Formeln), „Verlauf“ nur anhängen; im Kalender nur Termine im Vorstandskalender und die eigene Zu-/Absage; im Protokoll-Dokument nur Text anhängen und die eigenen, benannten Bereiche neu füllen – Text, den Menschen geschrieben haben, löscht oder überschreibt sie nie, und andere Dokumente ändert sie gar nicht. Alles andere wird blockiert – auch dann, wenn das Konto bei Google mehr dürfte.

Gelöscht wird nie, nur archiviert; jede Änderung steht zusätzlich im Blatt „Verlauf“. Haben zwei Personen gleichzeitig denselben Eintrag geändert, überschreibt die App nichts, sondern meldet es.

## Schnellstart

**Ansehen ohne Einrichtung** (Demo mit erfundenen Daten):

```bash
python3 tools/serve.py
```

→ http://localhost:8080 öffnen → „Demo mit erfundenen Daten ansehen“.

**Einrichten mit Google:** Schritt für Schritt in **[docs/EINRICHTUNG.md](docs/EINRICHTUNG.md)**. Kurz:

1. Google-Gruppe `vorstand@…` und geteilte Ablage „Vorstand“ anlegen, Vorstandskalender für die Gruppe freigeben.
2. In der Google Cloud Console eine OAuth-Client-ID (Webanwendung, intern) anlegen.
3. GitHub Pages einschalten (Settings → Pages → „GitHub Actions“); jeder Push auf `main` veröffentlicht die App.
4. In der App unter **Einrichtung**: Client-ID, Tabellen, Kalender, Protokoll-Dokument und Ordner eintragen, „Vorstand-Daten“ und Protokoll-Dokument neu anlegen, prüfen, `config_vorstand.json` in die Ablage legen und `config.js` ins Repository.
5. Die Kassenwarte richten `apps-script/Finanzuebersicht.gs` in ihren Kassenbüchern ein; ein Verband ohne Kassenbuch in Google Tabellen trägt einmal im Jahr seine Jahresabrechnung ins Blatt „Jahre“ ein ([EINRICHTUNG.md](docs/EINRICHTUNG.md), Abschnitt 6a). Der Kassenwart des AHV lässt die Kontoauszüge der Postbank einlesen (`apps-script/Kontoauszuege.gs` mit `PdfText.gs`, Abschnitt 6b) – oder liest den Auszug und dazwischen die Umsätze direkt in der App ein (Finanzen → „Kontoauszug einlesen“, Abschnitt 6c).

**Prüfen:**

```bash
for t in tests/*.test.mjs; do node "$t"; done   # Wächter, Tabellen-Schicht, Logik, Zimmer, Protokoll-Dokument, Backend, Finanzen, Kontoauszüge
python3 tests/klicktest.py                       # die ganze App im Browser (Playwright)
```

Dieselben Tests laufen bei jedem Pull Request automatisch (GitHub Actions); veröffentlicht wird nur, wenn sie grün sind.

## Dokumentation

- [docs/EINRICHTUNG.md](docs/EINRICHTUNG.md) – Einrichtung, Amtswechsel, Fehlerbehebung (für Admins)
- [docs/ENTWICKLUNG.md](docs/ENTWICKLUNG.md) – Aufbau, Datenmodell, Wächter, Schnittstellen, Tests, offene Punkte
- [docs/ENTSCHEIDUNGEN.md](docs/ENTSCHEIDUNGEN.md) – Entwicklungsentscheidungen V1–V30 mit Begründung
- [docs/LOESUNGSVORSCHLAG.md](docs/LOESUNGSVORSCHLAG.md) – Lösungsvorschlag für den Vorstand mit offenen Fragen
- [AGENTS.md](AGENTS.md) / [CLAUDE.md](CLAUDE.md) – verbindliche Kurzregeln für KI-Assistenten
- [apps-script/Finanzuebersicht.gs](apps-script/Finanzuebersicht.gs) – für die Kassenwarte: schreibt täglich die Summen in die Finanzübersicht
- [apps-script/Kontoauszuege.gs](apps-script/Kontoauszuege.gs) mit [apps-script/PdfText.gs](apps-script/PdfText.gs) – für den Kassenwart des AHV: liest die Kontoauszüge der Postbank ins Kassenbuch (die App liest Auszüge mit demselben Code, `tools/kontoauszug_modul.py`)
- [config_vorstand.beispiel.json](config_vorstand.beispiel.json) – Vorlage für die private Konfiguration

## Technik in Kürze

Progressive Web App ohne Build-Schritt und ohne eigenen Server · Google Sheets, Calendar, Drive (nur lesen) und People API · OAuth 2.0 · Schreibschutz im Code · ein Backend für Google und Demo, die Demo läuft gegen einen Nachbau der Google-APIs mit demselben Wächter · startet aus dem Speicher und ist offline lesbar (Service Worker, V18) · Schriften lokal (DSGVO) · automatische Tests: 1083 Prüfungen mit Node, 485 im Klicktest. Entstanden aus der Mitglieder-App der Frankonia-Brunonia.

## Lizenzen

App-Code: für die Frankonia-Brunonia erstellt. Schriften Raleway und UnifrakturMaguntia (SIL Open Font License), Lizenztexte in `assets/fonts/`. Symbole angelehnt an Feather Icons (MIT). Alle Personen, Termine, Beträge und Zimmer im Demo-Modus sind frei erfunden.
