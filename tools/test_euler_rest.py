# -*- coding: utf-8 -*-
"""Tests euler_rest.py: Schalter, Freigabeliste, Halt, Deduplizierung, Kontingent, Groesse, Stopp, Protokoll.
Kein Netz: die Verbindung ist eine Attrappe. Aufruf: cd tools && python -B test_euler_rest.py"""
import json
import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

import euler_rest as E
from euler_catalogs import RaumKatalog

R = "9007199254740993123"
KEY = "testschluessel_abcdef123"
UHR = lambda: datetime(2026, 12, 23, 16, 0, 0, tzinfo=timezone.utc)


class Antwort:
    def __init__(self, status, body):
        self.status = status
        self._b = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.length = len(self._b)  # wie http.client: Restlaenge laut Content-Length
        self.chunked = False

    def read(self, n=-1):
        b, self._b = self._b[:n], self._b[n:]
        if self.length is not None:
            self.length -= len(b)
        return b


def attrappe(status=200, body=None, fehler=None, fehler_connect=None):
    """Fabrik fuer HTTPSConnection-Ersatz; zaehlt Anfragen und merkt Host und Ziel."""
    st = {"anfragen": 0, "host": None, "ziel": None, "headers": None}

    class Verbindung:
        def __init__(self, host, timeout=None):
            st["host"], st["timeout"] = host, timeout

        def connect(self):
            st["connect"] = st.get("connect", 0) + 1
            if fehler_connect:
                raise fehler_connect

        def request(self, method, ziel, headers=None):
            st["anfragen"] += 1
            st["ziel"], st["headers"], st["method"] = ziel, headers, method
            if fehler:
                raise fehler

        def getresponse(self):
            return Antwort(status, body if body is not None else {"code": 200, "agencies": [], "has_more": False})

        def close(self):
            pass
    return Verbindung, st


class Basis(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.ordner = Path(self.tmp.name)
        self.an = mock.patch.object(E, "KATALOGE_AKTIV", True)
        self.an.start()
        E._HALT_IM_PROZESS = None  # Prozess-Merker je Test zuruecksetzen (im Betrieb bleibt er bis Neustart)

    def tearDown(self):
        self.an.stop()
        self.tmp.cleanup()

    def client(self, **kw):
        v, st = attrappe(**kw)
        return E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR), st


class Schalter(Basis):
    def test_standard_aus(self):
        self.an.stop()
        try:
            self.assertIs(E.KATALOGE_AKTIV, False)
            c, st = self.client()
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("aus", None))
            with self.assertRaises(E.KatalogGesperrt):
                c._get("/webcast/agencies/catalog/search", {"query": "x"})
            self.assertEqual(st["anfragen"], 0)
        finally:
            self.an.start()

    def test_schalter_nur_echtes_true(self):
        with mock.patch.object(E, "KATALOGE_AKTIV", 1):
            c, st = self.client()
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("aus", None))
            self.assertEqual(st["anfragen"], 0)


class Verworfen(Basis):
    """Verworfene Katalogeintraege: nur die Anzahl lokal im Protokoll, ohne Namen und Kennungen."""

    def test_einige_verworfen_ok_mit_zaehlprotokoll(self):
        c, st = self.client(body={"code": 200, "agencies": [{"agency_id": 5, "name": "A"},
                                                             {"agency_id": 777001, "name": "Geheim\u00a0Name"}],
                                  "has_more": False})
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("ok", ((("5", "A"),), False)))
        self.assertEqual(c.protokoll[-1]["verworfen"], 1)
        text = repr(c.protokoll)
        self.assertNotIn("Geheim", text)
        self.assertNotIn("777001", text)

    def test_alle_verworfen_fehlerzustand(self):
        c, st = self.client(body={"code": 200, "agencies": [{"agency_id": 5, "name": "\u200b"}], "has_more": False})
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("invalid", None))
        self.assertEqual(c.protokoll[-1]["verworfen"], 1)

    def test_keiner_verworfen_wie_bisher(self):
        c, st = self.client(body={"code": 200, "agencies": [{"agency_id": 5, "name": "A"}], "has_more": True})
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("ok", ((("5", "A"),), True)))
        self.assertNotIn("verworfen", c.protokoll[-1])


class Weg(Basis):
    def test_fester_host_route_und_kopf(self):
        c, st = self.client(body={"code": 200, "agencies": [{"agency_id": 5, "name": "A"}], "has_more": True})
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("ok", ((("5", "A"),), True)))
        self.assertEqual(st["host"], "api.eulerstream.com")
        self.assertEqual(st["method"], "GET")
        self.assertEqual(st["ziel"], "/webcast/agencies/catalog/search?page=1&query=ZOE+STAR")
        self.assertEqual(st["headers"]["x-api-key"], KEY)
        self.assertEqual(st["timeout"], E.TIMEOUT_S)

    def test_freigabeliste(self):
        c, st = self.client()
        for path in ("/accounts/me", "/webcast/rooms/1/chat", "https://evil/x", "/webcast/rooms/../gifts",
                     "/webcast/agencies/catalog/search/../x", "/webcast/rooms/" + R + "/gifts\n"):
            with self.assertRaises(E.KatalogGesperrt):
                c._get(path, {})
        self.assertEqual(st["anfragen"], 0)

    def test_weiterleitung_wird_nicht_verfolgt(self):
        c, st = self.client(status=302, body=b"")
        # keine Weiterleitung verfolgt; leerer Body ist kein eindeutiger Ausgang -> unklar mit Halt
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertEqual(st["anfragen"], 1)
        self.assertIn("http=unklar", (self.ordner / E.HALT_DATEI).read_text(encoding="utf-8"))
        E._HALT_IM_PROZESS = None
        (self.ordner / E.HALT_DATEI).unlink()
        c, st = self.client(status=302, body={"code": 302})
        self.assertEqual(E.suche_agenturen(c, "andere"), ("http_error", None))  # eindeutig, aber nicht verfolgt


class Stopp(Basis):
    def test_401_403_429_schreiben_halt(self):
        for status, zustand in ((401, "denied"), (403, "denied"), (429, "limited")):
            for f in self.ordner.iterdir():
                f.unlink()
            E._HALT_IM_PROZESS = None  # je Status neu beginnen
            c, st = self.client(status=status, body={"code": status})
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), (zustand, None))
            halt = (self.ordner / E.HALT_DATEI).read_text(encoding="utf-8")
            self.assertIn(f"http={status}", halt)
            self.assertNotIn(KEY, halt)
            # neuer Lauf, neue Suche: keine Anfrage mehr
            c2, st2 = self.client()
            self.assertEqual(E.suche_agenturen(c2, "andere"), ("gesperrt_halt", None))
            self.assertEqual(st2["anfragen"], 0)

    def test_gesperrt_txt_im_euler_ordner(self):
        (self.ordner / "gesperrt.TXT").write_text("x", encoding="utf-8")
        c, st = self.client()
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_halt", None))
        self.assertEqual(st["anfragen"], 0)

    def test_netzfehler_ohne_schluessel_im_text(self):
        c, st = self.client(fehler=ConnectionResetError("geheim " + KEY))
        with self.assertRaises(RuntimeError) as ctx:
            c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertEqual(str(ctx.exception), "netz_ConnectionResetError")
        self.assertIsNone(ctx.exception.__cause__)
        self.assertIsNone(ctx.exception.__context__)  # Pruefer A R4: keine Original-Ausnahme in der Kette
        # ueber den Adapter: client_error, genau eine Anfrage, keine Wiederholung
        # (erster Teil hat nach dem Senden "unklar" gehalten -> fuer den zweiten Teil zuruecksetzen)
        E._HALT_IM_PROZESS = None
        (self.ordner / E.HALT_DATEI).unlink(missing_ok=True)
        c, st = self.client(fehler=TimeoutError())
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertEqual(st["anfragen"], 1)

    def test_groessenlimit(self):
        c, st = self.client(body=b"x" * (E.MAX_BYTES + 10))
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))


