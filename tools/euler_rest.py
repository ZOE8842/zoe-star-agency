# -*- coding: utf-8 -*-
"""Abgesicherter lesender REST-Client fuer die Euler-Zusatzpakete (Agent 04, PAKETE-1639).

Nur Entwurf: Schalter KATALOGE_AKTIV ist AUS. Echtbetrieb erst nach Nesips direktem Ja.
Der Schalter wirkt NUR als Modulkonstante (kein Uebersteuern per Aufruf, wie verbindung_regeln P1).

Schutz je Anfrage (in dieser Reihenfolge, alles vor dem Netz):
  1. Schalter AUS -> keine Anfrage
  2. Route nur aus der Freigabeliste ROUTEN, fester Host api.eulerstream.com, keine Weiterleitung
     (http.client folgt nie einem Redirect; 3xx wird als http_error gewertet)
  3. Haltdatei KATALOG_HALT.txt oder GESPERRT.txt im Euler-Kontrollordner -> keine Anfrage
  4. Deduplizierung: gleiche Route + Parameter im selben Lauf -> gemerktes Ergebnis, keine zweite Anfrage
  5. Lokales Tageskontingent je Route (Datei, atomar geschrieben); Lesefehler sperrt (fail-closed)
  6. genau EIN Versuch, Timeout je Socket-Operation und Gesamtfrist, Groessenlimit der Antwort
  7. 401/403/429 -> KATALOG_HALT.txt schreiben: keine weitere Anfrage bis ein Mensch die Datei entfernt
Protokoll je Route nur: Zeit, HTTP-Status, Zustand, Nutzanzahl, Verbrauch. Keine Rohdaten, keine Schluessel.
"""
from __future__ import annotations

import json
import os
import re
import time
from datetime import datetime, timezone
from http.client import HTTPSConnection
from pathlib import Path
from urllib.parse import urlencode

from euler_catalogs import RaumKatalog, agencies, room_gifts

# Schalter: Standard AUS (Echtbetrieb erst nach Nesips direktem Ja)
KATALOGE_AKTIV = False

HOST = "api.eulerstream.com"
TIMEOUT_S = 10
GESAMT_FRIST_S = 20
MAX_BYTES = 1_000_000

# Freigabeliste: nur diese zwei Routen
ROUTEN = {
    "room_gifts": re.compile(r"/webcast/rooms/[1-9][0-9]{0,19}/gifts\Z"),
    "agencies": re.compile(r"/webcast/agencies/catalog/search\Z"),
}

# Erfolgscode je Route NUR aus belegtem Vertrag oder lokalem Statusbeleg, sonst None (= kein Abruf).
ERFOLGSCODE = {
    # Beleg: lokaler Statusbeleg 23.12.2026 06:31:56 (Agent 04, einmaliger Abruf), HTTP 200 und code 200
    # mit 2 Treffern; BEFUND_EULER_WS_2026-12-23.md Abschnitt 6.6/6.11. Doku nennt code nur als "number".
    "agencies": 200,
    # Kein Beleg: Probe 23.12. ~15:16 lieferte HTTP 200, der fachliche code ging verloren (Ausgabefehler,
    # BEFUND 6.11). Die Doku (md/RetrieveRoomGifts) nennt code nur als "number". Deshalb None -> kein Abruf.
    "room_gifts": None,
}

# Lokales Tageskontingent je Route (UTC-Tag). Klein, weil nur gezielte Einzelabfragen vorgesehen sind.
TAGES_BUDGET = {"agencies": 50, "room_gifts": 100}

HALT_DATEI = "KATALOG_HALT.txt"
SPERR_DATEI = "GESPERRT.txt"
KONTINGENT_DATEI = "katalog_kontingent.json"
SPERR_LOCK = "katalog.lock"  # exklusiv je Anfrage (Pruefer A P2: Kontingent-Wettlauf zweier Prozesse)

# Pruefer A P2: Halt nach 401/403/429 auch im Speicher (Prozess), falls das Schreiben der Haltdatei scheitert
_HALT_IM_PROZESS = None


