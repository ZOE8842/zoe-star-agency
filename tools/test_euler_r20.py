"""Runde 20 (Codex v19: 2 P2): zuerst rote Tests, dann Korrektur. Nur Temp-Ordner, kein Netz."""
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


class R20(TA.Aufrufer):
    def roh(self, **kw):
        args = dict(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                    versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def vorbereiten(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)

    # Codex v19 P2-1: fremder Halt + gleichzeitiger Ablageverlust -> fremder Halt zaehlt (kein Health)
    def test_fremder_halt_und_ablageverlust(self):
        self.vorbereiten()
        k, q = self.kontroll, self.spool.quar

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **kw):
                erg = super().euler_einmal(*a, **kw)
                (k / A.HALT_DATEI).write_text("Mensch", encoding="ascii")   # fremder Halt (Mensch)
                shutil.rmtree(q)                                            # und Spool-Teil weg
                return erg
        erg = self.roh(ze=ZE())
        self.assertEqual(self.health, [])
        self.assertTrue(erg.get("halt_extern"))

    def test_nur_ablageverlust_bleibt_eigen(self):
        self.vorbereiten()
        q = self.spool.quar

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **kw):
                erg = super().euler_einmal(*a, **kw)
                shutil.rmtree(q)
                return erg
        erg = self.roh(ze=ZE())
        self.assertFalse(erg.get("halt_extern"))
        self.assertTrue(self.health)                                 # Vertrag: Nicht-ok-Health nach eigenem Halt

    # Codex v19 P2-2: Halt-Ordner verschwindet direkt nach dem Marker fuer Health -> kein Health-Aufruf
    def test_halt_weg_nach_health_marker(self):
        self.vorbereiten()
        echt = S._atomar_schreiben
        z = {"n": 0}

        def schreiben(ziel, daten, *a, **kw):
            r = echt(ziel, daten, *a, **kw)
            if Path(ziel).name == A.VERSANDMARKER:
                z["n"] += 1
                if z["n"] == 2:                                      # 1 = Buendel, 2 = Health
                    shutil.rmtree(self.halt_ordner)
            return r
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            erg = self.roh()
        self.assertEqual(z["n"], 2)
        self.assertEqual(self.health, [])
        self.assertEqual(erg["zustand"], "ablage_weg")
        A._PROZESS_HALT = None                                       # neuer Prozess, Halt-Ordner leer zurueck
        self.halt_ordner.mkdir()
        self.zuteilen([TA.raum()])
        ze = TA.FakeZE()
        self.assertNotEqual(self.roh(ze=ze)["zustand"], "gelaufen")
        self.assertEqual(ze.aufrufe, 0)

    # Pruefer v19 P2: Mensch legt Halt im Adapterlauf ab und raeumt danach den Spool-Teil weg
    def test_fremder_halt_dann_verlust_im_adapter(self):
        import test_euler_r15 as R15
        self.vorbereiten()
        q = self.spool.quar

        def mensch():
            (self.halt_ordner / A.HALT_DATEI).write_text("Mensch", encoding="ascii")
            shutil.rmtree(q)
        erg = self.roh(ze=R15.AdapterNah(mensch))
        self.assertEqual(self.health, [])
        self.assertTrue(erg["halt_extern"])

    # fremder Halt erst NACH dem eigenen Halt -> trotzdem kein Health
    def test_fremder_halt_nach_eigenem_halt(self):
        self.vorbereiten()
        h = self.halt_ordner

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **kw):
                return {"zustand": "euler_ungeprueft", "grund": "kontingent"}   # eigener Halt im Lauf
        echt = A._halt_dauerhaft

        def dauerhaft(k, hh, g):
            ok = echt(k, hh, g)
            (k / ("x" + A.HALT_DATEI)).write_text("", encoding="ascii")        # Nebeneintrag (kein Halt)
            return ok
        z = {"n": 0}

        def pause():
            z["n"] += 1
            if (h / A.HALT_DATEI).exists() and not (self.kontroll / A.HALT_DATEI).read_bytes().startswith(b"M"):
                (self.kontroll / A.HALT_DATEI).write_bytes(b"Mensch")          # Mensch ueberschreibt danach
            return False
        with patch("euler_aufrufer._halt_dauerhaft", side_effect=dauerhaft):
            self.roh(ze=ZE(), pause_fn=pause)
        self.assertEqual(self.health, [])

    # Pruefer v19 P3-2: spezifischer Prozess-Halt bleibt bei unbekannter Health-Ausnahme
    def test_health_ungeklaert_ueberschreibt_nicht(self):
        self.vorbereiten()
        q = self.spool.quar

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **kw):
                erg = super().euler_einmal(*a, **kw)
                shutil.rmtree(q)
                return erg

        def health(_p):
            raise RuntimeError("x")
        with self.assertRaises(RuntimeError):
            self.roh(ze=ZE(), health_senden=health)
        self.assertEqual(A._PROZESS_HALT, "ablage_weg")

    def test_normalfall_health_ok(self):
        self.vorbereiten()
        self.roh()
        self.assertEqual([z["state"] for p in self.health for z in p["health"]], ["ok"])


if __name__ == "__main__":
    unittest.main()
