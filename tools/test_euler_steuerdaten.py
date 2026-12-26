"""Reine Empfaengerpruefung mit kuenstlichen Euler-Buendeln."""
import unittest

import zoe_euler as e


class Steuerdaten(unittest.TestCase):
    def test_ablehnung_hat_vorrang_vor_raumende(self):
        ende = dict(type="room.status", data=dict(state="ended"))
        for nachricht in (
            dict(type="room.status", data=dict(state="ended", data=dict(status=403))),
            dict(type="WebcastChatMessage", status=403, data={}),
            dict(type="tiktok.disconnect", data=dict(data=dict(statusCode=429))),
        ):
            for reihenfolge in ([ende, nachricht], [nachricht, ende]):
                with self.subTest(nachricht=nachricht), self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
                    e._kontrollstatus(dict(messages=reihenfolge))

    def test_ungueltige_huelle(self):
        for paket in (dict(messages=[[]]), dict(messages=[None]), dict(messages={}),
                      dict(messages=[dict(type="room.status", data=dict(state="ended", status=[403]))])):
            with self.subTest(paket=paket), self.assertRaisesRegex(e.EulerUngeprueft, "invalid_status"):
                e._kontrollstatus(paket)

    def test_systemfehler_nach_raumende(self):
        ende = dict(type="room.status", data=dict(state="ended"))
        for signal in (dict(type="decodeError", data=dict(message="internal_error")),
                       dict(type="tiktok.disconnect", data=dict(state="internal_error")),
                       dict(type="tiktok.disconnect", data=dict(status=503))):
            with self.subTest(signal=signal), self.assertRaisesRegex(e.EulerUngeprueft, "anbieter_fehler"):
                e._kontrollstatus(dict(messages=[ende, signal]))

    def test_normale_raumdaten_und_raumende(self):
        e._kontrollstatus(dict(messages=[
            dict(type="roomInfo", data=dict(message="403 viewers", state="blocked", reason="quota")),
            dict(type="WebcastChatMessage", data=dict(message="suspended", status=403)),
            dict(type="room.status", data=dict(state="ended", viewerCount=429)),
            dict(type="tiktok.disconnect", data=dict(state="offline")),
        ]))

    def test_keine_rohdaten_im_fehlerkontext(self):
        for raw in ('{"beispiel":', b"\xff", "[" * 2000):
            with self.assertRaisesRegex(e.EulerUngeprueft, "invalid_status") as caught:
                e._empfangsframe(raw)
            self.assertIsNone(caught.exception.__context__)
            self.assertIsNone(caught.exception.__cause__)
