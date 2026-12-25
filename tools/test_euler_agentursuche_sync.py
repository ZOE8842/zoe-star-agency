# -*- coding: utf-8 -*-
"""Tests HTTP-Adapter Agentursuche. Kein Netz: der Opener ist eine Attrappe, nur Test-Bearer.
Aufruf: cd tools && python -B test_euler_agentursuche_sync.py"""
import io
import json
import traceback
import unittest
import urllib.error
from unittest import mock

import euler_agentursuche_sync as S

BEARER = "test-bearer-zzz-123"


class Antwort(io.BytesIO):
    def __init__(self, status, body):
        super().__init__(body if isinstance(body, bytes) else json.dumps(body).encode())
        self.status = status


class Opener:
    def __init__(self, status=200, body=None, fehler=None):
        self.status, self.body, self.fehler = status, body if body is not None else {"code": 200}, fehler
        self.anfragen = []

    def open(self, req, timeout=None):
        self.anfragen.append({"url": req.full_url, "methode": req.get_method(),
                              "auth": req.headers.get("Authorization"), "daten": req.data, "timeout": timeout})
        if self.fehler:
            raise self.fehler
        if self.status != 200:
            raise urllib.error.HTTPError(req.full_url, self.status, "x", {}, io.BytesIO(b"{}"))
        return Antwort(self.status, self.body)


def server(opener, basis="https://zoe.example"):
    return S.SyncServer(basis=basis, bearer_fn=lambda: BEARER, opener=opener)


class Basis(unittest.TestCase):
    def setUp(self):
        self.an = mock.patch.object(S, "SYNC_AKTIV", True)
        self.an.start()

    def tearDown(self):
        self.an.stop()


class Schalter(Basis):
    def test_aus_kein_netz(self):
        with mock.patch.object(S, "SYNC_AKTIV", False):
            o = Opener()
            with self.assertRaises(S.SyncFehler):
                server(o).offen()
            self.assertEqual(o.anfragen, [])


class Routen(Basis):
    def test_offen_uebernahme_ergebnis_zustand(self):
        o = Opener(body={"items": [], "count": 0})
        self.assertEqual(server(o).offen(), {"items": [], "count": 0})
        a = o.anfragen[-1]
        self.assertEqual((a["methode"], a["url"]), ("GET", "https://zoe.example/api/sync/agentursuche/offen?limit=3"))
        self.assertEqual(a["auth"], "Bearer " + BEARER)
        self.assertEqual(a["timeout"], S.TIMEOUT_S)
        o = Opener(body={"code": 200, "id": "a", "token": "t"})
        server(o).uebernahme("a")
        self.assertEqual(json.loads(o.anfragen[-1]["daten"]), {"id": "a"})
        o = Opener(body={"code": 200})
        server(o).ergebnis("a", "t", {"status": "leer", "grund": None, "treffer": [], "has_more": False,
                                      "messzeit": "2026-12-25T06:00:00+00:00", "fremd": "x"})
        self.assertEqual(json.loads(o.anfragen[-1]["daten"]),
                         {"id": "a", "token": "t", "status": "leer", "treffer": [], "has_more": False,
                          "messzeit": "2026-12-25T06:00:00+00:00"})  # kein Zusatzfeld, grund None weggelassen
        o = Opener(body={"code": 200})
        server(o).zustand({"zugang": "halt", "grund": "zugang_abgelehnt", "zeit": "z", "x": 1})
        self.assertEqual(json.loads(o.anfragen[-1]["daten"]), {"zugang": "halt", "grund": "zugang_abgelehnt", "zeit": "z"})

    def test_maximale_unicode_treffer_passen_in_die_route(self):
        # 25 x 256 druckbare Zeichen, jeweils vier UTF-8-Bytes. Route nimmt bis 40 000 Bytes an.
        o = Opener()
        treffer = [{"agency_id": str(10**19 + i), "name": chr(0x1F600 + i) * 256} for i in range(25)]
        payload = {"status": "ok", "treffer": treffer, "has_more": True,
                   "messzeit": "2026-12-25T06:00:00.123456+00:00"}
        ident = "12345678-1234-4234-8234-123456789012"
        token = "12345678-1234-4234-8234-123456789013"
        server(o).ergebnis(ident, token, payload)
        daten = o.anfragen[-1]["daten"]
        self.assertLessEqual(len(daten), 40_000)
        self.assertEqual(json.loads(daten.decode("utf-8")), {"id": ident, "token": token, **payload})

    def test_statuscodes(self):
        for status, erwartet in ((409, {"code": 409}), (400, {"code": 409})):
            with self.subTest(status=status):
                self.assertEqual(server(Opener(status=status)).ergebnis("a", "t", {"status": "leer", "treffer": []}),
                                 erwartet)
        # AGENTUR-0702: 413 ist kein endgueltiger Konflikt (Ergebnis bleibt im Spool, nie verworfen)
        for status in (413, 401, 403, 500, 503, 302):
            with self.subTest(status=status), self.assertRaises(S.SyncFehler):
                server(Opener(status=status)).offen()

    def test_kein_json_und_zu_gross(self):
        with self.assertRaises(S.SyncFehler):
            server(Opener(body=b"nicht json")).offen()
        with self.assertRaises(S.SyncFehler):
            server(Opener(body=b"[1]")).offen()
        with self.assertRaises(S.SyncFehler):
            server(Opener(body=b"x" * (S.MAX_BYTES + 5))).offen()

    def test_nur_https_und_bearer_pflicht(self):
        o = Opener()
        with self.assertRaises(S.SyncFehler):
            server(o, basis="http://zoe.example").offen()
        with self.assertRaises(S.SyncFehler):
            S.SyncServer(basis="https://zoe.example", bearer_fn=lambda: "", opener=o).offen()
        with self.assertRaises(S.SyncFehler):
            S.SyncServer(basis="https://zoe.example", bearer_fn=lambda: "a\r\nX: y", opener=o).offen()
        self.assertEqual(o.anfragen, [])

    def test_bearer_nie_in_fehlern(self):
        for opener in (Opener(fehler=ConnectionError("weg " + BEARER)), Opener(status=500)):
            try:
                server(opener).offen()
                self.fail("keine Ausnahme")
            except S.SyncFehler as exc:
                self.assertIsNone(exc.__context__)
                self.assertNotIn(BEARER, "".join(traceback.format_exception(exc)))
                self.assertNotIn(BEARER, str(exc))

    def test_keine_weiterleitung(self):
        h = S._KeinRedirect()
        self.assertIsNone(h.redirect_request(None, None, 302, "x", {}, "https://anders.example/"))

    def test_basis_aus_umgebung(self):
        with mock.patch.dict(S.os.environ, {"LIVE_SYNC_URL": "https://app.example/api/sync/live-rooms"}, clear=False):
            self.assertEqual(S.basis_aus_umgebung(), "https://app.example")
        with mock.patch.dict(S.os.environ, {"LIVE_SYNC_BEARER": "", "BACKSTAGE_SYNC_BEARER": "b2"}, clear=False):
            self.assertEqual(S.bearer_aus_umgebung(), "b2")


if __name__ == "__main__":
    unittest.main(verbosity=1)
