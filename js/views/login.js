// Anmeldeseite (erscheint für jede geschützte Seite, solange niemand angemeldet ist)
import { config, isGoogleConfigured, getOverride, privateConfigIdVergessen } from '../config.js';
import * as auth from '../auth.js';
import { html, setHtml, notice, icon } from '../ui.js';
import { GOOGLE_G } from '../icons.js';

export default async function login(ctx) {
  const { el, app } = ctx;
  document.body.classList.add('login-open');
  const err = app.loginError;
  const configured = isGoogleConfigured();
  setHtml(el, html`
    <div class="login">
      <div class="login-main">
        <img class="login-crest" src="assets/wappen-voll.webp" alt="Wappen der ${config.appName}" width="330" height="402">
        <h1>Vorstands-App</h1>
        <p class="lead">Aufgaben, Sitzungen, Fristen und der Überblick über den Bund – für den Vorstand der ${config.appName}.</p>
        ${err ? notice('red', err.title, err.text, err.vonKonfig && getOverride().privateConfigId ? html`
          <p class="small" style="margin:.625rem 0 0">Die Drive-ID von <code>config_vorstand.json</code> wurde nur auf diesem Gerät eingetragen.
            Entfernst du sie, startet die App wie vorher – dann kannst du dich anmelden und die Einrichtung korrigieren.</p>
          <p style="margin-top:.5rem"><button type="button" class="btn btn-sm" data-action="lokal-zurueck">${icon('refresh', 'icon-sm')}Drive-ID entfernen</button></p>` : '') : ''}
        ${configured ? html`
          <button class="google-btn" data-action="login">${GOOGLE_G}<span>Mit Google anmelden</span></button>
          <p class="small muted" style="margin:0">Mit deinem Verbindungskonto${config.workspaceDomain ? html` (<strong>@${config.workspaceDomain}</strong>)` : ''}.<br>Zugang hat, wer zur Gruppe des Vorstands gehört.</p>`
          : notice('gold', 'Anmeldung noch nicht eingerichtet', 'Die Google-Anmeldung richtet ein Admin ein. Bis dahin lässt sich die App mit erfundenen Daten ausprobieren.',
            html`<p style="margin-top:.625rem"><a class="btn btn-sm" href="#/einrichtung">${icon('tool', 'icon-sm')}Einrichtung</a></p>`)}
        <div class="secondary">
          ${config.demoErlaubt ? html`<button class="btn btn-ghost btn-sm" data-action="demo">${icon('eye', 'icon-sm')}Demo mit erfundenen Daten ansehen</button>` : ''}
          <a href="#/ueber" class="small">Was die App darf – und was nicht</a>
          ${configured ? html`<a href="#/einrichtung" class="tiny muted">Einrichtung (Admins)</a>` : ''}
        </div>
      </div>
      <div class="login-skyline" aria-hidden="true"><div class="sky"></div><div class="ground">Auf ewig ungeteilt.</div></div>
    </div>`);

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-action=login]')) {
      auth.clearSilentAttempt();
      // Kontoauswahl immer anzeigen – sonst meldet Google still das zuletzt genutzte Konto an
      auth.login({ returnTo: location.hash && location.hash !== '#' ? location.hash : '#/', selectAccount: true });
    }
    if (e.target.closest('[data-action=demo]')) app.startDemo();
    if (e.target.closest('[data-action=lokal-zurueck]')) {
      privateConfigIdVergessen();
      app.loginError = null;
      location.reload();
    }
  });

  return () => document.body.classList.remove('login-open');
}
