"""Runde 4 (Codex auf v3 + unabhaengiger Pruefer, 23.12.2026): zuerst rote Tests, dann Korrektur.
Nur Temp-Ordner, kein Netz."""
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
from test_euler_spool import FakeServer, teile  # noqa: E402


class R4(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.ordner = Path(self.tmp.name) / "spool"
        self.sp = S.Spool(self.ordner, min_frei=0)
        self.ordner.mkdir(parents=True)

    def tearDown(self):
        self.tmp.cleanup()

    def offen(self):
        return sorted(p.name for p in (self.ordner / "offen").glob("*.json"))

    def quar(self):
        return sorted(p.name for p in (self.ordner / "quarantaene").glob("*.json"))

    # Codex v3 P1: Abgleich exakt wie import_abgleich
    def test_abgleich_wie_adapter(self):
        self.assertFalse(S.abgleich({"events": 2}, {"written": {"events": 2, "metrics": None}})["ok"])
        self.assertFalse(S.abgleich({"events": 2}, {"written": {"events": 2}, "events_rejected": 0})["ok"])

    # Codex v3 P2-2: Quittung mit widerspruechlichen Zaehlern ist defekt
    def test_quittung_invarianten(self):
        self.assertTrue(self.sp.enqueue(teile(2, 1), meta={"watch_complete": True}))
        f = self.ordner / "offen" / self.offen()[0]
        bid = S._hash(list(teile(2, 1)))
        b = self.sp._lesen(f)
        for erg in ({"0": {"status": "vollstaendig", "gesendet": 2, "angenommen": 0}},
                    {"0": {"status": "wiederholt", "gesendet": 2, "angenommen": 1}},
                    {"0": {"status": "fehlbetrag", "gesendet": 2, "angenommen": 2}},
                    {"00": {"status": "abgelehnt"}},
                    {"0": {"status": "vollstaendig", "gesendet": True, "angenommen": True}}):
            q = S.leere_quittung(bid)
            q["ergebnisse"] = erg
            f.with_suffix(".quittung").write_text(json.dumps(q), encoding="ascii")
            with self.assertRaises(S.SpoolFehler, msg=str(erg)):
                self.sp.quittung_lesen(f, b)

    # Codex v3 P2-3: None ist keine Ablehnung
    def test_none_antwort_bleibt_offen(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        erg = S.sende_offene(self.sp, lambda t: None)
        self.assertEqual((erg["quarantaene"], erg["fehlgeschlagen"]), (0, 1))
        self.assertEqual(len(self.offen()), 1)

    # Codex v3 P2-4: lokale Fehler stoppen vor jedem weiteren Netzaufruf
    def test_quarantaene_defekt_scheitert_kein_netz(self):
        self.assertTrue(self.sp.enqueue(teile(start=0), meta={"watch_complete": True}))
        self.assertTrue(self.sp.enqueue(teile(start=50), meta={"watch_complete": True}))
        f = self.ordner / "offen" / self.offen()[0]
        f.write_bytes(b"{kaputt")
        srv = FakeServer()
        with patch.object(self.sp, "in_quarantaene", return_value=False):
            erg = S.sende_offene(self.sp, srv)
        self.assertEqual((srv.aufrufe, erg["bestaetigt"]), (0, 0))
        self.assertGreaterEqual(erg["fehlgeschlagen"], 1)

    def test_lesefehler_buendel_kein_netz(self):
        self.assertTrue(self.sp.enqueue(teile(start=0), meta={"watch_complete": True}))
        self.assertTrue(self.sp.enqueue(teile(start=50), meta={"watch_complete": True}))
        erste = self.offen()[0]
        echt = S._lesen_mit_retry

        def lesen(p):
            if Path(p).name == erste:
                raise PermissionError(32, "gesperrt")
            return echt(p)
        srv = FakeServer()
        with patch("euler_spool._lesen_mit_retry", side_effect=lesen):
            erg = S.sende_offene(self.sp, srv)
        self.assertEqual(srv.aufrufe, 0)
        self.assertEqual(erg["fehler"], "ablage")
        self.assertEqual(self.quar(), [])

    def test_aufraeumen_erledigter_id_scheitert_stopp(self):
        self.assertTrue(self.sp.enqueue(teile(start=0), meta={"watch_complete": True}))
        self.assertTrue(self.sp.enqueue(teile(start=50), meta={"watch_complete": True}))
        self.sp._status_setzen(S._hash(list(teile(start=0))), "bestaetigt")
        srv = FakeServer()
        erste = sorted(p.name for p in (self.ordner / "offen").glob("*.json"))[0]
        echt = Path.unlink

        def unlink(p, *a, **k):
            if Path(p).name == erste:
                raise OSError("io")
            return echt(p, *a, **k)
        with patch("euler_spool.Path.unlink", unlink):
            erg = S.sende_offene(self.sp, srv)
        self.assertEqual(srv.aufrufe, 0)
        self.assertEqual(erg["fehler"], "ablage")

    # Codex v3 P2-5 / Pruefer P3-5: Quarantaene-Nachweis nie vergessen, Bestaetigt nach Haltefrist
    def test_statusbuch_vergisst_quarantaene_nie(self):
        with patch.object(S, "MAX_STATUS", 3):
            self.sp._status_setzen("a" * 32, "quarantaene")
            for i in range(3):                         # mehr verdraengt nicht, sondern sperrt (siehe r5)
                self.sp._status_setzen(f"{i:032x}", "bestaetigt")
            self.assertEqual(self.sp.status("a" * 32), "quarantaene")

    def test_statusbuch_voll_mit_quarantaene_failclosed(self):
        with patch.object(S, "MAX_QUAR_STATUS", 2):
            self.sp._status_setzen("a" * 32, "quarantaene")
            self.sp._status_setzen("b" * 32, "quarantaene")
            with self.assertRaises(S.SpoolFehler):
                self.sp._status_setzen("c" * 32, "quarantaene")

    def test_bestaetigt_verfaellt_nach_haltefrist(self):
        self.sp._status_setzen("a" * 32, "bestaetigt")
        with patch("euler_spool.time.time", return_value=time.time() + S.STATUS_HALTE_S + 10):
            self.sp._status_setzen("b" * 32, "bestaetigt")
            self.assertIsNone(self.sp.status("a" * 32))
            self.assertEqual(self.sp.status("b" * 32), "bestaetigt")

    # Codex v3 P2-6: nach einem Fehler genau EIN weiteres gesendetes Buendel
    def test_nach_fehler_genau_ein_weiteres_buendel(self):
        for s in (0, 50, 100):
            self.assertTrue(self.sp.enqueue(teile(2, 0, start=s), meta={"watch_complete": True}))
        gesendet = []

        def senden(teil):
            e = teil["events"][0]["event_id"]
            gesendet.append(e)
            if e == "e0":
                raise S.SendeFehler(500)
            if e == "e50":
                raise S.SendeFehler(422)
            return {"written": {"events": 2}}
        erg = S.sende_offene(self.sp, senden)
        self.assertEqual(gesendet, ["e0", "e50"])               # C nicht mehr in diesem Lauf
        q = self.sp.quittung_lesen(self.ordner / "offen" / self.offen()[0], self.sp._lesen(self.ordner / "offen" / self.offen()[0]))
        self.assertEqual(q["gift"], 0)                          # kein Erfolg -> kein Gift
        self.assertEqual(erg["quarantaene"], 1)

    # Pruefer v3 P2-1: zwei Gift-Buendel blockieren nicht (mit laufend neuen Daten)
    def test_zwei_gift_blockieren_nicht(self):
        for s in (0, 50, 100):
            self.assertTrue(self.sp.enqueue(teile(start=s), meta={"watch_complete": True}))
        srv = FakeServer()
        gift = {"e0", "e50", "2026-12-23T08:00:00Z", "2026-12-23T08:50:00Z"}

        def senden(teil):
            (_a, zeilen), = teil.items()
            if any(z.get("event_id") in gift or z.get("measured_at") in gift for z in zeilen):
                raise S.SendeFehler(500)
            return srv(teil)
        gift_aufrufe = {"n": 0}

        def zaehlend(teil):
            (_a, zeilen), = teil.items()
            if any(z.get("event_id") in gift or z.get("measured_at") in gift for z in zeilen):
                gift_aufrufe["n"] += 1
            return senden(teil)
        for i in range(2 * S.MAX_GIFT_LAEUFE + 2):
            erg = S.sende_offene(self.sp, zaehlend)
            self.assertTrue(self.sp.enqueue(teile(start=200 + 10 * i), meta={"watch_complete": True}))
        self.assertIn(("DE", "e100"), srv.ev)
        # out51 P2 (Bauleitung 26.12.): ein 500 nach dem Absenden laesst den Teil ungeklaert -> beide Gift-Buendel
        # werden je genau einmal gesendet, danach nie erneut; sie blockieren nichts und bleiben mit Quittung liegen
        # (frueher: Gift-Zaehlung bis Quarantaene)
        self.assertEqual(gift_aufrufe["n"], 2)
        self.assertEqual(erg["ungeklaert"], 2)
        self.assertEqual(self.quar(), [])
        liegen = [n for n in self.offen() if (self.ordner / "offen" / n).with_suffix(".quittung").exists()]
        self.assertEqual(len(liegen), 2)

    # Pruefer v3 P2-2: nach 401/403/429 kein falsches "wiederholt"
    def test_429_dann_null_ist_fehlbetrag(self):
        self.assertTrue(self.sp.enqueue(teile(2, 0), meta={"watch_complete": True}))
        S.sende_offene(self.sp, lambda t: (_ for _ in ()).throw(S.SendeFehler(429)))
        erg = S.sende_offene(self.sp, lambda t: {"ok": True, "written": {"events": 0}})
        self.assertEqual((erg["wiederholt"], erg["abgleich_fehler"], erg["quarantaene"]), (0, 1, 1))
        self.assertEqual(len(self.quar()), 1)

    # Codex v3 P2-7: uebergeordnete Junction wird vor jedem Anlegen abgewiesen
    @unittest.skipUnless(os.name == "nt", "nur Windows")
    def test_junction_im_pfad_vor_mkdir(self):
        import _winapi
        ziel = Path(self.tmp.name) / "ziel"
        ziel.mkdir()
        link = Path(self.tmp.name) / "umleitung"
        _winapi.CreateJunction(str(ziel), str(link))
        sp = S.Spool(link / "spool", min_frei=0)
        self.assertIs(sp.enqueue(teile()), False)
        self.assertEqual(sp.letzter_fehler, "ordner_unzulaessig")
        self.assertFalse((ziel / "spool").exists())
        os.rmdir(link)

    # Codex v3 P2-8 / Pruefer P3-1: Vollstaendigkeit wird konservativ zusammengefuehrt
    def test_watch_vollstaendigkeit_wird_nicht_vergessen(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"market": "DE", "watch_complete": True}))
        self.assertTrue(self.sp.enqueue(teile(), meta={"market": "DE", "watch_complete": False}))
        self.assertEqual(len(self.offen()), 1)
        srv = FakeServer()
        erg = S.sende_offene(self.sp, srv)
        # out51 P2 (Bauleitung 26.12.): die zusammengefuehrte Abwertung (False) bleibt im Spool erhalten, deshalb
        # wird das Buendel zurueckgehalten statt gesendet (frueher: gesendet, dann watch_unvollstaendig)
        b = json.loads((self.ordner / "offen" / self.offen()[0]).read_text(encoding="ascii"))
        self.assertIs(b["meta"]["watch_complete"], False)
        self.assertEqual((erg["zurueckgehalten"], erg["offen"], erg["bestaetigt"], srv.aufrufe), (1, 1, 0, 0))
        self.assertFalse(S.import_ok(erg))

    # Pruefer P3-8: %LOCALAPPDATA%\Temp ist im Betrieb keine Ablage
    def test_temp_im_betrieb_abgewiesen(self):
        with patch.object(S, "_TEST_BASIS", None):
            sp = S.Spool(Path(tempfile.gettempdir()) / "zoe_spool_nie", min_frei=0)
            self.assertIs(sp.enqueue(teile()), False)
            self.assertEqual(sp.letzter_fehler, "ordner_unzulaessig")


if __name__ == "__main__":
    unittest.main()
