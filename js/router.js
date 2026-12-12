// Einfacher Hash-Router: #/pfad/:param?query
import { setHtml, errorBox, $ } from './ui.js';

const v = (file, exp = 'default') => () => import(`./views/${file}.js`).then((m) => m[exp]);

// ohneEinrichtung: auch erreichbar, solange die App noch nicht eingerichtet ist; public: auch ohne Anmeldung
export const ROUTES = [
  { path: '', load: v('cockpit'), tab: 'start', nav: 'start', title: 'Cockpit' },
  { path: 'aufgaben', load: v('aufgaben'), tab: 'aufgaben', nav: 'aufgaben', title: 'Aufgaben' },
  { path: 'sitzungen', load: v('sitzungen'), tab: 'sitzungen', nav: 'sitzungen', title: 'Sitzungen' },
  { path: 'sitzung/:id', load: v('sitzungen', 'detail'), tab: 'sitzungen', nav: 'sitzungen', title: 'Sitzung' },
  { path: 'sitzung/:id/protokoll', load: v('sitzungen', 'protokoll'), tab: 'sitzungen', nav: 'sitzungen', title: 'Protokoll' },
  { path: 'beschluesse', load: v('beschluesse'), tab: 'sitzungen', nav: 'sitzungen', title: 'Beschlussbuch' },
  { path: 'termine', load: v('termine'), tab: 'termine', nav: 'termine', title: 'Termine und Fristen' },
  { path: 'mitglieder', load: v('mitglieder'), tab: 'mehr', nav: 'mitglieder', title: 'Mitglieder' },
  { path: 'finanzen', load: v('finanzen'), tab: 'mehr', nav: 'finanzen', title: 'Finanzen' },
  { path: 'vermietungen', load: v('vermietungen'), tab: 'mehr', nav: 'vermietungen', title: 'Vermietungen' },
  { path: 'mehr', load: v('mehr'), tab: 'mehr', nav: '', title: 'Mehr', ohneEinrichtung: true },
  { path: 'einstellungen', load: v('mehr', 'einstellungen'), tab: 'mehr', nav: '', title: 'Einstellungen', ohneEinrichtung: true },
  { path: 'ueber', load: v('mehr', 'ueber'), tab: 'mehr', nav: '', title: 'Über die App', public: true },
  { path: 'einrichtung', load: v('einrichtung'), tab: 'mehr', nav: '', title: 'Einrichtung', public: true },
];

export function parseHash(hash = location.hash) {
  const h = String(hash || '').replace(/^#\/?/, '');
  const [pathPart, qs = ''] = h.split('?');
  const segs = pathPart.split('/').filter(Boolean);
  const query = Object.fromEntries(new URLSearchParams(qs));
  for (const route of ROUTES) {
    const rsegs = route.path.split('/').filter(Boolean);
    if (rsegs.length !== segs.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < rsegs.length; i++) {
      if (rsegs[i].startsWith(':')) params[rsegs[i].slice(1)] = decodeURIComponent(segs[i]);
      else if (rsegs[i] !== segs[i]) { ok = false; break; }
    }
    if (ok) return { route, params, query, path: pathPart };
  }
  return { route: null, params: {}, query, path: pathPart };
}

let app = null;
let dispose = null;
let renderId = 0;
let navCount = 0;
let lastRender = 0;

export function navigate(to, { replace = false } = {}) {
  const target = to.startsWith('#') ? to : `#/${to.replace(/^\/+/, '')}`;
  if (replace) {
    history.replaceState(null, '', location.pathname + location.search + target);
    render();
  } else if (location.hash === target) {
    render();
  } else {
    location.hash = target;
  }
}

export function refresh() {
  render({ keepScroll: true });
}

export function lastRenderTime() {
  return lastRender;
}

export function startRouter(theApp) {
  app = theApp;
  window.addEventListener('hashchange', () => { navCount++; render(); });
  document.addEventListener('click', (e) => {
    const back = e.target.closest?.('[data-back]');
    if (back && navCount > 0) {
      e.preventDefault();
      history.back();
    }
  });
  return render(); // erste Anzeige (für den Service Worker in js/app.js)
}

async function render({ keepScroll = false } = {}) {
  const match = parseHash();
  if (!match.route) {
    navigate('#/', { replace: true });
    return;
  }
  if (app.beforeRoute && (await app.beforeRoute(match)) === false) return;
  const token = ++renderId;
  lastRender = Date.now();
  try { dispose?.(); } catch (e) { console.warn(e); }
  dispose = null;
  const main = $('#main');
  if (!main) return;
  const el = document.createElement('div');
  el.className = 'view';
  const scrollY = window.scrollY;
  main.replaceChildren(el);
  app.onRoute?.(match);
  document.title = `${match.route.title} · ${app.config.appName}`;
  if (keepScroll) requestAnimationFrame(() => window.scrollTo(0, scrollY));
  else window.scrollTo(0, 0);
  const ctx = {
    el,
    params: match.params,
    query: match.query,
    route: match.route,
    app,
    alive: () => token === renderId,
  };
  if (!app.user && !match.route.public) {
    const login = await import('./views/login.js');
    if (token === renderId) dispose = (await login.default(ctx)) || null;
    return;
  }
  try {
    const view = await match.route.load();
    const result = await view(ctx);
    if (token === renderId) dispose = typeof result === 'function' ? result : null;
    else if (typeof result === 'function') result();
  } catch (err) {
    console.error(err);
    if (token !== renderId) return;
    setHtml(el, errorBox(err));
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-action=retry]')) refresh();
      if (e.target.closest('[data-action=relogin]')) app.relogin();
    });
  }
}
