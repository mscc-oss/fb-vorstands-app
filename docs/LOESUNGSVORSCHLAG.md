# Vorstands-App der Frankonia-Brunonia – Architektur und Lösungsvorschlag

Stand: 22.12.2026 · **umgesetzt** (Abschnitt 7) · die offenen Fragen in Abschnitt 8 klärt der Vorstand

Dieses Dokument ist die Abstimmungsfassung für den Vorstand. Technische Einzelheiten stehen in [ENTWICKLUNG.md](ENTWICKLUNG.md), die Entscheidungen mit Begründung in [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md), die Einrichtung in [EINRICHTUNG.md](EINRICHTUNG.md).

## 1. Ziel

Eine App, mit der der Vorstand seine Aufgaben managt und den Überblick über den Bund behält:

| Bereich | Was die App leistet |
|---|---|
| **Cockpit** | Startseite: meine offenen Aufgaben, nächste Vorstandssitzung mit Tagesordnung, Fristen der nächsten 30 Tage, Kassenstände AHV/HBV, belegte und freie Zimmer, nächste Termine; dazu „Bund in Zahlen“ als Grafiken: Nachwuchs je Jahr, Altersstruktur mit der Lebenserwartung, Keilbedarf nach der Sterbetafel des Statistischen Bundesamts; Mitgliederstruktur: Alte Herren je Aktivem heute und in zehn Jahren, Wohnorte nach Region, Berufsfelder – ein Tipp zeigt die Mitglieder dort |
| **Mitglieder** | Zahlen nach Status (Aktivitas, Altherrenschaft …), runde Geburtstage und Bundesjubiläen, Suche im Adressverzeichnis mit vorgefertigten Filtern (Gruppe, Geburtstag bald, Jubiläum, am Ort, ohne E-Mail oder Anschrift, Dekaden für Alter, aktiv und AH seit, Wohnregion, Berufsfeld); je Person alle Angaben – Kontakt, Anschrift, Geburtstag, Rezeption, aktiv, AH seit, Kneipname, Beruf und weitere Spalten, ohne Bank- und Beitragsdaten; Verstorbene (Spalte „verstorben“ mit „x“) ausgeblendet – nur lesend |
| **Finanzen AHV/HBV** | Kontostand, Einnahmen und Ausgaben nach Kategorie und Jahr, Zahl und Summe der offenen Beiträge oder Darlehen, der Verlauf der Jahre als Grafik – aus einer Finanzübersicht, die ein kleines Skript täglich aus den Kassenbüchern erzeugt (ein Verband ohne Kassenbuch in Google Tabellen trägt einmal im Jahr seine Jahresabrechnung ein); ins Kassenbuch des AHV kommen die Buchungen aus den Kontoauszügen der Postbank; den aktuellen Kontostand gibt es auch, indem man den PDF-Auszug in der App einliest – und dazwischen laufend die Umsätze aus dem Online-Banking als PDF; gelesen nur auf dem Gerät, gespeichert nur Saldo und Summen, nichts zählt doppelt; daraus das Konto im Verlauf: Kontostand je Monat, Einnahmen und Ausgaben je Monat und nach Kategorien – nach eingebauten und eigenen Stichworten je Kasse, gepflegt in der App. Wer die Finanzen in Google nicht öffnen darf (Aktivenvorstand), nutzt die App ohne sie |
| **Aufgaben** | Wer macht was bis wann; Liste nach Fälligkeit, Filter nach Bereich, „meine“ und „erledigt“; mehrere Aufgaben in einem Fenster, direkt aus dem Protokoll anlegen |
| **Termine & Fristen** | Vorstandskalender (Sitzungen, Fristen wie Vereinsregister, Steuer, Versicherungen, DS-Meldungen) plus die Termine der Verbindung zum Mitlesen; wiederkehrende Fristen rücken nach „Erledigt“ weiter |
| **Sitzungen** | Neue Sitzung samt Tagesordnung in einem Fenster; Punkte einreichen ohne Dialog (jeder im Vorstand); Notizen schreiben alle gemeinsam in ein fortlaufendes Protokoll-Dokument (Google Docs), in das die App je Sitzung einen Abschnitt setzt; Anwesenheit und je TOP Ergebnis, Beschlüsse und Aufgaben in einem Fenster – die App trägt sie ins Dokument ein; dazu die Druckansicht und ein durchsuchbares Beschlussbuch; im Kalendertermin steht die Tagesordnung |
| **Vermietungen** | Die Zimmer im Haus wie in der bisherigen Zimmerliste: Bewohner, Mietbeginn und -ende, Miete, Nebenkosten, Internet, Warmmiete, Kaution, Nachmieter, Anmerkungen und Verweis auf den Vertrag in Drive. Die bisherige Liste wird einmal übernommen; Räume für Veranstaltungen führt die App nicht |

