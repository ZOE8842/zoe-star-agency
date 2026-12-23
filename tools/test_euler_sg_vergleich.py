"""Vergleich mit der Referenz supporter_gifts.py (PAKETPRUEFUNG-1519): drei Faelle fuer Ereignis-IDs, Art und
Supporter-Bezug - Geschenk mit groupId, Geschenk ohne groupId (message_id), Besuch. Die Referenz wird nur gelesen
(ohne Bytecode, -B), nichts wird in Drive geschrieben; kein Netz."""
import hashlib
import importlib.util
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace as NS

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
sys.dont_write_bytecode = True
import test_zoe_euler as T  # noqa: E402

# P3-C (Uebernahme v37, 00): feste Referenzkopie im Repo statt exec_module aus dem Drive. Vor dem Ausfuehren
# wird die Pruefsumme (Zeilenenden LF) geprueft; weicht sie ab, scheitert der Test, statt Fremdes auszufuehren.
# Herkunft: Drive TikTok Agency/03_Skripte/supporter_gifts.py, Stand 23.12.2026 (nur gelesen, ohne Geheimnisse).
REFERENZ = HIER / "referenz" / "supporter_gifts.py"
REFERENZ_SHA256 = "3046f0f957171af02fb3e1738910a6272755de156456916752da787c21a64a31"


def referenz():
    roh = REFERENZ.read_bytes().replace(b"\r\n", b"\n")
    if hashlib.sha256(roh).hexdigest() != REFERENZ_SHA256:
        raise AssertionError("Referenzkopie supporter_gifts.py veraendert (Pruefsumme)")
    spec = importlib.util.spec_from_file_location("supporter_gifts_referenz", REFERENZ)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod                     # Dataclasses brauchen das Modul in sys.modules
    spec.loader.exec_module(mod)
    return mod


class Vergleich(unittest.TestCase):
    def setUp(self):
        self.sg = referenz()
        self.watch = self.sg.watch_from_items(T.LIST["items"])     # dieselbe Liste wie im Adapter-Test
        self.assertIn(T.SENDER, self.watch)
        self.room = {"market": "DE", "room_id": T.ROOM, "creator_id": T.HOST}
        self.t = datetime.fromtimestamp(T.NOW / 1000, timezone.utc)

    def sg_geschenk(self, message_id, group_id=0, to_id=T.HOST_ID):
        ev = NS(from_user=NS(sec_uid=T.SENDER), to_user=NS(id=to_id), gift=NS(streakable=False, diamond_count=10,
                                                                                    name="Rose"),
                streaking=False, base_message=NS(create_time=T.NOW, message_id=message_id), group_id=group_id,
                repeat_count=3)
        return self.sg.gift_event(ev, self.room, T.HOST_ID, T.HOST, self.watch, self.t, True, self.sg.Tally())

    def sg_besuch(self):
        ev = NS(user=NS(sec_uid=T.SENDER), base_message=NS(create_time=T.NOW, message_id=3))
        return self.sg.visit_event(ev, self.room, self.watch, self.t, True, self.sg.Tally())

    def euler(self, *messages):
        return T.context().convert(dict(messages=list(messages)), T.LIST, T.NOW)["events"]

    def vergleich(self, ref, eul):
        self.assertIsNotNone(ref)
        self.assertEqual(len(eul), 1)
        e = eul[0]
        for k in ("event_id", "kind", "supporter_ref", "recipient_role", "market", "room_id", "gift_count"):
            self.assertEqual(e.get(k), ref.get(k), k)

    def test_1_geschenk_mit_group_id(self):
        self.vergleich(self.sg_geschenk(1, group_id=555), self.euler(T.msg(1, groupId="555")))

    def test_2_geschenk_ohne_group_id(self):
        self.vergleich(self.sg_geschenk(2), self.euler(T.msg(2)))

    def test_3_besuch(self):
        self.vergleich(self.sg_besuch(), self.euler(T.msg(3, "Member", action=1)))

    # Pruefer v35 P3-3: weitere Faelle
    def test_4_empfaenger_null_unknown(self):
        self.vergleich(self.sg_geschenk(4, to_id="0"), self.euler(T.msg(4, toUser=dict(secUid=T.HOST, id="0"))))

    def test_5_gast_beide_verworfen(self):
        self.assertIsNone(self.sg_geschenk(5, to_id="6900000000000000999"))
        self.assertEqual(self.euler(T.msg(5, toUser=dict(secUid=T.HOST, id="6900000000000000999"))), [])


if __name__ == "__main__":
    unittest.main()
