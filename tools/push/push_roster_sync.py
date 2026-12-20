r"""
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
# Standard seit 20.12.: Gruppenstand aus Backstage (ohne Fold), lokal am Haupt-PC (nie Drive, nie Repo)
SNAPSHOT = Path(r"C:\ZOE_RUNTIME\push\Planung_Snapshot_Backstage.json")
# Alternative: Gruppen-Lesung am Fold -> --datenstand C:\ZOE_RUNTIME\push\Planung_Snapshot_2026-12-23.json
MITGLIEDER = Path(r"G:\Meine Ablage\Onboarding Streamer\04_Assets\Versand_Protokoll")
STANDARD_URL = "http://127.0.0.1:3917/api/sync/push-roster"
WWW_URL = "https://www.zoe-star.de/api/sync/push-roster"   # Produktion (nur nach Freigabe senden)
BERLIN = ZoneInfo("Europe/Berlin")


def push_woche(heute: date) -> date:
    """Mittwoch der Planungswoche, gleiche Regel wie pushWeek() in lib/planung/core.ts."""
    dow = (heute.weekday() + 1) % 7          # JS-Zählung: So = 0, Mo = 1, ... Sa = 6
    extra = (0 if dow == 0 else 7) if (dow == 0 or dow >= 6) else 0
    return heute + timedelta(days=3 - dow + extra)


def gruppen_vollstaendig(snap: dict) -> tuple[bool, list[str]]:
    """Vollständig nur, wenn JEDE aktuelle DE-Gruppe des Datenstands eine Lesung hat und dort
    gelesen == laut TikTok gilt (beides ganze Zahlen). Fehlt etwas: unvollständig (fail-closed)."""
    hinweise = []
    if snap.get("rosterSource") == "backstage-teamliste":
        # Gruppenstand aus Backstage (ohne Fold): Nachweis = Liste vollständig gegen Teamgröße aus der Übersicht
        c = (snap.get("rosterCheck") or {}).get("Gruppenstand aus Backstage") or {}
        grp = [g for g in snap["groups"] if g["market"] == "DE" and g["current"]]
        belegt = (snap.get("rosterComplete") is True and isinstance(c.get("teamTotal"), int)
                  and c.get("members") == c.get("teamTotal") and len(grp) == 1
                  and c.get("inSnapshot") == len(grp[0]["ids"]) and c.get("unresolved") == 0)
        if not belegt:
            hinweise.append("Backstage-Liste nicht vollständig gegen die Teamgröße belegt")
        # Codex P2: Teamgröße muss aus einer Übersicht höchstens 24 h neben dem Listenabruf stammen
        try:
            abstand = abs((datetime.fromisoformat(c["overviewAt"]) - datetime.fromisoformat(snap["rosterAt"])).total_seconds())
        except Exception:
            abstand = None
        if abstand is None or abstand > 24 * 3600:
            hinweise.append("Zeitpunkt der Teamgröße fehlt oder liegt mehr als 24 h neben dem Listenabruf")
        return not hinweise, hinweise
    lesungen = {}
    for f in sorted(MITGLIEDER.glob("mitglieder_*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        lesungen[d.get("gruppe")] = d
    gruppen = [g["label"] for g in snap["groups"] if g["market"] == "DE" and g["current"]]
    if not gruppen:
        return False, ["keine aktuelle DE-Gruppe im Datenstand"]
    for name in gruppen:
        d = lesungen.get(name)
        if d is None:
            hinweise.append(f"{name}: keine Lesung")
            continue
        g, t = d.get("gelesen"), d.get("gesamt_laut_tiktok")
        if not isinstance(g, int) or not isinstance(t, int) or g != t or t <= 0:
            hinweise.append(f"{name}: {g} von {t} gelesen")
    # Nachweis aus genau diesem Datenstand (Codex P2): jede Gruppe vollständig zugeordnet, nichts abgeschnitten
    if snap.get("rosterComplete") is not True:
        hinweise.append("Datenstand meldet unklare oder fehlende IDs")
    check = snap.get("rosterCheck") or {}
    for grp in [g for g in snap["groups"] if g["market"] == "DE" and g["current"]]:
        c = check.get(grp["label"])
        if not isinstance(c, dict) or c.get("inSnapshot") != len(grp["ids"]) or not isinstance(c.get("members"), int)                 or c["members"] < len(grp["ids"]) or c.get("unresolved") != 0:
            hinweise.append(f"{grp['label']}: Nachweis passt nicht zum Datenstand")
    return not hinweise, hinweise


def zeilen(snap: dict) -> list[dict]:
    """Je Backstage-ID genau eine Zeile. Erst ALLE Einträge einer ID zusammenführen, dann filtern:
    Mitglied, wenn die ID in einer aktuellen DE-Gruppe steht; Einzelperson, wenn irgendein Eintrag extra ist.
    Sperre/Inaktivität bei irgendeinem Eintrag gewinnt, abweichende Handles = widersprüchlich (Codex P2)."""
    gruppen = [g for g in snap["groups"] if g["market"] == "DE" and g["current"]]
    in_gruppe = {i for g in gruppen for i in g["ids"]}
    nach_id: dict[str, list[dict]] = {}
    for p in snap["people"]:
        if p["market"] == "DE":
            nach_id.setdefault(p["id"], []).append(p)
    rows = []
    for pid, eintraege in nach_id.items():
        mitglied = pid in in_gruppe
        if not mitglied and not any(e.get("extra") for e in eintraege):
            continue
        handles = {e["handle"] for e in eintraege}
        gesperrt = any(e.get("blocked") is True for e in eintraege)
        inaktiv = any(e.get("active") is not True for e in eintraege)
        grund = "widersprüchlich" if len(handles) > 1 else "gesperrt" if gesperrt else "inaktiv" if inaktiv else None
        sprache = eintraege[0].get("language")
        rows.append({
            "creator_id": pid, "handle": sorted(handles)[0],
            "language": sprache if sprache in ("DE", "FR", "TR", "EN") else "DE",
            "origin": "gruppe" if mitglied else "einzeln",
            "eligible": grund is None,
            "blocked_reason": grund,
        })
    return rows


class KeineWeiterleitung(urllib.request.HTTPRedirectHandler):
    """Codex P1: keine Weiterleitung folgen, sonst könnte der Bearer an eine andere Adresse gehen."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, "Weiterleitung abgelehnt", headers, fp)


