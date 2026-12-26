"""Runde 3 (Codex + unabhaengiger Pruefer, 23.12.2026): zuerst rote Tests, dann Korrektur.
Nur Temp-Ordner (unter %LOCALAPPDATA%\\Temp), kein Netz."""
import ctypes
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


def alt_machen(p: Path):
    t = time.time() - 2 * S.TMP_ALTER_S
    os.utime(p, (t, t))


class R3(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.ordner = Path(self.tmp.name) / "spool"
        self.sp = S.Spool(self.ordner, min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    def offen(self):
        return sorted(p.name for p in (self.ordner / "offen").glob("*.json"))

    def quar(self):
        return sorted(p.name for p in (self.ordner / "quarantaene").glob("*.json"))

    # P1 (Codex 1, Pruefer P1): Fehlbetrag muss einen Abbruch ueberleben
    def test_fehlbetrag_ueberlebt_abbruch(self):
        self.assertTrue(self.sp.enqueue(teile(2, 1), meta={"watch_complete": True}))
        aufrufe = {"n": 0}

        def senden1(teil):
            aufrufe["n"] += 1
            if "events" in teil:
                return {"written": {"events": 1}}          # Fehlbetrag
            raise ConnectionError("netz")
        erg1 = S.sende_offene(self.sp, senden1)
        self.assertFalse(S.import_ok(erg1))
        srv = FakeServer()
        erg2 = S.sende_offene(self.sp, srv)
        # out51 P2 (Bauleitung 26.12.): der metrics-Teil steht nach dem Netzfehler "unterwegs" ohne Ergebnis ->
        # ungeklaert: kein erneuter Versand, keine Quarantaene; der Fehlbetrag ueberlebt dauerhaft in der Quittung
        self.assertEqual((erg2["quarantaene"], erg2["bestaetigt"], erg2["ungeklaert"], srv.aufrufe), (0, 0, 1, 0))
        self.assertFalse(S.import_ok(erg2))
        self.assertEqual(self.quar(), [])
        f = self.ordner / "offen" / self.offen()[0]
        q = json.loads(f.with_suffix(".quittung").read_text(encoding="ascii"))
        self.assertEqual((q["ergebnisse"]["0"]["status"], q["unterwegs"]), ("fehlbetrag", 1))

    def test_wiederholt_ueberlebt_abbruch(self):
        self.assertTrue(self.sp.enqueue(teile(2, 1), meta={"watch_complete": True}))
        srv = FakeServer()
        srv({"events": [dict(e) for e in teile(2, 1)[0]["events"]]})   # Server hat Teil 0 schon
        f = self.ordner / "offen" / self.offen()[0]
        q = S.leere_quittung(S._hash(list(teile(2, 1))))
        q.update(versuche=1, unterwegs=0)               # Absturz nach Serverannahme von Teil 0
        f.with_suffix(".quittung").write_text(json.dumps(q), encoding="ascii")
        calls = {"n": 0}

        def senden1(teil):
            calls["n"] += 1
            if calls["n"] == 2:
                raise ConnectionError("netz")
            return srv(teil)
        roh = f.with_suffix(".quittung").read_bytes()
        erg1 = S.sende_offene(self.sp, senden1)
        n = srv.aufrufe
        erg2 = S.sende_offene(self.sp, srv)
        # out51 P2 (Bauleitung 26.12.): Teil 0 "unterwegs" ohne Ergebnis -> ungeklaert, in beiden Laeufen kein
        # Versand (frueher: Wiederholung, Status "wiederholt"); Quittung bleibt unveraendert fuer den Abgleich
        self.assertEqual((calls["n"], srv.aufrufe, n), (0, 1, 1))
        for e in (erg1, erg2):
            self.assertEqual((e["bestaetigt"], e["wiederholt"], e["ungeklaert"], e["offen"]), (0, 0, 1, 1))
            self.assertFalse(S.import_ok(e))
        self.assertEqual(f.with_suffix(".quittung").read_bytes(), roh)
        self.assertEqual(self.offen(), [f.name])
        self.assertIsNone(self.sp.status(S._hash(list(teile(2, 1)))))   # kein Beleg ohne Versand

    def test_quarantaene_scheitert_wird_nicht_als_erfolg_gezaehlt(self):
        self.assertTrue(self.sp.enqueue(teile(2, 0), meta={"watch_complete": True}))
        with patch.object(self.sp, "in_quarantaene", return_value=False):
            erg = S.sende_offene(self.sp, lambda t: {"written": {"events": 1}})
        self.assertEqual((erg["quarantaene"], erg["fehlgeschlagen"]), (0, 1))
        erg2 = S.sende_offene(self.sp, FakeServer())
        self.assertEqual((erg2["quarantaene"], erg2["bestaetigt"]), (1, 0))

    # Codex 2: kaputte Datei gleichen Namens darf kein True ergeben, ohne dass gueltig abgelegt ist
    def test_kaputte_gleichnamige_datei_kein_falsches_true(self):
        self.assertTrue(self.sp.enqueue(teile()))
        f = self.ordner / "offen" / self.offen()[0]
        f.write_bytes(f.read_bytes()[:40])
        self.assertIs(self.sp.enqueue(teile()), True)
        gueltig = [b for _p, b in self.sp.offene()]
        self.assertEqual(len(gueltig), 1)

    # Codex 3 / Pruefer P3-2: Duplikat einer abgelehnten ID wird nie gesendet
    def test_duplikat_einer_abgelehnten_id_nie_gesendet(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        kopie = (self.ordner / "offen" / self.offen()[0]).read_bytes()
        srv = FakeServer(ablehnen_bei=1)
        S.sende_offene(self.sp, srv)
        n = srv.aufrufe
        name = self.quar()[0]
        ns = int(name[:20]) + 5
        (self.ordner / "offen" / f"{ns:020d}{name[20:]}").write_bytes(kopie)   # spaet auftauchendes Duplikat
        S.sende_offene(self.sp, srv)
        self.assertEqual(srv.aufrufe, n)

    def test_temp_rest_einer_abgelehnten_id_wird_nicht_befoerdert(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        f = self.ordner / "offen" / self.offen()[0]
        kopie = f.read_bytes()
        srv = FakeServer(ablehnen_bei=1)
        S.sende_offene(self.sp, srv)
        rest = f.with_name(f".{f.name}.1.2.tmp")
        rest.write_bytes(kopie)
        alt_machen(rest)
        n = srv.aufrufe
        S.sende_offene(self.sp, srv)
        self.assertEqual(srv.aufrufe, n)
        self.assertFalse(rest.exists())

    # Codex 4 / Pruefer P3-1: Lesefehler != Defekt
    def test_kurzer_lesefehler_der_quittung_keine_quarantaene(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        f = self.ordner / "offen" / self.offen()[0]
        self.sp.quittung_schreiben(f, S.leere_quittung(S._hash(list(teile()))))
        echt = Path.read_text

        def gesperrt(self_p, *a, **k):
            if self_p.suffix == ".quittung":
                raise PermissionError(32, "sharing")
            return echt(self_p, *a, **k)
        with patch("euler_spool.Path.read_text", gesperrt):
            erg = S.sende_offene(self.sp, FakeServer())
        self.assertEqual((erg["quarantaene"], erg["fehlgeschlagen"]), (0, 1))
        self.assertEqual(self.quar(), [])
        self.assertEqual(S.sende_offene(self.sp, FakeServer())["bestaetigt"], 1)

    # Codex 6 / Pruefer P3-4: Wachstum begrenzt, Nachweis bleibt
    def test_quarantaene_begrenzt_failclosed_nachweis_bleibt(self):
        # Strategie: Quarantaene wird nie automatisch geloescht; ist sie voll, lehnt die Ablage ab
        sp = S.Spool(self.ordner, min_frei=0, max_quar_dateien=1)
        self.assertTrue(sp.enqueue(teile(start=0), meta={"watch_complete": True}))
        self.assertTrue(sp.enqueue(teile(start=50), meta={"watch_complete": True}))
        erg = S.sende_offene(sp, lambda t: (_ for _ in ()).throw(S.Abgelehnt()))
        self.assertEqual(len(self.quar()), 2)                   # Sender verschiebt trotzdem (nie erneut senden)
        self.assertEqual(erg["quarantaene_bestand"], 2)
        self.assertIs(sp.enqueue(teile(start=100)), False)
        self.assertEqual(sp.letzter_fehler, "quarantaene_voll")
        self.assertIs(sp.enqueue(teile(start=0)), True)        # abgelehnte ID: Nachweis im Statusbuch
        self.assertEqual(self.offen(), [])

    def test_verwaiste_nebendateien_werden_aufgeraeumt(self):
        (self.ordner / "offen").mkdir(parents=True)
        w = self.ordner / "offen" / ("00000000000000000001_" + "a" * 32 + ".quittung")
        w.write_text("{}", encoding="ascii")
        t = self.ordner / ".quittungen.json.1.2.tmp"
        t.write_text("x", encoding="ascii")
        alt_machen(w)
        alt_machen(t)
        S.sende_offene(self.sp, FakeServer())
        self.assertFalse(w.exists())
        self.assertFalse(t.exists())

    # Codex 7
    def test_events_rejected_auch_beim_metrics_teil(self):
        self.assertFalse(S.abgleich({"metrics": 2}, {"written": {"metrics": 2}, "events_rejected": 1})["ok"])

    # Codex 8 / Pruefer P3-3: nur lokale, zugelassene Ablage
    def test_nur_lokale_zugelassene_ablage(self):
        for o in (r"\\server\share\spool", str(Path(self.tmp.name) / "Geteilte Ablagen" / "spool"),
                  str(Path(self.tmp.name) / "My Drive" / "spool"), "C:/zoe_spool_test_nie_anlegen"):
            sp = S.Spool(o, min_frei=0)
            self.assertIs(sp.enqueue(teile()), False, o)
            self.assertEqual(sp.letzter_fehler, "ordner_unzulaessig", o)
        self.assertFalse(Path("C:/zoe_spool_test_nie_anlegen").exists())

    # Pruefer P2: Gift-Buendel blockiert nicht die Warteschlange, globaler Ausfall quarantaenisiert nichts
    def test_gift_buendel_blockiert_nicht(self):
        self.assertTrue(self.sp.enqueue(teile(start=0), meta={"watch_complete": True}))
        self.assertTrue(self.sp.enqueue(teile(start=50), meta={"watch_complete": True}))
        srv = FakeServer()

        def senden(teil):
            (art, zeilen), = teil.items()
            if any(z.get("event_id") == "e0" or z.get("measured_at", "").endswith("08:00:00Z") for z in zeilen):
                raise S.SendeFehler(500)
            return srv(teil)
        erg = S.sende_offene(self.sp, senden)
        self.assertEqual(erg["bestaetigt"], 1)                 # Buendel 2 kommt trotzdem durch
        gift = self.offen()                                    # nur noch Buendel 1 (Teil 0 unterwegs)
        self.assertEqual(len(gift), 1)
        n = srv.aufrufe
        for i in range(S.MAX_GIFT_LAEUFE):                    # laufend neue gesunde Daten
            self.assertTrue(self.sp.enqueue(teile(start=100 + 10 * i), meta={"watch_complete": True}))
            erg = S.sende_offene(self.sp, senden)
            # out51 P2 (Bauleitung 26.12.): das Gift-Buendel hat einen ungeklaerten Teil (500 nach Absenden) ->
            # wird nie erneut gesendet, blockiert aber nichts: die gesunden Buendel gehen weiter durch
            self.assertEqual((erg["bestaetigt"], erg["ungeklaert"]), (1, 1))
        self.assertEqual(srv.aufrufe - n, 2 * S.MAX_GIFT_LAEUFE)   # nur die gesunden Teile
        # keine Quarantaene mehr ueber Gift-Zaehlung: das Buendel bleibt mit Quittung liegen (spaeterer Abgleich)
        self.assertEqual(self.quar(), [])
        self.assertEqual(self.offen(), gift)
        self.assertTrue((self.ordner / "offen" / gift[0]).with_suffix(".quittung").exists())

    def test_globaler_ausfall_quarantaenisiert_nichts(self):
        for s in (0, 50, 100):
            self.assertTrue(self.sp.enqueue(teile(start=s), meta={"watch_complete": True}))
        aufrufe = {"n": 0}

        def senden(teil):
            aufrufe["n"] += 1
            raise S.SendeFehler(503)
        fehler = []
        for _ in range(S.MAX_GIFT_LAEUFE + 3):
            erg = S.sende_offene(self.sp, senden)
            fehler.append(erg["fehler"])
        # out51 P2 (Bauleitung 26.12.): jeder 503 nach dem Absenden laesst den Teil ungeklaert -> das Buendel wird nie
        # erneut gesendet. Lauf 1: zwei Versuche (globaler Ausfall), Lauf 2: das dritte, danach kein Netzaufruf mehr.
        self.assertEqual(fehler[:2], ["server", "server"])
        self.assertEqual(set(fehler[2:]), {None})
        self.assertEqual((erg["ungeklaert"], erg["offen"], erg["fehlgeschlagen"]), (3, 3, 0))
        self.assertFalse(S.import_ok(erg))
        self.assertEqual(self.quar(), [])
        self.assertEqual(len(self.offen()), 3)
        self.assertEqual(aufrufe["n"], 3)                     # jedes Buendel hoechstens einmal

    def test_401_403_429_stoppen_sofort_mit_risiko(self):
        for code, art in ((401, "auth"), (403, "auth"), (429, "rate")):
            sp = S.Spool(Path(self.tmp.name) / f"s{code}", min_frei=0)
            self.assertTrue(sp.enqueue(teile(start=0), meta={"watch_complete": True}))
            self.assertTrue(sp.enqueue(teile(start=50), meta={"watch_complete": True}))
            aufrufe = {"n": 0}

            def senden(teil, c=code):
                aufrufe["n"] += 1
                raise S.SendeFehler(c)
            erg = S.sende_offene(sp, senden)
            self.assertEqual((erg["fehler"], erg["risiko"], aufrufe["n"]), (art, True, 1))
            self.assertFalse(S.import_ok(erg))

    def test_413_422_gelten_als_abgelehnt(self):
        for code in (413, 422):
            sp = S.Spool(Path(self.tmp.name) / f"s{code}", min_frei=0)
            self.assertTrue(sp.enqueue(teile(2, 0), meta={"watch_complete": True}))
            erg = S.sende_offene(sp, lambda t, c=code: (_ for _ in ()).throw(S.SendeFehler(c)))
            self.assertEqual(erg["quarantaene"], 1)

    # Codex (00) P1-1: error/andere *_rejected/andere Art
    def test_abgleich_streng(self):
        for antwort in ({"error": "x", "written": {"events": 2}}, {"ok": False, "written": {"events": 2}},
                        {"written": {"events": 2}, "checks_rejected": 1},
                        {"written": {"events": 2}, "events_rejected": True},
                        {"written": {"events": 2, "metrics": 3}}):
            self.assertFalse(S.abgleich({"events": 2}, antwort)["ok"], antwort)
        self.assertTrue(S.abgleich({"events": 2}, {"written": {"events": 2, "metrics": 0, "rooms": 1}})["ok"])

    # Codex (00) P1-4: formal passende, aber falsche Quittung ergibt nie "bestaetigt"
    def test_gefaelschte_quittung_wird_defekt(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        f = self.ordner / "offen" / self.offen()[0]
        bid = S._hash(list(teile()))
        for q in ({"id": "f" * 32, "ergebnisse": {}, "versuche": 0, "unterwegs": None, "gift": 0},
                  {"id": bid, "ergebnisse": {"0": {"status": "vollstaendig"}, "1": {"status": "vollstaendig"}},
                   "versuche": 0, "unterwegs": None, "gift": 0},
                  {"id": bid, "ergebnisse": {"0": {"status": "vollstaendig", "gesendet": 2, "angenommen": True}},
                   "versuche": 0, "unterwegs": None, "gift": 0},
                  {"id": bid, "ergebnisse": {"7": {"status": "abgelehnt"}}, "versuche": 0, "unterwegs": None, "gift": 0},
                  {"id": bid, "ergebnisse": {}, "versuche": False, "unterwegs": None, "gift": 0}):
            f.with_suffix(".quittung").write_text(json.dumps(q), encoding="ascii")
            b = self.sp._lesen(f)
            with self.assertRaises(S.SpoolFehler):
                self.sp.quittung_lesen(f, b)
        srv = FakeServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertEqual((erg["bestaetigt"], erg["quarantaene"], srv.aufrufe), (0, 1, 0))

    def test_parallele_threads_nach_frist_eine_datei(self):
        # Adapter 1e54064: enqueue laeuft im Thread und kann nach der Frist weiterlaufen
        import threading
        ergebnisse = []
        t = [threading.Thread(target=lambda: ergebnisse.append(self.sp.enqueue(teile()))) for _ in range(6)]
        for x in t:
            x.start()
        for x in t:
            x.join()
        self.assertEqual(ergebnisse, [True] * 6)
        self.assertEqual(len(self.offen()), 1)

    @unittest.skipUnless(os.name == "nt", "nur Windows")
    def test_winerror_zuordnung(self):
        for code, typ in ((32, PermissionError), (2, FileNotFoundError)):
            def fake(src, dst, flags, c=code):
                ctypes.set_last_error(c)
                return 0
            with patch("euler_spool._move_file_ex", return_value=fake):
                with self.assertRaises(typ):
                    S._umbenennen(Path(self.tmp.name) / "a", Path(self.tmp.name) / "b")


if __name__ == "__main__":
    unittest.main()
