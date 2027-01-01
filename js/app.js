// Start der Vorstands-App: Anmeldung prüfen, Modus wählen (Google oder Demo), Oberfläche aufbauen
import { config, isGoogleConfigured, istEingerichtet, isAdminEmail, amtVon, appBaseUrl } from './config.js';
import * as auth from './auth.js';
import { html, setHtml, icon, avatar, toast, openModal, $$ } from './ui.js';
import { startRouter, navigate, refresh, lastRenderTime } from './router.js';
import { cachedLoad, local, kv, invalidate } from './lib/store.js';
import { firstName } from './lib/text.js';
import { loadPrivateConfig, clearPrivateConfigCache } from './lib/konfiguration.js';
import { startDarstellung } from './lib/darstellung.js';
import { zieleSetzen } from './vorstand/waechter.js';

export const APP_VERSION = '1.0.0';

const NAV = [
  { id: 'start', path: '', label: 'Cockpit' },
  { id: 'aufgaben', path: 'aufgaben', label: 'Aufgaben' },
  { id: 'sitzungen', path: 'sitzungen', label: 'Sitzungen' },
  { id: 'termine', path: 'termine', label: 'Termine' },
  { id: 'mitglieder', path: 'mitglieder', label: 'Mitglieder' },
  { id: 'finanzen', path: 'finanzen', label: 'Finanzen' },
  { id: 'vermietungen', path: 'vermietungen', label: 'Vermietungen' },
];

