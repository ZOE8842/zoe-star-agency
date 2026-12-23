"""Runde 31 (Codex v30: 2 P2): zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r25 as R25  # noqa: E402

RAUM, RAUM2 = "7000000000000000001", "7000000000000000002"
META = {"market": "DE", "room_id": RAUM, "lauf": R25.LAUF, "watch_complete": True}


class R31Spool(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    # P2-1: vollstaendig "fertige" Komponente mit unvollstaendiger Watchlist -> nie import_ok
    def test_fertige_komponente_behaelt_unvollstaendigkeit(self):
        a = ({"metrics": [dict(R25.basis("DE"), likes_total=10, viewers_now=7)]},)
        b = ({"metrics": [dict(R25.basis("DE"), likes_total=12)]},)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META, watch_complete=False)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(META)))
        bid = S._hash([{"metrics": [dict(R25.basis("DE"), likes_total=12, viewers_now=7)]}])
        self.sp._status_setzen(bid, "bestaetigt")
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(R25.basis("DE", RAUM2), likes_total=5)]},),
                                        meta=dict(META, room_id=RAUM2)))
        erg = S.sende_offene(self.sp, R25.SchluesselServer())
        self.assertFalse(S.import_ok(erg), erg)

    def test_fertige_vollstaendige_komponente_bleibt_ok_moeglich(self):
        a = ({"metrics": [dict(R25.basis("DE"), likes_total=10, viewers_now=7)]},)
        b = ({"metrics": [dict(R25.basis("DE"), likes_total=12)]},)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(META)))
        bid = S._hash([{"metrics": [dict(R25.basis("DE"), likes_total=12, viewers_now=7)]}])
        self.sp._status_setzen(bid, "bestaetigt")
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(R25.basis("DE", RAUM2), likes_total=5)]},),
                                        meta=dict(META, room_id=RAUM2)))
        erg = S.sende_offene(self.sp, R25.SchluesselServer())
        self.assertTrue(S.import_ok(erg), erg)


class R31Marker(TA.Aufrufer):
    # P2-2: Marker verschwindet in der Schreibpause beim Auffrischen -> nie neu anlegen, kein Health
    def test_marker_weg_in_schreibpause(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        echt = S._umbenennen if hasattr(S, "_umbenennen") else None
        echt_s = S._atomar_schreiben
        z = {"n": 0, "pause": False}

        def schreiben(ziel, daten, *a, **kw):
            if Path(ziel).name == A.VERSANDMARKER:
                z["n"] += 1
                if z["n"] == 2:                                   # Auffrischen vor Health
                    if kw.get("versuche", 3) > 1:
                        (self.kontroll / A.VERSANDMARKER).unlink()   # verschwindet in der Wiederholungspause
                        z["pause"] = True
                        return echt_s(ziel, daten, *a, **kw)      # zweiter Versuch legt ihn neu an
                    raise PermissionError(32, "belegt")           # ein Versuch, keine Pause
            return echt_s(ziel, daten, *a, **kw)
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                   halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                   health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                   watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                   versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(z["n"], 2)
        self.assertFalse(z["pause"])                              # Auffrischen ohne Wiederholungspause
        self.assertEqual(self.health, [])
        del echt


if __name__ == "__main__":
    unittest.main()
