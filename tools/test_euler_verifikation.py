"""Kontrollmeldungen. Ausschließlich synthetische Daten, ohne Netzzugriff."""
import json
import unittest
from unittest.mock import patch
import test_euler_aufrufer as TA
from test_euler_aufrufer import A, E, T


def status(**felder):
    return {"type": "room.status", "data": {"state": "connected", **felder}}


STOPP = (
    "Please verify your account", "Please verify this session", "Please verify your identity.",
    "PLEASE VERIFY YOUR ACCOUNT!", "Please complete verification",
    "Verification required and no session is available", "verification is required",
    "Verify your identity", "Account verification pending", "captcha required",
    "logout detected=true", "HTTP 403", "401 Unauthorized", "429 too many requests",
    "logout detected=false; please verify your account", "Verification required. No session.",
    "Please verify that you are human", "Please verify your account before continuing",
    "Please verify account", "Please verify you are human", "Please verify that you are a person",
    "captcha passed", "not forbidden", "logout_detected: false", "Logout detected = false.",
)
NORMAL = (
    "connected", "Verification complete", "Verification successful",
    "Verification not required", "user verified",
    "Please wait", "Please check your connection", "verified", "Session active",
    "No errors", "Ready", "Connected successfully", "Please verify your connection",
    "Please verify your network settings", "Please verify", "Please verify the timestamp",
)
ENTWARNUNGEN = ("logout detected=false", "no verification required")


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
        for msg in (status(message=ENTWARNUNGEN[0], status=403), status(message=ENTWARNUNGEN[0], errorCode=429),
                    {"type": "error", "data": {"message": ENTWARNUNGEN[0]}}):
            with self.assertRaises(E.EulerUngeprueft):
                E._kontrollstatus({"messages": [msg]})

    def test_entwarnung_nur_als_einzeltext_im_raumstatus(self):
        for text in ENTWARNUNGEN:
            for name in ("message", "reason", "statusText"):
                E._kontrollstatus({"messages": [status(**{name: text})]})
            E._kontrollstatus({"messages": [dict(status(), state=text)]})
            for msg in (status(detail=text), status(state=text), status(message=text.upper()),
                        status(message=" " + text), status(reason=text + "\n"),
                        dict(status(), state=text + " "), status(statusText=text.upper())):
                with self.subTest(msg=msg), self.assertRaises(E.EulerUngeprueft):
                    E._kontrollstatus({"messages": [msg]})
            for msg in (status(message=text, verificationRequired=True),
                        status(message=text, error="captcha passed"),
                        status(message=text + " / forbidden"), status(message=[text]),
                        {"type": "heartbeat", "message": text},
                        {"type": "workerInfo", "data": {"reason": text}},
                        {"type": "tiktok.disconnect", "message": text, "code": 1000}):
                with self.subTest(msg=msg), self.assertRaises(E.EulerUngeprueft):
                    E._kontrollstatus({"messages": [msg]})

    def test_raumtext_listen_ohne_entwarnung(self):
        for name in ("statusText", "detail", "message", "reason", "state"):
            for text in (*ENTWARNUNGEN, "captcha passed", "4030004", "403", 403, "Please verify your account"):
                for liste in ([text], ["ok"] * 300 + [[text]], [{"message": text}], {"detail": [text]}):
                    for msg in (status(**{name: liste}), dict(status(), **{name: liste})):
                        with self.subTest(feld=name, text=text), self.assertRaisesRegex(
                                E.EulerUngeprueft, "ablehnungshinweis"):
                            E._kontrollstatus({"messages": [T.msg(), msg]})
        E._kontrollstatus({"messages": [status(detail=["ok", "ready"], statusText=["connected"])]})

    def test_wartung_exakte_normaltexte_nur_als_statustext(self):
        for typ in ("heartbeat", "workerInfo"):
            for text in ("Connected successfully", "no errors"):
                for msg in ({"type": typ, "statusText": text},
                            {"type": typ, "data": {"schemaVersion": "v3", "statusText": text}}):
                    E._kontrollstatus(msg)
                    E._kontrollstatus({"messages": [msg]})
                for feld in ({"statusText": text.upper()}, {"statusText": text + " "},
                             {"statusText": text + " but error"}, {"statusText": [text]},
                             {"state": text}, {"status": text}, {"error": text},
                             {"statusText": text, "code": 403}, {"statusText": text, "error": "failed"}):
                    with self.subTest(typ=typ, feld=feld), self.assertRaises(E.EulerUngeprueft):
                        E._kontrollstatus({"type": typ, "data": feld})

    def test_keine_entwarnung_bei_fehlern_codes_und_listen(self):
        for text in (*ENTWARNUNGEN, "captcha passed", "not forbidden"):
            for name in ("error", "errorMessage", "errorCode", "code", "status",
                         "status_code", "statusCode", "httpStatus"):
                for wert in (text, [text], [0, text]):
                    for typ in ("WebcastGiftMessage", "WebcastChatMessage", "roomInfo",
                                "room.status", "heartbeat", "workerInfo", "room.error"):
                        msg = {"type": typ, name: wert, "data": {"state": "connected"}}
                        with self.subTest(msg=msg), self.assertRaises(E.EulerUngeprueft):
                            E._kontrollstatus({"messages": [T.msg(), msg]})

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
