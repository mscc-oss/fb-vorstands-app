"""
Erzeugt js/vorstand/kontoauszug-skript.js aus apps-script/PdfText.gs und apps-script/Kontoauszuege.gs (V25).

Die App liest einen Kontoauszug mit genau dem Code, der im Kassenbuch läuft (V24) und dort getestet ist
(tests/kontoauszuege.test.mjs). Apps Script kennt keine ES-Module, die App kein eval – darum diese Abschrift mit einem
`export` am Ende. Nach jeder Änderung an einer der beiden Skriptdateien ausführen:

    python3 tools/kontoauszug_modul.py            # neu schreiben
    python3 tools/kontoauszug_modul.py --pruefen  # nur prüfen: Rückgabe 1, wenn die Abschrift veraltet ist

Dass die Abschrift zu den Skripten passt, prüft auch tests/kontoauszug-app.test.mjs (läuft bei jedem Pull Request).
"""
import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
QUELLEN = ["apps-script/PdfText.gs", "apps-script/Kontoauszuege.gs"]
ZIEL = "js/vorstand/kontoauszug-skript.js"
KOPF = """// Kontoauszug lesen – Abschrift von apps-script/PdfText.gs und apps-script/Kontoauszuege.gs (V24, V25).
// Erzeugt von tools/kontoauszug_modul.py – nicht von Hand ändern: Änderungen in den Skriptdateien machen, dann das
// Werkzeug ausführen. Die App braucht davon nur PdfText und Kontoauszug.postbankPdf (js/vorstand/kontoauszug.js); was
// Google Tabellen und Drive braucht, ruft sie nie auf.
"""
FUSS = "\nexport { PdfText, Kontoauszug };\n"


def inhalt():
    teile = [KOPF]
    for q in QUELLEN:
        teile.append(f"\n// ─── {q} " + "─" * max(3, 110 - len(q)) + "\n\n")
        teile.append((ROOT / q).read_text(encoding="utf-8").rstrip("\n") + "\n")
    teile.append(FUSS)
    return "".join(teile)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pruefen", action="store_true", help="nur prüfen, nichts schreiben")
    args = ap.parse_args()
    ziel = ROOT / ZIEL
    soll = inhalt()
    ist = ziel.read_text(encoding="utf-8") if ziel.exists() else ""
    if args.pruefen:
        if ist != soll:
            print(f"{ZIEL} ist veraltet – bitte python3 tools/kontoauszug_modul.py ausführen", file=sys.stderr)
            return 1
        print(f"{ZIEL} passt zu den Skripten")
        return 0
    if ist == soll:
        print(f"{ZIEL}: unverändert")
        return 0
    ziel.write_text(soll, encoding="utf-8")
    print(f"{ZIEL}: neu geschrieben ({len(soll.encode('utf-8')) // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
