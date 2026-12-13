# Entwicklungsentscheidungen der Vorstands-App

Jede grundlegende Entscheidung steht hier als Eintrag mit Kontext, Entscheidung und Folgen. Geänderte Entscheidungen werden nicht gelöscht, sondern als „ersetzt durch Vn“ markiert. Die Abstimmungsfassung für den Vorstand mit Bildern und offenen Fragen ist [LOESUNGSVORSCHLAG.md](LOESUNGSVORSCHLAG.md).

**Herkunft:** Die App ist aus der Mitglieder-App entstanden (Repository `janbellin-pixel/fb-app`). Deren Entscheidungen heißen E1–E68. Wo der Code noch auf ein E… verweist (z. B. E43 private Konfiguration, E53 Darstellung, E66 gemeinsame Abrufe), gilt die Begründung in `docs/ENTSCHEIDUNGEN.md` der Mitglieder-App. Die Vorstands-App zählt mit **V** neu.

---

## V1 · Eigenständige App auf dem Unterbau der Mitglieder-App

**Kontext:** Der Vorstand braucht Aufgaben, Sitzungen, Fristen, Vermietungen und einen Überblick über Mitglieder und Finanzen. Er muss dafür schreiben dürfen. Die Mitglieder-App ist bewusst fast nur lesend und hat schmale Rechte.

**Entscheidung:** Eine eigene App mit eigenem Repository, eigener Adresse und eigener OAuth-Client-ID. Übernommen werden Anmeldung (`js/auth.js`), der Zugriff auf Google (`js/google/client.js`), sicheres HTML (`js/html.js`), Router, Gestaltung, Schriftgröße und Darstellung, die private Konfiguration in Drive (wie E43) und das Wächter-Prinzip. Entfernt wurden Liedermappe, Galerie, Forum, Bundesbote, DS-Zeitung, Chat, Push, Einladungen, Profile und die Datenschutz-Abfrage der Mitglieder.

**Folgen:** Die Mitglieder-App bleibt unverändert und behält ihre schmalen Rechte. Verbesserungen am gemeinsamen Unterbau werden von Hand übertragen. Push für Aufgaben und Fristen ist später denkbar (eigene Entscheidung nötig).

Einen gemeinsamen Zugangsschlüssel (OAuth-Client) mit der Mitglieder-App gibt es bewusst nicht: Beide Apps fordern `include_granted_scopes` an, mit einem gemeinsamen Schlüssel kämen in jedes Token die Rechte beider Apps (die Mitglieder-App bekäme bei Vorstandsmitgliedern `spreadsheets`, die Vorstands-App die Drive- und Chat-Rechte der Mitglieder-App). Außerdem zeigte Google beim Zustimmen den Namen der Mitglieder-App, und Admin-Konsole und Widerruf könnten die beiden nicht trennen. Der eigene Schlüssel liegt in einem eigenen Cloud-Projekt der Organisation, angelegt mit dem Admin-Konto ([EINRICHTUNG.md](EINRICHTUNG.md), Abschnitt 4).

## V2 · Die Daten gehören dem Verein, nicht dem Amtsinhaber

**Kontext:** In der Mitglieder-App liegen eigene Dateien im Drive des jeweiligen Mitglieds. Für Vorstandsunterlagen wäre das falsch: Beim Amtswechsel gingen sie verloren.

**Entscheidung:** Alles liegt in einer **geteilten Ablage „Vorstand“** im Workspace. Mitglied der Ablage ist die Google-Gruppe des Vorstands (z. B. `vorstand@…`) mit der Rolle „Mitbearbeiter“; der Vorstandskalender ist für dieselbe Gruppe mit „Änderungen an Terminen vornehmen“ freigegeben.

**Folgen:** Beim Amtswechsel wird nur die Gruppe gepflegt (und in `config_vorstand.json` die Liste `rollen`). Dateien, Kalender und Verlauf bleiben.

## V3 · Google Tabellen als Datenbank, mit einer Tabellen-Schicht

**Kontext:** Kein eigener Server, keine laufenden Kosten, im Notfall ohne App lesbar und korrigierbar.

**Entscheidung:** Eine Tabelle **„Vorstand-Daten“** mit einem Blatt je Bereich (Schema in `js/vorstand/schema.js`). Die **Tabellen-Schicht** `js/vorstand/tabelle.js` behandelt Zeilen als Datensätze:
- feste `id` je Zeile; gelöscht wird nie, nur archiviert;
- **optimistische Sperre:** vor dem Ändern wird die Zeile frisch gelesen; passt `geaendert` nicht zum bearbeiteten Stand, gibt es einen `KonfliktError` statt stillem Überschreiben – die Oberfläche lädt dann neu und meldet es;
- Zeilen werden über die `id` gefunden, Sortieren in Google schadet nicht;
- jede Änderung wird zusätzlich im Blatt „Verlauf“ angehängt, nur mit den geänderten Feldern;
- die Kopfzeile jedes Blatts wird mit dem Schema verglichen; passt sie nicht, schreibt die App nichts.

**Folgen:** Einige tausend Zeilen je Blatt sind kein Problem. Neue Spalten nur hinten anfügen; in vorhandenen Tabellen ergänzt die Einrichtung die Kopfzeile mit einem Klick (V13), sonst meldet die App „Tabelle passt nicht“. Spalten rechts neben dem Schema liest und schreibt die App nicht.

## V4 · Schreiben ja – aber nur in zwei Ziele (ergänzt durch V16: Protokoll-Dokument als drittes Ziel)

**Kontext:** Für Aufgaben und Sitzungen muss die App schreiben. Google kennt keinen Scope „nur diese eine Tabelle“, und `drive.file` reicht nicht, weil mehrere Konten in dieselbe Tabelle schreiben (es gilt nur für Dateien, die das jeweilige Konto mit der App angelegt hat).

**Entscheidung:** Scopes `openid email profile drive.readonly spreadsheets calendar.events`, im Workspace dazu `directory.readonly`. Kein `drive.file`, kein voller Drive-Zugriff. Was mit `spreadsheets` und `calendar.events` erlaubt ist, schränkt der **Wächter** (`js/vorstand/waechter.js`) im Code ein:
- **Tabelle „Vorstand-Daten“:** nur Blätter aus dem Schema, nur Werte, immer roh (`valueInputOption=RAW`); Zeilen anhängen nur mit `insertDataOption=INSERT_ROWS`; genau eine ganze Zeile ab Zeile 2 überschreiben (einzeln oder gebündelt per `values:batchUpdate`); „Verlauf“ nur anhängen. Kein Leeren, kein Umbau der Tabelle.
- **Vorstandskalender:** Termine anlegen, ändern, löschen. Im eigenen Kalender nur die eigene Zu-/Absage (`PATCH` nur mit `attendees`).
- **Google Drive:** gar nichts.
- **Konfiguration:** Ist eine Nur-lesen-Ressource (Adressverzeichnis, Finanzübersicht, Kassenbücher, Kalender der Verbindung) zugleich als Schreibziel eingetragen, startet die App nicht (`zielePruefen`).

**Folgen:** Kassenwarte und Schriftwart können ihre Tabellen bei Google weiter selbst bearbeiten – aus der App heraus nicht. Jede neue Schreibfunktion braucht eine enge Regel und Tests (erlaubt und gesperrt) in `tests/vorstand-waechter.test.mjs`. Die strenge CSP aus der Mitglieder-App bleibt, damit kein fremder Code mit diesen Rechten läuft.

