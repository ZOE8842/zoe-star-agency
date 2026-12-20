"""
Push-Dienst Haupt-PC · Wochenempfänger an die Web-App (Aura, 20.12.2026).

Liest den Datenstand aus push_woche_entwurf.py (Planung_Snapshot_*.json: Gruppenabgleich + bestätigte
Einzelpersonen + Backstage-IDs) und schickt ihn per Bearer an POST /api/sync/push-roster.
Die Web-App schreibt ihn in 0070 (Wochenempfänger). Keine Creator-Liste in Vercel-Variablen.

Sicherheit:
  * Standard ist --probe: nur prüfen und Zähler zeigen, nichts senden. Senden nur mit --senden.
  * Ziel-URL Standard = lokaler Testserver (http://127.0.0.1:3917). Eine andere Adresse muss https sein.
  * Schlüssel nur aus der Umgebungsvariable PUSH_SYNC_BEARER, nie im Code, nie in der Ausgabe.
  * Ausgabe ohne Namen/Handles, nur Zähler.
  * Nicht als geplante Aufgabe eingerichtet (keine Freigabe). Kein Versand an Creator.

Aufruf:
  python push_roster_sync.py                 -> prüfen (Standard)
  python push_roster_sync.py --senden        -> an lokalen Testserver senden
  python push_roster_sync.py --senden --url https://<vorschau>/api/sync/push-roster
"""
import json, os, sys, argparse, urllib.request, urllib.error
from datetime import datetime, timedelta, date
from pathlib import Path
from zoneinfo import ZoneInfo

HIER = Path(__file__).parent
SNAPSHOT = HIER / "Planung_Snapshot_2026-12-23.json"
MITGLIEDER = Path(r"G:\Meine Ablage\Onboarding Streamer\04_Assets\Versand_Protokoll")
STANDARD_URL = "http://127.0.0.1:3917/api/sync/push-roster"
BERLIN = ZoneInfo("Europe/Berlin")


def push_woche(heute: date) -> date:
    """Mittwoch der Planungswoche, gleiche Regel wie pushWeek() in lib/planung/core.ts."""
    dow = (heute.weekday() + 1) % 7          # JS-Zählung: So = 0, Mo = 1, ... Sa = 6
    extra = (0 if dow == 0 else 7) if (dow == 0 or dow >= 6) else 0
    return heute + timedelta(days=3 - dow + extra)


def gruppen_vollstaendig() -> tuple[bool, list[str]]:
    """Abgleich gilt nur als vollständig, wenn jede Gruppe ganz gelesen wurde (gelesen == laut TikTok)."""
    hinweise = []
    dateien = sorted(MITGLIEDER.glob("mitglieder_*.json"))
    if not dateien:
        return False, ["keine Gruppen-Lesung gefunden"]
    for f in dateien:
        d = json.loads(f.read_text(encoding="utf-8"))
        if d.get("gelesen") != d.get("gesamt_laut_tiktok"):
            hinweise.append(f"{d.get('gruppe')}: {d.get('gelesen')} von {d.get('gesamt_laut_tiktok')} gelesen")
    return not hinweise, hinweise


def zeilen(snap: dict) -> list[dict]:
    gruppen = [g for g in snap["groups"] if g["market"] == "DE" and g["current"]]
    in_gruppe = {i for g in gruppen for i in g["ids"]}
    rows, gesehen = [], set()
    for p in snap["people"]:
        if p["market"] != "DE" or p["id"] in gesehen:
            continue
        mitglied = p["id"] in in_gruppe
        if not mitglied and not p.get("extra"):
            continue
        gesehen.add(p["id"])
        gesperrt = p.get("blocked") is True or p.get("active") is not True
        rows.append({
            "creator_id": p["id"], "handle": p["handle"],
            "language": p.get("language") if p.get("language") in ("DE", "FR", "TR", "EN") else "DE",
            "origin": "gruppe" if mitglied else "einzeln",
            "eligible": not gesperrt,
            "blocked_reason": ("gesperrt" if p.get("blocked") else "inaktiv") if gesperrt else None,
        })
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--senden", action="store_true")
    ap.add_argument("--url", default=STANDARD_URL)
    a = ap.parse_args()

    snap = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    if not snap.get("rosterAt"):
        sys.exit("Datenstand ohne rosterAt (Zeitpunkt des Gruppenabgleichs) - erst push_woche_entwurf.py laufen lassen")
    voll, hinweise = gruppen_vollstaendig()
    woche = push_woche(datetime.now(BERLIN).date())
    payload = {
        "market": "DE", "week_start": woche.isoformat(), "synced_at": snap["rosterAt"],
        "complete": voll, "source": "haupt-pc", "rows": zeilen(snap),
    }
    n = len(payload["rows"])
    print(f"Woche {woche:%d.%m.%Y} · {n} Empfänger · berechtigt {sum(r['eligible'] for r in payload['rows'])} · "
          f"Gruppen {sum(r['origin'] == 'gruppe' for r in payload['rows'])} · Einzelpersonen {sum(r['origin'] == 'einzeln' for r in payload['rows'])} · "
          f"Abgleich {snap['rosterAt']} · vollständig {'ja' if voll else 'nein'}")
    for h in hinweise:
        print("  Hinweis:", h)
    if not a.senden:
        print("Nur geprüft, nichts gesendet (--senden zum Übertragen).")
        return
    if a.url != STANDARD_URL and not a.url.startswith("https://"):
        sys.exit("Andere Zieladresse nur mit https")
    key = os.environ.get("PUSH_SYNC_BEARER")
    if not key:
        sys.exit("PUSH_SYNC_BEARER fehlt in der Umgebung")
    req = urllib.request.Request(a.url, data=json.dumps(payload).encode("utf-8"), method="POST",
                                 headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            antwort = json.loads(r.read().decode("utf-8"))
            print(f"HTTP {r.status} · {json.dumps(antwort, ensure_ascii=False)}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} · {e.read().decode('utf-8', 'replace')[:300]}")
        sys.exit(1)


if __name__ == "__main__":
    main()
