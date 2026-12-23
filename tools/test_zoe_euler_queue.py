"""EULER-QUEUE-0916: Uebergabe an die lokale Ablage (enqueue) und Importabgleich. Offline, kein Netz,
keine Schluessel. Zusatztests von Codex (0916) unveraendert uebernommen, dazu Abgleich und Fehlerwege von 00."""
import json, tempfile, unittest
from unittest.mock import patch, MagicMock
from test_zoe_euler import context, NOW, LIST, sample, msg
import zoe_euler as e


class QueueTest(unittest.TestCase):
    def test_failed(self):
        for sink in [lambda _: False, lambda _: 1, MagicMock(side_effect=RuntimeError('sensitive'))]:
            r = context()
            with self.assertRaisesRegex(e.EulerUngeprueft, '^queue_failed$'):
                r.convert(sample(), LIST, NOW, enqueue=sink)
            self.assertFalse(r.seen)
            self.assertEqual(len(r.convert(sample(), LIST, NOW, enqueue=lambda _: True)['events']), 2)

    def test_wrong(self):
        sink = MagicMock()
        frame = sample()
        frame['messages'][-1]['data']['common']['roomId'] = '9999'
        with self.assertRaisesRegex(RuntimeError, 'wrong_room'):
            context().convert(frame, LIST, NOW, enqueue=sink)
        context().convert({'messages': []}, LIST, NOW, enqueue=sink)
        sink.assert_not_called()

    @patch('websockets.sync.client.connect')
    @patch('zoe_euler.time.time_ns', return_value=NOW * 1000000)
    def test_handoff(self, clock, connect):
        for m in ['DE', 'FR']:
            frames = []
            ws = connect.return_value.__enter__.return_value
            end = RuntimeError()
            end.rcvd = MagicMock(code=1000)
            ws.recv.side_effect = [json.dumps(sample()), json.dumps({'messages': [msg()]}), end]
            with tempfile.TemporaryDirectory() as tmp:
                report = e.probe(context(m), 'test', 'dummy', control_dir=tmp, approved=lambda *_: True,
                                 reserve_once=lambda *_: True, watchlist=lambda: LIST,
                                 enqueue=lambda parts: frames.append(parts) is None)
            self.assertEqual(report['ereignisse'], 2)
            self.assertEqual(len(frames), 1)
            events, metrics = frames[0]
            self.assertEqual([x['kind'] for x in events['events']], ['gift', 'visit'])
            self.assertEqual(metrics['metrics'][0]['market'], m)
            self.assertNotIn('secUid', json.dumps(frames))

    # --- 00: Ergaenzungen ---
    def test_ausnahmetext_nie_weiter(self):
        r = context()
        with self.assertRaises(e.EulerUngeprueft) as ctx:
            r.convert(sample(), LIST, NOW, enqueue=MagicMock(side_effect=RuntimeError('C:/geheim/schluessel=abc')))
        self.assertEqual(str(ctx.exception), 'queue_failed')
        self.assertIn('queue_failed', e.FESTE_GRUENDE)

    def test_abgleich(self):
        teile = ({'events': [1, 2]}, {'metrics': [1]})
        ok = e.import_abgleich(teile, [{'written': {'events': 2}}, {'written': {'metrics': 1}}], watch_complete=True)
        self.assertTrue(ok['ok'])
        self.assertEqual((ok['gesendet'], ok['angenommen'], ok['verworfen']), ({'events': 2, 'metrics': 1}, {'events': 2, 'metrics': 1}, 0))
        faelle = [
            ([{'written': {'events': 2}}, {'written': {'metrics': 1}}], False),                       # Watchlist unvollstaendig
            ([{'written': {'events': 1}, 'events_rejected': 1}, {'written': {'metrics': 1}}], True),  # verworfen
            ([{'written': {'events': 2}}], True),                                                     # Antwort fehlt
            ([{'written': {'events': 0}}, {'written': {'metrics': 0}}], True),                        # nichts angenommen
            ([{'written': {'events': 5}}, {'written': {'metrics': 1}}], True),                        # mehr als gesendet
            ([{'error': 'sync failed'}, {'written': {'metrics': 1}}], True),                          # Serverfehler
        ]
        for antworten, watch in faelle:
            self.assertFalse(e.import_abgleich(teile, antworten, watch_complete=watch)['ok'], antworten)
        self.assertFalse(e.import_abgleich((), (), watch_complete=True)['ok'])


if __name__ == '__main__':
    unittest.main()
