"""NULLRAUM-0540 (Bauleitung 26.12., ueber 00): Null-Raumangabe ("0" oder 0) ist eine fehlende Angabe.
Sie zaehlt nie als Beleg und nie als Abweichung. Eine fremde echte ID stoppt weiter. Offline, kuenstliche Daten."""
import unittest

import zoe_euler as e
from test_zoe_euler import NOW, LIST, msg, context


class NullRaum(unittest.TestCase):
    def lesen(self, *messages):
        room = context()
        room.connected = NOW
        with e._Lesezeit(room):
            out = room.convert(dict(messages=list(messages)), LIST, NOW, realtime=True)
        return room, out

    def test_null_in_nicht_ausgewertetem_typ_laeuft_weiter(self):
        for null in ("0", 0):
            room, out = self.lesen(msg(kind="Chat", common=dict(roomId=null)), msg())
            self.assertEqual(room.stats["raumbeleg"], 1)                 # nur die echte Gift-Nachricht belegt
            self.assertNotIn("abweichung_quelle", room.lesestatistik)
            self.assertEqual(len(out["events"]), 1)

    def test_null_in_gift_wird_verworfen_kein_ereignis(self):
        for null in ("0", 0):
            room, out = self.lesen(msg(common=dict(roomId=null, msgId="1", createTime=str(NOW))))
            self.assertEqual((room.stats["raumbeleg"], out["events"]), (0, []))
            self.assertEqual(room.stats["raum_null"], 1)
            self.assertNotIn("abweichung_quelle", room.lesestatistik)

    def test_fremde_echte_id_stoppt_weiter(self):
        for quelle, nachricht in (("webcast", msg(kind="Chat", common=dict(roomId="123"))),
                                  ("beleg", msg(common=dict(roomId="123", msgId="1", createTime=str(NOW)))),
                                  ("status", dict(type="room.status", data=dict(state="connected", roomId="123")))):
            room = context()
            room.connected = NOW
            with self.subTest(quelle=quelle), self.assertRaisesRegex(RuntimeError, "^wrong_room$"):
                with e._Lesezeit(room):
                    room.convert(dict(messages=[nachricht]), LIST, NOW, realtime=True)

    def test_room_status_null_wird_verworfen(self):
        for null in ("0", 0):
            room, out = self.lesen(dict(type="room.status", data=dict(state="connected", roomId=null)), msg())
            self.assertEqual(room.stats["raumbeleg"], 1)
            self.assertNotIn("abweichung_quelle", room.lesestatistik)

    def test_wahrheitswerte_sind_keine_null(self):
        room = context()
        room.connected = NOW
        with self.assertRaisesRegex(RuntimeError, "^wrong_room$"), e._Lesezeit(room):
            room.convert(dict(messages=[msg(kind="Chat", common=dict(roomId=False))]), LIST, NOW, realtime=True)


if __name__ == "__main__":
    unittest.main(verbosity=1)
