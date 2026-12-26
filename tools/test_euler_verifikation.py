"""Kontrollmeldungen. Ausschließlich synthetische Daten, ohne Netzzugriff."""
import json
import unittest
from unittest.mock import patch
import test_euler_aufrufer as TA
from test_euler_aufrufer import A, E, T


def status(**felder):
    return {"type": "room.status", "data": {"state": "connected", **felder}}


STOPP = (
    "Please verify your account", "Please verify", "Please verify your identity.",
    "PLEASE VERIFY YOUR ACCOUNT!", "Please complete verification",
    "Verification required and no session is available", "verification is required",
    "Verify your identity", "Account verification pending", "captcha required",
    "logout detected=true", "HTTP 403", "401 Unauthorized", "429 too many requests",
    "logout detected=false; please verify your account", "Verification required. No session.",
    "Please verify that you are human", "Please verify your account before continuing",
)
NORMAL = (
    "logout detected=false", "Logout detected = false.", "logout_detected: false",
    "connected", "Verification complete", "Verification successful",
    "Verification not required", "no verification required", "user verified",
    "Please wait", "Please check your connection", "verified", "Session active",
    "No errors", "Ready", "Connected successfully", "captcha passed", "not forbidden",
)


class Korpus(unittest.TestCase):
    def test_stopp_vor_ereignissen(self):
        for text in STOPP:
            for typ in ("room.status", "heartbeat", "workerInfo", "room.error"):
                msg = status(message=text)
                msg["type"] = typ
                with self.subTest(text=text, typ=typ), self.assertRaisesRegex(E.EulerUngeprueft, "ablehnungshinweis"):
                    E._kontrollstatus({"messages": [T.msg(), msg]})

    def test_unbedenklich_nur_im_erfolgskontext(self):
        for text in NORMAL:
            for typ in ("room.status", "heartbeat", "workerInfo"):
                msg = status(message=text)
                msg["type"] = typ
                with self.subTest(text=text, typ=typ):
                    E._kontrollstatus({"messages": [msg]})
        for feld in ({"verificationComplete": True}, {"verificationNotRequired": True},
                     {"verificationRequired": False}, {"logoutDetected": False}):
            E._kontrollstatus({"messages": [status(**feld)]})
        for msg in (status(message=NORMAL[0], status=403), status(message=NORMAL[0], errorCode=429),
                    {"type": "error", "data": {"message": NORMAL[0]}}):
            with self.assertRaises(E.EulerUngeprueft):
                E._kontrollstatus({"messages": [msg]})

    def test_steuerung_und_nutzdaten(self):
        with self.assertRaisesRegex(E.EulerUngeprueft, "ablehnungshinweis"):
            E._kontrollstatus({"message": STOPP[0], "messages": [T.msg()]})
        for text in STOPP:
            E._kontrollstatus({"messages": [
                {"type": "WebcastChatMessage", "data": {"message": text, "content": text}},
                {"type": "roomInfo", "data": {"title": text, "message": text}}]})
        for feld in ({"verificationRequired": True}, {"captcha_required": True},
                     {"logoutDetected": True}, {"verificationRequired": "true"},
                     {"detail": "Please verify your account"}, {"statusText": "Please verify your account"}):
            with self.subTest(feld=feld), self.assertRaisesRegex(E.EulerUngeprueft, "ablehnungshinweis"):
                E._kontrollstatus({"messages": [status(**feld)]})


class Verlauf(unittest.TestCase):
    setUp = TA.Aufrufer.setUp
    tearDown = TA.Aufrufer.tearDown
    zuteilen = TA.Aufrufer.zuteilen
    lauf = TA.Aufrufer.lauf

    def halt(self, *meldungen):
        self.zuteilen([TA.raum(), TA.raum("FR", "9007199254740993124")])
        E.VersuchsBuch(self.kontroll / "versuche.json").anlegen()
        with patch("zoe_euler.time.time_ns", return_value=T.NOW * 1000000), \
             patch("websockets.sync.client.connect") as connect, \
             patch("socket.socket.connect", side_effect=AssertionError("kein Netz")):
            ws = connect.return_value.__enter__.return_value
            ws.recv.side_effect = [json.dumps({"messages": [T.msg(), *meldungen]})]
            result = self.lauf(E, max_raeume=2)
            self.assertEqual((connect.call_count, ws.recv.call_count), (1, 1))
        self.assertTrue(result["halt"])
        self.assertIsNone(result["versand"])
        self.assertTrue(E.sperrgrund(self.kontroll))
        self.assertTrue((self.halt_ordner / A.HALT_DATEI).exists())
        datei = self.kontroll / "lesezeit.json"
        daten = json.loads(datei.read_text())[-1]
        self.assertEqual(daten["belege"], 0)
        self.assertNotIn(T.ROOM, datei.read_text())
        self.assertNotIn("GEHEIM", str(daten) + str(result))
        self.assertNotIn("halt_text", str(result))
        return daten

    def test_verifikation_hat_vorrang(self):
        daten = self.halt({"type":"error","data":"GEHEIM"}, status(message=STOPP[0]))
        self.assertEqual((daten["halt_typ"], daten["halt_text"]), ("room.status", STOPP[0]))

    def test_bekannte_statusmeldung(self):
        daten = self.halt(status(status=503), {"type":"heartbeat","data":"ping"})
        self.assertEqual((daten["halt_typ"], daten["halt_text"]), ("room.status", "503"))

    def test_freitext_nie_im_protokoll(self):
        daten = self.halt(status(message="Please verify your account. token=GEHEIM"))
        self.assertEqual(daten["halt_text"], "Verifikationsanforderung")
        daten.update(halt_typ="GEHEIM", halt_text="GEHEIM")
        self.assertTrue(A.lesezeit_festhalten(self.kontroll, "DE", daten))
        self.assertNotIn("GEHEIM", (self.kontroll / "lesezeit.json").read_text())

    def test_unbekannte_meldung(self):
        daten = self.halt({"type":"room.error","data":{"message":"GEHEIM"}}, status())
        self.assertEqual(daten["halt_typ"], "room.error")
        self.assertEqual(daten["halt_text"], "Anbieterfehler")

    def test_wartung_und_mehrdeutiges_ende(self):
        for typ, data, text in (("heartbeat", {"status": 503}, "503"),
                                ("room.status", {"state": "GEHEIM"}, "Unbekannter Raumstatus"),
                                ("tiktok.disconnect", {}, "Raumende nicht belegt"),
                                ("room.status", {"state": "connected", "error": "GEHEIM"}, "Fehlerfeld gesetzt")):
            messung = {}
            with self.assertRaisesRegex(E.EulerUngeprueft, "anbieter_fehler"):
                E._kontrollstatus({"messages": [{"type": typ, "data": data}, status()]}, messung)
            self.assertEqual(messung, {"halt_typ": typ, "halt_text": text})