class PrueferA(Basis):
    def test_halt_auch_wenn_haltdatei_scheitert(self):
        c, st = self.client(status=429, body={"code": 429})
        with mock.patch.object(E.EulerRest, "_halt_datei", side_effect=OSError("drive")):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("limited", None))
        self.assertFalse((self.ordner / E.HALT_DATEI).exists())
        c2, st2 = self.client()
        self.assertEqual(E.suche_agenturen(c2, "andere"), ("gesperrt_halt", None))
        self.assertEqual(st2["anfragen"], 0)

    def test_belegte_sperre_fragt_nicht_an(self):
        (self.ordner / E.SPERR_LOCK).write_text("123", encoding="utf-8")
        c, st = self.client()
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_belegt", None))
        self.assertEqual(st["anfragen"], 0)

    def test_sperre_wird_freigegeben(self):
        c, st = self.client()
        E.suche_agenturen(c, "ZOE STAR")
        self.assertFalse((self.ordner / E.SPERR_LOCK).exists())
        c, st = self.client(fehler=TimeoutError())
        E.suche_agenturen(c, "andere")
        self.assertFalse((self.ordner / E.SPERR_LOCK).exists())

    def test_dedup_normalisiert(self):
        c, st = self.client()
        c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": "1"})
        self.assertEqual(st["anfragen"], 1)

    def test_kontingent_unschreibbar_keine_anfrage(self):
        c, st = self.client()
        with mock.patch.object(E.os, "replace", side_effect=OSError("voll")):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_kontingent_unschreibbar", None))
        self.assertEqual(st["anfragen"], 0)

    def test_fehlender_schluessel_vor_dem_netz(self):
        v, st = attrappe()
        c = E.EulerRest(lambda: "", self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_schluessel_fehlt", None))
        self.assertEqual(st["anfragen"], 0)
        self.assertIsNone(st["host"])  # nicht einmal eine Verbindung aufgebaut


class PrueferB(Basis):
    def test_protokoll_ueberschreibt_keinen_frueheren_abruf(self):
        with mock.patch.dict(E.TAGES_BUDGET, {"agencies": 1}):
            c, st = self.client(body={"code": 200, "agencies": [{"agency_id": 5, "name": "A"}], "has_more": False})
            self.assertEqual(E.suche_agenturen(c, "aaa")[0], "ok")
            self.assertEqual(E.suche_agenturen(c, "bbb")[0], "gesperrt_kontingent_erschoepft")
            self.assertEqual(E.suche_agenturen(c, "x")[0], "invalid_query")
        self.assertEqual([(e["art"], e["zustand"], e["nutzanzahl"], e["http"]) for e in c.protokoll],
                         [("abgerufen", "ok", 1, 200), ("ohne_anfrage", "gesperrt_kontingent_erschoepft", 0, None),
                          ("ohne_anfrage", "invalid_query", 0, None)])

    def test_sitzungswechsel_kein_alter_client(self):
        body = {"code": 200, "response": {"room_id": R, "page_gifts": [1], "gift_overrides": {}}}
        with mock.patch.dict(E.ERFOLGSCODE, {"room_gifts": 200}):
            c, st = self.client(body=body)
            k1 = RaumKatalog("l1", "s1")
            self.assertEqual(E.raum_geschenke(c, R, zugelassen_aktiv=lambda r: True, katalog=k1,
                                              lauf_id="l1", sitzung_id="s1")[0], "ok")
            k2 = RaumKatalog("l1", "s2")
            self.assertEqual(E.raum_geschenke(c, R, zugelassen_aktiv=lambda r: True, katalog=k2,
                                              lauf_id="l1", sitzung_id="s2"), ("sitzung_wechsel", None))
            self.assertIsNone(k2.gelistet("l1", "s2", R, "1"))
            self.assertEqual(st["anfragen"], 1)

    def test_ohne_bindung_kein_client(self):
        v, st = attrappe()
        with self.assertRaises(ValueError):
            E.EulerRest(lambda: KEY, self.ordner, lauf_id="", sitzung_id="s1", verbindung=v)

    def test_premium_halt_und_schalter(self):
        with mock.patch.dict(E.ERFOLGSCODE, {"room_gifts": 200}):
            c, st = self.client(status=403, body={"code": 403})
            k = RaumKatalog("l1", "s1")
            self.assertEqual(E.raum_geschenke(c, R, zugelassen_aktiv=lambda r: True, katalog=k,
                                              lauf_id="l1", sitzung_id="s1"), ("denied", None))
            self.assertTrue((self.ordner / E.HALT_DATEI).exists())
        with mock.patch.object(E, "KATALOGE_AKTIV", 1):
            c, st = self.client()
            self.assertEqual(E.raum_geschenke(c, R, zugelassen_aktiv=lambda r: True, katalog=RaumKatalog("l1", "s1"),
                                              lauf_id="l1", sitzung_id="s1"), ("aus", None))
            self.assertEqual(st["anfragen"], 0)

    def test_kontingent_je_route_und_tageswechsel(self):
        with mock.patch.dict(E.TAGES_BUDGET, {"agencies": 1, "room_gifts": 1}):
            c, st = self.client()
            self.assertEqual(E.suche_agenturen(c, "aaa")[0], "empty")
            self.assertEqual(E.suche_agenturen(c, "bbb")[0], "gesperrt_kontingent_erschoepft")
            d = json.loads((self.ordner / E.KONTINGENT_DATEI).read_text(encoding="utf-8"))
            self.assertEqual(d, {"2026-12-23": {"agencies": 1}})
            morgen = lambda: datetime(2026, 12, 24, 0, 0, 1, tzinfo=timezone.utc)
            v, st2 = attrappe()
            c2 = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l2", sitzung_id="s1", verbindung=v, uhr=morgen)
            self.assertEqual(E.suche_agenturen(c2, "ccc")[0], "empty")
            self.assertEqual(st2["anfragen"], 1)

    def test_abweisungen_im_protokoll_und_katalog_bindung(self):
        c, st = self.client()
        E.raum_geschenke(c, R, zugelassen_aktiv=lambda r: False, katalog=RaumKatalog("l1", "s1"),
                         lauf_id="l1", sitzung_id="s1")
        self.assertEqual(E.raum_geschenke(c, R, zugelassen_aktiv=lambda r: True, katalog=RaumKatalog("l9", "s9"),
                                          lauf_id="l1", sitzung_id="s1"), ("katalog_falsch", None))
        E.raum_geschenke(c, R, zugelassen_aktiv=lambda r: True, katalog=RaumKatalog("l1", "s2"),
                         lauf_id="l1", sitzung_id="s2")
        self.assertEqual([e["zustand"] for e in c.protokoll], ["nicht_zugelassen", "katalog_falsch", "sitzung_wechsel"])
        self.assertEqual(st["anfragen"], 0)

    def test_sperrdatei_schreibfehler(self):
        c, st = self.client()
        with mock.patch.object(E.os, "write", side_effect=OSError("voll")):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_sperre_unmoeglich", None))
        self.assertEqual(st["anfragen"], 0)
        self.assertTrue((self.ordner / E.SPERR_LOCK).exists())  # bleibt liegen -> fail-closed

    def test_schluessel_fehlt_verbraucht_kein_kontingent(self):
        v, st = attrappe()
        c = E.EulerRest(lambda: None, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        E.suche_agenturen(c, "ZOE STAR")
        self.assertFalse((self.ordner / E.KONTINGENT_DATEI).exists())


class Katalog1718(Basis):
    """Nachgestellte Fehler aus KATALOG-1718 (Codex Buero)."""

    def test_halt_vor_dem_lesen(self):
        for status in (401, 403, 429):
            with self.subTest(status=status):
                (self.ordner / E.HALT_DATEI).unlink(missing_ok=True)
                E._HALT_IM_PROZESS = None
                c, st = self.client(status=status)
                with mock.patch.object(Antwort, "read", side_effect=TimeoutError) as lesen:
                    erg = E.suche_agenturen(c, "Test")
                    E.suche_agenturen(c, "Other")
                self.assertEqual(st["anfragen"], 1)  # vorher 2
                lesen.assert_not_called()  # Body wird gar nicht gelesen
                self.assertEqual(erg[0], "limited" if status == 429 else "denied")
                self.assertTrue((self.ordner / E.HALT_DATEI).exists())
                self.assertIsNotNone(E._HALT_IM_PROZESS)

    def test_beschaedigter_tageswert_sperrt(self):
        for kaputt in ([], "x", 5, None):
            with self.subTest(kaputt=kaputt):
                (self.ordner / E.KONTINGENT_DATEI).write_text(json.dumps({"2026-12-23": kaputt}), encoding="utf-8")
                c, st = self.client()
                self.assertEqual(E.suche_agenturen(c, "Test"), ("gesperrt_kontingent_unlesbar", None))
                self.assertEqual(st["anfragen"], 0)

    def test_neuer_tag_beginnt_leer(self):
        # alter Tag in der Datei, heute fehlt -> erlaubt (kein Rueckfall auf beschaedigte Werte)
        (self.ordner / E.KONTINGENT_DATEI).write_text(json.dumps({"2026-12-22": {"agencies": 50}}), encoding="utf-8")
        c, st = self.client()
        self.assertEqual(E.suche_agenturen(c, "Test")[0], "empty")
        self.assertEqual(st["anfragen"], 1)


class Codex27c0325(Basis):
    """Befunde Codex-Review zu 27c0325, je Punkt ein Test."""

    def test_p1_kein_oeffentliches_get(self):
        c, st = self.client()
        self.assertFalse(hasattr(c, "get"))

    def test_p1_direktaufruf_prueft_schranken(self):
        c, st = self.client()
        # room_gifts: ohne belegten Erfolgscode kein Abruf, auch direkt
        with self.assertRaises(E.KatalogGesperrt) as ctx:
            c._get(f"/webcast/rooms/{R}/gifts", {})
        self.assertEqual(str(ctx.exception), "unverified_code")
        # mit Code, aber ohne Zulassung ueber raum_geschenke
        with mock.patch.dict(E.ERFOLGSCODE, {"room_gifts": 200}):
            with self.assertRaises(E.KatalogGesperrt) as ctx:
                c._get(f"/webcast/rooms/{R}/gifts", {})
            self.assertEqual(str(ctx.exception), "raum_nicht_zugelassen")
        # agencies: nur query + page=1
        for params in ({"query": "ZOE STAR"}, {"query": "ZOE STAR", "page": 2},
                       {"query": "ZOE STAR", "page": 1, "x": "y"}, {"query": " ZOE ", "page": 1},
                       {"query": "ab", "page": 1}):
            with self.assertRaises(E.KatalogGesperrt):
                c._get("/webcast/agencies/catalog/search", params)
        self.assertEqual(st["anfragen"], 0)

    def test_p1_halt_vor_body_auch_bei_uebergrossem_body(self):
        c, st = self.client(status=429, body=b"x" * (E.MAX_BYTES * 3))
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("limited", None))
        self.assertTrue((self.ordner / E.HALT_DATEI).exists())

    def _uhr_client(self, beim):
        # Uhr rueckt nur dort vor, wo "beim" es sagt: "request" (langsamer Aufbau) oder "read" (EOF nach Frist)
        uhr = {"t": 0.0}
        v, st = attrappe(body=b"")
        alt_request = v.request

        def request(selbst, *a, **kw):
            if beim == "request":
                uhr["t"] += E.GESAMT_FRIST_S + 5
            return alt_request(selbst, *a, **kw)

        class Spaet(Antwort):
            def read(self, n=-1):
                if beim == "read":
                    uhr["t"] += E.GESAMT_FRIST_S + 5
                return b""
        v.request = request
        v.getresponse = lambda selbst: Spaet(200, b"")
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        return c, st, uhr

    def test_p2_gesamtfrist_ab_verbindungsaufbau(self):
        c, st, uhr = self._uhr_client("request")
        with mock.patch.object(E.time, "monotonic", side_effect=lambda: uhr["t"]):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertEqual(c.protokoll[0]["art"], "netzfehler")

    def test_p2_eof_nach_fristablauf(self):
        c, st, uhr = self._uhr_client("read")
        with mock.patch.object(E.time, "monotonic", side_effect=lambda: uhr["t"]):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))

    def test_p2_troepfelnder_body(self):
        uhr = {"t": 0.0}

        def monotonic():
            uhr["t"] += 3.0  # jede Abfrage der Uhr ist ein "langsamer" Leseschritt
            return uhr["t"]

        class Tropfen(Antwort):
            def read(self, n=-1):
                return b" "  # nie EOF, immer ein Byte
        v, st = attrappe()
        v.getresponse = lambda self: Tropfen(200, b"")
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        with mock.patch.object(E.time, "monotonic", side_effect=monotonic):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertEqual(st["anfragen"], 1)

    def test_p2_haltdatei_scheitert_sperrdatei_bleibt(self):
        c, st = self.client(status=403, body={"code": 403})
        with mock.patch.object(E.EulerRest, "_halt_datei", side_effect=OSError("drive")):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("denied", None))
        self.assertTrue((self.ordner / E.SPERR_LOCK).exists())
        E._HALT_IM_PROZESS = None  # "anderer Prozess": kennt den Merker nicht
        c2, st2 = self.client()
        self.assertEqual(E.suche_agenturen(c2, "andere"), ("gesperrt_belegt", None))
        self.assertEqual(st2["anfragen"], 0)

    def test_r3_haltdatei_beliebiger_fehler_sperrdatei_bleibt(self):
        c, st = self.client(status=401, body={"code": 401})
        with mock.patch.object(E.EulerRest, "_halt_datei", side_effect=ValueError("uhr")):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("denied", None))
        self.assertTrue((self.ordner / E.SPERR_LOCK).exists())

    def test_p2_merker_unter_sperre_erneut_geprueft(self):
        c, st = self.client()
        echt = E.EulerRest._sperre_nehmen

        def nehmen(selbst):
            pfad = echt(selbst)
            E._HALT_IM_PROZESS = "agencies:429"  # anderer Thread stoppt genau jetzt
            return pfad
        with mock.patch.object(E.EulerRest, "_sperre_nehmen", nehmen):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_halt", None))
        self.assertEqual(st["anfragen"], 0)

    def test_p2_ausnahmen_gefiltert(self):
        def boom():
            raise RuntimeError("geheim " + KEY)
        v, st = attrappe()
        c = E.EulerRest(boom, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_schluessel_fehlt", None))
        self.assertEqual(st["anfragen"], 0)

        class KaputtKonstruktor:
            def __init__(self, host, timeout=None):
                raise OSError("dns " + KEY)
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=KaputtKonstruktor, uhr=UHR)
        with self.assertRaises(RuntimeError) as ctx:
            c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertEqual(str(ctx.exception), "netz_OSError")
        self.assertNotIn(KEY, repr(ctx.exception))

        v, st = attrappe(body={"code": 200, "agencies": [], "has_more": False})
        v.close = lambda self: (_ for _ in ()).throw(OSError("close " + KEY))
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l2", sitzung_id="s1", verbindung=v, uhr=UHR)
        self.assertEqual(E.suche_agenturen(c, "andere")[0], "empty")  # close-Fehler geht nicht nach aussen


