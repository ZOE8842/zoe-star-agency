"""Isolated contract tests. No network, portal writes or production credentials."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, MagicMock

import zoe_euler as e

NOW = 1700000000000
HOST, SENDER = "A"*24, "B"*24
HOST_ID = "6900000000000000001"  # numerische Host-ID aus dem Raster (Testwert)
ROOM = "9007199254740993123"
LIST = dict(generated_at=e.iso(NOW), count=1, items=[
    dict(id=19, supporter_id=SENDER, activated_at=e.iso(NOW-5000))])


def msg(i=1, kind="Gift", **extra):
    data = dict(common=dict(roomId=ROOM, msgId=str(i), createTime=str(NOW)),
                user=dict(secUid=SENDER), toUser=dict(secUid=HOST, id=HOST_ID),
                gift=dict(name="Rose", diamondCount=10), repeatEnd=1, repeatCount=3)
    data.update(extra)
    return dict(type="Webcast"+kind+"Message", data=data)


def sample():
    return dict(messages=[msg(), msg(2, "Member", action=1),
                          msg(3, "RoomUserSeq", total="0"), msg(4, "Like", total="19")])


def context(market="DE", host_id=HOST_ID, host_sec=HOST, seen=None, connected_at=None):
    # 7.1.13-Angleichung: Host nur mit host_sec_uid == creator_id (wie supporter_gifts.host_is_clear)
    return e.Room(market, ROOM, HOST, e.iso(NOW-10000), host_id=host_id, host_sec_uid=host_sec, seen=seen,
                  connected_at=connected_at)


class TestEuler(unittest.TestCase):
    def events(self, *messages):
        return context().convert(dict(messages=list(messages)), LIST, NOW)["events"]

    def test_contract(self):
        for market in ("DE", "FR"):
            out = context(market).convert(sample(), LIST, NOW)
            gift, visit = out["events"]
            self.assertEqual((gift["market"], gift["room_id"], gift["supporter_ref"],
                              gift["recipient_role"], gift["gift_count"], gift["diamonds"]),
                             (market, ROOM, "wl:19", "host", 3, None))
            self.assertEqual(visit["kind"], "visit")
            self.assertFalse(visit["realtime"])
            self.assertEqual(len(out["metrics"]), 1)
            self.assertEqual(out["metrics"][0]["viewers_now"], 0)
            self.assertEqual(out["metrics"][0]["likes_total"], 19)
            for identity in (HOST, SENDER):
                self.assertNotIn(identity, json.dumps(out))

    def test_role(self):
        # Regel wie supporter_gifts: ohne ID unknown, Gast verwerfen, Host nur mit klarer Host-ID
        rows = self.events(msg(1, toUser=None), msg(2, toUser={"secUid": "C"*24, "id": "7"}),
                           msg(3, toUser={"id": "0"}), msg(4))
        self.assertEqual([x["recipient_role"] for x in rows], ["unknown", "unknown", "host"])
        r = context(host_id=None)
        out = r.convert(dict(messages=[msg(5)]), LIST, NOW)["events"]
        self.assertEqual([x["recipient_role"] for x in out], ["unknown"])
        self.assertEqual(r.stats["host_unclear"], 1)

    def test_event_id_wie_supporter_gifts(self):
        rows = self.events(msg(1, groupId="555"), msg(2), msg(3, "Member", action=1), msg(4, "Member", action=1))
        self.assertEqual([x["event_id"] for x in rows],
                         [f"g:{ROOM}:555:wl_19", f"g:{ROOM}:2:wl_19", f"v:{ROOM}:wl_19"])

    def test_dedupe_ueber_buendel(self):
        r = context()
        self.assertEqual(len(r.convert(dict(messages=[msg(1, groupId="9")]), LIST, NOW)["events"]), 1)
        self.assertEqual(r.convert(dict(messages=[msg(2, groupId="9")]), LIST, NOW)["events"], [])
        self.assertEqual(r.stats["duplicate"], 1)
        # abgebrochenes Buendel markiert nichts als gesehen
        falsch = msg(4)
        falsch["data"]["common"]["roomId"] = "456"
        with self.assertRaises(RuntimeError):
            r.convert(dict(messages=[msg(3, groupId="77"), falsch]), LIST, NOW)
        self.assertEqual(len(r.convert(dict(messages=[msg(5, groupId="77")]), LIST, NOW)["events"]), 1)

    def test_no_fake_visit(self):
        self.assertFalse(self.events(dict(type="SyntheticJoinMessage", data={}),
                                     msg(2, "Member", action=2), msg(user={"secUid":HOST})))

    def test_incomplete(self):
        # Angleichung an supporter_gifts (Punkte 5/6): offen nur bei laufender Serie eines serienfaehigen
        # Geschenks. Unmarkiert oder ohne common: nichts. EULER-ONLY-0540 Punkt 6: Menge 0 ist unbelegt (None).
        self.assertFalse(self.events(msg(repeatEnd=0, gift=dict(name="Rose", type=1)),
                                     msg(user={}), msg(common={})))
        rows = self.events(msg(repeatCount=0))
        self.assertEqual([x["gift_count"] for x in rows], [None])

    def test_duplicate(self):
        # erstes Ereignis gilt (wie supporter_gifts), kein Verwerfen beider
        self.assertEqual(len(self.events(msg(), msg())), 1)
        rows = self.events(msg(), msg(repeatCount=5))
        self.assertEqual([x["gift_count"] for x in rows], [3])

    def test_bad_room(self):
        wrong=msg()
        wrong["data"]["common"]["roomId"]="456"
        with self.assertRaises(RuntimeError):
            self.events(wrong)
        with self.assertRaises(RuntimeError):
            self.events(dict(type="workerInfo", data={"schemaVersion":"v1"}))

    def test_time(self):
        # EULER-ONLY-0540 Punkt 8: vor Watchlist-Aktivierung oder vor Sitzungsbeginn verwerfen, ohne Zeitbeleg nichts
        for t in (NOW-6000, NOW-20000, 0, "x"):
            m=msg()
            m["data"]["common"]["createTime"]=str(t)
            self.assertFalse(self.events(m), t)
        # Quelluhr leicht voraus: Ereignis bleibt, occurred_at = min(Quellzeit, Ankunft) wie im Raster
        m=msg()
        m["data"]["common"]["createTime"]=str(NOW+1)
        self.assertEqual([x["occurred_at"] for x in self.events(m)], [e.iso(NOW)])
        # Sekunden statt Millisekunden wie supporter_gifts.source_time
        m=msg()
        m["data"]["common"]["createTime"]=str(NOW//1000)
        self.assertEqual(len(self.events(m)), 1)

    def test_watch(self):
        # EULER-ONLY-0540 Punkt 10: unvollstaendige Gesamtantwort oder zu alter Stand
        # -> keine Markierung, Stand "unvollstaendig"; Raumwerte bleiben erhalten (kein Abbruch)
        for bad in [dict(LIST,count=2),dict(LIST,generated_at=e.iso(NOW-300001))]:
            out=context().convert(sample(),bad,NOW)
            self.assertEqual(out["events"],[])
            self.assertFalse(out["watch_complete"])
            self.assertEqual(len(out["metrics"]),1)
        # identische doppelte Zeile: eindeutig (wie supporter_gifts), aber als unvollstaendig gemeldet
        out=context().convert(sample(),dict(LIST,count=2,items=LIST["items"]*2),NOW)
        self.assertEqual(len(out["events"]),2)
        self.assertFalse(out["watch_complete"])
        self.assertTrue(context().convert(sample(),LIST,NOW)["watch_complete"])

    def test_batches(self):
        rows = self.events(*(msg(i) for i in range(1,3002)))
        groups = list(e.batches({"events":rows, "metrics":[]}))
        self.assertEqual(sum(len(x["events"]) for x in groups),3001)
        self.assertTrue(all(len(x["events"])<=2000 and len(json.dumps(x))<1000000 for x in groups))

    @patch("websockets.sync.client.connect")
    @patch("zoe_euler.time.time_ns",return_value=NOW*1000000)
    def test_lock(self, clock, connect):
        with tempfile.TemporaryDirectory() as tmp:
            lock = Path(tmp)/"GESPERRT.txt"
            lock.touch()
            reserve = MagicMock(return_value=True)
            def run():
                e.probe(context(),"test","testschluessel",control_dir=tmp,approved=lambda *_: True,
                        reserve_once=reserve,watchlist=lambda:LIST)
            with self.assertRaises(PermissionError):
                run()
            reserve.assert_not_called()
            lock.unlink()
            reserve.return_value=False
            with self.assertRaises(PermissionError):
                run()
            connect.assert_not_called()
            reserve.return_value=True
            connect.side_effect=RuntimeError("secret")
            with self.assertRaisesRegex(RuntimeError,"^source_stop_unknown$"):
                run()
            connect.assert_called_once()
            self.assertIn("features.syntheticPresence=false",connect.call_args.args[0])
            self.assertIn("apiKey=",connect.call_args.args[0])
            self.assertNotIn("jwtKey",connect.call_args.args[0])
        with self.assertRaises(ValueError):
            e.probe(context(),"test","  ",control_dir="/",approved=lambda *_: True,
                    reserve_once=lambda *_: True,watchlist=lambda:LIST)

    @patch("zoe_euler.HTTPSConnection")
    def test_quota(self, client):
        conn=client.return_value
        reply=conn.getresponse.return_value
        reply.status=200
        reply.read.side_effect=[json.dumps({"account":{"id":"private"}}),json.dumps({p:dict(max=10,remaining=0,secret="hidden")
                                            for p in ("day","hour","minute")})]
        self.assertNotIn("hidden",json.dumps(e.limits("test")))
        conn.close.assert_called_once()
        reply.read.side_effect=[json.dumps({})]
        with self.assertRaises(PermissionError):
            e.limits("test")
        reply.status=429
        with self.assertRaises(RuntimeError):
            e.limits("test")
        self.assertEqual(conn.close.call_count,3)


if __name__=="__main__":
    unittest.main()