Annahme zu den Kürzeln: **AHV** = Altherrenverband, **HBV** = Hausbauverein (bitte korrigieren, falls anders).

## 2. Grundentscheidungen

**V1 · Eigenständige App, gleicher Unterbau.** Die Vorstands-App hat ein eigenes Repository, eine eigene Adresse und eine eigene OAuth-Client-ID. Aus der Mitglieder-App übernommen sind Anmeldung, Google-Zugriffe, das Wächter-Prinzip, sicheres HTML, Router, Darstellung und Schriftgröße sowie die private Konfiguration in Drive. Entfernt sind Liedermappe, Galerie, Forum, Bundesbote, DS-Zeitung, Chat, Bierjunge, Einladungen und vorerst Push (später für Aufgaben und Fristen denkbar). Die Mitglieder-App behält ihre schmalen Rechte; an ihr ändert sich nichts.

**V2 · Die Daten gehören dem Verein, nicht dem Amtsinhaber.** Alles liegt in einer **geteilten Ablage „Vorstand“** im Workspace. Mitglied der Ablage ist die Google-Gruppe `vorstand@…` mit der Rolle „Mitbearbeiter“ – seit V30 auch `aktivenvorstand@…`; die Finanzen liegen dann in einer eigenen Ablage nur für `vorstand@…`. Beim Amtswechsel wird nur die Gruppe gepflegt; Dateien, Kalender und Verlauf bleiben.

**V3 · Google Tabellen als Datenbank, kein eigener Server.** Eine Tabelle „Vorstand-Daten“ mit je einem Blatt pro Bereich (Abschnitt 4). Das kostet nichts, braucht keinen Server, bleibt im Notfall direkt in Google Tabellen lesbar und korrigierbar und hat Googles Versionsverlauf. Einige tausend Zeilen je Blatt sind problemlos; für einen Vorstand reicht das auf Jahrzehnte.

**V4 · Schreiben ja – aber nur in wenige Ziele.** Geschrieben wird **ausschließlich** in die Tabelle „Vorstand-Daten“ (nur Werte, nur ganze einzelne Zeilen, nur Blätter aus dem Schema), nach denselben Regeln in „Vorstand-Finanzen“ (V30), in den Vorstandskalender und – seit V16 – in die eigenen Abschnitte des Protokoll-Dokuments. Google Drive liest die App nur. Adressverzeichnis, Kassenbücher, Finanzübersicht und der Kalender der Verbindung bleiben auch technisch nur lesbar – im Code gesperrt, gleich welche Rechte das Konto bei Google hat. Das gilt auch für Kassenwarte und Schriftwart, die ihre Tabellen in Google selbst bearbeiten dürfen: aus der App heraus nicht.

**V5 · Notizen gehören zur Sitzung, das Protokoll entsteht daraus.** Ergebnisse und Beschlüsse werden je TOP in „Vorstand-Daten“ festgehalten. Daraus zeigt die App das Protokoll als Druckansicht (drucken oder als PDF sichern). Verträge legt der Hauswart wie gewohnt in Drive ab; die App verweist nur darauf. *Geändert durch V16:* Notizen je TOP entfallen – der Vorstand schreibt gemeinsam in ein fortlaufendes Google-Dokument, und die App setzt dort je Sitzung einen Abschnitt mit Tagesordnung, Anwesenden, Ergebnissen, Beschlüssen und Aufgaben.
*Warum nicht direkt aus der App?* Mit `drive.file` darf eine App nur in Dateien und Ordner schreiben, die das jeweilige Konto selbst mit ihr angelegt hat – in einen vorhandenen Ordner der Ablage also nicht. Möglich wäre das nur mit dem vollen Drive-Zugriff oder dem Google Picker (fremde Skripte, CSP lockern). Beides hat die Mitglieder-App bewusst ausgeschlossen; die Vorstands-App hält es genauso.

