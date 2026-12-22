"""FILM-01 Schritt Text: Skript, Shotliste und Sprechertext mit dem lokalen qwen3:14b (Ollama, nur 127.0.0.1:11435).
Startet den eigenen Ollama-Testserver selbst (Cloud aus, NUM_PARALLEL=1) und beendet ihn am Ende.
Nur synthetische, fiktive Inhalte. Ergebnis: <arbeit>/skript.json. Aufruf: python film_text.py <arbeitsordner> [Eventname]"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

BASIS = Path(r'C:\ZOE_RENDER\ollama')
HOST = '127.0.0.1:11435'
VERBOTEN = re.compile(r'nude|naked|nackt|sex|erotic|celebrity|famous|real person|logo|brand|text overlay|watermark', re.I)

# Feste Beschreibung der Figur: wird von uns (nicht vom Modell) in Szene 2 und 3 eingesetzt, damit sie gleich bleibt
FIGUR = 'a fictional adult woman around 35 with shoulder-length dark wavy hair, fully dressed in a black tailored trouser suit'

SCHEMA = {
    'type': 'object', 'additionalProperties': False,
    'required': ['titel', 'szene1', 'szene2', 'szene3', 'sprechertext_de', 'sprechertext_fr', 'musik'],
    'properties': {k: {'type': 'string'} for k in ['titel', 'szene1', 'szene2', 'szene3', 'sprechertext_de', 'sprechertext_fr', 'musik']},
}


def anfrage(pfad, daten, timeout=110):
    req = urllib.request.Request(f'http://{HOST}{pfad}', json.dumps(daten).encode(), {'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def main(arbeit, event):
    arbeit = Path(arbeit)
    arbeit.mkdir(parents=True, exist_ok=True)
    ziel = arbeit / 'skript.json'
    if ziel.exists():
        print(json.dumps(dict(schritt='text', status='schon vorhanden', datei=str(ziel.name))))
        return 0
    env = dict(os.environ, OLLAMA_HOST=HOST, OLLAMA_NO_CLOUD='1', OLLAMA_MODELS=str(BASIS / 'modelle'), OLLAMA_NUM_PARALLEL='1',
               OLLAMA_MAX_LOADED_MODELS='1', USERPROFILE=str(BASIS / 'home'), HOME=str(BASIS / 'home'))
    server = subprocess.Popen([str(BASIS / 'app' / 'ollama.exe'), 'serve'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(30):
            time.sleep(1)
            try:
                urllib.request.urlopen(f'http://{HOST}/api/version', timeout=2).read()
                break
            except Exception:
                continue
        else:
            raise RuntimeError('Ollama startet nicht')
        auftrag = (
            f'Du schreibst fuer einen 15-Sekunden-Film im Hochformat mit dem Titelthema "{event}". Ablauf (fest): '
            '1) Regen auf Asphalt bei Nacht, warme Spiegelungen, vor einer modernen Konzerthalle, langsame Kamerafahrt zur Tuer. '
            '2) Hinter der Buehne nimmt eine vollstaendig bekleidete fiktive erwachsene Saengerin ein Mikrofon vom Staender (Hand, Metall, Stoff, Spiegel). '
            '3) Dieselbe Saengerin tritt aus dem dunklen Buehnenzugang ins warme Licht, Fokus aufs Publikum, dezenter Applaus. '
            'Gib NUR JSON: titel (kurz, deutsch), szene1, szene2, szene3 (je eine englische Szenenbeschreibung fuer ein Videomodell, 25 bis 40 Woerter, '
            'konkret, ohne Personennamen, ohne Logos, ohne Text im Bild, ohne Beschreibung der Frau selbst), '
            'sprechertext_de (ein ruhiger Erzaehler, hoechstens 26 Woerter, keine Versprechen, keine Termine, keine Behauptungen), '
            'sprechertext_fr (franzoesische Fassung desselben Textes, hoechstens 28 Woerter), '
            'musik (englische Stilbeschreibung fuer ruhige instrumentale Filmmusik, 15 Sekunden, Klavier und warme Streicher, ohne Gesang).'
        )
        antwort = anfrage('/api/generate', dict(model='qwen3:14b', stream=False, think=False, keep_alive='2m', prompt=auftrag, format=SCHEMA,
                                                options=dict(temperature=0.4, num_ctx=2048, num_predict=700)))
        daten = json.loads(antwort['response'])
        fehler = [k for k, v in daten.items() if not v.strip()]
        for k in ('szene1', 'szene2', 'szene3', 'musik'):
            if VERBOTEN.search(daten.get(k, '')):
                fehler.append('verbotenes Wort in ' + k)
        if len(daten.get('sprechertext_de', '').split()) > 30 or len(daten.get('sprechertext_fr', '').split()) > 32:
            fehler.append('Sprechertext zu lang')
        if fehler:
            print(json.dumps(dict(schritt='text', status='ungueltig', fehler=fehler, antwort=daten), ensure_ascii=True))
            return 1
        daten['figur'] = FIGUR
        daten['modell'] = 'qwen3:14b'
        daten['eval_count'] = antwort.get('eval_count')
        ziel.write_text(json.dumps(daten, ensure_ascii=False, indent=1), encoding='utf-8')
        print(json.dumps(dict(schritt='text', status='ok', tokens=antwort.get('eval_count'), titel=daten['titel']), ensure_ascii=True))
        return 0
    finally:
        try:
            anfrage('/api/generate', dict(model='qwen3:14b', keep_alive=0), timeout=10)
        except Exception:
            pass
        server.terminate()
        try:
            server.wait(10)
        except subprocess.TimeoutExpired:
            server.kill()


if __name__ == '__main__':
    sys.exit(main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'Vor dem ersten Ton'))
