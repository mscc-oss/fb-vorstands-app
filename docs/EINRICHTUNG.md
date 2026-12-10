# Einrichtung der Vorstands-App

Für die Admins. Einmal etwa eine Stunde; danach braucht es beim Amtswechsel nur noch die Schritte in Abschnitt 8. Ausprobieren geht vorher ohne alles: Auf der Anmeldeseite „Demo mit erfundenen Daten ansehen“.

Benötigt werden: ein Konto mit Admin-Rechten im Google Workspace der Verbindung (für Gruppe und geteilte Ablage), Zugriff auf die Google Cloud Console und Schreibrechte im GitHub-Repository der App.

## 1. Gruppe und geteilte Ablage „Vorstand“

1. **Google-Gruppe** anlegen, z. B. `vorstand@frankonia-brunonia.de` (Admin-Konsole → Gruppen). Mitglieder: alle, die die App nutzen sollen (Aktivenvorstand, AH-Vorstand, HBV-Vorstand, Hauswart …).
2. **Geteilte Ablage „Vorstand“** anlegen (Google Drive → Geteilte Ablagen → Neu). Die Gruppe mit der Rolle **„Mitbearbeiter“** hinzufügen (darf Dateien anlegen und bearbeiten, aber nicht löschen oder verschieben); ein bis zwei Admins als „Verwalter“.
3. In der Ablage die Ordner **„Protokolle“** und **„Verträge“** anlegen.

Warum eine geteilte Ablage: Dateien gehören dann dem Verein, nicht dem Amtsinhaber (V2).

## 2. Kalender

1. **Vorstandskalender:** In Google Kalender einen neuen Kalender „Vorstand“ anlegen – am besten mit einem Amtskonto, das beim Amtswechsel weitergegeben wird, sonst die Inhaberschaft später übertragen. Unter „Für bestimmte Personen oder Gruppen freigeben“ die Gruppe `vorstand@…` mit **„Änderungen an Terminen vornehmen“** hinzufügen. Die Kalender-ID steht unter „Kalender integrieren“ (`…@group.calendar.google.com`).
2. **Kalender der Verbindung** (freiwillig): die ID des vorhandenen Kalenders; Lesen genügt. Die App schreibt nie hinein.

## 3. Tabellen

- **„Vorstand-Daten“** legt am einfachsten die App an (Abschnitt 5, „Neu anlegen“). Von Hand: eine Tabelle mit den Blättern `Aufgaben`, `Sitzungen`, `Tagesordnung`, `Beschluesse`, `Vermietungen`, `Fristen`, `Verlauf` und den Kopfzeilen aus [ENTWICKLUNG.md](ENTWICKLUNG.md), Abschnitt 4. Sie gehört in die Ablage „Vorstand“.
- **„Finanzübersicht“:** eine leere Tabelle in der Ablage „Vorstand“. Die Blätter „Stand“ und „Kategorien“ legt das Skript beim ersten Lauf selbst an (Abschnitt 6). Tipp: Wer verhindern will, dass jemand die Zahlen von Hand ändert, schützt beide Blätter (Daten → Geschützte Blätter und Bereiche) und erlaubt das Bearbeiten nur den Kassenwarten.
- **Kassenbücher AHV und HBV** bleiben, wo sie sind – **nicht** in der Ablage „Vorstand“, sonst kann sie der ganze Vorstand lesen. Freigegeben nur für Kassenwart und Vorsitz (V6).
- **Adressverzeichnis** (freiwillig): die vorhandene Tabelle des Schriftwarts; die Gruppe braucht Leserechte. Die App liest nur.

## 4. OAuth-Client in der Google Cloud Console

