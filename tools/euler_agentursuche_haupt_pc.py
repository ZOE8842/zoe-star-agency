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
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

import euler_rest as R

# Schalter: Standard AUS (Echtbetrieb erst nach Nesips direktem Ja)
AGENTURSUCHE_AKTIV = False
MAX_JE_LAUF = 3
# Grenze der Ergebnisroute (40 KB). Der gesendete Koerper (UTF-8, wie im Adapter) muss darunter bleiben,
# sonst lehnt die Route mit 413 ab (AGENTUR-0702). Das Limit selbst wird nicht geaendert.
MAX_ERGEBNIS_BYTES = 40_000


# Positivdefinition (00, wie Admin und Sync): sichtbar nur mit mindestens einem Zeichen der Kategorie
# L (Buchstabe), N (Ziffer), P (Satzzeichen) oder S (Symbol). Leer-, Steuer-, Format- und kombinierende Zeichen
# allein (z. B. U+200B, U+FEFF, U+034F, U+FE0F) zaehlen nicht.
_SICHTBAR = frozenset("LNPS")


def _sichtbar(name) -> bool:
    """Wahr, wenn der Name mindestens ein sichtbares Zeichen hat (Admin und Sync lehnen sonst das ganze
    Ergebnis mit 409 ab, 00: bewusst strenger als 0090)."""
    return type(name) is str and any(unicodedata.category(c)[0] in _SICHTBAR for c in name)


def uhr_utc() -> datetime:
    """Standarduhr des Haupt-PC: immer mit Zeitzone (UTC)."""
    return datetime.now(timezone.utc)


def _zeit_iso(uhr) -> str:
    """Zeitpunkt immer MIT Zeitzone (00 zu 3613ded: ohne Zone 409 bzw. leere messzeit). Liefert die Uhr keine
    Zeit mit Zone oder faellt aus, gilt die UTC-Zeit des Haupt-PC."""
    try:
        t = uhr()
    except Exception:
        t = None
    if not isinstance(t, datetime) or t.utcoffset() is None:
        t = uhr_utc()
    return t.isoformat()


def _koerper_bytes(auftrag_id, token, payload) -> int:
    # gleiche Kodierung wie euler_agentursuche_sync (UTF-8, ensure_ascii=False, nur gesetzte Felder)
    koerper = {"id": auftrag_id, "token": token}
    koerper.update({k: v for k, v in payload.items() if v is not None or k in ("status", "treffer")})
    return len(json.dumps(koerper, ensure_ascii=False).encode("utf-8"))


def _passend(auftrag_id, token, payload) -> dict:
    """Trefferliste von hinten kuerzen, bis der Koerper unter die Routengrenze passt; dann has_more = True
    (weitere Treffer vorhanden). Kein Treffer wird veraendert, nur weggelassen."""
    treffer = list(payload["treffer"])
    gekuerzt = False
    # strikt unter der Grenze (unabhaengig davon, ob die Route > oder >= prueft)
    while treffer and _koerper_bytes(auftrag_id, token, {**payload, "treffer": treffer}) >= MAX_ERGEBNIS_BYTES:
        treffer.pop()
        gekuerzt = True
    if not gekuerzt:
        return payload
    return {**payload, "treffer": treffer, "has_more": True}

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
    if type(zustand) is str and zustand in _FEST:
        return _FEST[zustand]
    if zustand == "gesperrt_parameter_ungueltig":
        # 00 zu 4f69203 Punkt 1: Parameterfehler ist kein Sperrgrund, sondern "ungueltig" (sonst 409 und Verlust)
        return ("ungueltig", "parameter_ungueltig")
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
        if type(d) is not list or any(type(e) is not dict or set(e) != {"id", "token", "payload"}
                                      or type(e["id"]) is not str or not e["id"]
                                      or type(e["token"]) is not str or not e["token"]
                                      or type(e["payload"]) is not dict for e in d):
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


def _melden(server, spool, e) -> str:
    """Nur 200 ist bestaetigt. 409 endet ohne Wiederholung, Transportfehler bleiben im Spool."""
    try:
        antwort = server.ergebnis(e["id"], e["token"], e["payload"])
    except Exception:
        return "ausstehend"
    code = antwort.get("code") if type(antwort) is dict else None
    if code not in (200, 409):
        return "ausstehend"
    spool.entfernen(e["id"])
    return "gemeldet" if code == 200 else "konflikte"


