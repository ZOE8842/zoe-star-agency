# -*- coding: utf-8 -*-
"""Abgesicherter lesender REST-Client fuer die Euler-Zusatzpakete (Agent 04, PAKETE-1639).

Nur Entwurf: Schalter KATALOGE_AKTIV ist AUS. Echtbetrieb erst nach Nesips direktem Ja.
Der Schalter wirkt NUR als Modulkonstante (kein Uebersteuern per Aufruf, wie verbindung_regeln P1).

Nur ueber suche_agenturen / raum_geschenke nutzen. EulerRest._get ist privat und prueft trotzdem selbst
Erfolgscode, Parameter (agencies) und Raumzulassung (room_gifts) (Codex P1).
Schutz je Anfrage (in dieser Reihenfolge, alles vor dem Netz):
  1. Schalter AUS -> keine Anfrage
  2. Route nur aus der Freigabeliste ROUTEN, fester Host api.eulerstream.com, keine Weiterleitung
     (http.client folgt nie einem Redirect; 3xx wird als http_error gewertet)
  3. Haltdatei KATALOG_HALT.txt oder GESPERRT.txt im Euler-Kontrollordner -> keine Anfrage
  4. Deduplizierung: gleiche Route + Parameter im selben Lauf -> gemerktes Ergebnis, keine zweite Anfrage
  5. Lokales Tageskontingent je Route (Datei, atomar geschrieben); Lesefehler sperrt (fail-closed)
  6. genau EIN Versuch, Timeout je Socket-Operation, Gesamtfrist ab Verbindungsaufbau, Groessenlimit
  7. 401/403/429 -> KATALOG_HALT.txt schreiben: keine weitere Anfrage bis ein Mensch die Datei entfernt
Protokoll je Route nur: Zeit, HTTP-Status, Zustand, Nutzanzahl, Verbrauch. Keine Rohdaten, keine Schluessel.
"""
from __future__ import annotations

import json
import os
import http.client
import re
import socket
import ssl
import threading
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


# Codex d587e82 Punkt 3: Sperrcodes nur aus dieser festen Liste; alles andere wird "unbekannt"
SPERR_CODES = frozenset({
    "halt", "belegt", "sperre_unmoeglich", "kontingent_erschoepft", "kontingent_unlesbar",
    "kontingent_unschreibbar", "kontrollordner_fehlt", "ohne_sperre", "parameter_ungueltig",
    "raum_nicht_zugelassen", "route_nicht_freigegeben", "schalter_aus", "schluessel_fehlt", "tls_pflicht",
    "unverified_code", "unbekannt",
})


class KatalogGesperrt(Exception):
    """Anfrage vor dem Netz abgewiesen. Die Meldung ist immer ein Code aus SPERR_CODES (nie ein Inhalt),
    schon beim Erzeugen gefiltert: so liegt nirgends eine Originalmeldung in einer lokalen Variable."""

    def __init__(self, code="unbekannt"):
        super().__init__(code if type(code) is str and code in SPERR_CODES else "unbekannt")


class _NetzFehler(RuntimeError):
    """Interner Netz- bzw. Ausgangsfehler. Meldung nur "netz_<Bezeichner>", schon beim Erzeugen gefiltert."""

    def __init__(self, name):
        sicher = name if type(name) is str and re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,59}", name) else "unbekannt"
        super().__init__("netz_" + sicher)


def _eindeutig(paare):
    """JSON-1803: doppelte Schluessel ablehnen (sonst gewinnt still der letzte Wert, z. B. code 404 + code 200).
    Die Meldung traegt bewusst keinen Inhalt (weder Schluessel noch Wert)."""
    obj = {}
    for key, value in paare:
        if key in obj:
            raise ValueError("mehrdeutiges_json")
        obj[key] = value
    return obj


def _abbruch_einordnen(exc):
    """Codex 614b168: Abbruchausnahme einordnen (Klasse, Code), ohne Meldung oder Kette zu uebernehmen.
    SystemExit-Code nur, wenn int oder None."""
    if isinstance(exc, SystemExit):
        code = exc.code
        return SystemExit, (code if code is None or type(code) is int else None)
    if isinstance(exc, KeyboardInterrupt):
        return KeyboardInterrupt, None
    return BaseException, None


