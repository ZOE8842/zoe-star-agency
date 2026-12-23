"""FILM-01 Schritt Musik: eigenstaendige instrumentale Filmmusik (15 s) mit ACE-Step 1.5 (MIT-Lizenz), nur lokal.
Aufruf (venv_acestep): python film_musik.py <arbeitsordner>   Ergebnis: audio/musik.*"""
import json
import os
import sys
import time
from pathlib import Path

os.environ['HF_HUB_OFFLINE'] = '1'
PROJEKT = Path(r'C:\ZOE_RENDER\tools\acestep\ACE-Step-1.5-main')
sys.path.insert(0, str(PROJEKT))
from acestep.handler import AceStepHandler
from acestep.inference import GenerationConfig, GenerationParams, generate_music
from acestep.llm_inference import LLMHandler


def main(arbeit):
    arbeit = Path(arbeit).resolve()  # vor dem Wechsel in den ACE-Step-Ordner aufloesen
    os.chdir(PROJEKT)
    daten = json.loads((arbeit / 'skript.json').read_text(encoding='utf-8'))
    ausgabe = arbeit / 'audio'
    ausgabe.mkdir(parents=True, exist_ok=True)
    if any(ausgabe.glob('musik.*')):
        print(json.dumps(dict(schritt='musik', status='schon vorhanden')))
        return 0
    t0 = time.monotonic()
    dit = AceStepHandler()
    llm = LLMHandler()
    dit.initialize_service(project_root=str(PROJEKT), config_path='acestep-v15-turbo', device='cuda')
    llm.initialize(checkpoint_dir=str(PROJEKT / 'checkpoints'), lm_model_path='acestep-5Hz-lm-1.7B', backend='pt', device='cuda')
    params = GenerationParams(caption=daten['musik'], instrumental=True, duration=15.0, inference_steps=8, seed=7)
    config = GenerationConfig(batch_size=1, audio_format='wav')
    tmp = ausgabe / '_musik_tmp'
    ergebnis = generate_music(dit, llm, params, config, save_dir=str(tmp))
    if not ergebnis.success:
        print(json.dumps(dict(schritt='musik', status='fehler', grund=str(ergebnis.error)[:300])))
        return 1
    quelle = Path(ergebnis.audios[0]['path'])
    ziel = ausgabe / ('musik' + quelle.suffix)
    quelle.replace(ziel)
    print(json.dumps(dict(schritt='musik', status='ok', datei=ziel.name, seed=ergebnis.audios[0]['params'].get('seed'), rechenzeit_s=round(time.monotonic() - t0, 1))))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
