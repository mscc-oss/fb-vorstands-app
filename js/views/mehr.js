// Mehr: Konto, weitere Bereiche, Einstellungen und „Über die App“
import { html, setHtml, icon, hero, sectionTitle, avatar, on, toast, confirmDialog } from '../ui.js';
import { schriftAuswahl, bindSchriftAuswahl } from '../lib/schrift.js';
import { darstellungAuswahl, bindDarstellungAuswahl } from '../lib/darstellung.js';

const eintrag = (href, ic, label, sub = '') => html`<a class="menu-item" href="${href}">${icon(ic)}<span class="grow">${label}${sub ? html`<small>${sub}</small>` : ''}</span>${icon('chevronRight', 'chev')}</a>`;

export default async function mehr(ctx) {
  const { el, app } = ctx;
  const me = app.user;
  setHtml(el, html`
    ${hero('Mehr')}
    <div class="card account-card">
      <div class="account-who">${avatar(me, 56)}<div class="grow"><strong>${me.name}</strong><br><span class="small muted">${me.email}</span>
        ${app.amt() ? html`<br><span class="badge badge-black" style="margin-top:.25rem">${app.amt()}</span>` : ''}</div></div>
      <div class="account-actions">${app.mode === 'demo'
        ? html`<button class="btn btn-sm" data-action="demo-ansicht">${icon(app.finanzen ? 'users' : 'euro', 'icon-sm')}${app.finanzen ? 'Als Aktivenvorstand ansehen' : 'Mit Finanzen ansehen'}</button>
          <button class="btn btn-sm" data-action="demo-ende">${icon('logout', 'icon-sm')}Demo beenden</button>`
        : html`<button class="btn btn-sm" data-action="abmelden">${icon('logout', 'icon-sm')}Abmelden</button>`}</div>
    </div>
    ${app.eingerichtet ? html`${sectionTitle('Überblick über den Bund')}
      <div class="card menu-list">
        ${eintrag('#/mitglieder', 'users', 'Mitglieder', 'Zahlen, runde Geburtstage, Jubiläen, Suche')}
        ${eintrag('#/finanzen', 'euro', 'Finanzen', 'Kassen von AHV und HBV')}
        ${eintrag('#/vermietungen', 'door', 'Vermietungen', 'Zimmer im Haus')}
        ${eintrag('#/beschluesse', 'gavel', 'Beschlussbuch', 'Alle Beschlüsse, durchsuchbar')}
      </div>` : ''}
    ${sectionTitle('App')}
    <div class="card menu-list">
      ${eintrag('#/einstellungen', 'settings', 'Einstellungen', 'Schriftgröße und Darstellung')}
      ${app.isAdmin() ? eintrag('#/einrichtung', 'tool', 'Einrichtung', 'Tabellen, Kalender und Ordner verbinden') : ''}
      ${eintrag('#/ueber', 'info', 'Über die App', 'Was die App darf – und was nicht')}
    </div>`);
  on(el, 'click', '[data-action=abmelden]', async () => {
    if (await confirmDialog('Von der Vorstands-App abmelden? Der Zwischenspeicher auf diesem Gerät wird geleert.', { title: 'Abmelden', ok: 'Abmelden' })) app.logout();
  });
  on(el, 'click', '[data-action=demo-ende]', () => app.endDemo());
  on(el, 'click', '[data-action=demo-ansicht]', () => app.demoAnsicht(app.finanzen));
}

export async function einstellungen(ctx) {
  const { el, app } = ctx;
  setHtml(el, html`
    ${hero('Einstellungen', 'gelten nur auf diesem Gerät')}
    <div class="stack">
      <section class="card card-pad stack"><h2 class="card-title">Schriftgröße</h2>${schriftAuswahl()}</section>
      <section class="card card-pad stack"><h2 class="card-title">Darstellung</h2>${darstellungAuswahl()}</section>
      <section class="card card-pad stack"><h2 class="card-title">Zwischenspeicher</h2>
        <p class="small muted" style="margin:0">Die App merkt sich den zuletzt geladenen Stand, damit sie schnell startet und unterwegs lesbar bleibt. Ändern geht nur online.</p>
        <p style="margin:0"><button class="btn btn-sm" data-action="leeren">${icon('refresh', 'icon-sm')}Zwischenspeicher leeren</button></p>
      </section>
    </div>`);
  bindSchriftAuswahl(el);
  bindDarstellungAuswahl(el);
  on(el, 'click', '[data-action=leeren]', async () => {
    await app.clearCache();
    toast('Zwischenspeicher geleert');
  });
}

export async function ueber(ctx) {
  const { el, app } = ctx;
  setHtml(el, html`
    ${hero('Über die App', `Vorstands-App ${app.version}`)}
    <div class="grid-2">
      <section class="card card-pad prose">
        <h2>Wozu?</h2>
        <p>Die Vorstands-App bündelt, was der Vorstand für seine Arbeit braucht: Aufgaben, Sitzungen mit Tagesordnung, Notizen, Beschlüssen und Protokoll,
          Termine und Fristen, den Überblick über Mitglieder und Finanzen sowie die Vermietungen im Haus.</p>
        <h2>Wo liegen die Daten?</h2>
        <p>Im Google Workspace der Verbindung, in der geteilten Ablage „Vorstand“: die Tabelle „Vorstand-Daten“, der Vorstandskalender, Protokolle und Verträge.
          Kontoauszüge (nur Summen) liegen getrennt in „Vorstand-Finanzen“ – die Finanzen sieht nur, wer diese Tabelle in Google öffnen darf.
          Die App hat keinen eigenen Server. Die Daten gehören dem Verein, nicht dem Amtsinhaber – beim Amtswechsel wird nur die Gruppe des Vorstands gepflegt.</p>
      </section>
      <section class="card card-pad prose">
        <h2>Was die App darf</h2>
        <ul>
          <li>Schreiben nur in die Tabellen „Vorstand-Daten“ und „Vorstand-Finanzen“ und in den Vorstandskalender – einzelne Zeilen und Termine, nie ganze Blätter.</li>
          <li>Adressverzeichnis, Kassenbücher, Finanzübersicht, den Kalender der Verbindung und Google Drive liest sie nur.</li>
          <li>Jede Änderung steht im Blatt „Verlauf“: wer, wann, was vorher, was nachher.</li>
          <li>Finanzen erscheinen nur als Summen; Einzelbuchungen bleiben im Kassenbuch.</li>
        </ul>
        <h2>Datenschutz</h2>
        <p>Die App verarbeitet nur, was der Vorstand ohnehin verwaltet. Sie lädt keine fremden Skripte, setzt keine Tracker und speichert Gelesenes nur auf
          diesem Gerät zwischen. Beim Abmelden wird dieser Zwischenspeicher geleert.</p>
      </section>
    </div>`);
}