const TABS = [
  { id: 'start', path: '', label: 'Cockpit', icon: 'home' },
  { id: 'aufgaben', path: 'aufgaben', label: 'Aufgaben', icon: 'checkCircle' },
  { id: 'sitzungen', path: 'sitzungen', label: 'Sitzungen', icon: 'clipboard' },
  { id: 'termine', path: 'termine', label: 'Termine', icon: 'calendar' },
  { id: 'mehr', path: 'mehr', label: 'Mehr', icon: 'grid' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FINANZ_MERKER = 'fbv.finanzen'; // { konto, ja } – letzte Antwort von Google (V30)
const DEMO_OHNE = 'fbv.demoOhneFinanzen';

const app = {
  config,
  cfg: config, // wirksame Konfiguration (im Demo-Modus die erfundene)
  version: APP_VERSION,
  backend: null,
  user: null,
  mode: null,
  loginError: null,
  eingerichtet: false,
  finanzen: true, // darf dieses Konto die Finanzen sehen (V30)? Google entscheidet, siehe finanzZugang()
  navigate,
  refresh,

  /** Daten mit Zwischenspeicher laden (Demo: direkt) */
  load(key, fetcher, onData, opts = {}) {
    if (this.mode !== 'google') return fetcher().then((v) => { onData(v, { cached: false }); return v; });
    return cachedLoad(`${this.user.email}:${key}`, fetcher, onData, opts);
  },

  /** Zwischengespeicherten Stand verwerfen (nach einer eigenen Änderung) – auch einen gerade laufenden Abruf */
  forget(key) {
    if (!this.user || this.mode !== 'google') return Promise.resolve();
    invalidate(`${this.user.email}:${key}`);
    return kv.del(`${this.user.email}:${key}`).catch(() => {});
  },

  /** Frischen Stand übernehmen, der ohnehin gerade gelesen wurde – spart der Seite das erneute Laden (V18) */
  remember(key, v) {
    if (!this.user || this.mode !== 'google') return Promise.resolve();
    invalidate(`${this.user.email}:${key}`);
    return kv.set(`${this.user.email}:${key}`, { t: Date.now(), v }).catch(() => {});
  },

  async clearCache() {
    await kv.clear();
  },

  isAdmin() {
    return isAdminEmail(this.user?.email, this.cfg);
  },

  /**
   * Bei Google nachfragen, ob dieses Konto die Finanzen öffnen darf (V30) – einmal je Start. Die App merkt sich die Antwort
   * auf dem Gerät, damit Menü und Cockpit beim nächsten Start gleich stimmen. Wirft, wenn es sich nicht klären lässt.
   */
  finanzZugang() {
    this.zugangsfrage ??= this.backend.finanzZugang().then((ja) => this.finanzenSetzen(ja), (e) => {
      this.zugangsfrage = null;
      throw e;
    });
    return this.zugangsfrage;
  },

  async finanzenSetzen(ja) {
    const vorher = this.finanzen;
    this.finanzen = ja;
    document.body.classList.toggle('ohne-finanzen', !ja);
    if (this.mode === 'google' && this.cfg.finanzDaten) local.set(FINANZ_MERKER, { konto: this.user.email, ja });
    if (!ja) {
      // Kein Zugang (mehr): früher Zwischengespeichertes vom Gerät löschen; eine offene Seite ohne Finanzen neu zeichnen
      const { FINANZEN_SCHLUESSEL } = await import('./views/teile.js');
      await this.forget(FINANZEN_SCHLUESSEL);
      if (vorher) refresh();
    }
    return ja;
  },

  amt(email = this.user?.email) {
    return amtVon(email, this.cfg);
  },

  relogin(opts = {}) {
    if (this.mode !== 'google') return location.reload();
    auth.login({ returnTo: location.hash || '#/', ...opts });
  },

  startDemo() {
    local.set('fbv.mode', 'demo');
    reloadAtStart();
  },

  /** Demo mit oder ohne Zugang zu den Finanzen ansehen (V30) */
  demoAnsicht(ohneFinanzen) {
    if (ohneFinanzen) local.set(DEMO_OHNE, true);
    else local.del(DEMO_OHNE);
    reloadAtStart();
  },

  endDemo() {
    local.del('fbv.mode');
    local.del(DEMO_OHNE);
    reloadAtStart();
  },

  logout({ revoke = false } = {}) {
    // Vor dem Neuladen keinen Seitenwechsel auslösen (sonst meldet beforeRoute() still wieder an)
    this.loggingOut = true;
    auth.logout({ revoke });
    local.del('fbv.mode');
    local.del(FINANZ_MERKER);
    clearPrivateConfigCache();
    Promise.race([kv.clear(), sleep(1500)]).finally(reloadAtStart);
  },

  /** Vor jedem Seitenwechsel: ohne Einrichtung nur Einrichtung und Mehr; Google-Sitzung rechtzeitig still erneuern */
  beforeRoute(match) {
    if (this.loggingOut) return false;
    if (this.user && !this.eingerichtet && !match.route.ohneEinrichtung && !match.route.public) {
      navigate('#/einrichtung', { replace: true });
      return false;
    }
    if (this.mode !== 'google' || !navigator.onLine) return true;
    if (auth.tokenExpiresIn() > 4 * 60_000) return true;
    if (!auth.recentSilentAttempt() && auth.getUser()) {
      auth.login({ silent: true, returnTo: `#/${match.path}${location.hash.includes('?') ? `?${location.hash.split('?')[1]}` : ''}` });
      return false;
    }
    return true;
  },

  onRoute(match) {
    document.body.classList.toggle('logged-out', !this.user);
    $$('.topnav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === match.route.nav && !!this.user));
    $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === match.route.tab));
  },
};
window.fbApp = app; // zur Fehlersuche in der Konsole

/** Mit der Startseite neu laden – ohne vorherigen Seitenwechsel */
function reloadAtStart() {
  history.replaceState(null, '', `${location.pathname}${location.search}#/`);
  location.reload();
}

/* ------------------------------------------------------------------ Start */

async function enterGoogle(fresh) {
  let user = auth.getUser();
  if (!user || fresh) {
    const { userinfo } = await import('./google/people.js');
    const info = await userinfo();
    user = {
      email: String(info.email || '').toLowerCase(),
      name: info.name || info.email,
      photo: info.picture || '',
      hd: info.hd || '',
      firstName: info.given_name || firstName(info.name),
    };
    auth.setUser(user);
  }
  if (config.workspaceDomain && user.hd !== config.workspaceDomain) {
    app.loginError = {
      title: 'Falsches Konto',
      text: `Du bist als ${user.email} angemeldet. Bitte melde dich mit deinem Verbindungskonto (@${config.workspaceDomain}) an.`,
    };
    auth.logout();
    return false;
  }
  // Private Konfiguration: zugleich die Zugangsprüfung – lesen kann sie nur der Vorstand
  try {
    await loadPrivateConfig();
  } catch (e) {
    app.loginError = { ...privateConfigError(e), vonKonfig: true };
    if (e?.code === 'kein_zugang') {
      // Nicht (mehr) im Vorstand: abmelden und Zwischengespeichertes vom Gerät löschen
      auth.logout();
      await kv.clear().catch(() => {});
    }
    return false;
  }
  app.eingerichtet = istEingerichtet(config);
  if (app.eingerichtet) {
    try {
      zieleSetzen(config);
    } catch (e) {
      app.loginError = { title: 'App-Einstellungen fehlerhaft', text: e.message, vonKonfig: true };
      return false;
    }
  }
  const [{ VorstandBackend }, { api }] = await Promise.all([import('./backend/backend.js'), import('./google/client.js')]);
  app.backend = new VorstandBackend({ anfrage: (method, url, body) => api(url, { method, body }), cfg: config, user, modus: 'google', appUrl: appBaseUrl() });
  app.user = user;
  app.cfg = config;
  app.mode = 'google';
  // Bis Google geantwortet hat (gleich nach der ersten Anzeige) gilt die letzte Antwort; unbekannt heißt: nicht zeigen
  const merker = local.get(FINANZ_MERKER);
  app.finanzen = !config.finanzDaten || (merker?.konto === user.email && merker.ja === true);
  local.set('fbv.mode', 'google');
  return true;
}

function privateConfigError(e) {
  if (e?.code === 'kein_zugang') {
    return {
      title: 'Kein Zugang',
      text: 'Diese App ist dem Vorstand vorbehalten: Dein Konto kann die Einstellungen in der Ablage „Vorstand“ nicht lesen. Wenn du im Vorstand bist, bitte die Admins, dich in die Gruppe des Vorstands aufzunehmen.',
    };
  }
  if (e?.code === 'config_invalid') return { title: 'App-Einstellungen fehlerhaft', text: `${e.message} Bitte gib den Admins Bescheid.` };
  if (e?.status === 0 || e?.reason === 'network') {
    return { title: 'Keine Verbindung', text: 'Beim ersten Start braucht die App Internet, um ihre Einstellungen zu laden. Bitte gleich noch einmal versuchen.' };
  }
  return { title: 'App-Einstellungen nicht geladen', text: e?.message || String(e) };
}

async function enterDemo() {
  const { erzeugeDemo } = await import('./backend/demo.js');
  const ohneFinanzen = local.get(DEMO_OHNE) === true;
  const d = erzeugeDemo(config, {}, { ohneFinanzen });
  d.backend.appUrl = appBaseUrl(); // Link zur Sitzung im Kalendertermin
  app.backend = d.backend;
  app.nachbau = d.nachbau; // zur Fehlersuche und für den Klicktest: blockierte Anfragen
  app.user = d.user;
  app.cfg = d.cfg;
  app.mode = 'demo';
  app.eingerichtet = true;
  app.finanzen = !ohneFinanzen;
}

function describeOAuthError(code) {
  const texts = {
    access_denied: 'Die Anmeldung wurde abgebrochen oder nicht erlaubt.',
    interaction_required: 'Bitte melde dich erneut an.',
    login_required: 'Bitte melde dich an.',
    consent_required: 'Bitte bestätige die Berechtigungen der App.',
    state_mismatch: 'Die Anmeldung konnte nicht zugeordnet werden. Bitte versuche es noch einmal.',
    unauthorized_client: 'Die App ist bei Google nicht richtig eingerichtet (Client-ID oder Weiterleitungsadresse prüfen).',
    invalid_request: 'Die Anmeldeanfrage war ungültig. Bitte prüfe die Einrichtung (Weiterleitungsadresse).',
  };
  return texts[code] || `Anmeldung fehlgeschlagen (${code}).`;
}

async function boot() {
  startDarstellung();
  const redirect = auth.handleRedirect();
  const mode = local.get('fbv.mode');
  if (redirect?.error && !redirect.silent) app.loginError = { title: 'Anmeldung nicht möglich', text: describeOAuthError(redirect.error) };

  try {
    if (mode === 'demo' && !redirect?.ok) {
      await enterDemo();
    } else if (isGoogleConfigured() && auth.getAccessToken()) {
      await enterGoogle(!!redirect?.ok);
    } else if (isGoogleConfigured() && auth.getUser() && mode === 'google' && !navigator.onLine) {
      await enterGoogle(false); // offline: zuletzt geladener Stand
    } else if (isGoogleConfigured() && auth.getUser() && !redirect?.error && !auth.recentSilentAttempt()) {
      auth.login({ silent: true, returnTo: location.hash || '#/' }); // abgelaufene Sitzung still erneuern
      return;
    }
  } catch (e) {
    console.error(e);
    app.loginError = { title: 'Anmeldung nicht möglich', text: e.message || String(e) };
  }

  auth.setUnauthorizedHandler(onUnauthorized);
  renderShell();
  const ersteAnzeige = startRouter(app);
  Promise.resolve(ersteAnzeige).catch(() => {}).then(() => window.fbvIntro?.fertig()); // Startbild darf gehen (V23, js/boot.js)
  watchConnection();
  watchVisibility();
  if (app.user && app.eingerichtet) {
    Promise.resolve(ersteAnzeige).catch(() => {}).then(() => app.finanzZugang()).catch((e) => console.warn('Zugang zu den Finanzen nicht geprüft', e));
  }
  // Service Worker erst nach der ersten Anzeige: Beim allerersten Besuch lädt er die ganze App in seinen Speicher und
  // soll der Seite dabei nicht die Leitung wegnehmen (V18)
  Promise.resolve(ersteAnzeige).catch(() => {}).then(registerServiceWorker);
}

let reloginOpen = false;
function onUnauthorized() {
  if (reloginOpen || app.mode !== 'google' || !navigator.onLine) return;
  reloginOpen = true;
  openModal({
    title: 'Sitzung abgelaufen',
    body: 'Eine Google-Anmeldung gilt eine Stunde. Mit einem Klick geht es weiter – meist ohne Passwort.',
    actions: [
      { label: 'Später', kind: 'ghost', value: null },
      { label: 'Weiter', kind: 'primary', onClick: () => { auth.login({ silent: !auth.recentSilentAttempt(), returnTo: location.hash || '#/' }); } },
    ],
  }).result.then(() => { reloginOpen = false; });
}

/* ------------------------------------------------------------------ Oberfläche */

function renderShell() {
  const root = document.getElementById('app');
  const loggedIn = !!app.user;
  document.body.classList.toggle('logged-out', !loggedIn);
  document.body.classList.toggle('demo', app.mode === 'demo');
  document.body.classList.toggle('ohne-finanzen', !app.finanzen);
  setHtml(root, html`
    <a class="sr-only" href="#main">Zum Inhalt springen</a>
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="#/" aria-label="Vorstands-App – Cockpit">
          <img src="assets/wappen-klein.webp" alt="" width="47" height="44">
          <span class="brand-text"><span class="brand-name">${config.appName}</span><span class="brand-tag">Vorstand</span></span>
        </a>
        ${loggedIn ? html`
          <nav class="topnav" aria-label="Hauptnavigation">
            ${NAV.map((n) => html`<a href="#/${n.path}" data-nav="${n.id}">${n.label}</a>`)}
          </nav>
          <a class="topbar-user" href="#/mehr" aria-label="Mehr und Einstellungen">${avatar(app.user, 36)}</a>` : ''}
      </div>
    </header>
    ${app.mode === 'demo' ? html`<div class="demo-bar">Demo-Modus · erfundene Daten, Änderungen gelten bis zum Neuladen <a href="#" data-action="end-demo">Beenden</a></div>` : ''}
    <div class="offline-bar hidden" id="offline-bar">${icon('wifiOff', 'icon-sm')} Offline – du siehst den zuletzt geladenen Stand. Ändern geht erst wieder online.</div>
    <main class="main" id="main" tabindex="-1"></main>
    <footer class="footer">
      <p class="footer-motto">Auf ewig ungeteilt.</p>
      <div class="footer-skyline" aria-hidden="true"></div>
      <div class="footer-ground">${config.appName} · Vorstands-App ${APP_VERSION} · <a href="#/ueber">Über die App</a>${loggedIn ? html` · <a href="#/einstellungen">Einstellungen</a>` : ''}</div>
    </footer>
    ${loggedIn ? html`<nav class="tabbar" aria-label="Navigation">
      ${TABS.map((t) => html`<a href="#/${t.path}" data-tab="${t.id}">${icon(t.icon)}<span>${t.label}</span></a>`)}
    </nav>` : ''}
  `);
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-action=end-demo]')) {
      e.preventDefault();
      app.endDemo();
    }
  });
}

