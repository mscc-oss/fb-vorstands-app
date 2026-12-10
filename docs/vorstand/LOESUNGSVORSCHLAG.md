# Vorstands-App der Frankonia-Brunonia – Architektur und Lösungsvorschlag

Stand: 10.12.2026 · Entwurf zur Abstimmung im Vorstand

## 1. Ziel

Eine App, mit der der Vorstand seine Aufgaben managt und den Überblick über den Bund behält:

| Bereich | Was die App leistet |
|---|---|
| **Cockpit** | Startseite: meine offenen Aufgaben, nächste Vorstandssitzung mit Tagesordnung, Fristen der nächsten 30 Tage, Kassenstände AHV/HBV, nächste Vermietungen, Mitgliederzahlen |
| **Mitglieder** | Zahlen nach Status (Aktive, Füchse, Alte Herren …), Ämter, runde Geburtstage und Jubiläen, Suche im Adressverzeichnis – nur lesend |
| **Finanzen AHV/HBV** | Kontostand, Einnahmen und Ausgaben nach Kategorie und Jahr, Zahl der offenen Beiträge – aus einer Finanzübersicht, die ein kleines Skript täglich aus den Kassenbüchern erzeugt; nur lesend |
| **Aufgaben** | Wer macht was bis wann; Liste und Spalten (offen / in Arbeit / erledigt), Filter nach Bereich und Person; Aufgaben direkt aus einer Sitzung anlegen |
| **Termine & Fristen** | Vorstandskalender (Sitzungen, Fristen wie Vereinsregister, Steuer, Versicherungen, DS-Meldungen) plus die Termine der Verbindung zum Mitlesen |
| **Sitzungen** | Tagesordnung sammeln (jeder im Vorstand reicht TOPs ein); in der Sitzung Notizen, Beschlüsse und Aufgaben je TOP festhalten; danach das Protokoll als Druckansicht oder als Google-Dokument |
| **Vermietungen** | Belegung der Zimmer im Haus (dauerhaft) und Vermietung von Räumen für Veranstaltungen, mit Zeitraum, Miete, Kaution, Status und Verweis auf den Vertrag in Drive |

Annahme zu den Kürzeln: **AHV** = Altherrenverband, **HBV** = Hausbauverein (bitte korrigieren, falls anders).

## 2. Grundentscheidungen

**V1 · Eigenständige App, gleicher Unterbau.** Die Vorstands-App bekommt ein eigenes Repository, eine eigene Adresse und eine eigene OAuth-Client-ID. Aus der Mitglieder-App übernommen werden: Anmeldung (`auth.js`), Google-Zugriffe (`js/google/`), das Wächter-Prinzip, sicheres HTML (`html.js`), Router, Darstellung und Schriftgröße, die private Konfiguration in Drive (E43), Demo-Backend und der Google-Nachbau für Tests. Entfernt werden Liedermappe, Galerie, Forum, Bundesbote, DS-Zeitung, Bierjunge, Einladungen und vorerst Push (später für Aufgaben und Fristen denkbar). Die Mitglieder-App behält ihre schmalen Rechte; an ihr ändert sich nichts.

**V2 · Die Daten gehören dem Verein, nicht dem Amtsinhaber.** Alles liegt in einer **geteilten Ablage „Vorstand“** im Workspace. Mitglied der Ablage ist die Google-Gruppe `vorstand@…` mit der Rolle „Mitbearbeiter“. Beim Amtswechsel wird nur die Gruppe gepflegt; Dateien, Kalender und Verlauf bleiben. Das ist der wichtigste Unterschied zur Mitglieder-App, deren Dateien im eigenen Drive jedes Mitglieds liegen.

**V3 · Google Tabellen als Datenbank, kein eigener Server.** Eine Tabelle „Vorstand-Daten“ mit je einem Blatt pro Bereich (Abschnitt 4). Das kostet nichts, braucht keinen Server, bleibt im Notfall direkt in Google Tabellen lesbar und korrigierbar und hat Googles Versionsverlauf. Einige tausend Zeilen je Blatt sind problemlos; für einen Vorstand reicht das auf Jahrzehnte.

