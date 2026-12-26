"""HOST-1619. Nur Testdaten, lokaler Temp-Ordner, kein Netz. python -I -B test_host_feed.py"""
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent / "tools" if (HERE.parent / "tools").is_dir() else HERE.parents[1] / "tools"
sys.path[:0] = [str(HERE), str(TOOLS)]
import euler_zuteilung as z
import euler_dienst as d
import euler_aufrufer as a
import zoe_euler as e
from test_zoe_euler import NOW, HOST, ROOM, HOST_ID, LIST, msg

AT = datetime.fromtimestamp(NOW / 1000, timezone.utc)
ROOM_ROW = dict(market="DE", room_id=ROOM, creator_id=HOST, handle="test", status_at=AT.isoformat())
ROW = dict(source="euler", market="DE", room_id=ROOM, sec_uid=HOST, username="@Test",
           host_id=HOST_ID, _batch_at=AT)


class HostFeed(unittest.TestCase):
    def test_scout_and_backstage_rooms(self):
        def rank(rooms, team, pending, now, limit, runde):
            return [r for r in rooms.values() if r.get("in_master")][:limit]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path / "versuche.json").write_text('{"rooms":[],"pruefung_noetig":false}')
            def choose(room, row=ROW):
                return z.schreiben(path, {1:room}, set(), set(), AT, 0, rank, [row], AT)
            for label in ("neu", "backstage"):
                r = dict(ROOM_ROW, in_master=False, source="scout_feed", status="live", labels=[label])
                self.assertEqual(choose(r), 1)
                self.assertFalse(r["in_master"])
                self.assertEqual(choose(r, dict(ROW, host_id=None)), 0)
                self.assertEqual(choose(dict(r, status="ended")), 0)
                self.assertEqual(choose(dict(r, labels=[])), 0)
                self.assertEqual(choose(dict(r, source="other")), 0)
            (path / "versuche.json").write_text(json.dumps(dict(rooms=["DE:"+ROOM], pruefung_noetig=False)))
            self.assertEqual(choose(r), 0)

    def test_fr_master_in_de_feed(self):
        fr = dict(ROOM_ROW, market="FR", in_master=True)
        def proof(room, rows, team=()):
            return a.host_aus_beleg(z._zeile(room, rows, team, AT) or {})
        self.assertEqual(proof(fr, [ROW]), (HOST_ID, HOST))
        self.assertEqual(proof(dict(fr, in_master=False), [ROW], {"test"}), (HOST_ID, HOST))
        for flag in (None, False, 1, "true"):
            self.assertEqual(proof(dict(fr, in_master=flag), [ROW]), (None, None))
        for diff in (dict(source="other"), dict(_fr_suche=True), dict(market="XX"),
                     dict(sec_uid="B"*24), dict(username="other"), dict(host_widerspruch=True)):
            self.assertEqual(proof(fr, [dict(ROW, **diff)]), (None, None))
        self.assertEqual(proof(fr, [ROW, dict(ROW, market="FR", host_id="123")]), (None, None))

    def test_rotation_without_owner_proof(self):
        rotation = []
        def rank(rooms, team, pending, now, limit, runde):
            rotation.append(runde % 2)
            return list(rooms.values())[:limit]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path / "versuche.json").write_text('{"rooms":[],"pruefung_noetig":false}')
            for when in (AT, AT + timedelta(minutes=5)):
                room = dict(ROOM_ROW, status_at=when.isoformat())
                row = dict(ROW, host_id=None, _batch_at=when)
                self.assertEqual(z.schreiben(path, {1: room}, set(), set(), when, 0,
                                             rank, [row], when), 1)
            self.assertEqual(sorted(rotation), [0, 1])

    def test_conflicting_future_or_undated_owner(self):
        conflict = dict(ROW, room_id=" " + ROOM + " ", _batch_at=None, host_widerspruch=True)
        self.assertNotIn("host_beleg", z._zeile(ROOM_ROW, [ROW, conflict], set(), AT))
        for at in (None, AT.replace(tzinfo=None), AT + timedelta(seconds=2)):
            newer = dict(ROW, _batch_at=at, host_id="456", sec_uid="C"*24)
            for rows in ([ROW, newer], [newer, ROW]):
                entry = z._zeile(ROOM_ROW, rows, set(), AT)
                self.assertEqual(entry["room_id"], ROOM)
                self.assertNotIn("host_beleg", entry)

    def test_forward_jump_does_not_expire_day(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = d.Pfade(tmp)
            p.kontroll.mkdir()
            p.kontingent.write_text('{"v":1,"raeume_je_stunde":2,"raeume_je_tag":2}')
            with patch.object(d, "_laufzeit_ms", return_value=4000):
                self.assertTrue(d.kontingent_buchen(p, NOW))
                self.assertTrue(d.kontingent_buchen(p, NOW))
            before = p.kontingent_buch.read_bytes()
            for elapsed in (100, 4001, 3_604_000, 86_403_999):
                with patch.object(d, "_laufzeit_ms", return_value=elapsed):
                    self.assertFalse(d.kontingent_buchen(p, NOW + 100_000_000))
                    self.assertEqual(before, p.kontingent_buch.read_bytes())
            with patch.object(d, "_laufzeit_ms", return_value=86_404_000):
                self.assertTrue(d.kontingent_frei(p, NOW + 86_400_000, 2))

    def test_two_markets(self):
        def rank(rooms, team, pending, now, limit, runde):
            return sorted(rooms.values(), key=lambda r: -r["viewers_now"])[:limit]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path / "versuche.json").write_text('{"rooms":[],"pruefung_noetig":false}')
            rooms = {1: dict(ROOM_ROW, viewers_now=2),
                     2: dict(ROOM_ROW, room_id="111", viewers_now=500),
                     3: dict(ROOM_ROW, room_id="222", market="FR", viewers_now=1)}
            rows = [ROW, dict(ROW, room_id="111", host_id=None), dict(ROW, market="FR", room_id="222")]
            def choose():
                z.schreiben(path, rooms, set(), set(), AT, 0, rank, rows, AT)
                return json.loads((path / "zuteilung.json").read_text())["raeume"]
            both = choose()
            self.assertEqual(len(both), 2)
            self.assertEqual({(r["market"], r["room_id"]) for r in both}, {("DE", ROOM), ("FR", "222")})
            self.assertTrue(all(a.host_aus_beleg(r)[0] == HOST_ID for r in both))
            rooms[3]["room_id"] = ROOM
            picked = choose()
            self.assertEqual(len(picked), len({r["room_id"] for r in picked}))

    def test_budget(self):
        with tempfile.TemporaryDirectory() as tmp:
            paths = d.Pfade(tmp)
            paths.kontroll.mkdir()
            paths.kontingent.write_text('{"v":1,"raeume_je_stunde":24,"raeume_je_tag":576}')
            self.assertTrue(d.kontingent_frei(paths, NOW, 2))
            for _ in range(23):
                self.assertTrue(d.kontingent_buchen(paths, NOW))
            self.assertFalse(d.kontingent_frei(paths, NOW, 2))
            self.assertTrue(d.kontingent_buchen(paths, NOW))
            self.assertFalse(d.kontingent_frei(paths, NOW))

    def test_roundtrip(self):
        for market in ("DE", "FR"):
            with self.subTest(market=market), tempfile.TemporaryDirectory() as tmp, \
                    patch.object(a.S, "_TEST_BASIS", tempfile.gettempdir()):
                entry = z._zeile(dict(ROOM_ROW, market=market), [dict(ROW, market=market)], set(), AT)
                self.assertTrue(z._schreiben(Path(tmp), [entry], AT))
                item, = a.zuteilung_lesen(Path(tmp) / "zuteilung.json", NOW)
                room = e.Room(market, ROOM, HOST, item["started_at"], item["host_id"],
                              item["host_sec_uid"], connected_at=e.iso(NOW))
                gift, = room.convert(dict(messages=[msg(), msg(2, toUser=dict(id="42"))]),
                                     LIST, NOW, realtime=True)["events"]
                self.assertEqual((gift["market"], gift["recipient_role"], gift["realtime"],
                                  gift["final"], gift["supporter_marked"]), (market, "host", True, True, True))
                self.assertEqual(room.stats["guest"], 1)

    def test_no_proof(self):
        cases = [dict(host_id=x) for x in ("", "0", "012", "1"*21, "1.0", "１２", None, True, int(HOST_ID))]
        cases += [dict(market="FR"), dict(source="other"), dict(username=""), dict(room_id="1"),
                  dict(sec_uid="B"*24), dict(_batch_at=AT + timedelta(seconds=1))]
        for change in cases:
            with self.subTest(change=change):
                entry = z._zeile(ROOM_ROW, [dict(ROW, **change)], set(), AT)
                self.assertEqual(a.host_aus_beleg(entry or {}), (None, None))
        old = {k: v for k, v in ROW.items() if k not in ("host_id", "source", "market")}
        entry = z._zeile(ROOM_ROW, [old], set(), AT)
        self.assertNotIn("host_beleg", entry)

    def test_no_reuse(self):
        earlier = dict(ROW, _batch_at=AT - timedelta(seconds=1))
        gepolstert = dict(ROW, room_id=" " + ROOM + " ")
        self.assertIn("host_beleg", z._zeile(ROOM_ROW, [earlier, gepolstert], set(), AT))
        self.assertNotIn("host_beleg", z._zeile(ROOM_ROW, [earlier, dict(gepolstert, host_id="123")], set(), AT))
        for rows in ([ROW, dict(ROW, host_id="123")], [dict(earlier, host_id="123"), ROW],
                     [earlier, dict(ROW, host_id="")], [dict(earlier, sec_uid="C"*24), ROW]):
            self.assertNotIn("host_beleg", z._zeile(ROOM_ROW, rows, set(), AT))
        entry = z._zeile(ROOM_ROW, [earlier, ROW], set(), AT)
        self.assertEqual(a.host_aus_beleg(entry), (HOST_ID, HOST))
        self.assertEqual(a.host_aus_beleg(dict(entry, started_at=AT.isoformat())), (None, None))


if __name__ == "__main__":
    unittest.main()