## V5 · Notizen gehören zur Sitzung, das Protokoll entsteht daraus (Notizen je Punkt: ersetzt durch V16)

**Kontext:** Ein Google-Dokument direkt aus der App anzulegen hieße, in Drive zu schreiben – das schließt V4 aus (in vorhandene Ordner der Ablage ginge es nur mit vollem Drive-Zugriff oder dem Google Picker; beides hat schon die Mitglieder-App verworfen, E46).

**Entscheidung:** Notizen, Ergebnisse und Beschlüsse werden je TOP in „Vorstand-Daten“ festgehalten. Die App zeigt daraus das **Protokoll als Druckansicht** (`#/sitzung/<id>/protokoll`: drucken, als PDF sichern, als Text kopieren, „protokolliert“ setzen). Ein Google-Dokument kann später ein optionales Skript `Protokoll.gs` im Konto eines Verantwortlichen anlegen (noch nicht gebaut; die Spalte `protokollId` ist dafür vorgesehen). Verträge legt der Hauswart wie gewohnt in Drive ab; die App verlinkt sie nur.

**Folgen:** Kein Drive-Schreibrecht nötig. Wer ein Dokument im Ordner „Protokolle“ braucht, speichert die Druckansicht als PDF und lädt sie hoch – bis `Protokoll.gs` existiert.

*Seit V16:* Die Notizen schreibt der Vorstand gemeinsam in ein fortlaufendes Google-Dokument; die App setzt dort je Sitzung einen Abschnitt und trägt Ergebnisse, Beschlüsse und Aufgaben ein. `protokollId` enthält jetzt den Link zu diesem Abschnitt, `Protokoll.gs` entfällt. Druckansicht, Ergebnisse und Beschlüsse je Punkt bleiben.

## V6 · Finanzen nur lesen – und nur Summen

**Kontext:** Wer eine Tabelle lesen darf, kann alles darin lesen. Einzelbuchungen und Beitragsstände einzelner Personen in der App auszublenden wäre kein Schutz.

**Entscheidung:** Die Kassenbücher von AHV und HBV bleiben, wo sie sind, nur für Kassenwarte und Vorsitz freigegeben. Je Kassenbuch schreibt `apps-script/Finanzuebersicht.gs` einmal am Tag nur Summen in die Tabelle **„Finanzübersicht“** der Ablage (Blätter „Stand“ und „Kategorien“); jeder Verband ersetzt dabei nur seine eigenen Zeilen. Die Zuordnung der Spalten (Datum, Betrag oder Einnahme/Ausgabe, Kategorie, Beitragsabgleich) steht in `EINSTELLUNGEN` im Skript selbst, nicht in `config_vorstand.json`: Das Skript läuft im Konto des Kassenwarts neben seinen Daten und soll nicht von der Konfiguration des Vorstands abhängen. Die App liest nur die Übersicht; das Kassenbuch verlinkt sie bloß (öffnen kann es nur, wer dort freigegeben ist).

**Folgen:** Keine Namen und keine Einzelbuchungen in der Ablage. Geprüft mit nachgebauten Tabellen in `tests/finanzuebersicht.test.mjs`.

## V7 · Online schreiben, offline lesen (Laden der App-Dateien: ersetzt durch V18)

**Kontext:** Spät nachgereichte Offline-Änderungen mehrerer Personen erzeugen Konflikte, die niemand auflösen will.

**Entscheidung:** Gelesenes wird zwischengespeichert, Änderungen gehen nur online hinaus. Der Service Worker (`sw.js`) lädt die App-Dateien zuerst aus dem Netz und nur ohne Netz aus dem Zwischenspeicher. *(Seit V18 kommen die App-Dateien aus dem Speicher der jeweiligen Version; online schreiben, offline lesen gilt weiter.)*

**Folgen:** Ohne Netz ist die App zum Nachsehen da; Speichern meldet einen Fehler statt etwas zurückzuhalten.

## V8 · Ein Backend, zwei Übertragungswege

**Kontext:** Die Mitglieder-App hatte ein Google- und ein Demo-Backend mit gleicher Schnittstelle (Regel 6). Zwei Implementierungen laufen auseinander, und die Demo prüft dann nicht, was echt passiert.

**Entscheidung:** Es gibt nur **ein** Backend, `VorstandBackend` in `js/backend/backend.js`. Es baut Google-Adressen und schickt sie über `anfrage(method, url, body)`:
- **Google:** `api()` aus `js/google/client.js` – mit Token, Wiederholungen und Wächter;
- **Demo und Tests:** `googleNachbau()` aus `js/vorstand/nachbau.js` – ein Nachbau der genutzten Google-APIs im Speicher, der jede Anfrage ebenfalls durch den Wächter schickt und Verstöße in `blockiert` sammelt.

**Folgen:** Die Demo nimmt dieselben Wege wie der Echtbetrieb, inklusive Wächter; Regel 6 ist damit von selbst erfüllt. Nutzt das Backend eine neue Google-Schnittstelle, muss der Nachbau sie auch können. Der Klicktest prüft am Ende, dass `window.fbApp.nachbau.blockiert` leer ist.

## V9 · Zugang = die private Konfiguration lesen können (ergänzt durch V14)

**Kontext:** Die Oberfläche soll niemandem etwas zeigen, der nicht zum Vorstand gehört – die eigentliche Grenze sind aber die Google-Freigaben.

**Entscheidung:** Angemeldet wird nur mit Konten der Domain (`workspaceDomain`). Danach liest die App `config_vorstand.json` aus der Ablage; das können nur Mitglieder der Gruppe. Bei 403/404 meldet sie „Diese App ist dem Vorstand vorbehalten“, meldet ab und löscht, was auf dem Gerät zwischengespeichert war – ohne Rückgriff auf eine zwischengespeicherte Konfiguration. Die öffentliche `config.js` enthält nur `appName`, `googleClientId`, `workspaceDomain`, `privateConfigId` und `demoErlaubt`. Admins stehen in `admins`; solange noch keine private Konfiguration eingetragen ist und die Liste leer ist, darf jedes Konto der Domain die Einrichtung öffnen (nur so lässt sich die App erstmals einrichten).

**Folgen:** Wer die Gruppe verlässt, verliert mit der Freigabe zugleich den Zugang zur App.

## V10 · Die Einrichtung legt höchstens eine Tabelle an und schreibt nichts nach Drive (ergänzt durch V13)

**Kontext:** Das Anlegen von „Vorstand-Daten“ mit allen Blättern und Kopfzeilen von Hand ist fehleranfällig. Zugleich soll die App kein Drive-Schreibrecht bekommen.

**Entscheidung:** In der Einrichtung (nur Admins) legt „Neu anlegen“ nach Rückfrage eine neue Tabelle mit allen Blättern und Kopfzeilen an. Der Wächter lässt `POST /v4/spreadsheets` nur innerhalb von `inEinrichtung()` zu, also nur während dieses einen Knopfdrucks. Die Tabelle entsteht im Drive des Admins und wird von ihm in die Ablage verschoben (die ID bleibt gleich). Die Konfiguration schreibt die App nicht nach Drive: `config_vorstand.json` und `config.js` werden heruntergeladen und von Hand abgelegt bzw. ins Repository übernommen. Bis dahin gilt die Eingabe nur auf diesem Gerät (lokale Überschreibung).

