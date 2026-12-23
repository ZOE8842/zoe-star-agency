"""Runde 24 (Codex v23: 1 P2 + 1 P3): nach der Versandphase immer volle Ablagepruefung; frueher Ruecksprung
meldet den Halt. Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import shutil
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
from test_euler_spool import teile  # noqa: E402


class R24(TA.Aufrufer):
    def roh(self, **kw):
        args = dict(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                    versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def test_quar_weg_beim_letzten_teil_und_marker_scheitert(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        q = self.spool.quar
        echt_s = S._atomar_schreiben
        z = {"marker": 0}

        def schreiben(ziel, daten, *a, **kw):
            if Path(ziel).name == A.VERSANDMARKER:
                z["marker"] += 1
                if z["marker"] == 2:
                    raise OSError("voll")                       # Marker vor Health nicht schreibbar
            return echt_s(ziel, daten, *a, **kw)
        srv = TA.Server()
        zaehl = {"n": 0}

        def senden(teil):
            zaehl["n"] += 1
            r = srv(teil)
            if zaehl["n"] == 2 and q.exists():                  # letzter Teil (ev + mt)
                shutil.rmtree(q)
            return r
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            erg = self.roh(senden=senden)
        self.assertEqual(z["marker"], 2)
        self.assertTrue(erg["halt"])                             # P3: Ruecksprung meldet den Halt
        self.assertIn("ablage_weg", self.alarme)
        self.assertIsNotNone(A._PROZESS_HALT)
        # Ordner kommt leer zurueck: weder derselbe noch ein neuer Prozess startet ohne Mensch
        q.mkdir()
        self.zuteilen([TA.raum()])
        ze = TA.FakeZE()
        self.assertEqual(self.roh(ze=ze)["zustand"], "prozess_halt")
        A._PROZESS_HALT = None
        ze2 = TA.FakeZE()
        self.assertNotEqual(self.roh(ze=ze2)["zustand"], "gelaufen")
        self.assertEqual((ze.aufrufe, ze2.aufrufe), (0, 0))

    def test_normalfall(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        erg = self.roh()
        self.assertEqual(erg["zustand"], "gelaufen")
        self.assertNotIn("ablage_weg", self.alarme)


class R24Pruefer(R24):
    """Pruefer v23 P3-1 (letzter Schritt ohne Pause) und P3-2 (genauer Zustand beim fruehen Ruecksprung)."""

    def test_pause_im_retry_letzter_schritt_ohne_pause(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        echt_ok = A._ablage_ok
        echt_s = S._atomar_schreiben
        z = {"marker": 0, "fehl": 0}

        def schreiben(ziel, daten, *a, **kw):
            r = echt_s(ziel, daten, *a, **kw)
            if Path(ziel).name == A.VERSANDMARKER:
                z["marker"] += 1
            return r

        def ablage(*a, **kw):
            if z["marker"] >= 2 and z["fehl"] == 0:
                z["fehl"] += 1
                return False                                    # einmal voruebergehend, nach dem Health-Marker
            return echt_ok(*a, **kw)

        def schlafen(_s):
            (self.kontroll / A.SENDESPERRE).write_text("x", encoding="ascii")   # Sperre in der Pause
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben),                 patch("euler_aufrufer._ablage_ok", side_effect=ablage),                 patch("euler_aufrufer.time.sleep", side_effect=schlafen):
            self.roh()
        self.assertEqual(z["fehl"], 1)
        self.assertEqual(self.health, [])

    def test_frueher_ruecksprung_zustand_genau(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        q = self.spool.quar
        echt_h = A._halt_datei_anlegen
        echt_s = S._atomar_schreiben
        z = {"marker": 0}

        def anlegen(pf, g):
            if Path(pf).name == A.HALT_DATEI:
                raise OSError("voll")
            return echt_h(pf, g)

        def schreiben(ziel, daten, *a, **kw):
            if Path(ziel).name == A.VERSANDMARKER:
                z["marker"] += 1
                if z["marker"] == 2:
                    raise OSError("voll")
            return echt_s(ziel, daten, *a, **kw)
        srv = TA.Server()

        def senden(teil):
            r = srv(teil)
            if q.exists():
                shutil.rmtree(q)
            return r
        with patch("euler_aufrufer._halt_datei_anlegen", side_effect=anlegen),                 patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            erg = self.roh(senden=senden)
        self.assertEqual(erg["zustand"], "ablage_weg")
        self.assertTrue(erg["halt"])


if __name__ == "__main__":
    unittest.main()
