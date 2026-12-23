"""Runde 14 (Pruefer v13: 1 P2 + P3; Codex v13: 1 P3): zuerst rote Tests, dann Korrektur.
Nur Temp-Ordner (Nachbildung des alten Leser-Ordners), nie der echte Ordner, kein Netz."""
import os
import shutil
import sys
import unittest
import warnings
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r13 as R13  # noqa: E402
from test_euler_spool import teile  # noqa: E402


class R14(R13.R13):
    def roh2(self, ze=None, **kw):
        args = dict(aktiv=True, ze=ze or TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                    versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def unter_alt(self, pfade):
        a = os.path.normcase(os.path.abspath(self.alt))
        return [p for p in pfade if os.path.normcase(os.path.abspath(p)).startswith(a)]

    # Pruefer v13 P2: zuteilung_schreiben nie in den Ordner des alten Lesers (und nur zuteilung.json)
    def test_zuteilung_schreiben_nie_in_alten_ordner(self):
        t = Path(self.tmp.name)
        for p in (self.alt / "GESPERRT.txt", self.alt / "zuteilung.json", t / "ZOE_Live_Raster" / "zuteilung.json",
                  t / "x" / ".." / "zoe_live_raster" / "GESPERRT.txt"):
            with self.assertRaises((ValueError, S.SpoolFehler), msg=str(p)):
                A.zuteilung_schreiben(p, [TA.raum()], TA.T.NOW)
        self.alt_unberuehrt()

    def test_zuteilung_schreiben_nur_unter_eigenem_namen(self):
        self.kontroll.mkdir(parents=True)
        with self.assertRaises((ValueError, S.SpoolFehler)):
            A.zuteilung_schreiben(self.kontroll / "GESPERRT.txt", [TA.raum()], TA.T.NOW)
        self.assertFalse((self.kontroll / "GESPERRT.txt").exists())

    @unittest.skipUnless(os.name == "nt", "nur Windows")
    def test_zuteilung_schreiben_nicht_ueber_junction(self):
        import _winapi
        link = Path(self.tmp.name) / "harmlos2"
        _winapi.CreateJunction(str(self.alt), str(link))
        try:
            with self.assertRaises((ValueError, S.SpoolFehler)):
                A.zuteilung_schreiben(link / "zuteilung.json", [TA.raum()], TA.T.NOW)
        finally:
            os.rmdir(link)
        self.alt_unberuehrt()

    # Pruefer v13 P2: lauf liest die Zuteilung nur aus dem Kontrollordner
    def test_lauf_liest_zuteilung_nur_im_kontrollordner(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        anders = Path(self.tmp.name) / "anders"
        anders.mkdir()
        shutil.copy(self.zut, anders / "zuteilung.json")
        gelesen = []
        echt = Path.read_text

        def lesen(selbst, *a, **k):
            gelesen.append(str(selbst))
            return echt(selbst, *a, **k)
        for p in (self.alt / "zuteilung.json", anders / "zuteilung.json", self.kontroll / "GESPERRT.txt"):
            gelesen.clear()
            ze = TA.FakeZE()
            with patch.object(Path, "read_text", lesen):
                erg = self.roh2(ze, zuteilung_pfad=p)
            self.assertEqual((erg["zustand"], erg.get("grund"), ze.aufrufe), ("keine_zuteilung", "zuteilung_ort", 0),
                             str(p))
            self.assertEqual(self.unter_alt(gelesen), [])
            self.assertNotIn(str(p), gelesen)
        self.assertIn("zuteilung_ort", self.alarme)
        self.alt_unberuehrt()

    # Pruefer v13 P3-1: Sendesperre beim Start nicht still
    def test_sendesperre_alarmiert(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        (self.kontroll / A.SENDESPERRE).write_text("x", encoding="ascii")
        self.assertEqual(self.roh2()["zustand"], "sendesperre")
        self.assertIn("sendesperre", self.alarme)

    # Pruefer v13 P3-2 / Codex v13 P3: ganzer Kontrollordner verschwunden -> Alarm, nichts gestartet
    def test_kontrollordner_weg_alarmiert(self):
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE())
        shutil.rmtree(self.kontroll)
        ze, srv = TA.FakeZE(), TA.Server()
        erg = self.roh2(ze, senden=srv)
        self.assertEqual((erg["zustand"], ze.aufrufe, srv.ev, srv.mt), ("nicht_eingerichtet", 0, set(), set()))
        self.assertIn("nicht_eingerichtet", self.alarme)
        self.assertFalse(self.kontroll.exists())                     # nichts still neu angelegt

    def test_nie_eingerichtet_bleibt_still(self):
        self.assertEqual(self.roh2()["zustand"], "nicht_eingerichtet")
        self.assertEqual(self.alarme, [])

    # Pruefer v13 P3-3: unzulaessiger Ort -> kein Dateizugriff dort, aber Alarm (Fehleinstellung)
    def test_unzulaessiger_ort_ohne_zugriff_mit_alarm(self):
        pfade = []
        e_stat, e_lstat, e_listdir, e_exists = os.stat, os.lstat, os.listdir, Path.exists

        def rec(f):
            def w(p, *a, **k):
                pfade.append(os.fspath(p) if not isinstance(p, int) else "")
                return f(p, *a, **k)
            return w
        with patch("os.stat", rec(e_stat)), patch("os.lstat", rec(e_lstat)), patch("os.listdir", rec(e_listdir)), \
                patch.object(Path, "exists", rec(e_exists)):
            for k in self.varianten():
                erg = self.roh2(kontroll_ordner=k, zuteilung_pfad=Path(k) / "zuteilung.json")
                self.assertEqual(erg["zustand"], "nicht_eingerichtet")
        self.assertEqual(self.unter_alt(pfade), [])
        self.assertIn("ablage_unzulaessig", self.alarme)
        self.alt_unberuehrt()

    # Pruefer v13 P3-4: unbekannte Health-Ausnahme setzt Prozess-Halt
    def test_health_unbekannt_prozess_halt(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])

        def health(_p):
            raise RuntimeError("geheim")
        with self.assertRaises(RuntimeError):
            self.roh2(health_senden=health)
        self.assertEqual(A._PROZESS_HALT, "health_ungeklaert")
        self.assertEqual(self.roh2()["zustand"], "prozess_halt")

    # Pruefer v13 P3-6: AUFHEBEN ohne ungueltige Escape-Sequenzen
    def test_quelltext_ohne_escape_warnung(self):
        quelle = Path(A.__file__).read_text(encoding="utf-8")
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            compile(quelle, A.__file__, "exec")
        self.assertIn("%LOCALAPPDATA%\\zoe_euler\\GESPERRT.txt", A.AUFHEBEN)

    # Pruefer v13 P3-7: externer Halt im Versandwaechter steht im Ergebnis
    def test_externer_halt_im_ergebnis(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(self.spool.enqueue(teile(), meta={"watch_complete": True}))
        self.zuteilen([TA.raum()])
        h = self.halt_ordner
        z = {"n": 0}

        def frei():
            z["n"] += 1
            if z["n"] == 1:
                (h / A.HALT_DATEI).write_text("Mensch", encoding="ascii")
            return True

        class ZE(TA.FakeZE):
            def sperrgrund(s, d):
                if (h / A.HALT_DATEI).exists():
                    (h / A.HALT_DATEI).unlink()
                return None
        erg = self.roh2(ZE(), versand_freigabe=frei)
        self.assertTrue(erg.get("halt"))
        self.assertTrue(erg.get("halt_extern"))


if __name__ == "__main__":
    unittest.main()
