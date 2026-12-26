"""Reine Empfaengerpruefung mit kuenstlichen Euler-Buendeln."""
import unittest

import zoe_euler as e


class Steuerdaten(unittest.TestCase):
    def test_authfehler_trotz_raumende(self):
        for state in ("ended", "connected"):
            for text in ("authentication error", "AUTHORIZATION_ERROR", "authenticationError", "auth error",
                         "captcha", "4030004", "verification required", "logout"):
                signal = dict(type="room.status", data=dict(state=state, message=text))
                with self.subTest(state=state, text=text), self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
                    e._kontrollstatus(dict(messages=[signal]))

    def test_disconnect_verlangt_belegtes_ende(self):
        for data in (None, {}, dict(status="unexpected_failure"), dict(state="ended", status="unexpected_failure"),
                     dict(code=200), dict(data=dict(status="unknown")), dict(state="ended", code=4555)):
            with self.subTest(data=data), self.assertRaisesRegex(e.EulerUngeprueft, "anbieter_fehler"):
                e._kontrollstatus(dict(messages=[dict(type="tiktok.disconnect", data=data)]))
        for data in ("closed", dict(status="offline"), dict(data=dict(state="ended")), dict(code=1000)):
            e._kontrollstatus(dict(messages=[dict(type="tiktok.disconnect", data=data)]))

    def test_nutzfelder_sind_keine_statusmeldung(self):
        for wert in ({}, True, 3.5, ["viewer"]):
            for feld in ("code", "status", "error"):
                e._kontrollstatus(dict(messages=[
                    dict(type="WebcastChatMessage", data={}, **{feld: wert}),
                    dict(type="roomInfo", data={feld: wert}),
                ]))
        e._kontrollstatus(dict(messages=[dict(data={})]))
        for signal in (dict(status=403), dict(type="WebcastChatMessage", status=429),
                       dict(type="heartbeat", status=401)):
            with self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
                e._kontrollstatus(dict(messages=[signal]))

    def test_zehn_steuerdatenebenen(self):
        nested = dict(status=403)
        for _ in range(9):
            nested = dict(data=nested)
        signal = dict(type="room.status", data=dict(state="ended", **nested))
        with self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
            e._kontrollstatus(dict(messages=[signal]))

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
