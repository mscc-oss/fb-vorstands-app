"""
Klicktest der Vorstands-App im Demo-Modus (Chrome über Playwright).

    python tests/klicktest.py                  # alle Prüfungen, Bildschirmfotos nach tests/ausgabe/
    python tests/klicktest.py --bilder /tmp/x  # Bildschirmfotos woandershin

Prüft auf Handy, Tablet und Computer: jede Seite lädt ohne Fehlermeldung und ohne Konsolenfehler, nichts steht
seitlich über (auch bei Schriftgröße „Sehr groß“), und die wichtigsten Abläufe funktionieren – Aufgabe anlegen
und abhaken, Sitzung anlegen (Tagesordnung auch im Kalendertermin), Ergebnis und Beschluss, Protokoll und Protokoll-Dokument,
Beschlussbuch, Frist und Termin, Zimmer und Übernahme, Mitglieder (Filter, alle Angaben), Einrichtung prüfen. Alle Schreibzugriffe laufen dabei durch den Wächter (kein einziger darf blockiert werden).
Dazu der Service Worker wie veröffentlicht (V18): erneutes Öffnen ohne Anfrage an den Server, offline, Wechsel auf eine neue Version –
auch während Seiten laufen, ohne je Dateien zweier Versionen zu mischen (V29).

Benötigt: pip install playwright; Chrome oder `playwright install chromium`.
"""
import argparse
import json
import time
import re
import contextlib
import shutil
import subprocess
import tempfile
import http.server
import socketserver
import sys
import threading
from datetime import date, timedelta
from functools import partial
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ROUTES = ['#/', '#/aufgaben', '#/aufgaben?filter=offen', '#/sitzungen', '#/sitzung/s3', '#/sitzung/s1/protokoll', '#/beschluesse', '#/termine',
          '#/mitglieder', '#/finanzen', '#/vermietungen', '#/mehr', '#/einstellungen', '#/ueber', '#/einrichtung']
GERAETE = {
    'handy': dict(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2),
    'tablet': dict(viewport={'width': 820, 'height': 1180}, is_mobile=True, has_touch=True, device_scale_factor=2),
    'computer': dict(viewport={'width': 1366, 'height': 900}),
    'klein': dict(viewport={'width': 375, 'height': 812}, is_mobile=True, has_touch=True, device_scale_factor=2),
}

fehler = []
ok = 0


def pruefe(name, bedingung, info=''):
    global ok
    if bedingung:
        ok += 1
    else:
        fehler.append(f'{name}{": " + info if info else ""}')
        print('✗', name, info)


class Leise(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript', '.webmanifest': 'application/manifest+json'}

    def log_message(self, *a):
        pass


@contextlib.contextmanager
def server():
    handler = partial(Leise, directory=str(ROOT))
    with socketserver.TCPServer(('127.0.0.1', 0), handler) as httpd:
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()
        try:
            yield f'http://127.0.0.1:{httpd.server_address[1]}/'
        finally:
            httpd.shutdown()


# Das Startbild (V23) läuft einmal je Sitzung und fängt Antippen ab – in allen übrigen Prüfungen ist es aus
OHNE_INTRO = "try { sessionStorage.setItem('fbv.intro', '1'); } catch (e) {}"


def kontext(browser, **optionen):
    """Neuer Browser-Kontext ohne Startbild"""
    ctx = browser.new_context(**optionen)
    ctx.add_init_script(OHNE_INTRO)
    return ctx


def neue_seite(browser, basis, geraet, schrift='normal', demo=True):
    ctx = kontext(browser, locale='de-DE', timezone_id='Europe/Berlin', **GERAETE[geraet])
    skript = f"localStorage.setItem('fbv.schrift', JSON.stringify('{schrift}'));"
    if demo:
        skript += "localStorage.setItem('fbv.mode', JSON.stringify('demo'));"
    ctx.add_init_script(skript)
    page = ctx.new_page()
    meldungen = []
    page.on('console', lambda m: meldungen.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: meldungen.append(str(e)))
    page.goto(basis + '?nosw#/')
    page.wait_for_selector('.main .view', timeout=15000)
    return ctx, page, meldungen


def oeffnen(page, route):
    page.evaluate('r => { location.hash = r; }', route)
    page.wait_for_timeout(450)
    page.wait_for_function("() => !document.querySelector('.view .skeleton')", timeout=8000)


def heute_im_browser(page):
    """Der heutige Tag in der App (Zeitzone Berlin) – kurz nach Mitternacht kann er vom Tag des Rechners abweichen"""
    return date.fromisoformat(page.evaluate("() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }"))


def standtext(tag):
    """So nennt die App den Stand eines Monats: „Ende Januar 2027“, wenn er bis zum Monatsletzten reicht, sonst „am 30.01.2027“"""
    monate = 'Januar Februar März April Mai Juni Juli August September Oktober November Dezember'.split()
    return f'Ende {monate[tag.month - 1]} {tag.year}' if (tag + timedelta(days=1)).day == 1 else f"am {tag.strftime('%d.%m.%Y')}"


def ueberstand(page):
    return page.evaluate("""() => {
      const vw = document.documentElement.clientWidth;
      const bad = [...document.querySelectorAll('.view *, .topbar *, .tabbar *')].filter((e) => {
        if (e.closest('.chips, .topnav')) return false;
        const b = e.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && (b.right > vw + 1 || b.left < -1);
      });
      return { breite: document.documentElement.scrollWidth, fenster: vw,
        beispiele: bad.slice(0, 3).map((e) => e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0]) };
    }""")


def dialog_speichern(page):
    page.click('.modal-foot .btn-primary')
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=8000)
    page.wait_for_timeout(400)


def verwerfen(page):
    """Abbrechen mit Eingaben: Rückfrage „Eingaben verwerfen?“ bestätigen (V15)"""
    page.click('.modal-foot .btn-ghost')
    page.locator('.modal-backdrop').last.locator('.modal-foot .btn-danger').click()
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=8000)


def dok_vorschau(page, nur_hier=True):
    """Demo: Vorschau des Protokoll-Dokuments öffnen, Text lesen (nur der Abschnitt der Sitzung), schließen"""
    page.click('.view [data-action=dok-vorschau]')
    page.wait_for_selector('.modal .dok-vorschau')
    text = page.evaluate("""(nurHier) => {
      const box = document.querySelector('.modal .dok-vorschau');
      const h = box.querySelector('[data-hier]');
      if (!nurHier || !h) return box.innerText;
      const out = [];
      for (let e = h; e; e = e.nextElementSibling) { if (e !== h && e.tagName === 'H2') break; out.push(e.textContent); }
      return out.join('\\n');
    }""", nur_hier)
    page.click('.modal-foot .btn-primary')
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=8000)
    return text