class Codex4ce45f9(Basis):
    """Befunde Codex-Review zu 4ce45f9."""

    def test_p1_halt_wenn_header_nach_statuszeile_scheitern(self):
        # wie echtes http.client: Statuszeile gelesen, dann bricht das Header-Lesen ab
        v, st = attrappe()
        v.getresponse = lambda selbst: (_ for _ in ()).throw(TimeoutError("header"))
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertIn("http=unklar", (self.ordner / E.HALT_DATEI).read_text(encoding="utf-8"))
        self.assertIsNotNone(E._HALT_IM_PROZESS)
        c2, st2 = self.client()
        self.assertEqual(E.suche_agenturen(c2, "andere"), ("gesperrt_halt", None))
        self.assertEqual(st2["anfragen"], 0)

    def test_p1_kein_halt_wenn_nichts_gesendet(self):
        # Fehler schon beim Senden (z. B. Verbindung abgelehnt): Euler hat nichts erhalten -> kein Dauerhalt
        c, st = self.client(fehler_connect=ConnectionRefusedError())
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertFalse((self.ordner / E.HALT_DATEI).exists())
        self.assertEqual(st["anfragen"], 0)

    def test_r4_fehler_im_senden_gilt_als_gesendet(self):
        c, st = self.client(fehler=ConnectionResetError())  # Abbruch mitten in request()
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertIn("http=unklar", (self.ordner / E.HALT_DATEI).read_text(encoding="utf-8"))

    def test_r4_frist_im_verbindungsaufbau_verbraucht_kein_senden(self):
        uhr = {"t": 0.0}
        v, st = attrappe()
        alt = v.connect

        def connect(selbst):
            uhr["t"] += E.GESAMT_FRIST_S + 1  # langsamer TLS-Handshake
            return alt(selbst)
        v.connect = connect
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        with mock.patch.object(E.time, "monotonic", side_effect=lambda: uhr["t"]):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertEqual(st["anfragen"], 0)  # gar nicht gesendet
        self.assertFalse((self.ordner / E.HALT_DATEI).exists())

    def test_r4_keyboardinterrupt_nach_senden_haelt(self):
        v, st = attrappe()
        v.getresponse = lambda selbst: (_ for _ in ()).throw(KeyboardInterrupt())
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        with self.assertRaises(KeyboardInterrupt):
            c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertIsNotNone(E._HALT_IM_PROZESS)
        self.assertTrue((self.ordner / E.HALT_DATEI).exists())

    def test_r4_keine_frames_mit_schluessel(self):
        c, st = self.client(fehler=OSError("x"))
        with self.assertRaises(RuntimeError) as ctx:
            c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertIsNone(ctx.exception.__context__)
        import traceback
        text = "".join(traceback.format_exception(ctx.exception))
        self.assertNotIn(KEY, text)

    def test_p2_direkter_anfrage_aufruf(self):
        c, st = self.client()
        path, params = "/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1}
        sch = (path, (("page", "1"), ("query", "ZOE STAR")))
        with mock.patch.object(E, "KATALOGE_AKTIV", False):
            with self.assertRaises(E.KatalogGesperrt):
                c._anfrage("agencies", path, params, sch)
        with self.assertRaises(E.KatalogGesperrt) as ctx:
            c._anfrage("agencies", path, params, sch)  # ohne Sperre aus _get
        self.assertEqual(str(ctx.exception), "ohne_sperre")
        c._sperre_gehalten = True
        with self.assertRaises(E.KatalogGesperrt) as ctx:
            c._anfrage("room_gifts", f"/webcast/rooms/{R}/gifts", {}, ("x",))
        self.assertEqual(str(ctx.exception), "unverified_code")
        with self.assertRaises(E.KatalogGesperrt):
            c._anfrage("room_gifts", path, params, sch)  # Route passt nicht zum Pfad
        self.assertEqual(st["anfragen"], 0)


CRLF = bytes([13, 10]).decode()


_TLS_ORIGINAL = E.EulerRest._tls_pruefen  # Produktionsmethode, vor jeder Test-Einspeisung gemerkt


def _nur_loopback_klartext(selbst, conn):
    """Nur in den Tests: Klartext zu einem lokalen Testserver erlauben, wenn das Ziel eine Loopback-Adresse ist.
    Im Produktionscode gibt es keine Klartext-Ausnahme (Codex 8bfaf12 P2-3)."""
    import http.client
    import ipaddress
    if isinstance(conn, http.client.HTTPSConnection):
        return
    try:
        loopback = ipaddress.ip_address(conn.host).is_loopback
    except ValueError:
        loopback = False  # Hostname statt Loopback-Adresse -> kein Klartext
    if not loopback:
        raise E.KatalogGesperrt("tls_pflicht")


