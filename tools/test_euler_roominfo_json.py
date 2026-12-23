"""ROOMINFO-1848 (Oberchat 23.12.2026): roomInfo-Nutzlast auch aus dem Feld "json" (Zeichenkette).
TESTHYPOTHESE aus dem SDK-Typ TikTokJsonEvent; NICHT belegt, dass Euler roomInfo so schickt. Keine Werte, kein
Ereignis, kein Raumbeleg, keine Host-ID-Vermutung (HOST-1619 bleibt offen). Offline, nur kuenstliche Daten."""
import json
import sys
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path.insert(0, str(HIER))
import zoe_euler as e  # noqa: E402
from test_zoe_euler import NOW, LIST, msg, context  # noqa: E402

INFO = {"id": "7000000000000000001", "owner": {"id": "6900000000000000123", "sec_uid": "QQQQ"}, "status": 2}


class RoomInfoJson(unittest.TestCase):
    def lies(self, *nachrichten):
        room = context()
        out = room.convert(dict(messages=list(nachrichten)), LIST, NOW)
        return room, out

    def zaehler(self, room):
        return tuple(room.stats.get(k, 0) for k in ("roominfo", "ignored", "invalid"))

    def test_json_text_statt_data(self):
        room, out = self.lies(dict(type="roomInfo", json=json.dumps(INFO)))
        self.assertIsNotNone(room.roominfo_typen)                 # sauberes Scheitern gegen R2 (Pruefer P3-1)
        self.assertEqual(room.roominfo_typen["_form"], "json_text")
        self.assertEqual(room.roominfo_typen["owner.sec_uid"], "str")
        self.assertEqual(self.zaehler(room), (1, 1, 0))           # Codex P3: ignored mitgeprueft
        self.assertEqual((out["events"], out["metrics"], room.stats.get("raumbeleg", 0)), ([], [], 0))

    def test_data_gewinnt_wenn_beide_da(self):
        room, _ = self.lies(dict(type="roomInfo", data={"status": 2}, json=json.dumps({"id": "5"})))
        self.assertEqual(room.roominfo_typen, {"_form": "objekt", "status": "int"})
        room, _ = self.lies(dict(type="roomInfo", data=None, json=json.dumps({"id": "5"})))
        self.assertEqual(room.roominfo_typen, {"_form": "objekt_kein_objekt"})   # data vorhanden (None) gewinnt

    def test_json_kein_text_wie_bisher_ungueltig(self):
        for wert in ({"id": "5"}, 5, None, ["x"]):
            room, out = self.lies(dict(type="roomInfo", json=wert))
            self.assertIsNone(room.roominfo_typen, wert)
            self.assertEqual(self.zaehler(room), (0, 0, 1))
        room, _ = self.lies(dict(type="roomInfo"))                                    # weder data noch json
        self.assertEqual((room.roominfo_typen, room.stats["invalid"]), (None, 1))

    def test_andere_typen_wie_bisher(self):
        """json zaehlt nur fuer roomInfo: andere Typen ohne data bleiben ungueltig, mit data unveraendert."""
        for typ in ("WebcastGiftMessage", "WebcastMemberMessage", "room.status", "workerInfo", "customEvent"):
            room, out = self.lies(dict(type=typ, json=json.dumps({"x": 1})))
            self.assertEqual(room.stats["invalid"], 1, typ)
            self.assertEqual((out["events"], room.roominfo_typen), ([], None), typ)
        room, out = self.lies(msg())
        self.assertEqual(len(out["events"]), 1)                                       # Basisfall unveraendert
        self.assertEqual(room.stats.get("invalid", 0), 0)

    def test_json_text_unlesbar_oder_zu_gross(self):
        room, _ = self.lies(dict(type="roomInfo", json="{kaputt"))
        self.assertEqual(room.roominfo_typen, {"_form": "unlesbar"})
        self.assertEqual(self.zaehler(room), (1, 1, 0))
        room, _ = self.lies(dict(type="roomInfo", json="x" * (e.ROOMINFO_MAX_BYTES + 1)))
        self.assertEqual(room.roominfo_typen, {"_form": "zu_gross"})
        self.assertEqual(self.zaehler(room), (1, 1, 0))

    def test_fremde_roomid_im_json_kein_stopp_kein_beleg(self):
        fremd = json.dumps({"roomId": "1", "common": {"roomId": "1"}, "id": "1"})
        room, out = self.lies(dict(type="roomInfo", json=fremd), msg())
        self.assertEqual(len(out["events"]), 1)                    # Raum laeuft weiter, Ereignis aus Webcast
        self.assertEqual(room.stats.get("raumbeleg", 0), 1)         # Beleg nur aus der Webcast-Nachricht

    def test_erste_nachricht_gilt_gemischt(self):
        """Pruefer P3-2 / Codex P3: nur die erste GUELTIGE roomInfo zaehlt, json und data gemischt, auch ueber
        zwei convert()-Aufrufe; eine erste unlesbare Diagnose bleibt bestehen."""
        room = context()
        room.convert(dict(messages=[dict(type="roomInfo", json={"x": 1}),            # ungueltig: keine Diagnose
                                    dict(type="roomInfo", json=json.dumps({"status": 2}))]), LIST, NOW)
        self.assertEqual(room.roominfo_typen, {"_form": "json_text", "status": "int"})
        room.convert(dict(messages=[dict(type="roomInfo", data={"id": "5"})]), LIST, NOW)
        self.assertEqual(room.roominfo_typen, {"_form": "json_text", "status": "int"})   # json -> data
        room = context()
        room.convert(dict(messages=[dict(type="roomInfo", data={"id": "5"})]), LIST, NOW)
        room.convert(dict(messages=[dict(type="roomInfo", json=json.dumps({"status": 2}))]), LIST, NOW)
        self.assertEqual(room.roominfo_typen, {"_form": "objekt", "id": "str"})         # data -> json
        room = context()
        room.convert(dict(messages=[dict(type="roomInfo", json="{kaputt"),
                                    dict(type="roomInfo", json=json.dumps({"status": 2}))]), LIST, NOW)
        self.assertEqual(room.roominfo_typen, {"_form": "unlesbar"})
        self.assertEqual(self.zaehler(room), (2, 2, 0))


if __name__ == "__main__":
    unittest.main()
