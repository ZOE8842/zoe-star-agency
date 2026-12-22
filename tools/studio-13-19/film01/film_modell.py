"""FILM-01: Wan2.1-T2V-1.3B-Diffusers (Apache-2.0) aus der offiziellen Hugging-Face-Registry holen und pruefen.
Nur Download in den eigenen Ordner, danach SHA-256 jeder LFS-Datei gegen die veroeffentlichten Werte. Kein Upload."""
import hashlib
import json
import os
import sys
from pathlib import Path

os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')
from huggingface_hub import HfApi, snapshot_download

REPO = 'Wan-AI/Wan2.1-T2V-1.3B-Diffusers'
ZIEL = Path(r'C:\ZOE_RENDER\modelle\Wan2.1-T2V-1.3B-Diffusers')


def sha256(pfad):
    h = hashlib.sha256()
    with open(pfad, 'rb') as f:
        for block in iter(lambda: f.read(1 << 24), b''):
            h.update(block)
    return h.hexdigest()


def main():
    info = HfApi().model_info(REPO, files_metadata=True)
    lizenz = [t for t in (info.tags or []) if t.startswith('license:')]
    if lizenz != ['license:apache-2.0']:
        print(json.dumps(dict(fehler='Lizenz nicht Apache-2.0', lizenz=lizenz)))
        return 2
    snapshot_download(REPO, revision=info.sha, local_dir=str(ZIEL), max_workers=4)
    fehler, geprueft = [], 0
    for s in info.siblings:
        lfs = getattr(s, 'lfs', None)
        if not lfs:
            continue
        datei = ZIEL / s.rfilename
        if not datei.exists():
            fehler.append('fehlt: ' + s.rfilename)
        elif datei.stat().st_size != s.size or sha256(datei) != lfs.sha256:
            fehler.append('Pruefsumme falsch: ' + s.rfilename)
        else:
            geprueft += 1
    gesamt = sum(p.stat().st_size for p in ZIEL.rglob('*') if p.is_file())
    print(json.dumps(dict(repo=REPO, revision=info.sha, lizenz=lizenz, lfs_dateien_geprueft=geprueft, fehler=fehler, gesamt_gib=round(gesamt / 2**30, 1))))
    return 1 if fehler else 0


if __name__ == '__main__':
    sys.exit(main())
