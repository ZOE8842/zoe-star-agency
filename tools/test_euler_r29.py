"""Runde 29 (Codex v28: 2 P2): zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import collections
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import test_euler_r25 as R25  # noqa: E402

RAUM, RAUM2 = "7000000000000000001", "7000000000000000002"
META = {"market": "DE", "room_id": RAUM, "lauf": R25.LAUF, "watch_complete": True}
SCHL = ("DE", RAUM, "room_ws", R25.T0)
Frei = collections.namedtuple("Frei", "total used free")


class R29(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    # P2-1: zurueckgestellte Komponente mit doppelter Datei bleibt vollstaendig mergefaehig
    def test_doppelte_kopie_bei_zurueckstellung_ohne_quittung(self):
        R25.zwei_buendel(self.sp, "DE")
        (p1, _b1), _ = self.sp.offene()
        kopie = p1.with_name("0" * 19 + "1_" + S.NAME_RE.match(p1.name).group(2) + ".json")
        shutil.copy(p1, kopie)
        srv = R25.SchluesselServer()
        with patch("euler_spool.shutil.disk_usage", return_value=Frei(10, 10, 0)), \
                patch.object(self.sp, "min_frei", 1):
            erg = S.sende_offene(self.sp, srv)
        self.assertEqual(erg["zf_zurueckgestellt"], 3)
        self.assertEqual(list(self.sp.offen.glob("*.quittung")), [])     # nichts als "versucht" markiert
        self.assertNotIn(SCHL, srv.metrics)
        erg2 = S.sende_offene(self.sp, srv)
        self.assertTrue(S.import_ok(erg2), erg2)
        self.assertEqual((srv.metrics[SCHL].get("likes_total"), srv.metrics[SCHL].get("viewers_now")), (19, 7))

    def test_duplikat_mit_versuch_behaelt_quittung(self):
        """Gegenprobe: bei einer schon versuchten ID wird der Fortschritt wie bisher zusammengefuehrt."""
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(R25.basis("DE"), likes_total=1)]},), meta=dict(META)))
        (p, b), = self.sp.offene()
        q = S.leere_quittung(b["id"])
        q["versuche"] = 1
        self.sp.quittung_schreiben(p, q)
        kopie = p.with_name("0" * 19 + "1_" + b["id"] + ".json")
        shutil.copy(p, kopie)
        self.sp.sender_sperren()
        try:
            self.sp.offene()
        finally:
            self.sp.sender_freigeben()
        self.assertEqual(len(list(self.sp.offen.glob("*.quittung"))), 1)

    # P2-2: Ersatzteil mit Status "wiederholt" -> nie import_ok
    def _grosse_komponente(self):
        ev_a = [{"events": [R25.ev("DE", f"a{t}_{i}") for i in range(3)]} for t in range(7)]
        ev_b = [{"events": [R25.ev("DE", f"b{i}") for i in range(3)]}]
        a = tuple(ev_a) + ({"metrics": [dict(R25.basis("DE"), likes_total=19)]},)
        b = tuple(ev_b) + ({"metrics": [dict(R25.basis("DE"), viewers_now=7)]},)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(META)))
        teile, _z = S.teile_pruefen(tuple(ev_a + ev_b))       # erster Ersatz-Chunk: 8 Ereignisteile
        return S._hash(teile)

    def test_ersatzteil_wiederholt_nie_ok(self):
        bid = self._grosse_komponente()
        self.sp._status_setzen(bid, "wiederholt")
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(R25.basis("DE", RAUM2), likes_total=5)]},),
                                        meta=dict(META, room_id=RAUM2)))
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertFalse(S.import_ok(erg), erg)
        self.assertGreater(srv.aufrufe, 0)                     # Rest geht (keine Gesamtblockade)

    def test_ersatzteil_quarantaene_nie_ok(self):
        bid = self._grosse_komponente()
        self.sp._status_setzen(bid, "quarantaene")
        erg = S.sende_offene(self.sp, R25.SchluesselServer())
        self.assertFalse(S.import_ok(erg), erg)
        self.assertEqual(erg["zf_zurueckgestellt"], 2)

    def test_ersatzteil_bestaetigt_bleibt_fertig(self):
        bid = self._grosse_komponente()
        self.sp._status_setzen(bid, "bestaetigt")
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertTrue(S.import_ok(erg), erg)
        self.assertEqual((srv.metrics[SCHL].get("likes_total"), srv.metrics[SCHL].get("viewers_now")), (19, 7))


if __name__ == "__main__":
    unittest.main()