function watchConnection() {
  const bar = document.getElementById('offline-bar');
  const update = () => bar?.classList.toggle('hidden', navigator.onLine);
  window.addEventListener('online', () => { update(); toast('Wieder online'); });
  window.addEventListener('offline', update);
  update();
}

function watchVisibility() {
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    // nach längerer Pause neu laden – aber nicht, solange ein Dialog offen ist; wartet eine neue Version, gleich mit ihr
    if (!hiddenAt || Date.now() - hiddenAt <= 5 * 60_000 || Date.now() - lastRenderTime() <= 60_000 || document.querySelector('.modal-backdrop')) return;
    if (neueVersionWartet() || laeuftNochAlt()) versionWechseln();
    else if (app.user) refresh();
  });
}

/* ------------------------------------------------------------------ Service Worker (V18) */
// Die App startet aus dem Speicher des Service Workers. Eine neue Version lädt er im Hintergrund; sie übernimmt, wenn
// man „Neu laden“ tippt, nach einer Pause von über fünf Minuten (ohne offenen Dialog) oder beim nächsten Start. Hat sie
// übernommen, während diese Seite lief, bleibt die Seite bis zum Neuladen bei ihrer Version (V29, sw.js).

let swRegistrierung = null;
let wechselGewuenscht = false;
// Der Service Worker, mit dem diese Seite gestartet ist – wechselt er, läuft die Seite noch mit der alten Version
const startController = 'serviceWorker' in navigator ? navigator.serviceWorker.controller : null;