**Folgen:** Die Prüfung in der Einrichtung liest nur. Alles Übrige (Ablage, Gruppe, Kalender, Freigaben) richtet der Admin bei Google ein – Schritt für Schritt in [EINRICHTUNG.md](EINRICHTUNG.md).

## V11 · Sitzungen und Fristen leben in Tabelle und Kalender zugleich (ergänzt: Tagesordnung im Termin)

**Kontext:** Sitzungen und wichtige Fristen sollen im Kalender aller Vorstandsmitglieder auftauchen, ihre Inhalte (Tagesordnung, Zuständigkeit, Wiederholung) aber in der Tabelle stehen.

**Entscheidung:** Eine neue Sitzung legt zuerst den Termin im Vorstandskalender an, dann die Zeile (mit `kalenderId`); scheitert die Zeile, wird der Termin wieder gelöscht. Ändern von Titel, Beginn oder Ort verschiebt den Termin mit, Archivieren löscht ihn. Fristen kommen auf Wunsch als ganztägiger Termin „Frist: …“ in den Kalender. „Erledigt“ setzt bei einmaligen Fristen `erledigtAm`; wiederkehrende (monatlich, vierteljährlich, halbjährlich, jährlich) rücken auf die nächste Fälligkeit, der Termin wandert mit. Der Kalender der Verbindung wird nur gelesen und unter „Termine“ zusammen mit den Vorstandsterminen gezeigt.

**Folgen:** Wer einen Sitzungstermin direkt in Google verschiebt, ändert die Tabelle nicht mit; maßgeblich für die App ist die Tabelle.

*Ergänzt:* Die Beschreibung des Sitzungstermins pflegt die App: die Tagesordnung, der Link zur Sitzung in der App (`appUrl` oder die aktuelle Adresse) und der Link zum Abschnitt im Protokoll-Dokument (V16). Sie zieht sie nach, wenn Punkte eingereicht, geändert, verschoben oder entfernt werden, wenn ein Abschnitt im Protokoll-Dokument entsteht und wenn das Protokoll neue Punkte bringt. Was jemand direkt in Google in die Beschreibung schreibt, überschreibt sie dabei; der Wächter bleibt unverändert (Termine im Vorstandskalender ändern durfte die App schon).

## V12 · Zimmerliste statt einzelner Mietverhältnisse – einmal übernommen, dann in der App

**Kontext:** Die App führte Vermietungen zuerst als einzelne Mietverhältnisse (wer, welches Objekt, von–bis, Status) und dazu Räume für Veranstaltungen. Der Vorstand führt die Vermietung aber schon als **Zimmerliste** in Google Tabellen: eine Zeile je Zimmer mit Bewohner, Mietbeginn und -ende, Lage, Fläche, Miete, Nebenkosten, Internet, Warmmiete, Kaution, Folgemieter, nächster Vermietung und Anmerkungen. Räume für Veranstaltungen vermietet er nicht über die App.

**Entscheidung:** Das Blatt „Vermietungen“ wird durch das Blatt **„Zimmer“** ersetzt – eine Zeile je Zimmer mit denselben Angaben wie die bisherige Liste (`js/vorstand/schema.js`), dazu `art` (Mietzimmer/Gästezimmer) und `vertragId`. Die **Warmmiete rechnet die App** (Miete + Nebenkosten + Internet), statt sie zu speichern. Veranstaltungen, Objektliste (`objekte`) und Kautionsrückzahlung entfallen. Die bisherige Liste wird **einmal übernommen** (Seite „Vermietungen“ → „Aus Tabelle übernehmen“): Die App liest sie nur, zeigt eine Vorschau mit Hinweisen und legt jedes Zimmer über die Tabellen-Schicht an; Zimmer, die es schon gibt, überspringt sie. Danach wird nur noch in der App gepflegt. Ein Mieterwechsel („Nachmieter zieht ein“) überschreibt die Zeile; frühere Bewohner bleiben im Verlauf nachvollziehbar.

Bei der Übernahme gilt: Ohne Blattangabe sucht die App das erste Blatt mit einer Spalte „Zimmer“; „Vorstand-Daten“ selbst ist keine Quelle und wird mit einem klaren Hinweis abgelehnt. Spalten werden über ihre Namen erkannt (`zimmerAusTabelle` in `js/vorstand/zimmer.js`); „FREI“ heißt niemand, „Gästezimmer“ als Bewohner wird zur Art. Echte Datumswerte kommen als Seriennummer und damit vollständig an, auch wenn die Zelle das Jahr nicht anzeigt. Steht ein Datum ohne Jahr als Text da („1. November“), nimmt die App für den Mietbeginn das letzte und für Mietende und nächste Vermietung das nächste solche Datum und sagt das in der Vorschau. Weicht die alte Warmmiete von der Summe ab, steht auch das in der Vorschau.

**Folgen:** Kein Schreiben in die bisherige Tabelle, keine neue Schreibregel – die Übernahme schreibt nur in „Vorstand-Daten“. Die alte Liste sollte danach nur noch lesbar sein (oder archiviert werden), damit nicht an zwei Stellen gepflegt wird. Wer schon eine „Vorstand-Daten“ mit dem alten Blatt „Vermietungen“ angelegt hat, ergänzt das Blatt „Zimmer“ in der Einrichtung mit „Tabelle ergänzen“ (V13). Geprüft in `tests/vorstand-zimmer.test.mjs` (Spaltennamen wie in der echten Liste, erfundene Werte) und im Backend- und Klicktest.

## V13 · Ein Update legt die App nicht lahm: Zwischenspeicher je Aufbau, fehlende Blätter ergänzt die Einrichtung

**Kontext:** Nach dem Update auf das Blatt „Zimmer“ (V12) zeigte die App „Cannot read properties of undefined (reading 'length')“. Ursache: Mit Google zeigt die App zuerst den zwischengespeicherten Stand (V7) – der stammte noch aus der älteren Version und hatte kein „Zimmer“. Außerdem fehlt in einer „Vorstand-Daten“, die vor dem Update angelegt wurde, das neue Blatt; dann scheiterte das Laden aller Blätter.

**Entscheidung:**
- Der Schlüssel im Zwischenspeicher enthält die Liste der Blätter (`DATEN_SCHLUESSEL` in `js/views/teile.js`). Ändert sich der Aufbau, wird ein alter Stand gar nicht erst gezeigt. Jede Ansicht bekommt jedes Blatt als Liste, auch wenn es fehlt.
- Scheitert die Anzeige an einem zwischengespeicherten Stand, verwirft `cachedLoad` ihn und lädt frisch, statt die Seite stehen zu lassen.
- Fehlt in „Vorstand-Daten“ ein Blatt, laden die übrigen trotzdem (`mehrere` liefert das fehlende leer und nennt es in `_fehlend`). Cockpit und betroffene Seite zeigen einen Hinweis; Schreiben dorthin scheitert mit klarer Meldung.
- In der Einrichtung ergänzt **„Tabelle ergänzen“** fehlende Blätter des Schemas und Kopfzeilen, denen nur hinten neue Spalten fehlen. Der Wächter erlaubt dafür – nur innerhalb von `inEinrichtung(fn, { tabelle })` und nur für genau diese Tabelle – `spreadsheets:batchUpdate` ausschließlich mit `addSheet` für Blätter aus dem Schema und das Schreiben von Zeile 1 eines Schema-Blatts mit genau den Spaltennamen des Schemas (RAW). Löschen, Umbenennen, Formate, andere Tabellen bleiben gesperrt.

