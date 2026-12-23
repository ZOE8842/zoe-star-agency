"""Runde 23 (Codex v22: 1 P2): die letzte volle Ablagepruefung liegt NACH der frischen Sperrart-Ermittlung.
Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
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


class R23(TA.Aufrufer):
    def roh(self, ze):
        return A.lauf(aktiv=True, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll,
                      halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                      health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                      watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                      versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)

    def test_spool_weg_im_frischen_sperrgrund_kein_ok(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        offen = self.spool.offen
        z = {"marker": 0, "fertig": False}

        class ZE(TA.FakeZE):
            def sperrgrund(s, d):
                if z["marker"] >= 2 and not z["fertig"]:          # erste Abfrage nach dem Health-Marker
                    z["fertig"] = True
                    shutil.rmtree(offen)
                return None
        echt = S._atomar_schreiben

        def schreiben(ziel, daten, *a, **kw):
            r = echt(ziel, daten, *a, **kw)
            if Path(ziel).name == A.VERSANDMARKER:
                z["marker"] += 1
            return r
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            self.roh(ZE())
        self.assertTrue(z["fertig"])
        self.assertNotIn("ok", [r["state"] for p in self.health for r in p["health"]])
        self.assertIn("ablage_weg", self.alarme)

    # Pruefer v22 P3-1: Marker-Schreiben vor Health scheitert nach ungesichertem Halt -> Marker bleibt liegen
    def test_marker_bleibt_bei_ungesichertem_halt(self):
        from test_euler_spool import teile
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        q = self.spool.quar
        echt_h = A._halt_datei_anlegen
        echt_s = S._atomar_schreiben
        z = {"marker": 0}

        def anlegen(p, g):
            if Path(p).name == A.HALT_DATEI:
                raise OSError("voll")
            return echt_h(p, g)

        def schreiben(ziel, daten, *a, **kw):
            if Path(ziel).name == A.VERSANDMARKER:
                z["marker"] += 1
                if z["marker"] == 2:
                    raise OSError("voll")                       # Marker vor Health nicht schreibbar
            return echt_s(ziel, daten, *a, **kw)
        srv = TA.Server()

        def senden(teil):
            r = srv(teil)
            if q.exists():
                shutil.rmtree(q)                                # Ablageverlust nach dem Versand
            return r
        with patch("euler_aufrufer._halt_datei_anlegen", side_effect=anlegen), \
                patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                   halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=senden,
                   health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                   watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                   versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(z["marker"], 2)
        self.assertTrue((self.kontroll / A.VERSANDMARKER).exists())

    def test_normalfall_ok(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.roh(TA.FakeZE())
        self.assertEqual([r["state"] for p in self.health for r in p["health"]], ["ok"])



class R23Spool(unittest.TestCase):
    """Pruefer v22: Ausnahme beim ZWEITEN vor_netz (nach der Unterwegs-Quittung) = lokaler Stopp, nichts gesendet."""

    def test_ausnahme_im_zweiten_vor_netz(self):
        import tempfile
        from test_euler_spool import teile
        with tempfile.TemporaryDirectory() as d:
            sp = S.Spool(Path(d) / "sp", min_frei=0)
            self.assertTrue(sp.enqueue(teile(n_ev=1, n_mt=0), meta={"watch_complete": True}))
            z = {"vn": 0, "send": 0}

            def vor_netz():
                z["vn"] += 1
                if z["vn"] == 2:
                    raise PermissionError(32, "gesperrt")
                return True

            def senden(teil):
                z["send"] += 1
                return {"written": {k: len(v) for k, v in teil.items()}}
            erg = S.sende_offene(sp, senden, vor_netz=vor_netz)
            self.assertEqual((z["send"], erg["fehler"]), (0, "sperre"))
            (p, b), = sp.offene()
            q = sp.quittung_lesen(p, b)
            self.assertIsNone(q["unterwegs"])
            self.assertEqual(q["gift"], 0)


if __name__ == "__main__":
    unittest.main()
