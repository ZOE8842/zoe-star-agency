"""Runde 34 (Festlegung Oberchat/Codex zu 316bc90): ohne versand_freigabe geht nichts raus, auch kein Health.
Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import sys
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
from test_euler_spool import teile  # noqa: E402


class R34(TA.Aufrufer):
    def roh(self, frei, **kw):
        args = dict(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=self.srv,
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                    versand_freigabe=frei, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def vorbereiten(self):
        self.srv = TA.Server()
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)

    def test_ohne_freigabe_null_sendungen_auch_kein_health(self):
        self.vorbereiten()
        def wirft():
            raise RuntimeError("x")
        for frei in (lambda: False, lambda: None, lambda: "ja", lambda: 1, wirft):
            self.health.clear()
            A._PROZESS_HALT = None
            self.roh(frei)
            self.assertEqual((self.srv.ev, self.srv.mt, self.health), (set(), set(), []))

    def test_ohne_freigabe_auch_nach_eigenem_halt_kein_health(self):
        self.vorbereiten()
        self.roh(lambda: False, ze=TA.FakeZE(modus="ungeprueft"))   # eigener Halt (sonst gaebe es Nicht-ok-Health)
        self.assertEqual(self.health, [])

    def test_freigabe_entzogen_vor_health(self):
        self.vorbereiten()
        z = {"n": 0, "versandt": False}
        srv = self.srv

        def senden(teil):
            z["versandt"] = True
            return srv(teil)

        def frei():
            return not z["versandt"]                 # nach dem Buendelversand entzogen
        self.roh(frei, senden=senden)
        self.assertTrue(z["versandt"])
        self.assertEqual(self.health, [])

    def test_mit_freigabe_health_wie_bisher(self):
        self.vorbereiten()
        self.roh(lambda: True)
        self.assertEqual([r["state"] for p in self.health for r in p["health"]], ["ok"])

    def test_mit_freigabe_nicht_ok_nach_halt_wie_bisher(self):
        self.vorbereiten()
        self.roh(lambda: True, ze=TA.FakeZE(modus="ungeprueft"))
        zust = [r["state"] for p in self.health for r in p["health"]]
        self.assertTrue(zust)
        self.assertNotIn("ok", zust)

    def test_altbestand_ohne_freigabe_kein_versand(self):
        self.vorbereiten()
        self.assertTrue(self.spool.enqueue(teile(), meta={"watch_complete": True}))
        self.zuteilen([])
        self.roh(lambda: False)
        self.assertEqual((self.srv.ev, self.srv.mt, self.health), (set(), set(), []))


if __name__ == "__main__":
    unittest.main()
