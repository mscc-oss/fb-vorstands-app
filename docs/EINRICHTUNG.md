# Einrichtung der Vorstands-App

Für die Admins. Einmal etwa eine Stunde; danach braucht es beim Amtswechsel nur noch die Schritte in Abschnitt 8. Ausprobieren geht vorher ohne alles: Auf der Anmeldeseite „Demo mit erfundenen Daten ansehen“.

Benötigt werden: das Admin-Konto des Google Workspace der Verbindung (z. B. `admin@frankonia-brunonia.de`) für Gruppe, geteilte Ablage und Google Cloud Console, ein eigenes Konto in der Gruppe des Vorstands für die Einrichtung in der App und Schreibrechte im GitHub-Repository der App.

## 1. Gruppe und geteilte Ablage „Vorstand“

1. **Google-Gruppe** anlegen, z. B. `vorstand@frankonia-brunonia.de` (Admin-Konsole → Gruppen). Mitglieder: alle, die die App **samt Finanzen** nutzen sollen (AH-Vorstand, HBV-Vorstand, Kassenwarte …). Wer die App ohne Finanzen nutzen soll, kommt in eine eigene Gruppe (Abschnitt 6d).
2. **Geteilte Ablage „Vorstand“** anlegen (Google Drive → Geteilte Ablagen → Neu). Die Gruppe mit der Rolle **„Mitbearbeiter“** hinzufügen (darf Dateien anlegen und bearbeiten, aber nicht löschen oder verschieben); ein bis zwei Admins als „Verwalter“.
3. In der Ablage die Ordner **„Protokolle“** und **„Verträge“** anlegen.

Warum eine geteilte Ablage: Dateien gehören dann dem Verein, nicht dem Amtsinhaber (V2).

## 2. Kalender

1. **Vorstandskalender:** In Google Kalender einen neuen Kalender „Vorstand“ anlegen – am besten mit einem Amtskonto, das beim Amtswechsel weitergegeben wird, sonst die Inhaberschaft später übertragen. Unter „Für bestimmte Personen oder Gruppen freigeben“ die Gruppe `vorstand@…` mit **„Änderungen an Terminen vornehmen“** hinzufügen. Die Kalender-ID steht unter „Kalender integrieren“ (`…@group.calendar.google.com`).
2. **Kalender der Verbindung** (freiwillig): die ID des vorhandenen Kalenders; Lesen genügt. Die App schreibt nie hinein.

## 3. Tabellen und Protokoll-Dokument

- **„Vorstand-Daten“** legt am einfachsten die App an (Abschnitt 5, „Neu anlegen“). Von Hand: eine Tabelle mit den Blättern `Aufgaben`, `Sitzungen`, `Tagesordnung`, `Beschluesse`, `Zimmer`, `Fristen`, `Verlauf` und den Kopfzeilen aus [ENTWICKLUNG.md](ENTWICKLUNG.md), Abschnitt 4. Sie gehört in die Ablage „Vorstand“.
- **„Vorstand-Finanzen“** (freiwillig, V30): Kontoauszüge und Stichworte in einer eigenen Tabelle, damit nicht jeder mit Zugang zur App die Finanzen sieht. Legt die App an (Abschnitt 6d).
- **„Finanzübersicht“:** eine leere Tabelle in der Ablage „Vorstand“ – oder, wenn eine Gruppe die Finanzen nicht sehen soll, in der Ablage „Vorstand-Finanzen“ (Abschnitt 6d). Die Blätter „Stand“ und „Kategorien“ legt das Skript beim ersten Lauf selbst an (Abschnitt 6); das Blatt „Jahre“ für die Jahresabrechnung eines Verbands ohne Kassenbuch in Google Tabellen legt ihr von Hand an (Abschnitt 6a). Tipp: Wer verhindern will, dass jemand die Zahlen von Hand ändert, schützt beide Blätter (Daten → Geschützte Blätter und Bereiche) und erlaubt das Bearbeiten nur den Kassenwarten.
- **Kassenbücher AHV und HBV** bleiben, wo sie sind – **nicht** in der Ablage „Vorstand“, sonst kann sie der ganze Vorstand lesen. Freigegeben nur für Kassenwart und Vorsitz (V6).
- **Adressverzeichnis** (freiwillig): die vorhandene Tabelle des Schriftwarts; die Gruppe braucht Leserechte. Die App liest nur.
- **Protokoll-Dokument** (freiwillig, V16): ein Google-Dokument für alle Sitzungen, in das der Vorstand gemeinsam mitschreibt. Am einfachsten legt es die App an (Abschnitt 5, „Neu anlegen“); danach in die Ablage „Vorstand“ verschieben – als Mitbearbeiter der Ablage darf die Gruppe es bearbeiten. Ein vorhandenes Dokument geht auch: Die App hängt ihre Abschnitte unten an und ändert nichts, was schon darin steht.

## 4. Zugangsschlüssel (OAuth-Client) in der Google Cloud Console

Mit dem **Admin-Konto** der Verbindung, nicht mit einem privaten Konto: Die Zielgruppe „Intern“ (nur Konten der Domain) gibt es nur für Projekte, die zur Organisation der Domain gehören, und Projekt und Schlüssel gehören so der Verbindung statt einer Person. Ein Rechnungskonto ist nicht nötig. Begriffe in Klammern: englische Oberfläche.

1. **Projekt anlegen:** https://console.cloud.google.com öffnen (oben rechts das Admin-Konto) → Projektauswahl → „Neues Projekt“ (New project) → Projektname `Vorstands-App`, Organisation und Speicherort `frankonia-brunonia.de` → „Erstellen“. Danach das neue Projekt oben in der Projektauswahl **auswählen**. Meldet die Console, der Dienst sei für das Konto deaktiviert: Admin-Konsole → Apps → Zusätzliche Google-Dienste → „Google Cloud“ einschalten.
2. **APIs aktivieren:** Menü → „APIs und Dienste“ → „Bibliothek“ (Library) → nacheinander **Google Sheets API**, **Google Calendar API**, **Google Drive API**, **Google Docs API** und **People API** öffnen und „Aktivieren“ (Enable).
3. **Google Auth Platform einrichten:** Menü → „Google Auth Platform“ → „Jetzt starten“ (Get started):
   - App-Informationen: App-Name `Vorstand Frankonia-Brunonia`, Nutzersupport-E-Mail: das Admin-Konto
   - Zielgruppe: **„Intern“** – nicht „Extern“ und nicht den persönlichen Modus (lässt sich nicht mehr ändern). Ist „Intern“ nicht wählbar, gehört das Projekt nicht zur Organisation (Schritt 1).
   - Kontaktdaten: das Admin-Konto; der Nutzerdatenrichtlinie zustimmen → „Erstellen“
   - Unter „Datenzugriff“ ist bei „Intern“ nichts einzutragen. Die App fragt ihre Bereiche bei der Anmeldung selbst an: `openid`, `email`, `profile`, `drive.readonly`, `spreadsheets`, `calendar.events`, `documents`, `directory.readonly`.
