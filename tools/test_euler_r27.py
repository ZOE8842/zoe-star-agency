"""Runde 27 (Codex v26: 2 P2): zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import os
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import test_euler_r25 as R25  # noqa: E402

RAUM = "7000000000000000001"
META = {"market": "DE", "room_id": RAUM, "lauf": R25.LAUF, "watch_complete": True}
SCHL = ("DE", RAUM, "room_ws", R25.T0)


def m(**kw):
    return ({"metrics": [dict(R25.basis("DE"), **kw)]},)


class R27(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    # P2-1: mehrstufige Ersetzung A+B -> M, M+C -> N; Abwertung von A erreicht N
    def test_abwertung_ueber_zwei_stufen(self):
        a, b, c = m(likes_total=10), m(viewers_now=7), m(likes_total=12)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(META)))
        self.assertEqual(self.sp.zusammenfuehren(), 1)
        self.assertTrue(self.sp.enqueue(c, meta=dict(META)))
        self.assertEqual(self.sp.zusammenfuehren(), 1)            # M + C -> N
        self.assertEqual(len(list(self.sp.offen.glob("*.json"))), 1)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META, watch_complete=False)))   # spaete Abwertung von A
        self.assertEqual(len(list(self.sp.offen.glob("*.json"))), 1)
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        # out51 P2 (Bauleitung 26.12.): die Abwertung von A erreicht N und bleibt im Spool erhalten, deshalb wird N
        # zurueckgehalten statt gesendet (frueher: gesendet, dann watch_unvollstaendig)
        self.assertEqual([b["meta"].get("watch_complete") for _p, b in self.sp.offene()], [False])
        self.assertEqual((erg["zurueckgehalten"], erg["offen"], erg["bestaetigt"], srv.aufrufe), (1, 1, 0, 0))
        self.assertFalse(S.import_ok(erg))

    def test_replay_ueber_zwei_stufen_dedupliziert(self):
        a, b, c = m(likes_total=10), m(viewers_now=7), m(likes_total=12)
        for x in (a, b):
            self.assertTrue(self.sp.enqueue(x, meta=dict(META)))
        self.sp.zusammenfuehren()
        self.assertTrue(self.sp.enqueue(c, meta=dict(META)))
        self.sp.zusammenfuehren()
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        srv = R25.SchluesselServer()
        self.assertTrue(S.import_ok(S.sende_offene(self.sp, srv)))
        self.assertEqual((srv.metrics[SCHL]["likes_total"], srv.metrics[SCHL]["viewers_now"]), (12, 7))

    # P2-2a: gueltiger Temp-Rest wird VOR dem Zusammenfuehren befoerdert
    def test_temp_rest_wird_vor_dem_merge_befoerdert(self):
        self.assertTrue(self.sp.enqueue(m(viewers_now=7), meta=dict(META)))
        (p, _b), = self.sp.offene()
        rest = p.with_name(f".{p.name}.1.2.tmp")                  # Temp-Rest eines abgebrochenen Umbenennens
        os.replace(p, rest)
        alt = time.time() - S.TMP_ALTER_S - 60
        os.utime(rest, (alt, alt))
        self.assertTrue(self.sp.enqueue(m(likes_total=19), meta=dict(META)))
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertTrue(S.import_ok(erg), erg)
        self.assertEqual((srv.metrics[SCHL].get("likes_total"), srv.metrics[SCHL].get("viewers_now")), (19, 7))

    def test_temp_rest_eines_ersetzten_originals_wird_nicht_wiederbelebt(self):
        a = m(likes_total=10)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        (p, _b), = self.sp.offene()
        kopie = p.read_bytes()
        self.assertTrue(self.sp.enqueue(m(likes_total=12), meta=dict(META)))
        self.sp.zusammenfuehren()
        rest = p.with_name(f".{p.name}.1.2.tmp")                  # alte Kopie von A taucht als Temp-Rest auf
        rest.write_bytes(kopie)
        alt = time.time() - S.TMP_ALTER_S - 60
        os.utime(rest, (alt, alt))
        srv = R25.SchluesselServer()
        self.assertTrue(S.import_ok(S.sende_offene(self.sp, srv)))
        self.assertEqual(srv.metrics[SCHL]["likes_total"], 12)
        self.assertEqual(list(self.sp.offen.glob("*.json")), [])

    # P2-2b: ein waehrend des Zusammenfuehrens eintreffendes Buendel geht nicht in den laufenden Versandbestand
    def test_spaeteres_buendel_bleibt_fuer_naechsten_lauf(self):
        self.assertTrue(self.sp.enqueue(m(likes_total=19), meta=dict(META)))
        self.assertTrue(self.sp.enqueue(m(likes_total=20), meta=dict(META)))
        faden = {}
        echt_gruppen = S.Spool._zf_gruppen
        echt_offene = S.Spool.offene

        def gruppen(selbst):
            n = echt_gruppen(selbst)
            t = threading.Thread(target=lambda: faden.update(ok=selbst.enqueue(m(viewers_now=7), meta=dict(META))))
            faden["t"] = t
            t.start()                                             # trifft in die Luecke vor dem Festlegen
            return n

        def offene(selbst, *a, **kw):
            t = faden.get("t")
            if t is not None:
                t.join(3)
            return echt_offene(selbst, *a, **kw)
        srv = R25.SchluesselServer()
        with patch.object(S.Spool, "_zf_gruppen", gruppen), patch.object(S.Spool, "offene", offene):
            erg = S.sende_offene(self.sp, srv)
        faden["t"].join(5)
        self.assertTrue(S.import_ok(erg), erg)                    # nur der festgelegte Stand wurde gesendet
        if faden.get("ok"):
            self.assertEqual(len(list(self.sp.offen.glob("*.json"))), 1)   # bleibt fuer den naechsten Lauf
            erg2 = S.sende_offene(self.sp, srv)
            self.assertFalse(S.import_ok(erg2))                   # Schluessel schon versandt: sichtbar degraded


if __name__ == "__main__":
    unittest.main()
