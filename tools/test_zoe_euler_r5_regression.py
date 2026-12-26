"""Regressionstests aus Codex-R5 (6dff7d4), an die Semantik von Basis + Nachtrag04 angepasst.
Nur offline, kein Netz, keine Schluessel. Aufruf: python -m pytest -q test_zoe_euler_r5_regression.py"""
import unittest

import zoe_euler as e
from test_zoe_euler import NOW, ROOM, HOST_ID, LIST, msg, context


class TestR5Regression(unittest.TestCase):
    def events(self, *messages):
        return context().convert(dict(messages=list(messages)), LIST, NOW)["events"]

    def test_gleiche_serie_ein_ereignis(self):
        # R5 test_r5_ids: zwei Meldungen derselben groupId ergeben EIN Geschenk, zwei Besuche EINEN Besuch
        rows = self.events(msg(1, groupId="458"), msg(2, groupId="458"),
                           msg(3, "Member", action=1), msg(4, "Member", action=1))
        self.assertEqual([x["event_id"] for x in rows], [f"g:{ROOM}:458:wl_19", f"v:{ROOM}:wl_19"])

    def test_widerspruechliche_serie_erstes_gilt(self):
        # R5 verwarf beide Meldungen. supporter_gifts (02, 23.12.) behaelt das ERSTE Ereignis (tally.seen_ids),
        # Nachtrag04 ebenso. Bewusste Abweichung von R5, an den laufenden Dienst angeglichen.
        rows = self.events(msg(1, groupId="458"), msg(2, groupId="458", repeatCount=4))
        self.assertEqual([x["gift_count"] for x in rows], [3])

    def test_ungueltige_serie_faellt_auf_msgid(self):
        # Abweichung zu R5 (bewusst, wie supporter_gifts laut 04): groupId "0"/fehlend -> msgId statt verwerfen
        rows = self.events(msg(7, groupId="0"), msg(8, groupId=None))
        self.assertEqual([x["event_id"] for x in rows], [f"g:{ROOM}:7:wl_19", f"g:{ROOM}:8:wl_19"])

    def test_besuch_erster_gilt(self):
        # R5 behielt den frueheren Zeitpunkt. supporter_gifts.visit_event schreibt den ERSTEN gesehenen Besuch
        # je Raum und Supporter (seen_ids), Nachtrag04 ebenso. Bewusste Abweichung von R5.
        later = msg(2, "Member", action=1)
        later["data"]["common"]["createTime"] = str(NOW - 2500)
        rows = self.events(msg(1, "Member", action=1), later)
        self.assertEqual([x["occurred_at"] for x in rows], [e.iso(NOW)])
        self.assertEqual(len(rows), 1)

    def test_gast_kein_ereignis(self):
        # R5 test_guest_no_event, Empfaenger ueber toUser.id gegen host_id (Nachtrag04)
        room = context()
        out = room.convert(dict(messages=[msg(toUser={"secUid": "C"*24, "id": "7000000000000000009"})]), LIST, NOW)
        self.assertEqual(out["events"], [])
        self.assertEqual(room.stats["guest"], 1)


if __name__ == "__main__":
    unittest.main()