**V4 · Schreiben ja – aber nur in zwei Ziele.** Der Wächter bleibt, mit neuem Regelwerk: Geschrieben wird **ausschließlich** in die Tabelle „Vorstand-Daten“ (nur Werte, nur ganze einzelne Zeilen, nur Blätter aus dem Schema) und in den Vorstandskalender. Google Drive liest die App nur. Adressverzeichnis, Kassenbücher, Finanzübersicht und der Kalender der Verbindung bleiben auch technisch nur lesbar – im Code gesperrt, gleich welche Rechte das Konto bei Google hat. Das gilt auch für Kassenwarte und Schriftwart, die ihre Tabellen in Google selbst bearbeiten dürfen: aus der App heraus nicht.

**V5 · Notizen gehören zur Sitzung, das Protokoll entsteht daraus.** Notizen, Ergebnisse und Beschlüsse werden je TOP in „Vorstand-Daten“ festgehalten. Daraus zeigt die App das Protokoll als Druckansicht (drucken oder als PDF sichern). Wer zusätzlich ein Google-Dokument im Ordner „Protokolle“ möchte, nimmt das optionale Skript `Protokoll.gs`: Es läuft wie `Einwilligungen.gs` im Konto eines Verantwortlichen und legt das Dokument aus der Vorlage an, sobald eine Sitzung auf „protokolliert“ steht. Verträge legt der Hauswart wie gewohnt in Drive ab; die App verweist nur darauf.
*Warum nicht direkt aus der App?* Mit `drive.file` darf eine App nur in Dateien und Ordner schreiben, die das jeweilige Konto selbst mit ihr angelegt hat – in einen vorhandenen Ordner der Ablage also nicht. Möglich wäre das nur mit dem vollen Drive-Zugriff oder dem Google Picker (fremde Skripte, CSP lockern). Beides hat die Mitglieder-App bewusst ausgeschlossen (E46, Foto-Upload); die Vorstands-App hält es genauso.

**V6 · Finanzen nur lesen – und nur Summen.** Die Kassenbücher von AHV und HBV bleiben, wo und wie sie sind, gepflegt von den Kassenwarten und nur für sie (und den Vorsitz) freigegeben. Ein kleines Skript im jeweiligen Kassenbuch (`Finanzuebersicht.gs`) schreibt täglich Kontostand, Summen je Kategorie und Jahr und die Zahl offener Beiträge in die Tabelle „Finanzübersicht“ in der Ablage – ohne Einzelbuchungen und ohne Namen. Die App liest nur diese Übersicht. Grund: Wer eine Tabelle lesen darf, kann alles darin lesen; Ausblenden in der App wäre kein Schutz. Wer das Kassenbuch selbst lesen darf, sieht in der App zusätzlich die Einzelheiten.

**V7 · Online schreiben, offline lesen.** Gelesenes wird zwischengespeichert (wie in der Mitglieder-App), Änderungen gehen nur online hinaus. So gibt es keine Konflikte durch spät nachgereichte Offline-Änderungen.

## 3. Aufbau

```mermaid
flowchart LR
  subgraph Geraet["Gerät – PWA ohne Build"]
    V[Ansichten] --> B[Backend-Schnittstelle]
    B --> D[Demo-Backend]
    B --> G[Google-Backend]
    G --> T[Tabellen-Schicht]
    T --> W{Wächter}
    G --> W
  end
  subgraph Ablage["Geteilte Ablage „Vorstand“ – Gruppe vorstand@"]
    VD[(Vorstand-Daten)]
    FU[(Finanzübersicht)]
    PR[Protokolle / Verträge]
    CFG[config_vorstand.json]
  end
  W -->|lesen + schreiben| VD
  W -->|lesen + schreiben| VK[Vorstandskalender]
  W -->|nur lesen| FU
  W -->|nur lesen| PR
  W -->|nur lesen| AV[(Adressverzeichnis)]
  W -->|nur lesen| VBK[Kalender der Verbindung]
  KB[(Kassenbücher AHV / HBV)] -.->|Finanzuebersicht.gs, täglich| FU
  VD -.->|Protokoll.gs, optional| PR
```

