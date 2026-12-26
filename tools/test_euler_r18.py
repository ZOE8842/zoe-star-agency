"""Runde 18 (Codex v17: P2-2 + P3-3): zuerst rote Tests, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import os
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


class R18(TA.Aufrufer):
    def roh(self, **kw):
        args = dict(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                    versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def danach_kein_neustart(self):
        self.assertIn("ablage_weg", self.alarme)
        self.assertIsNotNone(A._PROZESS_HALT)
        self.halt_ordner.mkdir(exist_ok=True)                    # kommt leer zurueck
        self.zuteilen([TA.raum()])
        ze = TA.FakeZE()
        self.assertEqual(self.roh(ze=ze)["zustand"], "prozess_halt")
        A._PROZESS_HALT = None                                   # neuer Prozess: haelt weiter (Marker/Vorbehalt)
        ze2 = TA.FakeZE()
        self.assertIn(self.roh(ze=ze2)["zustand"], ("versand_ungeklaert", "halt_dauerhaft"))
        self.assertEqual(ze2.aufrufe, 0)

    # Codex v17 P2-2: Halt-Ordner verschwindet im Health-Aufruf (kehrt normal zurueck)
    def test_halt_weg_im_health(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)

        def health(p):
            self.health.append(p)
            shutil.rmtree(self.halt_ordner)
        self.roh(health_senden=health)
        self.danach_kein_neustart()

    # ... und beim letzten Buendelteil
    def test_halt_weg_beim_letzten_teil(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(self.spool.enqueue(teile(n_ev=1, n_mt=0), meta={"watch_complete": True}))
        self.zuteilen([])
        srv = TA.Server()

        def senden(teil):
            r = srv(teil)
            shutil.rmtree(self.halt_ordner)
            return r
        self.roh(senden=senden)
        self.assertEqual(self.health, [])
        self.danach_kein_neustart()

    def test_vorbehalt_entfernen_ohne_halt_ordner(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(A._vorbehalt_setzen(self.kontroll, self.halt_ordner))
        shutil.rmtree(self.halt_ordner)
        self.assertFalse(A._vorbehalt_entfernen(self.kontroll, self.halt_ordner))
        self.assertTrue((self.kontroll / A.VORBEHALT_DATEI).exists())   # Kopie im Kontrollordner bleibt

    def test_normaler_lauf_bleibt_gelaufen(self):
        self.zuteilen([TA.raum()])
        erg = self.lauf(TA.FakeZE())
        self.assertEqual(erg["zustand"], "gelaufen")
        self.assertNotIn("ablage_weg", self.alarme)
        self.assertFalse((self.kontroll / A.VORBEHALT_DATEI).exists())
        self.assertFalse((self.kontroll / A.VERSANDMARKER).exists())


class R18Pruefer(R18):
    """Pruefer v17: P2 (Vorbehalt nach ablage_weg automatisch entfernt) + P3-1 bis P3-4."""

    # P2 (a): Ablage im Adapterlauf weg, vor dem Raumende wieder da -> neuer Prozess startet trotzdem nicht
    def test_ablage_weg_und_zurueck_kein_neustart(self):
        import test_euler_r15 as R15
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        h = self.halt_ordner

        class ZE(R15.AdapterNah):
            def euler_einmal(s, *a, **k):
                erg = super().euler_einmal(*a, **k)
                h.mkdir(exist_ok=True)                           # vor dem Return wieder angelegt (leer)
                return erg
        ze = ZE(lambda: shutil.rmtree(h))
        self.roh(ze=ze)
        self.assertEqual(ze.verbunden, 0)
        A._PROZESS_HALT = None                                   # neuer Prozess
        self.zuteilen([TA.raum()])
        ze2 = TA.FakeZE()
        self.assertIn(self.roh(ze=ze2)["zustand"], ("halt_dauerhaft", "versand_ungeklaert"))
        self.assertEqual(ze2.aufrufe, 0)

    # P2 (b): nur Spool-Unterordner weg, Kontroll-/Halt-Ordner intakt -> Vorbehalt bleibt liegen
    def test_spool_teil_weg_vorbehalt_bleibt(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        q = self.spool.quar

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **k):
                erg = super().euler_einmal(*a, **k)
                shutil.rmtree(q)
                return erg
        self.roh(ze=ZE())
        self.assertTrue((self.kontroll / A.VORBEHALT_DATEI).exists() or (self.kontroll / A.HALT_DATEI).exists())
        A._PROZESS_HALT = None
        q.mkdir()
        ze2 = TA.FakeZE()
        self.zuteilen([TA.raum()])
        self.assertNotEqual(self.roh(ze=ze2)["zustand"], "gelaufen")
        self.assertEqual(ze2.aufrufe, 0)

    # P3-1: voruebergehender lstat-Fehler macht ein gesundes Buendel nicht "defekt"
    def test_lstat_fehler_keine_quarantaene(self):
        sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)
        self.assertTrue(sp.enqueue(teile(), meta={"watch_complete": True}))
        (p, b), = sp.offene()
        echt = os.lstat

        def ls(x, *a, **k):
            if os.fspath(x) == str(p):
                raise PermissionError(32, "belegt")
            return echt(x, *a, **k)
        with patch("os.lstat", ls):
            with self.assertRaises(S.IOFehler):
                sp._lesen(p)
        self.assertTrue(p.exists())
        self.assertEqual(list(sp.quar.glob("*")) if sp.quar.exists() else [], [])

    # P3-2: Halt wird gesetzt und geschrieben, auch wenn der Alarm wirft
    def test_halt_trotz_werfendem_alarm(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)

        def alarm(g):
            if g == "halt_gesetzt":
                raise RuntimeError("telegram")
            self.alarme.append(g)
        try:
            self.roh(ze=TA.FakeZE(modus="ungeprueft"), alarm_fn=alarm)
        except RuntimeError:
            pass
        self.assertIsNotNone(A._PROZESS_HALT)
        self.assertTrue((self.halt_ordner / A.HALT_DATEI).exists())

    # P3-3: nach ablage_weg zeigt Health keine Handsperre "lokal"
    def test_health_nach_ablage_weg_nicht_lokal(self):
        import test_euler_r15 as R15
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        q = self.spool.quar
        ze = R15.AdapterNah(lambda: shutil.rmtree(q))
        self.roh(ze=ze)
        for p in self.health:
            for row in p["health"]:
                self.assertNotIn("lokal", str(row.get("kind")) + str(row.get("sperre", "")) + str(row))
        self.assertNotIn("'lokal'", str(self.health))

    # P3-4: Schleifenkopf prueft den Prozess-Halt
    def test_schleife_prueft_prozess_halt(self):
        self.zuteilen([TA.raum(), TA.raum(room_id="7" * 19)])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        z = {"n": 0}

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **k):
                z["n"] += 1
                A._PROZESS_HALT = "test"                         # Halt erscheint im ersten Raum (anderer Weg)
                return super().euler_einmal(*a, **k)
        self.roh(ze=ZE(), max_raeume=2)
        self.assertEqual(z["n"], 1)


@unittest.skipUnless(os.name == "nt", "nur Windows")
class R18Quar(unittest.TestCase):
    """Codex v17 P3-3: Quarantaene-Inventur nach dem Versand listet keinen getauschten Ordner."""

    def test_inventur_nach_tausch(self):
        import tempfile
        import _winapi
        with tempfile.TemporaryDirectory() as d:
            sp = S.Spool(Path(d) / "sp", min_frei=0)
            self.assertTrue(sp.enqueue(teile(), meta={"watch_complete": True}))
            sp.quar.mkdir(exist_ok=True)
            fremd = Path(d) / "fremd"
            fremd.mkdir()
            gelistet, getauscht = [], {"ja": False}
            echt = os.listdir

            def ls(p="."):
                if getauscht["ja"]:
                    gelistet.append(os.fspath(p))
                return echt(p)

            def senden(teil):
                if not getauscht["ja"]:
                    os.rename(sp.quar, Path(d) / "q_alt")
                    _winapi.CreateJunction(str(fremd), str(sp.quar))
                    getauscht["ja"] = True
                return {"written": {k: len(v) for k, v in teil.items()}}
            try:
                with patch("os.listdir", ls):
                    erg = S.sende_offene(sp, senden)
            finally:
                os.rmdir(sp.quar)
            self.assertEqual(erg["quarantaene_bestand"], -1)
            q = os.path.normcase(str(sp.quar))
            self.assertEqual([p for p in gelistet if os.path.normcase(p).startswith(q)], [])


if __name__ == "__main__":
    unittest.main()
