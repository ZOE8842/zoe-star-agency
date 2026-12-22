"""KI-04 Teil B: direktes Rechnen (6/25/100 Ereignisse, je 3), Denkmodus einmal (25 Ereignisse, num_predict 6000)
und Werkzeugweg (KI waehlt, Code rechnet) mit 1 und 4 Clients. Nur Standardbibliothek, nur 127.0.0.1:11435
(ueber zoe_test_30b.ask), nur synthetische Daten, nur Ausgabe auf die Konsole. Die GPU wird von aussen ueberwacht."""
import concurrent.futures as cf
import json
import sys
import time

import zoe_test_30b as z

ENDE = time.monotonic() + 280  # harte Obergrenze dieses Prozesses


def trial(spec):
    try:
        return z.trial(spec, ENDE)
    except Exception as e:  # Timeout, HTTP-Fehler: als Fehler festhalten, nichts wiederholen
        return dict(mode=spec[0], n=spec[1], seed=spec[2], ctx=spec[3], clients=spec[4], fehler=type(e).__name__, ok=False, sec=None)


INFRA_FEHLER = []  # Verbindungs- und HTTP-Fehler (ausser Zeitueberschreitung) machen den Lauf ungueltig


def ausgeben(rec):
    if rec.get('fehler') and rec['fehler'] not in ('TimeoutError', 'timeout'):
        INFRA_FEHLER.append(rec['fehler'])
    print(json.dumps(rec, ensure_ascii=True), flush=True)


def main():
    abbruch = False
    for n in (6, 25, 100):
        for i in range(3):
            if time.monotonic() > ENDE - 30:
                print(json.dumps(dict(stop='Zeitgrenze')), flush=True)
                return 1
            ausgeben(trial(('direct', n, i, 8192, 1)))
    if time.monotonic() > ENDE - 150:
        print(json.dumps(dict(stop='Zeitgrenze vor Denkmodus')), flush=True)
        return 1
    ausgeben(trial(('think', 25, 0, 8192, 1)))
    for clients in (1, 4):
        aufgaben = [('tool', 1000, i, 4096, clients) for i in range(24)]
        with cf.ThreadPoolExecutor(max_workers=clients) as ex:
            for j in range(0, len(aufgaben), clients):
                if time.monotonic() > ENDE - 20:
                    print(json.dumps(dict(stop='Zeitgrenze', clients=clients)), flush=True)
                    return 1
                for rec in ex.map(trial, aufgaben[j:j + clients]):
                    ausgeben(rec)
    return 1 if INFRA_FEHLER else 0


if __name__ == '__main__':
    sys.exit(main())
