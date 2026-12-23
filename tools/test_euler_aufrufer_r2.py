"""Aufrufer Runde 2 (Vorbedingung 00 zu a18f7c7): Halt bei verschwundenem Kontrollordner im Prozess
festhalten. Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import shutil
import sys
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402


class OrdnerWeg(TA.FakeZE):
    """Adapter-Verhalten a18f7c7: Ordner verschwindet im Lauf -> Halt nur im Rueckgabewert."""
    def __init__(self, kontroll):
        super().__init__()
        self.kontroll = kontroll

    def euler_einmal(self, room, handle, api_key, **kw):
        self.aufrufe += 1
        shutil.rmtree(self.kontroll, ignore_errors=True)
        return {"zustand": "euler_ungeprueft", "grund": "kontrollordner"}


class ProzessHalt(TA.Aufrufer):
    def setUp(self):
        super().setUp()
        A._PROZESS_HALT = None

    def tearDown(self):
        A._PROZESS_HALT = None
        super().tearDown()

    def test_halt_bleibt_im_prozess_auch_wenn_ordner_zurueckkommt(self):
        self.zuteilen([TA.raum()])
        ze = OrdnerWeg(self.kontroll)
        srv = TA.Server()
        erg = self.lauf(ze, senden=srv)
        self.assertTrue(erg["halt"])
        self.assertNotEqual(erg["health"][0]["state"], "ok")
        self.assertEqual(srv.ev, set())
        self.zuteilen([TA.raum()])                         # Ordner taucht wieder auf (Papierkorb/Resync)
        ze2 = TA.FakeZE()
        erg2 = self.lauf(ze2, senden=srv)
        self.assertEqual(erg2["zustand"], "prozess_halt")
        self.assertEqual((ze2.aufrufe, srv.ev), (0, set()))

    def test_handsperre_lokal_haelt_den_prozess_nicht_fest(self):
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE(modus="sperre"))               # sperre "lokal" = bewusster Rueckweg
        self.assertIsNone(A._PROZESS_HALT)


if __name__ == "__main__":
    unittest.main()