class LokalerTropfServer(Basis):
    """Echter http.client gegen einen lokalen Server auf 127.0.0.1, der byteweise troepfelt (kein Internet)."""

    def setUp(self):
        super().setUp()
        p = mock.patch.object(E.EulerRest, "_tls_pruefen", _nur_loopback_klartext)
        p.start()
        self.addCleanup(p.stop)

    def _server(self, kopf, rumpf_stuecke):
        import http.client
        import socket
        import threading
        import time as t
        srv = socket.socket()
        srv.bind(("127.0.0.1", 0))
        srv.listen(1)
        stop = threading.Event()

        def lauf():
            try:
                conn, _ = srv.accept()
                conn.recv(65536)
                for b in list(kopf) + list(rumpf_stuecke()):
                    if stop.is_set():
                        break
                    conn.sendall(b)
                    t.sleep(0.05)
                conn.close()
            except OSError:
                pass
            finally:
                srv.close()
        threading.Thread(target=lauf, daemon=True).start()
        self.addCleanup(stop.set)
        port = srv.getsockname()[1]

        def verbindung(host, timeout=None):
            self.assertEqual(host, "api.eulerstream.com")  # der Client verlangt den festen Host
            return http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
        return verbindung

    def _lauf(self, verbindung):
        import time as t
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=verbindung, uhr=UHR)
        start = t.monotonic()
        with mock.patch.object(E, "GESAMT_FRIST_S", 1.0), mock.patch.object(E, "TIMEOUT_S", 5):
            erg = E.suche_agenturen(c, "ZOE STAR")
        return erg, t.monotonic() - start

    @staticmethod
    def _einzeln(text):
        return [bytes([x]) for x in text.encode()]

    def test_429_dann_troepfelnde_header(self):
        kopf = self._einzeln("HTTP/1.1 429 Too Many Requests" + CRLF + "X-Langsam: " + "a" * 400)
        erg, dauer = self._lauf(self._server(kopf, lambda: []))
        self.assertEqual(erg, ("client_error", None))
        self.assertLess(dauer, 4.0)  # Zeitgeber hat den Socket nach ~1 s geschlossen
        self.assertTrue((self.ordner / E.HALT_DATEI).exists())
        self.assertFalse((self.ordner / E.SPERR_LOCK).exists())

    def test_200_dann_troepfelnder_body(self):
        kopf = [("HTTP/1.1 200 OK" + CRLF + "Content-Type: application/json" + CRLF
                 + "Content-Length: 100000" + CRLF + CRLF).encode()]
        erg, dauer = self._lauf(self._server(kopf, lambda: [b" "] * 400))
        self.assertEqual(erg, ("client_error", None))
        self.assertLess(dauer, 4.0)
        self.assertIsNotNone(E._HALT_IM_PROZESS)

    def test_200_chunked_troepfelt(self):
        kopf = [("HTTP/1.1 200 OK" + CRLF + "Transfer-Encoding: chunked" + CRLF + CRLF).encode()]
        stueck = ("1" + CRLF + " " + CRLF).encode()
        erg, dauer = self._lauf(self._server(kopf, lambda: [stueck] * 400))
        self.assertEqual(erg, ("client_error", None))
        self.assertLess(dauer, 4.0)

    def test_schnelle_gueltige_antwort_ok(self):
        body = json.dumps({"code": 200, "agencies": [], "has_more": False}).encode()
        kopf = [("HTTP/1.1 200 OK" + CRLF + "Content-Type: application/json" + CRLF + "Content-Length: "
                 + str(len(body)) + CRLF + CRLF).encode() + body]
        erg, dauer = self._lauf(self._server(kopf, lambda: []))
        self.assertEqual(erg, ("empty", ((), False)))
        self.assertIsNone(E._HALT_IM_PROZESS)


class Codex5619bc3(LokalerTropfServer):
    """Befunde Codex-Review zu 5619bc3: Gesamtfrist auch bei Connection: close, haengender Namensaufloesung
    und mehreren haengenden Zieladressen. Nur lokaler Server bzw. Attrappen fuer Aufloesung/Aufbau."""

    TOLERANZ = 2.5
    # nur den Server-Helfer erben, die Tests der Basisklasse nicht doppelt ausfuehren
    test_429_dann_troepfelnde_header = None
    test_200_dann_troepfelnder_body = None
    test_200_chunked_troepfelt = None
    test_schnelle_gueltige_antwort_ok = None

    def _client(self, verbindung, **kw):
        return E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=verbindung, uhr=UHR, **kw)

    def _mit_frist(self, c):
        import time as t
        start = t.monotonic()
        with mock.patch.object(E, "GESAMT_FRIST_S", 1.0), mock.patch.object(E, "TIMEOUT_S", 5):
            erg = E.suche_agenturen(c, "ZOE STAR")
        return erg, t.monotonic() - start

    def test_connection_close_troepfelnder_body(self):
        kopf = [("HTTP/1.1 200 OK" + CRLF + "Connection: close" + CRLF + "Content-Type: application/json" + CRLF
                 + "Content-Length: 1000000" + CRLF + CRLF).encode()]
        erg, dauer = self._mit_frist(self._client(self._server(kopf, lambda: [b" "] * 600)))
        self.assertEqual(erg, ("client_error", None))
        self.assertLess(dauer, 1.0 + self.TOLERANZ)
        self.assertTrue((self.ordner / E.HALT_DATEI).exists())  # gesendet -> unklar
        self.assertFalse((self.ordner / E.SPERR_LOCK).exists())

    def test_haengende_namensaufloesung(self):
        import http.client
        import time as t
        gesendet = {"n": 0}

        def aufloesen(*a, **kw):
            t.sleep(8)  # DNS haengt
            return []

        def verbindung(host, timeout=None):
            return http.client.HTTPSConnection("api.eulerstream.com", 443, timeout=timeout)
        c = self._client(verbindung, aufloesen=aufloesen,
                         oeffnen=lambda s, a: gesendet.__setitem__("n", gesendet["n"] + 1))
        erg, dauer = self._mit_frist(c)
        self.assertEqual(erg, ("client_error", None))
        self.assertLess(dauer, 1.0 + self.TOLERANZ)
        self.assertEqual(gesendet["n"], 0)  # nie verbunden
        self.assertFalse((self.ordner / E.HALT_DATEI).exists())  # nichts gesendet -> kein Dauerhalt
        self.assertFalse((self.ordner / E.SPERR_LOCK).exists())

    def test_mehrere_haengende_zieladressen(self):
        import http.client
        import socket
        import time as t
        versuche = []

        def aufloesen(*a, **kw):
            return [(socket.AF_INET, socket.SOCK_STREAM, 0, "", ("127.0.0.1", 9)) for _ in range(5)]

        def oeffnen(s, adresse):
            versuche.append(s.gettimeout())
            if len(versuche) == 1:
                raise ConnectionRefusedError("erste Adresse sofort abgelehnt")  # Codex 8bfaf12 P3
            t.sleep(s.gettimeout())  # weitere Adressen haengen bis zu ihrem Timeout
            raise socket.timeout("haengt")

        def verbindung(host, timeout=None):
            return http.client.HTTPSConnection("api.eulerstream.com", 443, timeout=timeout)
        c = self._client(verbindung, aufloesen=aufloesen, oeffnen=oeffnen)
        erg, dauer = self._mit_frist(c)
        self.assertEqual(erg, ("client_error", None))
        self.assertLess(dauer, 1.0 + self.TOLERANZ)
        self.assertGreaterEqual(len(versuche), 2)  # die zweite Adresse wurde tatsaechlich versucht
        self.assertLessEqual(sum(versuche[1:]), 1.0 + 0.2)  # Summe der Zeitlimits bleibt in der Frist
        self.assertFalse((self.ordner / E.HALT_DATEI).exists())
        self.assertFalse((self.ordner / E.SPERR_LOCK).exists())


    def test_haengendes_getaddrinfo_ohne_einstiegspunkt(self):
        # Pruefer B R5: echtes socket.getaddrinfo haengt (gepatcht), keine Einstiegspunkte des Clients
        import http.client
        import time as t

        def haengt(*a, **kw):
            t.sleep(8)
            raise OSError("dns")

        def verbindung(host, timeout=None):
            return http.client.HTTPSConnection("api.eulerstream.com", 443, timeout=timeout)
        c = self._client(verbindung)
        with mock.patch("socket.getaddrinfo", haengt):
            erg, dauer = self._mit_frist(c)
        self.assertEqual(erg, ("client_error", None))
        self.assertLess(dauer, 1.0 + self.TOLERANZ)
        self.assertFalse((self.ordner / E.HALT_DATEI).exists())

    def test_tls_pflicht_ausser_lokal(self):
        # mit Test-Einspeisung: Klartext zu einem Nicht-Loopback-Ziel bleibt verboten
        import http.client
        c = self._client(lambda host, timeout=None: http.client.HTTPConnection("api.eulerstream.com", 80, timeout=timeout))
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_tls_pflicht", None))  # vor dem Netz
        self.assertFalse((self.ordner / E.HALT_DATEI).exists())

    def test_halt_1747_echter_aufbau_gegen_lokalen_server(self):
        # HALT-1747 ueber den echten Weg _verbinden: Haltdatei erscheint waehrend connect -> nichts senden
        import http.client
        import socket
        import threading
        srv = socket.socket()
        srv.bind(("127.0.0.1", 0))
        srv.listen(1)
        empfangen = {"bytes": b""}

        def lauf():
            try:
                for _ in range(2):  # zwei Unterfaelle
                    conn, _ = srv.accept()
                    conn.settimeout(1)
                    try:
                        empfangen["bytes"] += conn.recv(65536)
                    except OSError:
                        pass
                    conn.close()
            except OSError:
                pass
            finally:
                srv.close()
        th = threading.Thread(target=lauf, daemon=True)
        th.start()
        port = srv.getsockname()[1]
        for name in ("GESPERRT.txt", E.HALT_DATEI):
            with self.subTest(stop=name):
                flag = self.ordner / name

                def oeffnen(s, adresse):
                    s.connect(adresse)
                    flag.touch()  # Halt erscheint waehrend des Verbindungsaufbaus

                def verbindung(host, timeout=None):
                    return http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
                c = self._client(verbindung, oeffnen=oeffnen)
                try:
                    self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_halt", None))
                    if name == E.HALT_DATEI:
                        self.assertEqual(flag.read_text(encoding="utf-8"), "")  # unveraendert, keine neue Datei
                finally:
                    flag.unlink(missing_ok=True)
        th.join(3)
        self.assertEqual(empfangen["bytes"], b"")  # der Server hat keine Anfrage erhalten