**Folgen:** Erweitert V10 (die Einrichtung durfte bisher nur eine neue Tabelle anlegen). Neue Blätter oder Spalten im Schema brauchen in vorhandenen Tabellen keine Handarbeit mehr, sondern einen Klick eines Admins. Ein überflüssiges altes Blatt (etwa „Vermietungen“) bleibt stehen; die App ignoriert es, ein Admin kann es in Google Tabellen löschen. Weil dabei leicht das falsche Blatt erwischt wird („Vermietungen“, „Verlauf“), liest die App beim Laden auch die Kopfzeile von „Verlauf“ (ein fehlender Verlauf steht sofort im Hinweis) und prüft „Verlauf“ vor jedem Schreiben – so entsteht nie eine Zeile ohne Verlaufseintrag, die ein zweiter Versuch doppelt anlegen würde. Geprüft in `tests/vorstand-waechter.test.mjs` (erlaubt und gesperrt), `tests/vorstand-tabelle.test.mjs` und im Klicktest (alter Zwischenspeicher; Blatt fehlt → Hinweis → Einrichtung ergänzt → weiter).

## V14 · Eine fehlerhafte `config_vorstand.json` sperrt niemanden aus

**Kontext:** Bei der Ersteinrichtung wurde `config_vorstand.json` mit leerem Feld „Admins“ heruntergeladen, in die Ablage gelegt und ihre Drive-ID „auf diesem Gerät übernommen“. Danach scheiterte jede Anmeldung an „App-Einstellungen fehlerhaft“ – und die Einrichtung, in der sich das hätte beheben lassen, gibt es erst nach der Anmeldung. Außerdem lag das leere Feld „Admins“ mit auf dem Gerät und hätte auch eine korrigierte Datei überstimmt: Leere Texte überschrieben nichts, leere Listen schon.

**Entscheidung:**
- **Herunterladen nur, wenn vollständig:** „config_vorstand.json“ lädt die Einrichtung nur herunter, wenn die Datei die Prüfung der App (`validatePrivateConfig`) besteht; sonst nennt sie, was fehlt. Bei der Ersteinrichtung (noch keine Admins) steht das eigene Konto schon unter „Admins“.
- **Erst probelesen, dann übernehmen:** „Auf diesem Gerät übernehmen“ liest eine neue Drive-ID von `config_vorstand.json` zuerst mit dem eigenen Konto (`privateConfigTesten` in `js/lib/konfiguration.js`). Nicht lesbar, Ordner statt Datei, Google-Dokument, im Papierkorb oder ungültig → es wird nichts übernommen, die Meldung sagt warum. Eine Datei im Papierkorb gilt auch beim Start als Fehler – sie bliebe sonst 30 Tage über ihre ID lesbar, und die App läse unbemerkt eine alte Fassung (Geräte mit einem zuletzt gültigen Stand arbeiten damit weiter). Liegt die Datei nicht in einer geteilten Ablage, fragt die App nach (die anderen im Vorstand könnten sie sonst nicht lesen). „Verbindung prüfen“ zeigt dieselbe Prüfung als eigene Zeile.
- **Rückweg auf der Anmeldeseite:** Scheitert die Anmeldung an einer Drive-ID, die nur auf diesem Gerät eingetragen ist, bietet die Anmeldeseite „Drive-ID entfernen“ an. Gelöscht wird nur dieser Eintrag; die übrigen Werte des Geräts bleiben, und die App startet wie vor dem Eintragen.
- **Leer überschreibt nichts:** Auch eine leere Liste auf dem Gerät verdrängt keinen Wert aus `config_vorstand.json` (`merge` in `js/config.js`).

**Folgen:** Die Zugangsprüfung (V9) bleibt streng – wer `config_vorstand.json` nicht lesen kann, kommt nicht hinein; der Rückweg entfernt nur, was dieses Gerät selbst eingetragen hat. Steht eine fehlerhafte Datei schon für alle in `config.js`, hilft er nicht: Dann die Datei in Drive über „Versionen verwalten → Neue Version hochladen“ ersetzen (die ID bleibt gleich). Geprüft in `tests/vorstand-backend.test.mjs` (Probelesen, Dateiart, Zusammenführen) und im Klicktest mit vorgetäuschter Google-Sitzung, deren Antworten Playwright liefert (falsche Drive-ID → Rückweg; Probe vor dem Übernehmen; Herunterladen nur vollständig; leere Admins auf dem Gerät).

## V15 · Wenige Klicks: Zusammengehöriges in einem Fenster

**Kontext:** Für eine Sitzung brauchte es viele Einzelschritte: die Sitzung anlegen, dann jeden Punkt der Tagesordnung in einem eigenen Dialog; im Protokoll je Punkt ein Dialog für die Notizen, je Beschluss und je Aufgabe ein weiterer, dazu die Anwesenheit. Aufgaben ließen sich nur einzeln anlegen. Vorgabe des Vorstands: Alles muss mit möglichst wenigen Klicks gehen – „Neue Sitzung“, Aufgaben und Protokoll je in einem Fenster.

**Entscheidung:**
- **Ein Fenster je Arbeitsgang.** „Neue Sitzung“ nimmt Eckdaten und die ganze Tagesordnung auf (ein Punkt je Zeile, Dauer in Klammern); „Standardpunkte“ und „offene Punkte der letzten Sitzung“ kommen mit je einem Klick dazu. „Protokoll schreiben“ fasst Anwesenheit, je Punkt Notizen, Ergebnis, Beschlüsse und Aufgaben, weitere Punkte und den Stand der Sitzung zusammen – ein Speichern. Die Knöpfe „Notizen“, „Beschluss“, „Aufgabe“ und „Anwesenheit“ öffnen dieses Fenster an der passenden Stelle. „Neue Aufgaben“ nimmt mehrere Aufgaben untereinander auf (was, wer, bis wann).
- **Keine Hinzufügen-Klicks.** Für das Nächste steht immer eine leere Zeile bereit; sobald man darin tippt, kommt die nächste dazu. Einzelheiten (Stimmen, wer, bis wann) erscheinen erst, wenn eine Zeile Inhalt hat.
- **Schnelleingabe statt Dialog.** Punkte für die Tagesordnung reicht man auf der Sitzungsseite und im Cockpit direkt ein: tippen, Enter – das Feld bleibt für den nächsten bereit; „Verschiedenes“ bleibt am Ende.
- **Vorschläge statt Pflichtklicks.** Datum, Uhrzeit und Ort der nächsten Sitzung kommen aus den bisherigen (üblicher Abstand, zuletzt genutzte Uhrzeit und Ort). Das Ergebnis eines Beschlusses ergibt sich aus den Stimmen. Nach dem Termin schlägt das Protokoll-Fenster den Stand „durchgeführt“ vor. „Sitzung planen“ im Cockpit öffnet das Fenster direkt, „Drucken“ gleich den Druckdialog.
- **Nichts geht aus Versehen verloren.** Fenster mit Eingaben fragen vor dem Schließen nach (Hintergrund, Esc, ×, Abbrechen). Das Protokoll-Fenster merkt sich Ungespeichertes als Entwurf auf dem Gerät („Später“, auch Esc); beim nächsten Öffnen ist alles wieder da und lässt sich dort verwerfen.
- **Gebündelt speichern.** Die Tabellen-Schicht schreibt Mehreres auf einmal: `anlegenMehrere` (je Blatt eine Anfrage, dazu eine für den Verlauf) und `aendernMehrere` (auch über Blätter hinweg; alle Stände werden vorher geprüft – bei einem Konflikt wird nichts geschrieben). Das ist schneller und schont das Kontingent der Sheets-API. Der Wächter bleibt unverändert: Anhängen und mehrere ganze einzelne Zeilen per `values:batchUpdate` erlaubte er schon (V3).
- **Konflikte ohne Datenverlust.** Hat beim Speichern des Protokolls jemand anderes etwas geändert, holt das Fenster den neuen Stand, übernimmt ihn für alles, was man selbst nicht angefasst hat, und speichert gleich noch einmal. Nur wenn dasselbe Feld auf beiden Seiten geändert wurde, bleibt das Fenster offen und nennt die Stellen; ein zweites Speichern übernimmt dann die eigene Fassung. Die Stand-Prüfung je Zeile (V3) bleibt.

