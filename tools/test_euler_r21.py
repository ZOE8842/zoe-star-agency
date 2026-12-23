"""Runde 21 (Codex v20: 2 P2): zuerst rote Tests, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r15 as R15  # noqa: E402
from test_euler_spool import teile  # noqa: E402


class R21(TA.Aufrufer):
    def roh(self, **kw):
        args = dict(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                    versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def vorbereiten(self, raeume=True):
        self.zuteilen([TA.raum()] if raeume else [])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)

    def zustaende(self):
        return [z["state"] for p in self.health for z in p["health"]]

    # Codex v20 P2-1: Euler-Sperre entsteht beim Health-Marker -> kein "ok"
    def test_sperre_beim_health_marker_kein_ok(self):
        self.vorbereiten()
        flag = {"sperre": None}

        class ZE(TA.FakeZE):
            def sperrgrund(s, d):
                return flag["sperre"]
        echt = S._atomar_schreiben
        z = {"n": 0}

        def schreiben(ziel, daten, *a, **kw):
            r = echt(ziel, daten, *a, **kw)
            if Path(ziel).name == A.VERSANDMARKER:
                z["n"] += 1
                if z["n"] == 2:
                    flag["sperre"] = "euler_halt"                     # Adapter-Halt erscheint jetzt
            return r
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            self.roh(ze=ZE())
        self.assertEqual(z["n"], 2)
        self.assertTrue(self.health)
        self.assertNotIn("ok", self.zustaende())

    # Codex v20 P2-2: Pflichtvorbehalt verschwindet im Kontingentabruf -> keine Verbindung, Halt
    def test_vorbehalt_weg_im_kontingent(self):
        self.vorbereiten()
        v = self.halt_ordner / A.VORBEHALT_DATEI
        ze = R15.AdapterNah(lambda: v.unlink())
        self.roh(ze=ze)
        self.assertEqual(ze.verbunden, 0)
        self.assertIsNotNone(A._PROZESS_HALT)
        self.assertIn("vorbehalt_weg", self.alarme)

    # ... zwischen zwei Buendelteilen -> kein weiterer Teil
    def test_vorbehalt_weg_zwischen_teilen(self):
        self.vorbereiten(raeume=False)
        for i in range(2):
            self.assertTrue(self.spool.enqueue(teile(start=10 * i), meta={"watch_complete": True}))
        srv = TA.Server()
        z = {"n": 0}

        def senden(teil):
            z["n"] += 1
            r = srv(teil)
            if z["n"] == 1:
                (self.halt_ordner / A.VORBEHALT_DATEI).unlink()
            return r
        self.roh(senden=senden)
        self.assertEqual(z["n"], 1)
        self.assertEqual(self.health, [])
        self.assertIn("vorbehalt_weg", self.alarme)

    # Pruefer v20 P3: vor dem eigenen Halt ist JEDE Halt-Datei fremd (auch mit kopiertem Text)
    def test_kopierter_halttext_vor_eigenem_halt_ist_fremd(self):
        import shutil
        self.vorbereiten()
        k, q = self.kontroll, self.spool.quar

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **kw):
                erg = super().euler_einmal(*a, **kw)
                (k / A.HALT_DATEI).write_text("Euler-Aufrufer: mensch", encoding="ascii")
                shutil.rmtree(q)
                return erg
        erg = self.roh(ze=ZE())
        self.assertEqual(self.health, [])
        self.assertTrue(erg["halt_extern"])

    # Pruefer v20 P3: erst die Health-Pruefung erkennt den fremden Halt -> steht im Ergebnis
    def test_fremder_halt_erst_in_health_pruefung(self):
        self.vorbereiten()
        z = {"n": 0, "gesehen": False}

        def pause():
            z["n"] += 1
            if self.spool.offen.exists() and any(self.spool.offen.glob("*.json")):
                z["gesehen"] = True                                     # Buendel lag (vor dem Versand)
            if z["gesehen"] and self.spool.offen.exists() and not any(self.spool.offen.glob("*.json")) \
                    and not (self.halt_ordner / A.HALT_DATEI).exists():
                (self.halt_ordner / A.HALT_DATEI).write_text("Mensch", encoding="ascii")
            return False
        erg = self.roh(pause_fn=pause)
        self.assertEqual(self.health, [])
        self.assertTrue(erg["halt_extern"])

    # Pruefer v20 P3: Vorbehalt allein verschwindet vor Health -> Alarm (nicht still)
    def test_vorbehalt_weg_vor_health_alarmiert(self):
        self.vorbereiten()
        echt = S._atomar_schreiben
        z = {"n": 0}

        def schreiben(ziel, daten, *a, **kw):
            r = echt(ziel, daten, *a, **kw)
            if Path(ziel).name == A.VERSANDMARKER:
                z["n"] += 1
                if z["n"] == 2:
                    (self.halt_ordner / A.VORBEHALT_DATEI).unlink()
            return r
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            self.roh()
        self.assertEqual(self.health, [])
        self.assertIn("vorbehalt_weg", self.alarme)

    def test_normalfall_unveraendert(self):
        self.vorbereiten()
        erg = self.roh()
        self.assertEqual(erg["zustand"], "gelaufen")
        self.assertEqual(self.zustaende(), ["ok"])
        self.assertNotIn("vorbehalt_weg", self.alarme)


if __name__ == "__main__":
    unittest.main()