1. Ein Projekt anlegen (z. B. „Vorstands-App“) und diese APIs aktivieren: **Google Sheets API**, **Google Calendar API**, **Google Drive API**, **People API**.
2. **OAuth-Zustimmungsbildschirm:** Nutzertyp **„Intern“** (nur Konten der Domain), App-Name „Vorstand Frankonia-Brunonia“. Bereiche: `openid`, `email`, `profile`, `…/auth/drive.readonly`, `…/auth/spreadsheets`, `…/auth/calendar.events`, `…/auth/directory.readonly`.
3. **Anmeldedaten → OAuth-Client-ID → Webanwendung:**
   - Autorisierte JavaScript-Quellen: `https://mscc-oss.github.io` und zum Entwickeln `http://localhost:8080`
   - Autorisierte Weiterleitungs-URIs: `https://mscc-oss.github.io/fb-vorstands-app/` und `http://localhost:8080/`
4. Die **Client-ID** notieren (`…apps.googleusercontent.com`). Sie ist nicht geheim.

Warum genau diese Rechte und nicht mehr: V4 in [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md). Was die App mit `spreadsheets` und `calendar.events` darf, begrenzt zusätzlich der Wächter im Code.

## 5. App verbinden

1. **GitHub Pages einschalten:** Repository → Settings → Pages → Source: **„GitHub Actions“**. Jeder Push auf `main` veröffentlicht die App unter `https://mscc-oss.github.io/fb-vorstands-app/` (`.github/workflows/pages.yml`).
2. Die App öffnen → **Einrichtung** → Client-ID eintragen → mit dem eigenen Verbindungskonto anmelden. Solange noch keine private Konfiguration eingetragen ist, darf jedes Konto der Domain die Einrichtung öffnen (V9).
3. **Tabelle „Vorstand-Daten“:** ID eintragen oder **„Neu anlegen“**. Die neue Tabelle entsteht im eigenen Drive; danach in die Ablage „Vorstand“ verschieben (die ID bleibt gleich).
4. Vorstandskalender, Kalender der Verbindung, Adressverzeichnis (und ggf. Blattname), Finanzübersicht, Kassenbücher (nur für Link und Prüfung), Ordner, **Admins**, **Rollen** (E-Mail → Amt, z. B. „x – Sprecher“), Gruppe des Vorstands, Objekte im Haus und Statusgruppen eintragen. Statt einer ID geht auch die ganze Adresse aus dem Browser.
5. **„Verbindung prüfen“**, bis alles grün ist. Gelb heißt freiwillig oder nur ein Hinweis; ein nicht lesbares Kassenbuch ist richtig so, wenn nur Kassenwart und Vorsitz Zugriff haben.
6. **`config_vorstand.json` herunterladen** und in die Ablage „Vorstand“ hochladen (Vorlage zum Vergleich: `config_vorstand.beispiel.json`). Ihre Drive-ID in der Einrichtung bei „Drive-ID von config_vorstand.json“ eintragen.
7. **`config.js` herunterladen**, im Repository ersetzen und auf `main` hochladen. Ab jetzt prüft die App bei jeder Anmeldung, ob das Konto `config_vorstand.json` lesen kann – wer nicht in der Gruppe ist, sieht „Diese App ist dem Vorstand vorbehalten“.

Bis `config.js` veröffentlicht ist, gelten die Eingaben nur auf dem eigenen Gerät. `config_vorstand.json` gehört **nie** ins Repository. Die Demo lässt sich mit `demoErlaubt: false` in `config.js` abschalten.

## 6. Finanzübersicht (je Kassenbuch, durch den Kassenwart)

1. Im Kassenbuch: **Erweiterungen → Apps Script**, den Inhalt von `apps-script/Finanzuebersicht.gs` einfügen, speichern.
2. Oben in `EINSTELLUNGEN` eintragen: `verband` (`AHV` oder `HBV`), die ID der Finanzübersicht, den Namen des Blatts mit den Buchungen und die **Spaltennamen** (Datum, Kategorie und entweder eine Spalte „Betrag“ mit Vorzeichen oder zwei Spalten „Einnahme“/„Ausgabe“), den Anfangsbestand und – freiwillig – das Blatt für den Beitragsabgleich mit der Spalte des offenen Betrags. Beim zweiten Kassenbuch am besten eine andere Uhrzeit (`stunde`).
3. Die Funktion **`einrichten`** auswählen und ausführen, Berechtigungen bestätigen. Sie legt den täglichen Lauf an und schreibt gleich die erste Übersicht.
4. Der Kassenwart braucht Bearbeitungsrechte an der Finanzübersicht (als Mitglied der Gruppe hat er sie; sonst die Datei direkt für ihn freigeben).