**Folgen:** Neue Funktionen folgen derselben Regel (AGENTS.md, Regel 11): Was zusammengehört, steht in einem Fenster; keine Klicks für das, was die App vorschlagen kann; Rückfragen nur, wo etwas verloren ginge oder gelöscht wird. Die Einzeldialoge für Beschlüsse und Anwesenheit entfallen; einen einzelnen Punkt bearbeitet man über seinen Titel (Titel, Beschreibung, Dauer), eine einzelne Aufgabe wie bisher über ihre Zeile. Geprüft in `tests/vorstand-tabelle.test.mjs` (Sammel-Schreiben, Konflikt, Zeilenhinweis), `tests/vorstand-logik.test.mjs` (Tagesordnung aus Text, Standardpunkte, offene Punkte, Vorschlag), `tests/vorstand-backend.test.mjs` (Sitzung mit Tagesordnung samt Rücknahme, Protokoll in Schritten, Konflikt) und im Klicktest (alle drei Fenster, Schnelleingabe, Entwurf, Rückfrage, 375 px „Sehr groß“).

## V16 · Ein fortlaufendes Protokoll-Dokument: Notizen gemeinsam in Google Docs, die App schreibt mit

**Kontext:** Notizen je Punkt der Tagesordnung passen nicht zu einer Sitzung: Man schreibt mit, oft zu mehreren und nicht Punkt für Punkt in getrennte Felder. Wunsch des Vorstands: eine Notiz für alle – ein fortlaufendes Google-Dokument wie die Besprechungsnotizen im Google Kalender, in das die App für jede Sitzung einen Abschnitt setzt und Ergebnisse, Beschlüsse und Aufgaben nachträgt. Dafür muss die App in ein Google-Dokument schreiben; V4 schloss das bisher aus, und Google kennt keinen Scope „nur dieses eine Dokument“ (`drive.file` hilft nicht, weil mehrere Konten in dasselbe Dokument schreiben, siehe V4).

**Entscheidung:**
- **Ein Dokument für alle Sitzungen**, eingetragen als `protokollDoc` in `config_vorstand.json` (freiwillig – ohne Eintrag bleibt alles wie bisher). Es liegt in der Ablage „Vorstand“, die Gruppe des Vorstands darf es bearbeiten. Die Einrichtung prüft es (lesbar, nicht im Papierkorb, bearbeitbar) und legt auf Wunsch ein leeres an.
- **Je Sitzung ein Abschnitt, unten angehängt** – chronologisch wie ein Protokollbuch: Überschrift (Titel · Datum, Uhrzeit · Ort), „Tagesordnung“, „Anwesend“, „Notizen“ mit einer leeren Zeile für alle, „Ergebnisse, Beschlüsse und Aufgaben“ und eine Leerzeile. Der Abschnitt entsteht mit der Sitzung; ältere Sitzungen bekommen ihn mit einem Klick, spätestens beim Speichern des Protokolls. Ein ganz leeres Dokument bekommt oben eine kurze Erklärung. Der Link zur Überschrift steht in der vorhandenen Spalte `protokollId` (`<Dokument>#heading=h.…`) – kein neues Feld, kein Umbau der Tabelle.
- **Was die App einträgt, steht in benannten Bereichen** (`fbv:<Sitzung>:kopf|tagesordnung|anwesend|ergebnisse`) und ist ein Spiegel der App: die Überschrift beim Ändern der Sitzung, die Tagesordnung beim Einreichen, Ändern, Verschieben und Entfernen von Punkten, alles zusammen beim Speichern des Protokolls. Geändert werden diese Teile in der App. Die Notizen und alles andere im Dokument schreiben Menschen; die App fasst sie nicht an.
- **Je Punkt bleiben Ergebnis, Beschlüsse und Aufgaben in der App** (strukturiert, für Aufgaben, Fristen und Auswertungen). Das Feld „Notizen“ je Punkt entfällt; das Protokoll-Fenster führt stattdessen zum Abschnitt im Dokument. Ältere Notizen bleiben in der Tabelle und werden weiter angezeigt.
- **Neuer Scope `https://www.googleapis.com/auth/documents`.** Er gilt für alle Dokumente, die das Konto bearbeiten darf; den engen Rahmen setzt der Wächter: nur `documents.batchUpdate` auf das eingetragene Dokument; nur Text einfügen (nie löschen), Absatzformat Text oder Überschrift 2/3, fett und kursiv, eigene benannte Bereiche (`fbv:…`) anlegen, löschen und neu füllen; nur im Haupttext; keine Bilder, Tabellen, Links, Kopf- oder Fußzeilen; ein Bereich, der in derselben Anfrage erst entsteht, darf nicht gleich überschrieben werden (sonst ließe sich fremder Text „einfangen“); geändert wird nur auf dem gelesenen Stand (`requiredRevisionId`). In der Einrichtung darf die App ein leeres Dokument anlegen – nur mit Titel. Die CSP bleibt (`connect-src https://*.googleapis.com` deckt `docs.googleapis.com` schon ab).
- **Vorsicht an den Rändern.** Was mit einem benannten Bereich passiert, wenn genau an seinem Rand getippt wird, beschreibt Google nicht. Die App verlässt sich auf keins von beidem: Vor jedem Überschreiben prüft sie, ob im Bereich nur ihre eigenen Zeilen stehen. Fremde Zeilen am Anfang oder Ende bleiben draußen (der Bereich wird vorher gekürzt), Fremdes mittendrin lässt diesen Teil unangetastet, und die App meldet es. Nach einem neuen Abschnitt setzt sie Bereiche davor zurück, falls Google sie bis in den neuen Abschnitt verlängert hat. Ein Bereich aus mehreren Stücken wird vor dem Ersetzen auf das erste gekürzt – Google löscht beim Ersetzen sonst die übrigen Stücke samt Inhalt. Nach dem Ersetzen prüft sie, ob die Bereiche genau den neuen Text abdecken, und setzt sie sonst neu.
- **Die App-Daten haben Vorrang.** Scheitert das Dokument (Zugriff fehlt, Schnittstelle aus, gerade bearbeitet, Fremdes im Bereich), ist in der App trotzdem alles gespeichert; die App sagt es, bei fehlendem Zugriff mit „Neu anmelden“, und das nächste Speichern holt es nach. Schreibt jemand gleichzeitig im Dokument, versucht sie es mit dem neuen Stand noch einmal; Änderungen von einem Gerät laufen nacheinander.