class Halt1747(Basis):
    """HALT-1747 (Codex Buero): Halt erscheint waehrend connect() -> nichts senden."""

    def test_stop_during_connect(self):
        for stop in ("GESPERRT.txt", E.HALT_DATEI):
            with self.subTest(stop=stop):
                base, counts = attrappe()
                flag = self.ordner / stop

                class Local(base):
                    def connect(conn):
                        super().connect()
                        flag.touch()
                c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=Local, uhr=UHR)
                try:
                    self.assertEqual(E.suche_agenturen(c, "Test"), ("gesperrt_halt", None))
                    self.assertEqual(counts["anfragen"], 0)
                    self.assertTrue(flag.exists())
                    self.assertFalse((self.ordner / E.SPERR_LOCK).exists())
                    self.assertIsNone(E._HALT_IM_PROZESS)  # kein neuer Halt
                    self.assertEqual(c.protokoll[-1]["art"], "halt_vor_versand")
                    d = json.loads((self.ordner / E.KONTINGENT_DATEI).read_text(encoding="utf-8"))
                    self.assertGreaterEqual(d["2026-12-23"]["agencies"], 1)  # Budget bleibt gebucht
                finally:
                    flag.unlink(missing_ok=True)

    def test_merker_waehrend_connect(self):
        base, counts = attrappe()

        class Local(base):
            def connect(conn):
                super().connect()
                E._HALT_IM_PROZESS = "anderer:429"
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=Local, uhr=UHR)
        self.assertEqual(E.suche_agenturen(c, "Test"), ("gesperrt_halt", None))
        self.assertEqual(counts["anfragen"], 0)

    def test_schalter_faellt_waehrend_connect(self):
        base, counts = attrappe()

        class Local(base):
            def connect(conn):
                super().connect()
                E.KATALOGE_AKTIV = False  # tearDown stellt den Originalwert wieder her
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=Local, uhr=UHR)
        self.assertEqual(E.suche_agenturen(c, "Test"), ("gesperrt_halt", None))
        self.assertEqual(counts["anfragen"], 0)


class Codex8bfaf12(LokalerTropfServer):
    """Befunde Codex-Review zu 8bfaf12, je bestaetigtem Punkt ein Test."""
    test_429_dann_troepfelnde_header = None
    test_200_dann_troepfelnder_body = None
    test_200_chunked_troepfelt = None
    test_schnelle_gueltige_antwort_ok = None

    def _c(self, verbindung, **kw):
        return E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=verbindung, uhr=UHR, **kw)

    def test_p2_1_abbruch_waehrend_halt_schreiben(self):
        c, st = self.client(status=403, body={"code": 403})
        with mock.patch.object(E.EulerRest, "_halt_datei", side_effect=KeyboardInterrupt()):
            with self.assertRaises(KeyboardInterrupt):
                c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertTrue((self.ordner / E.SPERR_LOCK).exists())  # Sperrdatei bleibt -> alle Prozesse gestoppt
        self.assertIsNotNone(E._HALT_IM_PROZESS)
        E._HALT_IM_PROZESS = None  # "anderer Prozess"
        c2, st2 = self.client()
        self.assertEqual(E.suche_agenturen(c2, "andere"), ("gesperrt_belegt", None))
        self.assertEqual(st2["anfragen"], 0)

    def test_p2_1_halt_belegt_sperre_frei(self):
        c, st = self.client(status=429, body={"code": 429})
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("limited", None))
        self.assertTrue((self.ordner / E.HALT_DATEI).exists())
        self.assertFalse((self.ordner / E.SPERR_LOCK).exists())  # Halt als Datei belegt -> Sperre frei

    def test_p2_2_frist_vor_tls_handshake(self):
        # TLS-Uebergang: Frist laeuft zwischen wrap_socket und Handshake ab -> kein Handshake, kein Senden
        import http.client
        import socket
        srv = socket.socket()
        srv.bind(("127.0.0.1", 0))
        srv.listen(1)
        self.addCleanup(srv.close)
        port = srv.getsockname()[1]
        uhr = {"t": 0.0}
        handshake = {"n": 0}

        class FakeTls:
            def __init__(self, roh):
                self.roh = roh

            def settimeout(self, x):
                pass

            def do_handshake(self):
                handshake["n"] += 1

            def shutdown(self, how):
                pass

            def close(self):
                self.roh.close()

        class FakeCtx:
            def wrap_socket(self, roh, server_hostname=None, do_handshake_on_connect=True):
                uhr["t"] += 5.0  # Frist laeuft genau im Uebergang ab
                return FakeTls(roh)
        c = self._c(lambda host, timeout=None: http.client.HTTPSConnection("api.eulerstream.com", 443, timeout=timeout),
                    aufloesen=lambda *a: [(socket.AF_INET, socket.SOCK_STREAM, 0, "", ("127.0.0.1", port))])
        with mock.patch.object(E.ssl, "create_default_context", lambda: FakeCtx()), \
                mock.patch.object(E.time, "monotonic", side_effect=lambda: uhr["t"]), \
                mock.patch.object(E, "GESAMT_FRIST_S", 1.0):
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertEqual(handshake["n"], 0)
        self.assertFalse((self.ordner / E.HALT_DATEI).exists())  # nichts gesendet

    def test_p2_3_kein_klartext_im_produktionsweg(self):
        # ohne Test-Einspeisung (Originalmethode) auch zu 127.0.0.1 kein Klartext
        import http.client
        with mock.patch.object(E.EulerRest, "_tls_pruefen", _TLS_ORIGINAL):
            c = self._c(lambda host, timeout=None: http.client.HTTPConnection("127.0.0.1", 9, timeout=timeout))
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_tls_pflicht", None))

    def test_p2_4_keine_verkettung_bei_sperren(self):
        def boom():
            raise RuntimeError("geheim " + KEY)
        v, st = attrappe()
        c = E.EulerRest(boom, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        with self.assertRaises(E.KatalogGesperrt) as ctx:
            c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertIsNone(ctx.exception.__context__)
        self.assertIsNone(ctx.exception.__cause__)
        # kaputtes Kontingent, belegte Sperre, Halt vor dem Versand: ebenfalls ohne Kette
        (self.ordner / E.KONTINGENT_DATEI).write_text("{kaputt", encoding="utf-8")
        c, st = self.client()
        with self.assertRaises(E.KatalogGesperrt) as ctx:
            c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertIsNone(ctx.exception.__context__)
        (self.ordner / E.KONTINGENT_DATEI).unlink()
        (self.ordner / E.SPERR_LOCK).write_text("1", encoding="utf-8")
        with self.assertRaises(E.KatalogGesperrt) as ctx:
            c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertIsNone(ctx.exception.__context__)
        (self.ordner / E.SPERR_LOCK).unlink()
        base, counts = attrappe()
        flag = self.ordner / E.HALT_DATEI

        class Local(base):
            def connect(conn):
                super().connect()
                flag.touch()
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=Local, uhr=UHR)
        with self.assertRaises(E.KatalogGesperrt) as ctx:
            c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertEqual(str(ctx.exception), "halt")
        self.assertIsNone(ctx.exception.__context__)
        self.assertEqual(counts["anfragen"], 0)

    def test_p2_5_antwort_wird_geschlossen(self):
        geschlossen = {"n": 0}
        orig = Antwort.__dict__.get("close")

        def close(selbst):
            geschlossen["n"] += 1
        with mock.patch.object(Antwort, "close", close, create=True):
            c, st = self.client(body=b"x" * (E.MAX_BYTES + 10))  # Groessenlimit
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
            self.assertEqual(geschlossen["n"], 1)
            E._HALT_IM_PROZESS = None
            (self.ordner / E.HALT_DATEI).unlink(missing_ok=True)
            c, st = self.client(body={"code": 200, "agencies": [], "has_more": False})  # Normalfall
            self.assertEqual(E.suche_agenturen(c, "andere")[0], "empty")
            self.assertEqual(geschlossen["n"], 2)

    def test_p2_5_connection_close_antwort_geschlossen(self):
        import http.client
        geschlossen = {"n": 0}
        echt = http.client.HTTPResponse.close

        def close(selbst):
            geschlossen["n"] += 1
            return echt(selbst)
        body = json.dumps({"code": 200, "agencies": [], "has_more": False}).encode()
        kopf = [("HTTP/1.1 200 OK" + CRLF + "Connection: close" + CRLF + "Content-Length: " + str(len(body))
                 + CRLF + CRLF).encode() + body]
        with mock.patch.object(http.client.HTTPResponse, "close", close):
            erg, dauer = self._lauf(self._server(kopf, lambda: []))
        self.assertEqual(erg, ("empty", ((), False)))
        self.assertGreaterEqual(geschlossen["n"], 1)

    def test_p3_abbruch_beim_header_lesen(self):
        # Statuszeile kommt vollstaendig, dann scheitert das Header-Lesen (zu lange Headerzeile) -> gesendet -> Halt
        kopf = [("HTTP/1.1 429 Too Many Requests" + CRLF + "X-Gross: " + "a" * 70000 + CRLF + CRLF).encode()]
        erg, dauer = self._lauf(self._server(kopf, lambda: []))
        self.assertEqual(erg[0], "client_error")
        self.assertIn("http=unklar", (self.ordner / E.HALT_DATEI).read_text(encoding="utf-8"))


