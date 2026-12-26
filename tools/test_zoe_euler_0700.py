"""EULER-RAUMGRENZE-0657, Gesamtfrist 60 s und produktiver Einzellaeufer euler_einmal (Auftrag 06:58).
Offline, kein Netz (connect ist ersetzt), keine Schluessel. Aufruf: python -m pytest -q test_zoe_euler_0700.py"""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, MagicMock

import zoe_euler as e


e._euler_einmal_orig = e.euler_einmal


def _mit_ablage(*a, **k):
    """Pruefer-A P2 (759afdf): euler_einmal verlangt jetzt eine Ablage; die Bestandstests nutzen eine Test-Ablage."""
    k.setdefault("enqueue", lambda _: True)
    return e._euler_einmal_orig(*a, **k)

from test_zoe_euler import NOW, ROOM, HOST, HOST_ID, LIST, msg, context
from test_zoe_euler_0637 import Abgelehnt, Geschlossen


def chat(room_id, i=50):
    return dict(type="WebcastChatMessage", data=dict(common=dict(roomId=room_id, msgId=str(i), createTime=str(NOW))))


class TestRaumgrenze0657(unittest.TestCase):
    def test_fremder_raum_in_nicht_ausgewerteter_nachricht_stoppt(self):
        fremd = "9007199254740990000"
        for market in ("DE", "FR"):
            for andere in (chat(fremd), msg(2, "Like", total="3", common=dict(roomId=fremd, msgId="2", createTime=str(NOW)))):
                for bundle in ([msg(groupId="1"), andere], [andere, msg(groupId="1")]):   # beide Reihenfolgen
                    r = context(market)
                    with self.assertRaises(RuntimeError, msg=(market, andere["type"])):
                        r.convert(dict(messages=bundle), LIST, NOW)
                    self.assertEqual(r.seen, set())                                    # nichts gemerkt
                    # danach ein gueltiges Buendel: genau einmal gezaehlt
                    self.assertEqual(len(r.convert(dict(messages=[msg(groupId="1")]), LIST, NOW)["events"]), 1)
                    self.assertEqual(r.convert(dict(messages=[msg(3, groupId="1")]), LIST, NOW)["events"], [])

    def test_chat_im_eigenen_raum_ist_kein_beleg(self):
        r = context()
        r.convert(dict(messages=[chat(ROOM)]), LIST, NOW)
        self.assertEqual((r.stats["raumbeleg"], r.stats["ignored"]), (0, 1))
        r.convert(dict(messages=[chat(None)]), LIST, NOW)   # ohne roomId: kein Widerspruch, kein Beleg
        self.assertEqual(r.stats["raumbeleg"], 0)


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
class TestGesamtfrist(unittest.TestCase):
    def test_frist_inklusive_aufbau(self, clock, connect):
        t = [100.0]
        def mono():
            t[0] += 0.5
            return t[0]
        ws = MagicMock()
        ws.recv.side_effect = lambda timeout: (_ for _ in ()).throw(TimeoutError())
        connect.return_value.__enter__.return_value = ws
        with tempfile.TemporaryDirectory() as tmp, patch("zoe_euler.time.monotonic", side_effect=mono):
            start = t[0]
            e.probe(context(), "test", "testschluessel", control_dir=tmp, approved=lambda *_: True,
                    reserve_once=MagicMock(return_value=True), watchlist=lambda: LIST)
            dauer = t[0] - start
        self.assertLessEqual(dauer, 60)                                    # Gesamtfrist inkl. Aufbau
        self.assertLessEqual(connect.call_args.kwargs["open_timeout"], 8)
        self.assertEqual(connect.call_args.kwargs["close_timeout"], 2)
        for call in ws.recv.call_args_list:
            self.assertLessEqual(call.kwargs["timeout"], 1)

    def test_ungueltige_frist(self, clock, connect):
        for frist in (0, 4, 61, "60", None, True):
            with tempfile.TemporaryDirectory() as tmp, self.assertRaises(ValueError):
                e.probe(context(), "test", "testschluessel", control_dir=tmp, approved=lambda *_: True,
                        reserve_once=MagicMock(return_value=True), watchlist=lambda: LIST, frist_s=frist)
        # mit Ablage: Mindestfrist (Reserve + Aufbau + Lesen + Abbau), Befund 1e54064
        for frist in (5, 15, e.MIN_FRIST_MIT_ABLAGE_S - 1):
            with tempfile.TemporaryDirectory() as tmp, self.assertRaises(ValueError):
                e.probe(context(), "test", "testschluessel", control_dir=tmp, approved=lambda *_: True,
                        reserve_once=MagicMock(return_value=True), watchlist=lambda: LIST, frist_s=frist,
                        enqueue=lambda _: True)
        connect.assert_not_called()


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
class TestEinzellaeufer(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.euler = Path(self.tmp.name) / "zoe_euler"
        self.alt = Path(self.tmp.name) / "raster"
        self.euler.mkdir()
        self.alt.mkdir()
        (self.alt / "GESPERRT.txt").write_text("alter Leser gesperrt")          # Altleser-Sperre
        e.VersuchsBuch(self.euler / "versuche.json").anlegen()

    def tearDown(self):
        self.tmp.cleanup()

    def lauf(self, **kw):
        kw.setdefault("kontingent", lambda: True)
        return _mit_ablage(context(), "test", "testschluessel", control_dir=str(self.euler),
                              approved=lambda *_: True, watchlist=lambda: LIST, **kw)

    def test_altleser_sperre_unberuehrt_und_verbunden(self, clock, connect):
        ws = MagicMock()
        ws.recv.side_effect = [json.dumps(dict(messages=[msg()])), Geschlossen(1000)]
        connect.return_value.__enter__.return_value = ws
        out = self.lauf()
        self.assertEqual(out["zustand"], "verbunden")
        self.assertEqual((self.alt / "GESPERRT.txt").read_text(), "alter Leser gesperrt")   # unveraendert
        self.assertFalse((self.euler / "GESPERRT.txt").exists())
        self.assertFalse((self.euler / "instanz.lock").exists())
        self.assertNotIn("testschluessel", json.dumps(out))
        # zweiter Lauf fuer denselben Raum: kein Versuch (Versuchsbuch)
        out = self.lauf()
        self.assertEqual(out["zustand"], "euler_ungeprueft")
        self.assertEqual(connect.call_count, 1)

    def test_ablehnung_sofortiger_halt(self, clock, connect):
        connect.side_effect = Abgelehnt(403)
        out = self.lauf()
        self.assertEqual((out["zustand"], out["grund"]), ("euler_abgelehnt", "source_stop_403"))
        self.assertTrue((self.euler / "GESPERRT.txt").exists())
        self.assertTrue((self.euler / "versuche.json.halt").exists())
        # neuer Raum: lokale Euler-Sperre greift, Euler wird nicht kontaktiert
        r2 = e.Room("DE", "9007199254740993999", HOST, e.iso(NOW - 10000), host_id=HOST_ID, host_sec_uid=HOST)
        out = _mit_ablage(r2, "test", "testschluessel", control_dir=str(self.euler), approved=lambda *_: True,
                             watchlist=lambda: LIST, kontingent=lambda: True)
        self.assertEqual(out["zustand"], "lokale_startsperre")
        self.assertEqual(connect.call_count, 1)
        self.assertEqual((self.alt / "GESPERRT.txt").read_text(), "alter Leser gesperrt")

    def test_transport_ohne_code_kein_dauerhalt(self, clock, connect):
        connect.side_effect = TimeoutError("kein Log")
        out = self.lauf()
        self.assertEqual(out["grund"], "transport_ohne_code")
        self.assertFalse((self.euler / "GESPERRT.txt").exists())
        self.assertFalse((self.euler / "versuche.json.halt").exists())
        self.assertEqual(connect.call_count, 1)

    def test_raum_status_ende(self, clock, connect):
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = [json.dumps({"messages":[{"type":"room.status","data":{"state":"ended"}}]})]
        self.assertEqual(self.lauf()["grund"], "raum_beendet")
        self.assertFalse((self.euler / "GESPERRT.txt").exists())

    def test_heartbeat_und_worker_ohne_messages(self, clock, connect):
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = [json.dumps(frame) for frame in (
            dict(type="heartbeat"), dict(type="workerInfo", data=dict(schemaVersion="v3")),
            dict(type="heartbeat", data="ping"), dict(type="heartbeat", data="PONG"),
            dict(type="heartbeat", data=dict(message="ping", status=200)),
            dict(messages=[dict(data={})]), dict(messages=[dict(type="room.status", data=dict(state="ended"))]),
        )]
        self.assertEqual(self.lauf()["grund"], "raum_beendet")
        self.assertEqual(ws.recv.call_count, 7)
        self.assertFalse((self.euler / "GESPERRT.txt").exists())

    def test_lesezeit_auch_bei_normalem_socketende(self, clock, connect):
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = [json.dumps(dict(messages=[msg()])), Geschlossen(1000)]
        room = context()
        out = _mit_ablage(room, "test", "testschluessel", control_dir=str(self.euler),
                           approved=lambda *_: True, watchlist=lambda: LIST, kontingent=lambda: True)
        self.assertEqual(out["zustand"], "verbunden")
        self.assertEqual(room.lesestatistik["geschenk"], 1)
        self.assertLessEqual(room.lesestatistik["erstbeleg_ms"], room.lesestatistik["lesen_ms"])
        self.assertNotIn("lesestatistik", out)

    def test_einzelner_worker_falsches_schema(self, clock, connect):
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = [json.dumps(dict(type="workerInfo", data=dict(schemaVersion="v1")))]
        self.assertEqual(self.lauf()["grund"], "wrong_schema")
        self.assertTrue((self.euler / "GESPERRT.txt").exists())

    def test_raumtext_ist_keine_ablehnung(self, clock, connect):
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = [json.dumps(dict(messages=[
            dict(type="roomInfo", data=dict(message="403 viewers", reason="quota")),
            dict(type="room.status", data=dict(state="ended", status=404)),
        ]))]
        self.assertEqual(self.lauf()["grund"], "raum_beendet")
        self.assertFalse((self.euler / "GESPERRT.txt").exists())

    def test_spaete_ablehnung_nach_raumende(self, clock, connect):
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = [json.dumps(dict(messages=[
            dict(type="room.status", data=dict(state="ended")),
            dict(type="room.status", data=dict(state="ended", data=dict(status=403))),
        ]))]
        self.assertEqual(self.lauf()["grund"], "ablehnungshinweis")
        self.assertTrue((self.euler / "GESPERRT.txt").exists())
        self.assertEqual(ws.recv.call_count, 1)

    def test_raum_status_ablehnung(self, clock, connect):
        ws = connect.return_value.__enter__.return_value
        # TEXTREGEL-B: ein unbekannter Zustand "blocked" ist unklar; erst ein Satz der Liste haelt dauerhaft
        ws.recv.side_effect = [json.dumps({"messages":[{"type":"room.status","data":{"state":"blocked"}}]})]
        self.assertEqual(self.lauf()["grund"], "anbieter_fehler")
        self.assertFalse((self.euler / "GESPERRT.txt").exists())

    def test_raum_status_satzliste_haelt(self, clock, connect):
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = [json.dumps({"messages":[{"type":"room.status",
                                                        "data":{"state":"ended", "message":"device blocked"}}]})]
        self.assertEqual(self.lauf()["grund"], "ablehnungshinweis")
        self.assertTrue((self.euler / "GESPERRT.txt").exists())

    def test_timeout_mit_ablehnung(self, clock, connect):
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = TimeoutError("HTTP 403 Forbidden")
        self.assertEqual(self.lauf()["grund"], "ablehnungshinweis")
        self.assertEqual(ws.recv.call_count, 1)

    def test_frame_ablehnung(self, clock, connect):
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = [json.dumps({"messages":[{"type":"error","data":{"status":403}}]})]
        self.assertEqual(self.lauf()["grund"], "ablehnungshinweis")
        self.assertFalse(e.einzelraum_fehler(dict(zustand="euler_ungeprueft", grund="kein_raumbeleg",
                                                raumbeleg=False, ende=dict(code=403))))

    def test_statusfelder(self, clock, connect):
        ende = dict(type="room.status", data=dict(state="ended", viewerCount=403))
        e._kontrollstatus(dict(messages=[ende]))
        for frame in (dict(status=403), dict(messages=[dict(ende, status=403)]),
                      dict(messages=[ende,dict(type="error", status=403)]),
                      dict(messages=[dict(type="room.status", data=dict(state="internal_error"))])):
            with self.assertRaises(e.EulerUngeprueft):
                e._kontrollstatus(frame)

    def test_transport_mit_status_im_text_bleibt_halt(self, clock, connect):
        exc = ConnectionError("Beispiel")
        exc.__cause__ = TimeoutError("HTTP 403 Forbidden")
        connect.side_effect = exc
        out = self.lauf()
        self.assertEqual(out["grund"], "ablehnungshinweis")
        self.assertTrue((self.euler / "GESPERRT.txt").exists())
        self.assertTrue((self.euler / "versuche.json.halt").exists())
        self.assertEqual(connect.call_count, 1)

    def test_ablehnung_reason_und_sent(self, clock, connect):
        for text in ("authentication failed", "access denied", "too many requests"):
            self.assertTrue(e._ablehnung_in_kette(ConnectionError(text)))
        for text in ("access refused", "received 4403"):          # TEXTREGEL-B: kein Listensatz, Code nur als Feld
            self.assertFalse(e._ablehnung_in_kette(ConnectionError(text)), text)
        self.assertFalse(e._ablehnung_in_kette(ConnectionError("wss://example.test/?uniqueId=403 timed out")))
        from types import SimpleNamespace
        exc = ConnectionError("test")
        exc.sent = SimpleNamespace(code=4403)
        self.assertTrue(e._ablehnung_in_kette(exc))
        exc.sent = SimpleNamespace(code=1000, reason="rate limit")
        self.assertFalse(e._ablehnung_in_kette(exc))
        exc.sent = SimpleNamespace(code=1000, reason="rate limit exceeded")
        self.assertTrue(e._ablehnung_in_kette(exc))

    def test_ohne_beleg_kein_dauerhalt_eigene_sperre_bleibt(self, clock, connect):
        ws = MagicMock()
        ws.recv.side_effect = [Geschlossen(4404)]
        connect.return_value.__enter__.return_value = ws
        out = self.lauf()
        self.assertEqual((out["zustand"], out["ende"]), ("euler_ungeprueft", "normal_4404"))
        self.assertFalse((self.euler / "GESPERRT.txt").exists())
        self.assertFalse((self.euler / "versuche.json.halt").exists())
        (self.euler / "GESPERRT.txt").write_text("Manuell")
        # vorhandene Euler-Sperre: lokale Startsperre, kein Euler-Fehler, keine weitere Sperrdatei-Aenderung
        inhalt = (self.euler / "GESPERRT.txt").read_text()
        out = self.lauf()
        self.assertEqual(out["zustand"], "lokale_startsperre")
        self.assertEqual((self.euler / "GESPERRT.txt").read_text(), inhalt)

    def test_eine_instanz_und_kontingent(self, clock, connect):
        (self.euler / "instanz.lock").write_text("")
        with self.assertRaises(e.EulerNichtVersucht):
            self.lauf()
        (self.euler / "instanz.lock").unlink()
        out = self.lauf(kontingent=lambda: False)
        self.assertEqual((out["zustand"], out["grund"]), ("euler_ungeprueft", "kontingent"))
        # Codex-P2: Kontingentfehler haelt ebenfalls an (eigene Sperre + Buch-Halt)
        self.assertTrue((self.euler / "GESPERRT.txt").exists())
        self.assertTrue((self.euler / "versuche.json.halt").exists())
        for k in (lambda: (_ for _ in ()).throw(RuntimeError("x")), lambda: 1):
            out = self.lauf(kontingent=k)
            self.assertEqual(out["zustand"], "lokale_startsperre")   # vorhandene Euler-Sperre greift zuerst
        connect.assert_not_called()
        self.assertFalse((self.euler / "instanz.lock").exists())

    def test_kein_geheimnis_in_grund(self, clock, connect):
        geheim = "abcdef_geheimer_schluessel_123"
        def wl():
            raise RuntimeError(geheim)
        out = _mit_ablage(context(), "test", "testschluessel", control_dir=str(self.euler),
                             approved=lambda *_: True, watchlist=wl, kontingent=lambda: True)
        self.assertNotIn(geheim, json.dumps(out))
        self.assertEqual(out["grund"], "RuntimeError")

    def test_frist_ohne_mindest_recv(self, clock, connect):
        # Codex-P2: ist die Frist nach guard() aufgebraucht, kein weiteres recv
        t = [0.0]
        def mono():
            t[0] += 30
            return t[0]
        ws = MagicMock()
        ws.recv.side_effect = TimeoutError()
        connect.return_value.__enter__.return_value = ws
        with patch("zoe_euler.time.monotonic", side_effect=mono):
            self.lauf()
        for call in ws.recv.call_args_list:
            self.assertGreater(call.kwargs["timeout"], 0)
            self.assertLessEqual(call.kwargs["timeout"], 1)

    def test_kontrollordner_pflicht(self, clock, connect):
        for bad in ("relativ", str(Path(self.tmp.name) / "fehlt")):
            # d65b94d-Befund: statt Ausnahme jetzt feste Rueckgabe mit Sperrart (fail-closed, kein Rueckweg)
            out = _mit_ablage(context(), "test", "testschluessel", control_dir=bad, approved=lambda *_: True,
                              watchlist=lambda: LIST, kontingent=lambda: True)
            self.assertEqual(out, {"zustand": "lokale_startsperre", "grund": "kontrollordner", "sperre": "euler_halt"})
        connect.assert_not_called()


class TestPrueferNachtrag(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.euler = Path(self.tmp.name) / "zoe_euler"
        self.euler.mkdir()
        e.VersuchsBuch(self.euler / "versuche.json").anlegen()

    def tearDown(self):
        self.tmp.cleanup()

    @patch("websockets.sync.client.connect")
    @patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
    def test_kein_kontingentabruf_bei_sperre_oder_halt(self, clock, connect):
        k = MagicMock(return_value=True)
        # fehlende Freigabe: kein Kontingentabruf
        out = _mit_ablage(context(), "test", "testschluessel", control_dir=str(self.euler),
                             approved=lambda *_: False, watchlist=lambda: LIST, kontingent=k)
        self.assertEqual(out["zustand"], "lokale_startsperre")
        # Halt im Buch: kein Kontingentabruf
        (self.euler / "versuche.json.halt").write_text("x")
        out = _mit_ablage(context(), "test", "testschluessel", control_dir=str(self.euler),
                             approved=lambda *_: True, watchlist=lambda: LIST, kontingent=k)
        self.assertEqual(out["zustand"], "lokale_startsperre")
        # Codex-P2: Halt nur in versuche.json (ohne .halt) oder unlesbares Buch -> ebenfalls kein Kontingentabruf
        (self.euler / "versuche.json.halt").unlink()
        (self.euler / "versuche.json").write_text(json.dumps({"rooms": [], "pruefung_noetig": True}))
        for inhalt in (None, "{kaputt"):
            if inhalt:
                (self.euler / "versuche.json").write_text(inhalt)
            out = _mit_ablage(context(), "test", "testschluessel", control_dir=str(self.euler),
                                 approved=lambda *_: True, watchlist=lambda: LIST, kontingent=k)
            self.assertEqual(out["zustand"], "lokale_startsperre")
        k.assert_not_called()
        connect.assert_not_called()

    def test_kontingent_pflicht(self):
        with self.assertRaises(TypeError):
            _mit_ablage(context(), "test", "testschluessel", control_dir=str(self.euler),
                           approved=lambda *_: True, watchlist=lambda: LIST)

    @patch("websockets.sync.client.connect")
    @patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
    def test_halt_auch_wenn_sperrdatei_scheitert(self, clock, connect):
        connect.side_effect = Abgelehnt(403)
        with patch("builtins.open", side_effect=PermissionError("acl")):
            out = _mit_ablage(context(), "test", "testschluessel", control_dir=str(self.euler),
                                 approved=lambda *_: True, watchlist=lambda: LIST, kontingent=lambda: True)
        self.assertEqual(out["zustand"], "euler_abgelehnt")
        self.assertTrue((self.euler / "versuche.json.halt").exists() or
                        json.loads((self.euler / "versuche.json").read_text())["pruefung_noetig"])


if __name__ == "__main__":
    unittest.main()