**Folgen:**
- V4 hat ein drittes Schreibziel; V5 bleibt für Druckansicht, Ergebnisse und Beschlüsse.
- Admins schalten im Cloud-Projekt die Google Docs API ein ([EINRICHTUNG.md](EINRICHTUNG.md), Abschnitt 9); im Zustimmungsbildschirm ist bei „Intern“ nichts nachzutragen, die App fragt den Scope bei der Anmeldung selbst an. Alle stimmen beim nächsten Anmelden einmal neu zu; bis dahin zeigt die App einen Hinweis mit „Neu anmelden“.
- Die App lädt vom Dokument nur die nötigen Felder (Text mit Positionen, Absatzformat, benannte Bereiche). Wird es trotzdem sehr lang, legt man ein neues an und trägt es ein; Abschnitte älterer Sitzungen bleiben im alten Dokument und werden nicht mehr geändert.
- Wird eine Sitzung gelöscht, bleibt ihr Abschnitt im Dokument; man löscht ihn dort von Hand.
- Der Nachbau bildet die genutzte Docs-Schnittstelle nach (`js/vorstand/nachbau.js`) – mit beiden denkbaren Verhalten an Bereichsrändern und beim Ersetzen –, damit Demo und Tests denselben Weg nehmen. Geprüft in `tests/vorstand-waechter.test.mjs` (jede Regel erlaubt und gesperrt), `tests/vorstand-protokolldok.test.mjs` (Abschnitt, Bereiche, Notizen bleiben, Menschen am Rand und mittendrin, zerteilte Bereiche, frühere Dokumente, in allen vier Spielarten), `tests/vorstand-backend.test.mjs` und im Klicktest (Vorschau in der Demo, Abschnitt nachträglich anlegen, Einrichtung).

## V17 · Automatische Tests vor jeder Veröffentlichung

**Kontext:** Node-Tests und Klicktest liefen nur, wenn jemand sie von Hand startete. Jeder Push auf `main` veröffentlicht die App sofort für alle (`pages.yml`) – ein Fehler wäre ungeprüft live gegangen.

**Entscheidung:** GitHub Actions führt `.github/workflows/tests.yml` bei jedem Pull Request aus: alle Node-Tests und den Klicktest mit Playwrights eigenem Chromium (wie lokal). Schlägt der Klicktest fehl, hängen seine Bildschirmfotos am Lauf. `pages.yml` ruft denselben Ablauf vor dem Veröffentlichen auf und veröffentlicht nur, wenn er grün ist. Der Klicktest bekommt bei einem Fehler einen zweiten Lauf, damit ein seltenes Zeitproblem im Browser die Veröffentlichung nicht blockiert; ein echter Fehler scheitert zweimal.

**Folgen:** Nach einem Merge dauert es einige Minuten, bis die App online ist. Neue Tests müssen auch auf den Rechnern von GitHub laufen (keine festen Pfade, keine lokalen Dienste, Schriften aus `assets/fonts`). Wer verhindern will, dass ein Pull Request mit roten Tests überhaupt zusammengeführt wird, macht die Prüfungen „Node-Tests“ und „Klicktest“ in den Einstellungen des Repositorys zur Pflicht ([EINRICHTUNG.md](EINRICHTUNG.md), Abschnitt 5).

## V18 · Leistung: App aus dem Speicher, weniger Wege übers Netz (ergänzt: neue Version beim nächsten Öffnen)

**Kontext:** Die App fragte bei jedem Start alle gut 30 Code-Dateien beim Server nach (V7: zuerst das Netz) – im Mobilnetz über zwei Sekunden, bevor überhaupt etwas zu sehen war. Beim Speichern liefen die Anfragen an Google alle nacheinander, und nach jedem Schritt kam eine eigene für den Verlauf: eine neue Sitzung mit Tagesordnung brauchte 12 Wege übers Netz hintereinander, ein Protokoll 14. Jeder kostet im Mobilnetz eine Viertel- bis eine halbe Sekunde.

**Entscheidung:**
- **App-Dateien aus dem Speicher der Version.** Der Service Worker legt alle Dateien einer Version auf einmal in einen eigenen Speicher (`fbv-<Version>`, alles oder nichts, beim Server nachgefragt statt aus dem Browser-Speicher) und liefert sie von dort – ohne Netz, auch im Funkloch. Große Dateien, die nicht jede Seite braucht (App-Symbole, großes Wappen der Anmeldung), kommen erst bei Bedarf dazu. Eine neue Version lädt er im Hintergrund; sie übernimmt erst, wenn man „Neu laden“ tippt, nach einer Pause von über fünf Minuten ohne offenen Dialog oder beim nächsten Start. So bekommt eine laufende Seite nie Dateien zweier Versionen. Auf dem eigenen Rechner (`localhost`) bleibt es beim Netz zuerst.
- **Schneller erster Besuch.** Die Startmodule stehen als `<link rel="modulepreload">` in `index.html` (erzeugt von `tools/update_sw.py`, beim Veröffentlichen neu); den Service Worker meldet die App erst nach der ersten Anzeige an. Das Cockpit lädt Sitzungen und das Protokoll-Fenster erst, wenn man sie öffnet.
- **Ein Verlauf je Aktion.** Die Tabellen-Schicht sammelt die Einträge (`mitVerlauf`, Option `verlauf`) und hängt sie am Ende mit einer Anfrage an – scheitert unterwegs etwas, für alles bis dahin Geschriebene. Scheitert nur dieses letzte Anhängen, gilt das Speichern trotzdem (Warnung in der Konsole): Die Daten stehen schon, und ein zweiter Versuch legte sonst alles doppelt an.
- **Gleichzeitig, was nicht aufeinander wartet:** Zeile und Punkte einer neuen Sitzung (die Kennung steht vorab fest, vorher wird alles geprüft), Beschlüsse und Aufgaben, Kalendertermin und Protokoll-Dokument, Verlauf und frischer Stand, Angaben und Inhalt der privaten Konfiguration. Der Termin einer neuen Sitzung trägt gleich die Tagesordnung und den Weg zur Sitzung. Das Adressverzeichnis wird direkt gelesen; die Blätter schlägt die App nur nach, wenn es das erwartete nicht gibt.
- **Kein zweites Laden nach dem Protokoll:** Den frischen Stand, den das Speichern ohnehin liest, übernimmt die Seite. Nach einer eigenen Änderung teilt der Zwischenspeicher keinen älteren, noch laufenden Abruf mehr.

**Folgen:** Erneutes Öffnen ohne eine einzige Anfrage an den Server (gemessen mit simuliertem Mobilnetz: 2,4 s → 0,2 s bis zum fertigen Cockpit; erster Besuch 4,0 s → 3,3 s). Neue Sitzung 12 → 8 Wege nacheinander, Protokoll 14 → 7, Tagesordnung nachziehen 7 → 5, Start mit Google 2 → 1 für die Einstellungen. Eine neue Version erreicht die Geräte einen Start später oder mit „Neu laden“. Wer Dateien hinzufügt oder entfernt, führt weiter `tools/update_sw.py` aus. Abgesichert durch `tests/service-worker.test.mjs`, `tests/zwischenspeicher.test.mjs`, Prüfungen in Tabellen-Schicht und Backend sowie den Klicktest mit dem Service Worker wie veröffentlicht (Versionswechsel, offline).

