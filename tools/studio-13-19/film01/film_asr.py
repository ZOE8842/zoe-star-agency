"""FILM-01 Qualitaetspruefung Sprecher: Erkennung mit Whisper small (lokal, vorhandener Cache) und Vergleich mit dem Sprechertext.
Misst Verstaendlichkeit grob (Aehnlichkeit Text/Erkennung). Aufruf (venv_seedvc): python film_asr.py <arbeitsordner>"""
import difflib
import json
import os
import re
import sys
from pathlib import Path

os.environ['HF_HUB_OFFLINE'] = '1'
import soundfile as sf
import torch
import torchaudio
from transformers import pipeline

CACHE = Path(r'C:\ZOE_RENDER\tools\seedvc\seed-vc-main\checkpoints\hf_cache\models--openai--whisper-small\snapshots')


def norm(t):
    return re.sub(r'[^a-zA-Zàâçéèêëîïôûùüÿœäöüß ]', '', t.lower()).split()


def main(arbeit):
    arbeit = Path(arbeit).resolve()
    daten = json.loads((arbeit / 'skript.json').read_text(encoding='utf-8'))
    modell = next(CACHE.iterdir())
    asr = pipeline('automatic-speech-recognition', model=str(modell), device=0 if torch.cuda.is_available() else -1)
    ergebnis = []
    for sprache in ('de', 'fr'):
        wav, rate = sf.read(str(arbeit / 'audio' / f'sprecher_{sprache}.wav'), dtype='float32')
        if wav.ndim > 1:
            wav = wav.mean(axis=1)
        wav16 = torchaudio.functional.resample(torch.from_numpy(wav), rate, 16000).numpy()
        erkannt = asr({'raw': wav16, 'sampling_rate': 16000}, generate_kwargs={'language': sprache, 'task': 'transcribe'})['text'].strip()
        soll = daten['sprechertext_' + sprache]
        aehnlich = difflib.SequenceMatcher(None, norm(soll), norm(erkannt)).ratio()
        ergebnis.append(dict(sprache=sprache, soll=soll, erkannt=erkannt, wortaehnlichkeit=round(aehnlich, 2)))
    print(json.dumps(dict(schritt='asr', ergebnis=ergebnis), ensure_ascii=True))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
