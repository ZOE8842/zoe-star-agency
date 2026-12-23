"""FILM-01 Schritt Clips: Wan2.1-T2V-1.3B (Apache-2.0) erzeugt die drei Szenen je Fassung A und B als echtes Bewegtbild.
Hochformat 480x832 (echte Modellaufloesung), 16 Bilder/s. Jede Szene wird einzeln erzeugt und sofort als PNG-Folge gespeichert
(Fortschritt bleibt erhalten, vorhandene Szenen werden uebersprungen). Das GPU-Modell wird nach jeder Szene freigegeben.
Aufruf (venv_film): python film_clips.py <arbeitsordner> [A|B|AB]"""
import gc
import json
import sys
import time
from pathlib import Path

import torch
from diffusers import AutoencoderKLWan, WanPipeline

MODELL = Path(r'C:\ZOE_RENDER\modelle\Wan2.1-T2V-1.3B-Diffusers')
B, H = 480, 832
SCHRITTE = 30
FPS = 16
# (Szene, Bilder): 65 Bilder = 4,06 s, 81 Bilder = 5,06 s bei 16 B/s
SZENEN = [(1, 65), (2, 81), (3, 65)]
SEED = {1: 1101, 2: 2202, 3: 3303}  # gleiche Startwerte fuer A und B
import os
for _p in filter(None, os.environ.get('FILM_SEEDS', '').split(',')):  # gezielte Korrektur einer Szene, z. B. FILM_SEEDS=3:3304
    _n, _s = _p.split(':')
    SEED[int(_n)] = int(_s)
STIL = {
    'A': 'documentary style, natural handheld camera movement, available light, realistic skin texture, subtle film grain, photorealistic',
    'B': 'cinematic lighting, soft key light with warm rim light, slow smooth dolly camera movement, controlled contrast, graded colors, shallow depth of field, photorealistic',
}
NEGATIV = ('cartoon, illustration, painting, 3d render, oversaturated, overexposed, static, blurry, low quality, deformed hands, extra fingers, '
           'distorted face, text, watermark, logo, subtitles, nudity')


def prompt(daten, szene, version):
    kern = daten[f'szene{szene}']
    if szene in (2, 3):
        kern = f"{daten['figur']}. {kern}"  # feste Figurbeschreibung, damit Szene 2 und 3 dieselbe Person beschreiben
    return f'{kern} {STIL[version]}'


def main(arbeit, versionen):
    arbeit = Path(arbeit)
    daten = json.loads((arbeit / 'skript.json').read_text(encoding='utf-8'))
    if not torch.cuda.is_available():
        print(json.dumps(dict(schritt='clips', status='fehler', grund='keine CUDA-GPU')))
        return 2
    vae = AutoencoderKLWan.from_pretrained(str(MODELL), subfolder='vae', torch_dtype=torch.float32)
    pipe = WanPipeline.from_pretrained(str(MODELL), vae=vae, torch_dtype=torch.bfloat16)
    pipe.enable_model_cpu_offload()
    protokoll = arbeit / 'clips_protokoll.jsonl'
    for v in versionen:
        for szene, bilder in SZENEN:
            ordner = arbeit / 'roh' / f'{v}_szene{szene}'
            if (ordner / 'fertig.txt').exists():
                continue
            ordner.mkdir(parents=True, exist_ok=True)
            t0 = time.monotonic()
            torch.cuda.reset_peak_memory_stats()
            gen = torch.Generator(device='cpu').manual_seed(SEED[szene])
            ausgabe = pipe(prompt=prompt(daten, szene, v), negative_prompt=NEGATIV, height=H, width=B, num_frames=bilder,
                           guidance_scale=5.0, num_inference_steps=SCHRITTE, generator=gen, output_type='pil').frames[0]
            for i, bild in enumerate(ausgabe):
                bild.save(ordner / f'{i:03d}.png')
            (ordner / 'fertig.txt').write_text('ok', encoding='utf-8')
            eintrag = dict(version=v, szene=szene, bilder=len(ausgabe), breite=B, hoehe=H, fps=FPS, schritte=SCHRITTE, seed=SEED[szene],
                           sekunden=round(time.monotonic() - t0, 1), vram_spitze_gib=round(torch.cuda.max_memory_allocated() / 2**30, 2))
            with open(protokoll, 'a', encoding='utf-8') as f:
                f.write(json.dumps(eintrag) + '\n')
            print(json.dumps(eintrag), flush=True)
            gc.collect()
            torch.cuda.empty_cache()
    print(json.dumps(dict(schritt='clips', status='ok')))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1], list(sys.argv[2]) if len(sys.argv) > 2 else ['A', 'B']))
