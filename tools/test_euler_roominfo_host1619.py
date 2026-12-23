"""HOST-1619-Diagnose (Oberchat 23.12.2026): die roomInfo-Felddiagnose erfasst auch data.user.numeric_uid und
data.room_info.id (Kandidat aus dem Euler-REST-SDK), nur als "vorhanden ja/nein" und Typ. Keine Werte, keine Rohdaten,
kein host_beleg, kein Ereignis, kein Raumbeleg, keine Verbindung. HOST-1619 bleibt offen.
Offline, nur kuenstliche Daten, Temp-Ordner. Aufruf: python -I -B test_euler_roominfo_host1619.py"""
import json
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path.insert(0, str(HIER))
import zoe_euler as e  # noqa: E402
import euler_spool as S  # noqa: E402
import test_euler_spool  # noqa: E402,F401   (S._TEST_BASIS = Temp)
import euler_aufrufer as A  # noqa: E402
from test_zoe_euler import NOW, LIST, context  # noqa: E402

NEU = ("data.user.numeric_uid", "data.room_info.id")
GEHEIM = ("6900000000000000777", "7000000000000000555")
NUTZ = {"data": {"user": {"numeric_uid": GEHEIM[0], "sec_uid": "QQQQ"}, "room_info": {"id": GEHEIM[1]}}}


class Host1619Diagnose(unittest.TestCase):
    def setUp(self):
        self.netz = patch.object(socket.socket, "connect", side_effect=AssertionError("Netz gesperrt"))
        self.netz.start()

    def tearDown(self):
        self.netz.stop()

    def test_pfade_in_fester_liste(self):
        for p in NEU:
            self.assertIn(p, e.ROOMINFO_PFADE)

    def test_nur_vorhanden_und_typ_keine_werte(self):
        for nutz, form in ((NUTZ, "objekt"), (json.dumps(NUTZ), "json_text")):
            out = e.roominfo_typen(nutz)
            self.assertEqual(out["_form"], form)
            self.assertEqual((out["data.user.numeric_uid"], out["data.room_info.id"]), ("str", "str"))
            text = json.dumps(out)
            for g in GEHEIM + ("QQQQ",):
                self.assertNotIn(g, text)
        zahl = e.roominfo_typen({"data": {"user": {"numeric_uid": 6900000000000000777}, "room_info": {"id": 5}}})
        self.assertEqual((zahl["data.user.numeric_uid"], zahl["data.room_info.id"]), ("int", "int"))
        leer = e.roominfo_typen({"data": {"user": {}}})
        self.assertTrue(all(p not in leer for p in NEU))                   # nicht vorhanden = Schluessel fehlt

    def test_kein_host_beleg_kein_ereignis_kein_raumbeleg(self):
        room = context(host_id=None, host_sec=None)
        out = room.convert(dict(messages=[dict(type="roomInfo", data=NUTZ)]), LIST, NOW)
        self.assertEqual((out["events"], out["metrics"]), ([], []))
        self.assertEqual(room.stats.get("raumbeleg", 0), 0)
        self.assertIsNone(room.host_id)                                    # keine Host-ID aus roomInfo
        self.assertEqual(room.roominfo_typen["data.user.numeric_uid"], "str")

    def test_ablage_nur_pfad_und_typ(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertTrue(A.roominfo_festhalten(tmp, e.roominfo_typen(NUTZ), "DE", frozenset(e.ROOMINFO_PFADE)))
            roh = (Path(tmp) / A.ROOMINFO_DATEI).read_text(encoding="ascii")
            felder = json.loads(roh)["maerkte"]["DE"]["felder"]
            self.assertEqual((felder["data.user.numeric_uid=str"], felder["data.room_info.id=str"]), (1, 1))
            for g in GEHEIM + ("QQQQ",):
                self.assertNotIn(g, roh)


if __name__ == "__main__":
    unittest.main()