4. **Client erstellen:** „Clients“ → „Client erstellen“ (Create client) → Anwendungstyp **„Webanwendung“** (Web application), Name `Vorstands-App`:
   - Autorisierte JavaScript-Quellen: `https://mscc-oss.github.io` – **ohne** Pfad und ohne Schrägstrich am Ende; zum Entwickeln zusätzlich `http://localhost:8080`
   - Autorisierte Weiterleitungs-URIs: `https://mscc-oss.github.io/fb-vorstands-app/` – **mit** Schrägstrich am Ende; zum Entwickeln zusätzlich `http://localhost:8080/`
   - „Erstellen“ und die **Client-ID** kopieren (`…apps.googleusercontent.com`). Sie ist nicht geheim. Den Clientschlüssel (Client secret) braucht die App nicht – nirgends eintragen.

Änderungen an diesen Einstellungen brauchen laut Google 5 Minuten bis einige Stunden, bis sie wirken. Die Einrichtung in der App zeigt Quelle und Weiterleitungs-URI für die Adresse an, unter der sie gerade läuft.

Warum genau diese Rechte und nicht mehr: V4 und V16 in [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md). Was die App mit `spreadsheets`, `calendar.events` und `documents` darf, begrenzt zusätzlich der Wächter im Code – ins Protokoll-Dokument zum Beispiel nur ihre eigenen Abschnitte, in andere Dokumente gar nichts. Warum ein eigener Schlüssel und nicht der der Mitglieder-App: V1.

## 5. App verbinden

1. **GitHub Pages einschalten:** Repository → Settings → Pages → Source: **„GitHub Actions“**. Jeder Push auf `main` veröffentlicht die App unter `https://mscc-oss.github.io/fb-vorstands-app/` (`.github/workflows/pages.yml`) – aber nur, wenn die Tests grün sind (V17). Bei jedem Pull Request laufen dieselben Tests. Freiwillig: Settings → Branches → Regel für `main` → „Require status checks to pass“ mit „Node-Tests“ und „Klicktest“ – dann lässt GitHub einen Pull Request mit roten Tests gar nicht erst zusammenführen.
2. **Client-ID eintragen:** am einfachsten gleich dauerhaft – auf GitHub `config.js` öffnen → Stift (Edit) → die Client-ID zwischen die Anführungszeichen bei `googleClientId` setzen → „Commit changes“; nach etwa einer Minute ist die Anmeldung für alle da. Zum Ausprobieren geht auch: App → **Einrichtung** → Client-ID → „Auf diesem Gerät übernehmen“. Dann **mit dem eigenen Vorstandskonto** anmelden, nicht mit dem Admin-Konto: Nach der Einrichtung kommt nur hinein, wer in der Gruppe `vorstand@…` ist. Solange noch keine private Konfiguration eingetragen ist, darf jedes Konto der Domain die Einrichtung öffnen (V9).
3. **Tabelle „Vorstand-Daten“:** ID eintragen oder **„Neu anlegen“**. Die neue Tabelle entsteht im eigenen Drive; danach in die Ablage „Vorstand“ verschieben (die ID bleibt gleich).
4. Vorstandskalender, **Protokoll-Dokument** (ID eintragen oder „Neu anlegen“, dann in die Ablage verschieben), Kalender der Verbindung, Adressverzeichnis (und ggf. Blattname), Finanzübersicht, Kassenbücher (nur für Link und Prüfung), Ordner, **Admins**, **Rollen** (E-Mail → Amt, z. B. „x – Sprecher“), Gruppe des Vorstands und Statusgruppen eintragen. Statt einer ID geht auch die ganze Adresse aus dem Browser.
5. **„Verbindung prüfen“**, bis alles grün ist. Gelb heißt freiwillig oder nur ein Hinweis; ein nicht lesbares Kassenbuch ist richtig so, wenn nur Kassenwart und Vorsitz Zugriff haben.
6. **`config_vorstand.json` herunterladen** und in die Ablage „Vorstand“ hochladen (Vorlage zum Vergleich: `config_vorstand.beispiel.json`). Herunterladen geht erst, wenn die Datei vollständig ist – mindestens ein Admin, „Vorstand-Daten“ und Vorstandskalender. Dann in Drive den **Link der Datei** kopieren (nicht den des Ordners), in der Einrichtung bei „Drive-ID von config_vorstand.json“ eintragen und „Auf diesem Gerät übernehmen“: Die App liest die Datei vorher probehalber und übernimmt nichts, womit sie nicht starten würde.
7. **`config.js` herunterladen**, im Repository ersetzen und auf `main` hochladen. Ab jetzt prüft die App bei jeder Anmeldung, ob das Konto `config_vorstand.json` lesen kann – wer nicht in der Gruppe ist, sieht „Diese App ist dem Vorstand vorbehalten“.

8. **Zimmer übernehmen** (einmal, wenn ihr die Zimmer schon in einer Google-Tabelle führt): App → Mehr → **Vermietungen** → „Aus Tabelle übernehmen“ → Adresse der **bisherigen Zimmerliste** (nicht „Vorstand-Daten“) → „Vorschau“. Das Blatt mit der Spalte „Zimmer“ sucht die App selbst. Die App liest die Liste nur, erkennt die Spalten an ihren Namen (Bewohnt von, Mietbeginn, Mietende, Zimmer, Lage, Fläche, Miete, Nebenkosten, Internet, Warmmiete, Kaution, Folgemieter, Nächste Vermietung ab, Anmerkungen) und zeigt Hinweise, etwa wenn ein Datum ohne Jahr eingetragen ist oder Google Tabellen eine Fläche wie „12.5“ als Datum (12. Mai) gespeichert hat – die App übernimmt dann 12,5. Dann übernehmen und die angenommenen Daten kurz prüfen. Danach die alte Tabelle nur noch lesbar machen oder archivieren – gepflegt wird ab jetzt in der App (V12). Die alte Tabelle sollte **nicht** für „Jeder mit dem Link“ freigegeben sein.

Bis `config.js` veröffentlicht ist, gelten die Eingaben nur auf dem eigenen Gerät. `config_vorstand.json` gehört **nie** ins Repository. Die Demo lässt sich mit `demoErlaubt: false` in `config.js` abschalten.

## 6. Finanzübersicht (je Kassenbuch, durch den Kassenwart)

