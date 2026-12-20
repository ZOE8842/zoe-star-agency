r"""
Push · Bereitschaftsprüfung gegen eine Adresse (Standard: www), SCHREIBT NICHTS (Aura, 20.12.2026).

Prüft:
  1. /push liefert die Seite (200)
  2. /api/push-link mit erfundener Kennung -> {"ok":false,"reason":"invalid"}  (Route + Datenbank 0070 verbunden)
     "not_connected" = Datenbank nicht erreichbar oder 0070 fehlt
  3. /api/sync/push-roster ohne Schlüssel -> 401 (Schlüssel auf dem Server gesetzt) bzw. 503 (nicht gesetzt)
  4. /api/sync/push-roster MIT Schlüssel aus dem Benutzerprofil und absichtlich ungültigem Inhalt (market FR)
     -> 400 bad_request: Schlüssel stimmt, nichts geschrieben
Ausgabe nur Statuscodes und bekannte Gründe, nie Schlüssel oder Daten. Keine Weiterleitungen.

Aufruf: python push_bereit.py [--basis https://www.zoe-star.de]
"""
import argparse, json, os, secrets, urllib.request, urllib.error


class KeineWeiterleitung(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, "Weiterleitung", headers, fp)


OPENER = urllib.request.build_opener(KeineWeiterleitung)
GRUENDE = {"invalid", "not_connected", "failed", "bad_request", "Unauthorized", "store_unavailable", "market_locked"}


def anfrage(url, body=None, key=None):
    h = {"Content-Type": "application/json"}
    if key:
        h["Authorization"] = f"Bearer {key}"
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 method="POST" if body is not None else "GET", headers=h)
    try:
        with OPENER.open(req, timeout=30) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except Exception as e:
        return None, str(type(e).__name__).encode()


def grund(raw):
    try:
        d = json.loads(raw.decode("utf-8"))
        g = d.get("reason") or d.get("error")
        return g if g in GRUENDE else ("(anderer Grund)" if g else "(kein Grund)")
    except Exception:
        return "(kein JSON)"


def schluessel():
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
    ap.add_argument("--basis", default="https://www.zoe-star.de")
    b = ap.parse_args().basis.rstrip("/")
    ok = True
    s, _ = anfrage(b + "/push")
    print(f"1 /push: {s} {'ok' if s == 200 else 'FEHLT'}"); ok &= s == 200
    s, raw = anfrage(b + "/api/push-link", {"op": "get", "token": secrets.token_urlsafe(32)})
    g = grund(raw) if s else "-"
    print(f"2 /api/push-link (erfundene Kennung): {s} {g} {'ok (Route + Datenbank verbunden)' if g == 'invalid' else 'NICHT bereit'}")
    ok &= g == "invalid"
    s, raw = anfrage(b + "/api/sync/push-roster", {})
    print(f"3 /api/sync/push-roster ohne Schlüssel: {s} {'ok (Schlüssel auf dem Server gesetzt)' if s == 401 else 'Schlüssel auf dem Server fehlt' if s == 503 else 'NICHT bereit'}")
    ok &= s == 401
    key = schluessel()
    if not key:
        print("4 Schlüssel im Benutzerprofil fehlt"); ok = False
    else:
        s, raw = anfrage(b + "/api/sync/push-roster",
                         {"market": "FR", "week_start": "2026-12-23", "synced_at": "2026-12-20T00:00:00+01:00",
                          "complete": True, "source": "bereitschaftstest", "rows": []}, key)
        g = grund(raw)
        print(f"4 /api/sync/push-roster mit Schlüssel, absichtlich ungültig: {s} {g} "
              f"{'ok (Schlüssel passt, nichts geschrieben)' if s == 400 else 'Schlüssel passt NICHT' if s == 401 else 'NICHT bereit'}")
        ok &= s == 400
    print("ERGEBNIS:", "bereit" if ok else "nicht bereit")


if __name__ == "__main__":
    main()
