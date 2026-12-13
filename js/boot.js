// Läuft vor dem ersten Zeichnen: gewählte Schriftgröße und Darstellung (hell/dunkel) sofort
// anwenden, damit die Seite beim Start nicht sichtbar „springt“ oder aufblitzt.
(function () {
  try {
    var stufe = JSON.parse(localStorage.getItem('fbv.schrift') || 'null');
    if (stufe && stufe !== 'normal') document.documentElement.setAttribute('data-schrift', stufe);
  } catch (e) {
    /* privater Modus: Standardgröße */
  }
  try {
    // 'hell' | 'dunkel' | sonst wie das System (js/lib/darstellung.js, E53)
    var wahl = JSON.parse(localStorage.getItem('fbv.darstellung') || 'null');
    var dunkel = wahl === 'dunkel' || (wahl !== 'hell' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    if (dunkel) {
      document.documentElement.setAttribute('data-theme', 'dunkel');
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', '#141414');
    }
  } catch (e) {
    /* Standard: hell */
  }
})();

// Startbild (V23): einmal je Sitzung wie ein Film-Intro (index.html #intro, Gestaltung in css/app.css „Startbild“). Das Wappen
// kommt aus der Tiefe, ein Glanz zieht darüber, dann fliegt man hinein in die App. Es läuft, bis die App ihre erste Seite zeigt
// (js/app.js ruft fbvIntro.fertig()), mindestens bis das Wappen ganz da ist, höchstens 4 Sekunden; Antippen oder eine Taste
// verkürzt es. Bei „Bewegung reduzieren“ nur ruhig ein- und ausblenden, ohne Mindestzeit. Neu laden zeigt es nicht noch einmal.
(function () {
  var root = document.documentElement;
  try {
    if (sessionStorage.getItem('fbv.intro') === '1') return;
    sessionStorage.setItem('fbv.intro', '1');
  } catch (e) {
    /* ohne Speicher: bei jedem Start */
  }
  var ruhig = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var MIN = ruhig ? 0 : 1500;
  var MAX = 4000;
  var t0 = Date.now();
  var beginn = 0;
  var bereit = false;
  var eilig = false;
  var vorbei = false;
  var el = null;
  root.classList.add('intro-an');
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', '#0b0b0b');

  function ende() {
    vorbei = true;
    el.classList.add('weg');
    setTimeout(function () {
      root.classList.remove('intro-an');
      if (el.parentNode) el.parentNode.removeChild(el);
      // Farbe der Browser-Leiste wie js/lib/darstellung.js (LEISTENFARBE)
      if (meta) meta.setAttribute('content', root.getAttribute('data-theme') === 'dunkel' ? '#141414' : '#f3f3f3');
    }, ruhig ? 350 : 700);
  }
  function pruefen() {
    if (vorbei || !el) return;
    if (Date.now() - t0 >= MAX || (bereit && beginn && (eilig || Date.now() - beginn >= MIN))) ende();
  }
  function los() {
    if (beginn || !el) return;
    beginn = Date.now();
    el.classList.add('laeuft');
    setTimeout(pruefen, MIN + 20);
  }
  window.fbvIntro = { fertig: function () { bereit = true; pruefen(); } };
  document.addEventListener('DOMContentLoaded', function () {
    el = document.getElementById('intro');
    if (!el) { root.classList.remove('intro-an'); return; }
    // erst anfangen, wenn das Wappen geladen ist – sonst liefe der Auftritt ins Leere (höchstens kurz warten)
    var bild = el.querySelector('img');
    if (bild && bild.decode) bild.decode().then(los, los);
    else los();
    setTimeout(los, 1200);
    el.addEventListener('click', function () { eilig = true; los(); pruefen(); });
    document.addEventListener('keydown', function () { eilig = true; los(); pruefen(); }, { once: true });
    setTimeout(pruefen, MAX - (Date.now() - t0) + 20);
    pruefen();
  });
})();