ERLAUBT = {"ok", "rows", "removed", "reason", "unchanged"}
GRUENDE = {"bad_request", "bad_json", "too_large", "store_unavailable", "stale_sync", "duplicate_id",
           "duplicate_handle", "market_locked", "bad_week", "invalid", "rejected", "Unauthorized"}


def kurz(body: bytes) -> str:
    """Codex P2: nur geprüfte Zähler und bekannte Gründe ausgeben, nie den Rohtext."""
    try:
        d = json.loads(body.decode("utf-8"))
    except Exception:
        return "(Antwort nicht lesbar)"
    if not isinstance(d, dict):
        return "(unerwartete Antwort)"
    out = {k: d[k] for k in ERLAUBT if k in d and isinstance(d[k], (bool, int))}
    if isinstance(d.get("reason"), str) and d["reason"] in GRUENDE:
        out["reason"] = d["reason"]
    if isinstance(d.get("error"), str) and d["error"] in GRUENDE:
        out["reason"] = d["error"]
    return json.dumps(out, ensure_ascii=False)


def schluessel():
    """PUSH_SYNC_BEARER aus der Prozessumgebung, sonst aus dem Windows-Benutzerprofil (HKCU\\Environment).
    Der Wert wird nie ausgegeben."""
    k = os.environ.get("PUSH_SYNC_BEARER")
    if k:
        return k
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as h:
            return winreg.QueryValueEx(h, "PUSH_SYNC_BEARER")[0] or None
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--senden", action="store_true")
    ap.add_argument("--url", default=STANDARD_URL)
    ap.add_argument("--www", action="store_true", help="Ziel = https://www.zoe-star.de (Produktion)")
    ap.add_argument("--datenstand", default=str(SNAPSHOT),
                    help="Standard: C:\\ZOE_RUNTIME\\push\\Planung_Snapshot_Backstage.json (Gruppenstand aus Backstage)")
    a = ap.parse_args()

    snap = json.loads(Path(a.datenstand).read_text(encoding="utf-8"))
    if not snap.get("rosterAt"):
        sys.exit("Datenstand ohne rosterAt (Zeitpunkt des Gruppenabgleichs) - erst push_woche_entwurf.py laufen lassen")
    voll, hinweise = gruppen_vollstaendig(snap)
    woche = push_woche(datetime.now(BERLIN).date())
    payload = {
        "market": "DE", "week_start": woche.isoformat(), "synced_at": snap["rosterAt"],
        "complete": voll, "source": snap.get("rosterSource") or "haupt-pc", "rows": zeilen(snap),
    }
    n = len(payload["rows"])
    print(f"Quelle: {'Gruppenstand aus Backstage (ohne Fold)' if snap.get('rosterSource') == 'backstage-teamliste' else 'Gruppen-Lesung am Fold'}")
    print(f"Woche {woche:%d.%m.%Y} · {n} Empfänger · berechtigt {sum(r['eligible'] for r in payload['rows'])} · "
          f"Gruppen {sum(r['origin'] == 'gruppe' for r in payload['rows'])} · Einzelpersonen {sum(r['origin'] == 'einzeln' for r in payload['rows'])} · "
          f"Abgleich {snap['rosterAt']} · vollständig {'ja' if voll else 'nein'}")
    for h in hinweise:
        print("  Hinweis:", h)
    if not a.senden:
        print("Nur geprüft, nichts gesendet (--senden zum Übertragen).")
        return
    if not voll:
        # Codex P2: ein unvollständiger Abgleich wird nie gesendet (er könnte gültige Links widerrufen)
        sys.exit("Abgleich unvollständig - nicht gesendet. Erst alle Gruppen vollständig lesen.")
    if a.www:
        a.url = WWW_URL
    if a.url != STANDARD_URL and not a.url.startswith("https://"):
        sys.exit("Andere Zieladresse nur mit https")
    key = schluessel()
    if not key:
        sys.exit("PUSH_SYNC_BEARER fehlt in der Umgebung")
    req = urllib.request.Request(a.url, data=json.dumps(payload).encode("utf-8"), method="POST",
                                 headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
    opener = urllib.request.build_opener(KeineWeiterleitung)
    try:
        with opener.open(req, timeout=30) as r:
            print(f"HTTP {r.status} · {kurz(r.read())}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} · {kurz(e.read())}")
        sys.exit(1)


if __name__ == "__main__":
    main()
