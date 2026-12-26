"""Nur synthetische Antworten vor dem WebSocket-Aufbau, kein Netz oder Dienst."""
import json
import unittest
from http import HTTPStatus
from unittest.mock import patch

from websockets.client import ClientProtocol
from websockets.datastructures import Headers
from websockets.exceptions import InvalidStatus
from websockets.http11 import Response
from websockets.uri import parse_uri

import test_euler_aufrufer as TA
from test_euler_aufrufer import A, E, T


def fehler(code=503, grund=None, body=b"", header=()):
    if grund is None:
        grund = HTTPStatus(code).phrase
    return InvalidStatus(Response(code, grund, Headers(header), body))


class NurHandshake(unittest.TestCase):
    setUp = TA.Aufrufer.setUp
    tearDown = TA.Aufrufer.tearDown
    zuteilen = TA.Aufrufer.zuteilen
    lauf = TA.Aufrufer.lauf

    def versuch(self, exc, geoeffnet=False):
        self.zuteilen([TA.raum(), TA.raum("FR", "9007199254740993124")])
        self.datei = self.kontroll / "versuche.json"
        E.VersuchsBuch(self.datei).anlegen()
        with patch("zoe_euler.time.time_ns", return_value=T.NOW * 1000000), \
             patch("websockets.sync.client.connect") as connect, \
             patch("socket.socket.connect", side_effect=AssertionError("kein Netz")):
            if geoeffnet:
                connect.return_value.__enter__.return_value.recv.side_effect = exc
            else:
                connect.side_effect = exc
            result = self.lauf(E, max_raeume=2, vorrang_markt="DE")
            self.assertEqual(connect.call_count, 1)
        self.assertEqual(len(json.loads(self.datei.read_text())["rooms"]), 1)
        return result

    def test_leerer_http_503_nur_ein_versuch_und_folgetakt(self):
        # Echter Protokollparser ohne Socket. Response._exception zeigt hier auf InvalidStatus selbst.
        parser = ClientProtocol(parse_uri("wss://local.invalid/"))
        parser.send_request(parser.connect())
        parser.receive_data(b"HTTP/1.1 503 Service Unavailable\r\nDate: Sat, 26 Dec 2026 12:00:00 GMT\r\n"
                            b"Connection: close\r\nContent-Length: 0\r\n\r\n")
        result = self.versuch(parser.handshake_exc)
        self.assertFalse(result["halt"])
        self.assertIsNone(E.sperrgrund(self.kontroll))
        self.assertFalse((self.halt_ordner / A.HALT_DATEI).exists())
        self.assertFalse(json.loads(self.datei.read_text())["pruefung_noetig"])
        self.assertIn("http_serverfehler", self.alarme)
        self.assertTrue(result["health"])
        self.assertTrue(all(h["state"] == "degraded" for h in result["health"]))
        self.zuteilen([TA.raum("FR", "9007199254740993124")])
        next_run = TA.FakeZE(leer=True)
        self.assertFalse(self.lauf(next_run)["halt"])
        self.assertEqual(next_run.aufrufe, 1)

    def test_wartezeit_bleibt_halt(self):
        result = self.versuch(fehler(header=[("Retry-After", "90")]))
        self.assertTrue(result["halt"])
        self.assertTrue(E.sperrgrund(self.kontroll))
        self.assertIsNone(result["versand"])

    def test_verifikation_im_body_bleibt_halt(self):
        result = self.versuch(fehler(body=b"Verification required and no session is available"))
        self.assertTrue(result["halt"])
        self.assertTrue(E.sperrgrund(self.kontroll))

    def test_503_nach_aufbau_bleibt_halt(self):
        self.assertTrue(self.versuch(fehler(), geoeffnet=True)["halt"])

    def test_kette_bleibt_halt(self):
        exc = fehler()
        exc.__cause__ = ConnectionError("Please verify your account")
        self.assertTrue(self.versuch(exc)["halt"])

    def test_abgrenzung(self):
        extra = fehler()
        extra.response._exception = ConnectionError("Please verify")
        self.assertFalse(E._leerer_http_serverfehler(extra))
        for code in (500, 502, 503, 504):
            self.assertTrue(E._leerer_http_serverfehler(fehler(code)))
        for exc in (fehler(401), fehler(403), fehler(429), fehler(511), fehler(509, "Bandwidth Limit Exceeded"),
                    fehler(503, "Please verify"), fehler(502, body=b"captcha"), fehler(body=b" "),
                    fehler(header=[("X-Status", "verification required")]),
                    fehler(header=[("Date", "Sat, 26 Dec 2026 12:00:00 GMT (Please verify)")]),
                    fehler(header=[("Content-Length", "0"), ("Content-Length", "0")]),
                    fehler(header=[("Content-Length", "2")]), fehler(header=[("Retry-After", "0")]),
                    TimeoutError(), E.EulerUngeprueft("anbieter_fehler")):
            self.assertFalse(E._leerer_http_serverfehler(exc))