1. Im Kassenbuch: **Erweiterungen → Apps Script**, den Inhalt von `apps-script/Finanzuebersicht.gs` einfügen, speichern.
2. Oben in `EINSTELLUNGEN` eintragen: `verband` (`AHV` oder `HBV`), die ID der Finanzübersicht, den Namen des Blatts mit den Buchungen und die **Spaltennamen** (Datum, Kategorie und entweder eine Spalte „Betrag“ mit Vorzeichen oder zwei Spalten „Einnahme“/„Ausgabe“), den Anfangsbestand und – freiwillig – das Blatt für den Beitragsabgleich mit der Spalte des offenen Betrags. Beim zweiten Kassenbuch am besten eine andere Uhrzeit (`stunde`).
3. Die Funktion **`einrichten`** auswählen und ausführen, Berechtigungen bestätigen. Sie legt den täglichen Lauf an und schreibt gleich die erste Übersicht.
4. Der Kassenwart braucht Bearbeitungsrechte an der Finanzübersicht (als Mitglied der Gruppe hat er sie; sonst die Datei direkt für ihn freigeben).

In die Übersicht kommen nur Summen: Kontostand, Einnahmen und Ausgaben des Jahres, Summen je Kategorie für die letzten Jahre, Anzahl und Summe offener Beiträge – keine Namen, keine Einzelbuchungen. Jeder Verband ersetzt nur seine eigenen Zeilen.

## 6a. Jahresabrechnung von Hand (Verband ohne Kassenbuch in Google Tabellen, V21)

Führt ein Verband sein Kassenbuch in anderer Software oder auf Papier (etwa der HBV), kommen seine Zahlen **einmal im Jahr** aus der Jahresabrechnung in die Finanzübersicht – am besten, sobald die Versammlung sie abgenommen hat. Daraus zeigt die App die Kasse („Stand 31.12.JJJJ · Jahresabrechnung“) und den **Verlauf der Jahre** (ab zwei Jahren).

1. **Blatt „Jahre“** (einmal anlegen, Kopfzeile genau so): `verband | jahr | kontostand | darlehen | einnahmen | ausgaben`. Je Jahr eine Zeile, zum Beispiel `HBV | 2024 | …`:
   - `kontostand`: Summe aller Konten **und** der Kasse am 31.12. (aus der Bilanz),
   - `darlehen`: Restschuld aller Darlehen am 31.12. (`0`, wenn es keine gibt; leer, wenn unbekannt),
   - `einnahmen`, `ausgaben`: „Summe Einnahmen“ und „Summe Ausgaben“ – oder leer lassen, wenn ihr die Kategorien einzeln eintragt (dann rechnet die App die Summen selbst).
2. **Blatt „Kategorien“** (freiwillig, für „Nach Kategorien“): je Jahr und Posten der Jahresabrechnung eine Zeile `verband | jahr | kategorie | einnahmen | ausgaben`, der Betrag in der passenden Spalte, die andere `0`. Umbuchungen zwischen den Kassen des Verbands, die die Jahresabrechnung nicht in ihre „Summe Einnahmen“ zählt, nicht eintragen – sonst stimmt das Ergebnis nicht mehr mit der Abrechnung überein. Das Skript eines anderen Verbands lässt diese Zeilen stehen.
3. **Nur Summen** (V6): keine Kontonummern, keine Namen von Banken oder Darlehensgebern, keine Einzelbuchungen. Für den Haushaltsplan gibt es (noch) kein Blatt.
4. Zur Kontrolle in der App: **Einrichtung → „Verbindung prüfen“** nennt den Verband mit „(Jahresabrechnung JJJJ)“; unter **Finanzen** stimmt das Ergebnis eines Jahres mit Einnahmen minus Ausgaben der Abrechnung überein, und der Saldo (Guthaben minus Darlehen) ändert sich von Jahr zu Jahr um das Ergebnis, wenn nichts anderes (etwa ein neues Darlehen ohne Ausgabe) dazwischenkam.

Bearbeiten dürfen die Blätter nur Kassenwarte und Vorsitz; wer Fehler von Hand verhindern will, schützt sie (Daten → Geschützte Blätter und Bereiche).

## 6b. Kontoauszüge der Postbank einlesen (Kassenwart AHV, V24)

Statt jede Buchung abzutippen, liest das Kassenbuch die Kontoauszüge selbst ein: Jede Buchung wird eine Zeile, die Kategorie schlägt das Skript vor, und die Finanzübersicht steht danach auf dem Ende des letzten Auszugs. In die Ablage und die App kommen weiter nur Summen (V6). Nur den aktuellen Kontostand in der App braucht es dafür nicht – das geht auch ohne Skript direkt in der App (Abschnitt 6c).

**Einmal einrichten**

1. In Drive einen **Ordner für die Kontoauszüge** anlegen – nur für Kassenwart und Vorsitz, **nicht** in der Ablage „Vorstand“. Seine ID steht in der Adresse: `…/drive/folders/<ID>`.
2. Im Kassenbuch (Google Tabelle): **Erweiterungen → Apps Script**. Zwei Skriptdateien anlegen (links „+“ → „Skript“): **„Kontoauszuege“** mit dem Inhalt von `apps-script/Kontoauszuege.gs` und **„PdfText“** mit dem Inhalt von `apps-script/PdfText.gs`. Steht `Finanzuebersicht.gs` noch nicht im Projekt, gleich mit einrichten (Abschnitt 6) – dann frischt jedes Einlesen die Finanzübersicht sofort auf.
3. Oben in `AUSZUG_EINSTELLUNGEN` eintragen:
   - `ordner`: die ID des Ordners;
   - `iban`: die IBAN des AHV-Kontos – Auszüge anderer Konten bleiben dann liegen;
   - `ab`: nur wenn das Kassenbuch bis zu einem Tag schon von Hand geführt ist, etwa `'01.01.2027'` – frühere Buchungen aus den Auszügen übernimmt das Skript dann nicht;
   - `spalten`: die Spaltennamen im Kassenbuch, falls sie anders heißen. Fehlt das Blatt „Kassenbuch“, legt das Skript es an (Datum, Valuta, Vorgang, Gegenseite, Verwendungszweck, Betrag, Kategorie, Mandat, Auszug, Kennung); die Spalte „Kennung“ ergänzt es selbst. Andere Spalten – eigene Formeln, Belegnummern – lässt es in Ruhe;
   - `regeln`: Stichworte für die eigenen Kategorien, die Namen genau wie im Kassenbuch.
4. Die Funktion **`kontoauszuegeEinrichten`** auswählen und ausführen, Berechtigungen bestätigen. Sie legt den nächtlichen Lauf und das Menü **„Kontoauszüge“** an und liest gleich ein, was schon im Ordner liegt.

**Jeden Monat**

