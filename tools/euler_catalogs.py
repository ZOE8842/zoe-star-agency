# -*- coding: utf-8 -*-
"""Lesende Adapter fuer die beiden Euler-Zusatzpakete (Agent 04, PAKETE-1639, Vorlage Codex, geprueft).

Kein Schluessel, kein Netz in diesem Modul: der Aufrufer reicht get(path, params) -> (HTTP-Status, JSON-Dict)
herein (in ZOE: euler_rest.EulerRest.get). Keine Wiederholung, kein Logging von Inhalten.

* room_gifts (Premium Webcast Routes): Kataloginformation eines Raums (welche Geschenk-IDs der Raum listet).
  Keine Aussage ueber gesendete Geschenke, Preis, Empfaenger oder Menge. Ergebnis nur im selben Lauf und
  in derselben Sitzung verwenden (RaumKatalog, je Raum getrennt), bei Lauf- oder Sitzungswechsel verwerfen.
  Echte Ereignisse werden NIE anhand des Katalogs gefiltert.
* agencies (TikTok Dataset Catalog Routes): gezielte Agentursuche fuer die geschuetzte Admin-Ansicht.
  Ein Treffer ist KEINE Creator-Mitgliedschaft und aendert keine Freigabe oder Agenturpruefung.

Erfolg nur, wenn HTTP 200 UND der fachliche code dem belegten Erfolgscode der Route entspricht.
Ist kein Erfolgscode belegt (None), findet kein Abruf statt.
"""
import unicodedata
import re

ID_RE = re.compile(r"[1-9][0-9]{0,19}\Z")  # \Z statt $: kein abschliessendes Zeilenende (Befund 23.12.)


def _id(value):
    return type(value) is str and ID_RE.match(value) is not None


def _body(get, path, params, success_code):
    # Ohne belegten Erfolgscode kein Abruf (Vorgabe: HTTP 200 allein ist kein Erfolg)
    if type(success_code) is not int or success_code not in (0, 200):
        return "unverified_code", None
    try:
        status, doc = get(path, params)
    except Exception:
        return "client_error", None
    if status != 200:
        if status in (401, 403):
            return "denied", None
        if status == 429:
            return "limited", None
        return "http_error", None
    if type(doc) is not dict or type(doc.get("code")) is not int:
        return "invalid", None
    if doc["code"] != success_code:
        return "api_error", None
    return "ok", doc


def room_gifts(get, room, *, success_code):
    """Premium: GET /webcast/rooms/{room_id}/gifts. Rueckgabe (zustand, (room, frozenset(gift_ids)) | None)."""
    if not _id(room):
        return "invalid_room", None
    state, doc = _body(get, f"/webcast/rooms/{room}/gifts", {}, success_code)
    if not doc:
        return state, None
    data = doc.get("response")
    if type(data) is not dict or data.get("room_id") != room:
        return "unverified_room", None
    ids = data.get("page_gifts")
    if (type(ids) is not list or type(data.get("gift_overrides")) is not dict
            or any(type(i) is not int or i <= 0 for i in ids)):
        return "invalid", None
    # Nur Verfuegbarkeit im Katalog. Kein Rueckschluss auf gesendete Geschenke, Preis, Empfaenger, Menge.
    return ("ok" if ids else "empty"), (room, frozenset(map(str, ids)))


def gift_listed(result, room, gift_id):
    """True/False nur bei erfolgreichem Katalog desselben Raums, sonst None (= keine Aussage)."""
    state, value = result
    if state != "ok" or value is None or value[0] != room or not _id(gift_id):
        return None
    return gift_id in value[1]


def agencies(get, query, *, success_code, zaehler=None):
    """Catalog: GET /webcast/agencies/catalog/search (Seite 1, hoechstens 25).
    Rueckgabe (zustand, (((agency_id, name), ...), has_more) | None). Keine Kontakte, URLs oder Anker-IDs.
    00 (25.12.): Ein Name ohne sichtbares Zeichen oder mit nicht druckbarem Zeichen (Cc, Cf, Zs ausser Leerzeichen,
    Zl, Zp) verwirft NUR diesen Eintrag (gezaehlt in zaehler["verworfen"]); die uebrigen gelten weiter. Die ganze
    Antwort bleibt invalid bei Strukturfehlern (Form, Typen, Ziffern-ID, Laenge). Namen werden nie umgeschrieben.
    has_more kommt unveraendert von der Quelle. Sind ALLE Eintraege verworfen: "invalid" (nie "empty")."""
    if type(query) is not str or not 3 <= len(query.strip()) <= 128 or not query.isprintable():
        return "invalid_query", None
    state, doc = _body(get, "/webcast/agencies/catalog/search",
                       {"query": query.strip(), "page": 1}, success_code)
    if not doc:
        return state, None
    rows, more = doc.get("agencies"), doc.get("has_more")
    # Pruefer B P3: has_more ist Pflicht (bool), sonst koennte die Anzeige "keine weiteren" falsch zeigen
    if type(rows) is not list or len(rows) > 25 or type(more) is not bool:
        return "invalid", None
    out, verworfen = {}, 0
    for row in rows:
        if type(row) is not dict:
            return "invalid", None
        key, name = row.get("agency_id"), row.get("name")
        # Struktur: Fehler hier machen die ganze Antwort ungueltig
        if type(key) is not int or not _id(str(key)) or type(name) is not str or len(name) > 256:
            return "invalid", None
        # Inhalt: unbrauchbarer Name -> nur diesen Eintrag verwerfen, nichts ersetzen
        # sichtbar nur mit mindestens einem Zeichen der Kategorie L, N, P oder S (gleiche Regel wie Admin/Sync)
        if not name.isprintable() or not any(unicodedata.category(c)[0] in "LNPS" for c in name):
            verworfen += 1
            continue
        if key in out and out[key] != name:
            return "conflict", None
        out[key] = name
    if type(zaehler) is dict:
        zaehler["verworfen"] = verworfen
    if verworfen and not out:
        # Bauleitung: "empty" heisst ohne Treffer. Alles verworfen ist ein Fehlerzustand (-> fehler/invalid).
        return "invalid", None
    # Der Katalog beschreibt Agenturen, nie eine Mitgliedschaft.
    return ("ok" if out else "empty"), (tuple((str(k), v) for k, v in out.items()), more)


class RaumKatalog:
    """Haelt room_gifts-Ergebnisse NUR fuer einen Lauf und eine Sitzung.
    Ein anderer Lauf oder eine andere Sitzung sieht nichts (kein Uebertrag, kein Speichern)."""

    def __init__(self, lauf_id, sitzung_id):
        if not lauf_id or not sitzung_id:
            raise ValueError("lauf_und_sitzung_noetig")
        self._schluessel = (lauf_id, sitzung_id)
        self._daten = {}
        self._ungueltig = False  # Pruefer B P3: nach einem Wechsel nie wieder annehmen

    def merken(self, lauf_id, sitzung_id, result):
        if self._ungueltig or (lauf_id, sitzung_id) != self._schluessel:
            self._daten.clear()  # Wechsel: alles verwerfen, Katalog bleibt danach dauerhaft leer
            self._ungueltig = True
            return False
        state, value = result
        if state == "ok" and value is not None:
            self._daten[value[0]] = result
            return True
        return False

    def gelistet(self, lauf_id, sitzung_id, room, gift_id):
        if self._ungueltig or (lauf_id, sitzung_id) != self._schluessel:
            self._daten.clear()
            self._ungueltig = True
            return None
        result = self._daten.get(room)
        return None if result is None else gift_listed(result, room, gift_id)