class Json1803(Basis):
    """JSON-1803 (Codex Buero): doppelte JSON-Schluessel werden abgelehnt."""

    def test_kontingent_mit_doppeltem_schluessel_sperrt(self):
        c, st = self.client()
        (self.ordner / E.KONTINGENT_DATEI).write_text('{"2026-12-23":{"agencies":50,"agencies":0}}', encoding="utf-8")
        self.assertEqual(E.suche_agenturen(c, "Test"), ("gesperrt_kontingent_unlesbar", None))
        self.assertEqual(st["anfragen"], 0)
        (self.ordner / E.KONTINGENT_DATEI).write_text('{"2026-12-23":{},"2026-12-23":{}}', encoding="utf-8")
        self.assertEqual(E.suche_agenturen(c, "Test2"), ("gesperrt_kontingent_unlesbar", None))
        self.assertEqual(st["anfragen"], 0)

    def test_antwort_mit_doppeltem_schluessel_ungueltig(self):
        # seit Codex d587e82: mehrdeutig = Ausgang unklar -> client_error und Halt (nicht mehr "invalid")
        c, st = self.client(body=b'{"code":404,"code":200,"agencies":[],"has_more":false}')
        self.assertEqual(E.suche_agenturen(c, "Test")[0], "client_error")
        self.assertIn("http=unklar", (self.ordner / E.HALT_DATEI).read_text(encoding="utf-8"))
        E._HALT_IM_PROZESS = None
        (self.ordner / E.HALT_DATEI).unlink()
        c, st = self.client(body=b'{"code":200,"agencies":[{"agency_id":5,"name":"A","name":"B"}],"has_more":false}')
        self.assertEqual(E.suche_agenturen(c, "Test2")[0], "client_error")  # auch verschachtelt

    def test_meldung_ohne_inhalt(self):
        with self.assertRaises(ValueError) as ctx:
            json.loads('{"geheim":1,"geheim":2}', object_pairs_hook=E._eindeutig)
        self.assertEqual(str(ctx.exception), "mehrdeutiges_json")


class Codex614b168(Basis):
    """Rest von P2-4 (Codex zu 614b168): Abbruch waehrend des Halt-Schreibens darf die Netzausnahme
    (mit Testschluessel in der Meldung) nicht als __context__ mitnehmen."""

    def _bericht(self, exc):
        import traceback
        return "".join(traceback.format_exception(exc))

    def _fall(self, wo, abbruch):
        v, st = attrappe()
        if wo == "request":
            alt = v.request

            def request(selbst, *a, **kw):
                alt(selbst, *a, **kw)
                raise OSError("netz " + KEY)
            v.request = request
        else:
            v.getresponse = lambda selbst: (_ for _ in ()).throw(OSError("netz " + KEY))
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        with mock.patch.object(E.EulerRest, "_halt_datei", side_effect=abbruch):
            with self.assertRaises(type(abbruch)) as ctx:
                c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        return ctx.exception, st

    def test_abbruch_beim_halt_schreiben_ohne_schluessel(self):
        for wo in ("request", "getresponse"):
            for abbruch in (KeyboardInterrupt(), SystemExit(3)):
                with self.subTest(wo=wo, abbruch=type(abbruch).__name__):
                    for f in self.ordner.iterdir():
                        f.unlink()
                    E._HALT_IM_PROZESS = None
                    exc, st = self._fall(wo, abbruch)
                    self.assertNotIn(KEY, self._bericht(exc))
                    self.assertIsNone(exc.__context__)
                    self.assertIsNone(exc.__cause__)
                    self.assertTrue((self.ordner / E.SPERR_LOCK).exists())  # fail-closed
                    self.assertIsNotNone(E._HALT_IM_PROZESS)
                    self.assertEqual(st["anfragen"], 1)  # keine zweite Anfrage
                    if isinstance(abbruch, SystemExit):
                        self.assertEqual(exc.code, 3)

    def test_systemexit_ohne_int_code_wird_none(self):
        exc, st = self._fall("getresponse", SystemExit("code " + KEY))
        self.assertIsNone(exc.code)
        self.assertNotIn(KEY, self._bericht(exc))

    def test_abbruch_waehrend_netz_ohne_halt_fehler(self):
        # KeyboardInterrupt direkt aus getresponse (nach dem Senden): weitergereicht ohne Kette, Halt gesetzt
        v, st = attrappe()
        v.getresponse = lambda selbst: (_ for _ in ()).throw(KeyboardInterrupt("x " + KEY))
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        with self.assertRaises(KeyboardInterrupt) as ctx:
            c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertNotIn(KEY, self._bericht(ctx.exception))
        self.assertIsNone(ctx.exception.__context__)
        self.assertTrue((self.ordner / E.HALT_DATEI).exists())