1. Im Online-Banking der Postbank den Kontoauszug als **PDF** herunterladen (nicht scannen) und in den Ordner legen. Statt des PDFs gehen auch die Umsätze als **PDF** (Zeitraum frei gewählt, V27) oder als **CSV** – auch sich überschneidende Zeiträume: Was schon im Kassenbuch steht, kommt nicht noch einmal hinein.
2. Das Skript liest ihn nachts ein; sofort geht es im Kassenbuch über **Kontoauszüge → Jetzt einlesen**.
3. Leere Kategorien im Kassenbuch nachtragen. Das Skript merkt es sich: Beim nächsten Mal schlägt es für dasselbe Mandat oder dieselbe Gegenseite dieselbe Kategorie vor.

**Was im Blatt „Kontoauszüge“ steht** (eine Zeile je Datei)

- **eingelesen** – alles gut. „… standen schon im Kassenbuch“: dieselben Buchungen kamen schon einmal, nichts wurde doppelt eingetragen.
- **Lücke: … fehlt ein Auszug?** – der alte Saldo passt nicht zum neuen Saldo des Auszugs davor. Den fehlenden Auszug in den Ordner legen; er kommt beim nächsten Lauf dazu.
- **Fehler: Summe stimmt nicht** – nicht eingelesen, weil alter Saldo und Buchungen nicht den neuen Saldo ergeben. Meist hat die Bank den Aufbau des Auszugs geändert: Datei aufheben und den Admins Bescheid geben.
- **Fehler: anderes Konto**, **kein Kontoauszug der Postbank erkannt**, **keine Textebene** (Scan) – die Datei bleibt liegen.

Eine Datei, die schon im Blatt steht, liest das Skript nicht noch einmal. Soll sie erneut eingelesen werden, ihre Zeile im Blatt „Kontoauszüge“ löschen.

**Beiträge je Mitglied abgleichen** (freiwillig, für „offene Beiträge“ in der App): im Kassenbuch ein Blatt „Beiträge“ mit einer Zeile je Mitglied – in Spalte A der Name wie in der Lastschrift („Gegenseite“), in B das Soll –, dazu die Spalten „Gezahlt“ und „Offen“, für 2026 etwa (mit Semikolons, wie in einer Tabelle mit deutschen Einstellungen):

- Gezahlt: `=SUMIFS(Kassenbuch!F:F; Kassenbuch!D:D; A2; Kassenbuch!G:G; "Mitgliedsbeiträge"; Kassenbuch!A:A; ">="&DATE(2026;1;1); Kassenbuch!A:A; "<"&DATE(2027;1;1))`
- Offen: `=MAX(0; B2-C2)`

Rücklastschriften sind negativ und ziehen den Beitrag wieder ab. In `Finanzuebersicht.gs` dann `beitraege: { blatt: 'Beiträge', offen: 'Offen' }` eintragen – in die Übersicht gehen nur Anzahl und Summe der offenen Beträge.

## 6c. Kontoauszug in der App einlesen (V25)

Ohne Skript im Kassenbuch: Unter **Finanzen** hat jede Kasse (AHV, HBV) den Knopf **„Kontoauszug einlesen“**. Die App liest den PDF-Auszug der Postbank nur auf dem Gerät und behält davon nur Saldo und Summen – Zeitraum, alter und neuer Saldo, Einnahmen, Ausgaben, Zahl der Buchungen und die letzten vier Stellen der IBAN. Keine Buchung, kein Name und kein Verwendungszweck verlässt das Gerät; die Datei wird nirgends hochgeladen. Danach zeigen die Karte und die Kachel im Cockpit den neuen Kontostand mit dem Tag des Auszugs.

**Einmal, nach dem Update (Admin):** Einrichtung → „Prüfen“ → **„Tabelle ergänzen“**. Das legt in „Vorstand-Daten“ das Blatt **„Kontoauszuege“** an; vorhandene Einträge bleiben unverändert. Bis dahin steht unter Finanzen ein Hinweis statt des Knopfs.

**Einlesen (wer Zugang zum Online-Banking hat):**

1. Im Online-Banking der Postbank den Kontoauszug als **PDF** herunterladen (im Postfach; nicht scannen, kein Bildschirmfoto). Auf dem iPhone: Teilen → **„In Dateien sichern“**.
2. In der App: Finanzen → bei der Kasse **„Kontoauszug einlesen“** → die Datei wählen (auch mehrere auf einmal).
3. Die Meldung nennt den neuen Kontostand. Falsch erwischt? **„Rückgängig“** in der Meldung. Später geht es unter **„Eingelesene Kontoauszüge“** → „Entfernen“ (archiviert, nichts wird gelöscht).

Gehört das Konto schon zur anderen Kasse, liest die App den Auszug dort ein und sagt es. Denselben Auszug zweimal nimmt sie nicht. Stimmt die Summe nicht (alter Saldo + Buchungen ≠ neuer Saldo), speichert sie nichts.

**Damit der Stand aktuell bleibt:** Der Kontostand ist so aktuell wie der letzte eingelesene Auszug. Geschäftskunden der Postbank können den Versand der Auszüge ins Postfach von monatlich auf **wöchentlich** oder **buchungstäglich** stellen: im Online-Banking unter „Service“ → „Kontaktformular“ → Anliegen „Kontoauszug“ → Versandrhythmus. Einnahmen und Ausgaben zählt die App ab dem 1. Januar, wenn die Auszüge des Jahres lückenlos eingelesen sind – sonst „seit“ dem ersten eingelesenen Tag; fehlt einer dazwischen, sagt die Karte es.

**Konto im Verlauf (V26):** Unter den Karten zeigt „Finanzen“ für jede Kasse mit Auszügen den Bereich „Konto AHV“: Kontostand am Monatsende, Einnahmen und Ausgaben je Monat und die Kategorien (wofür das Geld hereinkam und hinausging). Oben wählst du den Zeitraum (12 oder 24 Monate, ein Kalenderjahr); ein Tipp auf eine Kategorie zeigt sie je Monat. Die Kategorie ermittelt die App beim Einlesen auf dem Gerät aus Stichworten in Verwendungszweck, Vorgang und Gegenseite – etwa „Beitrag“ bei Einnahmen → Mitgliedsbeiträge, „Spende“ → Spenden, „Entgelt“ oder „Abschlussposten“ → Bankgebühren, „Beitrag“ bei Ausgaben → Beiträge an Verbände. Was nichts trifft, steht unter „Sonstige …“. Gespeichert werden nur die Summen je Monat und Kategorie; einzelne Verwendungszwecke sieht niemand in der App.

