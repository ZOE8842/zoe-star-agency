"""KI-03 Zusatz: dieselben kurzen Aufgaben (tool, 4096 Kontext) mit 1 und 2 gleichzeitigen Clients.
Nur Standardbibliothek. Spricht ausschliesslich 127.0.0.1:11435 (ueber zoe_test.ask), nur synthetische Daten,
schreibt nur auf die Standardausgabe. Aufruf im Testordner neben zoe_test.py: python -B slots_test.py
Der Server wird von aussen mit OLLAMA_NUM_PARALLEL=2 gestartet. Die GPU wird von aussen ueberwacht."""
import concurrent.futures as cf
import json
import sys
import time

import zoe_test as z

ENDE = time.monotonic() + 150  # harte Obergrenze fuer diesen Prozess


def lauf(clients):
    aufgaben = [('tool', 1000, i, 4096, clients) for i in range(24)]
    with cf.ThreadPoolExecutor(max_workers=clients) as ex:
        for j in range(0, len(aufgaben), clients):
            if time.monotonic() > ENDE - 30:
                print(json.dumps(dict(stop='Zeitgrenze', clients=clients)), flush=True)
                return False
            gruppe = aufgaben[j:j + clients]
            try:
                batch = list(ex.map(lambda s: z.trial(s, ENDE), gruppe))
            except Exception as e:  # Timeout, HTTP-Fehler: Test beenden, nichts wiederholen
                print(json.dumps(dict(stop='Fehler', clients=clients, art=type(e).__name__)), flush=True)
                return False
            for rec in batch:
                print(json.dumps(rec, ensure_ascii=True), flush=True)
            if any(x['sec'] > 20 for x in batch):
                print(json.dumps(dict(stop='Latenzgrenze', clients=clients)), flush=True)
                return False
    return True


if __name__ == '__main__':
    ok = lauf(1) and lauf(2)
    sys.exit(0 if ok else 1)  # Abbruch (Fehler, Timeout, Latenzgrenze) ist erkennbar fuer die Ueberwachung
