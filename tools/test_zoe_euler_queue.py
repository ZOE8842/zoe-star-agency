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

    def test_abgleich_streng(self):
        teile = ({'events': [{'market': 'DE', 'room_id': '1'}] * 2}, {'metrics': [{'market': 'DE', 'room_id': '1'}]})
        gut = [{'written': {'events': 2}}, {'written': {'metrics': 1}}]
        ok = e.import_abgleich(teile, gut, watch_complete=True)
        self.assertTrue(ok['ok'])
        self.assertEqual((ok['gesendet'], ok['angenommen'], ok['raeume']), ({'events': 2, 'metrics': 1}, {'events': 2, 'metrics': 1}, [('DE', '1')]))
        schlecht = [
            (gut, False),                                                                   # Watchlist im Lauf unvollstaendig
            ([{'written': {'events': 1}}, {'written': {'metrics': 1}}], True),              # Teilimport ohne rejected (Raum fehlt)
            ([{'written': {'events': 0}}, {'written': {'metrics': 0}}], True),              # Duplikat/nichts angenommen
            ([{'written': {'events': 2}}], True),                                           # Antwort fehlt
            ([{'written': {'events': 2}}, {'written': {'events': 2}}, {'written': {'metrics': 1}}], True),  # doppelt
            ([{'written': {'metrics': 1}}, {'written': {'events': 2}}], True),              # vertauscht
            ([{'written': {'events': -5}}, {'written': {'metrics': 1}}], True),             # negativ
            ([{'written': {'events': '2'}}, {'written': {'metrics': 1}}], True),            # String
            ([{'written': {'events': True}}, {'written': {'metrics': 1}}], True),           # bool
            ([{'written': {'events': 2}, 'events_rejected': '1'}, {'written': {'metrics': 1}}], True),   # rejected als String
            ([{'written': {'events': 2}, 'events_rejected': 0}, {'written': {'metrics': 1}}], True),     # jedes *_rejected
            ([{'error': 'sync failed', 'written': {'events': 2}}, {'written': {'metrics': 1}}], True),   # Serverfehler
            ([{'written': {'events': 5}}, {'written': {'metrics': 1}}], True),              # mehr als gesendet
        ]
        for antworten, watch in schlecht:
            self.assertFalse(e.import_abgleich(teile, antworten, watch_complete=watch)['ok'], antworten)
        self.assertFalse(e.import_abgleich((), (), watch_complete=True)['ok'])

    def test_seen_nach_erfolg(self):
        r = context()
        r.convert(sample(), LIST, NOW, enqueue=lambda _: True)
        self.assertTrue(r.seen)

    def test_haengende_ablage(self):
        import threading
        stop = threading.Event()
        r = context()
        with patch.object(e, 'ENQUEUE_FRIST_S', 0.2):
            with self.assertRaisesRegex(e.EulerUngeprueft, '^queue_failed$'):
                r.convert(sample(), LIST, NOW, enqueue=lambda _: stop.wait(5))
        stop.set()
        self.assertFalse(r.seen)

    def test_watch_lauf(self):
        r = context()
        r.convert(sample(), dict(LIST, count=2), NOW)           # unvollstaendige Watchlist in einem Buendel
        r.convert(sample(), LIST, NOW)
        self.assertTrue(r.watch_complete)
        self.assertFalse(r.watch_complete_lauf)

    def test_euler_einmal_ohne_ablage(self):
        with tempfile.TemporaryDirectory() as tmp, patch('websockets.sync.client.connect') as connect:
            e.VersuchsBuch(__import__('pathlib').Path(tmp) / 'versuche.json').anlegen()
            out = e.euler_einmal(context(), 'test', 'dummy', control_dir=tmp, approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True)
            self.assertEqual(out, {'zustand': 'euler_ungeprueft', 'grund': 'no_queue'})
            connect.assert_not_called()
            import os
            self.assertEqual(os.listdir(tmp), ['versuche.json'])  # kein Versuch, keine Sperre, kein Lock
        row = e.health_row('DE', out['zustand'], NOW, grund=out['grund'])
        self.assertEqual((row['state'], row['last_error_kind']), ('degraded', 'no_queue'))   # kein Rueckweg

    @patch('websockets.sync.client.connect')
    @patch('zoe_euler.time.time_ns', return_value=NOW * 1000000)
    def test_echter_halt_nach_queue_failed(self, clock, connect):
        # ECHTER Weg: euler_einmal -> queue_failed -> euler_sperren(z) -> naechster Lauf meldet euler_halt
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = [json.dumps(sample())]
        with tempfile.TemporaryDirectory() as tmp:
            buch = e.VersuchsBuch(__import__('pathlib').Path(tmp) / 'versuche.json')
            buch.anlegen()
            erst = e.euler_einmal(context(), 'test', 'dummy', control_dir=tmp, approved=lambda *_: True,
                                  watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: False)
            self.assertEqual((erst['zustand'], erst['grund']), ('euler_ungeprueft', 'queue_failed'))
            self.assertEqual(e.sperrgrund(tmp), 'euler_halt')
            zweit = e.euler_einmal(context(), 'test', 'dummy', control_dir=tmp, approved=lambda *_: True,
                                   watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual((zweit['zustand'], zweit['sperre']), ('lokale_startsperre', 'euler_halt'))
            row = e.health_row('DE', zweit['zustand'], NOW, grund=zweit['grund'], sperre=zweit['sperre'])
            self.assertEqual((row['state'], row['last_error_kind']), ('blocked', 'euler_halt'))

    def test_sperrgrund_failclosed(self):
        import os
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(e.sperrgrund(tmp), 'euler_halt')           # fehlendes Buch: fail-closed
            e.VersuchsBuch(__import__('pathlib').Path(tmp) / 'versuche.json').anlegen()
            self.assertIsNone(e.sperrgrund(tmp))
            for z in ('euler_ungeprueft', 'euler_abgelehnt', 'halt_nicht_gespeichert', 'queue_failed'):
                with tempfile.TemporaryDirectory() as t2:
                    e.VersuchsBuch(__import__('pathlib').Path(t2) / 'versuche.json').anlegen()
                    e.euler_sperren(t2, z)
                    self.assertEqual(e.sperrgrund(t2), 'euler_halt', z)
        with tempfile.TemporaryDirectory() as tmp:                  # Halt nur im Versuchsbuch (Sperrdatei scheiterte)
            open(os.path.join(tmp, 'versuche.json.halt'), 'w').write('euler_abgelehnt')
            self.assertEqual(e.sperrgrund(tmp), 'euler_halt')
        with tempfile.TemporaryDirectory() as tmp:                  # leere Sperrdatei -> automatischer Halt
            e.VersuchsBuch(__import__('pathlib').Path(tmp) / 'versuche.json').anlegen()
            open(os.path.join(tmp, 'GESPERRT.txt'), 'w').close()
            self.assertEqual(e.sperrgrund(tmp), 'euler_halt')
        with tempfile.TemporaryDirectory() as tmp:                  # GESPERRT.txt ist ein Ordner -> Lesefehler
            os.mkdir(os.path.join(tmp, 'GESPERRT.txt'))
            self.assertEqual(e.sperrgrund(tmp), 'euler_halt')
        with tempfile.TemporaryDirectory() as tmp:                  # von Hand
            e.VersuchsBuch(__import__('pathlib').Path(tmp) / 'versuche.json').anlegen()
            open(os.path.join(tmp, 'GESPERRT.txt'), 'w', encoding='utf-8').write('von Hand gesperrt\n')
            self.assertEqual(e.sperrgrund(tmp), 'lokal')
        self.assertEqual(e.sperrgrund('Z:/gibt/es/nicht'), 'euler_halt')   # Lesefehler -> fail-closed
        halt = e.health_row('DE', 'lokale_startsperre', NOW, sperre='euler_halt')
        self.assertEqual((halt['state'], halt['last_error_kind']), ('blocked', 'euler_halt'))
        lok = e.health_row('DE', 'lokale_startsperre', NOW, grund='locked_or_unauthorized', sperre='lokal')
        self.assertEqual((lok['state'], lok['last_error_kind']), ('degraded', 'lokale_startsperre'))
        ab = e.health_row('DE', 'euler_abgelehnt', NOW, grund='lokale_startsperre')
        self.assertEqual((ab['state'], ab['last_error_kind']), ('blocked', 'euler_abgelehnt'))

    def test_frist_aus_restzeit(self):
        import threading, time as _t
        stop = threading.Event()
        r = context()
        t0 = _t.monotonic()
        with self.assertRaisesRegex(e.EulerUngeprueft, '^queue_failed$'):
            r.convert(sample(), LIST, NOW, enqueue=lambda _: stop.wait(5), enqueue_frist_s=0.1)
        stop.set()
        self.assertLess(_t.monotonic() - t0, 1.0)                    # nicht die vollen 5 s

    def test_sperrart_unbekannt_nie_rueckweg(self):
        row = e.health_row('DE', 'lokale_startsperre', NOW)
        self.assertEqual((row['state'], row['last_error_kind']), ('blocked', 'sperre_unbekannt'))

    def test_no_queue_ueberdeckt_halt_nicht(self):
        with tempfile.TemporaryDirectory() as tmp:
            e.VersuchsBuch(__import__('pathlib').Path(tmp) / 'versuche.json').anlegen()
            e.euler_sperren(tmp, 'euler_abgelehnt')
            out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True)
            self.assertEqual(out, {'zustand': 'lokale_startsperre', 'grund': 'no_queue', 'sperre': 'euler_halt'})

    @patch('websockets.sync.client.connect')
    @patch('zoe_euler.time.time_ns', return_value=NOW * 1000000)
    def test_probe_reserve_und_volle_ablagefrist(self, clock, connect):
        # Stand 07ee60c-Befunde: probe kuerzt die Ablage NICHT (volle eigene Frist); Lesen endet eine Reserve vorher
        gesehen = []
        echt = e._enqueue_mit_frist

        def spion(enqueue, teile, frist_s=None, bis=None):
            gesehen.append(bis)
            return echt(enqueue, teile, frist_s, bis)
        ws = connect.return_value.__enter__.return_value
        end = RuntimeError(); end.rcvd = MagicMock(code=1000)
        ws.recv.side_effect = [json.dumps(sample()), end]
        with patch.object(e, '_enqueue_mit_frist', spion), tempfile.TemporaryDirectory() as tmp:
            e.probe(context(), 't', 'd', control_dir=tmp, approved=lambda *_: True, reserve_once=lambda *_: True,
                    watchlist=lambda: LIST, enqueue=lambda _: True)
        self.assertEqual(len(gesehen), 1)
        self.assertIsNone(gesehen[0])   # Befund 07ee60c: Ablage nie durch die Gesamtfrist gekuerzt
        src = open(e.__file__, encoding='utf-8').read()
        self.assertIn('lese_ende = until - (ENQUEUE_RESERVE_S if enqueue is not None else 0)', src)

    @patch('websockets.sync.client.connect')
    @patch('zoe_euler.time.time_ns', return_value=NOW * 1000000)
    def test_spaeter_frame_hat_volle_ablagefrist(self, clock, connect):
        # Pruefer-A P2 / Codex P2 (07ee60c): Frame GENAU am Lese-Ende, danach langsame Verarbeitung (approved 2 s).
        # Die Ablage bekommt trotzdem die volle Frist (keine Kuerzung) -> kein falscher Dauer-Halt.
        self.assertGreaterEqual(e.ENQUEUE_RESERVE_S, e.ENQUEUE_FRIST_S + 1)
        t = [1000.0]
        start = t[0]
        frist = 60
        lese_ende = start + frist - 2 - e.ENQUEUE_RESERVE_S
        geliefert = []
        fristen = []

        def mono():
            return t[0]

        def recv(timeout):
            if not geliefert and t[0] + timeout >= lese_ende - 0.5:
                t[0] = lese_ende - 0.01            # Frame kommt 10 ms vor dem Lese-Ende
                geliefert.append(1)
                return json.dumps(sample())
            t[0] += timeout
            raise TimeoutError()

        def langsam(*_):
            if geliefert:
                t[0] += 2.0                         # langsame Freigabepruefung nach dem Empfang
            return True

        def spion(enqueue, teile, frist_s=None, bis=None):
            fristen.append((frist_s, bis))
            return True
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = recv
        with patch.object(e, '_enqueue_mit_frist', spion), patch('zoe_euler.time.monotonic', side_effect=mono), \
                tempfile.TemporaryDirectory() as tmp:
            out = e.probe(context(), 't', 'd', control_dir=tmp, approved=langsam, reserve_once=lambda *_: True,
                          watchlist=lambda: LIST, enqueue=lambda _: True, frist_s=frist)
        self.assertEqual(len(fristen), 1)
        self.assertEqual(fristen[0], (None, None))     # volle eigene Frist, keine Kuerzung durch die Gesamtfrist
        self.assertEqual(out['zustand'], 'verbunden')

    def test_bis_in_vergangenheit(self):
        import time as _t
        r = context()
        with self.assertRaisesRegex(e.EulerUngeprueft, '^queue_failed$'):
            r.convert(sample(), LIST, NOW, enqueue=lambda _: _t.sleep(0.2) or True, enqueue_bis=_t.monotonic() - 1)
        self.assertFalse(r.seen)

    def test_kontrollordner_und_freigabe_failclosed(self):
        import os
        with tempfile.TemporaryDirectory() as tmp:
            e.VersuchsBuch(__import__('pathlib').Path(tmp) / 'versuche.json').anlegen()
            def kaputt(*_):
                raise RuntimeError('freigabedatei nicht lesbar')
            out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=kaputt, watchlist=lambda: LIST,
                                 kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual(out, {'zustand': 'lokale_startsperre', 'grund': 'locked_or_unauthorized', 'sperre': 'euler_halt'})
            out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=lambda *_: False, watchlist=lambda: LIST,
                                 kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual(out['sperre'], 'lokal')                       # bewusste Nicht-Freigabe
            with patch('pathlib.Path.iterdir', side_effect=PermissionError('x')):          # iterdir-Zweig
                out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=lambda *_: True, watchlist=lambda: LIST,
                                     kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual(out, {'zustand': 'lokale_startsperre', 'grund': 'kontrollordner', 'sperre': 'euler_halt'})
            for komisch in (None, 1, 'ja'):                                                    # kein bool
                out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=lambda *_, k=komisch: k,
                                     watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
                self.assertEqual(out['sperre'], 'euler_halt', komisch)
            out = e.euler_einmal(context(), 't', 'd', control_dir='\\\\server\\share\\zoe_euler', approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual(out['grund'], 'kontrollordner')                                   # UNC abgewiesen
            # verwaiste instanz.lock bei automatischem Halt: Halt bleibt sichtbar
            open(os.path.join(tmp, 'instanz.lock'), 'w').close()
            e.euler_sperren(tmp, 'euler_abgelehnt')
            out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=lambda *_: True, watchlist=lambda: LIST,
                                 kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual(out, {'zustand': 'lokale_startsperre', 'grund': 'andere_instanz', 'sperre': 'euler_halt'})
            os.remove(os.path.join(tmp, 'instanz.lock'))
            os.remove(os.path.join(tmp, 'GESPERRT.txt'))
            with patch('os.open', side_effect=PermissionError('x')):
                out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=lambda *_: True, watchlist=lambda: LIST,
                                     kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual(out, {'zustand': 'lokale_startsperre', 'grund': 'kontrollordner', 'sperre': 'euler_halt'})
            self.assertNotIn('instanz.lock', os.listdir(tmp))

    @patch('websockets.sync.client.connect')
    @patch('zoe_euler.time.time_ns', return_value=NOW * 1000000)
    def test_guard_freigabe_ungueltig_haelt(self, clock, connect):
        # Codex/Pruefer P2 (9b39f5d): erst True, im laufenden guard None -> Halt (kein Rueckweg)
        ws = connect.return_value.__enter__.return_value
        ws.recv.side_effect = [json.dumps(sample())]
        for spaeter, zustand in ((None, 'euler_ungeprueft'), (1, 'euler_ungeprueft'), (False, 'lokale_startsperre')):
            werte = iter([True, True, spaeter, spaeter, spaeter])
            with tempfile.TemporaryDirectory() as tmp:
                e.VersuchsBuch(__import__('pathlib').Path(tmp) / 'versuche.json').anlegen()
                ws.recv.side_effect = [json.dumps(sample())]
                out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=lambda *_: next(werte, spaeter),
                                     watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
                self.assertEqual(out['zustand'], zustand, spaeter)
                if spaeter is None or spaeter == 1:
                    self.assertEqual(out['grund'], 'freigabe_ungueltig')
                    self.assertEqual(e.sperrgrund(tmp), 'euler_halt')

    @patch('websockets.sync.client.connect')
    @patch('zoe_euler.time.time_ns', return_value=NOW * 1000000)
    def test_guard_im_empfangspfad(self, clock, connect):
        # Codex/Pruefer-A P3 (3b5f762): ungueltiger Wert erst IN der Leseschleife (nach dem ersten Frame)
        ws = connect.return_value.__enter__.return_value
        for spaeter, zustand, grund in ((None, 'euler_ungeprueft', 'freigabe_ungueltig'),
                                        (False, 'lokale_startsperre', 'stopped')):
            werte = iter([True, True, True, True, spaeter])   # Codex P3: erst nach dem ersten Frame
            with tempfile.TemporaryDirectory() as tmp:
                e.VersuchsBuch(__import__('pathlib').Path(tmp) / 'versuche.json').anlegen()
                ws.recv.reset_mock()
                ws.recv.side_effect = [json.dumps(sample()), json.dumps(sample()), json.dumps(sample())]
                ablage = MagicMock(return_value=True)
                out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=lambda *_: next(werte, spaeter),
                                     watchlist=lambda: LIST, kontingent=lambda: True, enqueue=ablage)
                self.assertEqual((out['zustand'], out['grund']), (zustand, grund), spaeter)
                self.assertGreaterEqual(ws.recv.call_count, 1)
                ablage.assert_not_called()   # Codex P3 (b8de801): Frame nach entzogener Freigabe nie abgelegt
                self.assertEqual(e.sperrgrund(tmp), 'euler_halt' if spaeter is None else None)

    @patch('websockets.sync.client.connect')
    @patch('zoe_euler.time.time_ns', return_value=NOW * 1000000)
    def test_freigabe_ausnahme_ist_keine_euler_ablehnung(self, clock, connect):
        # Pruefer-B P3 (3b5f762): Ausnahme aus approved() mit .response.status_code=403 ist KEIN Euler-403
        ws = connect.return_value.__enter__.return_value
        class Fremd(Exception):
            response = MagicMock(status_code=403)
        zaehler = {'n': 0}
        def freigabe(*_):
            zaehler['n'] += 1
            if zaehler['n'] > 3:
                raise Fremd('geheim')
            return True
        with tempfile.TemporaryDirectory() as tmp:
            e.VersuchsBuch(__import__('pathlib').Path(tmp) / 'versuche.json').anlegen()
            ws.recv.side_effect = [json.dumps(sample()), json.dumps(sample())]
            out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=freigabe,
                                 watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual((out['zustand'], out['grund']), ('euler_ungeprueft', 'freigabe_ungueltig'))
            self.assertEqual(e.sperrgrund(tmp), 'euler_halt')

    @patch('websockets.sync.client.connect')
    @patch('zoe_euler.time.time_ns', return_value=NOW * 1000000)
    def test_ordner_weg_im_lauf_haelt(self, clock, connect):
        # Pruefer-B P2 (3b5f762): Kontrollordner verschwindet/unlesbar im Lauf -> KEIN Rueckweg (kein "stopped")
        import pathlib
        ws = connect.return_value.__enter__.return_value
        echt = pathlib.Path.is_dir
        for art in ('fehlt', 'unlesbar'):
            with tempfile.TemporaryDirectory() as tmp:
                e.VersuchsBuch(pathlib.Path(tmp) / 'versuche.json').anlegen()
                ws.recv.side_effect = [json.dumps(sample()), json.dumps(sample())]
                zaehler = {'n': 0}
                def freigabe(*_):
                    zaehler['n'] += 1
                    return True
                echt_iter = pathlib.Path.iterdir
                def is_dir(p):
                    return False if (art == 'fehlt' and zaehler['n'] >= 3) else echt(p)
                def iterdir(p):
                    if art == 'unlesbar' and zaehler['n'] >= 3:
                        raise OSError(21, 'nicht bereit')
                    return echt_iter(p)
                with patch('pathlib.Path.is_dir', is_dir), patch('pathlib.Path.iterdir', iterdir):
                    out = e.euler_einmal(context(), 't', 'd', control_dir=tmp, approved=freigabe,
                                         watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
                self.assertEqual((out['zustand'], out['grund']), ('euler_ungeprueft', 'kontrollordner'), art)
                self.assertEqual(e.sperrgrund(tmp), 'euler_halt', art)   # Ordner wieder da: Halt liegt

    def test_unc_ohne_dateizugriff(self):
        # Pruefer-A P3 (3b5f762): UNC wird VOR jedem Dateizugriff abgewiesen (kein os.open, kein Netz)
        with patch('os.open') as oeffnen, patch('pathlib.Path.is_dir', return_value=True):
            for pfad in ('\\\\server\\share\\z', '//server/share/z', '/\\server\\share\\z'):
                out = e.euler_einmal(context(), 't', 'd', control_dir=pfad, approved=lambda *_: True,
                                     watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
                self.assertEqual(out['grund'], 'kontrollordner', pfad)
            oeffnen.assert_not_called()

    def test_bytes_pathlike_fail_closed(self):
        # Pruefer-B P3 (3b5f762): __fspath__ liefert bytes -> Ergebnis kontrollordner statt Ausnahme
        class B:
            def __fspath__(self):
                return b'C:/x'
        out = e.euler_einmal(context(), 't', 'd', control_dir=B(), approved=lambda *_: True,
                             watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
        self.assertEqual(out, {'zustand': 'lokale_startsperre', 'grund': 'kontrollordner', 'sperre': 'euler_halt'})

    def test_unc_varianten_und_typ(self):
        for pfad in ('\\\\server\\share\\z', '//server/share/z', '/\\server\\share\\z', '\\/server/share/z',
                     '\\\\?\\UNC\\server\\share\\z'):
            with patch('pathlib.Path.is_dir', return_value=True):       # Netz nie anfragen; Abweisung nur durch die Pruefung
                out = e.euler_einmal(context(), 't', 'd', control_dir=pfad, approved=lambda *_: True,
                                     watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual(out, {'zustand': 'lokale_startsperre', 'grund': 'kontrollordner', 'sperre': 'euler_halt'}, pfad)
        for typ in (None, b'C:/x', 5):
            out = e.euler_einmal(context(), 't', 'd', control_dir=typ, approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual(out['grund'], 'kontrollordner', typ)

if __name__ == '__main__':
    unittest.main()