**V6 · Finanzen nur lesen – und nur Summen.** Die Kassenbücher von AHV und HBV bleiben, wo und wie sie sind, gepflegt von den Kassenwarten und nur für sie (und den Vorsitz) freigegeben. Ein kleines Skript im jeweiligen Kassenbuch (`Finanzuebersicht.gs`) schreibt täglich Kontostand, Summen je Kategorie und Jahr und Anzahl und Summe offener Beiträge in die Tabelle „Finanzübersicht“ in der Ablage – ohne Einzelbuchungen und ohne Namen. Die App liest nur diese Übersicht (seit V25 dazu einen Kontoauszug, den jemand einliest – nur auf dem Gerät, gespeichert werden nur die Summen). Grund: Wer eine Tabelle lesen darf, kann alles darin lesen; Ausblenden in der App wäre kein Schutz. Wer das Kassenbuch selbst lesen darf, öffnet es über den Link in der App.

**V7 · Online schreiben, offline lesen.** Gelesenes wird zwischengespeichert, Änderungen gehen nur online hinaus. So gibt es keine Konflikte durch spät nachgereichte Offline-Änderungen.

Bei der Umsetzung kamen hinzu: **V8** ein Backend für Google und Demo, **V9** Zugang über die private Konfiguration, **V10** die Einrichtung legt höchstens eine Tabelle an, **V11** Sitzungen und Fristen in Tabelle und Kalender zugleich, **V12** Zimmerliste statt einzelner Mietverhältnisse, **V13** Updates ohne Ausfall (Zwischenspeicher, fehlende Blätter), **V14** eine fehlerhafte Konfiguration sperrt niemanden aus, **V15** wenige Klicks (Zusammengehöriges in einem Fenster), **V16** ein fortlaufendes Protokoll-Dokument für die gemeinsamen Notizen, **V17** automatische Tests vor jeder Veröffentlichung, **V18** schneller Start aus dem Speicher und weniger Wege übers Netz beim Speichern, **V19** alle Angaben je Mitglied ohne Bank- und Beitragsdaten, **V20** Bund in Zahlen im Cockpit (Nachwuchs, Altersstruktur, Keilbedarf nach der Sterbetafel), **V21** Verlauf der Jahre in den Finanzen, auch aus der Jahresabrechnung eines Verbands ohne Kassenbuch in Google Tabellen, **V22** Mitgliederstruktur im Cockpit (Alte Herren je Aktivem, Wohnorte, Berufe) mit dem Weg zur gefilterten Liste, **V23** Startbild mit dem Wappen wie ein Film-Intro, nach der Größe des Bildschirms, **V24** Kontoauszüge der Postbank ins Kassenbuch – die App bleibt bei Summen, **V25** den Kontoauszug in der App einlesen: gelesen auf dem Gerät, gespeichert nur Saldo und Summen, **V26** das Konto im Verlauf: Summen je Monat und Kategorie, die Verwendungszwecke bleiben auf dem Gerät, **V27** die Umsätze laufend einlesen: die neueste Liste ersetzt die vorige, Eingelesenes schneidet die App ab, **V28** eigene Stichworte je Kasse in der App – nach älteren eingeordnete Auszüge nennt sie und liest sie auf Wunsch neu ein, **V29** nach einem Update bleibt jede offene Seite bis zum Neuladen bei ihrer Version, nie gemischte Dateien, **V30** Finanzen in einer eigenen Tabelle: Der Aktivenvorstand nutzt die App, ohne sie zu sehen – die Sperre setzt die Freigabe in Google – siehe [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md).

## 3. Aufbau