**Nach dem Update auf V26 (einmal, Admin):** Einrichtung → „Prüfen“ → **„Tabelle ergänzen“** – das ergänzt im Blatt „Kontoauszuege“ die neue Spalte „kategorien“. Bis dahin zeigt „Finanzen“ die Grafiken mit den vorhandenen Zahlen, aber keinen Knopf zum Einlesen. Auszüge, die schon vorher eingelesen waren, stehen unter „Nicht zugeordnet“: einfach noch einmal einlesen – die App ersetzt dann ihre Summen durch die Summen je Monat und Kategorie.

**Laufend einlesen: die Umsätze zwischen zwei Auszügen (V27).** Derselbe Knopf nimmt auch die **Umsätze** aus dem Online-Banking: die Liste der gebuchten Umsätze für einen gewählten Zeitraum, als PDF gespeichert (oben „Zeitraum von … bis …“ und der Kontostand am Anfang und am Ende). So geht es:

1. Im Online-Banking die Umsätze des Kontos öffnen, als Zeitraum **ab dem Monatsersten bis heute** wählen und als **PDF** speichern (auf dem iPhone: Teilen → „In Dateien sichern“).
2. In der App: Finanzen → bei der Kasse **„Kontoauszug einlesen“** → die Datei wählen. Die Karte zeigt „Stand TT.MM.JJJJ, HH:MM Uhr · Umsätze“.
3. So oft du willst wiederholen: Jede neue Liste ersetzt die vorige. Kommt am Monatsende der Kontoauszug, ersetzt er die Listen des Monats.

Was die App dabei beachtet: Den Tag, an dem die Liste erstellt wurde, kennt sie nur bis zu dieser Uhrzeit – eine spätere Liste ergänzt ihn. Was schon eingelesen ist, schneidet sie ab: Ein Zeitraum, der vor dem letzten Auszug beginnt, zählt erst ab dem Tag danach. Eine ältere Liste nach einer neueren ändert nichts („schon eingelesen“). Passen die Kontostände nicht zusammen, speichert sie nichts und nennt den Tag, ab dem eine Liste das Eingelesene ersetzen würde. Gespeichert werden wie beim Auszug nur Summen; in der Liste „Eingelesene Kontoauszüge“ steht eine Umsatzliste als ein Eintrag „Umsätze“.

**Eigene Stichworte je Kasse (V28).** Was die eingebauten Stichworte nicht kennen, landet unter „Sonstige Ausgaben“ (oder „Sonstige Einnahmen“). Unter Finanzen hat jede Kasse den Knopf **„Stichworte“** (auch unter den Kategorien: „Eigene Stichworte“). Im Fenster steht je Zeile eine Kategorie mit ihren Stichworten, durch Komma getrennt – etwa „Getränke, Fassbier“ → „Getränke“ oder „Grillfest, Weinprobe“ → „Feste“ –, wahlweise nur für Ausgaben oder Einnahmen. Die nächste Zeile erscheint beim Tippen; das × entfernt eine Zeile.

- Die App sucht die Stichworte beim Einlesen in Verwendungszweck, Vorgang und Gegenseite – Groß- und Kleinschreibung egal, ä wie ae, ß wie ss, auch als Teil eines Worts. Deine gelten vor den eingebauten; treffen mehrere, gilt das längste. Mindestens drei Zeichen.
- **Keine Namen von Personen** eintragen: Alle im Vorstand sehen die Stichworte. Firmen („Stadtwerke“) sind kein Problem.
- Neue Stichworte gelten ab dem nächsten Einlesen. Schon eingelesene Auszüge zeigt „Konto AHV“ als „nach älteren Stichworten eingeordnet“ (in der Liste markiert): **„Neu einlesen“** und die PDFs noch einmal wählen – die App ersetzt ihre Summen, doppelt zählt nichts. Wer die alten Dateien nicht mehr hat, blendet den Hinweis aus; er kommt wieder, wenn sich die Stichworte ändern.

**Nach dem Update auf V28 (einmal, Admin):** Einrichtung → „Prüfen“ → **„Tabelle ergänzen“** – das legt das Blatt „Stichworte“ an und ergänzt im Blatt „Kontoauszuege“ die Spalte „regeln“. Bis dahin zeigt „Finanzen“ alles wie bisher, aber keinen Knopf zum Einlesen.

Läuft im Kassenbuch schon das Skript aus Abschnitt 6b, braucht es das nicht: Ist der Stand aus dem Kassenbuch gleich alt oder jünger, zeigt die App ihn (mit Kategorien und offenen Beiträgen). Beides zusammen schadet nicht – es gilt der jüngere Stand.

## 6d. Zugang ohne Finanzen, z. B. für den Aktivenvorstand (V30)

Die Gruppe `aktivenvorstand@…` nutzt die App wie alle anderen – Aufgaben, Sitzungen, Protokoll, Termine, Mitglieder, Vermietungen –, sieht aber keine Finanzen. Das regeln die Freigaben in Google: Wer eine Tabelle nicht öffnen darf, kommt auch mit der App nicht hinein. Darum liegen die Finanzen in einer eigenen Tabelle und einer eigenen Ablage. **Die Reihenfolge ist wichtig: erst trennen, dann freigeben.**

1. **App → Einrichtung:** bei „Google-Gruppe ohne Finanzen“ `aktivenvorstand@…` eintragen. Dann bei „Vorstand-Finanzen“ auf **„Finanzen trennen“**. Die App legt in deinem Drive zwei neue Tabellen an und prüft jede Zeile: **„Vorstand-Finanzen“** (Kontoauszüge, Stichworte und ihr Verlauf) und **„Vorstand-Daten (ohne Finanzen)“** (alles andere). Die bisherige Tabelle bleibt unverändert. Bis Schritt 4 sollte niemand etwas eintragen – das stünde nur in der alten.
2. **Geteilte Ablage „Vorstand-Finanzen“** anlegen, nur für `vorstand@…` („Mitbearbeiter“). Dorthin verschieben: „Vorstand-Finanzen“, die **Finanzübersicht** und die **bisherige „Vorstand-Daten“** (sie enthält noch alle Finanzen, auch im Versionsverlauf). Zwischen Ablagen verschieben darf nur ein „Verwalter“. Die IDs bleiben gleich, das Skript der Kassenwarte läuft weiter.
3. **„Vorstand-Daten (ohne Finanzen)“** in die Ablage „Vorstand“ verschieben. Umbenennen geht jederzeit.
4. **`config_vorstand.json` herunterladen** und in Drive über „Versionen verwalten → Neue Version hochladen“ ersetzen. Danach schließen alle die App einmal ganz und öffnen sie neu.
5. **Ablage „Vorstand“ durchsehen:** Kontoauszüge als PDF, alte Kassenlisten oder Kassenbücher gehören dort nicht (mehr) hin.
6. **Jetzt erst freigeben:** `aktivenvorstand@…` zur Ablage „Vorstand“ hinzufügen („Mitbearbeiter“), im Vorstandskalender „Änderungen an Terminen vornehmen“ erlauben und das Adressverzeichnis zum Lesen freigeben. Achtung: Wer das Adressverzeichnis öffnen darf, sieht in Google alle Spalten – auch Bank- oder Beitragsspalten, die die App ausblendet (V19).
7. **„Verbindung prüfen“:** Die Zeilen „Vorstand-Daten“, „Vorstand-Finanzen“ und „Gruppe ohne Finanzen“ müssen grün sein.
8. Unter „Ämter“ die Mitglieder des Aktivenvorstands mit ihrem Amt eintragen, damit ihr ihnen Aufgaben zuweisen könnt.