*Ergänzt:* Ob ein Browser die wartende Version beim Schließen wirklich übernimmt, ist nicht verlässlich – auf dem iPhone lief nach einem Update noch die alte Fassung, und Neuladen half nicht. Deshalb bittet die App beim Start, wenn schon eine neue Version wartet, den Service Worker um den Wechsel (`skipWaitingWennAllein`); er übernimmt nur, wenn kein anderes Fenster der App mehr offen ist, und die App lädt neu – bevor etwas eingegeben ist. Höchstens ein Versuch je Minute; klappt es nicht, kommt der Hinweis „Neu laden“.

## V19 · Mitglieder: alle Angaben je Person – ohne Bank- und Beitragsdaten (ergänzt: vorgefertigte Filter, aktiv und AH seit, Dekaden)

**Kontext:** Die Seite „Mitglieder“ zeigte je Person nur Name, Status und Ort, dazu Knöpfe für Mail und Anruf. Für Einladungen, Glückwünsche oder einen Anruf braucht der Vorstand aber Anschrift, Geburtstag, Rezeption, Kneipname, Beruf und was sonst im Adressverzeichnis steht – bisher musste er dafür die Tabelle öffnen.

**Entscheidung:** Ein Tipp auf eine Person (in der Suche, bei den runden Geburtstagen und den Jubiläen) öffnet ein Fenster mit allen Angaben: **Kontakt** (Mobil, Telefon, E-Mail, Anschrift; dazu Anrufen, E-Mail, Karte und „Anschrift kopieren“), **Persönliches** (Geburtstag mit Alter und nächstem Geburtstag, Rezeption mit Jahren im Bund, Status, Kneipname, Beruf/Studium) und **Weitere Angaben**: jede weitere Spalte des Verzeichnisses mit ihrer Überschrift, so wie der Schriftwart sie angelegt hat. Spalten mit **Bank- oder Beitragsdaten** (IBAN, BIC, Bank, Konto, Beitrag, Lastschrift, SEPA-Mandat, Zahlung, Saldo …) liest die App gar nicht erst mit (V6): Sie landen weder im Speicher des Geräts noch in der Anzeige (`gesperrteSpalte` in `js/vorstand/adressen.js`). Die Suche geht über alle Angaben, Telefonnummern auch ohne Leerzeichen; die Zeilen nennen Kneipname, Status und Ort.

**Folgen:** Die App zeigt, was im Verzeichnis steht – mehr nicht: Wer sie öffnen kann, kann das Verzeichnis ohnehin in Google lesen. Neue Spalten erscheinen ohne Änderung an der App unter „Weitere Angaben“. Gehört eine Spalte nicht in die App, ohne nach Bank oder Beitrag zu klingen, kommt ihr Name in das Muster `GESPERRT`. Die Angaben liegen wie bisher im Zwischenspeicher des Geräts; beim Abmelden und bei verlorenem Zugang werden sie gelöscht.

*Ergänzt:* Das Verzeichnis hat **vorgefertigte Filter** als Chips mit Zahlen: die Gruppen aus `statusGruppen` (dazu „Ohne Status“, wenn es das gibt), in einer Gruppe mit mehreren Status deren Status, und eine Auswahl – „Geburtstag in 30 Tagen“ (nach dem nächsten Geburtstag sortiert, mit Datum und neuem Alter), „Jubiläum <Jahr>“, „In <Ort>“, „Ohne E-Mail“ (Einladung per Post), „Ohne Anschrift“. Den Ort nimmt die App aus den Daten: der häufigste Wohnort, bei einer Verbindung der Hochschulort – keine weitere Einstellung. Filter und Suche lassen sich kombinieren; die Zahl an einem Chip nennt die Treffer, wenn man ihn wählte. Die Kacheln oben wählen die Gruppe. Die Filter stehen in der Adresse (`#/mitglieder?gruppe=…&status=…&auswahl=…`), ohne die Seite neu aufzubauen – so überstehen sie Neuladen und lassen sich verlinken. Die Logik steht ohne Oberfläche in `mitgliederFiltern` (`js/vorstand/logik.js`).

*Ergänzt nach dem ersten Einsatz mit echten Daten:* Echte Verzeichnisse schreiben den Status nicht immer wie die Konfiguration – dann landete fast jeder „ohne Status“, und die Gruppen-Filter fanden niemanden. Deshalb zählen übliche Abkürzungen wie der ausgeschriebene Status (AH, aB, iaB, EM, VG, Fuchs; Punkte, Groß/klein und doppelte Leerzeichen egal, `statusSchluessel`). Was trotzdem zu keiner Gruppe gehört, steht unter **„Sonstige“** – als Kachel mit den häufigsten Status und als Chip, darunter die Status so, wie sie im Verzeichnis stehen; danach lässt sich direkt filtern. Admins sehen über der Liste, welche Status das sind, damit sie sie in `statusGruppen` einer Gruppe zuordnen können. Gruppen ohne Mitglieder erscheinen nicht als Chip. Die Chip-Reihen behalten beim Antippen ihre Scrollposition, und der gewählte Chip bleibt sichtbar – vorher sprang die Reihe zurück, und ein Chip rechts außen schien nichts zu tun. **Verstorbene** (Status wie „verstorben“ oder „†“, oder eine Spalte wie „Todestag“ mit Wert) bleiben im Verzeichnis, erscheinen aber nicht bei runden Geburtstagen, „Geburtstag in 30 Tagen“ und Jubiläen – *ersetzt durch den letzten Nachtrag: Verstorbene blendet die App ganz aus.*

*Ergänzt:* **„aktiv“ und „AH seit“** sind eigene Felder (Spalten wie „aktiv“, „aktiv seit“ bzw. „AH seit“, „Philistrierung“, „Philister seit“). Das Jahr liest die App aus allem, was in Verzeichnissen steht – Jahreszahl, Datum, Zeitraum („1976–1981“), Semester mit zweistelligem Jahr („WS 76/77“, „SS 82“) –, gibt es keine Spalte „aktiv“, gilt die Rezeption. Die Liste zeigt unter jedem Namen „aktiv 1976 · AH seit 1982“, das Personenfenster die Angaben wie im Verzeichnis und wie lange jemand Alter Herr ist; fehlt die Rezeption, zählt „aktiv“ auch für die Jubiläen. Dazu **Dekaden-Filter** für Alter („30–39“, ohne Verstorbene), aktiv und AH seit („1970er“): je ein aufklappbarer Chip, immer nur eine Reihe offen, die gewählte Dekade steht am Chip; kombinierbar mit allen übrigen Filtern und in der Adresse (`alter=30`, `aktiv=1970`, `ahseit=1980`).

