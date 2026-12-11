/*
 * Öffentliche Konfiguration der Vorstands-App
 * ==========================================
 * Diese Datei ist öffentlich (GitHub-Repository, GitHub Pages). Hier steht nur, was vor der Anmeldung
 * gebraucht wird. Alle weiteren Einstellungen – Admins, Rollen, Tabellen, Kalender, Ordner – liegen in der
 * privaten Konfiguration „config_vorstand.json“ in der geteilten Ablage „Vorstand“; lesen kann sie nur der Vorstand.
 *
 * Erzeugen: App → Einrichtung → „config.js herunterladen“. Anleitung: docs/EINRICHTUNG.md
 */
window.FB_CONFIG = {
  // Name der Verbindung (erscheint auf der Anmeldeseite)
  appName: 'Frankonia-Brunonia',

  // Eigene OAuth-Client-ID der Vorstands-App (Google Cloud Console, Typ „Webanwendung“, Zielgruppe „Intern“).
  // Leer = Anmeldung noch nicht eingerichtet; die Demo läuft trotzdem.
  googleClientId: '180105573225-itbj42f9shvqoi2qnkf6k2oe3gom8tgq.apps.googleusercontent.com',

  // Domain des Google Workspace: nur Konten dieser Domain können sich anmelden
  workspaceDomain: 'frankonia-brunonia.de',

  // Drive-ID von config_vorstand.json in der geteilten Ablage „Vorstand“
  privateConfigId: '1hjxU82_tWvXYAC8tHXmOB3DFh_5_C1NB',

  // Demo mit erfundenen Daten auf der Anmeldeseite anbieten
  demoErlaubt: true,
};