**Wer in beiden Gruppen ist, sieht die Finanzen.** Mitglieder des Aktivenvorstands, die bisher in `vorstand@…` stehen, dort also herausnehmen; ebenso darf `aktivenvorstand@…` nicht selbst Mitglied von `vorstand@…` sein. Braucht jemand die Finanzen für sein Amt (etwa ein Kassenwart), bleibt er in `vorstand@…`. Einladungen zu Sitzungen gehen an beide Gruppen.

Ausprobieren ohne Risiko: In der Demo zeigt Mehr → **„Als Aktivenvorstand ansehen“** die App so, wie die Gruppe sie sieht.

## 7. Für den Vorstand

- Adresse: `https://mscc-oss.github.io/fb-vorstands-app/` – installierbar: iPhone in Safari über Teilen → „Zum Home-Bildschirm“, Android in Chrome über das Menü → „Zum Startbildschirm hinzufügen“.
- Anmelden mit dem Verbindungskonto; beim ersten Mal die Berechtigungen bestätigen.
- **Cockpit „Bund in Zahlen“ (V20):** Die drei Grafiken (Nachwuchs, Altersstruktur, Keilbedarf) kommen aus dem Adressverzeichnis und brauchen dort die Spalten „Geburtsdatum“ (mit Jahr; auch „Gebdatum“, „Geb.-Datum“ oder „geboren am“, als „12.03.1956“ oder wie Google Tabellen es schreibt, z. B. „3/12/1956“) und „Rezeption“ (auch „Rezdatum“ oder „Mitglied seit“; ersatzweise „aktiv“) – sonst nichts einzustellen. Die Sterbetafel ist fest eingebaut; wie sie jedes Jahr im Juli auf die neue Ausgabe kommt, steht in `docs/ENTWICKLUNG.md` (typische Aufgaben).
- **Mitgliederstruktur (V22):** „Alte Herren je Aktivem“ braucht in `statusGruppen` eine Gruppe mit „Alter Herr“ und eine mit „Fux“ oder „Aktiver Bursche“ (wie in der Vorlage); die Aktivenzeit liest die App aus „aktiv“ und „AH seit“. „Wohnorte“ nimmt die Spalten „PLZ“ und „Ort“ (oder „PLZ Ort“); wer im Ausland wohnt, wird richtig gezählt, wenn eine Spalte „Land“ es sagt – sonst zählt eine fünfstellige Postleitzahl als deutsche. „Berufe“ liest die Spalte „Beruf“ (auch „Studium“ oder „Tätigkeit“) und schätzt das Berufsfeld aus Stichwörtern; was nicht passt, steht unter „Sonstige“ – ein Tipp darauf zeigt, wer dazugehört.
- **Mitglieder:** Über der Liste stehen fertige Filter – Gruppe und Status, „Geburtstag in 30 Tagen“, „Jubiläum“, „In <Ort>“, „Ohne E-Mail“ (Einladung per Post), „Ohne Anschrift“; die Kacheln oben wählen die Gruppe. Wer mit seinem Status zu keiner Gruppe passt, steht unter „Sonstige“; Admins sehen über der Liste, welche Status das sind – in `config_vorstand.json` unter `statusGruppen` einer Gruppe zuordnen (Abkürzungen wie AH, aB, iaB, EM, VG erkennt die App selbst). **Verstorbene** zeigt die App nicht: Im Adressverzeichnis eine Spalte mit der Überschrift **„verstorben“** anlegen (wo, ist egal) und Verstorbene dort mit „x“ markieren – „ja“, ein Häkchen oder das Sterbedatum gehen auch; leer, „nein“ oder „0“ zählen nicht. Ein Status wie „verstorben“ oder „†“ reicht ebenfalls. Die Kachel „Im Verzeichnis“ nennt, wie viele ausgeblendet sind. Die Anschrift darf in einer Spalte „Straße“ oder in zwei Zeilen „Strasse1“ und „Strasse2“ stehen (in „Strasse2“ etwa das Zimmer im Haus oder nur die Hausnummer), dazu „PLZ“ und „Ort“ oder „PLZ Ort“. Spalten „aktiv“ (Jahr, Datum oder Semester wie „WS 76/77“; ohne sie gilt die Rezeption) und „AH seit“ (oder „Philistrierung“) zeigt die App unter jedem Namen; danach und nach dem Alter filtern die Dekaden-Chips. Antippen zeigt alle Angaben einer Person aus dem Adressverzeichnis. Neue Spalten dort erscheinen von selbst unter „Weitere Angaben“; Spalten mit Bank- oder Beitragsdaten zeigt die App nie (V19).
- Im Kalendertermin einer Sitzung steht die Tagesordnung samt Links zur Sitzung und zum Protokoll-Dokument; die App hält sie aktuell. Alle Beschlüsse stehen im **Beschlussbuch** (Sitzungen → „Beschlussbuch“ oder Mehr), durchsuchbar und druckbar.
- Tipp für die erste Sitzung: Sitzung anlegen, jeder reicht seine TOPs ein. In der Sitzung schreiben alle gemeinsam im Protokoll-Dokument unter „Notizen“ mit (Link auf der Sitzungsseite und im Protokoll-Fenster); Anwesende sowie je TOP Ergebnis, Beschlüsse und Aufgaben kommen ins Protokoll-Fenster der App – beim Speichern trägt sie die App in den Abschnitt der Sitzung ein. Überschrift, Tagesordnung, „Anwesend“ und „Ergebnisse, Beschlüsse und Aufgaben“ im Dokument ändert man in der App; was man dort direkt ändert, überschreibt sie beim nächsten Speichern.
- Die App startet aus dem Speicher des Geräts und lädt neue Versionen im Hintergrund. Nach einer Veröffentlichung erscheint „Neue Version der App verfügbar“ – „Neu laden“ tippen; sonst läuft die neue Version nach einer längeren Pause oder beim nächsten Start (V18). Fenster, die beim Wechsel offen sind, laufen bis zum Neuladen mit ihrer bisherigen Version weiter – nie mit Teilen beider (V29).
- Beim ersten Anmelden nach dem Update auf das Protokoll-Dokument fragt Google einmal nach dem Zugriff auf Google Docs – zustimmen. Wer noch angemeldet ist, sieht in der App den Hinweis „Zugriff auf Google Docs fehlt“ mit „Neu anmelden“.