Schichten wie in der Mitglieder-App: **Ansichten** kennen nur die Backend-Schnittstelle; das **Google-Backend** übersetzt in API-Aufrufe; jeder ändernde Aufruf geht durch den **Wächter** – in der App über `api()` in `js/google/client.js`, das vor jedem Absenden prüft (dort ersetzt `js/vorstand/waechter.js` in Schritt 0 den `guard.js` der Mitglieder-App). Neu ist die **Tabellen-Schicht** (`js/vorstand/tabelle.js`): Sie behandelt die Blätter von „Vorstand-Daten“ wie Datensätze – lesen, anlegen, ändern, archivieren – und schreibt dabei genau so, wie der Wächter es zulässt.

### Berechtigungen (OAuth-Scopes)

| Scope | Wozu | Begrenzt durch |
|---|---|---|
| `openid email profile` | Anmeldung | – |
| `drive.readonly` | Konfiguration, Adressverzeichnis, Finanzübersicht, Protokolle und Verträge lesen | nur lesen |
| `spreadsheets` | in „Vorstand-Daten“ schreiben | Wächter: nur diese Tabelle, nur Werte, nur ganze einzelne Zeilen ab Zeile 2, „Verlauf“ nur anhängen |
| `calendar.events` | Sitzungen und Fristen eintragen, eigene Zu-/Absage | Wächter: nur der Vorstandskalender bzw. die eigene Antwort |
| `directory.readonly` | Namen und Fotos | nur lesen |

Kein `drive.file` und kein voller Drive-Zugriff: Die App legt in Drive nichts an. `spreadsheets` ist der eine echte Zuwachs gegenüber der Mitglieder-App. Google kennt keinen Scope „nur diese eine Tabelle“, und `drive.file` reicht hier nicht, weil mehrere Konten in dieselbe Tabelle schreiben (es gilt nur für das Konto, das sie mit der App angelegt hat). Darum zählen hier der Wächter, abgesichert durch Tests, und die strenge CSP aus der Mitglieder-App, die fremden Code gar nicht erst ausführt.

### Zugang

Anmelden können sich nur Konten der Domain. Nach der Anmeldung prüft die App, ob sie `config_vorstand.json` aus der geteilten Ablage lesen kann – das können nur Mitglieder der Gruppe `vorstand@`. Wer nicht dazugehört, sieht „Diese App ist dem Vorstand vorbehalten“. Die eigentliche Absicherung sind die Google-Freigaben, nicht die Oberfläche.

### Rollen

In der Konfiguration: E-Mail → Amt (z. B. `x`, `xx`, `xxx`, `kassenwart-ahv`, `kassenwart-hbv`, `vorsitz-ahv`, `vorsitz-hbv`, `hauswart`). Die Rolle steuert Voreinstellungen, etwa den Filter „Meine Aufgaben“ oder die Vermietungen auf der Startseite des Hauswarts. Was jemand sehen darf, regeln allein die Freigaben in Google (V6).

## 4. Datenmodell (Tabelle „Vorstand-Daten“)

Jedes Blatt beginnt mit den Spalten `id`, `erstellt`, `erstelltVon`, `geaendert`, `geaendertVon`, `archiviert`, danach folgen die fachlichen Spalten; Zeile 1 enthält die Spaltennamen. Gelöscht wird nie, nur archiviert – so bleiben Zeilen stabil und der Verlauf nachvollziehbar. Die verbindliche Fassung steht in `js/vorstand/schema.js`.

| Blatt | Fachliche Spalten |
|---|---|
| **Aufgaben** | titel, beschreibung, verantwortlich (E-Mail), bereich (Aktivitas/AHV/HBV/Haus/Allgemein), faellig, status (offen/in Arbeit/erledigt), prioritaet (niedrig/normal/hoch), sitzungId, topId |
| **Sitzungen** | titel, art (Vorstand/AHV/HBV/Konvent), beginn, ort, kalenderId, protokollId (Google-Dokument, vom Skript eingetragen), status (geplant/eingeladen/durchgeführt/protokolliert), anwesend |
| **Tagesordnung** | sitzungId, nr, titel, eingereichtVon, dauerMin, beschreibung, notizen, ergebnis |
| **Beschluesse** | sitzungId, topId, text, ja, nein, enthaltung, angenommen |
| **Vermietungen** | objekt (Zimmer 1…n, Saal, Kneipe, Garten), art (Zimmer/Veranstaltung), mieter, kontakt, von, bis, miete, kaution, kautionZurueck, vertragId (Datei in Drive, nur verlinkt), status (Anfrage/zugesagt/aktiv/beendet), bemerkung |
| **Fristen** | titel, bereich, faellig, wiederholung (keine/monatlich/halbjährlich/jährlich), verantwortlich, kalenderId, erledigtAm |
| **Verlauf** | wann, wer, blatt, datensatz, aktion, vorher, nachher – ohne Verwaltungsspalten, nur anhängen, nur geänderte Felder |