```mermaid
flowchart LR
  subgraph Geraet["Gerät – PWA ohne Build"]
    V[Ansichten] --> B[VorstandBackend]
    B --> T[Tabellen-Schicht]
    T --> A{{anfrage}}
    B --> A
    A -->|Google| C["api() mit Wächter"]
    A -->|Demo, Tests| N["Google-Nachbau mit Wächter"]
  end
  subgraph Ablage["Geteilte Ablage „Vorstand“ – Gruppe vorstand@"]
    VD[(Vorstand-Daten)]
    PR[Protokolle / Verträge]
    PD[Protokoll-Dokument]
    CFG[config_vorstand.json]
  end
  subgraph Finanzen["Geteilte Ablage „Vorstand-Finanzen“ – nur vorstand@"]
    VF[(Vorstand-Finanzen)]
    FU[(Finanzübersicht)]
  end
  C -->|lesen + schreiben| VD
  C -->|"lesen + schreiben, nur mit Freigabe"| VF
  C -->|lesen + schreiben| VK[Vorstandskalender]
  C -->|lesen + eigene Abschnitte| PD
  C -->|nur lesen| FU
  C -->|nur lesen| PR
  C -->|nur lesen| AV[(Adressverzeichnis)]
  C -->|nur lesen| VBK[Kalender der Verbindung]
  KB[(Kassenbücher AHV / HBV)] -.->|Finanzuebersicht.gs, täglich| FU
  BA[Kontoauszüge der Postbank] -.->|Kontoauszuege.gs, nachts| KB
  BA -.->|Auszug oder Umsätze in der App einlesen: nur Summen nach Vorstand-Finanzen, V25, V27, V30| C
```

**Ansichten** kennen nur das Backend. Das **Backend** (`js/backend/backend.js`) übersetzt in Google-Aufrufe; jeder ändernde Aufruf geht durch den **Wächter** (`js/vorstand/waechter.js`) – mit Google über `api()` in `js/google/client.js`, in der Demo über einen Nachbau der Google-APIs, der denselben Wächter benutzt. Die **Tabellen-Schicht** (`js/vorstand/tabelle.js`) behandelt die Blätter von „Vorstand-Daten“ wie Datensätze – lesen, anlegen, ändern, archivieren – und schreibt dabei genau so, wie der Wächter es zulässt.

### Berechtigungen (OAuth-Scopes)

| Scope | Wozu | Begrenzt durch |
|---|---|---|
| `openid email profile` | Anmeldung | – |
| `drive.readonly` | Konfiguration, Adressverzeichnis, Finanzübersicht, Protokolle und Verträge lesen | nur lesen |
| `spreadsheets` | in „Vorstand-Daten“ und „Vorstand-Finanzen“ schreiben | Wächter: nur diese Tabellen, jede nur mit ihren Blättern, nur Werte, nur ganze einzelne Zeilen ab Zeile 2, „Verlauf“ nur anhängen |
| `calendar.events` | Sitzungen, Fristen und Termine eintragen, eigene Zu-/Absage | Wächter: nur der Vorstandskalender bzw. die eigene Antwort |
| `documents` | je Sitzung einen Abschnitt im Protokoll-Dokument anlegen und Tagesordnung, Anwesende, Ergebnisse, Beschlüsse und Aufgaben eintragen (V16) | Wächter: nur das eingetragene Dokument; nur Text anhängen und die eigenen benannten Bereiche neu füllen, nie löschen; keine Bilder, Tabellen oder Links |
| `directory.readonly` | Namen und Fotos | nur lesen |

Kein `drive.file` und kein voller Drive-Zugriff: Die App legt in Drive nichts an (außer auf Knopfdruck in der Einrichtung eine leere Tabelle und ein leeres Protokoll-Dokument). Auch für `documents` gilt: Google kennt keinen Scope „nur dieses eine Dokument“ – den Rahmen setzt der Wächter. `spreadsheets` ist der eine echte Zuwachs gegenüber der Mitglieder-App. Google kennt keinen Scope „nur diese eine Tabelle“, und `drive.file` reicht hier nicht, weil mehrere Konten in dieselbe Tabelle schreiben (es gilt nur für das Konto, das sie mit der App angelegt hat). Darum zählen hier der Wächter, abgesichert durch Tests, und die strenge CSP aus der Mitglieder-App, die fremden Code gar nicht erst ausführt.