## 8. Amtswechsel

1. In der Gruppe `vorstand@…` (ohne Finanzen: `aktivenvorstand@…`, Abschnitt 6d) die neuen Amtsträger aufnehmen, die alten entfernen. Damit verlieren die alten den Zugang zur App und zu allen Dateien der Ablage.
2. In `config_vorstand.json` `rollen` und ggf. `admins` anpassen: in der App unter Einrichtung ändern, herunterladen und in Drive über **Rechtsklick → Dateiinformationen → Versionen verwalten → Neue Version hochladen** ersetzen – so bleibt die Drive-ID gleich und `config.js` muss nicht geändert werden.
3. Vorstandskalender: Liegt er im Konto einer Person statt eines Amtskontos, die Inhaberschaft übertragen.
4. Finanzübersicht: Der tägliche Lauf läuft im Konto dessen, der `einrichten` ausgeführt hat. Der neue Kassenwart führt `einrichten` einmal selbst aus; der alte Lauf endet, sobald das alte Konto keinen Zugriff mehr hat. Ebenso bei den Kontoauszügen (V24): `kontoauszuegeEinrichten` einmal selbst ausführen; dazu braucht der neue Kassenwart den Ordner mit den Auszügen.

## 9. Protokoll-Dokument nachträglich einrichten

Für eine schon eingerichtete App (Update auf V16):

1. Cloud Console (Admin-Konto, Projekt `Vorstands-App`) → „APIs und Dienste“ → „Bibliothek“ → **Google Docs API** → „Aktivieren“.
2. App → **Einrichtung** → „Protokoll-Dokument“ → **„Neu anlegen“** (oder die Adresse eines vorhandenen Dokuments eintragen). Das neue Dokument in die Ablage „Vorstand“ verschieben – die ID bleibt gleich.
3. **„Verbindung prüfen“** – die Zeile „Protokoll-Dokument“ muss grün sein.
4. **`config_vorstand.json` herunterladen** und in Drive über **Rechtsklick → Dateiinformationen → Versionen verwalten → Neue Version hochladen** ersetzen – nicht als neue Datei hochladen, sonst stimmt die Drive-ID in `config.js` nicht mehr.
5. Alle melden sich einmal neu an und erlauben den Zugriff auf Google Docs. Neue Sitzungen bekommen ihren Abschnitt sofort, bestehende auf der Sitzungsseite mit „Abschnitt im Protokoll-Dokument anlegen“ oder spätestens beim Speichern des Protokolls.

Wird das Dokument nach Jahren sehr lang, ein neues anlegen und eintragen; die Abschnitte älterer Sitzungen bleiben im alten Dokument, ihre Links funktionieren weiter. Wird eine Sitzung in der App gelöscht, bleibt ihr Abschnitt im Dokument – dort von Hand löschen.

## 10. Fehlerbehebung

