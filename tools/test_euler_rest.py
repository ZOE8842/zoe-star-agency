# -*- coding: utf-8 -*-
"""Tests euler_rest.py: Schalter, Freigabeliste, Halt, Deduplizierung, Kontingent, Groesse, Stopp, Protokoll.
Kein Netz: die Verbindung ist eine Attrappe. Aufruf: cd tools && python -B test_euler_rest.py"""
import json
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

    def read(self, n=-1):
        b, self._b = self._b[:n], self._b[n:]
        return b


def attrappe(status=200, body=None, fehler=None):
    """Fabrik fuer HTTPSConnection-Ersatz; zaehlt Anfragen und merkt Host und Ziel."""
    st = {"anfragen": 0, "host": None, "ziel": None, "headers": None}

    class Verbindung:
        def __init__(self, host, timeout=None):
            st["host"], st["timeout"] = host, timeout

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

    def tearDown(self):
        self.an.stop()
        self.tmp.cleanup()

    def client(self, **kw):
        v, st = attrappe(**kw)
        return E.EulerRest(lambda: KEY, self.ordner, verbindung=v, uhr=UHR), st


class Schalter(Basis):
    def test_standard_aus(self):
        self.an.stop()
        try:
            self.assertIs(E.KATALOGE_AKTIV, False)
            c, st = self.client()
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("aus", None))
            with self.assertRaises(E.KatalogGesperrt):
                c.get("/webcast/agencies/catalog/search", {"query": "x"})
            self.assertEqual(st["anfragen"], 0)
        finally:
            self.an.start()

    def test_schalter_nur_echtes_true(self):
        with mock.patch.object(E, "KATALOGE_AKTIV", 1):
            c, st = self.client()
            self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("aus", None))
            self.assertEqual(st["anfragen"], 0)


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
                c.get(path, {})
        self.assertEqual(st["anfragen"], 0)

    def test_weiterleitung_wird_nicht_verfolgt(self):
        c, st = self.client(status=302, body=b"")
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("http_error", None))
        self.assertEqual(st["anfragen"], 1)


class Stopp(Basis):
    def test_401_403_429_schreiben_halt(self):
        for status, zustand in ((401, "denied"), (403, "denied"), (429, "limited")):
            for f in self.ordner.iterdir():
                f.unlink()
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
            c.get("/webcast/agencies/catalog/search", {"query": "ZOE STAR", "page": 1})
        self.assertEqual(str(ctx.exception), "netz_ConnectionResetError")
        self.assertIsNone(ctx.exception.__cause__)
        self.assertTrue(ctx.exception.__suppress_context__)
        # ueber den Adapter: client_error, genau eine Anfrage, keine Wiederholung
        c, st = self.client(fehler=TimeoutError())
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))
        self.assertEqual(st["anfragen"], 1)

    def test_groessenlimit(self):
        c, st = self.client(body=b"x" * (E.MAX_BYTES + 10))
        self.assertEqual(E.suche_agenturen(c, "ZOE STAR"), ("client_error", None))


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