### Zugang

Anmelden können sich nur Konten der Domain. Nach der Anmeldung prüft die App, ob sie `config_vorstand.json` aus der geteilten Ablage lesen kann – das können nur Mitglieder der Gruppen `vorstand@` und `aktivenvorstand@`. Ob jemand die Finanzen sieht, entscheidet die Freigabe von „Vorstand-Finanzen“: Ohne sie zeigt die App keinen Menüpunkt und keine Kassenstände (V30). Wer nicht dazugehört, sieht „Diese App ist dem Vorstand vorbehalten“. Die eigentliche Absicherung sind die Google-Freigaben, nicht die Oberfläche.

### Rollen

In der Konfiguration steht je E-Mail-Adresse das Amt (z. B. „x – Sprecher“, „Kassenwart AHV“, „Hauswart“). Die App zeigt es im Cockpit, bei Zuständigkeiten und in der Anwesenheit; wer Admin ist, regelt die Liste `admins`. Was jemand sehen darf, regeln allein die Freigaben in Google (V6).

## 4. Datenmodell (Tabellen „Vorstand-Daten“ und „Vorstand-Finanzen“)

Kontoauszuege und Stichworte liegen mit einem eigenen Verlauf in „Vorstand-Finanzen“ (V30), alles andere in „Vorstand-Daten“.

Jedes Blatt beginnt mit den Spalten `id`, `erstellt`, `erstelltVon`, `geaendert`, `geaendertVon`, `archiviert`, danach folgen die fachlichen Spalten; Zeile 1 enthält die Spaltennamen. Gelöscht wird nie, nur archiviert – so bleiben Zeilen stabil und der Verlauf nachvollziehbar. Die verbindliche Fassung steht in `js/vorstand/schema.js`.

| Blatt | Fachliche Spalten |
|---|---|
| **Aufgaben** | titel, beschreibung, verantwortlich (E-Mail), bereich (Aktivitas/AHV/HBV/Haus/Allgemein), faellig, status (offen/in Arbeit/erledigt), prioritaet (niedrig/normal/hoch), sitzungId, topId |
| **Sitzungen** | titel, art (Vorstand/AHV/HBV/Konvent), beginn, ort, kalenderId, protokollId (Link zum Abschnitt im Protokoll-Dokument, V16), status (geplant/eingeladen/durchgeführt/protokolliert), anwesend |
| **Tagesordnung** | sitzungId, nr, titel, eingereichtVon, dauerMin, beschreibung, notizen (nur noch ältere Einträge, V16), ergebnis |
| **Beschluesse** | sitzungId, topId, text, ja, nein, enthaltung, angenommen |
| **Zimmer** | zimmer, lage, flaeche, art (Mietzimmer/Gästezimmer), bewohntVon, mietbeginn, mietende, miete, nebenkosten, internet, kaution, folgemieter, folgeAb, vertragId (Datei in Drive, nur verlinkt), anmerkungen – Warmmiete rechnet die App |
| **Fristen** | titel, bereich, faellig, wiederholung (keine/monatlich/vierteljährlich/halbjährlich/jährlich), verantwortlich, kalenderId, erledigtAm |
| **Kontoauszuege** | verband (AHV/HBV), konto (letzte vier Stellen der IBAN), auszug (Nummer, bei Umsätzen „Umsätze TT.MM.JJJJ HH:MM“), von, bis, alterSaldo, neuerSaldo, einnahmen, ausgaben, buchungen (Anzahl), kategorien (Summen je Kategorie), regeln (Stand der Stichworte) – je Auszug und Monat, nur Summen (V25–V28) |
| **Stichworte** | verband (AHV/HBV), kategorie, stichworte, nur (Einnahmen/Ausgaben) – eigene Stichworte je Kasse für die Kategorien; Wörter, keine Namen (V28) |
| **Verlauf** | wann, wer, blatt, datensatz, aktion, vorher, nachher – ohne Verwaltungsspalten, nur anhängen, nur geänderte Felder |