class Codex2fb3957(Basis):
    """Codex-Review zu 2fb3957: Ausnahme direkt fangen, Kette, Bericht und Frame-Lokale ohne Schluessel."""

    def _ohne_schluessel(self, exc):
        import traceback
        self.assertIsNone(exc.__context__)
        self.assertIsNone(exc.__cause__)
        self.assertNotIn(KEY, "".join(traceback.format_exception(exc)))
        self.assertNotIn(KEY, repr(exc.args))
        tb = exc.__traceback__
        while tb is not None:
            if os.path.basename(tb.tb_frame.f_code.co_filename) == "euler_rest.py":
                for name, wert in tb.tb_frame.f_locals.items():
                    self.assertNotIn(KEY, repr(wert), f"Frame {tb.tb_frame.f_code.co_name}: {name}")
            tb = tb.tb_next

    def _fang(self, c):
        try:
            c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        except BaseException as exc:  # direkt fangen, Traceback behalten
            return exc
        self.fail("keine Ausnahme")

    def test_p2_1_abbruch_im_handler_nach_senden(self):
        # Netzfehler mit Schluessel nach dem Senden, dann Abbruch waehrend der Behandlung (Protokoll)
        v, st = attrappe()
        alt = v.request

        def request(selbst, *a, **kw):
            alt(selbst, *a, **kw)
            raise OSError("netz " + KEY)
        v.request = request
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        with mock.patch.object(E.EulerRest, "_log", side_effect=KeyboardInterrupt("log " + KEY)):
            exc = self._fang(c)
        self.assertIsInstance(exc, KeyboardInterrupt)
        self._ohne_schluessel(exc)
        self.assertIsNotNone(E._HALT_IM_PROZESS)  # Halt war schon vor dem Senden vorgemerkt
        # kein erneuter Versand: Haltdatei (regulaer geschrieben) oder liegengebliebene Sperrdatei stoppt alle
        self.assertTrue((self.ordner / E.HALT_DATEI).exists() or (self.ordner / E.SPERR_LOCK).exists())
        E._HALT_IM_PROZESS = None  # "anderer Prozess"
        c2, st2 = self.client()
        self.assertIn(E.suche_agenturen(c2, "andere")[0], ("gesperrt_halt", "gesperrt_belegt"))
        self.assertEqual(st2["anfragen"], 0)
        self.assertEqual(st["anfragen"], 1)

    def test_p2_1_abbruch_direkt_nach_senden(self):
        v, st = attrappe()
        v.getresponse = lambda selbst: (_ for _ in ()).throw(KeyboardInterrupt("x " + KEY))
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        exc = self._fang(c)
        self.assertIsInstance(exc, KeyboardInterrupt)
        self._ohne_schluessel(exc)
        self.assertIsNotNone(E._HALT_IM_PROZESS)

    def test_p2_2_abbruch_beim_schliessen(self):
        v, st = attrappe(body={"code": 200, "agencies": [], "has_more": False})
        zu = {"conn": 0}

        def conn_close(selbst):
            zu["conn"] += 1
            raise SystemExit("conn " + KEY)
        v.close = conn_close
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        with mock.patch.object(Antwort, "close", lambda selbst: (_ for _ in ()).throw(KeyboardInterrupt("r " + KEY)),
                               create=True):
            exc = self._fang(c)
        self.assertIsInstance(exc, KeyboardInterrupt)  # erster Abbruch gewinnt
        self._ohne_schluessel(exc)
        self.assertEqual(zu["conn"], 1)  # trotz Abbruch bei r.close wurde auch conn.close versucht
        self.assertIsNotNone(E._HALT_IM_PROZESS)  # Ausgang nicht eindeutig -> Halt bleibt vorgemerkt
        self.assertTrue((self.ordner / E.SPERR_LOCK).exists())

    def test_p2_2_erfolg_nimmt_vormerkung_zurueck(self):
        c, st = self.client(body={"code": 200, "agencies": [], "has_more": False})
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR")[0], "empty")
        self.assertIsNone(E._HALT_IM_PROZESS)
        self.assertFalse((self.ordner / E.SPERR_LOCK).exists())
        self.assertFalse((self.ordner / E.HALT_DATEI).exists())

    def test_p2_3_abbruch_beim_schluessel_lesen(self):
        for abbruch in (KeyboardInterrupt("k " + KEY), SystemExit("s " + KEY)):
            with self.subTest(abbruch=type(abbruch).__name__):
                E._HALT_IM_PROZESS = None

                def provider():
                    raise abbruch
                v, st = attrappe()
                c = E.EulerRest(provider, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
                exc = self._fang(c)
                self.assertIsInstance(exc, type(abbruch))
                self._ohne_schluessel(exc)
                if isinstance(exc, SystemExit):
                    self.assertIsNone(exc.code)  # Text-Code wird nicht uebernommen
                self.assertEqual(st["anfragen"], 0)
                self.assertIsNone(E._HALT_IM_PROZESS)  # nichts gesendet -> kein Halt
                self.assertFalse((self.ordner / E.SPERR_LOCK).exists())

    def test_p3_frames_bei_netzfehler(self):
        c, st = self.client(fehler=OSError("netz " + KEY))
        exc = self._fang(c)
        self.assertIsInstance(exc, RuntimeError)
        self._ohne_schluessel(exc)


class Codexd587e82(LokalerTropfServer):
    """Codex-Review zu d587e82: Halt nur bei nachweislich vollstaendiger und eindeutiger Antwort zuruecknehmen;
    keine Originalmeldung in Frame-Lokalen."""
    test_429_dann_troepfelnde_header = None
    test_200_dann_troepfelnder_body = None
    test_200_chunked_troepfelt = None
    test_schnelle_gueltige_antwort_ok = None

    def _antwort(self, kopf_zeilen, body=b""):
        return [(("HTTP/1.1 " + kopf_zeilen[0] + CRLF) + "".join(z + CRLF for z in kopf_zeilen[1:]) + CRLF).encode()
                + body]

    def _unklar(self, erg):
        self.assertEqual(erg[0], "client_error")
        self.assertIn("http=unklar", (self.ordner / E.HALT_DATEI).read_text(encoding="utf-8"))
        self.assertIsNotNone(E._HALT_IM_PROZESS)

    # 1) vorzeitiges Verbindungsende
    def test_1_content_length_nicht_erfuellt(self):
        kopf = self._antwort(["200 OK", "Content-Length: 1000"], b'{"code":200}')
        erg, _ = self._lauf(self._server(kopf, lambda: []))
        self._unklar(erg)

    def test_1_ohne_laenge_und_ohne_chunked(self):
        body = json.dumps({"code": 200, "agencies": [], "has_more": False}).encode()
        kopf = self._antwort(["200 OK", "Connection: close"], body)
        erg, _ = self._lauf(self._server(kopf, lambda: []))
        self._unklar(erg)  # Verbindungsende allein ist kein Vollstaendigkeitsbeleg

    def test_1_chunked_vollstaendig_ok(self):
        body = json.dumps({"code": 200, "agencies": [], "has_more": False}).encode()
        stueck = (format(len(body), "x") + CRLF).encode() + body + CRLF.encode() + ("0" + CRLF + CRLF).encode()
        kopf = self._antwort(["200 OK", "Transfer-Encoding: chunked"], stueck)
        erg, _ = self._lauf(self._server(kopf, lambda: []))
        self.assertEqual(erg, ("empty", ((), False)))
        self.assertIsNone(E._HALT_IM_PROZESS)

    def test_1_chunked_abgeschnitten(self):
        kopf = self._antwort(["200 OK", "Transfer-Encoding: chunked"], ("64" + CRLF + '{"code":').encode())
        erg, _ = self._lauf(self._server(kopf, lambda: []))
        self._unklar(erg)

    # 2) mehrdeutiger, unlesbarer, kein Objekt, leer
    def test_2_body_faelle_je_status(self):
        faelle = [("200 OK", b'{"code":404,"code":200}'), ("200 OK", b'[1,2]'), ("200 OK", b'nicht json'),
                  ("200 OK", b''), ("404 Not Found", b''), ("500 Internal Server Error", b''),
                  ("503 Service Unavailable", b'"text"')]
        for status, body in faelle:
            with self.subTest(status=status, body=body):
                for f in self.ordner.iterdir():
                    f.unlink()
                E._HALT_IM_PROZESS = None
                kopf = self._antwort([status, "Content-Length: " + str(len(body))], body)
                erg, _ = self._lauf(self._server(kopf, lambda: []))
                self._unklar(erg)

    def test_2_eindeutige_fehlerantwort_nimmt_halt_zurueck(self):
        # 500 mit vollstaendigem, eindeutigem JSON-Objekt: Ausgang eindeutig -> kein Halt (http_error)
        body = b'{"code":500,"message":"x"}'
        kopf = self._antwort(["500 Internal Server Error", "Content-Length: " + str(len(body))], body)
        erg, _ = self._lauf(self._server(kopf, lambda: []))
        self.assertEqual(erg, ("http_error", None))
        self.assertIsNone(E._HALT_IM_PROZESS)
        self.assertFalse((self.ordner / E.HALT_DATEI).exists())

    # 3) keine Originalmeldung in Frame-Lokalen
    def _ohne_schluessel(self, exc):
        import traceback
        self.assertIsNone(exc.__context__)
        self.assertNotIn(KEY, "".join(traceback.format_exception(exc)))
        tb = exc.__traceback__
        while tb is not None:
            if os.path.basename(tb.tb_frame.f_code.co_filename) == "euler_rest.py":
                for name, wert in tb.tb_frame.f_locals.items():
                    self.assertNotIn(KEY, repr(wert), f"Frame {tb.tb_frame.f_code.co_name}: {name}")
            tb = tb.tb_next

    def test_3_runtimeerror_mit_schluessel_aus_uhr(self):
        aufrufe = {"n": 0}

        def uhr():
            aufrufe["n"] += 1
            if aufrufe["n"] > 1:  # erster Aufruf: Kontingent; danach beim Protokollieren
                raise RuntimeError("uhr " + KEY)
            return UHR()
        v, st = attrappe()
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=uhr)
        # seit Codex 9820f03: Uhrfehler werden in _zeit abgefangen (zeit None), keine Ausnahme, kein Schluessel
        ergebnis = c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertEqual(ergebnis[0], 200)
        self.assertIsNone(c.protokoll[-1]["zeit"])
        self.assertNotIn(KEY, repr(c.protokoll))

    def test_3_sperrcode_nur_aus_fester_liste(self):
        v, st = attrappe()
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=UHR)
        with mock.patch.object(E.EulerRest, "_pruefe_halt", side_effect=E.KatalogGesperrt("x " + KEY)):
            try:
                c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
                self.fail("keine Ausnahme")
            except E.KatalogGesperrt as exc:
                self.assertEqual(str(exc), "unbekannt")
                self._ohne_schluessel(exc)
        self.assertEqual(str(E.KatalogGesperrt("halt")), "halt")


class Codex9820f03(Codexd587e82):
    """Codex-Review zu 9820f03: chunked-Ende nach RFC 9112 Abschnitt 8 festhalten; _log mit abgesicherter Uhr."""
    test_1_content_length_nicht_erfuellt = None
    test_1_ohne_laenge_und_ohne_chunked = None
    test_1_chunked_vollstaendig_ok = None
    test_1_chunked_abgeschnitten = None
    test_2_body_faelle_je_status = None
    test_2_eindeutige_fehlerantwort_nimmt_halt_zurueck = None
    test_3_runtimeerror_mit_schluessel_aus_uhr = None
    test_3_sperrcode_nur_aus_fester_liste = None

    # 1) RFC 9112 Abschnitt 8: unvollstaendig nur, wenn der Nullchunk fehlt
    def test_1_nullchunk_da_trailer_fehlt_vollstaendig(self):
        body = json.dumps({"code": 200, "agencies": [], "has_more": False}).encode()
        stueck = (format(len(body), "x") + CRLF).encode() + body + CRLF.encode() + ("0" + CRLF).encode()  # EOF
        kopf = self._antwort(["200 OK", "Transfer-Encoding: chunked"], stueck)
        erg, _ = self._lauf(self._server(kopf, lambda: []))
        self.assertEqual(erg, ("empty", ((), False)))
        self.assertIsNone(E._HALT_IM_PROZESS)

    def test_1_nullchunk_fehlt_unklar(self):
        body = json.dumps({"code": 200, "agencies": [], "has_more": False}).encode()
        stueck = (format(len(body), "x") + CRLF).encode() + body + CRLF.encode()  # kein Nullchunk, dann EOF
        kopf = self._antwort(["200 OK", "Transfer-Encoding: chunked"], stueck)
        erg, _ = self._lauf(self._server(kopf, lambda: []))
        self._unklar(erg)

    # 2) _log: Uhr-Callback wirft
    def _uhr_wirft(self, ausnahme, ab=1):
        aufrufe = {"n": 0}

        def uhr():
            aufrufe["n"] += 1
            if aufrufe["n"] > ab:
                raise ausnahme
            return UHR()
        return uhr

    def test_2_dedup_weg_uhr_wirft(self):
        v, st = attrappe(body={"code": 200, "agencies": [], "has_more": False})
        uhr = self._uhr_wirft(RuntimeError("uhr " + KEY), ab=10**6)
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v, uhr=uhr)
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR")[0], "empty")
        c._uhr = self._uhr_wirft(RuntimeError("uhr " + KEY), ab=0)  # ab jetzt wirft jede Uhrabfrage
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR")[0], "empty")  # dedupliziert, keine Ausnahme
        self.assertEqual(st["anfragen"], 1)
        self.assertIsNone(c.protokoll[-1]["zeit"])
        self.assertNotIn(KEY, repr(c.protokoll))

    def test_2_ungueltige_suche_uhr_wirft(self):
        v, st = attrappe()
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v,
                        uhr=self._uhr_wirft(RuntimeError("uhr " + KEY), ab=0))
        self.assertEqual(E.suche_agenturen(c, "x"), ("invalid_query", None))  # keine Ausnahme nach aussen
        self.assertEqual(c.protokoll[-1]["zustand"], "invalid_query")
        self.assertIsNone(c.protokoll[-1]["zeit"])
        self.assertEqual(st["anfragen"], 0)

    def test_2_abbruch_aus_uhr_ohne_meldung_und_ohne_kette(self):
        v, st = attrappe()
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v,
                        uhr=self._uhr_wirft(KeyboardInterrupt("uhr " + KEY), ab=0))
        try:
            E.suche_agenturen(c, "x")
            self.fail("keine Ausnahme")
        except KeyboardInterrupt as exc:
            self.assertEqual(exc.args, ())
            self._ohne_schluessel(exc)

    def test_2_halt_bleibt_wenn_uhr_beim_protokoll_wirft(self):
        # Netzfehler nach dem Senden, dann wirft die Uhr beim Protokollieren: Halt muss erhalten bleiben
        v, st = attrappe()
        v.getresponse = lambda selbst: (_ for _ in ()).throw(OSError("netz"))
        c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v,
                        uhr=self._uhr_wirft(RuntimeError("uhr " + KEY), ab=1))
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertIsNotNone(E._HALT_IM_PROZESS)
        self.assertTrue((self.ordner / E.HALT_DATEI).exists() or (self.ordner / E.SPERR_LOCK).exists())


