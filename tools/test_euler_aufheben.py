"""Tests Aufhebe-Werkzeug (AUFHEBEN-0510). Nur Temp-Ordner, kein Netz."""
import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import test_euler_spool  # noqa: E402,F401  (Temp-Basis fuer den Spool)
import euler_aufrufer as A  # noqa: E402
import zoe_euler as E  # noqa: E402
import euler_aufheben as W  # noqa: E402

JETZT = datetime(2026, 12, 26, 6, 0, 0, tzinfo=timezone.utc)


class Aufheben(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        b = Path(self.tmp.name)
        self.k, self.h = b / "zoe_euler", b / "zoe_euler_halt"
        A.einrichten(self.k, self.h, self.k / "spool")
        self.buch = E.VersuchsBuch(self.k / "versuche.json")
        self.buch.anlegen()
        self.buch.reserve_once({"market": "DE", "room_id": "7000000000000000001"}, "test")

    def tearDown(self):
        self.tmp.cleanup()

    def automatischer_halt(self):
        E.euler_sperren(self.k, "anbieter_fehler")
        self.buch.nach_ergebnis({"zustand": "euler_ungeprueft", "grund": "kontingent"})
        for o in (self.k, self.h):
            (o / A.HALT_DATEI).write_text("Euler-Aufrufer: anbieter_fehler", encoding="utf-8")
        (self.h / A.VORBEHALT_DATEI).write_text("lauf", encoding="utf-8")

    def test_vorschau_aendert_nichts(self):
        self.automatischer_halt()
        inhalt = lambda: sorted(p.name for p in self.k.iterdir() if p.name != "aufrufer.lock")  # noqa: E731
        vorher = inhalt()
        erg = W.aufheben(self.k, self.h, jetzt=JETZT)
        self.assertEqual(erg["ergebnis"], "vorschau")
        self.assertIn("zoe_euler/GESPERRT.txt", erg["archivieren"])
        self.assertEqual(inhalt(), vorher)                          # die Laufsperre selbst ist kein Inhalt
        self.assertEqual(E.sperrgrund(str(self.k)), "euler_halt")

    def test_aufheben_archiviert_und_setzt_zurueck(self):
        self.automatischer_halt()
        raeume = json.loads((self.k / "versuche.json").read_text())["rooms"]
        erg = W.aufheben(self.k, self.h, ausfuehren=True, jetzt=JETZT)
        self.assertEqual((erg["ergebnis"], erg["versuchsbuch"], erg["sperre_danach"]),
                         ("aufgehoben", "zurueckgesetzt", None))
        for p in (self.k / "GESPERRT.txt", self.k / "versuche.json.halt", self.k / A.HALT_DATEI,
                  self.h / A.HALT_DATEI, self.h / A.VORBEHALT_DATEI):
            self.assertFalse(p.exists(), p)
        archiv = self.k / erg["archiv"]
        self.assertEqual(len(list(archiv.iterdir())), 5)            # archiviert, nicht geloescht
        buch = json.loads((self.k / "versuche.json").read_text())
        self.assertEqual((buch["pruefung_noetig"], buch["rooms"]), (False, raeume))   # Raumliste unveraendert
        zeile = json.loads((self.k / "aufheben.jsonl").read_text().splitlines()[-1])
        self.assertEqual(zeile["ergebnis"], "aufgehoben")
        self.assertNotIn("anbieter_fehler", json.dumps(zeile))     # keine Inhalte im Protokoll

    def test_nicht_waehrend_eines_laufs(self):
        self.automatischer_halt()
        sperre = A.Laufsperre(self.k)
        self.assertTrue(sperre.nehmen())
        try:
            self.assertEqual(W.aufheben(self.k, self.h, ausfuehren=True, jetzt=JETZT), {"ergebnis": "lauf_aktiv"})
        finally:
            sperre.freigeben()
        self.assertTrue((self.k / "GESPERRT.txt").exists())

    def test_handsperre_und_versandsperren_bleiben(self):
        (self.k / "GESPERRT.txt").write_text("Nesip: bitte nicht starten", encoding="utf-8")
        (self.h / A.HALT_DATEI).write_text("von Hand", encoding="utf-8")
        for name in ("sende_gesperrt.txt", "versand_laeuft.txt", "watch_reparatur.txt"):
            (self.k / name).write_text("x", encoding="utf-8")
        erg = W.aufheben(self.k, self.h, ausfuehren=True, jetzt=JETZT)
        for p in ("GESPERRT.txt", "sende_gesperrt.txt", "versand_laeuft.txt", "watch_reparatur.txt"):
            self.assertTrue((self.k / p).exists(), p)
        self.assertTrue((self.h / A.HALT_DATEI).exists())
        self.assertIn("zoe_euler/GESPERRT.txt", erg["bleibt"])
        self.assertEqual(erg["sperre_danach"], "lokal")              # die Handsperre gilt weiter

    def test_alter_leser_nie(self):
        self.assertEqual(W.aufheben(Path(self.tmp.name) / "zoe_live_raster", self.h)["ergebnis"], "falscher_ordner")


if __name__ == "__main__":
    unittest.main(verbosity=1)