def _abbruch_werfen(abbruch, code):
    # nur ausserhalb von except-Bloecken aufrufen: neue Ausnahme gleicher Art, ohne Meldung, ohne Kette
    if abbruch is SystemExit:
        raise SystemExit(code)
    raise abbruch()


def _jetzt():
    return datetime.now(timezone.utc)


class EulerRest:
    """Ein Objekt je Lauf und Sitzung. Nicht threadsicher (Codex P3): ein Client je Lauf, Sitzung und Thread.
    Anfragen nur ueber suche_agenturen / raum_geschenke; _get ist privat und prueft die Schranken selbst."""

    def __init__(self, api_key_fn, kontroll_ordner, *, lauf_id, sitzung_id, verbindung=HTTPSConnection, uhr=_jetzt,
                 aufloesen=None, oeffnen=None):
        # Pruefer B P2: ein Client gehoert genau zu einem Lauf und einer Sitzung (Dedup gilt nur dort)
        if not lauf_id or not sitzung_id:
            raise ValueError("lauf_und_sitzung_noetig")
        self.bindung = (lauf_id, sitzung_id)
        self._key_fn = api_key_fn  # liefert den Schluessel erst bei Bedarf, wird nie gespeichert oder ausgegeben
        self._ordner = Path(kontroll_ordner)
        self._verbindung = verbindung  # fuer Tests ersetzbar
        # Namensaufloesung (fuer Tests ersetzbar); Standard erst beim Aufruf nachschlagen
        self._aufloesen = aufloesen or (lambda *a: socket.getaddrinfo(*a))
        self._oeffnen = oeffnen or (lambda s, adresse: s.connect(adresse))  # Verbindungsaufbau je Adresse
        self._uhr = uhr
        self._gemerkt = {}  # Deduplizierung je Lauf
        self._erlaubter_raum = None  # nur waehrend raum_geschenke gesetzt (Codex P1)
        self._sperre_behalten = False  # True, wenn die Haltdatei nicht geschrieben werden konnte
        self._sperre_gehalten = False  # nur waehrend _get die Sperrdatei haelt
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
        grund = None
        try:
            fd = os.open(pfad, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            grund = "belegt"
        except OSError:
            grund = "sperre_unmoeglich"
        if grund:
            raise KatalogGesperrt(grund)  # Codex 8bfaf12 P2-4: ausserhalb des except, ohne Verkettung
        try:
            os.write(fd, str(os.getpid()).encode())
        except OSError:
            grund = "sperre_unmoeglich"  # Datei bleibt liegen -> fail-closed
        finally:
            os.close(fd)
        if grund:
            raise KatalogGesperrt(grund)
        return pfad

    def _kontingent_buchen(self, route):
        pfad = self._ordner / KONTINGENT_DATEI
        tag = self._uhr().strftime("%Y-%m-%d")
        d = None
        try:
            d = json.loads(pfad.read_text(encoding="utf-8"), object_pairs_hook=_eindeutig) if pfad.exists() else {}
        except (OSError, ValueError):
            d = None
        if type(d) is not dict:
            raise KatalogGesperrt("kontingent_unlesbar")  # fail-closed, ausserhalb des except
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
        geschrieben = False
        try:
            tmp.write_text(json.dumps(neu), encoding="utf-8")
            os.replace(tmp, pfad)  # atomar
            geschrieben = True
        except OSError:
            pass
        if not geschrieben:
            raise KatalogGesperrt("kontingent_unschreibbar")  # ohne Buchung keine Anfrage
        return n + 1

    def _halt_vormerken(self, route, status):
        # Ohne Dateizugriff (darf auch im except laufen): Merker im Prozess und Sperre behalten
        global _HALT_IM_PROZESS
        self._sperre_behalten = True
        _HALT_IM_PROZESS = f"{route}:{status}"

    def _halt_zuruecknehmen(self, route):
        # nur die eigene Vormerkung "unklar" zuruecknehmen (vor dem Senden war kein Halt gesetzt)
        global _HALT_IM_PROZESS
        if _HALT_IM_PROZESS == f"{route}:unklar":
            _HALT_IM_PROZESS = None
        self._sperre_behalten = False

    def _halt_schreiben(self, route, status):
        # Nur Route, Status, Zeit. Kein Inhalt, kein Schluessel. Zuerst der Merker im Prozess (fail-closed).
        # Codex 8bfaf12 P2-1: zuerst Sperre behalten und Merker setzen, dann schreiben. Bricht das Schreiben
        # ab (auch KeyboardInterrupt/SystemExit), bleibt katalog.lock liegen und stoppt alle Prozesse.
        # Codex 614b168: wird nur noch ausserhalb von except-Bloecken aufgerufen (keine Verkettung).
        self._halt_vormerken(route, status)
        geschrieben = False
        abbruch, abbruch_code = None, None
        try:
            self._halt_datei(route, status)
            geschrieben = True
        except Exception:
            pass  # Datei fehlt -> Sperrdatei bleibt liegen (fail-closed)
        except BaseException as exc:
            # Codex 614b168 Punkt 3/4: Abbruch beim Schreiben nur einordnen, ausserhalb neu und ohne Meldung werfen
            abbruch, abbruch_code = _abbruch_einordnen(exc)
            exc.__traceback__ = None
            del exc
        if abbruch is not None:
            _abbruch_werfen(abbruch, abbruch_code)  # Sperre bleibt liegen (fail-closed)
        if not geschrieben:
            return
        self._sperre_behalten = False  # Halt ist als Datei belegt, die Sperrdatei darf frei werden

    def _halt_datei(self, route, status):
        (self._ordner / HALT_DATEI).write_text(
            f"Euler-Katalog gestoppt: route={route} http={status} zeit={self._zeit()}\n"
            "Keine weitere Anfrage, bis ein Mensch diese Datei nach Pruefung entfernt.\n", encoding="utf-8")

    def _schranken(self, route, path, params):
        # Codex P1: die fachlichen Schranken gelten im Client selbst, nicht nur in den Hilfsfunktionen
        if ERFOLGSCODE.get(route) is None:
            raise KatalogGesperrt("unverified_code")  # kein belegter Erfolgscode -> kein Abruf
        if route == "agencies":
            q = params.get("query")
            if (set(params) != {"query", "page"} or str(params.get("page")) != "1" or type(q) is not str
                    or q != q.strip() or not 3 <= len(q) <= 128 or not q.isprintable()):
                raise KatalogGesperrt("parameter_ungueltig")
        elif route == "room_gifts":
            raum = path.split("/")[3]
            if params or self._erlaubter_raum is None or raum != self._erlaubter_raum:
                raise KatalogGesperrt("raum_nicht_zugelassen")  # nur ueber raum_geschenke mit Zulassung

    # -- Anfrage (privat: nur ueber suche_agenturen / raum_geschenke) ---------------------------
    def _get(self, path, params):
        if KATALOGE_AKTIV is not True:
            raise KatalogGesperrt("schalter_aus")
        if _HALT_IM_PROZESS is not None:
            raise KatalogGesperrt("halt")
        route = self._route(path)
        if type(params) is not dict or any(type(k) is not str or type(v) not in (str, int) for k, v in params.items()):
            raise KatalogGesperrt("parameter_ungueltig")
        self._schranken(route, path, params)
        # Pruefer A P3: {"page": 1} und {"page": "1"} ergeben dieselbe URL -> derselbe Schluessel
        schluessel = (path, tuple(sorted((k, str(v)) for k, v in params.items())))
        if schluessel in self._gemerkt:
            self._log(route, "dedupliziert", self._gemerkt[schluessel][0], None)
            return self._gemerkt[schluessel]
        self._pruefe_halt()
        lock = self._sperre_nehmen()
        self._sperre_gehalten = True
        try:
            # erneut unter der Sperre: Datei UND Prozessmerker (Codex P2: Wettlauf)
            if _HALT_IM_PROZESS is not None:
                raise KatalogGesperrt("halt")
            self._pruefe_halt()
            return self._anfrage(route, path, params, schluessel)
        finally:
            self._sperre_gehalten = False
            if not self._sperre_behalten:
                try:
                    os.unlink(lock)
                except OSError:
                    pass  # verwaiste Sperre -> naechster Lauf fragt nicht an (fail-closed)

    def _anfrage(self, route, path, params, schluessel):
        """Codex 2fb3957: aeussere Huelle. Jede Ausnahme aus der Anfrage (inkl. Schluessel lesen, Netz, Schliessen)
        wird nur eingeordnet und erst AUSSERHALB aller except/finally neu geworfen: gleiche Art, ohne
        Originalmeldung, ohne Kette, ohne Frames der inneren Anfrage. Der Schluessel liegt nur im Halter und
        wird in jedem Fall verworfen."""
        halter = {"kopf": None}
        art, wert, code = None, None, None
        try:
            return self._anfrage_innen(route, path, params, schluessel, halter)
        except KatalogGesperrt as exc:
            art, wert = "sperre", exc.args[0]  # schon beim Erzeugen auf SPERR_CODES gefiltert
            exc.__traceback__ = None
        except _NetzFehler as exc:
            art, wert = "netz", exc.args[0]  # schon beim Erzeugen auf "netz_<Bezeichner>" gefiltert
            exc.__traceback__ = None
        except BaseException as exc:
            if isinstance(exc, Exception):
                # Codex d587e82 Punkt 3: andere Ausnahmen (z. B. RuntimeError mit Schluessel aus einem Callback)
                # nur mit ihrem Typnamen, nie mit ihrer Meldung
                art, wert = "intern", "intern_" + _NetzFehler(type(exc).__name__).args[0][len("netz_"):]
            else:
                art = "abbruch"
                wert, code = _abbruch_einordnen(exc)
            exc.__traceback__ = None
        finally:
            halter["kopf"] = None  # Schluessel in jedem Fall verwerfen
        if art == "sperre":
            raise KatalogGesperrt(wert)
        if art == "abbruch":
            _abbruch_werfen(wert, code)
        raise RuntimeError(wert)

    def _anfrage_innen(self, route, path, params, schluessel, halter):
        # Codex-Review 4ce45f9 Punkt 2: auch bei direktem Aufruf alle Schranken unmittelbar vor dem Netz
        if KATALOGE_AKTIV is not True:
            raise KatalogGesperrt("schalter_aus")
        if _HALT_IM_PROZESS is not None:
            raise KatalogGesperrt("halt")
        if self._sperre_gehalten is not True:
            raise KatalogGesperrt("ohne_sperre")  # nur aus _get heraus (Sperre gehalten)
        if self._route(path) != route or type(params) is not dict:
            raise KatalogGesperrt("route_nicht_freigegeben")
        self._schranken(route, path, params)
        self._pruefe_halt()
        halter["kopf"] = self._kopf()  # vor Kontingent und Netz: fehlt der Schluessel, wird nichts verbraucht
        verbrauch = self._kontingent_buchen(route)
        ziel = path + ("?" + urlencode(sorted(params.items())) if params else "")
        # Codex P2 / Review 4ce45f9 Punkt 3: Gesamtfrist ab Verbindungsaufbau; ein Zeitgeber schliesst den
        # Socket hart, damit troepfelnde Header, Bodies oder Chunk-Daten die Frist nicht umgehen
        ende = time.monotonic() + GESAMT_FRIST_S
        conn = None
        gesendet = False
        abgelaufen = threading.Event()
        # Codex-Review 5619bc3 Punkt 1: eigene Referenzen auf alle Sockets (roh und TLS). http.client setzt bei
        # "Connection: close" conn.sock auf None, liest den Body aber weiter ueber denselben Socket.
        gehaltene = []

        def abbrechen():
            abgelaufen.set()
            for sock in list(gehaltene) + [getattr(conn, "sock", None)]:
                if sock is None:
                    continue
                try:
                    sock.shutdown(socket.SHUT_RDWR)
                except Exception:
                    pass
                try:
                    sock.close()
                except Exception:
                    pass
        wecker = threading.Timer(GESAMT_FRIST_S, abbrechen)
        wecker.daemon = True
        fehler_name = None
        sperr_grund = None
        halt_noetig = False
        abbruch = None  # Klasse der Abbruchausnahme (KeyboardInterrupt, SystemExit, ...) oder None
        abbruch_code = None
        r = None
        sperrstatus = False
        vollstaendig = False
        schliess_abbruch = None
        teile, groesse = [], 0
        try:
            conn = self._verbindung(HOST, timeout=TIMEOUT_S)  # Codex P2: auch Konstruktorfehler filtern
            wecker.start()
            # Pruefer A R4: erst verbinden (inkl. TLS-Handshake), dann Frist pruefen, dann senden
            if isinstance(conn, http.client.HTTPConnection):
                self._tls_pruefen(conn)  # Codex 8bfaf12 P2-3: im Betrieb nur HTTPSConnection
                self._verbinden(conn, ende, abgelaufen, gehaltene)  # eigener, fristgebundener Aufbau
            else:
                verbinden = getattr(conn, "connect", None)  # Test-Attrappen
                if callable(verbinden):
                    verbinden()
            if abgelaufen.is_set() or time.monotonic() > ende:
                raise TimeoutError  # Frist schon im Aufbau verbraucht -> gar nicht erst senden
            # HALT-1747: direkt vor dem Versand erneut Haltdatei, GESPERRT.txt, Prozessmerker und Schalter.
            # Erscheint ein Halt waehrend des Aufbaus: nichts senden, keine neue Haltdatei, Budget bleibt gebucht.
            halt_vor_versand = False
            try:
                self._pruefe_halt()
            except (KatalogGesperrt, OSError):
                halt_vor_versand = True
            if halt_vor_versand or _HALT_IM_PROZESS is not None or KATALOGE_AKTIV is not True:
                raise KatalogGesperrt("halt")  # ausserhalb des except (Codex 8bfaf12 P2-4)
            if abgelaufen.is_set() or time.monotonic() > ende:
                raise TimeoutError
            # Codex 2fb3957 P2-1: Halt VOR dem Senden vormerken (Merker + Sperre behalten), erst bei eindeutigem
            # Ausgang zuruecknehmen. Ein Abbruch an beliebiger Stelle danach bleibt so fail-closed.
            self._halt_vormerken(route, "unklar")
            gesendet = True  # Pruefer A R4: VOR dem Senden setzen (Teilversand zaehlt als gesendet)
            conn.request("GET", ziel, headers=halter["kopf"])
            if abgelaufen.is_set():
                raise TimeoutError
            r = conn.getresponse()
            status = r.status
            if status in (401, 403, 429):
                # KATALOG-1718: Halt direkt nach der Statuszeile, Body gar nicht lesen
                self._halt_schreiben(route, status)
                sperrstatus = True
            else:
                while True:
                    if abgelaufen.is_set() or time.monotonic() > ende:
                        raise TimeoutError
                    stueck = r.read(65536)
                    if not stueck:
                        break
                    groesse += len(stueck)
                    if groesse > MAX_BYTES:
                        raise ValueError("zu_gross")
                    teile.append(stueck)
                if abgelaufen.is_set() or time.monotonic() > ende:
                    raise TimeoutError  # Codex P2: EOF erst nach Fristablauf zaehlt nicht
                # Codex d587e82 Punkt 1: vollstaendig nur, wenn belegt: Content-Length genau erfuellt
                # (http.client: length == 0) oder chunked ohne Fehler bis zum Ende gelesen. Ein Verbindungsende
                # ohne Laengenangabe ist KEIN Beleg.
                # Chunked (Codex 9820f03 Punkt 1): RFC 9112 Abschnitt 8: "incomplete if the zero-sized chunk that
                # terminates the encoding has not been received". Fehlt der Nullchunk, wirft http.client
                # IncompleteRead -> unklar mit Halt. Fehlen nach dem Nullchunk nur Trailer bzw. abschliessende
                # Leerzeile (EOF), wird der Body als vollstaendig behandelt (kein Umbau an http.client).
                # BEWUSSTE CLIENT-TOLERANZ (ROOMINFO-1848): Abschnitt 7.1 (ABNF, "finally terminated by an
                # empty line") verlangt das abschliessende CRLF auch ohne Trailer; die Kodierung ist dann formal
                # NICHT vollstaendig. Akzeptiert wird es nur, weil der Nullchunk das Ende der Daten belegt und das
                # JSON zusaetzlich vollstaendig und eindeutig sein muss. Beides ist in Codex9820f03 getestet.
                laenge = getattr(r, "length", None)
                vollstaendig = getattr(r, "chunked", False) is True or (type(laenge) is int and laenge == 0)
        except BaseException as exc:  # Pruefer A R4: auch KeyboardInterrupt/SystemExit nach dem Senden halten
            # Codex 614b168 (Rest P2-4): hier NUR einordnen und den Halt ohne Dateizugriff vormerken.
            # Halt schreiben, Log und Werfen erst ausserhalb des except, damit keine neue Ausnahme die
            # Netzausnahme (Meldung koennte den Schluessel tragen) als __context__ mitnimmt.
            if not gesendet and isinstance(exc, KatalogGesperrt):
                sperr_grund = str(exc)  # HALT-1747: vor dem Versand gesperrt
            else:
                if gesendet:
                    halt_noetig = True  # Merker und Sperre sind schon vor dem Senden vorgemerkt
                fehler_name = type(exc).__name__
                if not isinstance(exc, Exception):
                    abbruch, abbruch_code = _abbruch_einordnen(exc)
            exc.__traceback__ = None  # Pruefer A R4: keine Frames mit dem Schluessel aufbewahren
            del exc
        finally:
            wecker.cancel()  # Zeitgeber auf jedem Weg beenden
            # Codex 2fb3957 P2-2: jede Ressource einzeln schliessen; ein Abbruch beim Schliessen wird nur
            # eingeordnet und erst nach dem finally (ohne Meldung, ohne Kette) weitergegeben
            for obj in [r, conn] + list(gehaltene):
                zu = getattr(obj, "close", None) if obj is not None else None
                if not callable(zu):
                    continue
                try:
                    zu()
                except Exception:
                    pass
                except BaseException as fehler_zu:
                    if schliess_abbruch is None:
                        schliess_abbruch = _abbruch_einordnen(fehler_zu)
                    fehler_zu.__traceback__ = None
                    del fehler_zu
            halter["kopf"] = None  # Schluessel in jedem Fall verwerfen
        if sperr_grund is not None:
            self._log(route, "halt_vor_versand", None, verbrauch)
            raise KatalogGesperrt(sperr_grund)  # ausserhalb des except: keine Verkettung
        if halt_noetig:
            # Review 4ce45f9 Punkt 1: Anfrage abgeschickt, Ausgang unklar -> dauerhaft halten. Merker und
            # Sperre sind schon vor dem Senden vorgemerkt; ein Abbruch hier bleibt fail-closed.
            self._halt_schreiben(route, "unklar")
        if fehler_name is not None:
            self._log(route, "netzfehler", None, verbrauch)
        if abbruch is None and schliess_abbruch is not None:
            abbruch, abbruch_code = schliess_abbruch  # Halt bleibt vorgemerkt (Ausgang nicht eindeutig)
        if abbruch is not None:
            _abbruch_werfen(abbruch, abbruch_code)  # neu, ohne Originalmeldung, ohne Kette
        if fehler_name is not None:
            # Pruefer A R4: ausserhalb des except-Blocks erzeugt -> kein __context__ mit Original-Ausnahme
            raise _NetzFehler(fehler_name)
        if sperrstatus:
            self._gemerkt[schluessel] = (status, None)
            self._log(route, "abgerufen", status, verbrauch)
            return status, None
        doc = None
        try:
            doc = json.loads(b"".join(teile), object_pairs_hook=_eindeutig)
        except (ValueError, RecursionError):
            doc = None
        if not vollstaendig or type(doc) is not dict:
            # Codex d587e82 Punkt 1/2: abgeschnitten, ohne Laengenbeleg, leer, unlesbar, mehrdeutig oder kein
            # Objekt -> Ausgang unklar: Halt bleibt und wird als Datei belegt (gleich welcher HTTP-Status)
            self._halt_schreiben(route, "unklar")
            self._log(route, "unklare_antwort", status, verbrauch)
            raise _NetzFehler("unklare_antwort")
        ergebnis = (status, doc)
        # einzige Stelle, die den Halt zuruecknimmt: nur nach vollstaendiger, eindeutiger Antwort (JSON-Objekt)
        self._halt_zuruecknehmen(route)
        self._gemerkt[schluessel] = ergebnis
        self._log(route, "abgerufen", status, verbrauch)
        return ergebnis

    def _tls_pruefen(self, conn):
        # Codex 8bfaf12 P2-3: kein Klartext im Produktionsweg. Tests mit lokalem Klartext-Server ersetzen
        # genau diese Methode in der Testdatei (und pruefen dort die aufgeloeste Loopback-Adresse).
        if not isinstance(conn, http.client.HTTPSConnection):
            raise KatalogGesperrt("tls_pflicht")

    def _verbinden(self, conn, ende, abgelaufen, gehaltene):
        """Codex-Review 5619bc3 Punkt 2: Aufbau vollstaendig unter der Gesamtfrist.
        * Namensaufloesung in einem Hilfsthread, gewartet wird nur bis zum Fristende (getaddrinfo ist nicht
          unterbrechbar; der Thread laeuft als Daemon aus, es wurde nichts gesendet).
        * jede Zieladresse nur mit der Restzeit, nacheinander, bis eine verbindet
        * TLS getrennt (do_handshake_on_connect=False), damit der Zeitgeber auch den Handshake abbricht
        Setzt conn.sock; danach nutzt http.client diesen Socket und verbindet nicht erneut."""
        def rest():
            r = ende - time.monotonic()
            if r <= 0 or abgelaufen.is_set():
                raise TimeoutError
            return r
        ergebnis = {}

        def aufloesen():
            try:
                ergebnis["adressen"] = self._aufloesen(conn.host, conn.port, 0, socket.SOCK_STREAM)
            except Exception as exc:
                ergebnis["fehler"] = type(exc).__name__
        th = threading.Thread(target=aufloesen, daemon=True)
        th.start()
        th.join(rest())
        if th.is_alive():
            raise TimeoutError  # Namensaufloesung haengt
        if "fehler" in ergebnis or not ergebnis.get("adressen"):
            raise OSError("aufloesung")
        roh = None
        for fam, typ, proto, _name, adresse in ergebnis["adressen"]:
            s = socket.socket(fam, typ, proto)
            gehaltene.append(s)  # sofort, damit der Zeitgeber auch einen haengenden connect abbricht
            s.settimeout(min(TIMEOUT_S, rest()))
            verbunden = False
            try:
                self._oeffnen(s, adresse)
                verbunden = True
            except OSError:
                pass
            if verbunden:
                roh = s
                break
            try:
                s.close()
            except Exception:
                pass
            rest()  # ausserhalb des except (Codex 614b168): Frist abgelaufen -> TimeoutError ohne Kette
        if roh is None:
            raise OSError("keine_adresse")
        roh.settimeout(min(TIMEOUT_S, rest()))
        if isinstance(conn, http.client.HTTPSConnection):
            tls = ssl.create_default_context().wrap_socket(roh, server_hostname=conn.host,
                                                            do_handshake_on_connect=False)
            gehaltene.append(tls)
            # Codex 8bfaf12 P2-2: hat der Zeitgeber vor dem Eintragen gefeuert, kannte er nur den abgetrennten
            # Rohsocket -> jetzt Frist pruefen; danach erreicht er den TLS-Socket sicher
            tls.settimeout(min(TIMEOUT_S, rest()))
            tls.do_handshake()
            roh = tls
        rest()
        conn.sock = roh

    def _kopf(self):
        # Pruefer A P3: Schluessel nur in dieser kurzen Hilfsfunktion; Codex P2: Fehler des Providers filtern
        key, kaputt = None, False
        try:
            key = self._key_fn()
        except Exception:
            kaputt = True  # Originalmeldung kann den Schluessel enthalten -> nicht verketten
        if kaputt or type(key) is not str or not re.fullmatch(r"[\x21-\x7e]{8,200}", key):
            raise KatalogGesperrt("schluessel_fehlt")
        return {"x-api-key": key, "Accept": "application/json"}

    def _zeit(self):
        """Codex 9820f03 Punkt 2: Uhr abgesichert. Fehler -> None (Eintrag bleibt). Ein Abbruch
        (KeyboardInterrupt/SystemExit) wird nur eingeordnet und ausserhalb des except neu geworfen,
        ohne Meldung und ohne Kette."""
        zeit, abbruch, code = None, None, None
        try:
            zeit = self._uhr().isoformat(timespec="seconds")
        except Exception:
            zeit = None
        except BaseException as exc:
            abbruch, code = _abbruch_einordnen(exc)
            exc.__traceback__ = None
            del exc
        if abbruch is not None:
            _abbruch_werfen(abbruch, code)
        return zeit if type(zeit) is str else None

    def _log(self, route, art, status, verbrauch, nutzanzahl=None, zustand=None):
        # Zeit vor dem Eintrag holen; ein Abbruch aus der Uhr verhindert nur den Eintrag, nie einen Halt
        # (Halt wird an allen Stellen VOR dem Protokollieren vorgemerkt bzw. geschrieben)
        self.protokoll.append({"route": route, "zeit": self._zeit(), "art": art,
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
            return self._client._get(path, params)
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
    zaehler = {}
    erg = _mit_sperre(agencies(g, query, success_code=ERFOLGSCODE["agencies"], zaehler=zaehler), g)
    client._nutz("agencies", erg[0], len(erg[1][0]) if erg[1] else 0, start)
    if zaehler.get("verworfen"):
        # nur die Anzahl verworfener Eintraege, lokal; keine Namen, keine Kennungen
        client.protokoll[-1]["verworfen"] = zaehler["verworfen"]
    return erg


def raum_geschenke(client: EulerRest, room: str, *, zugelassen_aktiv, katalog: RaumKatalog, lauf_id, sitzung_id):
    """Premium-Katalog eines bereits zugelassenen aktiven Raums, nur fuer diesen Lauf und diese Sitzung.
    Reine Kataloginformation: daraus werden keine Ereignisse abgeleitet und keine echten Ereignisse gefiltert."""
    if KATALOGE_AKTIV is not True:
        return "aus", None
    if client.bindung != (lauf_id, sitzung_id):
        client._log("room_gifts", "ohne_anfrage", None, None, 0, "sitzung_wechsel")
        return "sitzung_wechsel", None  # Pruefer B P2: alter Client darf nicht in neuer Sitzung antworten
    # KATALOGSITZUNG-1136: auch ein nach Sitzungswechsel dauerhaft ungueltiger Katalog wird abgewiesen
    if getattr(katalog, "_schluessel", None) != client.bindung or getattr(katalog, "_ungueltig", True) is not False:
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
    client._erlaubter_raum = room  # nur fuer diesen einen Aufruf freigegeben
    try:
        erg = _mit_sperre(room_gifts(g, room, success_code=ERFOLGSCODE["room_gifts"]), g)
    finally:
        client._erlaubter_raum = None
    katalog.merken(lauf_id, sitzung_id, erg)
    client._nutz("room_gifts", erg[0], len(erg[1][1]) if erg[1] else 0, start)
    return erg
