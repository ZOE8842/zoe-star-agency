"""Runde 32 (Codex v31: 1 P2): fehlendes watch_complete geht im 'fertig'-Pfad nicht verloren. Zuerst rot."""
import sys
import tempfile
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import test_euler_r25 as R25  # noqa: E402

RAUM, RAUM2 = "7000000000000000001", "7000000000000000002"
OHNE = {"market": "DE", "room_id": RAUM, "lauf": R25.LAUF}          # watch_complete fehlt


class R32(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    def test_fertig_ohne_watch_feld_nie_ok(self):
        a = ({"metrics": [dict(R25.basis("DE"), likes_total=10, viewers_now=7)]},)
        b = ({"metrics": [dict(R25.basis("DE"), likes_total=12)]},)
        self.assertTrue(self.sp.enqueue(a, meta=dict(OHNE)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(OHNE)))
        bid = S._hash([{"metrics": [dict(R25.basis("DE"), likes_total=12, viewers_now=7)]}])
        self.sp._status_setzen(bid, "bestaetigt")
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(R25.basis("DE", RAUM2), likes_total=5)]},),
                                        meta=dict(OHNE, room_id=RAUM2, watch_complete=True)))
        erg = S.sende_offene(self.sp, R25.SchluesselServer())
        self.assertFalse(S.import_ok(erg), erg)



class R32Marker(unittest.TestCase):
    """Pruefer v31 P3-4: Marker verschwindet UND der eine Auffrisch-Versuch scheitert -> marker_weg, Dauerhalt."""

    def test_marker_weg_und_schreibfehler(self):
        from unittest.mock import patch
        import euler_aufrufer as A
        import test_euler_aufrufer as TA
        t = TA.Aufrufer("setUp")
        t.setUp()
        try:
            A.einrichten(t.kontroll, t.halt_ordner, t.spool.ordner)
            t.zuteilen([TA.raum()])
            echt = S._atomar_schreiben
            z = {"n": 0}

            def schreiben(ziel, daten, *a, **kw):
                if Path(ziel).name == A.VERSANDMARKER:
                    z["n"] += 1
                    if z["n"] == 2:
                        (t.kontroll / A.VERSANDMARKER).unlink()
                        raise PermissionError(32, "belegt")
                return echt(ziel, daten, *a, **kw)
            with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
                erg = A.lauf(aktiv=True, ze=TA.FakeZE(), spool=t.spool, kontroll_ordner=t.kontroll,
                             halt_ordner=t.halt_ordner, zuteilung_pfad=t.zut, senden=TA.Server(),
                             health_senden=t.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                             watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                             versand_freigabe=lambda: True, alarm_fn=t.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
            self.assertEqual(t.health, [])
            self.assertEqual(erg["zustand"], "marker_weg")
            self.assertTrue((t.halt_ordner / A.HALT_DATEI).exists())
        finally:
            t.tearDown()

    def test_aufheben_schritt7_nennt_eigenen_pfad(self):
        import euler_aufrufer as A
        zeile = [z for z in A.AUFHEBEN.splitlines() if z.strip().startswith("7.")][0]
        self.assertIn(r"%LOCALAPPDATA%\zoe_euler\GESPERRT.txt", zeile)


if __name__ == "__main__":
    unittest.main()