**Schreiben ohne Überraschungen** (umgesetzt in `js/vorstand/tabelle.js`):
- Neue Zeilen werden angehängt, Änderungen schreiben genau die eine ganze Zeile; jede Änderung landet zusätzlich in „Verlauf“.
- **Gleichzeitiges Bearbeiten:** Vor dem Ändern liest die App die Zeile frisch und vergleicht `geaendert` mit dem Stand, den man bearbeitet hat. Hat jemand anderes inzwischen gespeichert, meldet sie einen Konflikt mit dem aktuellen Stand, statt still zu überschreiben.
- **Sortieren in Google schadet nicht:** Die App findet Zeilen über ihre `id` und prüft sie vor dem Schreiben. Filteransichten sind trotzdem die bessere Wahl.
- **Immer roh (RAW):** Ein Titel wie `=IMPORTDATA(…)` bleibt Text und wird nie zur Formel.
- **Prüfung vor dem Schreiben:** Pflichtfelder und feste Wertelisten prüft die App, bevor etwas geschrieben wird; passt die Kopfzeile eines Blatts nicht zum Schema, meldet sie das, statt Werte in falsche Spalten zu legen.

**Mitglieder** liest die App aus dem Adressverzeichnis (wie bisher). **Finanzen** liest sie aus der Tabelle „Finanzübersicht“, die `Finanzuebersicht.gs` füllt:

| Blatt | Spalten |
|---|---|
| **Stand** | verband (AHV/HBV), stand (Datum), kontostand, einnahmenJahr, ausgabenJahr, offeneBeitraege (Anzahl), offenerBetrag |
| **Kategorien** | verband, jahr, kategorie, einnahmen, ausgaben |

Das Skript liest das Kassenbuch über eine Zuordnung der Spalten in `config_vorstand.json`, z. B.:

```json
"finanzuebersicht": "<Drive-ID der Tabelle Finanzübersicht>",
"finanzen": {
  "ahv": { "kassenbuch": "<Drive-ID>", "blatt": "Kassenbuch", "spalten": { "datum": "Datum", "betrag": "Betrag", "kategorie": "Kategorie" } },
  "hbv": { "kassenbuch": "<Drive-ID>", "blatt": "Kassenbuch", "spalten": { "datum": "Datum", "betrag": "Betrag", "kategorie": "Kategorie" } }
}
```

## 5. Wächter-Regeln

Erlaubt ist nur, was hier steht – alles andere wird vor dem Absenden blockiert:

1. **Tabelle „Vorstand-Daten“** – nur Blätter aus dem Schema, nur Werte, immer roh (`valueInputOption=RAW`):
   - neue Zeilen anhängen (`values:append` mit `insertDataOption=INSERT_ROWS`), auch in „Verlauf“
   - genau eine ganze Zeile ab Zeile 2 überschreiben (`values/<Blatt>!A<n>:<Spalte><n>`, mehrere solche auch gebündelt per `values:batchUpdate`) – nie die Kopfzeile, nie „Verlauf“
   - kein Leeren (`:clear`, `batchClear`), kein Umbau der Tabelle (`spreadsheets:batchUpdate`), keine neue Tabelle