In die Übersicht kommen nur Summen: Kontostand, Einnahmen und Ausgaben des Jahres, Summen je Kategorie für die letzten Jahre, Anzahl und Summe offener Beiträge – keine Namen, keine Einzelbuchungen. Jeder Verband ersetzt nur seine eigenen Zeilen.

## 7. Für den Vorstand

- Adresse: `https://mscc-oss.github.io/fb-vorstands-app/` – auf dem Handy über „Zum Startbildschirm hinzufügen“ installierbar.
- Anmelden mit dem Verbindungskonto; beim ersten Mal die Berechtigungen bestätigen.
- Tipp für die erste Sitzung: Sitzung anlegen, jeder trägt seine TOPs ein, in der Sitzung je TOP Notizen, Beschlüsse und Aufgaben festhalten, danach „Protokoll“ → drucken oder als PDF in „Protokolle“ ablegen.

## 8. Amtswechsel

1. In der Gruppe `vorstand@…` die neuen Amtsträger aufnehmen, die alten entfernen. Damit verlieren die alten den Zugang zur App und zu allen Dateien der Ablage.
2. In `config_vorstand.json` `rollen` und ggf. `admins` anpassen: in der App unter Einrichtung ändern, herunterladen und in Drive über **Datei → Versionen verwalten → Neue Version hochladen** ersetzen – so bleibt die Drive-ID gleich und `config.js` muss nicht geändert werden.
3. Vorstandskalender: Liegt er im Konto einer Person statt eines Amtskontos, die Inhaberschaft übertragen.
4. Finanzübersicht: Der tägliche Lauf läuft im Konto dessen, der `einrichten` ausgeführt hat. Der neue Kassenwart führt `einrichten` einmal selbst aus; der alte Lauf endet, sobald das alte Konto keinen Zugriff mehr hat.

## 9. Fehlerbehebung

| Meldung | Ursache und Abhilfe |
|---|---|
| „Diese App ist dem Vorstand vorbehalten“ | Das Konto kann `config_vorstand.json` nicht lesen: nicht in der Gruppe, Datei nicht in der Ablage „Vorstand“ oder falsche `privateConfigId` in `config.js`. |
| „Falsches Konto“ | Mit einem privaten Google-Konto angemeldet – abmelden, mit dem Verbindungskonto anmelden. |
| „App-Einstellungen fehlerhaft“ | `config_vorstand.json` ist ungültig oder eine Nur-lesen-Tabelle ist als Schreibziel eingetragen. In der Einrichtung prüfen und neu herunterladen. |
| „Tabelle passt nicht“ (Kopfzeile) | In „Vorstand-Daten“ wurde eine Kopfzeile von Hand geändert oder eine Spalte eingefügt. Zeile 1 wiederherstellen (Versionsverlauf); eigene Spalten nur rechts neben dem Schema. |
| „Inzwischen geändert“ (Konflikt) | Jemand anderes hat denselben Eintrag gerade gespeichert. Die App lädt den neuen Stand – Änderung erneut eintragen. |
| „Nicht erlaubt“ | Der Wächter hat eine Anfrage außerhalb der beiden Schreibziele verhindert. Im normalen Betrieb kommt das nicht vor – bitte mit dem Ablauf den Entwicklern melden. |
| Vorstandskalender „nur lesbar“ | Freigabe für die Gruppe auf „Änderungen an Terminen vornehmen“ stellen. |
| Finanzen leer | Läuft das Skript in den Kassenbüchern? In Apps Script unter „Ausführungen“ nachsehen, ggf. `aktualisieren` von Hand starten. |
