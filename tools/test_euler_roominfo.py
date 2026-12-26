"""ENTWURF roomInfo-Feldtypen (QUELLEN-1648 Punkt 3). Nur Pfad und Datentyp aus fester Liste, keine Werte,
keine Rohdaten, keine Zusatzverbindung; roomInfo bleibt kein Raumbeleg. Offline (connect ersetzt), Temp-Ordner."""
import json
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

HIER = Path(__file__).resolve().parent
sys.path.insert(0, str(HIER))
import zoe_euler as e  # noqa: E402
from test_zoe_euler import NOW, ROOM, LIST, msg, context  # noqa: E402
import test_zoe_euler_0637 as T0637  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import euler_aufrufer as A  # noqa: E402

GEHEIM = ("6900000000000000123", "QQQQQQQQQQQQQQQQQQQQQQQQ", "geheimer_name", "1700000000123")
INFO = {"id": "7000000000000000001", "owner": {"id": GEHEIM[0], "sec_uid": GEHEIM[1], "display_id": GEHEIM[2],
                                              "nickname": "frei", "extra": {"x": 1}},
        "create_time": int(GEHEIM[3]), "status": 2, "title": "frei", "unbekannt": "frei"}


class Typen(unittest.TestCase):
    def test_nur_pfad_und_typ_keine_werte(self):
        out = e.roominfo_typen(INFO)
        self.assertEqual(out, {"_form": "objekt", "id": "str", "owner": "dict", "owner.id": "str",
                               "owner.sec_uid": "str", "owner.display_id": "str", "create_time": "int",
                               "status": "int"})
        text = json.dumps(out)
        for g in GEHEIM + ("frei", "nickname", "title", "unbekannt", "extra"):
            self.assertNotIn(g, text)

    def test_json_text_und_verschachtelt(self):
        out = e.roominfo_typen(json.dumps({"data": {"room_info": {"id": 5, "start_time": 1.5},
                                                    "user": {"numeric_uid": None, "sec_uid": True}}}))
        self.assertEqual(out["_form"], "json_text")
        self.assertEqual({k: v for k, v in out.items() if k != "_form"},
                         {"data.room_info.id": "int", "data.room_info.start_time": "float", "data.user": "dict",
                          "data.user.numeric_uid": "null", "data.user.sec_uid": "bool"})
        out = e.roominfo_typen({"user": {"numeric_uid": None, "sec_uid": True, "unique_id": []}})
        self.assertEqual(out, {"_form": "objekt", "user": "dict", "user.numeric_uid": "null",
                               "user.sec_uid": "bool", "user.unique_id": "list"})

    def test_formen_und_nie_ausnahme(self):
        self.assertEqual(e.roominfo_typen("x" * (e.ROOMINFO_MAX_BYTES + 1)), {"_form": "zu_gross"})
        mehrbyte = json.dumps({"t": "\u00e4" * (e.ROOMINFO_MAX_BYTES // 2)}, ensure_ascii=False)
        self.assertLess(len(mehrbyte), e.ROOMINFO_MAX_BYTES + 20)
        with patch.object(e.json, "loads", side_effect=AssertionError("nicht parsen")):
            self.assertEqual(e.roominfo_typen(mehrbyte), {"_form": "zu_gross"})       # Bytes, nicht Zeichen
        self.assertEqual(e.roominfo_typen("{kaputt"), {"_form": "unlesbar"})
        self.assertEqual(e.roominfo_typen("[1]"), {"_form": "json_text_kein_objekt"})
        self.assertEqual(e.roominfo_typen(None), {"_form": "objekt_kein_objekt"})
        self.assertEqual(e.roominfo_typen([1]), {"_form": "objekt_kein_objekt"})
        tief = "[" * 100000 + "]" * 100000
        self.assertIn(e.roominfo_typen(tief)["_form"], ("unlesbar", "zu_gross"))

    def test_weitere_strukturen(self):
        out = e.roominfo_typen({"liveRoom": {"startTime": 1, "status": 2}, "user": {"roomId": "1", "secUid": "x"},
                                "data": {"room": {"id": "5"}, "liveRoom": {"startTime": 2}}})
        for k, v in (("liveRoom.startTime", "int"), ("liveRoom.status", "int"), ("user.roomId", "str"),
                     ("user.secUid", "str"), ("data.room.id", "str"), ("data.liveRoom.startTime", "int")):
            self.assertEqual(out.get(k), v, k)

    def test_pfadliste_fest_und_eindeutig(self):
        self.assertEqual(len(e.ROOMINFO_PFADE), len(set(e.ROOMINFO_PFADE)))
        self.assertTrue(all(isinstance(p, str) and p and " " not in p for p in e.ROOMINFO_PFADE))


class RaumVerhalten(unittest.TestCase):
    def test_erste_nachricht_zaehlt_kein_beleg_kein_ereignis(self):
        room = context()
        out = room.convert(dict(messages=[dict(type="roomInfo", data=INFO),
                                          dict(type="roomInfo", data={"status": "x"})]), LIST, NOW)
        self.assertEqual((out["events"], out["metrics"]), ([], []))
        self.assertEqual(room.roominfo_typen["status"], "int")             # erste Nachricht gilt
        self.assertEqual((room.stats["roominfo"], room.stats.get("raumbeleg", 0)), (2, 0))

    def test_ohne_roominfo_none_und_ereignisse_wie_bisher(self):
        room = context()
        out = room.convert(dict(messages=[msg()]), LIST, NOW)
        self.assertIsNone(room.roominfo_typen)
        self.assertEqual(len(out["events"]), 1)

    def test_fremde_raum_id_in_roominfo_stoppt_weiter_nicht(self):
        room = context()
        room.convert(dict(messages=[dict(type="roomInfo", data={"roomId": "456"})]), LIST, NOW)
        self.assertEqual(room.roominfo_typen, {"_form": "objekt", "roomId": "str"})


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
class Verbindung(unittest.TestCase):
    """Nur die regulaer bestehende Verbindung (connect ersetzt): kein zusaetzlicher Aufruf."""

    def lauf(self, connect, frames):
        ws = MagicMock()
        ws.recv.side_effect = [json.dumps(f) for f in frames] + [T0637.Geschlossen(1000)]
        connect.return_value.__enter__.return_value = ws
        with tempfile.TemporaryDirectory() as tmp:
            out = T0637.run(tmp, reserve=MagicMock(return_value=True))
        return out, connect.call_count

    def test_ergebnis_traegt_typen_ohne_werte(self, clock, connect):
        out, n = self.lauf(connect, [dict(messages=[dict(type="roomInfo", data=INFO), msg()])])
        self.assertEqual(n, 1)
        self.assertEqual(out["roominfo_typen"]["owner.id"], "str")
        self.assertEqual((out["zustand"], out["raumbeleg"]), ("verbunden", True))   # Beleg nur aus msg()
        for g in GEHEIM:
            self.assertNotIn(g, json.dumps(out))

    def test_ohne_roominfo_none(self, clock, connect):
        out, n = self.lauf(connect, [dict(messages=[msg()])])
        self.assertIsNone(out["roominfo_typen"])

    def test_euler_einmal_reicht_typen_weiter(self, clock, connect):
        # Pruefer P2: euler_einmal filterte das Feld heraus
        ws = MagicMock()
        ws.recv.side_effect = [json.dumps(dict(messages=[dict(type="roomInfo", data=INFO), msg()])),
                               T0637.Geschlossen(1000)]
        connect.return_value.__enter__.return_value = ws
        with tempfile.TemporaryDirectory() as tmp:
            e.VersuchsBuch(Path(tmp) / "versuche.json").anlegen()
            out = e.euler_einmal(context(), "test", "dummy", control_dir=tmp, approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
        self.assertEqual(out["roominfo_typen"]["owner.sec_uid"], "str")
        for g in GEHEIM:
            self.assertNotIn(g, json.dumps(out))

    def test_euler_einmal_ohne_roominfo_ohne_feld(self, clock, connect):
        ws = MagicMock()
        ws.recv.side_effect = [json.dumps(dict(messages=[msg()])), T0637.Geschlossen(1000)]
        connect.return_value.__enter__.return_value = ws
        with tempfile.TemporaryDirectory() as tmp:
            e.VersuchsBuch(Path(tmp) / "versuche.json").anlegen()
            out = e.euler_einmal(context(), "test", "dummy", control_dir=tmp, approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
        self.assertNotIn("roominfo_typen", out)

    def test_nur_roominfo_bleibt_ungeprueft(self, clock, connect):
        out, n = self.lauf(connect, [dict(messages=[dict(type="roomInfo", data=INFO)])])
        self.assertEqual((out["zustand"], out["raumbeleg"]), ("euler_ungeprueft", False))
        self.assertEqual(out["roominfo_typen"]["_form"], "objekt")


class Basis(unittest.TestCase):
    """Nur die Hilfen aus TA.Aufrufer, ohne dessen Tests erneut auszufuehren (Pruefer P3-5)."""
    setUp = TA.Aufrufer.setUp
    tearDown = TA.Aufrufer.tearDown
    zuteilen = TA.Aufrufer.zuteilen
    lauf = TA.Aufrufer.lauf


class Festhalten(Basis):
    PFADE = frozenset(e.ROOMINFO_PFADE)

    def datei(self):
        return json.loads((self.kontroll / A.ROOMINFO_DATEI).read_text(encoding="ascii"))

    def test_zaehlt_je_markt_nur_pfad_typ(self):
        self.kontroll.mkdir(parents=True)
        t = e.roominfo_typen(INFO)
        self.assertTrue(A.roominfo_festhalten(self.kontroll, t, "DE", self.PFADE))
        self.assertTrue(A.roominfo_festhalten(self.kontroll, t, "DE", self.PFADE))
        self.assertTrue(A.roominfo_festhalten(self.kontroll, {"_form": "unlesbar"}, "FR", self.PFADE))
        d = self.datei()
        self.assertEqual(d["maerkte"]["DE"]["nachrichten"], 2)
        self.assertEqual(d["maerkte"]["DE"]["felder"]["owner.id=str"], 2)
        self.assertEqual(d["maerkte"]["FR"], {"nachrichten": 1, "formen": {"unlesbar": 1}, "felder": {}})
        for g in GEHEIM + (ROOM,):
            self.assertNotIn(g, json.dumps(d))

    def test_altdaten_des_anderen_markts_werden_bereinigt(self):
        # Codex P2: ein syntaktisch gueltiger Altbestand mit Markern darf nie wieder geschrieben werden
        self.kontroll.mkdir(parents=True)
        alt = {"v": 1, "maerkte": {"FR": {"nachrichten": 3, "formen": {"objekt": 1, "MARKER_F": 9},
                                          "felder": {"id=str": 2, "MARKER_P=str": 1, "id=MARKER_T": 1},
                                          "MARKER_X": {"y": 1}}, "AT": {"nachrichten": 1}},
               "MARKER_TOP": 1}
        (self.kontroll / A.ROOMINFO_DATEI).write_text(json.dumps(alt), encoding="ascii")
        self.assertTrue(A.roominfo_festhalten(self.kontroll, e.roominfo_typen(INFO), "DE", self.PFADE))
        roh = (self.kontroll / A.ROOMINFO_DATEI).read_text(encoding="ascii")
        self.assertNotIn("MARKER", roh)
        d = json.loads(roh)
        self.assertEqual(set(d), {"v", "maerkte"})
        self.assertEqual(set(d["maerkte"]), {"DE", "FR"})
        self.assertEqual(d["maerkte"]["FR"], {"nachrichten": 3, "formen": {"objekt": 1}, "felder": {"id=str": 2}})

    def test_kaputte_bestandsdatei_bleibt_bytegleich(self):
        self.kontroll.mkdir(parents=True)
        for roh in (b"{kaputt", b"[1]", b'{"v": 2}', "\u00e4".encode("utf-8")):
            (self.kontroll / A.ROOMINFO_DATEI).write_bytes(roh)
            self.assertFalse(A.roominfo_festhalten(self.kontroll, e.roominfo_typen(INFO), "DE", self.PFADE))
            self.assertEqual((self.kontroll / A.ROOMINFO_DATEI).read_bytes(), roh)

    def test_unerwartetes_nie_ablegen(self):
        self.kontroll.mkdir(parents=True)
        for t, m in (({"_form": "objekt", "fremd": "str"}, "DE"), ({"_form": "objekt", "id": "wert"}, "DE"),
                     ({"_form": "neu", "id": "str"}, "DE"), ({"_form": "objekt"}, "AT"), (None, "DE"),
                     ({"id": "str"}, "DE")):
            self.assertFalse(A.roominfo_festhalten(self.kontroll, t, m, self.PFADE), (t, m))
        self.assertFalse((self.kontroll / A.ROOMINFO_DATEI).exists())

    def test_ueber_lauf_ohne_wirkung_auf_versand_und_health(self):
        ergebnisse = []
        for i, mit in enumerate((False, True, "wirft")):
            if i:
                self.tearDown()
                self.setUp()
            self.zuteilen([TA.raum()])

            class ZE(TA.FakeZE):
                ROOMINFO_PFADE = e.ROOMINFO_PFADE

                def euler_einmal(s, *a, **kw):
                    erg = super().euler_einmal(*a, **kw)
                    if mit:
                        erg["roominfo_typen"] = e.roominfo_typen(INFO)
                    return erg
            s = TA.Server()
            with patch.object(socket.socket, "connect", side_effect=AssertionError("offline")), \
                    patch.object(A, "roominfo_festhalten",
                                 side_effect=RuntimeError("x") if mit == "wirft" else A.roominfo_festhalten):
                erg = self.lauf(ZE(), senden=s)
            ergebnisse.append((erg["zustand"], erg.get("halt"), sorted(s.ev), sorted(s.mt),
                               [(z["state"], z["market"]) for p in self.health for z in p["health"]]))
            self.assertEqual((self.kontroll / A.ROOMINFO_DATEI).exists(), mit is True)
        self.assertEqual(ergebnisse[0], ergebnisse[1])
        self.assertEqual(ergebnisse[0], ergebnisse[2])

    def test_ungeprueft_mit_roominfo_haelt_weiter(self):
        self.zuteilen([TA.raum()])

        class ZE(TA.FakeZE):
            ROOMINFO_PFADE = e.ROOMINFO_PFADE

            def euler_einmal(s, *a, **kw):
                erg = super().euler_einmal(*a, **kw)
                erg["roominfo_typen"] = e.roominfo_typen(INFO)
                return erg
        with patch.object(socket.socket, "connect", side_effect=AssertionError("offline")):
            erg = self.lauf(ZE(modus="ungeprueft"))
        self.assertTrue(erg.get("halt"))
        self.assertTrue((self.halt_ordner / A.HALT_DATEI).exists())


if __name__ == "__main__":
    unittest.main()
