"""Beispiel-Events für die isolierte LIVE-Vorschau (Bereich 19, Aura 13–19, 20.12.2026).

Nutzt nur die Kopien simulator.py und ereignis.py in diesem Ordner.
Kein Server, kein Port, kein Netz, keine bruecke.py (TikTokLive), keine OBS-Steuerung.
Gleicher Seed = gleiche Events. Vorhandene Ausgabedatei wird nie überschrieben.
Aufruf:  python quelle_export.py beispiel_events.json
"""
import json
import random
import sys
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path.insert(0, str(HIER))  # eigene Kopien von simulator und ereignis zuerst laden

import simulator  # noqa: E402  (Import erst nach dem Pfad)

SEED = 20261220


def main(ziel: Path) -> int:
    if ziel.exists():
        print("Ziel existiert schon, nicht überschrieben:", ziel, file=sys.stderr)
        return 1
    events = simulator.szenario("alles")  # feste Abläufe, liest keine Dateien
    rng = random.Random(SEED)
    events += [simulator.zufalls_event(rng) for _ in range(60)]
    ziel.write_text(json.dumps(events, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({"events": len(events), "ziel": str(ziel)}))
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(Path(sys.argv[1])))
