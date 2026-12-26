"""Runde 26 (Codex v25: 3 P2 im Zusammenfuehrungspfad): zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import sys
import tempfile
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


class R26(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    def json_dateien(self):
        return sorted(p.name for p in self.sp.offen.glob("*.json"))

    def abwertung_zurueckgehalten(self, erg, srv):
        # out51 P2 (Bauleitung 26.12.): die Abwertung (watch_complete False) bleibt im Spool erhalten, deshalb wird
        # das Buendel zurueckgehalten statt gesendet (frueher: gesendet, danach watch_unvollstaendig)
        self.assertEqual([b["meta"].get("watch_complete") for _p, b in self.sp.offene()], [False])
        self.assertEqual((erg["zurueckgehalten"], erg["offen"], erg["bestaetigt"], erg["watch_unvollstaendig"]),
                         (1, 1, 0, 0))
        self.assertEqual(srv.aufrufe, 0)
        self.assertFalse(S.import_ok(erg))

    # P2-1: Komponente passt nicht in EIN Buendel -> trotzdem zusammengefuehrt (auf mehrere Buendel verteilt)
    def test_grosse_komponente_wird_verteilt_nie_original_versand(self):
        for b in (0, 1):
            evs = [R25.ev("DE", f"{b}_{i}") for i in range(8000)]
            teile = tuple({"events": evs[i:i + 2000]} for i in range(0, 8000, 2000)) + (
                {"metrics": [dict(R25.basis("DE"), **({"likes_total": 19} if b == 0 else {"viewers_now": 7}))]},)
            self.assertTrue(self.sp.enqueue(teile, meta=dict(META)))
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertTrue(S.import_ok(erg), erg)
        self.assertEqual((srv.metrics[SCHL].get("likes_total"), srv.metrics[SCHL].get("viewers_now")), (19, 7))
        self.assertEqual(len(srv.events), 16000)

    def test_unbeteiligtes_buendel_bleibt_unveraendert(self):
        R25.zwei_buendel(self.sp, "DE")
        anders = dict(R25.basis("DE"), measured_at="2026-12-23T12:00:01.000Z", likes_total=3)
        self.assertTrue(self.sp.enqueue(({"metrics": [anders]},), meta=dict(META)))
        vorher = {p.name: p.read_bytes() for p in self.sp.offen.glob("*.json")}
        self.sp.zusammenfuehren()
        nachher = {p.name: p.read_bytes() for p in self.sp.offen.glob("*.json")}
        unbeteiligt = [n for n, d in vorher.items() if b'"likes_total":3' in d]
        self.assertEqual(len(unbeteiligt), 1)
        self.assertEqual(nachher.get(unbeteiligt[0]), vorher[unbeteiligt[0]])
        self.assertEqual(len(nachher), 2)                       # 1 zusammengefuehrt + 1 unbeteiligt

    # P2-2: erneutes enqueue eines Originals nach dem Zusammenfuehren -> kein neues Buendel, kein Ueberschreiben
    def test_replay_eines_originals_nach_merge(self):
        a = ({"metrics": [dict(R25.basis("DE"), likes_total=10)]},)
        b = ({"metrics": [dict(R25.basis("DE"), likes_total=12)]},)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(META)))
        self.assertEqual(self.sp.zusammenfuehren(), 1)
        self.assertEqual(len(self.json_dateien()), 1)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))   # verspaetete Wiederholung
        self.assertEqual(len(self.json_dateien()), 1)
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertTrue(S.import_ok(erg), erg)
        self.assertEqual(srv.metrics[SCHL]["likes_total"], 12)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))   # auch nach dem Versand: dedupliziert
        self.assertEqual(self.json_dateien(), [])

    def test_replay_mit_abwertung_wird_weitergereicht(self):
        a = ({"metrics": [dict(R25.basis("DE"), likes_total=10)]},)
        b = ({"metrics": [dict(R25.basis("DE"), viewers_now=7)]},)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(META)))
        self.sp.zusammenfuehren()
        self.assertTrue(self.sp.enqueue(a, meta=dict(META, watch_complete=False)))
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.abwertung_zurueckgehalten(erg, srv)   # out51 P2 (Bauleitung 26.12.): frueher watch_unvollstaendig

    # P2-3: offenes Journal + Abwertung eines noch liegenden Originals geht nicht verloren
    def test_offenes_journal_abwertung_bleibt(self):
        R25.zwei_buendel(self.sp, "DE")
        echt = Path.unlink
        z = {"n": 0}

        def loeschen(selbst, *a, **kw):
            if selbst.parent == self.sp.offen and selbst.suffix == ".json" and z["n"] == 0:
                z["n"] += 1
                raise PermissionError(32, "belegt")             # Original laesst sich nicht loeschen
            return echt(selbst, *a, **kw)
        with patch.object(Path, "unlink", loeschen):
            erg0 = S.sende_offene(self.sp, lambda t: self.fail("kein Versand"))
        self.assertEqual(erg0["fehler"], "ablage")
        self.assertTrue((self.sp.ordner / S.ZF_JOURNAL).exists())
        b1 = ({"events": [R25.ev("DE", 1), R25.ev("DE", 2)]}, {"metrics": [dict(R25.basis("DE"), likes_total=19)]})
        self.assertTrue(self.sp.enqueue(b1, meta=dict(META, watch_complete=False)))   # Abwertung eines Originals
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.abwertung_zurueckgehalten(erg, srv)   # out51 P2 (Bauleitung 26.12.): frueher watch_unvollstaendig

    def test_meta_herabsetzen_mit_offenem_journal(self):
        R25.zwei_buendel(self.sp, "DE")
        echt = Path.unlink
        z = {"n": 0}

        def loeschen(selbst, *a, **kw):
            if selbst.parent == self.sp.offen and selbst.suffix == ".json" and z["n"] == 0:
                z["n"] += 1
                raise PermissionError(32, "belegt")
            return echt(selbst, *a, **kw)
        with patch.object(Path, "unlink", loeschen):
            S.sende_offene(self.sp, lambda t: self.fail("kein Versand"))
        self.sp.meta_herabsetzen(R25.LAUF, RAUM)
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.abwertung_zurueckgehalten(erg, srv)   # out51 P2 (Bauleitung 26.12.): frueher watch_unvollstaendig

    def test_zuordnung_ueberlebt_absturz_vor_loeschen(self):
        a = ({"metrics": [dict(R25.basis("DE"), likes_total=10)]},)
        b = ({"metrics": [dict(R25.basis("DE"), likes_total=12)]},)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(META)))
        echt = Path.unlink
        z = {"n": 0}

        def loeschen(selbst, *a2, **kw):
            if selbst.parent == self.sp.offen and selbst.suffix == ".json" and z["n"] == 0:
                z["n"] += 1
                raise KeyboardInterrupt()
            return echt(selbst, *a2, **kw)
        with patch.object(Path, "unlink", loeschen):
            with self.assertRaises(KeyboardInterrupt):
                self.sp.zusammenfuehren()
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))   # Wiederherstellung + Zuordnung greift
        self.assertEqual(len(self.json_dateien()), 1)
        srv = R25.SchluesselServer()
        self.assertTrue(S.import_ok(S.sende_offene(self.sp, srv)))
        self.assertEqual(srv.metrics[SCHL]["likes_total"], 12)


if __name__ == "__main__":
    unittest.main()