| Meldung | Ursache und Abhilfe |
|---|---|
| Google: `redirect_uri_mismatch` | Weiterleitungs-URI im Zugangsschlüssel nicht exakt wie in Abschnitt 4 (https, Schrägstrich am Ende) – korrigieren oder nach einer Änderung noch etwas warten. |
| Google: `origin_mismatch` | JavaScript-Quelle mit Pfad oder Schrägstrich eingetragen – nur `https://mscc-oss.github.io`. |
| Google: `org_internal` | Mit einem Konto außerhalb der Verbindung angemeldet, z. B. einem privaten Gmail-Konto. |
| Google: „Zugriff blockiert“ / `admin_policy_enforced` | Der Workspace lässt die App nicht zu: Admin-Konsole → Sicherheit → Zugriffs- und Datenverwaltung → API-Steuerung → die App (Client-ID) als vertrauenswürdig einstufen. |
| Google: „… API has not been used in project …“ | Die genannte API ist im Cloud-Projekt nicht aktiviert (Abschnitt 4, Schritt 2). |
| „Diese App ist dem Vorstand vorbehalten“ | Das Konto kann `config_vorstand.json` nicht lesen: nicht in der Gruppe, Datei nicht in der Ablage „Vorstand“ oder falsche `privateConfigId` in `config.js`. War die Drive-ID nur auf diesem Gerät eingetragen, steht darunter **„Drive-ID entfernen“** – dann startet die App wie vorher. |
| „… liegt im Papierkorb“ | Die eingetragene Drive-ID gehört zu einer gelöschten `config_vorstand.json` – etwa weil eine korrigierte Datei neu hochgeladen statt als neue Version ersetzt wurde. Die alte Datei wiederherstellen und über „Versionen verwalten“ ersetzen, oder die Drive-ID der neuen Datei eintragen (auf dem Gerät: „Drive-ID entfernen“, dann in der Einrichtung; für alle: `privateConfigId` in `config.js`). |
| „Falsches Konto“ | Mit einem privaten Google-Konto angemeldet – abmelden, mit dem Verbindungskonto anmelden. |
| „App-Einstellungen fehlerhaft“ | `config_vorstand.json` ist ungültig (die Meldung nennt den Grund, z. B. „admins“ leer) oder eine Nur-lesen-Tabelle ist als Schreibziel eingetragen. Korrigierte Datei in Drive über **Rechtsklick → Dateiinformationen → Versionen verwalten → Neue Version hochladen** ersetzen – die ID bleibt gleich. War die Drive-ID nur auf diesem Gerät eingetragen, geht es auch über **„Drive-ID entfernen“** auf der Anmeldeseite zurück in die Einrichtung. |
| „Kein Zugang zu den Finanzen“, oder „Finanzen“ fehlt im Menü | Das Konto darf „Vorstand-Finanzen“ nicht öffnen (Abschnitt 6d). Soll es die Finanzen sehen: in die Gruppe `vorstand@…` aufnehmen; Google braucht dafür manchmal etwas Zeit, danach die App neu öffnen. |
| „Hier stehen noch Finanzdaten“ (Einrichtung) | Unter „Vorstand-Daten“ ist noch die alte Tabelle eingetragen, oder sie wurde von Hand ergänzt. „Finanzen trennen“ und die neuen IDs übernehmen (Abschnitt 6d). |
| „In „Vorstand-Daten“ fehlt das Blatt …“ | Die Tabelle stammt aus einer älteren Version der App (z. B. ohne „Zimmer“), oder ein Blatt wurde versehentlich gelöscht (etwa „Verlauf“ statt „Vermietungen“). Einrichtung → „Verbindung prüfen“ → **„Tabelle ergänzen“**; einen gelöschten Verlauf mit Inhalt holt Datei → Versionsverlauf in Google Tabellen zurück. Vorhandene Einträge bleiben, ein altes Blatt wie „Vermietungen“ kann danach von Hand gelöscht werden. |
| Fläche wie „46154 m²“ oder Hinweis „Fläche … als Datum gespeichert“ | Bei einer früheren Übernahme hat Google Tabellen eine Kommazahl als Datum gespeichert. Die App zeigt schon die richtige Fläche; auf der Seite Vermietungen „Korrigieren“ antippen – dann steht sie auch in „Vorstand-Daten“ richtig. |
| „… gibt es keine Spalte ‚Zimmer‘“ bei der Übernahme | Falsche Tabelle eingetragen: gebraucht wird die bisherige Zimmerliste, nicht „Vorstand-Daten“. Die Meldung nennt die Blätter der Tabelle; steht die Liste in einem anderen Blatt, dessen Namen unter „Blatt“ eintragen. |
| „Tabelle passt nicht“ (Kopfzeile) | In „Vorstand-Daten“ wurde eine Kopfzeile von Hand geändert oder eine Spalte eingefügt. Zeile 1 wiederherstellen (Versionsverlauf); eigene Spalten nur rechts neben dem Schema. |
| „Inzwischen geändert“ (Konflikt) | Jemand anderes hat denselben Eintrag gerade gespeichert. Die App lädt den neuen Stand – Änderung erneut eintragen. |
| „Zugriff auf Google Docs fehlt“ / „Für das Protokoll-Dokument bitte einmal neu anmelden“ | Das Konto hat dem neuen Recht `documents` noch nicht zugestimmt. „Neu anmelden“ und bei Google alles erlauben. In der App ist alles gespeichert; das nächste Speichern trägt es ins Dokument nach. |
| „Die Google-Docs-Schnittstelle ist … nicht eingeschaltet“ | Google Docs API im Cloud-Projekt aktivieren (Abschnitt 9, Schritt 1). |
| „Das Protokoll-Dokument ist für dich nicht erreichbar“ | Falsche ID, Dokument im Papierkorb oder nicht für die Gruppe freigegeben. Einrichtung → „Verbindung prüfen“ zeigt den Grund. |
| „Im Protokoll-Dokument steht bei „…“ Text, der nicht von der App stammt“ | Jemand hat mitten in einen Teil geschrieben, den die App pflegt (Überschrift, Tagesordnung, Anwesend oder Ergebnisse). Die App lässt diesen Teil unverändert. Den eigenen Text dort herausnehmen (z. B. unter „Notizen“ einfügen) – beim nächsten Speichern trägt die App den Teil wieder ein. |
| „Nicht erlaubt“ | Der Wächter hat eine Anfrage außerhalb der Schreibziele verhindert. Im normalen Betrieb kommt das nicht vor – bitte mit dem Ablauf den Entwicklern melden. |
| Vorstandskalender „nur lesbar“ | Freigabe für die Gruppe auf „Änderungen an Terminen vornehmen“ stellen. |
| Finanzen leer | Läuft das Skript in den Kassenbüchern? In Apps Script unter „Ausführungen“ nachsehen, ggf. `aktualisieren` von Hand starten. |
| „Bitte prüfen: Die Summe stimmt nicht …“ (Kontoauszug) | Alter Saldo und Buchungen ergeben nicht den neuen Saldo – nichts gespeichert. Meist hat die Postbank den Aufbau des Auszugs geändert: Datei aufheben und den Admins Bescheid geben (Abschnitt 6c). |
| „Bitte prüfen: Kein lesbarer Kontoauszug der Postbank …“ / „… Das ist keine PDF-Datei …“ | Ein Scan, ein Bildschirmfoto, eine CSV-Datei oder ein Auszug einer anderen Bank. Den Auszug oder die Umsätze als PDF aus dem Online-Banking laden. |
| „… überschneidet sich mit dem Eingelesenen …, und die Kontostände passen nicht zusammen“ | Die Liste deckt einen schon eingelesenen Zeitraum nur teilweise ab, und an der Grenze stimmt der Kontostand nicht. Eine Liste ab dem genannten Tag einlesen – sie ersetzt dann das Eingelesene (Abschnitt 6c). |
| „Vor … fehlt wohl ein Auszug“ nach Umsätzen | Die Liste davor wurde am selben Tag erstellt, an dem sie endet; später an diesem Tag Gebuchtes fehlt. Eine Liste einlesen, die an diesem Tag beginnt (oder früher). |
| „Bitte prüfen: Auszug … ist vom Konto …1234, der AHV hat schon Auszüge vom Konto …5678 …“ | Je Kasse nimmt die App die Auszüge eines Kontos. Bei der richtigen Kasse einlesen; war der erste Auszug falsch zugeordnet: unter „Eingelesene Kontoauszüge“ entfernen und neu einlesen. |
| Kein Knopf „Kontoauszug einlesen“, Hinweis auf das Blatt „Kontoauszuege“ | Die Tabelle stammt aus einer älteren Version: Einrichtung → „Prüfen“ → „Tabelle ergänzen“ (Abschnitt 6c). |
| „In „Vorstand-Daten“ fehlen neue Spalten (Blatt „Kontoauszuege“)“ | Das Blatt stammt aus einer älteren Version (ohne „kategorien“): Einrichtung → „Prüfen“ → „Tabelle ergänzen“. Gelesen wird bis dahin trotzdem (Abschnitt 6c). |
| Unter „Konto …“ steht „Nicht zugeordnet“ | Auszüge, die vor den Kategorien eingelesen wurden. Noch einmal einlesen – die App ersetzt ihre Summen (Abschnitt 6c). |
| „… Auszüge sind nach älteren Stichworten eingeordnet“ | Die Stichworte haben sich geändert, seit diese Auszüge eingelesen wurden. „Neu einlesen“ und die PDFs wählen – oder „Ausblenden“, wenn die Dateien fehlen (Abschnitt 6c). |
| Kein Knopf „Stichworte“, Hinweis auf das Blatt „Stichworte“ | Die Tabelle stammt aus einer älteren Version: Einrichtung → „Prüfen“ → „Tabelle ergänzen“ (Abschnitt 6c). |
| Nach einem Update „Unbekanntes Blatt …“ oder ein Fehler, den „Erneut versuchen“ nicht behebt | Die App ganz schließen (iPhone: im App-Umschalter nach oben wischen) und neu öffnen. Vor V29 konnte eine Seite beim Wechsel Dateien zweier Versionen mischen; seit V29 bleibt jede offene Seite bis zum Neuladen bei ihrer Version. |
