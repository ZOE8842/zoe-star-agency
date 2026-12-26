"""EULER-ECHTZEIT-0930: realtime im ECHTEN Empfangspfad (probe). Zusatztest von Codex unveraendert, dazu 00:
Nachlauf-/Direktpfade bleiben realtime=False, connected wird je Verbindung neu gesetzt. Offline, kein Netz."""
import json, tempfile, unittest
from unittest.mock import patch, MagicMock
import zoe_euler as e
from test_zoe_euler import NOW, context, msg, LIST


class ProbeTiming(unittest.TestCase):
    @patch('websockets.sync.client.connect')
    @patch('zoe_euler.time.time_ns', return_value=NOW * 1000000)
    def test_timing(self, clock, connect):
        for market in ('DE', 'FR'):
            for delta, expected in [(0, True), (-5000, True), (-5001, False), (1000, False)]:
                sink = []
                room = context(market, connected_at=e.iso(NOW - 90000))
                room.start = NOW - 100000
                gift = msg()
                gift['data']['common']['createTime'] = str(NOW + delta)
                snapshot = dict(LIST, items=[dict(LIST['items'][0], activated_at=e.iso(NOW - 100000))])
                end = RuntimeError()
                end.rcvd = MagicMock(code=1000)
                ws = connect.return_value.__enter__.return_value
                ws.recv.side_effect = [json.dumps(dict(messages=[gift])), end]
                with tempfile.TemporaryDirectory() as tmp:
                    e.probe(room, 'test', 'dummy', control_dir=tmp, approved=lambda *_: True, reserve_once=lambda *_: True,
                            watchlist=lambda: snapshot, enqueue=lambda parts: sink.extend(parts) is None)
                event = sink[0]['events'][0]
                self.assertIs(event['realtime'], expected, (market, delta))
                self.assertIsNone(event['diamonds'])

    # --- 00: Nachlauf/Replay bleiben realtime=False ---
    def test_direktpfade_bleiben_nachtraeglich(self):
        room = context(connected_at=e.iso(NOW - 1000))
        out = room.convert(dict(messages=[msg()]), LIST, NOW)                       # Standard: kein Echtzeitpfad
        self.assertIs(out['events'][0]['realtime'], False)
        import inspect
        for fn in (e.Room.convert, e.EulerLauf.convert):
            self.assertIs(inspect.signature(fn).parameters['realtime'].default, False)


if __name__ == '__main__':
    unittest.main()