*Ergänzt:* **Verstorbene blendet die App ganz aus** – aus den Kacheln, der Liste, den Filtern und ihren Zahlen, der Suche, den runden Geburtstagen und den Jubiläen. Im Adressverzeichnis markiert der Schriftwart sie in einer eigenen Spalte **„verstorben“** mit „x“ (die App erkennt die Spalte an der Überschrift, auch „†“, „gestorben“, „Todestag“, „Sterbedatum“ – wo sie steht, ist egal). Als gesetzt zählt alles außer leer, „nein“, „0“, „-“ und einem leeren Häkchen: „x“, „ja“, ein Häkchen, ein Datum oder Jahr (`markiert`). Ein Status wie „verstorben“ oder „†“ und eine weitere Spalte wie „Sterbedatum“ mit Wert zählen weiter mit (`verstorben`). Die Kachel „Im Verzeichnis“ nennt, wie viele ausgeblendet sind („ohne 2 Verstorbene“), damit die Zahlen zum Verzeichnis passen. Die Daten bleiben im Verzeichnis unverändert; die App liest sie nur, wie bisher. Ausgeblendet wird an einer Stelle, bevor gezählt und gefiltert wird (`ohneVerstorbene` in `js/vorstand/logik.js`).


*Ergänzt nach dem ersten Blick auf die echten Grafiken:* Das echte Verzeichnis nennt das Geburtsdatum **„Gebdatum“** und schreibt es so, wie Google Tabellen in amerikanischer Einstellung Daten zeigt: **„3/12/1956“** (Monat zuerst). Die App kannte die Überschrift nicht – Geburtstage, Alter und die Grafiken „Altersstruktur“ und „Keilbedarf“ blieben leer. Deshalb erkennt sie das Geburtsdatum jetzt auch als „Gebdatum“, „Geb.-Datum“, „Geb. am“, „geboren am“, „Birthday“ und mit Zusätzen wie „Geburtsdatum (TT.MM.JJJJ)“ (nicht aber „Geburtsort“), die Rezeption auch als „Rezdatum“, „Rezeptionsdatum“, „rezipiert am“, „Mitglied seit“. Daten mit Schrägstrichen liest sie in der Reihenfolge der Spalte: Steht irgendwo der Tag vorn („13/03/1956“), gilt das für die ganze Spalte, sonst – wie bei Google Tabellen – der Monat (`monatZuerst`). Ein zweistelliges Geburtsjahr liegt immer in der Vergangenheit („12.03.29“ → 1929, `geburtsdatum`). Die Demo nutzt dieselbe Überschrift und Schreibweise.

## V20 · Cockpit: Bund in Zahlen – Nachwuchs, Altersstruktur und Keilbedarf nach der Sterbetafel

**Kontext:** Das Cockpit zeigte die Arbeit des Vorstands (Aufgaben, Sitzung, Fristen, Haus, Kassen, Termine), aber nichts darüber, wie es dem Bund geht: Kommt genug Nachwuchs? Wie alt ist der Bund? Wie viele müssen wir keilen, damit er nicht schrumpft? Diese Fragen stellt sich der Vorstand bei jeder Planung – beantworten konnte er sie bisher nur mit eigener Rechnerei im Adressverzeichnis.

**Entscheidung:** Unter den bisherigen Inhalten (die alle bleiben) steht im Cockpit der Abschnitt **„Bund in Zahlen“** mit drei Grafiken aus dem Adressverzeichnis, ohne Verstorbene:

- **Nachwuchs:** Rezeptionen je Jahr der letzten 15 Jahre (Jahr der Rezeption, ersatzweise „aktiv“; das laufende Jahr blass, weil es noch nicht vorbei ist), dazu als Linien der Schnitt der zehn vollen Jahre davor und der Bedarf aus der dritten Grafik. Gezählt wird, wer heute im Verzeichnis steht – Ausgetretene fehlen, die Zahlen sind also der Nachwuchs, der geblieben ist.
- **Altersstruktur:** Mitglieder nach Jahrzehnten, Durchschnittsalter aller und der Alten Herren (die Gruppe aus `statusGruppen` mit „Alter Herr“), dazu als Marken der Schnitt der Alten Herren und die **Lebenserwartung** von Männern bei Geburt nach der Sterbetafel – und was jemand im Durchschnittsalter der Alten Herren im Schnitt erreicht (fernere Lebenserwartung).
- **Keilbedarf:** Wie viele Rezeptionen es in den nächsten zehn Jahren je Jahr braucht, damit der Bund so groß bleibt wie heute. Für jedes Mitglied mit Geburtsjahr gilt in jedem Jahr die Sterbewahrscheinlichkeit der Sterbetafel für die Alter, die es im Lauf des Jahres hat, fortgeschrieben mit der Wahrscheinlichkeit, bis dahin zu leben; wer kein Geburtsjahr hat, wird hochgerechnet. Als Linie der tatsächliche Schnitt der letzten zehn Jahre und als Satz, wie groß der Bund in zehn Jahren wäre, wenn es dabei bleibt.

Die **Sterbetafel 2023/2025 für Männer** des Statistischen Bundesamts (GENESIS-Online, Tabelle 12621-0001; Datenlizenz Deutschland – Namensnennung – Version 2.0) steht als feste Daten in `js/vorstand/sterbetafel.js` – Sterbewahrscheinlichkeit und Lebenserwartung für jedes Alter von 0 bis 100. Die App lädt nichts nach und braucht dafür keine neue Verbindung nach außen (CSP unverändert). Die Quelle steht an jeder Grafik, die sie nutzt. Die Rechnung steht ohne Oberfläche in `js/vorstand/bund.js`, die Darstellung in `js/views/bundgrafiken.js` – erst geladen, wenn das Verzeichnis da ist; das Verzeichnis teilt sich den Zwischenspeicher mit der Mitglieder-Seite.

Die Grafiken sind aus HTML und CSS gebaut, ohne Bibliothek (Regel 6): schmale Säulen in einer eigenen Farbe (`--diagramm`, hell und dunkel je mit mindestens 3:1 Kontrast zur Fläche), Bezugslinien gestrichelt mit Namen und Zahl, ruhiges Raster, beschriftete Achsen (über der senkrechten, was gezählt wird; unter der waagerechten Jahr oder Alter). Antippen einer Säule zeigt ihren Wert (noch einmal antippen: weg), mit der Maus genügt Zeigen. Jede Grafik hat darunter „Zahlen“ – dieselben Werte als Tabelle, auch für Bildschirmleser. Nur Summen, keine Namen.

**Folgen:** Das Cockpit liest jetzt auch das Adressverzeichnis (eine Anfrage, höchstens alle 30 Minuten, gemeinsam mit der Mitglieder-Seite); ohne eingetragenes Verzeichnis fehlt der Abschnitt. Der Keilbedarf ist eine **Schätzung**: Die Sterbetafel bildet die heutige Sterblichkeit ab, nicht die künftige, und Männer mit Hochschulabschluss leben im Schnitt länger als der Durchschnitt – der Bedarf ist also eher etwas zu hoch geschätzt; Austritte kennt die Rechnung nicht. Für die Planung des Vorstands genügt das – die Fußzeilen sagen es dazu. Jedes Jahr im Juli erscheint eine neue Sterbetafel: Werte und Zeitraum in `js/vorstand/sterbetafel.js` ersetzen und die Eckwerte in `tests/vorstand-bund.test.mjs` anpassen ([ENTWICKLUNG.md](ENTWICKLUNG.md), typische Aufgaben). Abgesichert durch `tests/vorstand-bund.test.mjs` (Tafel vollständig und in sich stimmig, Rechnung nachgerechnet) und den Klicktest (Zahlen wie in der Fachlogik, Antippen, Tabelle, 375 px „Sehr groß“, dunkel, Computer).