def seiten_pruefen(browser, basis, geraet, schrift, bilder):
    ctx, page, meldungen = neue_seite(browser, basis, geraet, schrift)
    for r in ROUTES:
        oeffnen(page, r)
        fehlerbox = page.locator('.view .notice-red').count()
        pruefe(f'{geraet}/{schrift} {r} ohne Fehlermeldung', fehlerbox == 0, page.locator('.view .notice-red').first.inner_text() if fehlerbox else '')
        u = ueberstand(page)
        pruefe(f'{geraet}/{schrift} {r} nichts steht über', u['breite'] <= u['fenster'] + 1 and not u['beispiele'], str(u))
        if bilder and schrift == 'normal':
            name = r.strip('#/').replace('/', '-').replace('?', '-').replace('=', '-') or 'cockpit'
            page.screenshot(path=str(bilder / f'{geraet}-{name}.png'), full_page=True)
    nav = page.evaluate("() => ({ tab: getComputedStyle(document.querySelector('.tabbar')).display, top: getComputedStyle(document.querySelector('.topnav')).display })")
    if geraet == 'computer':
        pruefe('Computer: Navigation oben', nav['top'] != 'none' and nav['tab'] == 'none', str(nav))
    else:
        pruefe(f'{geraet}: Tab-Leiste unten', nav['tab'] != 'none', str(nav))
    pruefe(f'{geraet}/{schrift} keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()


def ablaeufe(browser, basis, bilder):
    ctx, page, meldungen = neue_seite(browser, basis, 'handy')
    morgen = (date.today() + timedelta(days=1)).isoformat()

    # Zwischenspeicher aus einer älteren Version (anderer Aufbau) blockiert nichts: verwerfen, frisch laden
    erg = page.evaluate("""async () => {
      const { cachedLoad, kv } = await import('./js/lib/store.js');
      await kv.set('klicktest:alt', { t: Date.now(), v: { Vermietungen: [] } });
      const gesehen = [];
      const v = await cachedLoad('klicktest:alt', async () => ({ Zimmer: [1, 2] }), (d) => { gesehen.push(d.Zimmer.length); }, { maxAge: 60000 });
      const neu = await kv.get('klicktest:alt');
      await kv.del('klicktest:alt');
      return { gesehen, v: v.Zimmer.length, neu: neu && neu.v && neu.v.Zimmer ? neu.v.Zimmer.length : null };
    }""")
    pruefe('Alter Zwischenspeicher wird verworfen und frisch geladen', erg == {'gesehen': [2], 'v': 2, 'neu': 2}, str(erg))

    # Aufgaben anlegen (zwei in einem Fenster, V15) und abhaken
    oeffnen(page, '#/aufgaben?filter=meine')
    vorher = page.locator('.task').count()
    page.click('[data-action=neu]')
    erste = page.locator('.modal .af-zeile').nth(0)
    erste.locator('[name=titel]').fill('Klicktest: Getränke bestellen')
    erste.locator('[name=faellig]').fill(morgen)
    erste.locator('[name=titel]').press('Enter')
    pruefe('Aufgaben-Fenster: Enter springt in die nächste Zeile', page.evaluate("() => document.activeElement.closest('.af-zeile') === document.querySelectorAll('.modal .af-zeile')[1]"))
    page.keyboard.type('Klicktest: Gläser spülen')
    page.keyboard.press('Enter')
    page.keyboard.press('Enter')
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=8000)
    page.wait_for_timeout(400)
    pruefe('Aufgaben-Fenster: Enter in leerer Zeile legt beide an', page.locator('.task', has_text='Klicktest: Getränke bestellen').count() == 1
           and page.locator('.task', has_text='Klicktest: Gläser spülen').count() == 1)
    pruefe('Liste um zwei länger', page.locator('.task').count() == vorher + 2)
    page.locator('.task', has_text='Klicktest: Getränke bestellen').locator('[data-erledigt]').click()
    page.wait_for_timeout(700)
    oeffnen(page, '#/aufgaben?filter=erledigt')
    pruefe('Aufgabe abgehakt', page.locator('.task.done', has_text='Klicktest: Getränke bestellen').count() == 1)

    # Pflichtfeld: leere Aufgabe wird nicht gespeichert; ohne Eingabe schließt Abbrechen ohne Rückfrage
    page.click('[data-action=neu]')
    page.click('.modal-foot .btn-primary')
    page.wait_for_timeout(300)
    pruefe('Pflichtfeld hält den Dialog offen', page.locator('.modal').count() == 1)
    page.click('.modal-foot .btn-ghost')
    page.wait_for_timeout(200)
    pruefe('Ohne Eingabe: Abbrechen schließt sofort', page.locator('.modal').count() == 0)
    # Mit Eingabe: Hintergrund, Esc und Abbrechen fragen nach – nichts geht aus Versehen verloren (V15)
    page.click('[data-action=neu]')
    page.locator('.modal .af-zeile [name=titel]').first.fill('Nicht verlieren')
    page.keyboard.press('Escape')
    page.wait_for_timeout(200)
    pruefe('Mit Eingabe: Esc fragt nach', page.locator('.modal').count() == 2 and 'verwerfen' in page.locator('.modal').last.inner_text())
    page.locator('.modal-backdrop').last.locator('.modal-foot .btn-ghost').click()
    page.wait_for_timeout(200)
    pruefe('„Weiter bearbeiten“: Eingabe ist noch da', page.locator('.modal').count() == 1 and page.input_value('.modal .af-zeile [name=titel]') == 'Nicht verlieren')
    verwerfen(page)

    # Neue Sitzung samt Tagesordnung in einem Fenster (V15)
    oeffnen(page, '#/sitzungen')
    page.click('[data-action=neu]')
    page.wait_for_function("() => document.activeElement?.closest('.modal')")  # erst nach dem eigenen Fokus des Fensters tippen
    pruefe('Neue Sitzung: Datum, Uhrzeit und Ort vorgeschlagen', page.input_value('.modal input[name=datum]') > date.today().isoformat()
           and page.input_value('.modal input[name=zeit]') != '' and page.input_value('.modal input[name=ort]') != '')
    page.fill('.modal textarea[name=tops]', 'Klicktest: Kassenbericht (15)')
    page.click('.modal [data-einfuegen=standard]')
    tops_text = page.input_value('.modal textarea[name=tops]').split('\n')
    pruefe('Standardpunkte: vorn die allgemeinen, Verschiedenes am Ende', len(tops_text) == 5 and tops_text[3] == 'Klicktest: Kassenbericht (15)' and tops_text[-1] == 'Verschiedenes', str(tops_text))
    if page.locator('.modal [data-einfuegen=offen]').count():
        page.click('.modal [data-einfuegen=offen]')
        tops_text = page.input_value('.modal textarea[name=tops]').split('\n')
        pruefe('Offene Punkte der letzten Sitzung vor Verschiedenes', len(tops_text) > 5 and tops_text[-1] == 'Verschiedenes', str(tops_text))
    page.fill('.modal input[name=datum]', (date.today() + timedelta(days=20)).isoformat())
    page.click('.modal-foot .btn-primary')
    page.wait_for_url('**#/sitzung/*', timeout=8000)
    page.wait_for_selector('.view .top')
    titel_neu = page.evaluate("() => [...document.querySelectorAll('.top h3')].map((h) => h.lastChild.textContent.trim())")
    pruefe('Sitzung samt Tagesordnung angelegt', 'Vorstandssitzung' in page.inner_text('.view .hero-box h1') and len(titel_neu) == len(tops_text)
           and 'Klicktest: Kassenbericht' in titel_neu and '15 Min.' in page.locator('.top', has_text='Klicktest: Kassenbericht').inner_text(), str(titel_neu))

    # Protokoll-Dokument (V16): Die neue Sitzung hat gleich ihren Abschnitt – in der Demo als Vorschau
    pruefe('Neue Sitzung: Abschnitt im Protokoll-Dokument', page.locator('.view [data-action=dok-vorschau]').count() == 1)
    abschnitt = dok_vorschau(page)
    pruefe('Protokoll-Dokument: neuer Abschnitt mit Tagesordnung und Platz für Notizen', 'Klicktest: Kassenbericht (15 Min.)' in abschnitt
           and 'Notizen' in abschnitt and 'Anwesend: –' in abschnitt, abschnitt[:400])
    termin_text = page.evaluate("""(id) => {
      const s = window.fbApp.nachbau.daten.tabellen['demo-vorstand-daten'].Sitzungen.find((z) => z[0] === id);
      const kal = window.fbApp.nachbau.daten.kalender['vorstand@demo'].items;
      return kal.find((e) => s && s.includes(e.id))?.description || '';
    }""", page.url.split('#/sitzung/')[1])
    pruefe('Kalendertermin: Tagesordnung, Weg zur Sitzung und ins Protokoll-Dokument', 'Klicktest: Kassenbericht (15 Min.)' in termin_text
           and 'Sitzung und Punkte einreichen: ' in termin_text and 'Notizen im Protokoll-Dokument: ' in termin_text, termin_text)

    # Punkt einreichen ohne Dialog (V15): tippen, Enter – und gleich den nächsten
    oeffnen(page, '#/sitzung/s3')
    tops = page.locator('.top').count()
    page.fill('[data-punkt] input', 'Klicktest: Getränkelager (10)')
    page.press('[data-punkt] input', 'Enter')
    page.wait_for_function(f"() => document.querySelectorAll('.top').length === {tops + 1}", timeout=8000)
    page.wait_for_timeout(300)
    pruefe('Punkt eingereicht, Feld bleibt bereit', page.evaluate("() => document.activeElement?.name") == 'punkt'
           and '10 Min.' in page.locator('.top', has_text='Klicktest: Getränkelager').inner_text())
    page.wait_for_function("""() => (window.fbApp.nachbau.daten.kalender['vorstand@demo'].items.find((e) => e.id === 'ev-s3')?.description || '')
      .includes('Klicktest: Getränkelager (10 Min.)')""", timeout=8000)
    pruefe('Eingereichter Punkt steht auch im Kalendertermin', True)

    # Protokoll in einem Fenster (V15): Anwesenheit, Ergebnis, Beschluss, Aufgabe, weiterer Punkt – Notizen im Dokument (V16)
    page.locator('.top').first.locator('[data-fokus=ergebnis]').click()
    page.wait_for_selector('.modal .pf')
    page.wait_for_timeout(150)
    pruefe('Protokoll-Fenster: Fokus gleich im Ergebnis des Punkts', page.evaluate("() => document.activeElement?.dataset?.f") == 'ergebnis'
           and page.evaluate("() => !!document.activeElement.closest('[data-t=\"0\"]')"))
    pruefe('Protokoll-Fenster: keine Notizen je Punkt, dafür der Weg ins Protokoll-Dokument', page.locator('.modal [data-f=notizen]').count() == 0
           and page.locator('.modal [data-bereich=notizen] [data-action=dok-vorschau]').count() == 1)
    page.keyboard.type('Ergebnis aus dem Klicktest')
    t0 = page.locator('.modal [data-t="0"]')
    t0.locator('[data-b="0"] [data-f=text]').fill('Klicktest-Beschluss')
    t0.locator('[data-b="0"] [data-f=ja]').fill('5')
    t0.locator('[data-b="0"] [data-f=nein]').fill('1')
    pruefe('Beschluss: Ergebnis aus den Stimmen, nächste leere Zeile da', t0.locator('[data-b="0"] [data-f=angenommen]').input_value() == 'ja'
           and t0.locator('[data-b]').count() == 2)
    t0.locator('[data-a="0"] [data-f=titel]').fill('Klicktest-Aufgabe aus dem Protokoll')
    t0.locator('[data-a="0"] [data-f=faellig]').fill(morgen)
    page.locator('.modal [data-anwesend]').nth(0).click()
    page.locator('.modal [data-anwesend]').nth(1).click()
    page.locator('.modal .pf-top.leer > .pf-titel [data-f=titel]').fill('Klicktest: spontaner Punkt')
    dialog_speichern(page)
    erster_text = page.locator('.top').first.inner_text()
    pruefe('Protokoll gespeichert: Ergebnis, Beschluss, Aufgabe', all(x in erster_text for x in
           ['Ergebnis aus dem Klicktest', 'Klicktest-Beschluss', '5 ja · 1 nein', 'Klicktest-Aufgabe aus dem Protokoll']), erster_text[:400])
    pruefe('Protokoll gespeichert: weiterer Punkt und Anwesenheit', page.locator('.top', has_text='Klicktest: spontaner Punkt').count() == 1
           and '2 Personen' in page.inner_text('.view .card.stack'))
    abschnitt = dok_vorschau(page)
    pruefe('Protokoll-Dokument: Anwesende, Ergebnis, Beschluss und Aufgabe eingetragen', 'Anwesend: –' not in abschnitt and all(x in abschnitt for x in [
        'Ergebnis: Ergebnis aus dem Klicktest', 'Beschluss: Klicktest-Beschluss (angenommen; 5 ja, 1 nein, 0 Enthaltungen)',
        'Aufgabe: Klicktest-Aufgabe aus dem Protokoll']), abschnitt[-600:])
    pruefe('Protokoll-Dokument: eingereichter und weiterer Punkt in der Tagesordnung', 'Klicktest: Getränkelager (10 Min.)' in abschnitt
           and 'Klicktest: spontaner Punkt' in abschnitt, abschnitt[:600])

    # Entwurf: Fenster ohne Speichern schließen – beim nächsten Öffnen ist alles wieder da
    page.click('[data-action=protokoll]')
    page.wait_for_selector('.modal .pf')
    page.locator('.modal [data-t="1"] [data-f=ergebnis]').fill('Entwurf aus dem Klicktest')
    page.keyboard.press('Escape')  # wie „Später“: schließt und behält den Entwurf
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=8000)
    page.click('[data-action=protokoll]')
    page.wait_for_selector('.modal .pf')
    pruefe('Entwurf wiederhergestellt', page.input_value('.modal [data-t="1"] [data-f=ergebnis]') == 'Entwurf aus dem Klicktest'
           and 'Entwurf wiederhergestellt' in page.inner_text('.modal [data-oben]'))
    page.click('.modal [data-action=entwurf-verwerfen]')
    page.locator('.modal-backdrop').last.locator('.modal-foot .btn-danger').click()
    page.wait_for_timeout(200)
    pruefe('Entwurf verworfen: wieder der gespeicherte Stand', page.locator('.modal').count() == 1
           and page.input_value('.modal [data-t="1"] [data-f=ergebnis]') == '' and page.locator('.modal [data-oben] .notice').count() == 0)
    page.locator('.modal-foot .btn-ghost', has_text='Später').click()
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=8000)
    titel = lambda: page.evaluate("() => [...document.querySelectorAll('.top h3')].map((h) => h.lastChild.textContent.trim())")
    vorher_titel = titel()
    page.locator('.top').last.locator('[data-hoch]').click()
    page.wait_for_timeout(900)
    nachher_titel = titel()
    pruefe('TOP nach oben verschoben', nachher_titel[-2] == vorher_titel[-1] and nachher_titel[-1] == vorher_titel[-2], f'{vorher_titel} → {nachher_titel}')
    page.click('[data-status="durchgeführt"]')
    page.wait_for_timeout(700)
    pruefe('Stand geändert', page.locator('[data-status="durchgeführt"][aria-pressed="true"]').count() == 1)

    # Protokoll
    oeffnen(page, '#/sitzung/s3/protokoll')
    text = page.inner_text('.protokoll')
    pruefe('Protokoll mit TOPs, Ergebnis, Beschluss, Aufgabe, weiterem Punkt und Weg zu den Notizen', 'TOP 1' in text and 'Ergebnis aus dem Klicktest' in text
           and 'Klicktest-Beschluss' in text and 'Klicktest-Aufgabe aus dem Protokoll' in text and 'spontaner Punkt' in text and 'im Protokoll-Dokument' in text)
    if bilder:
        page.screenshot(path=str(bilder / 'handy-protokoll-nach-klicktest.png'), full_page=True)

    # Beschlussbuch: alle Beschlüsse, Suche, Ergebnis-Filter, zurücksetzen, Weg zur Sitzung
    oeffnen(page, '#/sitzungen')
    page.click('.view a[href="#/beschluesse"]')
    page.wait_for_selector('.bb-eintrag', timeout=8000)
    pruefe('Beschlussbuch: alle Beschlüsse, auch der neue', page.inner_text('.bb-anzahl') == '4 Beschlüsse'
           and page.locator('.bb-eintrag', has_text='Klicktest-Beschluss').count() == 1, page.inner_text('.bb-anzahl'))
    page.fill('.bb-filter [name=suche]', 'klicktest')
    page.wait_for_timeout(150)
    pruefe('Beschlussbuch: Suche findet genau den Beschluss, mit Punkt und Weg zur Sitzung', page.locator('.bb-eintrag').count() == 1
           and page.locator('.bb-kopf').first.get_attribute('href') == '#/sitzung/s3' and 'TOP 1:' in page.inner_text('.bb-eintrag'))
    page.fill('.bb-filter [name=suche]', '')
    page.click('[data-ergebnis="abgelehnt"]')
    pruefe('Beschlussbuch: keine abgelehnten – Hinweis mit „Filter zurücksetzen“', page.locator('.bb-eintrag').count() == 0
           and page.locator('[data-action=zuruecksetzen]').count() == 1)
    page.click('[data-action=zuruecksetzen]')
    pruefe('Beschlussbuch: zurückgesetzt', page.locator('.bb-eintrag').count() == 4 and page.locator('[data-ergebnis=""][aria-pressed="true"]').count() == 1)
    if bilder:
        page.screenshot(path=str(bilder / 'handy-beschlussbuch.png'), full_page=True)

    # Sitzung aus der Zeit vor dem Protokoll-Dokument: Abschnitt mit einem Klick (V16)
    oeffnen(page, '#/sitzung/s4')
    page.click('.view [data-action=abschnitt-anlegen]')
    page.wait_for_selector('.view [data-action=dok-vorschau]', timeout=8000)
    abschnitt = dok_vorschau(page)
    pruefe('Abschnitt nachträglich angelegt: Überschrift und Tagesordnung', 'Mitgliederversammlung Hausbauverein' in abschnitt
           and '1. Jahresabschluss und Bericht der Kassenprüfer (30 Min.)' in abschnitt, abschnitt[:300])
    if bilder:
        page.click('.view [data-action=dok-vorschau]')
        page.wait_for_selector('.modal .dok-vorschau [data-hier]')
        page.wait_for_timeout(300)
        page.screenshot(path=str(bilder / 'handy-protokoll-dokument.png'))
        page.click('.modal-foot .btn-primary')
        page.wait_for_selector('.modal-backdrop', state='detached', timeout=8000)

    # Frist anlegen und erledigen, Termin eintragen
    oeffnen(page, '#/termine')
    page.click('[data-action=frist-neu]')
    page.fill('.modal input[name=titel]', 'Klicktest-Frist')
    page.fill('.modal input[name=faellig]', morgen)
    page.select_option('.modal select[name=wiederholung]', 'jährlich')
    dialog_speichern(page)
    zeile = page.locator('.frist', has_text='Klicktest-Frist')
    pruefe('Frist angelegt', zeile.count() == 1)
    zeile.locator('[data-erledigt-frist]').click()
    page.wait_for_timeout(900)
    pruefe('Wiederkehrende Frist rückt ein Jahr weiter', 'zuletzt erledigt' in page.locator('.frist', has_text='Klicktest-Frist').inner_text())
    page.click('[data-action=termin-neu]')
    page.fill('.modal input[name=titel]', 'Klicktest-Termin')
    page.fill('.modal input[name=datum]', morgen)
    page.fill('.modal input[name=von]', '18:00')
    page.fill('.modal input[name=bis]', '20:00')
    dialog_speichern(page)
    pruefe('Termin im Vorstandskalender', page.locator('[data-termin]', has_text='Klicktest-Termin').count() == 1)
    page.locator('[data-termin]', has_text='Klicktest-Termin').click()
    page.check('.modal input[name=ganztags]')
    dialog_speichern(page)
    pruefe('Termin auf ganztägig umgestellt', 'ganztägig' in page.locator('[data-termin]', has_text='Klicktest-Termin').inner_text())

    # Vermietungen: Zimmer anlegen, Mieterwechsel, Filter, Übernahme aus der bisherigen Liste (V12)
    oeffnen(page, '#/vermietungen')
    pruefe('Zimmer: Übersicht und Karten', page.locator('.zimmer-summe').count() == 1 and page.locator('.room').count() >= 8)
    page.click('[data-action=neu]')
    page.fill('.modal input[name=zimmer]', 'Klicktest-Zimmer')
    page.fill('.modal input[name=bewohntVon]', 'Klicktest-Mieter')
    page.fill('.modal input[name=miete]', '300')
    page.fill('.modal input[name=nebenkosten]', '50')
    page.fill('.modal input[name=internet]', '15')
    dialog_speichern(page)
    karte = page.locator('.room', has_text='Klicktest-Zimmer')
    pruefe('Zimmer angelegt, belegt, Warmmiete gerechnet', karte.count() == 1 and 'Klicktest-Mieter' in karte.inner_text() and '365,00' in karte.inner_text(),
           karte.inner_text() if karte.count() else '')
    page.click('[data-action=neu]')
    page.fill('.modal input[name=zimmer]', 'Zimmer 1')
    page.click('.modal-foot .btn-primary')
    page.wait_for_timeout(600)
    pruefe('Zimmer doppelt: abgelehnt, Dialog bleibt offen', page.locator('.modal').count() == 1)
    verwerfen(page)
    # Wer gleich nach dem Öffnen tippt, behält den Fokus – das Fenster holt ihn nicht ins erste Feld zurück
    page.click('[data-action=neu]')
    page.fill('.modal input[name=nebenkosten]', '50')
    page.wait_for_timeout(150)
    pruefe('Fenster: schnelles Tippen bleibt im Feld (kein Sprung ins erste Feld)',
           page.evaluate("() => document.activeElement?.name") == 'nebenkosten' and page.input_value('.modal input[name=zimmer]') == '')
    verwerfen(page)
    page.locator('.room', has_text='Zimmer 8').locator('[data-einzug]').click()
    page.click('.modal-foot .btn-primary')
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=8000)
    page.wait_for_timeout(700)
    z8 = page.locator('.room', has_text='Zimmer 8').inner_text()
    pruefe('Nachmieter zieht ein', 'Ole Brandt' in z8 and 'Nachmieter:' not in z8 and 'Niklas Alt' not in z8, z8)
    page.locator('.chips a', has_text='Ohne Nachmieter').click()
    page.wait_for_timeout(500)
    namen = page.locator('.room .room-name').all_inner_texts()
    pruefe('Filter „Ohne Nachmieter“', 'Zimmer 4' in namen and 'Zimmer 7' in namen and 'Zimmer 5' not in namen, str(namen))
    oeffnen(page, '#/vermietungen')
    page.click('[data-action=uebernehmen]')
    page.fill('.modal input[name=quelle]', 'demo-vorstand-daten')
    page.click('.modal-foot .btn-primary')
    page.locator('.toast.err', has_text='Tabelle der App selbst').wait_for(timeout=8000)
    pruefe('Übernahme: „Vorstand-Daten“ selbst wird mit klarem Hinweis abgelehnt', page.locator('.modal').count() == 1)
    page.fill('.modal input[name=quelle]', 'https://docs.google.com/spreadsheets/d/demo-zimmerliste/edit?usp=sharing')
    page.click('.modal-foot .btn-primary')
    page.wait_for_selector('.modal [data-vorschau] .notice', timeout=8000)
    vorschau = page.inner_text('.modal [data-vorschau]')
    pruefe('Übernahme: Vorschau mit neuen und vorhandenen Zimmern', '4 Zimmer' in vorschau and '2 neu' in vorschau and 'ohne Jahr' in vorschau, vorschau[:300])
    pruefe('Übernahme: Fläche, die Google Tabellen als Datum gespeichert hat, wird zur Kommazahl – mit Hinweis',
           'Fläche stand in der Liste als Datum (19.06.) – übernommen als 19,6 m²' in vorschau, vorschau[:600])
    dialog_speichern(page)
    pruefe('Übernahme: neue Zimmer angelegt', page.locator('.room', has_text='Zimmer 9').count() == 1 and page.locator('.room', has_text='Zimmer 10').count() == 1)
    pruefe('Übernahme: Karte zeigt die Fläche als Kommazahl', '19,6 m²' in page.locator('.room', has_text='Zimmer 9').inner_text())
    page.click('[data-action=uebernehmen]')
    page.click('.modal-foot .btn-primary')
    page.wait_for_selector('.modal [data-vorschau] .notice', timeout=8000)
    pruefe('Übernahme zweimal: nichts Neues', 'gibt es schon' in page.inner_text('.modal [data-vorschau]'))
    dialog_speichern(page)
    pruefe('Übernahme zweimal: keine doppelten Zimmer', page.locator('.room', has_text='Zimmer 9').count() == 1)
    # Fläche, die bei einer früheren Übernahme als Datum in „Vorstand-Daten“ gelandet ist (Seriennummer): Die Karte zeigt
    # schon die Kommazahl, „Korrigieren“ trägt sie mit einem Klick in die Tabelle ein (mit Verlauf, durch den Wächter)
    page.evaluate("""() => {
      const t = window.fbApp.nachbau.daten.tabellen['demo-vorstand-daten'].Zimmer;
      t.find((r) => r[t[0].indexOf('zimmer')] === 'Zimmer 2')[t[0].indexOf('flaeche')] = '46154';
    }""")
    oeffnen(page, '#/vermietungen?filter=alle')  # andere Adresse als eben – sonst lädt die Seite nicht neu
    page.wait_for_selector('[data-action=flaechen]', timeout=8000)
    karte = page.locator('.room', has_text='Zimmer 2').inner_text()
    pruefe('Fläche als Datum: Hinweis, Karte zeigt schon 12,5 m²', '12,5 m²' in karte and '46154' not in page.inner_text('[data-inhalt]'), karte)
    page.click('[data-action=flaechen]')
    page.wait_for_selector('[data-action=flaechen]', state='detached', timeout=8000)
    pruefe('Fläche korrigiert: in der Tabelle steht 12,5, Hinweis weg',
           page.evaluate("""() => {
             const t = window.fbApp.nachbau.daten.tabellen['demo-vorstand-daten'].Zimmer;
             return t.find((r) => r[t[0].indexOf('zimmer')] === 'Zimmer 2')[t[0].indexOf('flaeche')];
           }""") == '12,5' and '12,5 m²' in page.locator('.room', has_text='Zimmer 2').inner_text())

    # Einrichtung im Demo-Modus prüfen
    oeffnen(page, '#/einrichtung')
    page.click('[data-action=pruefen]')
    page.wait_for_selector('[data-ergebnis] .notice', timeout=8000)
    pruefe('Einrichtung: alles bereit', page.locator('[data-ergebnis] .notice-green').count() == 1, page.inner_text('[data-ergebnis]')[:300])
    pruefe('Einrichtung: Protokoll-Dokument geprüft', page.locator('[data-ergebnis] li.res-ok', has_text='Protokoll-Dokument').count() == 1)
    page.click('[data-action=dok-anlegen]')
    page.click('.modal-foot .btn-primary')
    page.wait_for_selector('[data-neu-dok] .notice-green', timeout=8000)
    pruefe('Einrichtung: Protokoll-Dokument neu angelegt, ID eingetragen', page.input_value('input[name=protokollDoc]').startswith('dok'))

    # Ältere „Vorstand-Daten“ ohne „Zimmer“ und „Kontoauszuege“ (V25), dazu „Verlauf“ versehentlich gelöscht (V13): App
    # läuft weiter, Hinweis, die Einrichtung ergänzt alle drei, danach lässt sich wieder speichern
    page.evaluate("""() => {
      const t = window.fbApp.nachbau.daten.tabellen['demo-vorstand-daten'];
      delete t.Zimmer;
      delete t.Verlauf;
      delete window.fbApp.nachbau.daten.tabellen['demo-vorstand-finanzen'].Kontoauszuege;
    }""")
    oeffnen(page, '#/')
    page.wait_for_selector('[data-hinweis] .notice', timeout=8000)
    hinweis = page.inner_text('[data-hinweis]')
    pruefe('Blätter fehlen: Cockpit läuft weiter, Hinweis nennt beide', '„Zimmer“' in hinweis and '„Verlauf“' in hinweis and page.locator('.kpi').count() >= 5, hinweis)
    oeffnen(page, '#/vermietungen')
    pruefe('Blatt fehlt: Vermietungen zeigt den Hinweis', 'fehlt das Blatt' in page.inner_text('[data-inhalt]'))
    oeffnen(page, '#/finanzen')
    pruefe('Blatt „Kontoauszuege“ fehlt: Finanzen mit Hinweis statt Knopf, Karten trotzdem da', '„Kontoauszuege“' in page.inner_text('[data-inhalt]')
           and page.locator('.datei-knopf').count() == 0 and page.locator('[data-kasse]').count() == 2)
    oeffnen(page, '#/einrichtung')
    page.click('[data-action=pruefen]')
    page.wait_for_selector('[data-action=tabelle-ergaenzen]', timeout=8000)
    pruefe('Einrichtung: fehlende Blätter erkannt', all(f'Blatt „{b}“ fehlt' in page.inner_text('[data-ergebnis]') for b in ('Zimmer', 'Verlauf', 'Kontoauszuege')))
    pruefe('… je Tabelle ein Knopf', page.locator('[data-action=tabelle-ergaenzen]').count() == 2)
    page.click('[data-action=tabelle-ergaenzen][data-name=Vorstand-Daten]')
    page.click('.modal-foot .btn-primary')
    page.wait_for_function("() => document.querySelectorAll('[data-action=tabelle-ergaenzen]').length === 1", timeout=8000)
    page.click('[data-action=tabelle-ergaenzen][data-name=Vorstand-Finanzen]')
    page.click('.modal-foot .btn-primary')
    page.wait_for_selector('[data-ergebnis] .notice-green', timeout=8000)
    pruefe('Einrichtung: Blatt ergänzt, alles bereit', page.locator('[data-action=tabelle-ergaenzen]').count() == 0)
    oeffnen(page, '#/finanzen')
    pruefe('Nach dem Ergänzen: „Kontoauszug einlesen“ bei AHV und HBV', page.locator('.datei-knopf').count() == 2 and '„Kontoauszuege“' not in page.inner_text('[data-inhalt]'))
    oeffnen(page, '#/vermietungen')
    pruefe('Nach dem Ergänzen: Übernahme möglich', page.locator('[data-action=uebernehmen]').count() >= 1 and 'fehlt das Blatt' not in page.inner_text('[data-inhalt]'))
    page.locator('[data-action=uebernehmen]').first.click()
    page.click('.modal-foot .btn-primary')
    page.wait_for_selector('.modal [data-vorschau] .notice', timeout=8000)
    dialog_speichern(page)
    pruefe('Nach dem Ergänzen: Speichern geht wieder (Zimmer übernommen, Verlauf geschrieben)',
           page.locator('.room').count() == 4 and page.evaluate("() => window.fbApp.nachbau.daten.tabellen['demo-vorstand-daten'].Verlauf.length") == 5)

    # Cockpit zeigt die neuen Daten; Punkt für die nächste Sitzung direkt dort einreichen (V15)
    oeffnen(page, '#/')
    pruefe('Cockpit zeigt Kennzahlen', page.locator('.kpi').count() >= 5)
    karte = lambda: page.inner_text('[data-sitzung] .card.event')
    import re as _re
    zahl_vorher = int(_re.search(r'(\d+) Punkte auf der Tagesordnung', karte()).group(1))
    page.fill('[data-sitzung] [data-punkt] input', 'Klicktest aus dem Cockpit')
    page.press('[data-sitzung] [data-punkt] input', 'Enter')
    page.wait_for_function(f"() => /{zahl_vorher + 1} Punkte auf der Tagesordnung/.test(document.querySelector('[data-sitzung] .card.event')?.textContent || '')", timeout=8000)
    pruefe('Cockpit: Punkt eingereicht', True)
    blockiert = page.evaluate('() => window.fbApp.nachbau.blockiert')
    pruefe('Wächter: keine einzige Anfrage blockiert', not blockiert, str(blockiert))
    pruefe('keine Konsolenfehler in den Abläufen', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()


def mitglieder_pruefen(browser, basis, bilder):
    """Mitglieder (V19): Suche über alle Felder, Antippen zeigt alle Angaben, Anschrift kopieren"""
    ctx, page, meldungen = neue_seite(browser, basis, 'handy')
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=basis.rstrip('/'))
    oeffnen(page, '#/mitglieder')
    page.fill('[data-suche]', '01532082220')  # Mobilnummer ohne Leerzeichen
    page.wait_for_timeout(200)
    treffer = page.locator('[data-treffer] .person-open')
    pruefe('Mitglieder: Suche findet auch die Mobilnummer ohne Leerzeichen', treffer.count() == 1, str(treffer.count()))
    zeile = page.locator('[data-treffer] .person-row').first.inner_text()
    pruefe('Mitglieder: Zeile nennt Kneipname, Status und Ort, aktiv und AH seit', 'v/o' in zeile and 'Alter Herr' in zeile and 'aktiv 19' in zeile and 'AH seit 19' in zeile, zeile)
    treffer.first.click()
    page.wait_for_selector('.modal .angaben', timeout=5000)
    text = page.locator('.modal').inner_text()
    for teil in ['v/o', 'Kontakt', 'Mobil', 'Telefon', 'E-Mail', 'Anschrift', 'Persönliches', 'Geburtstag', 'Jahre', 'Rezeption',
                 'im Bund', 'Aktiv', 'AH seit', 'Jahren Alter Herr', 'Beruf / Studium', 'Schriftwart']:
        pruefe(f'Mitglied: Fenster zeigt „{teil}“', teil.lower() in text.lower())  # Überschriften in Großbuchstaben
    pruefe('Mitglied: Geburtsdatum aus „Gebdatum“ (3/12/1956 wie in Google Tabellen) deutsch mit Alter, nicht unter „Weitere Angaben“',
           re.search(r'\d{2}\.\d{2}\.\d{4} · \d+ Jahre', text) is not None and 'gebdatum' not in text.lower(), text[:300])
    links = page.evaluate("() => [...document.querySelectorAll('.modal a')].map((a) => a.getAttribute('href'))")
    pruefe('Mitglied: Anrufen, E-Mail und Karte als Links', any(h.startswith('tel:') for h in links) and any(h.startswith('mailto:') for h in links)
           and any('maps' in h for h in links), str(links))
    page.click('.modal [data-action=anschrift-kopieren]')
    page.wait_for_timeout(300)
    kopiert = page.evaluate('() => navigator.clipboard.readText()')
    pruefe('Mitglied: Anschrift kopiert (Name, Straße, PLZ Ort)', len(kopiert.splitlines()) == 3 and kopiert.splitlines()[2][:5].isdigit(), repr(kopiert))
    if bilder:
        page.screenshot(path=str(bilder / 'handy-mitglied.png'))
    page.keyboard.press('Escape')
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=5000)
    # Anschrift aus „Strasse1“/„Strasse2“ wie im echten Verzeichnis: das Zimmer als eigene Zeile, nichts davon unter „Weitere Angaben“
    page.fill('[data-suche]', 'Zimmer')
    page.wait_for_timeout(200)
    page.locator('[data-treffer] .person-open').first.click()
    page.wait_for_selector('.modal .angaben', timeout=5000)
    anschrift = page.locator('.modal .angaben > div', has=page.locator('dt', has_text='Anschrift')).locator('dd').inner_text().splitlines()
    pruefe('Mitglied: Anschrift aus „Strasse1“ und „Strasse2“ – Straße, Zimmer, PLZ Ort; nicht unter „Weitere Angaben“',
           len(anschrift) == 3 and anschrift[1].startswith('Zimmer ') and anschrift[2][:5].isdigit() and 'strasse' not in page.locator('.modal').inner_text().lower(), str(anschrift))
    page.keyboard.press('Escape')
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=5000)
    page.fill('[data-suche]', '')
    page.wait_for_timeout(200)
    page.locator('.grid-2 .person-open').first.click()
    page.wait_for_selector('.modal .angaben', timeout=5000)
    pruefe('Mitglied: auch aus Geburtstagen und Jubiläen zu öffnen', 'Geburtstag' in page.locator('.modal').inner_text())
    page.keyboard.press('Escape')
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=5000)

    # Vorgefertigte Filter: Chips mit Zahlen, kombinierbar, in der Adresse, Kacheln wählen die Gruppe
    page.fill('[data-suche]', '')
    page.wait_for_timeout(150)
    anzahl = lambda: page.locator('[data-treffer] .person-open').count()
    alle = anzahl()
    # Verstorbene (Spalte „verstorben“ mit „x“ oder Status „verstorben“) erscheinen nirgends; die erste Kachel nennt ihre Zahl
    tote = page.evaluate("""async () => {
      const { erzeugeDemo } = await import('./js/backend/demo.js');
      const { verstorben } = await import('./js/vorstand/logik.js');
      return (await erzeugeDemo({}).backend.mitglieder()).filter(verstorben).map((p) => ({ id: p.id, telefon: p.telefon.replace(/\\D/g, '') }));
    }""")
    kachel = page.locator('[data-kpi-gruppe=""] [data-verstorbene]')
    pruefe('Verstorbene: Kachel „Im Verzeichnis“ nennt, wie viele ausgeblendet sind', len(tote) == 2 and kachel.count() == 1
           and kachel.inner_text() == 'ohne 2 Verstorbene' and page.locator('[data-kpi-gruppe=""] .kpi-wert').inner_text() == str(alle)
           and page.get_attribute('[data-kpi-gruppe=""]', 'aria-label') == f'Alle {alle} im Verzeichnis zeigen (ohne 2 Verstorbene)', str(tote))
    pruefe('Verstorbene: weder in der Liste noch bei Geburtstagen und Jubiläen', page.locator('[data-person]').count() > alle
           and all(page.locator(f'[data-person="{t["id"]}"]').count() == 0 for t in tote))
    for t in tote:
        page.fill('[data-suche]', t['telefon'])
        page.wait_for_timeout(150)
        pruefe('Verstorbene: die Suche findet sie nicht', len(t['telefon']) > 6 and anzahl() == 0
               and page.locator('[data-treffer]', has_text='Niemand gefunden').count() == 1, t['telefon'])
    page.fill('[data-suche]', '')
    page.wait_for_timeout(150)
    chip = lambda art, label: page.locator(f'[data-chip={art}]', has_text=label).first
    zahl_am_chip = lambda art, label: int(chip(art, label).locator('.count').inner_text())
    ah = zahl_am_chip('gruppe', 'Altherrenschaft')
    chip('gruppe', 'Altherrenschaft').click()
    page.wait_for_timeout(150)
    erste_zeile = lambda: page.locator('[data-treffer] .person-open').evaluate_all("els => els.map((e) => e.querySelector('.sub')?.textContent || '')")
    subs = erste_zeile()
    pruefe('Filter: Gruppe Altherrenschaft – Zahl am Chip stimmt, nur Alte Herren', anzahl() == ah and 0 < ah < alle
           and len(subs) == ah and all('Alter Herr' in t or 'AH' in t for t in subs), f'{anzahl()} / {ah}')
    pruefe('Filter: Abkürzung „AH“ zählt zur Altherrenschaft', any('AH' in t for t in subs))
    pruefe('Filter: steht in der Adresse', 'gruppe=Altherrenschaft' in page.evaluate('() => location.hash'))
    chip('gruppe', 'Aktivitas').click()
    page.wait_for_timeout(150)
    pruefe('Filter: Aktivitas zeigt die Status als Unterauswahl', page.locator('[data-chip=status]').count() >= 2)
    fuxe = zahl_am_chip('status', 'Fux')
    chip('status', 'Fux').click()
    page.wait_for_timeout(150)
    pruefe('Filter: nur Füxe', anzahl() == fuxe > 0 and all('Fux' in t for t in erste_zeile()))
    chip('gruppe', 'Alle').click()
    chip('auswahl', 'Geburtstag in 30 Tagen').click()
    page.wait_for_timeout(150)
    zeilen = page.locator('[data-treffer] .person-open').all_inner_texts()
    pruefe('Filter: Geburtstag in 30 Tagen – mit Datum und neuem Alter', zeilen and all('Geburtstag' in z and 'wird' in z for z in zeilen), str(zeilen[:2]))
    pruefe('Filter: keine Glückwünsche an Verstorbene', not any('verstorben' in z for z in zeilen))
    chip('auswahl', 'Geburtstag in 30 Tagen').click()  # noch einmal: aufheben
    chip('gruppe', 'Sonstige').click()
    page.wait_for_timeout(150)
    pruefe('Filter: „Sonstige“ zeigt die Status wie im Verzeichnis – ohne Verstorbene', page.locator('[data-chip=status]', has_text='Konkneipant').count() == 1
           and page.locator('[data-chip=status]', has_text='Spefux').count() == 1 and page.locator('[data-chip=status]', has_text='verstorben').count() == 0)
    chip('status', 'Konkneipant').click()
    page.wait_for_timeout(150)
    pruefe('Filter: nach einem Status ohne Gruppe filtern', anzahl() == 1 and 'Konkneipant' in page.locator('[data-treffer] .person-open').first.inner_text())
    hinweis = page.locator('.mitglieder-hinweis')
    pruefe('Filter: Hinweis an Admins nennt die Status ohne Gruppe', hinweis.count() == 1 and '„Konkneipant“' in hinweis.inner_text() and 'statusGruppen' in hinweis.inner_text())
    pruefe('Kachel „Sonstige“ nennt die Status', 'Konkneipant' in page.locator('[data-kpi-gruppe=_ohne]').inner_text())
    chip('gruppe', 'Alle').click()
    page.wait_for_timeout(150)
    chip('auswahl', 'Ohne Anschrift').click()
    page.wait_for_timeout(150)
    sichtbar = page.evaluate("""() => { const r = document.querySelector('[aria-label=Auswahl]'), c = r.querySelector('[aria-pressed=true]');
      const a = r.getBoundingClientRect(), b = c.getBoundingClientRect(); return b.left >= a.left - 1 && b.right <= a.right + 1; }""")
    pruefe('Filter: gewählter Chip rechts außen bleibt nach dem Antippen sichtbar', sichtbar)
    chip('auswahl', 'Ohne Anschrift').click()
    chip('auswahl', 'Ohne E-Mail').click()
    page.wait_for_timeout(150)
    ohne = anzahl()
    pruefe('Filter: Ohne E-Mail – ohne Mail-Knopf', ohne > 0 and page.locator('[data-treffer] a[href^="mailto:"]').count() == 0, str(ohne))
    page.reload()
    page.wait_for_selector('[data-treffer] .person-open', timeout=10000)
    pruefe('Filter: nach dem Neuladen noch gewählt', anzahl() == ohne and chip('auswahl', 'Ohne E-Mail').get_attribute('aria-pressed') == 'true')
    page.fill('[data-suche]', 'gibt es nicht xyz')
    page.wait_for_timeout(150)
    page.click('[data-treffer] [data-action=zuruecksetzen]')
    page.wait_for_timeout(150)
    pruefe('Filter: „Filter zurücksetzen“ zeigt wieder alle', anzahl() == alle and page.input_value('[data-suche]') == ''
           and 'auswahl=' not in page.evaluate('() => location.hash'))
    # Dekaden: Alter, aktiv, AH seit – aufklappen, wählen, kombinieren
    page.click('[data-dekaden=alter]')
    page.wait_for_timeout(150)
    pruefe('Dekaden: „Alter“ klappt die Dekaden auf', page.locator('[aria-label="Alter nach Dekaden"] [data-chip=alter]').count() >= 3)
    zwanziger = zahl_am_chip('alter', '20–29')
    chip('alter', '20–29').click()
    page.wait_for_timeout(150)
    pruefe('Dekaden: Alter 20–29 – Zahl am Chip stimmt', anzahl() == zwanziger > 0 and 'alter=20' in page.evaluate('() => location.hash'), str(anzahl()))
    page.click('[data-dekaden=ahseit]')
    page.wait_for_timeout(150)
    pruefe('Dekaden: immer nur eine Reihe offen, gewählte Dekade steht am Knopf',
           page.locator('[aria-label="Alter nach Dekaden"]').count() == 0 and page.locator('[aria-label="AH seit nach Dekaden"]').count() == 1
           and 'Alter: 20–29' in page.locator('[data-dekaden=alter]').inner_text())
    page.click('[data-treffer] [data-action=zuruecksetzen]')
    page.wait_for_timeout(150)
    page.click('[data-dekaden=ahseit]')
    page.wait_for_timeout(150)
    erste = page.locator('[aria-label="AH seit nach Dekaden"] [data-chip=ahseit]').first
    dekade, n_ah = erste.get_attribute('data-wert'), int(erste.locator('.count').inner_text())
    erste.click()
    page.wait_for_timeout(150)
    zeilen = page.locator('[data-treffer] .person-open').all_inner_texts()
    pruefe('Dekaden: AH seit – nur Alte Herren aus der Dekade', len(zeilen) == n_ah > 0 and all(f'AH seit {dekade[:3]}' in z for z in zeilen), str(zeilen[:2]))
    page.click('[data-treffer] [data-action=zuruecksetzen]')
    page.wait_for_timeout(150)
    pruefe('Dekaden: „Filter zurücksetzen“ klappt zu und hebt auf', anzahl() == alle and page.locator('[aria-label$="nach Dekaden"]').count() == 0)
    page.locator('[data-kpi-gruppe=Altherrenschaft]').click()
    page.wait_for_timeout(600)
    pruefe('Kachel „Altherrenschaft“ wählt die Gruppe und springt zur Liste', anzahl() == ah
           and chip('gruppe', 'Altherrenschaft').get_attribute('aria-pressed') == 'true'
           and page.evaluate("() => document.querySelector('[data-liste]').getBoundingClientRect().top < innerHeight / 2"))
    if bilder:
        page.screenshot(path=str(bilder / 'handy-mitglieder-filter.png'))
    pruefe('Mitglieder: keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()


def grafiken_pruefen(browser, basis, bilder):
    """Cockpit „Bund in Zahlen“ (V20): drei Grafiken, Zahlen wie in der Fachlogik, Antippen zeigt den Wert, Tabelle,
    ohne Verstorbene, kein Überstand – Handy, 375 px „Sehr groß“, dunkel, Computer"""
    ctx, page, meldungen = neue_seite(browser, basis, 'handy')
    page.wait_for_selector('[data-bund] .diagramm-bild', timeout=15000)
    karten = page.locator('[data-bund] figure.diagramm')
    pruefe('Grafiken: sechs Karten unter den bisherigen Inhalten (V20, V22)', karten.count() == 6
           and page.evaluate("() => [...document.querySelectorAll('[data-bund] [data-grafik]')].map((f) => f.dataset.grafik).join()") == 'nachwuchs,alter,keilbedarf,traeger,wohnorte,berufe'
           and page.evaluate("() => !!document.querySelector('[data-haus] .belegung-mini') && !!document.querySelector('[data-kpis] .kpi')"))
    soll = page.evaluate("""async () => {
      const { erzeugeDemo } = await import('./js/backend/demo.js');
      const { ohneVerstorbene } = await import('./js/vorstand/logik.js');
      const { bundInZahlen } = await import('./js/vorstand/bund.js');
      const { config } = await import('./js/config.js');
      const p = ohneVerstorbene(await erzeugeDemo({}).backend.mitglieder()).personen;
      const z = bundInZahlen(p, { statusGruppen: config.statusGruppen });
      const f = (x) => x.toLocaleString('de-DE', { maximumFractionDigits: 1 });
      return { n: f(z.nachwuchs.schnitt), alter: String(Math.round(z.alter.schnitt)), bedarf: f(z.bedarf.schnitt), bestand: p.length, jahre: z.nachwuchs.jahre.length };
    }""")
    kennzahl = lambda g: page.locator(f'[data-grafik={g}] .diagramm-kennzahl').inner_text()
    pruefe('Grafiken: Kennzahlen wie in der Fachlogik (Nachwuchs, Alter, Keilbedarf)', kennzahl('nachwuchs').startswith(f"Ø {soll['n']} ")
           and kennzahl('alter').startswith(f"Ø {soll['alter']} ") and kennzahl('keilbedarf').startswith(f"Ø {soll['bedarf']} "), f'{soll} / {kennzahl("nachwuchs")}')
    pruefe('Grafiken: Keilbedarf ohne Verstorbene (so viele wie auf der Mitglieder-Seite)', f"um die {soll['bestand']} im Verzeichnis" in page.locator('[data-grafik=keilbedarf] .diagramm-unter').inner_text())
    saeulen = lambda g: page.locator(f'[data-grafik={g}] .saeule-feld')
    pruefe('Grafiken: 15 Jahre Nachwuchs, das laufende blass; zehn Jahre Keilbedarf', saeulen('nachwuchs').count() == soll['jahre'] == 15
           and page.locator('[data-grafik=nachwuchs] .saeule.blass').count() == 1 and saeulen('keilbedarf').count() == 10)
    text = page.locator('[data-bund]').inner_text()
    pruefe('Grafiken: Bezugslinien und Marken mit Namen und Zahl', all(t in text for t in ['Bedarf ', 'Ø gekeilt ', 'Ø AH ', 'Lebenserwartung 78,8', 'Bleibt es dabei, sind es']), text[:200])
    titel = page.evaluate("() => [...document.querySelectorAll('[data-bund] figure.diagramm')].map((f) => [f.querySelector('.diagramm-titel-y')?.textContent, f.querySelector('.diagramm-titel-x')?.textContent])")
    pruefe('Grafiken: Achsen beschriftet', titel == [['Rezeptionen', 'Jahr der Rezeption'], ['Mitglieder', 'Alter in Jahren'], ['Rezeptionen nötig', 'Jahr'],
           ['Mitglieder', 'Jahr'], [None, None], [None, None]], str(titel))
    feld = saeulen('nachwuchs').nth(13)
    feld.scroll_into_view_if_needed()
    feld.tap()
    page.wait_for_timeout(150)
    tip = page.locator('[data-grafik=nachwuchs] .diagramm-tip')
    pruefe('Grafiken: Antippen zeigt den Wert der Säule', tip.is_visible() and re.match(r'^\d{4}: \d+ Rezeption(en)?$', tip.inner_text()) is not None, tip.inner_text())
    lage = page.evaluate("""() => { const t = document.querySelector('[data-grafik=nachwuchs] .diagramm-tip').getBoundingClientRect();
      const p = document.querySelector('[data-grafik=nachwuchs] .diagramm-plot').getBoundingClientRect(); return t.left >= p.left - 1 && t.right <= p.right + 1; }""")
    pruefe('Grafiken: der Wert bleibt in der Grafik', lage)
    if bilder:
        page.locator('[data-bund]').screenshot(path=str(bilder / 'handy-cockpit-grafiken.png'))
    feld.tap()
    page.wait_for_timeout(150)
    pruefe('Grafiken: noch einmal antippen blendet den Wert aus', not tip.is_visible())
    page.locator('[data-grafik=alter] .diagramm-zahlen summary').click()
    zeilen = page.locator('[data-grafik=alter] .diagramm-zahlen tbody tr')
    pruefe('Grafiken: „Zahlen“ zeigt die Tabelle (Jahrzehnte, Schnitte, Lebenserwartung)', zeilen.count() >= 6 and 'Lebenserwartung Männer' in zeilen.last.inner_text())
    pruefe('Grafiken: keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()
    # 375 px „Sehr groß“ und dunkel: nichts steht über, die Säulen haben ihre eigene dunkle Farbe
    for schrift, darstellung, name in [('sehr-gross', 'hell', 'klein-sehr-gross'), ('normal', 'dunkel', 'klein-dunkel')]:
        ctx = kontext(browser, locale='de-DE', timezone_id='Europe/Berlin', **GERAETE['klein'])
        ctx.add_init_script(f"localStorage.setItem('fbv.schrift', JSON.stringify('{schrift}')); localStorage.setItem('fbv.mode', JSON.stringify('demo'));"
                            f"localStorage.setItem('fbv.darstellung', JSON.stringify('{darstellung}'));")
        page = ctx.new_page()
        page.goto(basis + '?nosw#/')
        page.wait_for_selector('[data-bund] .diagramm-bild', timeout=15000)
        u = page.evaluate("""() => { const vw = document.documentElement.clientWidth;
          const bad = [...document.querySelectorAll('[data-bund] *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && (b.right > vw + 1 || b.left < -1); });
          return { breite: document.documentElement.scrollWidth, fenster: vw, beispiele: bad.slice(0, 3).map((e) => e.className) }; }""")
        pruefe(f'Grafiken bei 375 px ({name}): kein seitlicher Überstand', u['breite'] <= u['fenster'] + 1 and not u['beispiele'], str(u))
        if darstellung == 'dunkel':
            farbe = page.evaluate("() => getComputedStyle(document.querySelector('[data-bund] .saeule')).backgroundColor")
            pruefe('Grafiken dunkel: eigene Säulenfarbe', farbe == 'rgb(122, 168, 36)', farbe)
            farben = page.evaluate("""() => [getComputedStyle(document.querySelector('[data-grafik=traeger] .saeule.reihe-2')).backgroundColor,
              getComputedStyle(document.querySelector('[data-grafik=wohnorte] .balken-spur i.ein')).backgroundColor]""")
            pruefe('Grafiken dunkel: Aktive in der zweiten Farbe, Balken in der Säulenfarbe', farben == ['rgb(143, 108, 200)', 'rgb(122, 168, 36)'], str(farben))
        if bilder:
            page.locator('[data-bund]').screenshot(path=str(bilder / f'{name}-cockpit-grafiken.png'))
        ctx.close()
    # Computer: drei Karten nebeneinander
    ctx, page, meldungen = neue_seite(browser, basis, 'computer')
    page.wait_for_selector('[data-bund] .diagramm-bild', timeout=15000)
    oben = page.evaluate("() => [...document.querySelectorAll('[data-bund] figure.diagramm')].map((f) => Math.round(f.getBoundingClientRect().top))")
    pruefe('Grafiken am Computer: je drei Karten nebeneinander', len(oben) == 6 and len(set(oben[:3])) == 1 and len(set(oben[3:])) == 1 and oben[3] > oben[0], str(oben))
    page.locator('[data-grafik=keilbedarf] .saeule-feld').nth(2).hover()
    page.wait_for_timeout(150)
    pruefe('Grafiken am Computer: Zeigen mit der Maus nennt den Wert', re.match(r'^20\d\d: [\d,]+ nötig$', page.locator('[data-grafik=keilbedarf] .diagramm-tip').inner_text()) is not None)
    ctx.close()


def struktur_pruefen(browser, basis, bilder):
    """Mitgliederstruktur (V22): Alte Herren je Aktivem, Wohnorte und Berufe im Cockpit – Zahlen wie in der Fachlogik,
    Antippen, ein Tipp auf Region oder Berufsfeld zeigt die Mitglieder dort; Reihen „Region“ und „Beruf“ auf der Mitglieder-Seite"""
    ctx, page, meldungen = neue_seite(browser, basis, 'handy')
    page.wait_for_selector('[data-grafik=berufe] .balken-link', timeout=15000)
    soll = page.evaluate("""async () => {
      const { erzeugeDemo } = await import('./js/backend/demo.js');
      const { ohneVerstorbene } = await import('./js/vorstand/logik.js');
      const { bundInZahlen } = await import('./js/vorstand/bund.js');
      const { config } = await import('./js/config.js');
      const p = ohneVerstorbene(await erzeugeDemo({}).backend.mitglieder()).personen;
      const z = bundInZahlen(p, { statusGruppen: config.statusGruppen });
      const r = z.regionen.liste;
      const b = z.berufe.liste[0];
      return { je: z.traeger.heute.verhaeltnis.toLocaleString('de-DE', { maximumFractionDigits: 1 }), ah: z.traeger.heute.ah, aktive: z.traeger.heute.aktive,
        regionen: r.length, region: [r[0].id, r[0].label, r[0].anzahl], zweite: [r[1].id, r[1].label, r[1].anzahl],
        beruf: [b.id, b.label, b.anzahl], berufe: p.filter((x) => z.berufe.von.get(x) === b.id).map((x) => x.beruf).sort() };
    }""")
    kz = page.locator('[data-grafik=traeger] .diagramm-kennzahl').inner_text()
    pruefe('Struktur: Alte Herren je Aktivem wie in der Fachlogik', kz.startswith(f"{soll['je']} Alte Herren je Aktivem")
           and f"heute {soll['ah']} Alte Herren, {soll['aktive']} Aktive" in page.locator('[data-grafik=traeger] .diagramm-unter').inner_text(), f'{soll} / {kz}')
    pruefe('Struktur: heute und zehn Jahre, Alte Herren und Aktive nebeneinander mit Legende',
           page.locator('[data-grafik=traeger] .saeule-feld.gruppe').count() == 11
           and [t.strip() for t in page.locator('[data-grafik=traeger] .diagramm-legende span').all_inner_texts()] == ['Alte Herren', 'Aktive'])
    feld = page.locator('[data-grafik=traeger] .saeule-feld').nth(5)
    feld.scroll_into_view_if_needed()
    feld.tap()
    page.wait_for_timeout(150)
    zeilen = page.locator('[data-grafik=traeger] .diagramm-tip').inner_text().splitlines()
    pruefe('Struktur: Antippen zeigt Jahr, Alte Herren und Aktive und das Verhältnis', len(zeilen) == 3 and re.match(r'^20\d\d \(voraussichtlich\)$', zeilen[0]) is not None
           and zeilen[1].startswith('Alte Herren ') and zeilen[2].endswith(' je Aktivem'), str(zeilen))
    zeilen_w = page.locator('[data-grafik=wohnorte] .balken-zeile')
    erste = zeilen_w.first.inner_text()
    pruefe('Struktur: Wohnorte – größte Region zuerst, höchstens acht einzeln und der Rest zusammen',
           erste.startswith(soll['region'][1]) and erste.strip().endswith(str(soll['region'][2])) and zeilen_w.count() == min(9, soll['regionen'])
           and page.locator('[data-grafik=wohnorte] .balken-link').count() == min(8, soll['regionen']), erste)
    if bilder:
        page.locator('[data-grafik=wohnorte]').screenshot(path=str(bilder / 'handy-cockpit-wohnorte.png'))
    # Tipp auf die Region: Mitglieder dort, die Reihe „Region“ offen, gleich bei der Liste
    page.locator('[data-grafik=wohnorte] .balken-link').first.click()
    page.wait_for_selector('[data-treffer] .person-row', timeout=10000)
    page.wait_for_timeout(300)
    hash_ = page.evaluate('() => location.hash')
    knopf = page.locator('[data-merkmal=region]').inner_text()
    oben = page.evaluate("() => Math.round(document.querySelector('[data-liste]').getBoundingClientRect().top)")
    pruefe('Struktur: Tipp auf die Region zeigt ihre Mitglieder (Zahl wie im Cockpit, Reihe offen, bei der Liste)',
           hash_ == f"#/mitglieder?region={soll['region'][0]}" and page.locator('[data-treffer] .person-row').count() == soll['region'][2]
           and f"Region: {soll['region'][1]}" in knopf and page.locator('[aria-label="Regionen"] [data-chip=region]').count() == soll['regionen'] and -10 < oben < 200,
           f'{hash_} {knopf} {oben}')
    page.locator(f'[aria-label="Regionen"] [data-chip=region][data-wert="{soll["zweite"][0]}"]').click()
    page.wait_for_timeout(200)
    pruefe('Struktur: andere Region in der Reihe wählen', page.locator('[data-treffer] .person-row').count() == soll['zweite'][2]
           and f"region={soll['zweite'][0]}" in page.evaluate('() => location.hash'))
    page.click('[data-action=zuruecksetzen]')
    page.wait_for_timeout(200)
    pruefe('Struktur: „Filter zurücksetzen“ hebt die Region auf und klappt zu', page.locator('[data-merkmal=region]').inner_text().strip() == 'Region'
           and page.locator('[aria-label="Regionen"]').count() == 0 and 'region=' not in page.evaluate('() => location.hash'))
    # Tipp auf ein Berufsfeld: die Mitglieder mit ihrem Beruf unter dem Namen
    oeffnen(page, '#/')
    page.wait_for_selector('[data-grafik=berufe] .balken-link', timeout=10000)
    page.locator('[data-grafik=berufe] .balken-link').first.click()
    page.wait_for_selector('[data-treffer] .person-row', timeout=10000)
    page.wait_for_timeout(300)
    texte = page.locator('[data-treffer] .person-row').all_inner_texts()
    gezeigt = sorted(b for b in set(soll['berufe']) if any(b in t for t in texte))
    pruefe('Struktur: Tipp auf das Berufsfeld zeigt die Mitglieder mit ihrem Beruf', len(texte) == soll['beruf'][2]
           and f"beruf={soll['beruf'][0]}" in page.evaluate('() => location.hash') and gezeigt == sorted(set(soll['berufe']))
           and f"Beruf: {soll['beruf'][1]}" in page.locator('[data-merkmal=beruf]').inner_text(), f'{len(texte)} {gezeigt}')
    pruefe('Struktur: keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()
    # 375 px „Sehr groß“: Mitglieder mit offener Reihe „Region“ ohne Überstand
    ctx, page, meldungen = neue_seite(browser, basis, 'klein', schrift='sehr-gross')
    oeffnen(page, f"#/mitglieder?region={soll['region'][0]}&liste=1")
    page.wait_for_selector('[aria-label="Regionen"]', timeout=10000)
    u = ueberstand(page)
    pruefe('375 px „Sehr groß“: Mitglieder mit Region ohne Überstand', u['breite'] <= u['fenster'] + 1 and not u['beispiele'], str(u))
    if bilder:
        page.screenshot(path=str(bilder / 'klein-sehr-gross-mitglieder-region.png'))
    ctx.close()


def intro_pruefen(browser, basis, bilder):
    """Startbild (V23): Wappen nach der Größe des Bildschirms wie ein Film-Intro, einmal je Sitzung, geht nach der ersten Seite
    (frühestens nach dem Auftritt, spätestens nach 4 s), Antippen verkürzt, ruhig bei „Bewegung reduzieren“, Browser-Leiste
    währenddessen dunkel, ohne seitlichen Überstand"""
    def oeffne(geraet, schrift='normal', darstellung='hell', **optionen):
        ctx = browser.new_context(locale='de-DE', timezone_id='Europe/Berlin', **GERAETE[geraet], **optionen)
        ctx.add_init_script(f"localStorage.setItem('fbv.schrift', JSON.stringify('{schrift}')); localStorage.setItem('fbv.mode', JSON.stringify('demo'));"
                            f"localStorage.setItem('fbv.darstellung', JSON.stringify('{darstellung}'));")
        page = ctx.new_page()
        meldungen = []
        page.on('console', lambda m: meldungen.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: meldungen.append(str(e)))
        t0 = time.monotonic()
        page.goto(basis + '?nosw#/', wait_until='domcontentloaded')
        return ctx, page, meldungen, t0
    leiste = "() => document.querySelector('meta[name=theme-color]').getAttribute('content')"
    soll = "() => Math.round(Math.min(innerWidth * .64, innerHeight * .44, 30 * parseFloat(getComputedStyle(document.documentElement).fontSize)))"
    weg = "() => !document.getElementById('intro')"

    # Handy: ganzer Ablauf
    ctx, page, meldungen, t0 = oeffne('handy')
    pruefe('Startbild: läuft beim ersten Öffnen, Browser-Leiste dunkel', page.evaluate("() => document.documentElement.classList.contains('intro-an')")
           and page.evaluate(leiste) == '#0b0b0b', page.evaluate(leiste))
    page.wait_for_selector('#intro.laeuft', timeout=5000)
    groesse = [page.evaluate("() => document.querySelector('.intro-wappen').offsetWidth"), page.evaluate(soll)]
    pruefe('Startbild: Wappen nach der Größe des Bildschirms (Handy)', abs(groesse[0] - groesse[1]) <= 2, str(groesse))
    if bilder:
        page.wait_for_timeout(800)
        page.screenshot(path=str(bilder / 'handy-startbild.png'))
    page.wait_for_function(weg, timeout=8000)
    dauer = time.monotonic() - t0
    pruefe('Startbild: geht nach der ersten Seite – frühestens nach dem Auftritt, spätestens nach gut 4 s', 1.5 <= dauer <= 6
           and page.locator('.main .view').count() == 1, f'{dauer:.2f} s')
    pruefe('Startbild: danach Browser-Leiste wieder in der Farbe der Darstellung, Seite scrollt', page.evaluate(leiste) == '#f3f3f3'
           and not page.evaluate("() => document.documentElement.classList.contains('intro-an')"), page.evaluate(leiste))
    page.reload(wait_until='domcontentloaded')
    pruefe('Startbild: nur einmal je Sitzung – Neu laden zeigt es nicht', page.evaluate(
        "() => !document.documentElement.classList.contains('intro-an') && getComputedStyle(document.getElementById('intro')).display === 'none'"))
    page.wait_for_selector('.main .view', timeout=10000)
    pruefe('Startbild: keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()

    # Antippen verkürzt
    ctx, page, meldungen, t0 = oeffne('handy')
    page.wait_for_selector('#intro.laeuft', timeout=5000)
    page.wait_for_selector('.main .view', state='attached', timeout=10000)
    t1 = time.monotonic()
    page.touchscreen.tap(195, 420)
    page.wait_for_selector('#intro.weg', state='attached', timeout=3000)
    pruefe('Startbild: Antippen verkürzt (geht gleich)', time.monotonic() - t1 < 1.2, f'{time.monotonic() - t1:.2f} s')
    ctx.close()

    # Computer, dunkel: Größe nach der Höhe, danach dunkle Leiste
    ctx, page, meldungen, t0 = oeffne('computer', darstellung='dunkel')
    page.wait_for_selector('#intro.laeuft', timeout=5000)
    groesse = [page.evaluate("() => document.querySelector('.intro-wappen').offsetWidth"), page.evaluate(soll)]
    pruefe('Startbild: Wappen nach der Größe des Bildschirms (Computer, nach der Höhe)', abs(groesse[0] - groesse[1]) <= 2 and groesse[0] < 500, str(groesse))
    page.wait_for_function(weg, timeout=8000)
    pruefe('Startbild: danach dunkle Browser-Leiste in dunkler Darstellung', page.evaluate(leiste) == '#141414', page.evaluate(leiste))
    ctx.close()

    # 375 px „Sehr groß“: Größe, kein Überstand – auch beim Flug hinein
    ctx, page, meldungen, t0 = oeffne('klein', schrift='sehr-gross')
    page.wait_for_selector('#intro.laeuft', timeout=5000)
    groesse = [page.evaluate("() => document.querySelector('.intro-wappen').offsetWidth"), page.evaluate(soll)]
    breiten = [page.evaluate('() => [document.documentElement.scrollWidth, innerWidth]')]
    page.wait_for_selector('#intro.weg', state='attached', timeout=8000)
    page.wait_for_timeout(350)
    breiten.append(page.evaluate('() => [document.documentElement.scrollWidth, innerWidth]'))
    pruefe('Startbild bei 375 px „Sehr groß“: Wappen passt, kein seitlicher Überstand', abs(groesse[0] - groesse[1]) <= 2 and groesse[0] <= 375
           and all(b[0] <= b[1] for b in breiten), f'{groesse} {breiten}')
    ctx.close()

    # „Bewegung reduzieren“: nur ein- und ausblenden, ohne Mindestzeit
    ctx, page, meldungen, t0 = oeffne('handy', reduced_motion='reduce')
    page.wait_for_selector('#intro.laeuft', timeout=5000)
    name = page.evaluate("() => getComputedStyle(document.querySelector('.intro-wappen')).animationName")
    page.wait_for_function(weg, timeout=8000)
    dauer = time.monotonic() - t0
    # nur ein- und ausblenden – nie der Auftritt aus der Tiefe oder der Flug hinein (die App ist oft so schnell, dass es schon ausblendet)
    pruefe('Startbild bei „Bewegung reduzieren“: nur ein- und ausblenden, geht ohne Mindestzeit', name in ('intro-ein', 'intro-aus') and dauer < 3.5, f'{name} {dauer:.2f} s')
    ctx.close()


def finanzen_pruefen(browser, basis, bilder):
    """Finanzen (V21): HBV aus den Jahresabrechnungen (Blatt „Jahre“), Verlauf der Jahre als Säulen mit zwei Reihen,
    Zahlen wie in der Fachlogik, Antippen, Tabelle, Kachel im Cockpit; 375 px „Sehr groß“ und dunkel ohne Überstand"""
    ctx, page, meldungen = neue_seite(browser, basis, 'handy')
    vorjahr = page.evaluate('() => new Date().getFullYear() - 1')
    # der jüngste Kontoauszug des HBV in den Demo-Daten (V25)
    bis = page.evaluate(f"() => {{ const t = {AUSZUEGE}; return t.at(-1)[t[0].indexOf('bis')]; }}")
    bis_text = '.'.join(reversed(bis.split('-')))
    kachel = page.locator('.kpi', has_text='Kasse HBV')
    page.wait_for_selector('.kpi >> text=Kasse HBV', timeout=10000)
    pruefe('Finanzen: Kachel „Kasse HBV“ im Cockpit mit dem Stand des jüngsten Kontoauszugs', f'Stand {bis_text} · Kontoauszug' in kachel.inner_text(), kachel.inner_text())
    oeffnen(page, '#/finanzen')
    page.wait_for_selector('[data-verlauf] .diagramm-bild', timeout=10000)
    hbv = page.locator('[data-kasse=HBV]').inner_text()
    pruefe('Finanzen: HBV aus dem Kontoauszug – Stand, Konto, Summen ab 1. Januar, Darlehen vom 31.12.', f'Stand {bis_text} · Kontoauszug · Konto …9172' in hbv
           and 'Kontostand' in hbv and f'EINNAHMEN {bis[:4]}' in hbv.upper() and f'DARLEHEN 31.12.{vorjahr}' in hbv.upper() and 'Jahresabrechnung' not in hbv, hbv)
    pruefe('Finanzen: AHV aus dem Kassenbuch – mit offenen Beiträgen', 'OFFENE BEITRÄGE' in page.locator('[data-kasse=AHV]').inner_text().upper())
    # ohne Kontoauszüge: der HBV aus der Jahresabrechnung (V21)
    page.evaluate(f'() => {{ {AUSZUEGE}.length = 1; }}')
    oeffnen(page, f'#/finanzen?jahr={vorjahr}')  # andere Adresse als eben – sonst lädt die Seite nicht neu
    page.wait_for_selector('[data-kasse=HBV][data-quelle=jahresabschluss]', timeout=10000)
    hbv = page.locator('[data-kasse=HBV]').inner_text()
    pruefe('Finanzen: HBV ohne Kontoauszüge aus der Jahresabrechnung – Stand 31.12., Guthaben, Ergebnis, Darlehen', 'Jahresabrechnung' in hbv and 'Guthaben am Jahresende' in hbv
           and f'EINNAHMEN {vorjahr}' in hbv.upper() and 'DARLEHEN' in hbv.upper() and 'KASSENBUCH' not in hbv.upper(), hbv)
    figuren = page.evaluate("() => [...document.querySelectorAll('[data-verlauf] [data-grafik]')].map((f) => f.dataset.grafik).join()")
    pruefe('Verlauf: je Verband Einnahmen/Ausgaben und Guthaben (HBV mit Darlehen)', figuren == 'ahv-ergebnis,ahv-vermoegen,hbv-ergebnis,hbv-vermoegen', figuren)
    legende = lambda g: page.locator(f'[data-grafik={g}] .diagramm-legende').inner_text().split()
    pruefe('Verlauf: zwei Reihen mit Legende, je Jahr nebeneinander', legende('hbv-ergebnis') == ['Einnahmen', 'Ausgaben'] and legende('hbv-vermoegen') == ['Guthaben', 'Darlehen']
           and page.locator('[data-grafik=hbv-vermoegen] .saeule-feld.gruppe').count() == 3 and page.locator('[data-grafik=ahv-vermoegen] .diagramm-legende').count() == 0)
    soll = page.evaluate("""async () => {
      const { erzeugeDemo } = await import('./js/backend/demo.js');
      const { verlaufVon } = await import('./js/vorstand/finanzen.js');
      const { euro } = await import('./js/vorstand/logik.js');
      const f = await erzeugeDemo({}).backend.finanzen();
      const h = verlaufVon(f, 'HBV').at(-1);
      const a = verlaufVon(f, 'AHV').filter((z) => !z.laufend).at(-1);
      return { saldo: euro(h.saldo, { rund: true }), ergebnis: euro(a.ergebnis, { rund: true }) };
    }""")
    kz = lambda g: page.locator(f'[data-grafik={g}] .diagramm-kennzahl').inner_text()
    pruefe('Verlauf: Kennzahlen wie in der Fachlogik (Saldo HBV, Ergebnis AHV)', kz('hbv-vermoegen').startswith(soll['saldo']) and kz('ahv-ergebnis').startswith(soll['ergebnis']), f"{soll} / {kz('hbv-vermoegen')}")
    pruefe('Verlauf: AHV-Guthaben aus dem Kassenbuch zurückgerechnet, laufendes Jahr blass', 'zurückgerechnet' in page.locator('[data-grafik=ahv-vermoegen] .diagramm-fuss').inner_text()
           and page.locator('[data-grafik=ahv-ergebnis] .saeule.blass').count() == 2)
    feld = page.locator('[data-grafik=hbv-vermoegen] .saeule-feld').nth(1)
    feld.scroll_into_view_if_needed()
    feld.tap()
    page.wait_for_timeout(150)
    tip = page.locator('[data-grafik=hbv-vermoegen] .diagramm-tip')
    zeilen = tip.inner_text().splitlines()
    lage = page.evaluate("""() => { const t = document.querySelector('[data-grafik=hbv-vermoegen] .diagramm-tip').getBoundingClientRect();
      const p = document.querySelector('[data-grafik=hbv-vermoegen] .diagramm-plot').getBoundingClientRect(); return t.left >= p.left - 1 && t.right <= p.right + 1; }""")
    pruefe('Verlauf: Antippen zeigt Stichtag, Guthaben und Darlehen untereinander – in der Grafik', len(zeilen) == 3 and zeilen[0] == f'31.12.{vorjahr - 1}'
           and zeilen[1].startswith('Guthaben') and zeilen[2].startswith('Darlehen') and lage, str(zeilen))
    if bilder:
        page.locator('[data-verlauf]').screenshot(path=str(bilder / 'handy-finanzen-verlauf.png'))
    page.locator('[data-grafik=hbv-vermoegen] .diagramm-zahlen summary').click()
    kopf = page.locator('[data-grafik=hbv-vermoegen] .diagramm-zahlen thead th').all_inner_texts()
    erste = page.locator('[data-grafik=hbv-vermoegen] .diagramm-zahlen tbody th').first.inner_text()
    pruefe('Verlauf: „Zahlen“ als Tabelle (Jahresende, Guthaben, Darlehen, Saldo; Beträge in Euro)', kopf == ['Jahresende', 'Guthaben', 'Darlehen', 'Saldo']
           and page.locator('[data-grafik=hbv-vermoegen] .diagramm-zahlen tbody tr').count() == 3 and erste == str(vorjahr)
           and page.locator('[data-grafik=hbv-vermoegen] .diagramm-zahlen caption').inner_text() == 'Beträge in Euro', f'{kopf} {erste}')
    pruefe('Finanzen: keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()
    for schrift, darstellung, name in [('sehr-gross', 'hell', 'klein-sehr-gross'), ('normal', 'dunkel', 'klein-dunkel')]:
        ctx = kontext(browser, locale='de-DE', timezone_id='Europe/Berlin', **GERAETE['klein'])
        ctx.add_init_script(f"localStorage.setItem('fbv.schrift', JSON.stringify('{schrift}')); localStorage.setItem('fbv.mode', JSON.stringify('demo'));"
                            f"localStorage.setItem('fbv.darstellung', JSON.stringify('{darstellung}'));")
        page = ctx.new_page()
        page.goto(basis + '?nosw#/finanzen')
        page.wait_for_selector('[data-verlauf] .diagramm-bild', timeout=15000)
        feld = page.locator('[data-grafik=hbv-vermoegen] .saeule-feld').nth(1)
        feld.scroll_into_view_if_needed()
        feld.tap()
        page.wait_for_timeout(150)
        page.locator('[data-grafik=hbv-vermoegen] .diagramm-zahlen summary').click()
        page.evaluate("() => document.querySelectorAll('[data-verlauf] details, [data-konto] details, details.auszuege').forEach((d) => { d.open = true; })")
        u = ueberstand(page)
        pruefe(f'Finanzen bei 375 px ({name}): Verlauf, Konto im Verlauf (V26) mit Tabellen, Kontoauszüge mit Liste ohne seitlichen Überstand', u['breite'] <= u['fenster'] + 1
               and not u['beispiele'] and page.locator('details.auszuege[open] li').count() >= 2 and page.locator('.datei-knopf').count() == 2
               and page.locator('[data-konto] [data-grafik]').count() == 6, str(u))
        if bilder:
            page.locator('[data-kasse=HBV]').screenshot(path=str(bilder / f'{name}-finanzen-kontoauszuege.png'))
        umbruch = page.evaluate("""() => [...document.querySelectorAll('[data-verlauf] .diagramm-zahlen td, [data-konto] .diagramm-zahlen td')].filter((td) => {
          const r = document.createRange(); r.selectNodeContents(td);
          return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size > 1 || td.scrollWidth > td.clientWidth + 1;
        }).map((td) => td.textContent)""")
        pruefe(f'Finanzen bei 375 px ({name}): Beträge in den Tabellen in einer Zeile', not umbruch, str(umbruch[:4]))
        if darstellung == 'dunkel':
            farbe = page.evaluate("() => getComputedStyle(document.querySelector('[data-verlauf] .saeule.reihe-2')).backgroundColor")
            pruefe('Finanzen dunkel: eigene Farbe der zweiten Reihe', farbe == 'rgb(143, 108, 200)', farbe)
        if bilder:
            page.locator('[data-verlauf]').screenshot(path=str(bilder / f'{name}-finanzen-verlauf.png'))
        ctx.close()


AUSZUEGE = "window.fbApp.nachbau.daten.tabellen['demo-vorstand-finanzen'].Kontoauszuege"


def konto_pruefen(browser, basis, bilder):
    """Konto im Verlauf (V26): je Kasse mit Kontoauszügen Kontostand je Monat, Einnahmen und Ausgaben je Monat und die
    Kategorien – Kennzahlen wie in der Fachlogik, Antippen, Kategorie wählen (Verlauf je Monat) und zurück, Zeitraum;
    Zeilen von vor V26 als „Nicht zugeordnet“; ältere Kopfzeile: lesen ja, Knopf erst nach „Tabelle ergänzen“"""
    ctx, page, meldungen = neue_seite(browser, basis, 'handy')
    oeffnen(page, '#/finanzen')
    page.wait_for_selector('[data-grafik=konto-ahv-stand] .diagramm-bild', timeout=10000)
    figuren = page.evaluate("() => [...document.querySelectorAll('[data-konto] [data-grafik]')].map((f) => f.dataset.grafik).join()")
    pruefe('Konto: je Kasse mit Auszügen drei Grafiken', figuren == 'konto-ahv-stand,konto-ahv-monate,konto-ahv-kategorien,konto-hbv-stand,konto-hbv-monate,konto-hbv-kategorien', figuren)
    soll = page.evaluate("""async () => {
      const { erzeugeDemo } = await import('./js/backend/demo.js');
      const { kontoMonate, kontoKategorien } = await import('./js/vorstand/finanzen.js');
      const { euro } = await import('./js/vorstand/logik.js');
      const f = await erzeugeDemo({}).backend.finanzen();
      const m = kontoMonate(f.auszuege, 'AHV').slice(-12);
      const e = m.reduce((n, x) => n + x.einnahmen, 0), a = m.reduce((n, x) => n + x.ausgaben, 0);
      const k = kontoKategorien(f.auszuege, 'AHV', m.map((x) => x.monat));
      return { stand: euro(m.at(-1).kontostand, { rund: true }), ergebnis: euro(e - a, { rund: true }), ausgaben: euro(a, { rund: true }),
        spenden: euro(k.find((x) => x.name === 'Spenden').einnahmen, { rund: true }), anfang: euro(m[0].anfang, { rund: true }) };
    }""")
    kz = lambda g: page.locator(f'[data-grafik={g}] .diagramm-kennzahl').inner_text()
    pruefe('Konto: Kennzahlen wie in der Fachlogik (Stand, Ergebnis der 12 Monate, Ausgaben)', kz('konto-ahv-stand').startswith(soll['stand'])
           and soll['ergebnis'] in kz('konto-ahv-monate') and kz('konto-ahv-kategorien').startswith(soll['ausgaben']), f"{soll} / {kz('konto-ahv-stand')} / {kz('konto-ahv-monate')}")
    bezug = page.locator('[data-grafik=konto-ahv-stand] .diagramm-bezug').inner_text()
    pruefe('Konto: 12 Monatsenden, Linie für den Stand zu Beginn, zwei Reihen mit Legende je Monat', page.locator('[data-grafik=konto-ahv-stand] .saeule-feld').count() == 12
           and bezug.startswith('Anfang') and soll['anfang'] in bezug and page.locator('[data-grafik=konto-ahv-monate] .saeule-feld.gruppe').count() == 12
           and page.locator('[data-grafik=konto-ahv-monate] .diagramm-legende').inner_text().split() == ['Einnahmen', 'Ausgaben'], bezug)
    feld = page.locator('[data-grafik=konto-ahv-stand] .saeule-feld').nth(4)
    feld.scroll_into_view_if_needed()
    feld.tap()
    page.wait_for_timeout(150)
    tip = page.locator('[data-grafik=konto-ahv-stand] .diagramm-tip').inner_text().splitlines()
    pruefe('Konto: Antippen zeigt Monatsende und Kontostand', len(tip) == 2 and tip[0].startswith('Ende ') and tip[1].startswith('Kontostand '), str(tip))
    if bilder:
        page.locator('[data-konto=AHV]').screenshot(path=str(bilder / 'handy-konto-ahv.png'))

    # Kategorie antippen: Die Grafik je Monat zeigt nur sie (die Seite springt dorthin) – und zurück zu allen
    page.locator('[data-grafik=konto-ahv-kategorien] .balken-link', has_text='Spenden').click()
    page.wait_for_selector('[data-grafik=konto-ahv-kategorien] .balken-link[aria-current=true]', timeout=8000)
    titel = page.locator('[data-grafik=konto-ahv-monate] h3').inner_text()
    oben = page.evaluate("() => document.querySelector('[data-grafik=konto-ahv-monate]').getBoundingClientRect().top")
    pruefe('Kategorie gewählt: Adresse, nur „Spenden“ je Monat (eine Reihe), Betrag wie in der Fachlogik, Grafik im Blick',
           'kategorie=Spenden' in page.url and 'SPENDEN JE MONAT' in titel.upper() and page.locator('[data-grafik=konto-ahv-monate] .diagramm-legende').count() == 0
           and kz('konto-ahv-monate').startswith(soll['spenden']) and 40 <= oben < 400, f'{page.url} {titel} {oben}')
    page.click('[data-alle-kategorien]')
    page.wait_for_function("() => !location.hash.includes('kategorie=')", timeout=8000)
    page.wait_for_selector('[data-grafik=konto-ahv-monate] .diagramm-legende', timeout=8000)
    pruefe('… „Alle Kategorien zeigen“: wieder Einnahmen und Ausgaben', 'EINNAHMEN UND AUSGABEN JE MONAT' in page.locator('[data-grafik=konto-ahv-monate] h3').inner_text().upper())

    # Zeitraum: ein Kalenderjahr und 24 Monate
    vorjahr = page.evaluate('() => new Date().getFullYear() - 1')
    page.locator('[data-konto=AHV] .konto-zeitraum .chip', has_text=str(vorjahr)).click()
    page.wait_for_function(f"() => location.hash.includes('zeitraum={vorjahr}')", timeout=8000)
    page.wait_for_selector(f'[data-konto=AHV] .konto-zeitraum .chip[aria-current=page] >> text={vorjahr}', timeout=8000)
    bis = min(date(vorjahr, 12, 31), heute_im_browser(page) - timedelta(days=3))  # die Auszüge der Demo enden vor drei Tagen
    pruefe('Zeitraum Vorjahr: zwölf Monate, Stand Ende Dezember', page.locator('[data-grafik=konto-ahv-stand] .saeule-feld').count() == 12
           and standtext(bis) in kz('konto-ahv-stand'), kz('konto-ahv-stand'))
    page.locator('[data-konto=AHV] .konto-zeitraum .chip', has_text='24 Monate').click()
    page.wait_for_function("() => location.hash.includes('zeitraum=24')", timeout=8000)
    page.wait_for_function("() => document.querySelectorAll('[data-grafik=konto-ahv-stand] .saeule-feld').length === 24", timeout=8000)
    pruefe('Zeitraum 24 Monate: 24 Säulen, HBV (nur dieses Jahr) ohne „24 Monate“', page.locator('[data-konto=HBV] .konto-zeitraum .chip', has_text='24 Monate').count() == 0)

    # Zeilen von vor V26 (ohne Kategorien): „Nicht zugeordnet“ mit dem Weg, sie zuzuordnen
    page.evaluate(f"() => {{ const t = {AUSZUEGE}; const k = t[0].indexOf('kategorien'), v = t[0].indexOf('verband'); t.slice(1).filter((z) => z[v] === 'HBV').forEach((z) => {{ z[k] = ''; }}); }}")
    oeffnen(page, '#/finanzen?konto=HBV')
    page.wait_for_selector('[data-grafik=konto-hbv-kategorien]', timeout=8000)
    kat = page.locator('[data-grafik=konto-hbv-kategorien]').inner_text()
    pruefe('Ohne Kategorien gespeichert: „Nicht zugeordnet“ und der Hinweis, noch einmal einzulesen', 'Nicht zugeordnet' in kat and 'noch einmal einlesen' in kat, kat[-300:])

    # Blatt aus V25 ohne die neue Spalte: lesen ja, Hinweis statt Knopf; „Tabelle ergänzen“ ergänzt die Kopfzeile
    page.evaluate(f"() => {{ const t = {AUSZUEGE}; t.forEach((z, i) => {{ t[i] = z.slice(0, -1); }}); }}")
    oeffnen(page, '#/finanzen?alt=1')
    page.wait_for_selector('[data-kasse=AHV]', timeout=8000)
    inhalt = page.inner_text('[data-inhalt]')
    pruefe('Ältere Kopfzeile: Finanzen lesbar (Konto da), Hinweis „neue Spalten“, kein Knopf zum Einlesen', 'fehlen neue Spalten' in inhalt and '„Kontoauszuege“' in inhalt
           and page.locator('.datei-knopf').count() == 0 and page.locator('[data-konto=AHV]').count() == 1, inhalt[:200])
    oeffnen(page, '#/einrichtung')
    page.click('[data-action=pruefen]')
    page.wait_for_selector('[data-action=tabelle-ergaenzen]', timeout=8000)
    pruefe('Einrichtung: ältere Kopfzeile erkannt', 'Kopfzeile von „Kontoauszuege“ ergänzen' in page.inner_text('[data-ergebnis]'))
    page.click('[data-action=tabelle-ergaenzen]')
    page.click('.modal-foot .btn-primary')
    page.wait_for_selector('[data-ergebnis] .notice-green', timeout=8000)
    oeffnen(page, '#/finanzen')
    page.wait_for_selector('.datei-knopf', timeout=8000)
    pruefe('Nach dem Ergänzen: Knöpfe zum Einlesen wieder da, kein Hinweis', page.locator('.datei-knopf').count() == 2 and 'neue Spalten' not in page.inner_text('[data-inhalt]'))
    blockiert = page.evaluate('() => window.fbApp.nachbau.blockiert')
    pruefe('Konto: keine Anfrage blockiert', not blockiert, str(blockiert))
    pruefe('Konto: keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()


def auszug_pdf(ordner, spec):
    """Erfundener Kontoauszug als PDF (tests/auszug-pdf.mjs, Aufbau der Postbank) – für das Dateifeld"""
    ziel = Path(ordner) / f"auszug-{spec['nummer']}.pdf"
    subprocess.run(['node', str(ROOT / 'tests' / 'auszug-pdf.mjs'), str(ziel), json.dumps(spec)], check=True)
    return {'name': f"Kontoauszug {spec['nummer']}.pdf", 'mimeType': 'application/pdf', 'buffer': ziel.read_bytes()}


def kontoauszug_pruefen(browser, basis, bilder):
    """Kontoauszug einlesen (V25): das PDF nur auf dem Gerät gelesen, nur Summen gespeichert, Stand sofort in Finanzen
    und Cockpit; derselbe noch einmal, falsche Summe, Konto des AHV mit „Rückgängig“, Entfernen – alles durch den Wächter"""
    ordner = tempfile.mkdtemp()
    ctx, page, meldungen = neue_seite(browser, basis, 'handy')
    oeffnen(page, '#/finanzen')
    feld = lambda v: f'[data-kasse={v}] input[data-auszug]'
    page.wait_for_selector(feld('HBV'), state='attached', timeout=10000)
    zeilen = lambda: page.evaluate(f'() => {AUSZUEGE}.length')
    vorher = zeilen()
    letzter = page.evaluate(f"() => {{ const t = {AUSZUEGE}; const z = t.at(-1); return [z[t[0].indexOf('bis')], z[t[0].indexOf('neuerSaldo')]]; }}")
    ende = date.fromisoformat(letzter[0])
    von, bis = ende + timedelta(days=1), ende + timedelta(days=2)
    tt = lambda d: d.strftime('%d.%m.%Y')
    alt = round(float(letzter[1]) * 100)
    hbv = {'nummer': '98', 'von': tt(von), 'bis': tt(bis), 'altPer': tt(ende), 'alt': alt, 'iban': 'DE00 5555 4444 3333 2291 72',
           'buchungen': [{'tag': von.strftime('%d.%m.'), 'jahr': von.year, 'cent': 41000, 'name': 'Mieter Erfunden', 'zweck': 'Miete Zimmer 9'},
                         {'tag': bis.strftime('%d.%m.'), 'jahr': bis.year, 'cent': -18250, 'name': 'Stadtwerke Beispiel', 'zweck': 'Abschlag Strom'}]}
    datei = auszug_pdf(ordner, hbv)
    monate = lambda a, b: (b.year - a.year) * 12 + b.month - a.month + 1  # je Kalendermonat eine Zeile (V26)
    page.focus(feld('HBV'))
    pruefe('Kontoauszug: Knopf mit der Tastatur erreichbar (Markierung am Knopf)', page.evaluate(
        "() => getComputedStyle(document.activeElement.closest('.datei-knopf')).outlineStyle") == 'solid')
    page.set_input_files(feld('HBV'), files=[datei])
    page.wait_for_function(f"() => (document.querySelector('[data-kasse=HBV]')?.textContent || '').includes('Stand {tt(bis)}')", timeout=10000)
    karte = page.locator('[data-kasse=HBV]').inner_text()
    saldo = page.evaluate(f"async () => (await import('./js/vorstand/logik.js')).euro({(alt + 41000 - 18250) / 100})")
    pruefe('Kontoauszug eingelesen: HBV sofort mit neuem Kontostand und Tag', saldo in karte and f'Stand {tt(bis)} · Kontoauszug' in karte, karte[:200])
    pruefe('… Meldung mit „Rückgängig“', page.locator('.toast', has_text='Auszug 98/').locator('button', has_text='Rückgängig').count() == 1)
    pruefe('… gespeichert: je Monat eine Zeile, nur Summen – kein Name, kein Verwendungszweck, keine IBAN', zeilen() == vorher + monate(von, bis) and not page.evaluate(
        "() => ['Mieter Erfunden', 'Stadtwerke', 'Miete Zimmer', 'Abschlag', 'DE00'].some((x) => JSON.stringify(window.fbApp.nachbau.daten.tabellen['demo-vorstand-finanzen']).includes(x))"))
    if bilder:
        page.locator('[data-kasse=HBV]').screenshot(path=str(bilder / 'handy-kontoauszug-eingelesen.png'))
    oeffnen(page, '#/')
    page.wait_for_selector('.kpi >> text=Kasse HBV', timeout=10000)
    pruefe('… Cockpit: Kachel „Kasse HBV“ mit dem neuen Stand', f'Stand {tt(bis)}' in page.locator('.kpi', has_text='Kasse HBV').inner_text())

    # derselbe noch einmal, dann einer mit falscher Summe: nichts gespeichert, Hinweise statt Fehler in der Konsole
    oeffnen(page, '#/finanzen')
    page.wait_for_selector(feld('HBV'), state='attached', timeout=10000)
    page.set_input_files(feld('HBV'), files=[datei])
    page.wait_for_selector('.toast >> text=ist schon eingelesen', timeout=10000)
    n = vorher + monate(von, bis)
    pruefe('… derselbe noch einmal: „schon eingelesen“, nichts doppelt', zeilen() == n)
    page.set_input_files(feld('HBV'), files=[auszug_pdf(ordner, {**hbv, 'nummer': '97', 'neu': alt + 1})])
    page.wait_for_selector('.toast.err >> text=Summe stimmt nicht', timeout=10000)
    pruefe('… falsche Summe: abgelehnt, nichts gespeichert', zeilen() == n)

    # vor V26 ohne Kategorien gespeichert: noch einmal einlesen ersetzt die Zeilen (alte archiviert, neue mit Kategorien)
    nr98 = f'98/{bis.year}'
    page.evaluate(f"""() => {{ const t = {AUSZUEGE}; const a = t[0].indexOf('auszug'), k = t[0].indexOf('kategorien');
      t.slice(1).filter((z) => z[a] === '{nr98}').forEach((z) => {{ z[k] = ''; }}); }}""")
    page.set_input_files(feld('HBV'), files=[datei])
    page.wait_for_selector('.toast >> text=Summen je Monat und Kategorie sind jetzt dabei', timeout=10000)
    page.wait_for_function(f"() => (document.querySelector('[data-kasse=HBV]')?.textContent || '').includes('Stand {tt(bis)}')", timeout=10000)
    zeilen98 = page.evaluate(f"""() => {{ const t = {AUSZUEGE}; const s = (f) => t[0].indexOf(f);
      return t.slice(1).filter((z) => z[s('auszug')] === '{nr98}').map((z) => [!!z[s('archiviert')], z[s('kategorien')]]); }}""")
    pruefe('… ohne Kategorien gespeichert: noch einmal eingelesen – alte Zeilen archiviert, neue mit Kategorien',
           len(zeilen98) == 2 * monate(von, bis) and all(a for a, k in zeilen98[:monate(von, bis)]) and all(not a and k for a, k in zeilen98[monate(von, bis):])
           and any('Mieten=410.00/0.00' in k for a, k in zeilen98) and any('Energie=0.00/182.50' in k for a, k in zeilen98),
           str(zeilen98))
    n = zeilen()

    # Konto des AHV (bekannt aus der Demo): ein Auszug bis heute ist jünger als das Kassenbuch – dann „Rückgängig“
    ahv_letzter = page.evaluate(f"""() => {{ const t = {AUSZUEGE}; const s = (f) => t[0].indexOf(f);
      const z = t.slice(1).filter((r) => r[s('verband')] === 'AHV').at(-1); return [z[s('bis')], z[s('neuerSaldo')]]; }}""")
    heute = heute_im_browser(page)
    ahv_ende = date.fromisoformat(ahv_letzter[0])
    ahv_alt = round(float(ahv_letzter[1]) * 100)
    ahv = {'nummer': '13', 'von': tt(ahv_ende + timedelta(days=1)), 'bis': tt(heute), 'altPer': tt(ahv_ende), 'alt': ahv_alt, 'iban': 'DE00 3333 2222 1111 0021 87',
           'buchungen': [{'tag': heute.strftime('%d.%m.'), 'jahr': heute.year, 'cent': 2500, 'name': 'Alter Herr Beispiel', 'zweck': 'AH Beitrag'}]}
    page.set_input_files(feld('AHV'), files=[auszug_pdf(ordner, ahv)])
    page.wait_for_selector('[data-kasse=AHV][data-quelle=kontoauszug]', timeout=10000)
    karte = page.locator('[data-kasse=AHV]').inner_text()
    saldo = page.evaluate(f"async () => (await import('./js/vorstand/logik.js')).euro({(ahv_alt + 2500) / 100})")
    pruefe('Konto des AHV: Auszug jünger als das Kassenbuch – sein Saldo, offene Beiträge bleiben', 'Konto …2187' in karte and saldo in karte
           and 'OFFENE BEITRÄGE' in karte.upper() and f'Stand {tt(heute)}' in karte, karte[:300])
    pruefe('… „Konto AHV“ im Verlauf gleich mit dem neuen Stand', standtext(heute) in page.locator('[data-grafik=konto-ahv-stand] .diagramm-kopf').inner_text(),
           page.locator('[data-grafik=konto-ahv-stand] .diagramm-kopf').inner_text())
    page.locator('.toast', has_text='– AHV:').locator('button', has_text='Rückgängig').click()
    page.wait_for_selector('[data-kasse=AHV][data-quelle=kassenbuch]', timeout=10000)
    archiviert = page.evaluate(f"() => {{ const t = {AUSZUEGE}; return t.slice(1).filter((z) => z[t[0].indexOf('auszug')] === '13/{heute.year}').map((z) => !!z[t[0].indexOf('archiviert')]); }}")
    pruefe('… „Rückgängig“: wieder aus dem Kassenbuch, Zeilen archiviert (nicht gelöscht)', len(archiviert) == monate(ahv_ende + timedelta(days=1), heute) and all(archiviert), str(archiviert))

    # Entfernen in der Liste: der jüngste Auszug des HBV – mit Rückfrage
    page.locator('[data-auszuege=HBV] summary').click()
    page.locator('[data-auszuege=HBV] [data-action=auszug-entfernen]').first.click()
    page.locator('.modal-foot .btn-danger').click()
    page.wait_for_function(f"() => (document.querySelector('[data-kasse=HBV]')?.textContent || '').includes('Stand {tt(ende)}')", timeout=10000)
    pruefe('Entfernen: Auszug archiviert, HBV wieder mit dem Stand davor', zeilen() == n + monate(ahv_ende + timedelta(days=1), heute) and page.evaluate(
        f"() => {{ const t = {AUSZUEGE}; return t.slice(1).filter((z) => z[t[0].indexOf('auszug')] === '{nr98}').every((z) => !!z[t[0].indexOf('archiviert')]); }}"))
    blockiert = page.evaluate('() => window.fbApp.nachbau.blockiert')
    pruefe('Kontoauszüge: keine Anfrage blockiert', not blockiert, str(blockiert))
    pruefe('Kontoauszüge: keine Konsolenfehler (Hinweise sind keine Fehler)', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()
    shutil.rmtree(ordner, ignore_errors=True)


def umsaetze_pruefen(browser, basis, bilder):
    """Umsätze laufend einlesen (V27): die Liste bis heute (am selben Tag erstellt) gibt den Stand mit Uhrzeit, eine spätere
    Liste ab demselben Tag ersetzt sie, die ältere danach ist „schon eingelesen“; Liste, Cockpit, Entfernen – nur Summen"""
    ordner = tempfile.mkdtemp()
    ctx, page, meldungen = neue_seite(browser, basis, 'handy')
    oeffnen(page, '#/finanzen')
    feld = '[data-kasse=AHV] input[data-auszug]'
    page.wait_for_selector(feld, state='attached', timeout=10000)
    pruefe('Umsätze: Hinweis, wie man zwischen zwei Auszügen laufend einliest', 'die Umsätze im Online-Banking ab dem Monatsersten' in page.locator('#main, main').first.inner_text())
    letzter = page.evaluate(f"""() => {{ const t = {AUSZUEGE}; const s = (f) => t[0].indexOf(f);
      const z = t.slice(1).filter((r) => r[s('verband')] === 'AHV' && !r[s('archiviert')]).at(-1); return [z[s('bis')], z[s('neuerSaldo')]]; }}""")
    heute = heute_im_browser(page)
    von = date.fromisoformat(letzter[0]) + timedelta(days=1)
    tt = lambda d: d.strftime('%d.%m.%Y')
    alt = round(float(letzter[1]) * 100)
    zeilen = lambda: page.evaluate(f"() => {AUSZUEGE}.slice(1).filter((z) => !z[{AUSZUEGE}[0].indexOf('archiviert')]).length")
    vorher = zeilen()
    monate = lambda a, b: (b.year - a.year) * 12 + b.month - a.month + 1
    teile = monate(von, heute) + (1 if max(von, heute.replace(day=1)) < heute else 0)  # je Monat eine Zeile, der heutige Tag für sich

    def liste(um, buchungen):
        spec = {'art': 'umsaetze', 'von': tt(von), 'bis': tt(heute), 'erstellt': tt(heute), 'um': um, 'alt': alt, 'iban': 'DE00 3333 2222 1111 0021 87',
                'buchungen': buchungen}
        ziel = Path(ordner) / f"umsaetze-{um.replace(':', '')}.pdf"
        subprocess.run(['node', str(ROOT / 'tests' / 'auszug-pdf.mjs'), str(ziel), json.dumps(spec)], check=True)
        return {'name': f"Umsaetze {um.replace(':', '-')}.pdf", 'mimeType': 'application/pdf', 'buffer': ziel.read_bytes()}

    frueh = [{'tag': tt(von), 'cent': 2500, 'name': 'Alter Herr Beispiel', 'zweck': 'AH Beitrag'},
             {'tag': tt(heute), 'cent': -1240, 'name': 'Beispielbank', 'zweck': 'Entgelt Kontoführung'}]
    erste = liste('07:15', frueh)
    euro = lambda c: page.evaluate(f"async () => (await import('./js/vorstand/logik.js')).euro({c / 100})")
    page.set_input_files(feld, files=[erste])
    page.wait_for_selector('[data-kasse=AHV][data-quelle=kontoauszug]', timeout=10000)
    karte = page.locator('[data-kasse=AHV]').inner_text()
    pruefe('Umsätze bis heute: Stand mit Uhrzeit, Quelle „Umsätze“, neuer Kontostand', f'Stand {tt(heute)}, 07:15 Uhr · Umsätze · Konto …2187' in karte
           and euro(alt + 2500 - 1240) in karte, karte[:200])
    pruefe('… Meldung mit „Rückgängig“', page.locator('.toast', has_text='Umsätze ').locator('button', has_text='Rückgängig').count() == 1)
    pruefe('… gespeichert: je Monat eine Zeile, der heutige Tag für sich – nur Summen', zeilen() == vorher + teile and not page.evaluate(
        "() => ['Alter Herr Beispiel', 'Entgelt Kontoführung', 'Beispielbank', 'DE00'].some((x) => JSON.stringify(window.fbApp.nachbau.daten.tabellen['demo-vorstand-finanzen']).includes(x))"),
           f'{zeilen()} statt {vorher + teile}')
    page.locator('[data-auszuege=AHV] summary').click()
    pruefe('… in der Liste als ein Eintrag „Umsätze“', page.locator('[data-auszuege=AHV] li[data-art=umsaetze]').count() == 1
           and page.locator('[data-auszuege=AHV] li[data-art=umsaetze] strong').inner_text() == 'Umsätze')
    if bilder:
        page.locator('[data-kasse=AHV]').screenshot(path=str(bilder / 'handy-umsaetze-eingelesen.png'))

    # später am Tag: dieselbe Liste mit einer Buchung mehr – ersetzt die frühere
    spaeter = liste('16:40', frueh + [{'tag': tt(heute), 'cent': -750, 'name': 'Beispiel Post', 'zweck': 'Porto'}])
    page.set_input_files(feld, files=[spaeter])
    page.wait_for_selector('.toast >> text=ersetzt das Eingelesene', timeout=10000)
    page.wait_for_function("() => (document.querySelector('[data-kasse=AHV]')?.textContent || '').includes('16:40 Uhr')", timeout=10000)
    karte = page.locator('[data-kasse=AHV]').inner_text()
    beschriftung = page.evaluate(f"""() => {{ const t = {AUSZUEGE}; const s = (f) => t[0].indexOf(f);
      return t.slice(1).filter((z) => String(z[s('auszug')]).startsWith('Umsätze')).map((z) => [z[s('auszug')].slice(-5), !!z[s('archiviert')]]); }}""")
    pruefe('Spätere Liste: ersetzt die frühere (archiviert), neuer Stand', euro(alt + 2500 - 1240 - 750) in karte and zeilen() == vorher + teile
           and sorted(set(map(tuple, beschriftung))) == [('07:15', True), ('16:40', False)], str(beschriftung))
    page.locator('[data-auszuege=AHV] summary').click()
    pruefe('… weiter ein Eintrag in der Liste', page.locator('[data-auszuege=AHV] li[data-art=umsaetze]').count() == 1)

    # die frühere noch einmal: nichts Neues
    page.set_input_files(feld, files=[erste])
    page.wait_for_selector('.toast >> text=liegt im schon eingelesenen Zeitraum', timeout=10000)
    pruefe('Frühere Liste noch einmal: „schon eingelesen“, nichts gespeichert', zeilen() == vorher + teile)
    oeffnen(page, '#/')
    page.wait_for_selector('.kpi >> text=Kasse AHV', timeout=10000)
    pruefe('Cockpit: „Kasse AHV“ mit dem Stand aus den Umsätzen', f'Stand {tt(heute)} · Umsätze' in page.locator('.kpi', has_text='Kasse AHV').inner_text())

    # Entfernen: wieder der Stand aus dem Kassenbuch
    oeffnen(page, '#/finanzen')
    page.wait_for_selector('[data-auszuege=AHV] summary', timeout=10000)
    page.locator('[data-auszuege=AHV] summary').click()
    page.locator('[data-auszuege=AHV] li[data-art=umsaetze] [data-action=auszug-entfernen]').click()
    page.locator('.modal-foot .btn-danger').click()
    page.wait_for_selector('[data-kasse=AHV][data-quelle=kassenbuch]', timeout=10000)
    pruefe('Entfernen: Umsätze archiviert, AHV wieder aus dem Kassenbuch', zeilen() == vorher)
    blockiert = page.evaluate('() => window.fbApp.nachbau.blockiert')
    pruefe('Umsätze: keine Anfrage blockiert', not blockiert, str(blockiert))
    pruefe('Umsätze: keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()
    shutil.rmtree(ordner, ignore_errors=True)


def stichworte_pruefen(browser, basis, bilder):
    """Eigene Stichworte je Kasse (V28): Fenster bei 375 px und „Sehr groß“, anlegen, Hinweis auf Auszüge nach älteren
    Stichworten samt Markierung in der Liste, neue Umsätze nach den neuen eingeordnet, entfernen, „Neu einlesen“ ordnet
    neu ein – in „Vorstand-Daten“ nur Stichworte und Summen"""
    ordner = tempfile.mkdtemp()
    ctx, page, meldungen = neue_seite(browser, basis, 'handy')
    oeffnen(page, '#/finanzen')
    knopf = '[data-kasse=AHV] [data-action=stichworte]'
    page.wait_for_selector(knopf, timeout=10000)
    pruefe('Stichworte: kein Hinweis, solange alles nach den jetzigen eingeordnet ist', page.locator('[data-veraltet=AHV]').count() == 0)
    page.locator(knopf).click()
    page.wait_for_selector('.modal .sw-zeile', timeout=10000)
    pruefe('Fenster „Stichworte AHV“: die vorhandene Zeile und eine leere, eingebaute zum Nachlesen', page.locator('.modal .sw-zeile:not(.leer)').count() == 1
           and page.locator('.modal .sw-zeile.leer').count() == 1 and page.locator('.modal .sw-eingebaut li').count() > 10)
    ue = fenster_ueberstand(page)
    pruefe('… bei 375 px steht nichts seitlich über', ue['scroll'] <= ue['sichtbar'] + 1 and not ue['beispiele'], str(ue))
    neu = page.locator('.modal .sw-zeile').nth(1)  # die leere Zeile – fest an ihrer Stelle, sie verliert beim Tippen „leer“
    neu.locator('[name=stichworte]').fill('Grillabend, Weinprobe')
    neu.locator('[name=kategorie]').fill('Feste')
    neu.locator('[name=nur]').select_option('ausgaben')
    pruefe('… beim Tippen wächst eine leere Zeile nach', page.locator('.modal .sw-zeile.leer').count() == 1 and page.locator('.modal .sw-zeile').count() == 3)
    page.locator('.modal-foot .btn-primary').click()
    page.wait_for_selector('.toast >> text=Stichworte gespeichert', timeout=10000)
    pruefe('… Meldung bietet das Neu-Einlesen an', page.locator('.toast', has_text='Stichworte gespeichert').locator('button', has_text='neu einlesen').count() == 1)
    page.wait_for_selector('[data-veraltet=AHV]', timeout=10000)
    tab = "window.fbApp.nachbau.daten.tabellen['demo-vorstand-finanzen']"
    gespeichert = page.evaluate(f"() => {tab}.Stichworte.slice(1).filter((z) => !z[5]).map((z) => z.slice(6))")
    pruefe('Gespeichert: eine Zeile mehr im Blatt „Stichworte“ – nur die Wörter', ['AHV', 'Feste', 'Grillabend, Weinprobe', 'ausgaben'] in gespeichert, str(gespeichert))
    anzahl = page.evaluate(f"""() => {{ const t = {AUSZUEGE}; const s = (f) => t[0].indexOf(f);
      return new Set(t.slice(1).filter((z) => z[s('verband')] === 'AHV' && !z[s('archiviert')]).map((z) => z[s('auszug')])).size; }}""")
    hinweis = page.locator('[data-veraltet=AHV]').inner_text()
    pruefe('Hinweis: die Auszüge des AHV sind nach älteren Stichworten eingeordnet – mit „Neu einlesen“', f'{anzahl} Auszüge sind nach älteren Stichworten' in hinweis
           and page.locator('[data-veraltet=AHV] [data-action=neu-einlesen]').count() == 1, hinweis[:200])
    page.locator('[data-auszuege=AHV] summary').click()
    pruefe('… in der Liste markiert', page.locator('[data-auszuege=AHV] [data-alt-stichworte]').count() == min(12, anzahl))
    if bilder:
        page.locator('[data-konto=AHV]').screenshot(path=str(bilder / 'handy-stichworte-hinweis.png'))
    page.locator('[data-veraltet=AHV] [data-action=hinweis-weg]').click()
    oeffnen(page, '#/')
    oeffnen(page, '#/finanzen')
    page.wait_for_selector('[data-kasse=AHV]', timeout=10000)
    pruefe('… „Ausblenden“: der Hinweis bleibt weg (auf diesem Gerät), die Markierung in der Liste bleibt', page.locator('[data-veraltet=AHV]').count() == 0
           and page.locator('[data-auszuege=AHV] [data-alt-stichworte]').count() == min(12, anzahl))

    # Umsätze bis heute mit einem Grillabend: nach den neuen Stichworten eingeordnet
    letzter = page.evaluate(f"""() => {{ const t = {AUSZUEGE}; const s = (f) => t[0].indexOf(f);
      const z = t.slice(1).filter((r) => r[s('verband')] === 'AHV' && !r[s('archiviert')]).at(-1); return [z[s('bis')], z[s('neuerSaldo')]]; }}""")
    heute = heute_im_browser(page)
    von = date.fromisoformat(letzter[0]) + timedelta(days=1)
    tt = lambda d: d.strftime('%d.%m.%Y')
    spec = {'art': 'umsaetze', 'von': tt(von), 'bis': tt(heute), 'erstellt': tt(heute), 'um': '07:30', 'alt': round(float(letzter[1]) * 100),
            'iban': 'DE00 3333 2222 1111 0021 87', 'buchungen': [{'tag': tt(von), 'cent': -4800, 'name': 'Metzgerei Beispiel', 'zweck': 'Grillabend am Haus'}]}
    pdf = Path(ordner) / 'umsaetze-grill.pdf'
    subprocess.run(['node', str(ROOT / 'tests' / 'auszug-pdf.mjs'), str(pdf), json.dumps(spec)], check=True)
    datei = {'name': 'Umsaetze Grillabend.pdf', 'mimeType': 'application/pdf', 'buffer': pdf.read_bytes()}
    page.set_input_files('[data-kasse=AHV] input[data-auszug]', files=[datei])
    page.wait_for_selector('.toast >> text=eingelesen – AHV', timeout=10000)
    page.wait_for_function("() => (document.querySelector('[data-grafik=konto-ahv-kategorien]')?.textContent || '').includes('Feste')", timeout=10000)
    pruefe('Neue Umsätze: nach den eigenen Stichworten eingeordnet („Feste“), nicht markiert; der ausgeblendete Hinweis bleibt weg',
           page.locator('[data-auszuege=AHV] li[data-art=umsaetze]').count() == 1
           and page.locator('[data-auszuege=AHV] li[data-art=umsaetze] [data-alt-stichworte]').count() == 0
           and page.locator('[data-auszuege=AHV] [data-alt-stichworte]').count() == min(11, anzahl) and page.locator('[data-veraltet=AHV]').count() == 0)
    pruefe('… in „Vorstand-Daten“ nur Summen – kein Verwendungszweck, keine Gegenseite', not page.evaluate(
        f"() => ['Grillabend am Haus', 'Metzgerei'].some((x) => JSON.stringify({tab}).includes(x))"))

    # die neue Zeile wieder entfernen: jetzt ist nur die eben eingelesene Liste nach älteren Stichworten eingeordnet
    page.locator(knopf).click()
    page.wait_for_selector('.modal .sw-zeile', timeout=10000)
    page.locator('.modal .sw-zeile', has=page.locator('[name=kategorie][value="Feste"]')).locator('[data-entfernen]').click()
    page.locator('.modal-foot .btn-primary').click()
    page.wait_for_selector('.toast >> text=Stichworte gespeichert', timeout=10000)
    page.wait_for_function("() => (document.querySelector('[data-veraltet=AHV]')?.textContent || '').includes('Ein Auszug ist')", timeout=10000)
    archiviert = page.evaluate(f"() => {tab}.Stichworte.slice(1).filter((z) => z[7] === 'Feste').map((z) => !!z[5])")
    pruefe('Entfernt: archiviert, nicht gelöscht – nur die neue Liste ist jetzt nach älteren Stichworten eingeordnet', archiviert == [True], str(archiviert))

    # „Neu einlesen“: dieselbe Datei – die App ersetzt ihre Summen, der Hinweis verschwindet
    with page.expect_file_chooser() as wahl:
        page.locator('[data-veraltet=AHV] [data-action=neu-einlesen]').click()
    wahl.value.set_files(files=[datei])
    page.wait_for_selector('.toast >> text=neu eingeordnet', timeout=10000)
    page.wait_for_function("() => !document.querySelector('[data-veraltet=AHV]')", timeout=10000)
    pruefe('„Neu einlesen“ öffnet die Dateiauswahl, ordnet neu ein, der Hinweis ist weg', 'Feste' not in page.locator('[data-grafik=konto-ahv-kategorien]').inner_text())
    ctx.close()

    # „Sehr groß“: das Fenster steht nicht über
    ctx, page, meldungen2 = neue_seite(browser, basis, 'handy', 'sehr-gross')
    oeffnen(page, '#/finanzen')
    page.wait_for_selector(knopf, timeout=10000)
    page.locator(knopf).click()
    page.wait_for_selector('.modal .sw-zeile', timeout=10000)
    page.locator('.modal .sw-zeile.leer [name=stichworte]').fill('Getränke')
    ue = fenster_ueberstand(page)
    pruefe('Fenster „Stichworte“ bei 375 px und „Sehr groß“: nichts steht über', ue['scroll'] <= ue['sichtbar'] + 1 and not ue['beispiele'], str(ue))
    if bilder:
        page.wait_for_timeout(400)  # nach dem Einblenden
        page.screenshot(path=str(bilder / 'handy-sehr-gross-stichworte.png'))
    blockiert = page.evaluate('() => window.fbApp.nachbau.blockiert')
    pruefe('Stichworte: keine Anfrage blockiert, keine Konsolenfehler', not blockiert and not meldungen and not meldungen2, f'{blockiert} {meldungen[:2]} {meldungen2[:2]}')
    ctx.close()
    shutil.rmtree(ordner, ignore_errors=True)


def finanzzugang_pruefen(browser, basis, bilder):
    """Aktivenvorstand (V30): dieselbe App ohne Finanzen; Einrichtung trennt die Finanzen in eine eigene Tabelle"""
    ctx, page, meldungen = neue_seite(browser, basis, 'handy')
    oeffnen(page, '#/mehr')
    pruefe('Mehr: mit Zugang steht „Finanzen“ im Menü', page.locator('.menu-item[href="#/finanzen"]').is_visible())
    page.click('[data-action=demo-ansicht]')
    page.wait_for_function("() => document.body.classList.contains('ohne-finanzen') && document.querySelector('.kpi')", timeout=10000)
    pruefe('Aktivenvorstand: Cockpit ohne Kassenstände, sonst wie immer', 'KASSE' not in page.inner_text('[data-kpis]').upper() and page.locator('.kpi').count() == 4
           and page.locator('.kpi[href="#/vermietungen"]').count() == 1, page.inner_text('[data-kpis]'))
    page.wait_for_timeout(400)
    pruefe('… keine einzige Anfrage an die Finanzen außer der Frage nach dem Zugang', page.evaluate(
        "() => window.fbApp.nachbau.anfragen.filter((a) => /demo-(vorstand-)?finanzen/.test(a.url)).every((a) => a.url.endsWith('demo-vorstand-finanzen?fields=spreadsheetId'))"))
    if bilder:
        page.screenshot(path=str(bilder / 'handy-aktivenvorstand-cockpit.png'), full_page=True)
    oeffnen(page, '#/mehr')
    pruefe('… „Mehr“ ohne Finanzen, mit Vermietungen, ohne Einrichtung', not page.locator('.menu-item[href="#/finanzen"]').is_visible()
           and page.locator('.menu-item[href="#/vermietungen"]').is_visible() and page.locator('.menu-item[href="#/einrichtung"]').count() == 0)
    page.evaluate("() => { location.hash = '#/finanzen'; }")
    page.wait_for_selector('[data-inhalt] .notice', timeout=8000)
    inhalt = page.inner_text('[data-inhalt]')
    pruefe('… Adresse der Finanzen direkt: Hinweis, keine Zahl', 'Kein Zugang zu den Finanzen' in inhalt and '€' not in inhalt and page.locator('[data-kasse]').count() == 0, inhalt)
    oeffnen(page, '#/vermietungen')
    pruefe('… Vermietungen da', page.locator('.room').count() > 0)
    oeffnen(page, '#/aufgaben')
    page.locator('[data-action=neu], [data-action=neue-aufgabe]').first.click()
    page.locator('.modal input[name^=titel]').first.fill('Vom Aktivenvorstand')
    dialog_speichern(page)
    page.wait_for_selector('text=Vom Aktivenvorstand', timeout=8000)
    pruefe('… Aufgabe anlegen geht', True)
    ueber = ueberstand(page)
    pruefe('… kein Überstand', ueber['breite'] <= ueber['fenster'] and not ueber['beispiele'], str(ueber))
    # Zugang entzogen, während die App läuft: Finanzen verschwinden sofort
    oeffnen(page, '#/mehr')
    page.click('[data-action=demo-ansicht]')
    page.wait_for_function("() => !document.body.classList.contains('ohne-finanzen') && document.querySelectorAll('.kpi').length === 6", timeout=10000)
    pruefe('Wieder mit Finanzen: Kassenstände da', 'KASSE AHV' in page.inner_text('[data-kpis]').upper())
    page.evaluate('() => window.fbApp.finanzenSetzen(false)')
    page.wait_for_function("() => document.querySelectorAll('.kpi').length === 4", timeout=8000)
    pruefe('Zugang entzogen: Kassenstände verschwinden ohne Neustart', 'KASSE' not in page.inner_text('[data-kpis]').upper())
    pruefe('Aktivenvorstand: keine Anfrage blockiert', not page.evaluate('() => window.fbApp.nachbau.blockiert'))
    pruefe('Aktivenvorstand: keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()

    # Computer: der Menüpunkt oben fehlt
    ctx, page, meldungen = neue_seite(browser, basis, 'computer')
    pruefe('Computer: „Finanzen“ oben im Menü', page.locator('.topnav a[data-nav=finanzen]').is_visible())
    page.evaluate("() => window.fbApp.demoAnsicht(true)")
    page.wait_for_function("() => document.body.classList.contains('ohne-finanzen') && document.querySelector('.kpi')", timeout=10000)
    pruefe('… für den Aktivenvorstand nicht', not page.locator('.topnav a[data-nav=finanzen]').is_visible() and page.locator('.topnav a[data-nav=vermietungen]').is_visible())
    ctx.close()

    # Umzug: Stand von vor V30 herstellen (alles in „Vorstand-Daten“), trennen, prüfen – bei 375 px und „Sehr groß“
    ctx, page, meldungen = neue_seite(browser, basis, 'klein', schrift='sehr-gross')
    page.evaluate("""() => {
      const t = window.fbApp.nachbau.daten.tabellen;
      const f = t['demo-vorstand-finanzen'];
      Object.assign(t['demo-vorstand-daten'], { Kontoauszuege: f.Kontoauszuege, Stichworte: f.Stichworte });
      delete t['demo-vorstand-finanzen'];
      window.fbApp.cfg.finanzDaten = '';
    }""")
    oeffnen(page, '#/einrichtung')
    page.click('[data-action=pruefen]')
    page.wait_for_selector('[data-ergebnis] .notice', timeout=8000)
    pruefe('Einrichtung vor dem Trennen: warnt vor der Freigabe', 'Finanzen trennen' in page.locator('[data-ergebnis] li.res-err', has_text='Vorstand-Finanzen').inner_text())
    page.click('[data-action=finanzen-trennen]')
    page.click('.modal-foot .btn-primary')
    page.wait_for_selector('[data-neu-finanzen] .notice-green', timeout=10000)
    pruefe('Getrennt: beide IDs eingetragen, vier Schritte', page.input_value('input[name=finanzDaten]').startswith('tab') and page.input_value('input[name=vorstandDaten]').startswith('tab')
           and page.locator('[data-schritte] li').count() == 4, page.inner_text('[data-neu-finanzen]'))
    ueber = ueberstand(page)
    pruefe('… Schritte bei 375 px „Sehr groß“ ohne Überstand', ueber['breite'] <= ueber['fenster'] and not ueber['beispiele'], str(ueber))
    if bilder:
        page.locator('[data-neu-finanzen]').scroll_into_view_if_needed()
        page.screenshot(path=str(bilder / 'klein-finanzen-trennen.png'))
    page.click('[data-action=pruefen]')
    page.wait_for_function("() => /alle 7 Blätter/.test(document.querySelector('[data-ergebnis]')?.textContent || '')", timeout=8000)
    ergebnis = page.inner_text('[data-ergebnis]')
    pruefe('… Prüfung danach: beide Tabellen passen', 'alle 3 Blätter' in ergebnis and page.locator('[data-ergebnis] li.res-ok', has_text='Vorstand-Finanzen').count() == 1, ergebnis[:300])
    pruefe('Trennen: keine Anfrage blockiert', not page.evaluate('() => window.fbApp.nachbau.blockiert'), str(page.evaluate('() => window.fbApp.nachbau.blockiert')))
    pruefe('Trennen: keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()


def fenster_ueberstand(page):
    return page.evaluate("""() => {
      const vw = document.documentElement.clientWidth;
      const m = document.querySelector('.modal');
      const bad = [...document.querySelectorAll('.modal *')].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && (b.right > vw + 1 || b.left < -1);
      });
      return { scroll: m.scrollWidth, sichtbar: m.clientWidth, beispiele: bad.slice(0, 3).map((e) => e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0]) };
    }""")


def fenster_pruefen(browser, basis, bilder):
    """Die großen Fenster (V15) bei 375 px und Schriftstufe „Sehr groß“: nichts steht seitlich über"""
    ctx, page, meldungen = neue_seite(browser, basis, 'klein', 'sehr-gross')
    ok_fenster = lambda u: u['scroll'] <= u['sichtbar'] + 1 and not u['beispiele']
    oeffnen(page, '#/sitzungen')
    page.click('[data-action=neu]')
    page.wait_for_selector('.modal textarea[name=tops]')
    page.click('.modal [data-einfuegen=standard]')
    u = fenster_ueberstand(page)
    pruefe('375 px „Sehr groß“: Fenster „Neue Sitzung“ ohne Überstand', ok_fenster(u), str(u))
    if bilder:
        page.wait_for_timeout(300)
        page.screenshot(path=str(bilder / 'klein-sehr-gross-neue-sitzung.png'))
    verwerfen(page)
    oeffnen(page, '#/sitzung/s3')
    page.click('[data-action=protokoll]')
    page.wait_for_selector('.modal .pf')
    t0 = page.locator('.modal [data-t="0"]')
    t0.locator('[data-b="0"] [data-f=text]').fill('Beschluss mit langem Wortlaut, damit die Zeile umbricht')
    t0.locator('[data-a="0"] [data-f=titel]').fill('Aufgabe mit langem Titel, damit die Zeile umbricht')
    t0.scroll_into_view_if_needed()
    u = fenster_ueberstand(page)
    pruefe('375 px „Sehr groß“: Protokoll-Fenster mit Beschluss und Aufgabe ohne Überstand', ok_fenster(u), str(u))
    if bilder:
        page.wait_for_timeout(300)
        page.screenshot(path=str(bilder / 'klein-sehr-gross-protokoll.png'))
    pruefe('375 px „Sehr groß“: Knöpfe des Protokoll-Fensters in einer Zeile',
           page.evaluate("() => new Set([...document.querySelectorAll('.modal-foot .btn')].map((b) => Math.round(b.getBoundingClientRect().top))).size") == 1)
    page.locator('.modal-foot .btn-ghost', has_text='Später').click()
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=8000)
    page.evaluate("() => Object.keys(localStorage).filter((k) => k.startsWith('fbv.entwurf.')).forEach((k) => localStorage.removeItem(k))")
    oeffnen(page, '#/aufgaben')
    page.click('[data-action=neu]')
    page.locator('.modal .af-zeile [name=titel]').first.fill('Aufgabe mit langem Titel, damit die Zeile umbricht')
    u = fenster_ueberstand(page)
    pruefe('375 px „Sehr groß“: Aufgaben-Fenster ohne Überstand', ok_fenster(u), str(u))
    if bilder:
        page.wait_for_timeout(300)
        page.screenshot(path=str(bilder / 'klein-sehr-gross-aufgaben.png'))
    verwerfen(page)
    oeffnen(page, '#/mitglieder')
    page.fill('[data-suche]', 'Bemerkung')
    page.fill('[data-suche]', 'Post bitte')  # Person mit „Weitere Angaben“
    page.wait_for_timeout(200)
    page.locator('[data-treffer] .person-open').first.click()
    page.wait_for_selector('.modal .angaben')
    u = fenster_ueberstand(page)
    pruefe('375 px „Sehr groß“: Angaben zu einem Mitglied ohne Überstand', ok_fenster(u), str(u))
    if bilder:
        page.wait_for_timeout(300)
        page.screenshot(path=str(bilder / 'klein-sehr-gross-mitglied.png'))
    page.keyboard.press('Escape')
    page.wait_for_selector('.modal-backdrop', state='detached', timeout=5000)
    page.fill('[data-suche]', '')
    page.locator('[data-chip=gruppe]', has_text='Aktivitas').first.click()
    page.locator('[data-chip=auswahl]', has_text='Geburtstag in 30 Tagen').first.click()
    page.wait_for_timeout(200)
    u = ueberstand(page)
    pruefe('375 px „Sehr groß“: Mitglieder mit Filtern ohne Überstand', u['breite'] <= u['fenster'] + 1 and not u['beispiele'], str(u))
    page.click('[data-dekaden=aktiv]')
    page.wait_for_timeout(200)
    u = ueberstand(page)
    pruefe('375 px „Sehr groß“: Dekaden aufgeklappt ohne Überstand', u['breite'] <= u['fenster'] + 1 and not u['beispiele'], str(u))
    page.locator('[data-chip=auswahl]', has_text='Ohne Anschrift').first.click()
    page.wait_for_timeout(200)
    sichtbar = page.evaluate("""() => { const r = document.querySelector('[aria-label=Auswahl]'), c = r.querySelector('[aria-pressed=true]');
      const a = r.getBoundingClientRect(), b = c.getBoundingClientRect(); return b.left >= a.left - 1 && b.right <= a.right + 1; }""")
    pruefe('375 px „Sehr groß“: gewählter Chip rechts außen bleibt sichtbar', sichtbar)
    if bilder:
        page.screenshot(path=str(bilder / 'klein-sehr-gross-mitglieder-filter.png'))
    pruefe('Fenster bei 375 px: keine Konsolenfehler', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()


def anmeldeseite(browser, basis, bilder):
    ctx, page, meldungen = neue_seite(browser, basis, 'handy', demo=False)
    client_id = re.search(r"googleClientId:\s*'([^']*)'", (ROOT / 'config.js').read_text(encoding='utf8'))
    if client_id and client_id.group(1):
        pruefe('Anmeldeseite: „Mit Google anmelden“ (Client-ID in config.js)', page.locator('.login .google-btn').count() == 1)
    else:
        pruefe('Anmeldeseite: Hinweis ohne Client-ID', page.locator('.login .notice-gold').count() == 1)
    oeffnen(page, '#/einrichtung')
    quelle = page.inner_text('[data-quelle]').strip()
    weiter = page.inner_text('[data-weiterleitung]').strip()
    pruefe('Einrichtung ohne Anmeldung: JavaScript-Quelle ohne Pfad', quelle == basis.rstrip('/'), quelle)
    pruefe('Einrichtung ohne Anmeldung: Weiterleitungs-URI mit Schrägstrich', weiter == basis, weiter)
    oeffnen(page, '#/')
    if bilder:
        page.screenshot(path=str(bilder / 'handy-anmeldung.png'), full_page=True)
    page.click('[data-action=demo]')
    page.wait_for_selector('.kpis', timeout=10000)
    pruefe('Demo startet von der Anmeldeseite', page.locator('.demo-bar').count() == 1)
    oeffnen(page, '#/einrichtung')
    pruefe('keine Konsolenfehler auf der Anmeldeseite', not meldungen, '; '.join(meldungen[:3]))
    ctx.close()


# ---------------------------------------------------------------- Google-Modus ohne Google
# Für die Anmeldung mit config_vorstand.json: Sitzung vorgetäuscht, Antworten der Google-Schnittstellen von Playwright.
# Alles erfunden (@beispiel.de); die Domain kommt zur Laufzeit aus config.js.
SCOPES = ' '.join(['openid'] + [f'https://www.googleapis.com/auth/{s}' for s in
                                ('drive.readonly', 'spreadsheets', 'calendar.events', 'directory.readonly')])
KONFIG_GUT = {'admins': ['admin@beispiel.de'], 'vorstandDaten': 'tabelle-beispiel-123', 'vorstandskalender': 'vorstand@beispiel.de'}
DRIVE = {
    'konfig-beispiel-1234567': ({'id': 'konfig-beispiel-1234567', 'name': 'config_vorstand.json', 'mimeType': 'application/json',
                                 'size': '200', 'driveId': 'ablage-beispiel'}, KONFIG_GUT),
    'ordner-beispiel-1234567': ({'id': 'ordner-beispiel-1234567', 'name': 'Vorstand', 'mimeType': 'application/vnd.google-apps.folder'}, None),
    'geloescht-beispiel-123': ({'id': 'geloescht-beispiel-123', 'name': 'config_vorstand.json', 'mimeType': 'application/json',
                                'size': '200', 'driveId': 'ablage-beispiel', 'trashed': True}, KONFIG_GUT),
}
CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*'}


def google_antwort(route):
    req = route.request
    if req.method == 'OPTIONS':
        return route.fulfill(status=204, headers=CORS)
    m = re.search(r'/drive/v3/files/([\w-]+)', req.url)
    if m and m.group(1) in DRIVE:
        meta, inhalt = DRIVE[m.group(1)]
        return route.fulfill(status=200, headers=CORS, content_type='application/json',
                             body=json.dumps(inhalt if 'alt=media' in req.url else meta))
    if m:
        return route.fulfill(status=404, headers=CORS, content_type='application/json',
                             body=json.dumps({'error': {'code': 404, 'message': 'File not found', 'status': 'NOT_FOUND'}}))
    return route.fulfill(status=200, headers=CORS, content_type='application/json', body='{}')


def google_seite(browser, basis, vorab=None):
    hd = re.search(r"workspaceDomain:\s*'([^']*)'", (ROOT / 'config.js').read_text(encoding='utf8'))
    ctx = kontext(browser, locale='de-DE', timezone_id='Europe/Berlin', **GERAETE['handy'])
    # eigene Ausgangslage: eine privateConfigId aus dem echten config.js gilt hier nicht
    oeffentlich = re.sub(r"privateConfigId:\s*'[^']*'", "privateConfigId: ''", (ROOT / 'config.js').read_text(encoding='utf8'))
    ctx.route(lambda url: urlparse(url).path == '/config.js',
              lambda route: route.fulfill(status=200, content_type='text/javascript', body=oeffentlich))
    werte = {
        'fbv.schrift': 'normal',
        'fbv.mode': 'google',
        'fbv.token': {'access_token': 'test-token', 'scope': SCOPES},
        'fbv.user': {'email': 'admin@beispiel.de', 'name': 'Test Admin', 'photo': '', 'firstName': 'Test', 'hd': hd.group(1) if hd else ''},
        **(vorab or {}),
    }
    # nur beim ersten Laden: Neu laden soll zeigen, was die App selbst gespeichert oder gelöscht hat
    ctx.add_init_script(f"""(() => {{
      if (!location.protocol.startsWith('http') || sessionStorage.getItem('test.vorab')) return;
      sessionStorage.setItem('test.vorab', '1');
      const werte = {json.dumps(werte)};
      werte['fbv.token'].expires_at = Date.now() + 3600e3;
      for (const [k, v] of Object.entries(werte)) localStorage.setItem(k, JSON.stringify(v));
    }})();""")
    ctx.route(re.compile(r'^https://[a-z0-9.-]*googleapis\.com/'), google_antwort)
    page = ctx.new_page()
    meldungen = []
    page.on('console', lambda m: meldungen.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: meldungen.append(str(e)))
    page.goto(basis + '?nosw#/')
    page.wait_for_selector('.main .view', timeout=15000)
    return ctx, page, meldungen


def lokal(page):
    return page.evaluate("() => JSON.parse(localStorage.getItem('fbv.configOverride') || 'null')")


def konfig_anmeldung(browser, basis, bilder):
    # 1. Drive-ID auf dem Gerät, unter der das Konto nichts lesen kann → „Kein Zugang“, Rückweg auf der Anmeldeseite
    ctx, page, meldungen = google_seite(browser, basis, {'fbv.configOverride': {'privateConfigId': 'fehlt-beispiel-1234567', 'adressenBlatt': 'bleibt'}})
    pruefe('falsche Drive-ID: Anmeldung scheitert mit „Kein Zugang“', page.locator('.login .notice-red h3').inner_text().strip() == 'Kein Zugang')
    pruefe('falsche Drive-ID: Rückweg angeboten', page.locator('[data-action=lokal-zurueck]').count() == 1)
    if bilder:
        page.screenshot(path=str(bilder / 'handy-anmeldung-rueckweg.png'), full_page=True)
    with page.expect_navigation():
        page.click('[data-action=lokal-zurueck]')
    page.wait_for_selector('.login .google-btn', timeout=15000)
    pruefe('Rückweg: nur die Drive-ID entfernt, übrige Einträge bleiben', lokal(page) == {'adressenBlatt': 'bleibt'}, str(lokal(page)))
    pruefe('Rückweg: danach wieder die normale Anmeldeseite', page.locator('.login .notice-red, [data-action=lokal-zurueck]').count() == 0)
    ctx.close()

    # 2. Einrichtung: neue Drive-ID wird erst probegelesen – eine falsche wird nicht übernommen
    ctx, page, meldungen = google_seite(browser, basis)
    oeffnen(page, '#/einrichtung')
    pruefe('Google-Modus ohne config_vorstand.json: Einrichtung offen', page.locator('[data-action=uebernehmen]').count() == 1)
    pruefe('Einrichtung: wer zuerst einrichtet, steht schon unter Admins', page.input_value('[name=admins]') == 'admin@beispiel.de',
           page.input_value('[name=admins]'))
    page.fill('[name=vorstandDaten]', 'tabelle-beispiel-123')
    page.fill('[name=vorstandskalender]', 'vorstand@beispiel.de')
    page.fill('[name=admins]', '')
    page.click('[data-action=privat]')
    page.wait_for_selector('[data-probe] .notice-red', timeout=8000)
    pruefe('ohne Admins: config_vorstand.json wird nicht heruntergeladen', 'admins' in page.inner_text('[data-probe]'), page.inner_text('[data-probe]'))
    page.fill('[name=admins]', 'admin@beispiel.de')
    with page.expect_download() as laden:
        page.click('[data-action=privat]')
    pruefe('vollständig: config_vorstand.json wird heruntergeladen', laden.value.suggested_filename == 'config_vorstand.json'
           and page.locator('[data-probe] .notice-red').count() == 0)

    def uebernehmen(eingabe):
        page.fill('[name=vorstandDaten]', 'tabelle-beispiel-123')
        page.fill('[name=vorstandskalender]', 'vorstand@beispiel.de')
        page.fill('[name=privateConfigId]', eingabe)
        page.click('[data-action=uebernehmen]')

    uebernehmen('https://drive.google.com/file/d/fehlt-beispiel-1234567/view?usp=sharing')
    page.wait_for_selector('[data-probe] .notice-red', timeout=8000)
    pruefe('Probe: nicht lesbare Datei – erklärt, nichts übernommen',
           'keine Datei lesbar' in page.inner_text('[data-probe]') and lokal(page) is None, page.inner_text('[data-probe]'))
    uebernehmen('https://drive.google.com/drive/folders/ordner-beispiel-1234567')
    page.wait_for_function("() => /Ordner/.test(document.querySelector('[data-probe]')?.textContent || '')", timeout=8000)
    pruefe('Probe: Ordner-Link statt Datei – eigener Hinweis, nichts übernommen', lokal(page) is None)
    uebernehmen('https://drive.google.com/file/d/geloescht-beispiel-123/view')
    page.wait_for_function("() => /Papierkorb/.test(document.querySelector('[data-probe]')?.textContent || '')", timeout=8000)
    pruefe('Probe: Datei im Papierkorb – eigener Hinweis, nichts übernommen', lokal(page) is None)
    if bilder:
        page.screenshot(path=str(bilder / 'handy-einrichtung-probe.png'), full_page=True)
    u = ueberstand(page)
    pruefe('Probe: kein Überstand', u['breite'] <= u['fenster'] + 1 and not u['beispiele'], str(u))
    page.fill('[name=privateConfigId]', 'konfig-beispiel-1234567')
    page.click('[data-action=pruefen]')
    page.wait_for_selector('[data-ergebnis] .res-status', timeout=10000)
    zeile = page.locator('[data-ergebnis] .res-status > li', has_text='config_vorstand.json:')
    pruefe('„Verbindung prüfen“ prüft auch config_vorstand.json', zeile.count() == 1 and 'lesbar und gültig' in zeile.inner_text(),
           zeile.inner_text() if zeile.count() else 'keine Zeile')
    with page.expect_navigation(timeout=10000):
        uebernehmen('https://drive.google.com/file/d/konfig-beispiel-1234567/view')
    pruefe('Probe: gültige Datei in der Ablage – übernommen', (lokal(page) or {}).get('privateConfigId') == 'konfig-beispiel-1234567', str(lokal(page)))
    ctx.close()

    # 3. Leeres Feld „Admins“ auf dem Gerät gespeichert, Admins stehen in config_vorstand.json → trotzdem Admin
    ctx, page, meldungen = google_seite(browser, basis, {'fbv.configOverride': {
        'privateConfigId': 'konfig-beispiel-1234567', 'admins': [], 'vorstandGruppe': '', 'vorstandDaten': 'tabelle-beispiel-123'}})
    pruefe('gültige config_vorstand.json: angemeldet', page.locator('.login').count() == 0)
    oeffnen(page, '#/einrichtung')
    pruefe('leere Admins auf dem Gerät verdrängen die aus config_vorstand.json nicht', page.locator('[data-action=pruefen]').count() == 1
           and page.input_value('[name=admins]') == 'admin@beispiel.de')
    ctx.close()


class WiePages(Leise):
    """Wie GitHub Pages: 10 Minuten im Browser wiederverwendbar; zählt die Anfragen"""
    anfragen = []

    def end_headers(self):
        self.send_header('Cache-Control', 'max-age=600')
        super().end_headers()

    def do_GET(self):
        WiePages.anfragen.append(self.path)
        super().do_GET()


def versionswechsel(browser):
    """Service Worker wie veröffentlicht (ohne Entwicklungsmodus): App aus dem Speicher, offline, neue Version (V18), Wechsel
    während Seiten laufen (V29)"""
    ziel = Path(tempfile.mkdtemp(prefix='fbv-sw-')) / 'app'
    ziel.mkdir(parents=True)
    for f in ['index.html', 'manifest.webmanifest', 'sw.js', 'config.js']:
        shutil.copy(ROOT / f, ziel / f)
    for d in ['css', 'js', 'assets', 'tools']:
        shutil.copytree(ROOT / d, ziel / d)

    def veroeffentlichen(version, marke=None):
        if marke:
            boot = ziel / 'js' / 'boot.js'
            boot.write_text(boot.read_text(encoding='utf-8') + f"\nwindow.__marke = '{marke}';\n", encoding='utf-8')
            # auch in einem Modul, das die App erst bei Bedarf lädt (V29)
            spaet = ziel / 'js' / 'views' / 'stichworte.js'
            text = re.sub(r"\nexport const __marke = '[^']*';\n", '', spaet.read_text(encoding='utf-8'))
            spaet.write_text(text + f"\nexport const __marke = '{marke}';\n", encoding='utf-8')
        subprocess.run([sys.executable, str(ziel / 'tools' / 'update_sw.py'), '--version', version], check=True, capture_output=True)
        sw = ziel / 'sw.js'
        sw.write_text(re.sub(r"const DEV = [^\n]*;", "const DEV = false;", sw.read_text(encoding='utf-8'), count=1), encoding='utf-8')

    veroeffentlichen('v1')
    with socketserver.ThreadingTCPServer(('127.0.0.1', 0), partial(WiePages, directory=str(ziel))) as httpd:
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        basis = f'http://127.0.0.1:{httpd.server_address[1]}/'
        ctx = kontext(browser, **GERAETE['handy'], locale='de-DE')
        ctx.add_init_script("localStorage.setItem('fbv.mode', JSON.stringify('demo'));")
        try:
            page = ctx.new_page()
            page.goto(basis + '#/')
            page.wait_for_selector('.kpi', timeout=30000)
            page.wait_for_function('() => !!navigator.serviceWorker.controller', timeout=30000)
            page.wait_for_timeout(500)
            WiePages.anfragen.clear()
            zweite = ctx.new_page()
            zweite.goto(basis + '#/sitzungen')
            zweite.wait_for_selector('.main .view .card', timeout=30000)
            pruefe('Service Worker: erneutes Öffnen ohne Anfrage an den Server (außer sw.js)',
                   all(a.startswith('/sw.js') for a in WiePages.anfragen), str(WiePages.anfragen))
            zweite.close()
            veroeffentlichen('v2', 'v2')
            page.evaluate('() => navigator.serviceWorker.getRegistration().then((r) => r.update())')
            page.wait_for_selector('text=Neue Version der App verfügbar', timeout=30000)
            pruefe('Service Worker: neue Version gefunden, Seite läuft weiter mit der alten', page.evaluate('() => window.__marke === undefined'))
            dritte = ctx.new_page()
            dritte.goto(basis + '#/aufgaben')
            dritte.wait_for_selector('.main .view', timeout=30000)
            pruefe('Service Worker: weiteres Fenster noch mit der alten (keine gemischten Fassungen)', dritte.evaluate('() => window.__marke === undefined'))
            dritte.close()
            with page.expect_navigation(timeout=15000):
                page.get_by_role('button', name='Neu laden').first.click()
            page.wait_for_selector('.kpi', timeout=30000)
            pruefe('Service Worker: „Neu laden“ wechselt auf die neue Version', page.evaluate("() => window.__marke === 'v2'"))
            page.wait_for_function("() => caches.keys().then((k) => !k.includes('fbv-v1'))", timeout=15000)
            pruefe('Service Worker: alter Speicher aufgeräumt', sorted(page.evaluate('() => caches.keys()')) == ['fbv-seiten', 'fbv-v2'])
            ctx.set_offline(True)
            offline = ctx.new_page()
            offline.goto(basis + '#/termine')
            offline.wait_for_selector('.main .view', timeout=30000)
            pruefe('Service Worker: offline startet die App aus dem Speicher', offline.evaluate("() => window.__marke === 'v2'"))
            offline.close()
            ctx.set_offline(False)
            # Nächste Version: im Hintergrund geladen, beim nächsten Öffnen übernimmt sie von selbst (nur ein Fenster offen)
            veroeffentlichen('v3', 'v3')
            page.evaluate('() => navigator.serviceWorker.getRegistration().then((r) => r.update())')
            page.wait_for_selector('text=Neue Version der App verfügbar', timeout=30000)
            page.reload()
            page.wait_for_function("() => window.__marke === 'v3'", timeout=20000)
            page.wait_for_selector('.kpi', timeout=30000)
            pruefe('Service Worker: beim nächsten Öffnen übernimmt die neue Version von selbst', page.evaluate("() => window.__marke === 'v3'"))
            # V29: Die neue Version übernimmt, während Seiten laufen (etwa „Neu laden“ in einem anderen Fenster oder ein zu
            # spät gemeldeter Wechsel) – jede offene Seite lädt bis zum Neuladen weiter nur Dateien ihrer Version nach
            veroeffentlichen('v4', 'v4')
            page.evaluate('() => navigator.serviceWorker.getRegistration().then((r) => r.update())')
            page.wait_for_selector('text=Neue Version der App verfügbar', timeout=30000)
            zweite = ctx.new_page()
            zweite.goto(basis + '#/aufgaben')
            zweite.wait_for_selector('.main .view', timeout=30000)
            # Die zweite möchte beim Start übernehmen, aber die erste ist noch offen: nur der Hinweis
            zweite.wait_for_selector('text=Neue Version der App verfügbar', timeout=15000)
            zweite.evaluate('() => { window.__vorher = navigator.serviceWorker.controller; }')
            page.evaluate("""() => new Promise((fertig) => {
              navigator.serviceWorker.addEventListener('controllerchange', fertig, { once: true });
              navigator.serviceWorker.getRegistration().then((r) => r.waiting.postMessage('skipWaiting'));
            })""")
            zweite.wait_for_function('() => navigator.serviceWorker.controller !== window.__vorher', timeout=15000)
            nachgeladen = "() => import('./js/views/stichworte.js').then((m) => m.__marke)"
            pruefe('Service Worker: Wechsel, während die Seite läuft – sie bleibt bei ihrer Version', page.evaluate("() => window.__marke === 'v3'"))
            pruefe('… und lädt Module nur aus ihr nach (nie gemischt)', page.evaluate(nachgeladen) == 'v3')
            pruefe('… auch eine weitere offene Seite', zweite.evaluate(nachgeladen) == 'v3')
            page.goto(basis + '#/finanzen')
            page.wait_for_selector('.main .view .card', timeout=30000)
            pruefe('… die Seite läuft dabei weiter', page.evaluate("() => window.__marke === 'v3'") and page.locator('text=Etwas ist schiefgelaufen').count() == 0)
            dritte = ctx.new_page()
            dritte.goto(basis + '#/termine')
            dritte.wait_for_selector('.main .view', timeout=30000)
            pruefe('Service Worker: neue Seite nach dem Wechsel ganz mit der neuen Version',
                   dritte.evaluate("() => window.__marke === 'v4'") and dritte.evaluate(nachgeladen) == 'v4')
            pruefe('… alter Speicher bleibt, solange alte Seiten offen sind', 'fbv-v3' in page.evaluate('() => caches.keys()'))
            zweite.close()
            page.reload()
            page.wait_for_function("() => window.__marke === 'v4'", timeout=20000)
            page.wait_for_selector('.main .view .card', timeout=30000)
            pruefe('Service Worker: nach dem Neuladen die neue Version – auch was die alte Seite schon geladen hatte',
                   page.evaluate(nachgeladen) == 'v4')
            page.wait_for_function("() => caches.keys().then((k) => !k.includes('fbv-v3'))", timeout=15000)
            pruefe('… und der alte Speicher weg, sobald keine alte Seite mehr offen ist', 'fbv-v4' in page.evaluate('() => caches.keys()'))
            dritte.close()
        finally:
            ctx.close()
            httpd.shutdown()
    shutil.rmtree(ziel.parent, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--bilder', default=str(ROOT / 'tests' / 'ausgabe'))
    ap.add_argument('--chrome', default='/usr/bin/google-chrome', help='Pfad zu Chrome; ohne gültigen Pfad (z. B. „eigenes“) Playwrights Chromium')
    args = ap.parse_args()
    bilder = Path(args.bilder) if args.bilder else None
    if bilder:
        bilder.mkdir(parents=True, exist_ok=True)
    with server() as basis, sync_playwright() as p:
        start = {'executable_path': args.chrome} if args.chrome and Path(args.chrome).is_file() else {}
        browser = p.chromium.launch(args=['--no-sandbox'], **start)
        for geraet in GERAETE:
            seiten_pruefen(browser, basis, geraet, 'normal', bilder)
        seiten_pruefen(browser, basis, 'handy', 'sehr-gross', bilder)
        seiten_pruefen(browser, basis, 'tablet', 'sehr-gross', bilder)
        ablaeufe(browser, basis, bilder)
        mitglieder_pruefen(browser, basis, bilder)
        grafiken_pruefen(browser, basis, bilder)
        finanzen_pruefen(browser, basis, bilder)
        kontoauszug_pruefen(browser, basis, bilder)
        umsaetze_pruefen(browser, basis, bilder)
        stichworte_pruefen(browser, basis, bilder)
        finanzzugang_pruefen(browser, basis, bilder)
        konto_pruefen(browser, basis, bilder)
        struktur_pruefen(browser, basis, bilder)
        intro_pruefen(browser, basis, bilder)
        fenster_pruefen(browser, basis, bilder)
        anmeldeseite(browser, basis, bilder)
        konfig_anmeldung(browser, basis, bilder)
        versionswechsel(browser)
        browser.close()
    print(f'Klicktest: {ok} bestanden, {len(fehler)} fehlgeschlagen')
    sys.exit(1 if fehler else 0)


if __name__ == '__main__':
    main()
