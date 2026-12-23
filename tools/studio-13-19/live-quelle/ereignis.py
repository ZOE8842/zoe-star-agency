"""Einheitliches Event-Format zwischen Quelle (Simulator oder Datenstrom) und Spiel.

Das Spiel kennt nur dieses Format. Wer eine neue Quelle anschließt, baut ihre Events mit mache_event.
Cloud-Kategorie / ENV / Logs: keine eigenen (Hilfsmodul von server.py).
"""

TYPEN = {"follow", "like", "geschenk", "kommentar", "beitritt", "teilen"}  # teilen: LIVE geteilt (ZOE 09.11.)


def _ganzzahl(wert, minimum: int) -> int:
    """Ganze Zahl, nie kleiner als minimum. Fremde Daten aus dem LIVE dürfen keine Summen verkleinern."""
    try:
        return max(minimum, int(wert))
    except (TypeError, ValueError):
        raise ValueError(f"keine Zahl: {wert!r}") from None


def mache_event(typ: str, user_id, name, bild: str = "", **felder) -> dict:
    if typ not in TYPEN:
        raise ValueError(f"unbekannter Typ: {typ}")
    if not user_id:
        raise ValueError("user_id fehlt")
    name = str(name) if name not in (None, "") else str(user_id)
    ev = {"typ": typ, "user_id": str(user_id), "name": name, "bild": bild if isinstance(bild, str) else ""}
    if typ == "like":
        ev["like_anzahl"] = _ganzzahl(felder.get("like_anzahl", 1), 0)
    elif typ == "geschenk":
        ev["geschenk"] = str(felder["geschenk"])
        ev["muenzen_einzeln"] = _ganzzahl(felder["muenzen_einzeln"], 0)
        ev["anzahl"] = _ganzzahl(felder.get("anzahl", 1), 1)
        if felder.get("geschenk_id") is not None:
            ev["geschenk_id"] = _ganzzahl(felder["geschenk_id"], 0)
    elif typ == "kommentar":
        ev["text"] = str(felder.get("text", ""))[:200]
    elif typ == "beitritt":
        ev["schenker_level"] = _ganzzahl(felder.get("schenker_level", 0), 0)
    return ev