class Restliste(Basis):
    """Restliste P3 (Codex 9cd0c2d) und KATALOGSITZUNG-1136."""

    def _ohne_schluessel(self, exc):
        import traceback
        self.assertIsNone(exc.__context__)
        self.assertIsNone(exc.__cause__)
        self.assertNotIn(KEY, "".join(traceback.format_exception(exc)))
        tb = exc.__traceback__
        while tb is not None:
            if os.path.basename(tb.tb_frame.f_code.co_filename) == "euler_rest.py":
                for name, wert in tb.tb_frame.f_locals.items():
                    self.assertNotIn(KEY, repr(wert), f"Frame {tb.tb_frame.f_code.co_name}: {name}")
            tb = tb.tb_next

    def _uhr(self, ausnahme, ab):
        n = {"i": 0}

        def uhr():
            n["i"] += 1
            if n["i"] >= ab:
                raise ausnahme
            return UHR()
        return uhr

    def test_abbruch_aus_uhr_beim_tageszaehler(self):
        for abbruch in (KeyboardInterrupt("uhr " + KEY), SystemExit("uhr " + KEY)):
            with self.subTest(abbruch=type(abbruch).__name__):
                for f in self.ordner.iterdir():
                    f.unlink()
                E._HALT_IM_PROZESS = None
                v, st = attrappe()
                c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v,
                                uhr=self._uhr(abbruch, ab=1))  # erster Uhrzugriff: Tageszaehler
                try:
                    c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
                    self.fail("keine Ausnahme")
                except BaseException as exc:
                    self.assertIsInstance(exc, type(abbruch))
                    self._ohne_schluessel(exc)
                self.assertEqual(st["anfragen"], 0)  # vor dem Senden abgebrochen
                self.assertIsNone(E._HALT_IM_PROZESS)  # nichts gesendet -> kein Halt
                self.assertFalse((self.ordner / E.SPERR_LOCK).exists())

    def test_abbruch_aus_uhr_beim_halt_schreiben(self):
        for abbruch in (KeyboardInterrupt("uhr " + KEY), SystemExit("uhr " + KEY)):
            with self.subTest(abbruch=type(abbruch).__name__):
                for f in self.ordner.iterdir():
                    f.unlink()
                E._HALT_IM_PROZESS = None
                v, st = attrappe(status=403, body={"code": 403})
                # Uhr: 1 = Tageszaehler, danach (Haltdatei) Abbruch
                c = E.EulerRest(lambda: KEY, self.ordner, lauf_id="l1", sitzung_id="s1", verbindung=v,
                                uhr=self._uhr(abbruch, ab=2))
                try:
                    c._get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
                    self.fail("keine Ausnahme")
                except BaseException as exc:
                    self.assertIsInstance(exc, type(abbruch))
                    self._ohne_schluessel(exc)
                self.assertEqual(st["anfragen"], 1)
                self.assertIsNotNone(E._HALT_IM_PROZESS)
                # Sperre bleibt, weil die Haltdatei nicht belegt ist -> auch andere Prozesse gestoppt
                self.assertTrue((self.ordner / E.SPERR_LOCK).exists() or (self.ordner / E.HALT_DATEI).exists())

    def test_katalogsitzung_1136_ungueltiger_katalog(self):
        body = {"code": 200, "response": {"room_id": R, "page_gifts": [1], "gift_overrides": {}}}
        with mock.patch.dict(E.ERFOLGSCODE, {"room_gifts": 200}):
            c, st = self.client(body=body)
            k = RaumKatalog("l1", "s1")
            ok = lambda r: True
            self.assertEqual(E.raum_geschenke(c, R, zugelassen_aktiv=ok, katalog=k, lauf_id="l1", sitzung_id="s1")[0], "ok")
            self.assertEqual(E.raum_geschenke(c, R, zugelassen_aktiv=ok, katalog=k, lauf_id="l1", sitzung_id="s1")[0], "ok")
            self.assertEqual(st["anfragen"], 1)  # zweite gleiche Anfrage: ein Abruf
            self.assertIsNone(k.gelistet("l1", "s2", R, "1"))  # Abfrage mit s2 macht den Katalog dauerhaft ungueltig
            self.assertEqual(E.raum_geschenke(c, R, zugelassen_aktiv=ok, katalog=k, lauf_id="l1", sitzung_id="s1"),
                             ("katalog_falsch", None))
            self.assertEqual(st["anfragen"], 1)


class DedupKontingent(Basis):
    def test_dedup_im_lauf(self):
        c, st = self.client(body={"code": 200, "agencies": [], "has_more": False})
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR")[0], "empty")
        self.assertEqual(E.suche_agenturen(c, " ZOE STAR ")[0], "empty")  # gleiche Suche nach strip
        self.assertEqual(st["anfragen"], 1)
        self.assertEqual([e["art"] for e in c.protokoll], ["abgerufen", "dedupliziert"])

    def test_tageskontingent(self):
        with mock.patch.dict(E.TAGES_BUDGET, {"agencies": 2}):
            c, st = self.client()
            self.assertEqual(E.suche_agenturen(c, "aaa")[0], "empty")
            self.assertEqual(E.suche_agenturen(c, "bbb")[0], "empty")
            self.assertEqual(E.suche_agenturen(c, "ccc"), ("gesperrt_kontingent_erschoepft", None))
            self.assertEqual(st["anfragen"], 2)
            # ueberdauert einen neuen Lauf
            c2, st2 = self.client()
            self.assertEqual(E.suche_agenturen(c2, "ddd"), ("gesperrt_kontingent_erschoepft", None))
            self.assertEqual(st2["anfragen"], 0)
        self.assertEqual(list(self.ordner.glob("*.tmp")), [])

    def test_kaputtes_kontingent_sperrt(self):
        (self.ordner / E.KONTINGENT_DATEI).write_text("{kaputt", encoding="utf-8")
        c, st = self.client()
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("gesperrt_kontingent_unlesbar", None))
        self.assertEqual(st["anfragen"], 0)


class Premium(Basis):
    def test_ohne_belegten_code_kein_abruf(self):
        self.assertIsNone(E.ERFOLGSCODE["room_gifts"])
        c, st = self.client()
        k = RaumKatalog("l1", "s1")
        erg = E.raum_geschenke(c, R, zugelassen_aktiv=lambda r: True, katalog=k, lauf_id="l1", sitzung_id="s1")
        self.assertEqual(erg, ("unverified_code", None))
        self.assertEqual(st["anfragen"], 0)

    def test_nur_zugelassener_raum(self):
        c, st = self.client()
        k = RaumKatalog("l1", "s1")
        for z in (lambda r: False, lambda r: 1, lambda r: 1 / 0):
            self.assertEqual(E.raum_geschenke(c, R, zugelassen_aktiv=z, katalog=k, lauf_id="l1", sitzung_id="s1"),
                             ("nicht_zugelassen", None))
        self.assertEqual(st["anfragen"], 0)

    def test_mit_belegtem_code_selber_lauf(self):
        body = {"code": 200, "response": {"room_id": R, "page_gifts": [5655, 6064], "gift_overrides": {}}}
        with mock.patch.dict(E.ERFOLGSCODE, {"room_gifts": 200}):
            c, st = self.client(body=body)
            k = RaumKatalog("l1", "s1")
            erg = E.raum_geschenke(c, R, zugelassen_aktiv=lambda r: True, katalog=k, lauf_id="l1", sitzung_id="s1")
            self.assertEqual(erg[0], "ok")
            self.assertIs(k.gelistet("l1", "s1", R, "5655"), True)
            self.assertIsNone(k.gelistet("l2", "s1", R, "5655"))
            self.assertEqual(st["ziel"], f"/webcast/rooms/{R}/gifts")
            self.assertEqual(c.protokoll[-1]["nutzanzahl"], 2)


class Protokoll(Basis):
    def test_nur_erlaubte_felder(self):
        c, st = self.client(body={"code": 200, "agencies": [{"agency_id": 5, "name": "Geheim GmbH"}], "has_more": False})
        E.suche_agenturen(c, "ZOE STAR")
        text = json.dumps(c.protokoll)
        self.assertNotIn(KEY, text)
        self.assertNotIn("Geheim", text)
        self.assertNotIn("ZOE STAR", text)
        self.assertEqual(set(c.protokoll[0]), {"route", "zeit", "art", "http", "verbrauch_heute", "nutzanzahl", "zustand"})
        self.assertEqual((c.protokoll[0]["http"], c.protokoll[0]["nutzanzahl"], c.protokoll[0]["verbrauch_heute"]),
                         (200, 1, 1))


if __name__ == "__main__":
    unittest.main(verbosity=1)