**Schreiben ohne Überraschungen** (umgesetzt in `js/vorstand/tabelle.js`):
- Neue Zeilen werden angehängt, Änderungen schreiben genau die eine ganze Zeile; jede Änderung landet zusätzlich in „Verlauf“.
- **Gleichzeitiges Bearbeiten:** Vor dem Ändern liest die App die Zeile frisch und vergleicht `geaendert` mit dem Stand, den man bearbeitet hat. Hat jemand anderes inzwischen gespeichert, meldet sie einen Konflikt und zeigt den aktuellen Stand, statt still zu überschreiben.
- **Sortieren in Google schadet nicht:** Die App findet Zeilen über ihre `id` und prüft sie vor dem Schreiben. Filteransichten sind trotzdem die bessere Wahl.
- **Immer roh (RAW):** Ein Titel wie `=IMPORTDATA(…)` bleibt Text und wird nie zur Formel.
- **Prüfung vor dem Schreiben:** Pflichtfelder und feste Wertelisten prüft die App, bevor etwas geschrieben wird; passt die Kopfzeile eines Blatts nicht zum Schema, meldet sie das, statt Werte in falsche Spalten zu legen.

**Mitglieder** liest die App aus dem Adressverzeichnis (wie die Mitglieder-App). **Finanzen** liest sie aus der Tabelle „Finanzübersicht“, die `Finanzuebersicht.gs` füllt – und für einen Verband ohne Kassenbuch in Google Tabellen einmal im Jahr ein Mensch aus der Jahresabrechnung (V21):

| Blatt | Spalten |
|---|---|
| **Stand** | verband (AHV/HBV), stand (Datum), kontostand, einnahmenJahr, ausgabenJahr, offeneBeitraege (Anzahl), offenerBetrag |
| **Kategorien** | verband, jahr, kategorie, einnahmen, ausgaben |
| **Jahre** (freiwillig, von Hand) | verband, jahr, kontostand und darlehen am 31.12., einnahmen, ausgaben (leer: aus den Kategorien) |

Welche Spalten des Kassenbuchs Datum, Betrag (eine Spalte mit Vorzeichen oder Einnahme/Ausgabe getrennt) und Kategorie enthalten, trägt der Kassenwart oben im Skript ein (`EINSTELLUNGEN`) – das Skript läuft in seinem Konto neben seinen Daten und braucht die Konfiguration des Vorstands nicht.

**Kontoauszüge (V24):** Das Konto des AHV liegt bei der Postbank. Statt die Bank an die App anzuschließen (Freigaben bei Dritten, Einzelbuchungen mit Namen), liest ein zweites Skript im Kassenbuch die monatlichen Kontoauszüge (PDF, wahlweise CSV) aus einem Ordner des Kassenwarts ein: jede Buchung eine Zeile, die Kategorie vorgeschlagen, übernommen nur, wenn alter Saldo und Buchungen den neuen Saldo ergeben, nichts doppelt, Lücken gemeldet. Danach steht die Finanzübersicht auf dem Ende des letzten Auszugs – in die App kommen weiter nur Summen.

**Kontoauszug in der App (V25):** Für den aktuellen Kontostand braucht es das Skript nicht. Unter „Finanzen“ liest jede Kasse den PDF-Auszug der Postbank ein – mit demselben Code wie das Skript, aber nur auf dem Gerät; die Datei wird nirgends hochgeladen. Gespeichert wird nur Saldo und Summen je Auszug (Blatt „Kontoauszuege“ in „Vorstand-Finanzen“), nach derselben Prüfung auf den Cent; derselbe Auszug zweimal und Überschneidungen werden erkannt. Ist der Auszug jünger als das Kassenbuch, zeigen Karte und Cockpit seinen Stand. Aktuell ist das so oft, wie die Postbank Auszüge schickt – auf Wunsch wöchentlich oder buchungstäglich.

**Konto im Verlauf (V26):** Beim Einlesen teilt die App den Auszug je Monat und ordnet jede Buchung nach Stichworten in Verwendungszweck, Vorgang und Gegenseite einer Kategorie zu (Mitgliedsbeiträge, Spenden, Verbandsbeiträge, Veranstaltungen, Bankgebühren …) – auf dem Gerät. Gespeichert werden nur die Summen je Monat und Kategorie. „Finanzen“ zeigt daraus je Kasse den Kontostand am Monatsende, Einnahmen und Ausgaben je Monat und die Kategorien als Balken; ein Tipp auf eine Kategorie zeigt sie je Monat.