class KatalogGesperrt(Exception):
    """Anfrage vor dem Netz abgewiesen (Grund als kurzer Code, nie mit Inhalt)."""


def _jetzt():
    return datetime.now(timezone.utc)


class EulerRest:
    """Ein Objekt je Lauf. get(path, params) -> (status, dict|None)."""

    def __init__(self, api_key_fn, kontroll_ordner, *, lauf_id, sitzung_id, verbindung=HTTPSConnection, uhr=_jetzt):
        # Pruefer B P2: ein Client gehoert genau zu einem Lauf und einer Sitzung (Dedup gilt nur dort)
        if not lauf_id or not sitzung_id:
            raise ValueError("lauf_und_sitzung_noetig")
        self.bindung = (lauf_id, sitzung_id)
        self._key_fn = api_key_fn  # liefert den Schluessel erst bei Bedarf, wird nie gespeichert oder ausgegeben
        self._ordner = Path(kontroll_ordner)
        self._verbindung = verbindung  # fuer Tests ersetzbar
        self._uhr = uhr
        self._gemerkt = {}  # Deduplizierung je Lauf
        self.protokoll = []  # nur Status, Nutzanzahl, Zeit, Verbrauch

    # -- Schutz vor dem Netz ------------------------------------------------------------------
    def _route(self, path):
        for name, muster in ROUTEN.items():
            if type(path) is str and muster.match(path):
                return name
        raise KatalogGesperrt("route_nicht_freigegeben")

    def _pruefe_halt(self):
        if not self._ordner.is_absolute() or not self._ordner.is_dir():
            raise KatalogGesperrt("kontrollordner_fehlt")
        for f in self._ordner.iterdir():
            if f.name.casefold() in (HALT_DATEI.casefold(), SPERR_DATEI.casefold()):
                raise KatalogGesperrt("halt")

    def _sperre_nehmen(self):
        # Exklusive Sperrdatei: nur EIN Prozess fragt gleichzeitig an. Liegt sie schon (auch nach Absturz),
        # wird nicht angefragt (fail-closed); ein Mensch entfernt eine verwaiste Sperre.
        pfad = self._ordner / SPERR_LOCK
        try:
            fd = os.open(pfad, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            raise KatalogGesperrt("belegt") from None
        except OSError:
            raise KatalogGesperrt("sperre_unmoeglich") from None
        try:
            os.write(fd, str(os.getpid()).encode())
        except OSError:
            raise KatalogGesperrt("sperre_unmoeglich") from None  # Datei bleibt liegen -> fail-closed
        finally:
            os.close(fd)
        return pfad

    def _kontingent_buchen(self, route):
        pfad = self._ordner / KONTINGENT_DATEI
        tag = self._uhr().strftime("%Y-%m-%d")
        try:
            d = json.loads(pfad.read_text(encoding="utf-8")) if pfad.exists() else {}
            if type(d) is not dict:
                raise ValueError
        except (OSError, ValueError):
            raise KatalogGesperrt("kontingent_unlesbar") from None  # fail-closed
        # KATALOG-1718: ein beschaedigter Tageswert (z. B. Liste) darf das Budget nicht zuruecksetzen
        heute = d.get(tag, {})
        if type(heute) is not dict:
            raise KatalogGesperrt("kontingent_unlesbar")
        n = heute.get(route, 0)
        if type(n) is not int or n < 0:
            raise KatalogGesperrt("kontingent_unlesbar")
        if n >= TAGES_BUDGET[route]:
            raise KatalogGesperrt("kontingent_erschoepft")
        heute[route] = n + 1
        neu = {tag: heute}  # nur der aktuelle Tag bleibt erhalten
        tmp = pfad.with_name(f"{pfad.stem}.{os.getpid()}.tmp")  # Pruefer A: Name je Prozess
        try:
            tmp.write_text(json.dumps(neu), encoding="utf-8")
            os.replace(tmp, pfad)  # atomar
        except OSError:
            raise KatalogGesperrt("kontingent_unschreibbar") from None  # ohne Buchung keine Anfrage
        return n + 1

    def _halt_schreiben(self, route, status):
        # Nur Route, Status, Zeit. Kein Inhalt, kein Schluessel. Zuerst der Merker im Prozess (fail-closed).
        global _HALT_IM_PROZESS
        _HALT_IM_PROZESS = f"{route}:{status}"
        try:
            self._halt_datei(route, status)
        except OSError:
            pass  # Merker im Prozess haelt trotzdem; Datei fehlt -> im Protokoll sichtbar ueber zustand

    def _halt_datei(self, route, status):
        (self._ordner / HALT_DATEI).write_text(
            f"Euler-Katalog gestoppt: route={route} http={status} zeit={self._uhr().isoformat(timespec='seconds')}\n"
            "Keine weitere Anfrage, bis ein Mensch diese Datei nach Pruefung entfernt.\n", encoding="utf-8")

    # -- Anfrage ------------------------------------------------------------------------------
    def get(self, path, params):
        if KATALOGE_AKTIV is not True:
            raise KatalogGesperrt("schalter_aus")
        if _HALT_IM_PROZESS is not None:
            raise KatalogGesperrt("halt")
        route = self._route(path)
        if type(params) is not dict or any(type(k) is not str or type(v) not in (str, int) for k, v in params.items()):
            raise KatalogGesperrt("parameter_ungueltig")
        # Pruefer A P3: {"page": 1} und {"page": "1"} ergeben dieselbe URL -> derselbe Schluessel
        schluessel = (path, tuple(sorted((k, str(v)) for k, v in params.items())))
        if schluessel in self._gemerkt:
            self._log(route, "dedupliziert", self._gemerkt[schluessel][0], None)
            return self._gemerkt[schluessel]
        self._pruefe_halt()
        lock = self._sperre_nehmen()
        try:
            self._pruefe_halt()  # erneut unter der Sperre: ein anderer Prozess kann gerade gestoppt haben
            return self._anfrage(route, path, params, schluessel)
        finally:
            try:
                os.unlink(lock)
            except OSError:
                pass  # verwaiste Sperre -> naechster Lauf fragt nicht an (fail-closed)

    def _anfrage(self, route, path, params, schluessel):
        kopf = self._kopf()  # vor Kontingent und Netz: fehlt der Schluessel, wird nichts verbraucht
        verbrauch = self._kontingent_buchen(route)
        ziel = path + ("?" + urlencode(sorted(params.items())) if params else "")
        conn = self._verbindung(HOST, timeout=TIMEOUT_S)
        try:
            conn.request("GET", ziel, headers=kopf)
            r = conn.getresponse()
            status = r.status
            if status in (401, 403, 429):
                # KATALOG-1718: Halt direkt nach der Statuszeile, Body gar nicht lesen
                # (vorher: Timeout beim Lesen -> netzfehler ohne Halt -> naechste Suche fragte erneut an)
                self._halt_schreiben(route, status)
                self._gemerkt[schluessel] = (status, None)
                self._log(route, "abgerufen", status, verbrauch)
                return status, None
            ende = time.monotonic() + GESAMT_FRIST_S
            teile, groesse = [], 0
            while True:
                if time.monotonic() > ende:
                    raise TimeoutError
                stueck = r.read(65536)
                if not stueck:
                    break
                groesse += len(stueck)
                if groesse > MAX_BYTES:
                    raise ValueError("zu_gross")
                teile.append(stueck)
        except Exception as exc:
            name = type(exc).__name__
            self._log(route, "netzfehler", None, verbrauch)
            raise RuntimeError(f"netz_{name}") from None  # nie Pfad, Parameter oder Schluessel im Text
        finally:
            conn.close()
            del kopf  # Schluessel nicht laenger als noetig im Frame halten
        try:
            doc = json.loads(b"".join(teile))
        except (ValueError, RecursionError):
            doc = None
        if type(doc) is not dict:
            doc = None
        ergebnis = (status, doc)
        self._gemerkt[schluessel] = ergebnis
        self._log(route, "abgerufen", status, verbrauch)
        return ergebnis

    def _kopf(self):
        # Pruefer A P3: Schluessel nur in dieser kurzen Hilfsfunktion, nicht als lokale Variable in get()
        key = self._key_fn()
        if type(key) is not str or not re.fullmatch(r"[\x21-\x7e]{8,200}", key):
            raise KatalogGesperrt("schluessel_fehlt")
        return {"x-api-key": key, "Accept": "application/json"}

    def _log(self, route, art, status, verbrauch, nutzanzahl=None, zustand=None):
        self.protokoll.append({"route": route, "zeit": self._uhr().isoformat(timespec="seconds"), "art": art,
                               "http": status, "verbrauch_heute": verbrauch, "nutzanzahl": nutzanzahl,
                               "zustand": zustand})

    def _nutz(self, route, zustand, nutzanzahl, start):
        # Pruefer B P2: nur Eintraege, die DIESER Aufruf angelegt hat (ab Index start), ergaenzen.
        # Ohne eigenen Eintrag (Sperre, ungueltige Eingabe, kein Erfolgscode): neuer Eintrag "ohne_anfrage".
        if len(self.protokoll) > start:
            e = self.protokoll[-1]
            e["zustand"], e["nutzanzahl"] = zustand, nutzanzahl
        else:
            self._log(route, "ohne_anfrage", None, None, nutzanzahl, zustand)


class _GetMitSperre:
    """euler_catalogs._body faengt jede Ausnahme als client_error. Eine Sperre VOR dem Netz soll aber sichtbar
    als gesperrt_<grund> zurueckkommen: deshalb die Sperre hier merken und nach dem Adapter melden."""

    def __init__(self, client):
        self._client = client
        self.sperre = None

    def __call__(self, path, params):
        try:
            return self._client.get(path, params)
        except KatalogGesperrt as exc:
            self.sperre = str(exc)
            raise


def _mit_sperre(erg, g):
    return ("gesperrt_" + g.sperre, None) if g.sperre else erg


def suche_agenturen(client: EulerRest, query: str):
    """Gezielte Agentursuche fuer die geschuetzte Admin-Ansicht.
    Ergebnis: (zustand, (((agency_id, name), ...), has_more) | None). Kein Mitgliedschaftsbeleg."""
    if KATALOGE_AKTIV is not True:
        return "aus", None
    start = len(client.protokoll)
    g = _GetMitSperre(client)
    erg = _mit_sperre(agencies(g, query, success_code=ERFOLGSCODE["agencies"]), g)
    client._nutz("agencies", erg[0], len(erg[1][0]) if erg[1] else 0, start)
    return erg


def raum_geschenke(client: EulerRest, room: str, *, zugelassen_aktiv, katalog: RaumKatalog, lauf_id, sitzung_id):
    """Premium-Katalog eines bereits zugelassenen aktiven Raums, nur fuer diesen Lauf und diese Sitzung.
    Reine Kataloginformation: daraus werden keine Ereignisse abgeleitet und keine echten Ereignisse gefiltert."""
    if KATALOGE_AKTIV is not True:
        return "aus", None
    if client.bindung != (lauf_id, sitzung_id):
        client._log("room_gifts", "ohne_anfrage", None, None, 0, "sitzung_wechsel")
        return "sitzung_wechsel", None  # Pruefer B P2: alter Client darf nicht in neuer Sitzung antworten
    if getattr(katalog, "_schluessel", None) != client.bindung:
        client._log("room_gifts", "ohne_anfrage", None, None, 0, "katalog_falsch")
        return "katalog_falsch", None  # Pruefer B P3: Katalog muss zu Lauf und Sitzung des Clients passen
    try:
        frei = zugelassen_aktiv(room) is True
    except Exception:
        frei = False
    if not frei:
        client._log("room_gifts", "ohne_anfrage", None, None, 0, "nicht_zugelassen")
        return "nicht_zugelassen", None
    start = len(client.protokoll)
    g = _GetMitSperre(client)
    erg = _mit_sperre(room_gifts(g, room, success_code=ERFOLGSCODE["room_gifts"]), g)
    katalog.merken(lauf_id, sitzung_id, erg)
    client._nutz("room_gifts", erg[0], len(erg[1][1]) if erg[1] else 0, start)
    return erg
