"""FILM-01 Schritt Stimme: synthetische Erzaehlerstimme mit VoxCPM2 (Apache-2.0), Voice Design aus einer Textbeschreibung.
Keine Referenzaufnahme, keine Stimmkopie. Nur lokal (HF_HUB_OFFLINE). Ergebnis: audio/sprecher_de.wav und sprecher_fr.wav (48 kHz).
Aufruf (venv_voxcpm): python film_stimme.py <arbeitsordner>"""
import json
import os
import sys
import time
from pathlib import Path

os.environ['HF_HUB_OFFLINE'] = '1'
import soundfile as sf
from voxcpm import VoxCPM

MODELL = r'C:\ZOE_RENDER\modelle\VoxCPM2'
STIMME = '(A calm, warm adult male narrator, relaxed slow pace, clear articulation, low background-free studio sound)'


def main(arbeit):
    arbeit = Path(arbeit)
    daten = json.loads((arbeit / 'skript.json').read_text(encoding='utf-8'))
    ausgabe = arbeit / 'audio'
    ausgabe.mkdir(parents=True, exist_ok=True)
    modell = VoxCPM.from_pretrained(MODELL, load_denoiser=False)
    rate = modell.tts_model.sample_rate
    ergebnis = []
    for sprache, schluessel in (('de', 'sprechertext_de'), ('fr', 'sprechertext_fr')):
        ziel = ausgabe / f'sprecher_{sprache}.wav'
        if ziel.exists():
            continue
        t0 = time.monotonic()
        wav = modell.generate(text=f'{STIMME}{daten[schluessel]}', cfg_value=2.0, inference_timesteps=10)
        sf.write(str(ziel), wav, rate)
        ergebnis.append(dict(sprache=sprache, sekunden_audio=round(len(wav) / rate, 2), rechenzeit_s=round(time.monotonic() - t0, 1), abtastrate=rate))
    print(json.dumps(dict(schritt='stimme', status='ok', ergebnis=ergebnis)))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
