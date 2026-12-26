"""Runde 6 (Codex + unabhaengiger Pruefer zu v5, Vorbedingung 00 zu a18f7c7): zuerst rote Tests.
Nur Temp-Ordner, kein Netz, Adapter-Schnappschuss vendor/ = a18f7c7."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_zoe_euler as T  # noqa: E402
from test_euler_spool import FakeServer, teile  # noqa: E402


class R6(TA.Aufrufer):
    def setUp(self):
        super().setUp()
        A._PROZESS_HALT = None

    def tearDown(self):
        A._PROZESS_HALT = None
        super().tearDown()

    # Codex v5 P1-1 / Pruefer P1: Sollmenge wird nie gekuerzt
    def test_sollmenge_ungekuerzt(self):
        self.zuteilen([TA.raum(), TA.raum("FR", "901"), TA.raum("FR", "902"), TA.raum("FR", "903"),
                       TA.raum(room_id="904", eigen=False)])
        erg = self.lauf(TA.FakeZE())
        st = {r["market"]: r for r in erg["health"]}
        self.assertNotEqual(st["DE"]["state"], "ok")
        self.assertIn("FR", st)                           # FR verschwindet nicht aus der Meldung

    # Codex v5 P1-2 / Pruefer P2: spaeter unvollstaendige Watchlist ohne weiteres enqueue
    def test_spaet_unvollstaendige_watchlist(self):
        self.zuteilen([TA.raum()])

        class Spaet(TA.FakeZE):
            def euler_einmal(self, room, handle, api_key, *, enqueue, **kw):
                self.aufrufe += 1
                room.convert(T.sample(), T.LIST, T.NOW, enqueue=enqueue)
                room.convert({"messages": []}, dict(T.LIST, count=5), T.NOW, enqueue=enqueue)
                return {"zustand": "verbunden", "grund": None, "raumbeleg": True}
        srv = TA.Server()
        erg = self.lauf(Spaet(), senden=srv)
        self.assertNotEqual(erg["health"][0]["state"], "ok")
        # out51 P2 (Bauleitung 26.12.): Buendel dauerhaft herabgesetzt (watch_complete False) -> zurueckgehalten,
        # nicht gesendet (frueher: gesendet, dann watch_unvollstaendig)
        self.assertEqual((erg["versand"]["zurueckgehalten"], erg["versand"]["watch_unvollstaendig"]), (1, 0))
        self.assertEqual((erg["versand"]["bestaetigt"], srv.ev, srv.mt), (0, set(), set()))
        self.assertIn("versand_zurueckgehalten", self.alarme)
        self.assertEqual([b["meta"].get("watch_complete") for _p, b in self.spool.offene()], [False])

    # Codex v5 P2-3: Versandmarker vor dem Netz, ungeklaerter Marker stoppt Folgelaeufe
    def test_sendesperre_schreibfehler_blockiert_trotzdem(self):
        self.zuteilen([TA.raum()])
        echt = S._atomar_schreiben

        def schreiben(ziel, daten, *a, **k):
            if Path(ziel).name == A.SENDESPERRE:
                raise OSError("voll")
            return echt(ziel, daten, *a, **k)
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            erg = self.lauf(TA.FakeZE(), senden=TA.Server(code=429))
        self.assertTrue(erg["risiko"])
        srv = TA.Server()
        erg2 = self.lauf(TA.FakeZE(), senden=srv)
        self.assertEqual(erg2["zustand"], "prozess_halt")
        A._PROZESS_HALT = None                             # neuer Prozess: Marker blockiert weiter
        self.assertIn(self.lauf(TA.FakeZE(), senden=srv)["zustand"], ("halt_dauerhaft", "sendesperre", "versand_ungeklaert"))
        self.assertEqual(srv.ev, set())

    def test_versandmarker_nicht_schreibbar_kein_versand(self):
        self.zuteilen([TA.raum()])
        echt = S._atomar_schreiben

        def schreiben(ziel, daten, *a, **k):
            if Path(ziel).name == A.VERSANDMARKER:
                raise OSError("voll")
            return echt(ziel, daten, *a, **k)
        srv = TA.Server()
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            erg = self.lauf(TA.FakeZE(), senden=srv)
        self.assertEqual(srv.ev, set())
        self.assertEqual((erg["zustand"], self.health), ("versand_nicht_moeglich", []))

    # Codex v5 P2-4: Sperre waehrend des Versands stoppt vor dem naechsten Netzaufruf
    def test_sperre_waehrend_versand(self):
        self.zuteilen([TA.raum()])
        ze = TA.FakeZE()
        srv = TA.Server()
        aufrufe = {"n": 0}

        def senden(teil):
            aufrufe["n"] += 1
            ze.sperre_wert = "lokal"                       # GESPERRT.txt erscheint nach dem ersten Teil
            return srv(teil)
        erg = self.lauf(ze, senden=senden)
        self.assertEqual(aufrufe["n"], 1)
        self.assertNotEqual(erg["health"][0]["state"], "ok")

    # Pruefer v5 P3: Ausnahmen aus dem Adapter enden als Halt mit Health, nicht als Absturz
    def test_adapter_ausnahme_wird_halt(self):
        self.zuteilen([TA.raum()])

        class Wirft(TA.FakeZE):
            def euler_einmal(self, *a, **k):
                self.aufrufe += 1
                raise PermissionError("andere_instanz")
        erg = self.lauf(Wirft())
        self.assertTrue(erg["halt"])
        self.assertNotEqual(erg["health"][0]["state"], "ok")

    # Pruefer v5 P2: Statusbuch voll -> Stopp VOR dem Netz
    def test_statusbuch_voll_kein_netz(self):
        sp = S.Spool(self.spool.ordner, min_frei=0)
        with patch.object(S, "MAX_STATUS", 2):
            for s in (0, 50):
                self.assertTrue(sp.enqueue(teile(start=s), meta={"watch_complete": True}))
            S.sende_offene(sp, FakeServer())
            self.assertTrue(sp.enqueue(teile(start=100), meta={"watch_complete": True}))
            aufrufe = {"n": 0}

            def senden(teil):
                aufrufe["n"] += 1
                return {"written": {next(iter(teil)): len(next(iter(teil.values())))}}
            erg = S.sende_offene(sp, senden)
        self.assertEqual(aufrufe["n"], 0)
        self.assertEqual(erg["fehler"], "ablage")


if __name__ == "__main__":
    unittest.main()