def _zugang_melden(server, letzter) -> None:
    """Zugangszustand fuer die Ansicht melden (Halt des Euler-Zugangs erkennbar). Fehler beim Melden aendern nichts
    am Lauf (nur Anzeige)."""
    melden = getattr(server, "zustand", None)
    if not callable(melden) or letzter is None:
        return
    status, grund, zeit = letzter
    if status in _HALT_STATUS:
        zugang = "kontingent_erschoepft" if grund == "kontingent_erschoepft" else "halt"
        payload = {"zugang": zugang, "grund": grund, "zeit": zeit}
    else:
        payload = {"zugang": "bereit", "grund": None, "zeit": zeit}
    try:
        melden(payload)
    except Exception:
        pass


def lauf(server, *, client, spool: Spool, uhr=None, suche=None) -> dict:
    """Ein Lauf am Haupt-PC. Nur Zaehler und Zustaende zurueckgeben, nie Suchtexte oder Fehlerobjekte."""
    suche = suche or R.suche_agenturen
    uhr = uhr or uhr_utc
    stand = {"zustand": "aus", "gemeldet": 0, "konflikte": 0, "ausstehend": 0, "bearbeitet": 0, "halt": False,
             "verworfen": 0}  # verworfen: nur Anzahl, lokal, nie im Spool oder in der Meldung
    if AGENTURSUCHE_AKTIV is not True or R.KATALOGE_AKTIV is not True:
        return stand
    try:
        ausstehend = spool.offen()
    except (OSError, ValueError):
        return {**stand, "zustand": "spool_unlesbar"}
    gesehen = set()
    for e in ausstehend:
        gesehen.add(e["id"])
        stand[_melden(server, spool, e)] += 1
    try:
        antwort = server.offen()
    except Exception:
        return {**stand, "zustand": "offen_unlesbar"}
    items = antwort.get("items") if type(antwort) is dict else None
    if type(items) is not list or antwort.get("count") != len(items):
        return {**stand, "zustand": "offen_unlesbar"}
    letzter = None
    for item in items[:MAX_JE_LAUF]:
        if stand["halt"]:
            break
        if type(item) is not dict or type(item.get("id")) is not str or type(item.get("query")) is not str:
            continue
        if item["id"] in gesehen:
            continue
        gesehen.add(item["id"])
        try:
            ueb = server.uebernahme(item["id"])
        except Exception:
            return {**stand, "zustand": "uebernahme_unklar", "halt": True}
        if type(ueb) is dict and ueb.get("code") == 409:
            continue
        if (type(ueb) is not dict or ueb.get("code") != 200 or ueb.get("id") != item["id"]
                or type(ueb.get("token")) is not str or not ueb["token"]):
            return {**stand, "zustand": "uebernahme_unklar", "halt": True}
        try:
            zustand, wert = suche(client, item["query"])  # genau eine Suche je Auftrag
        except Exception:
            zustand, wert = "client_error", None
        status, grund = zuordnen(zustand)
        treffer, has_more = [], None
        if status == "ok":
            # Treffer ohne sichtbares Zeichen vor dem Senden verwerfen; has_more bleibt wie von Euler gemeldet
            treffer = [{"agency_id": k, "name": n} for k, n in wert[0] if _sichtbar(n)]
            has_more = wert[1]
            stand["verworfen"] += len(wert[0]) - len(treffer)
            if not treffer:
                # Bauleitung: "leer" heisst ohne Treffer. Alle verworfen -> Fehlerzustand (GRUENDE["fehler"])
                status, grund, has_more = "fehler", "invalid", None
        elif status == "leer":
            has_more = wert[1] if wert else False
        # Nur ein neuer Befund darf den alten Zustand ersetzen. Ein Leerlauf,
        # eine Nachmeldung oder ein lokaler Parameterfehler belegt keinen Zugang.
        messzeit = _zeit_iso(uhr) if status in ("ok", "leer") else None
        if status in _HALT_STATUS or messzeit is not None:
            letzter = (status, grund, messzeit or _zeit_iso(uhr))
        payload = _passend(item["id"], ueb["token"], {"status": status, "grund": grund, "treffer": treffer,
                                                       "has_more": has_more, "messzeit": messzeit})
        spool.hinzufuegen(item["id"], ueb["token"], payload)  # erst sichern, dann melden
        stand[_melden(server, spool, {"id": item["id"], "token": ueb["token"], "payload": payload})] += 1
        stand["bearbeitet"] += 1
        stand["halt"] = status in _HALT_STATUS
    _zugang_melden(server, letzter)
    if stand["halt"]:
        stand["zustand"] = "halt"
    elif stand["ausstehend"]:
        stand["zustand"] = "meldung_ausstehend"
    elif stand["konflikte"]:
        stand["zustand"] = "meldung_abgelehnt"
    else:
        stand["zustand"] = "fertig"
    return stand
