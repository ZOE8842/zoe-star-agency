import io
import unittest
from unittest.mock import patch
import av
import numpy as np
import scout_precheck as m


class TestScout(unittest.TestCase):
    def sample(self, values):
        data = io.BytesIO()
        with av.open(data, 'w', format='mp4') as container:
            stream = container.add_stream('mpeg4', rate=4)
            stream.width, stream.height = 128, 72
            stream.pix_fmt = 'yuv420p'
            for v in values:
                frame = av.VideoFrame.from_ndarray(np.full((72,128,3),v,np.uint8),format='rgb24')
                for packet in stream.encode(frame):
                    container.mux(packet)
            for packet in stream.encode():
                container.mux(packet)
        frames, audio = m.decode(data.getvalue(), 'mp4')
        self.assertEqual(m.speech(audio, None), 'unknown')
        return m.visual(frames)

    def test_still(self):
        self.assertEqual(self.sample([125]*60), 'still_review')

    def test_black(self):
        self.assertEqual(self.sample([0]*60), 'black_review')

    def test_loop(self):
        self.assertEqual(self.sample([20,60,90,120,150]*12), 'loop_review')

    def test_short(self):
        self.assertEqual(self.sample([125]*59), 'unknown')

    def test_change(self):
        self.assertEqual(self.sample([40]*45+[160]*15), 'changing')

    def test_invalid(self):
        for fmt,data in [('mp4',b''),('hls',b'x'),('flv',bytes(m.MAX_BYTES+1)),('mp4',b'invalid')]:
            with self.assertRaises((ValueError,av.error.FFmpegError)):
                m.decode(data,fmt)

    def test_silence(self):
        self.assertEqual(m.speech(np.zeros(m.RATE*15,np.float32),object()),'unknown')

    def test_labels(self):
        for img in ('still_review','loop_review','black_review','unknown'):
            for lang in ('ar','mixed','other','unknown'):
                result = m.assess(img,lang)
                self.assertTrue(result['review'])
                expected = [] if img == 'unknown' else ['zoe_' + img]
                if lang == 'ar':
                    expected.append('zoe_ar_sample')
                self.assertEqual(result['labels'], expected)
        self.assertEqual(m.assess('changing','fr',True)['labels'],['zoe_game_confirmed','zoe_fr_sample'])
        self.assertEqual(m.assess('changing','de')['labels'],['zoe_de_sample'])
        for lang in ('de','fr','ar','mixed','other','unknown'):
            self.assertFalse([l for l in m.assess('changing',lang)['labels'] if l.startswith('zoe_speech_')], lang)
        self.assertEqual(m.assess('changing','ar',1)['labels'],['zoe_ar_sample'])

    def test_vad_ohne_polster(self):
        # Codex-P2: VAD wird ohne speech_pad_ms aufgerufen; 1,9 s erkannte Sprache je Fenster reichen nicht
        from unittest.mock import Mock
        calls = []
        def vad(part, **kw):
            calls.append(kw)
            return [dict(start=0, end=int(m.RATE * 1.9))]
        with patch('faster_whisper.vad.get_speech_timestamps', side_effect=vad):
            model = Mock()
            self.assertEqual(m.speech(np.zeros(m.RATE*15, np.float32), model), 'unknown')
            model.detect_language.assert_not_called()
        self.assertEqual(calls[0], {'speech_pad_ms': 0})
    def test_merge_labels(self):
        # neu/backstage/fr_suche bleiben, alte zoe_* fallen weg, hoechstens 10
        old = ['x1','neu','zoe_still_review','x2','backstage','x3','x4','x5','x6','fr_suche']
        out = m.merge_labels(old, ['zoe_ar_sample','zoe_black_review','zoe_de_sample','zoe_loop_review'])
        self.assertEqual(len(out), 10)
        self.assertEqual(out[:3], ['neu','backstage','fr_suche'])
        self.assertNotIn('zoe_still_review', out)
        self.assertIn('zoe_ar_sample', out)
        self.assertEqual(m.merge_labels(None, None), [])
        self.assertEqual(len(m.merge_labels(['a%d' % i for i in range(20)], ['zoe_de_sample'])), 10)
        # Pruefer-P2: V1-Signale anderer Quellen bleiben, alte Probe-Namen fallen weg
        self.assertEqual(m.merge_labels(['zoe_speech_ar_only','neu'], ['zoe_de_sample']), ['neu','zoe_speech_ar_only','zoe_de_sample'])
        # Codex 0744: widerspruechliche Altmarkierung (ar_only + speech_de/fr) wird komplett neutralisiert,
        # damit nach dem Merge kein "Nur Arabisch" entsteht (sechs Konfliktfaelle)
        def reasons(labels):   # Nachbildung von scoutReasons (lib/zoe-ui/model.ts), nur Sprachteil
            return 'zoe_speech_ar_only' in labels and 'zoe_speech_de' not in labels and 'zoe_speech_fr' not in labels
        for old in (['zoe_speech_de'], ['zoe_speech_fr'], ['zoe_speech_de','zoe_speech_fr']):
            for fresh in ([], ['zoe_still_review']):
                before = ['neu','zoe_speech_ar_only'] + old
                out = m.merge_labels(before, fresh)
                self.assertFalse(reasons(before))
                self.assertFalse(reasons(out), (old, fresh, out))
                self.assertEqual(out, ['neu'] + fresh, (old, fresh))
        full = m.merge_labels(['zoe_static_confirmed'] + ['a%d' % i for i in range(9)], ['zoe_de_sample','zoe_speech_ar_only'])
        self.assertEqual(full[:2], ['zoe_static_confirmed','zoe_de_sample'])
        self.assertNotIn('zoe_speech_ar_only', m.merge_labels([], ['zoe_speech_ar_only']))   # Probe erzeugt keine V1-Signale
        # Pruefer-P3: String ist keine Liste
        self.assertEqual(m.merge_labels('neu', ['zoe_de_sample']), ['zoe_de_sample'])
    def test_language_consensus(self):
        from unittest.mock import Mock
        with patch('faster_whisper.vad.get_speech_timestamps',return_value=[dict(start=0,end=m.RATE*3)]):
            for codes,prob,result in [(['fr']*3,.98,'fr'),(['ar']*3,.98,'ar'),(['ar','de','ar'],.99,'mixed'),(['de']*3,.72,'unknown')]:
                model=Mock()
                model.detect_language.side_effect=[(code,prob,[]) for code in codes]
                self.assertEqual(m.speech(np.zeros(m.RATE*15,np.float32),model),result)


if __name__ == '__main__':
    unittest.main()
