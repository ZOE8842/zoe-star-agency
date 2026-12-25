# -*- coding: utf-8 -*-
"""Haupt-PC-Modul der Agentursuche (Weg b, Vertrag tools/EULER_AGENTURSUCHE_VERTRAG.md), Agent 04.

Nur Entwurf: Schalter AGENTURSUCHE_AKTIV ist AUS, und zusaetzlich muss euler_rest.KATALOGE_AKTIV gelten.
Der Server-Zugang (Sync-Endpunkte offen/uebernahme/ergebnis, Entwurf 00) und die Suche werden hereingereicht.

Ablauf je Lauf:
  1. Zuerst offene Meldungen aus dem lokalen Spool erneut MELDEN (nie erneut abfragen).
  2. Hoechstens drei offene Auftraege holen (auch wenn der Server mehr liefert).
  3. Je Auftrag nacheinander: uebernehmen (Token), genau EINE Suche ueber euler_rest.suche_agenturen,
     Ergebnis zuerst in den Spool schreiben, dann melden. 200 oder 409 -> aus dem Spool entfernen.
  4. Nach einem Halt-Zustand (401/403/429, unklar, Sperre) keine weiteren Auftraege in diesem Lauf.
Im Spool und in Meldungen stehen keine Suchtexte; Treffer nur Agentur-ID und oeffentliche Bezeichnung.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import euler_rest as R

# Schalter: Standard AUS (Echtbetrieb erst nach Nesips direktem Ja)
AGENTURSUCHE_AKTIV = False
MAX_JE_LAUF = 3

# Zustand aus euler_rest.suche_agenturen -> (status, grund) laut Vertrag (Gruende je Status)
_FEST = {
    "ok": ("ok", None),
    "empty": ("leer", None),
    "denied": ("abgelehnt", "zugang_abgelehnt"),
    "limited": ("limitiert", "kontingent_euler"),
    "client_error": ("unklar", "ausgang_unklar"),
    "aus": ("gesperrt", "aus"),
    "unverified_code": ("gesperrt", "unverified_code"),
    "invalid": ("fehler", "invalid"),
    "api_error": ("fehler", "api_error"),
    "http_error": ("fehler", "http_error"),
    "conflict": ("fehler", "conflict"),
    "invalid_query": ("ungueltig", "parameter_ungueltig"),
}
_HALT_STATUS = frozenset({"abgelehnt", "limitiert", "unklar", "gesperrt"})


def zuordnen(zustand: str):
    """Unbekannte Zustaende gelten vorsichtig als unklar (kein Erfolg, kein Ersatzabruf)."""
    if zustand in _FEST:
        return _FEST[zustand]
    if type(zustand) is str and zustand.startswith("gesperrt_"):
        code = zustand[len("gesperrt_"):]
        return ("gesperrt", code if code in R.SPERR_CODES else "unbekannt")
    return ("unklar", "ausgang_unklar")


class Spool:
    """Lokale Datei mit noch nicht bestaetigten Meldungen (atomar geschrieben). Unlesbar -> Lauf blockiert."""

    def __init__(self, pfad: Path):
        self.pfad = Path(pfad)

    def offen(self) -> list:
        if not self.pfad.exists():
            return []
        d = json.loads(self.pfad.read_text(encoding="utf-8"))
        if type(d) is not list or any(type(e) is not dict or set(e) != {"id", "token", "payload"} for e in d):
            raise ValueError("spool_unlesbar")
        return d

    def _schreiben(self, eintraege: list) -> None:
        self.pfad.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.pfad.with_name(f"{self.pfad.stem}.{os.getpid()}.tmp")
        tmp.write_text(json.dumps(eintraege, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self.pfad)

    def hinzufuegen(self, auftrag_id, token, payload) -> None:
        d = [e for e in self.offen() if e["id"] != auftrag_id]
        d.append({"id": auftrag_id, "token": token, "payload": payload})
        self._schreiben(d)

    def entfernen(self, auftrag_id) -> None:
        self._schreiben([e for e in self.offen() if e["id"] != auftrag_id])


def _melden(server, spool, e) -> bool:
    """True, wenn erledigt (200 oder 409); False bei Uebertragungsfehler (bleibt im Spool)."""
    try:
        antwort = server.ergebnis(e["id"], e["token"], e["payload"])
    except Exception:
        return False
    if type(antwort) is dict and antwort.get("code") in (200, 409):
        spool.entfernen(e["id"])
        return True
    return False


def lauf(server, *, client, spool: Spool, uhr, suche=None) -> dict:
    """Ein Lauf am Haupt-PC. client: EulerRest fuer diesen Lauf und diese Sitzung. Rueckgabe: Zusammenfassung
    nur mit Zahlen und Zustaenden (keine Suchtexte)."""
    suche = suche or R.suche_agenturen
    if AGENTURSUCHE_AKTIV is not True or R.KATALOGE_AKTIV is not True:
        return {"zustand": "aus", "gemeldet": 0, "bearbeitet": 0, "halt": False}
    try:
        ausstehend = spool.offen()
    except (OSError, ValueError):
        return {"zustand": "spool_unlesbar", "gemeldet": 0, "bearbeitet": 0, "halt": False}
    gemeldet = sum(1 for e in ausstehend if _melden(server, spool, e))
    antwort = server.offen()
    items = antwort.get("items") if type(antwort) is dict else None
    if type(items) is not list:
        return {"zustand": "offen_unlesbar", "gemeldet": gemeldet, "bearbeitet": 0, "halt": False}
    bearbeitet, halt = 0, False
    for item in items[:MAX_JE_LAUF]:
        if halt:
            break
        if type(item) is not dict or type(item.get("id")) is not str or type(item.get("query")) is not str:
            continue
        ueb = server.uebernahme(item["id"])
        if type(ueb) is not dict or ueb.get("code") != 200 or not ueb.get("token"):
            continue
        zustand, wert = suche(client, item["query"])  # genau eine Suche je Auftrag
        status, grund = zuordnen(zustand)
        treffer, has_more = [], None
        if status == "ok":
            treffer = [{"agency_id": k, "name": n} for k, n in wert[0]]
            has_more = wert[1]
        elif status == "leer":
            has_more = wert[1] if wert else False
        payload = {"status": status, "grund": grund, "treffer": treffer, "has_more": has_more,
                   "messzeit": uhr().isoformat() if status in ("ok", "leer") else None}
        spool.hinzufuegen(item["id"], ueb["token"], payload)  # erst sichern, dann melden
        if _melden(server, spool, {"id": item["id"], "token": ueb["token"], "payload": payload}):
            gemeldet += 1
        bearbeitet += 1
        halt = status in _HALT_STATUS
    return {"zustand": "fertig", "gemeldet": gemeldet, "bearbeitet": bearbeitet, "halt": halt}