const neueVersionWartet = () => !!(swRegistrierung?.waiting && navigator.serviceWorker?.controller);
const laeuftNochAlt = () => !!startController && navigator.serviceWorker.controller !== startController;

/** Die wartende Version übernehmen lassen und neu laden – erst, wenn sie wirklich übernommen hat */
function versionWechseln() {
  const wartend = swRegistrierung?.waiting;
  if (!wartend) { location.reload(); return; }
  wechselGewuenscht = true;
  wartend.addEventListener('statechange', () => { if (wartend.state === 'activated') location.reload(); });
  wartend.postMessage('skipWaiting');
  setTimeout(() => location.reload(), 10_000); // falls weder Wechsel noch Zustand gemeldet werden
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  if (new URLSearchParams(location.search).has('nosw')) return;
  let neuGeladen = false;
  const warSchonDa = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (neuGeladen) return;
    if (wechselGewuenscht) {
      neuGeladen = true;
      location.reload();
    } else if (warSchonDa) {
      // in einem anderen Fenster gewechselt: diese Seite läuft noch mit der alten Fassung
      toast('Neue Version der App aktiv', { type: 'info', action: 'Neu laden', onAction: () => location.reload(), timeout: 15000 });
    } // beim allerersten Start übernimmt er still
  });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    swRegistrierung = reg;
    // Diese Seite steht: Seiten der Vorversion sind meist zu – ihren Speicher darf der Service Worker jetzt löschen
    navigator.serviceWorker.controller?.postMessage('aufraeumen');
    const melden = () => {
      if (neueVersionWartet()) toast('Neue Version der App verfügbar', { type: 'info', action: 'Neu laden', onAction: versionWechseln, timeout: 15000 });
    };
    // Schon bei einem früheren Besuch geladen: beim Start gleich übernehmen, wenn sonst kein Fenster der App offen ist (noch
    // ist nichts eingegeben); sonst – oder wenn die neue Version das nicht kennt – der Hinweis. Höchstens einmal je Minute,
    // damit ein Fehler nie zu ständigem Neuladen führt.
    if (neueVersionWartet()) {
      let zuletzt = 0;
      try { zuletzt = Number(sessionStorage.getItem('fbv.versionswechsel') || 0); } catch { /* ohne Speicher: einmal versuchen */ }
      if (Date.now() - zuletzt > 60_000) {
        try { sessionStorage.setItem('fbv.versionswechsel', String(Date.now())); } catch { /* egal */ }
        wechselGewuenscht = true;
        reg.waiting.postMessage('skipWaitingWennAllein');
        setTimeout(() => { if (!neuGeladen) { wechselGewuenscht = false; melden(); } }, 2000);
      } else melden();
    }
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => { if (nw.state === 'installed') melden(); });
    });
    setInterval(() => reg.update().catch(() => {}), 60 * 60_000);
  }).catch((e) => console.warn('Service Worker nicht registriert', e));
}

export default app;

boot();
