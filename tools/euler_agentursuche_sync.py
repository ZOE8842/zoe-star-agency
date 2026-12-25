# -*- coding: utf-8 -*-
"""HTTP-Adapter am Haupt-PC fuer die Sync-Endpunkte der Agentursuche (Entwurf 00, prep/agentursuche-sync).

Nur Entwurf: Schalter SYNC_AKTIV ist AUS. Der Bearer wird nur aus der Umgebung gelesen (LIVE_SYNC_BEARER, sonst
BACKSTAGE_SYNC_BEARER, wie der Raster-Dienst), nie gespeichert, nie ausgegeben. Ziel ist der Ursprung aus
LIVE_SYNC_URL (nur https). Keine Weiterleitungen, Zeitlimit, Groessenlimit der Antwort.

Antworten an euler_agentursuche_haupt_pc (das Modul prueft antwort["code"]):
* HTTP 200 -> JSON-Objekt der Route ({code: 200, ...} bzw. {items, count})
* HTTP 409 -> {"code": 409}; HTTP 400 -> {"code": 409} (Koerper unbrauchbar, nicht endlos wiederholen)
* HTTP 413 ist KEIN endgueltiger Konflikt (AGENTUR-0702): Ausnahme, das Ergebnis bleibt im Spool. Das Modul
  haelt den Koerper ohnehin unter MAX_ERGEBNIS_BYTES (Trefferliste gekuerzt, has_more = True)
* alles andere (401/403/413/5xx, Netz, ungueltiges JSON) -> Ausnahme "sync_<grund>" ohne Inhalt; das Modul wertet
  das als ausstehend (Meldung) bzw. Halt (Uebernahme) bzw. offen_unlesbar.
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request

SYNC_AKTIV = False
TIMEOUT_S = 15
MAX_BYTES = 256_000
PFADE = {
    "offen": "/api/sync/agentursuche/offen",
    "uebernahme": "/api/sync/agentursuche/uebernahme",
    "ergebnis": "/api/sync/agentursuche/ergebnis",
    "zustand": "/api/sync/agentursuche/zustand",
}
ERGEBNIS_FELDER = ("status", "grund", "treffer", "has_more", "messzeit")


class SyncFehler(RuntimeError):
    """Meldung nur "sync_<grund>", nie URL, Koerper oder Bearer."""


class _KeinRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # keine Weiterleitung verfolgen


def bearer_aus_umgebung() -> str:
    return (os.environ.get("LIVE_SYNC_BEARER") or os.environ.get("BACKSTAGE_SYNC_BEARER") or "").strip()


def basis_aus_umgebung() -> str:
    u = urllib.parse.urlsplit((os.environ.get("LIVE_SYNC_URL") or "").strip())
    return f"{u.scheme}://{u.netloc}" if u.scheme and u.netloc else ""


class SyncServer:
    def __init__(self, basis: str | None = None, bearer_fn=bearer_aus_umgebung, opener=None):
        self._basis = basis if basis is not None else basis_aus_umgebung()
        self._bearer_fn = bearer_fn
        self._opener = opener or urllib.request.build_opener(_KeinRedirect)

    # -- Routen (Form laut Vertrag / prep/agentursuche-sync) -----------------------------------
    def offen(self) -> dict:
        return self._anfrage("GET", PFADE["offen"], query={"limit": 3})

    def uebernahme(self, auftrag_id: str) -> dict:
        return self._anfrage("POST", PFADE["uebernahme"], koerper={"id": auftrag_id})

    def ergebnis(self, auftrag_id: str, token: str, payload: dict) -> dict:
        koerper = {"id": auftrag_id, "token": token}
        for k in ERGEBNIS_FELDER:  # streng: nur bekannte Felder, optionale nur wenn gesetzt
            if k in payload and (payload[k] is not None or k in ("status", "treffer")):
                koerper[k] = payload[k]
        return self._anfrage("POST", PFADE["ergebnis"], koerper=koerper)

    def zustand(self, payload: dict) -> dict:
        koerper = {k: payload[k] for k in ("zugang", "grund", "zeit") if payload.get(k) is not None}
        return self._anfrage("POST", PFADE["zustand"], koerper=koerper)

    # -- Transport -----------------------------------------------------------------------------
    def _anfrage(self, methode, pfad, koerper=None, query=None) -> dict:
        if SYNC_AKTIV is not True:
            raise SyncFehler("sync_aus")
        basis = self._basis
        if not basis.startswith("https://"):
            raise SyncFehler("sync_ziel_ungueltig")  # nur https, kein Klartext
        bearer = self._bearer_fn()
        if type(bearer) is not str or not bearer or any(c in bearer for c in "\r\n"):
            raise SyncFehler("sync_bearer_fehlt")
        url = basis + pfad + ("?" + urllib.parse.urlencode(query) if query else "")
        # Als UTF-8 senden. ASCII-Escapes fuer 25 x 256 Zeichen koennten sonst das
        # 40.000-Byte-Limit der Ergebnisroute sprengen und die Meldung als 413 verlieren.
        daten = json.dumps(koerper, ensure_ascii=False).encode("utf-8") if koerper is not None else None
        req = urllib.request.Request(url, data=daten, method=methode, headers={
            "Authorization": "Bearer " + bearer, "Accept": "application/json",
            **({"Content-Type": "application/json"} if daten is not None else {})})
        del bearer
        status, body, grund = None, b"", None
        try:
            with self._opener.open(req, timeout=TIMEOUT_S) as resp:
                status = resp.status
                body = resp.read(MAX_BYTES + 1)
        except urllib.error.HTTPError as exc:
            status = exc.code
            exc.close()
        except Exception as exc:
            grund = "netz_" + type(exc).__name__
        finally:
            req.headers.clear()  # Bearer nicht laenger im Objekt halten
        if grund is not None:
            raise SyncFehler("sync_" + grund)  # ausserhalb des except: keine Kette
        if status in (409, 400):
            return {"code": 409}
        if status != 200:
            raise SyncFehler(f"sync_http_{status}")
        if len(body) > MAX_BYTES:
            raise SyncFehler("sync_zu_gross")
        doc = None
        try:
            doc = json.loads(body)
        except ValueError:
            doc = None
        if type(doc) is not dict:
            raise SyncFehler("sync_kein_json")
        return doc