**Umsätze laufend einlesen (V27):** Zwischen zwei Auszügen liest „Kontoauszug einlesen“ auch die Umsätze, die das Online-Banking für einen frei gewählten Zeitraum als PDF ausgibt – etwa jede Woche „ab dem Monatsersten bis heute“. Jede neue Liste ersetzt die vorige, der Monatsauszug später alle Listen des Monats; ein Zeitraum, der vor dem Eingelesenen beginnt, zählt erst danach. Entschieden wird am Kontostand auf den Cent: Was nicht zusammenpasst, wird nicht gespeichert. Den Tag, an dem eine Liste erstellt wurde, kennt sie nur bis zur Uhrzeit – die App hält ihn getrennt, damit eine spätere Liste ihn ergänzt. Gespeichert bleiben nur Summen.

**Eigene Stichworte (V28):** Was die eingebauten Stichworte nicht kennen, ordnet jede Kasse mit eigenen ein: im Fenster „Stichworte“ eine Zeile je Kategorie („Grillfest, Weinprobe“ → „Feste“). Sie gelten vor den eingebauten, das längste passende gewinnt. Weil die App keine Buchungen speichert, gelten neue Stichworte ab dem nächsten Einlesen; Auszüge, die nach älteren eingeordnet sind, nennt „Konto AHV“ und liest sie auf Wunsch neu ein. Gespeichert werden nur die Stichworte – keine Namen von Personen.

## 5. Wächter-Regeln

Erlaubt ist nur, was hier steht – alles andere wird vor dem Absenden blockiert:

1. **Tabellen „Vorstand-Daten“ und „Vorstand-Finanzen“** – jede nur mit ihren eigenen Blättern aus dem Schema, nur Werte, immer roh (`valueInputOption=RAW`):
   - neue Zeilen anhängen (`values:append` mit `insertDataOption=INSERT_ROWS`), auch in „Verlauf“
   - genau eine ganze Zeile ab Zeile 2 überschreiben (`values/<Blatt>!A<n>:<Spalte><n>`, mehrere solche auch gebündelt per `values:batchUpdate`) – nie die Kopfzeile, nie „Verlauf“
   - kein Leeren (`:clear`, `batchClear`), kein Umbau der Tabelle (`spreadsheets:batchUpdate`)
   - eine **neue Tabelle** oder in der eingetragenen Tabelle **fehlende Blätter samt Kopfzeile** nur in der Einrichtung, auf Knopfdruck eines Admins („Neu anlegen“, „Tabelle ergänzen“)
2. **Kalender:** Termine anlegen, ändern und löschen nur im Vorstandskalender; im eigenen Kalender nur die eigene Zu-/Absage (nur die Teilnehmerliste). Keine Kalender anlegen oder löschen, keine Freigaben, kein Verschieben in andere Kalender.
3. **Protokoll-Dokument (V16):** nur das eingetragene Dokument; Text nur einfügen, nie löschen; nur die Formate Text, Überschrift und fett/kursiv; die eigenen benannten Bereiche („fbv:…“) anlegen und neu füllen; geändert wird nur auf dem gelesenen Stand. Ein leeres Dokument anlegen nur in der Einrichtung, nur mit Titel.
4. **Google Drive:** nichts – weder anlegen noch ändern, kopieren oder freigeben.
5. **Konfiguration:** Ist eine Nur-lesen-Ressource (Adressverzeichnis, Kassenbücher, Finanzübersicht, Verbindungskalender) als Ziel eingetragen, startet die App nicht.

Getestet ohne Browser mit Node (`tests/*.test.mjs`, 1083 Prüfungen, darunter jede Wächter-Regel erlaubt und gesperrt) und im Browser mit einem Klicktest über alle Seiten und Abläufe auf Handy, Tablet und Computer (485 Prüfungen, keine einzige blockierte Anfrage, dazu der Service Worker wie veröffentlicht). Beides läuft bei jedem Pull Request automatisch; veröffentlicht wird nur, wenn alles grün ist (V17).

