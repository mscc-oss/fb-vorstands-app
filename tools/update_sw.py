"""
Aktualisiert die Liste der Offline-Dateien im Service Worker (sw.js) und die vorab geladenen Startmodule in
index.html der Vorstands-App und setzt optional eine neue Versionskennung (V18).

    python tools/update_sw.py                 # nur Dateiliste und Startmodule aktualisieren
    python tools/update_sw.py --version abc12 # zusätzlich Version setzen (macht GitHub Actions)
"""
import argparse
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

INCLUDE = [
    "index.html", "manifest.webmanifest", "config.js",
    "css/*.css", "js/*.js", "js/**/*.js",
    "assets/*.webp", "assets/*.png", "assets/icons/*.png", "assets/fonts/*.woff2",
]
EXCLUDE = re.compile(r"(^|/)(tests|tools|apps-script|docs)/|\.pdf$")
# Große Dateien, die nicht jede Seite braucht: Der Service Worker legt sie erst bei Bedarf in seinen Speicher
# (die App-Symbole holt der Browser nur zum Installieren, das große Wappen zeigt nur die Anmeldung)
BEI_BEDARF = re.compile(r"^assets/(icons/(icon|maskable)-\d+\.png|icons/apple-touch-icon\.png|wappen-voll\.webp|wappen-klein\.png)$")

START = "js/app.js"
# statische Importe: import … from './x.js', export … from './x.js', import './x.js' (nicht import('./x.js'))
IMPORT = re.compile(r"""^\s*(?:import|export)\s[^'"]*?\sfrom\s+['"](\.{1,2}/[^'"]+)['"]|^\s*import\s+['"](\.{1,2}/[^'"]+)['"]""", re.M)
MARKE_AN = "<!-- Startmodule vorab laden (tools/update_sw.py) -->"
MARKE_AUS = "<!-- /Startmodule -->"


def files():
    seen = []
    for pattern in INCLUDE:
        for p in sorted(ROOT.glob(pattern)):
            rel = p.relative_to(ROOT).as_posix()
            if p.is_file() and not EXCLUDE.search(rel) and not BEI_BEDARF.search(rel) and rel not in seen:
                seen.append(rel)
    return seen


def startmodule():
    """Alle Module, die js/app.js beim Start statisch lädt – in der Reihenfolge, in der der Browser sie fände"""
    reihe, offen = [], [START]
    while offen:
        rel = offen.pop(0)
        if rel in reihe:
            continue
        reihe.append(rel)
        text = (ROOT / rel).read_text(encoding="utf-8")
        for m in IMPORT.finditer(text):
            ziel = (ROOT / rel).parent.joinpath(m.group(1) or m.group(2)).resolve().relative_to(ROOT).as_posix()
            if (ROOT / ziel).is_file() and ziel not in reihe:
                offen.append(ziel)
    return reihe


def index_html(s):
    """<link rel="modulepreload"> für die Startmodule: Der Browser lädt sie gleichzeitig statt Ebene für Ebene"""
    zeilen = [MARKE_AN] + [f'<link rel="modulepreload" href="{m}">' for m in startmodule()] + [MARKE_AUS]
    block = "\n  ".join(zeilen)
    if MARKE_AN in s:
        return re.sub(re.escape(MARKE_AN) + r".*?" + re.escape(MARKE_AUS), lambda _: block, s, flags=re.S), len(zeilen) - 2
    # hinter dem Startbild: Die erste Anzeige wartet nicht auf die Module
    return s.replace('  <noscript>', f'  {block}\n  <noscript>', 1), len(zeilen) - 2


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default=None)
    args = ap.parse_args()
    sw = ROOT / "sw.js"
    s = sw.read_text(encoding="utf-8")
    entries = [f"  './{f}'," for f in files()]
    s = re.sub(r"const CORE = \[\n.*?\n\];", "const CORE = [\n" + "\n".join(entries) + "\n];", s, flags=re.S)
    if args.version:
        s = re.sub(r"const VERSION = 'fbv-[^']*';", f"const VERSION = 'fbv-{args.version}';", s)
    sw.write_text(s, encoding="utf-8")
    index = ROOT / "index.html"
    neu, anzahl = index_html(index.read_text(encoding="utf-8"))
    index.write_text(neu, encoding="utf-8")
    print(f"sw.js: {len(entries)} Dateien" + (f", Version {args.version}" if args.version else "") + f"; index.html: {anzahl} Startmodule")


if __name__ == "__main__":
    main()
