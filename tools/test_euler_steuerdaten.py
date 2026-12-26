"""Reine Empfaengerpruefung mit kuenstlichen Euler-Buendeln."""
import unittest
from unittest.mock import patch

import zoe_euler as e
from test_zoe_euler import NOW, LIST, context, msg


class Steuerdaten(unittest.TestCase):
    def test_rauminfo_vergleich_ohne_rohdaten_oder_freigabe(self):
        for info, erwartet, empfangen in ((None, None, None), ("123", False, True), ("456", True, False)):
            room = context()
            room.base["room_id"] = "456"
            room.connected = NOW
            messages = [dict(type="roomInfo", data=dict(roomInfo=dict(id=info))),
                        msg(kind="LinkMicBattle", common=dict(roomId="123"))]
            zeit = e._Lesezeit(room)
            with self.assertRaisesRegex(RuntimeError, "^wrong_room$"), zeit:
                room.convert(dict(messages=messages), LIST, NOW, realtime=True)
            self.assertIsNone(zeit.info_id)
            daten = room.lesestatistik
            self.assertIs(daten["info_soll"], erwartet)
            self.assertIs(daten["info_ist"], empfangen)
            self.assertEqual((daten["gruppe"], daten["stellen"], daten["belege"]), ("Battle", 3, 0))
            self.assertNotIn("LinkMicBattle", str(daten))
            self.assertNotIn("abweichung_quelle", room.stats)

    def test_raumabweichung_nur_klasse_und_weiterhin_abbruch(self):
        soll = "7000000000000000001"
        for quelle in ("status", "webcast"):
            for wert, art in ((int(soll), "zahl_exakt"), (int(soll)-1, "zahl_rundungsbild"),
                              (str(int(soll)-1), "text_rundungsbild"), (True, "format"),
                              ("fremd", "format"), (123, "zahl_anders"), ("123", "text_anders")):
                room = context()
                room.base["room_id"] = soll
                room.connected = NOW
                nachricht = (dict(type="room.status", data=dict(state="connected", roomId=wert))
                             if quelle == "status" else msg(common=dict(roomId=wert)))
                with self.subTest(quelle=quelle, art=art), self.assertRaisesRegex(RuntimeError, "^wrong_room$"):
                    with e._Lesezeit(room):
                        room.convert(dict(messages=[nachricht]), LIST, NOW, realtime=True)
                self.assertEqual(room.lesestatistik["abweichung_quelle"], quelle)
                self.assertEqual(room.lesestatistik["abweichung_art"], art)
                self.assertEqual(room.lesestatistik["belege"], 0)
                self.assertNotIn(soll, str(room.lesestatistik))

    def test_raumdiagnose_fehler_und_replay_aendern_keinen_abbruch(self):
        for echtzeit in (False, True):
            room = context()
            room.connected = NOW
            with patch.object(e, "_raumabweichung", side_effect=ValueError()) as diagnose:
                with self.assertRaisesRegex(RuntimeError, "^wrong_room$"), e._Lesezeit(room):
                    room.convert(dict(messages=[msg(common=dict(roomId=None))]), LIST, NOW, realtime=echtzeit)
                self.assertEqual(diagnose.call_count, int(echtzeit))
            self.assertNotIn("abweichung_quelle", room.lesestatistik)
            self.assertNotIn("abweichung_art", room.lesestatistik)

    def test_wartung_messwerte_und_steuerlisten_getrennt(self):
        for typ in ("heartbeat", "workerInfo"):
            def signal(**d):
                return dict(type=typ, data=dict(schemaVersion="v3", **d))
            for value, grund in ((401, "ablehnungshinweis"), ("authentication failed", "ablehnungshinweis"),
                                 (4555, "anbieter_fehler")):
                for d in (dict(transport=dict(status=value)), dict(extension=[dict(network=dict(status=value))]),
                          dict(status=dict(connection=[value])), dict(status=dict(extra=[[value]])),
                          dict(status=dict(metrics=[dict(status=value)]))):
                    # out63 Punkt 4: eine Zahl zaehlt nur direkt unter einem Statusschluessel; unter connection/extra
                    # ist 401 kein Ablehnungscode, sondern ein unklarer Listeneintrag
                    liste = isinstance(d.get("status"), dict) and ("connection" in d["status"] or "extra" in d["status"])
                    erwartet = "anbieter_fehler" if value == 401 and liste else grund
                    with self.subTest(d=d), self.assertRaisesRegex(e.EulerUngeprueft, erwartet):
                        e._kontrollstatus(signal(**d))
            e._kontrollstatus(signal(status=dict(metrics=list(range(600)), connected=True),
                                     **{"count"+str(n):403 for n in range(500)}))
            e._kontrollstatus(signal(timestamps=[401]*500, values=[403]*300, viewerCount=429))
            e._kontrollstatus(signal(status=["ok"]*257))
            e._kontrollstatus(signal(workers=[dict(status="ok") for _ in range(500)]))
            e._kontrollstatus(signal(status=dict(connection=[True], values=[1, 2, 3])))
            with self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
                e._kontrollstatus(signal(status=["ok"]*500+[401]))
            with self.assertRaisesRegex(e.EulerUngeprueft, "anbieter_fehler"):
                e._kontrollstatus(signal(workers=[dict(status="ok")]*500+[dict(status=4555)]))
            # out63 Punkt 4: 401 unter extra ist kein Ablehnungscode (unklar); der Satz der Liste haelt weiter
            for value, grund in ((401,"anbieter_fehler"),("authentication failed","ablehnungshinweis"),
                                 (4555,"anbieter_fehler")):
                with self.subTest(value=value), self.assertRaisesRegex(e.EulerUngeprueft, grund):
                    e._kontrollstatus(signal(status=dict(data=dict(extra=[True, value]))))

    def test_strukturierte_steuerdaten_mit_zwischenknoten(self):
        for typ in ("heartbeat", "workerInfo"):
            def signal(**d):
                return dict(type=typ, data=dict(schemaVersion="v3", **d))
            for d in (dict(status=dict(connection=dict(code=401))),
                      dict(status=[dict(peer=dict(connection=[dict(message="authentication failed")]))]),
                      dict(status=dict(connection=dict(data=dict(status=429))))):
                with self.subTest(d=d), self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
                    e._kontrollstatus(signal(**d))
            for d in (dict(status=dict(connection=dict(status=4555))),
                      dict(status=[dict(peer=dict(code=4555))]), dict(message="No errors detected, server error"),
                      dict(message="10 errors"), dict(statusText="unexpected_condition")):
                with self.subTest(d=d), self.assertRaisesRegex(e.EulerUngeprueft, "anbieter_fehler"):
                    e._kontrollstatus(signal(**d))
            for m in ("No errors detected", "0 errors", "Errors: 0", "no errors.", "No failures"):
                e._kontrollstatus(signal(message=m, status=[dict(connected=True, viewerCount=403)]))

    def test_wartungsstatus_unbekannte_codes_und_strukturierte_normaldaten(self):
        for typ in ("heartbeat", "workerInfo"):
            def signal(**d):
                return dict(type=typ, data=dict(schemaVersion="v3", **d))
            for d in (dict(status=4555), dict(status="unexpected_failure"), dict(status=dict(code=4555)),
                      dict(data=dict(statusCode=4006)), dict(message=dict(error=dict(code=3)))):
                with self.subTest(typ=typ, d=d), self.assertRaisesRegex(e.EulerUngeprueft, "anbieter_fehler"):
                    e._kontrollstatus(signal(**d))
            for d in (dict(status=dict(connected=True)), dict(message=dict(status="OK", viewers=403)),
                      dict(status="200"), dict(message="no errors"), dict(timestamp=1234567890123)):
                e._kontrollstatus(signal(**d))
            with self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
                e._kontrollstatus(signal(status=dict(connected=True, message=dict(code=429))))
        e._kontrollstatus(dict(type="heartbeat", data=dict(data="ping")))

    def test_defekte_messuhr_laesst_geschenke_und_stopp_unveraendert(self):
        for werte in ([OSError()], [1, OSError()], [1, 2, OSError()]):
            room = context()
            room.connected = NOW
            stopp = e.EulerUngeprueft("ablehnungshinweis")
            with self.subTest(werte=werte), patch.object(e.time, "monotonic_ns", side_effect=werte):
                with self.assertRaises(e.EulerUngeprueft) as err:
                    with e._Lesezeit(room):
                        self.assertEqual(len(room.convert(dict(messages=[msg()]), LIST, NOW, realtime=True)["events"]), 1)
                        raise stopp
                self.assertIs(err.exception, stopp)
                self.assertTrue(room.lesezeit_fehlt)
                self.assertIsNone(room.lesezeit)
                self.assertIsNone(room.lesestatistik)

    def test_wartung_steuerdaten_auch_als_einzelmeldung(self):
        for typ in ("heartbeat", "workerInfo"):
            for d in (dict(message="too many requests"), dict(schemaVersion="v3", data=dict(status=403)),
                      dict(data=dict(reason="verification needed")), dict(data=dict(code=4030004))):
                msg = dict(type=typ, data=d)
                for frame in (msg, dict(messages=[msg])):
                    with self.subTest(frame=frame), self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
                        e._kontrollstatus(frame)
            # TEXTREGEL-B: sonstiger Fehlertext und ein Code ausserhalb der Codefelder sind unklar
            for d in (dict(message="authentication error"), dict(data=429)):
                msg = dict(type=typ, data=d)
                for frame in (msg, dict(messages=[msg])):
                    with self.subTest(frame=frame), self.assertRaisesRegex(e.EulerUngeprueft, "anbieter_fehler"):
                        e._kontrollstatus(frame)
        e._kontrollstatus(dict(type="heartbeat", data=NOW))
        e._kontrollstatus(dict(type="workerInfo", data=dict(schemaVersion="v3")))

    def test_statusfehler_neben_raumende(self):
        for d in (dict(status="unexpected_failure"), dict(code=4555), dict(data=dict(statusCode=4555))):
            signal = dict(type="room.status", data=dict(state="ended", **d))
            with self.subTest(d=d), self.assertRaisesRegex(e.EulerUngeprueft, "anbieter_fehler"):
                e._kontrollstatus(dict(messages=[signal]))
        for m in ("verification needed", "verificationNeeded", "VERIFICATION_REQUIRED", "verification is required"):
            with self.subTest(m=m), self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
                e._kontrollstatus(dict(messages=[dict(type="room.status", data=dict(state="ended", message=m))]))
        # TEXTREGEL-B: keine Wortnaehe mehr, sonstiger Text neben "verification" ist unklar
        with self.assertRaisesRegex(e.EulerUngeprueft, "anbieter_fehler"):
            e._kontrollstatus(dict(messages=[dict(type="room.status",
                                                  data=dict(state="ended", message="verification error"))]))

    def test_harmloser_begleittext_braucht_endebeleg(self):
        def meldung(**d):
            return dict(messages=[dict(type="tiktok.disconnect", data=d)])
        e._kontrollstatus(meldung(code=1000, message="normal closure"))
        e._kontrollstatus(meldung(reason="Normal Closure", state="closed"))
        with self.assertRaisesRegex(e.EulerUngeprueft, "anbieter_fehler"):
            e._kontrollstatus(meldung(message="normal closure"))
        with self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
            e._kontrollstatus(meldung(code=1000, message="normal closure", reason="verification needed"))

    def test_lesezeit_vor_watchlistfilter_bis_zum_abbruch(self):
        room = context()
        room.connected = NOW
        person = msg(1, "Member", action=1)
        person["data"]["user"]["secUid"] = "X" * 40
        with patch.object(e.time, "monotonic_ns", side_effect=[n * 1_000_000 for n in (1000, 1100, 2500, 3000)]):
            with self.assertRaisesRegex(RuntimeError, "room_stopped"), e._Lesezeit(room):
                rows = room.convert(dict(messages=[person, msg(2)]), LIST, NOW, realtime=True)
                self.assertEqual(len(rows["events"]), 1)
                room.convert(dict(messages=[dict(type="room.status", data=dict(state="ended"))]), LIST, NOW)
        self.assertEqual(room.lesestatistik, dict(start_utc_ms=NOW, lesen_ms=2000, erstbeleg_ms=100,
                                               letzter_beleg_ms=1500, belege=2, mitglied=1, geschenk=1))
        self.assertIsNone(room.lesezeit)

    def test_leerer_socket_und_replay_ohne_beleg(self):
        room = context()
        room.connected = NOW
        with e._Lesezeit(room):
            room.convert(dict(messages=[msg()]), LIST, NOW, realtime=False)
        self.assertIsNone(room.lesestatistik["erstbeleg_ms"])
        self.assertIsNone(room.lesestatistik["letzter_beleg_ms"])
        self.assertEqual(room.lesestatistik["belege"], 0)

    def test_authfehler_trotz_raumende(self):
        for state in ("ended", "connected"):
            for text in ("captcha", "verification required", "logout", "AUTHENTICATION_FAILED", "authenticationRequired",
                         "4030004"):
                signal = dict(type="room.status", data=dict(state=state, message=text))
                with self.subTest(state=state, text=text), self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
                    e._kontrollstatus(dict(messages=[signal]))
            # TEXTREGEL-B: sonstiger Fehlertext neben dem Raumende ist unklar (gemeldet, kein Dauerhalt)
            for text in ("authentication error", "AUTHORIZATION_ERROR", "authenticationError", "auth error"):
                signal = dict(type="room.status", data=dict(state=state, message=text))
                with self.subTest(state=state, text=text), self.assertRaisesRegex(e.EulerUngeprueft, "anbieter_fehler"):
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
        for paket in (dict(messages=[[]]), dict(messages=[None]), dict(messages={})):
            with self.subTest(paket=paket), self.assertRaisesRegex(e.EulerUngeprueft, "invalid_status"):
                e._kontrollstatus(paket)
        # out51 Punkt 1: ein Sperrcode in einer Statusliste ist zuerst eine Ablehnung, dann erst eine falsche Huelle
        with self.assertRaisesRegex(e.EulerUngeprueft, "ablehnungshinweis"):
            e._kontrollstatus(dict(messages=[dict(type="room.status", data=dict(state="ended", status=[403]))]))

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