## 6. Datenschutz

Der Vorstand verarbeitet diese Daten ohnehin; neu ist nur der Ort. Zu ergänzen sind ein Eintrag im Verzeichnis der Verarbeitungstätigkeiten (Vorstands-App, Zweck Vereinsverwaltung) und Löschfristen: Mieterdaten nur so weit nötig (Name, Kontakt, Vertrag) und nach Ende des Mietverhältnisses plus gesetzlicher Aufbewahrung gelöscht. Weil „Verlauf“ auch frühere Werte festhält, gelten die Fristen dort ebenso – ein Admin bereinigt ihn einmal im Jahr direkt in Google Tabellen. Beitragsstände einzelner Personen bleiben im Kassenbuch (V6); einen Kontoauszug oder die Umsätze liest die App nur auf dem Gerät und behält davon nur Saldo und Summen je Monat und Kategorie (V25, V26, V27); die eigenen Stichworte sind Wörter, keine Namen (V28). Die Finanzen sieht nur, wer sie für sein Amt braucht (V30). Eine Einwilligungsabfrage braucht es voraussichtlich nicht, Grundlage sind Mitgliedschaft bzw. Mietvertrag – bitte von den Datenschutz-Verantwortlichen bestätigen lassen.

## 7. Umsetzung

| Schritt | Inhalt | Stand |
|---|---|---|
| **0 Grundlage** | Ausmisten, neues `AGENTS.md`, Entscheidungen V1–V30, Zugangsprüfung, Demo-Daten; Schema, Wächter und Tabellen-Schicht | umgesetzt |
| **1 Aufgaben + Sitzungen** | Aufgaben, Tagesordnung, Ergebnisse und Beschlüsse je TOP, gemeinsame Notizen im fortlaufenden Protokoll-Dokument (V16), Protokoll als Druckansicht | umgesetzt |
| **2 Termine & Fristen** | Vorstandskalender, wiederkehrende Fristen, Erinnerung im Cockpit | umgesetzt |
| **3 Mitglieder + Finanzen** | Kennzahlen und alle Angaben je Person aus dem Adressverzeichnis (V19); `Finanzuebersicht.gs` in den Kassenbüchern, Übersicht in der App, Verlauf der Jahre auch aus der Jahresabrechnung (V21), Kontoauszüge der Postbank ins Kassenbuch (V24) und in der App (V25), Konto im Verlauf (V26), Umsätze laufend (V27), eigene Stichworte (V28), Zugang ohne Finanzen (V30) | umgesetzt |
| **4 Vermietungen** | Zimmerliste wie bisher, Nachmieter, Auszüge, Verweis auf Verträge; einmalige Übernahme der bisherigen Liste (V12) | umgesetzt |
| **5 Einrichtung** | Assistent: Tabellen und Kalender verbinden, „Vorstand-Daten“ aus dem Schema anlegen und prüfen, Konfiguration herunterladen | umgesetzt |

Nächster Schritt ist die Einrichtung mit dem echten Workspace ([EINRICHTUNG.md](EINRICHTUNG.md)) und eine erste Vorstandssitzung mit der App.

## 8. Offene Fragen an den Vorstand

1. Stimmen AHV = Altherrenverband und HBV = Hausbauverein? Liegen beide Kassenbücher in Google Tabellen?
2. Welche Ämter gehören zur Gruppe `vorstand@` (Aktivenvorstand, AH-Vorstand, HBV-Vorstand, Hauswart …)?
3. Wer soll Einzelbuchungen und Beitragsstände einzelner Personen sehen – nur Kassenwarte und Vorsitz?
4. Gibt es schon eine geteilte Ablage oder einen Ordner für Vorstandsunterlagen, an die wir anknüpfen?
5. ~~Welche Objekte im Haus werden vermietet?~~ Geklärt: nur Zimmer, keine Räume für Veranstaltungen; die Zimmerliste wird übernommen (V12).
6. Gibt es eine Protokollvorlage, die wir übernehmen sollen?