2. **Kalender:** Termine anlegen, ändern und löschen nur im Vorstandskalender; im eigenen Kalender nur die eigene Zu-/Absage (nur die Teilnehmerliste). Keine Kalender anlegen oder löschen, keine Freigaben, kein Verschieben in andere Kalender.
3. **Google Drive:** nichts – weder anlegen noch ändern, kopieren oder freigeben.
4. **Konfiguration:** Fehlt eines der beiden Ziele oder ist eine Nur-lesen-Ressource (Adressverzeichnis, Kassenbücher, Finanzübersicht, Verbindungskalender) als Ziel eingetragen, startet die App nicht.

Lauffähiger Entwurf, noch nicht in die App eingebunden: `js/vorstand/schema.js`, `js/vorstand/waechter.js` und `js/vorstand/tabelle.js`. Tests laufen mit Node, ohne Browser:
- `node tests/vorstand-waechter.test.mjs` – jede Regel erlaubt und gesperrt (57 Prüfungen)
- `node tests/vorstand-tabelle.test.mjs` – Tabellen-Schicht gegen einen Nachbau der Sheets-API, jede Anfrage durch den Wächter, 0 Verstöße (27 Prüfungen)

## 6. Datenschutz

Der Vorstand verarbeitet diese Daten ohnehin; neu ist nur der Ort. Zu ergänzen sind ein Eintrag im Verzeichnis der Verarbeitungstätigkeiten (Vorstands-App, Zweck Vereinsverwaltung) und Löschfristen: Mieterdaten nur so weit nötig (Name, Kontakt, Vertrag) und nach Ende des Mietverhältnisses plus gesetzlicher Aufbewahrung gelöscht. Weil „Verlauf“ auch frühere Werte festhält, gelten die Fristen dort ebenso – ein Admin bereinigt ihn einmal im Jahr direkt in Google Tabellen. Beitragsstände einzelner Personen bleiben im Kassenbuch (V6). Eine Einwilligungsabfrage braucht es voraussichtlich nicht, Grundlage sind Mitgliedschaft bzw. Mietvertrag – bitte von den Datenschutz-Verantwortlichen bestätigen lassen.

## 7. Umsetzung in Schritten

| Schritt | Inhalt | Ergebnis |
|---|---|---|
| **0 Grundlage** | Ausmisten, neues `AGENTS.md`, V1–V7 als Einträge in `docs/ENTSCHEIDUNGEN.md`, Zugangsprüfung, Demo-Daten; Schema, Wächter und Tabellen-Schicht einbinden (liegen als getesteter Entwurf vor) | App startet im Demo-Modus mit leerem Cockpit |
| **1 Aufgaben + Sitzungen** | Aufgaben, Tagesordnung, Notizen und Beschlüsse je TOP, Protokoll als Druckansicht; optional `Protokoll.gs` | Erste Vorstandssitzung mit der App |
| **2 Termine & Fristen** | Vorstandskalender, wiederkehrende Fristen, Erinnerung im Cockpit | Keine verpasste Frist mehr |
| **3 Mitglieder + Finanzen** | Kennzahlen aus dem Adressverzeichnis; `Finanzuebersicht.gs` in den Kassenbüchern, Übersicht in der App | Überblick über den Bund |
| **4 Vermietungen** | Belegungsplan, Veranstaltungen, Verweis auf Verträge | Hauswart arbeitet in der App |
| **5 Einrichtung** | Assistent: Ablage, Tabellen und Kalender verbinden, „Vorstand-Daten“ aus dem Schema anlegen bzw. prüfen | Übergabe an den nächsten Vorstand ohne Entwickler |

## 8. Offene Fragen an den Vorstand

1. Stimmen AHV = Altherrenverband und HBV = Hausbauverein? Liegen beide Kassenbücher in Google Tabellen?
2. Welche Ämter gehören zur Gruppe `vorstand@` (Aktivenvorstand, AH-Vorstand, HBV-Vorstand, Hauswart …)?
3. Wer soll Einzelbuchungen und Beitragsstände einzelner Personen sehen – nur Kassenwarte und Vorsitz?
4. Gibt es schon eine geteilte Ablage oder einen Ordner für Vorstandsunterlagen, an die wir anknüpfen?
5. Welche Objekte im Haus werden vermietet (Anzahl Zimmer, Räume für Veranstaltungen)?
6. Gibt es eine Protokollvorlage, die wir übernehmen sollen?
