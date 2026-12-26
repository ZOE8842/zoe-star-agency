"""Runde 5 (Codex auf v4 + unabhaengiger Pruefer, 23.12.2026): zuerst rote Tests, dann Korrektur.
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


def alt_machen(p: Path):
    t = time.time() - 2 * S.TMP_ALTER_S
    os.utime(p, (t, t))


class R5(unittest.TestCase):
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

    # Codex v4 P1 / Pruefer v4 P2-1: Lesefehler beim Abschluss stoppt, kein Rueckgriff auf alte meta
    def test_meta_lesefehler_beim_abschluss_stoppt(self):
        t = teile(2, 0)
        self.assertTrue(self.sp.enqueue(t, meta={"watch_complete": True}))
        name = self.offen()[0]
        echt = S._lesen_mit_retry
        z = {"herab": False}

        def senden(teil):
            if not z["herab"]:
                self.assertTrue(self.sp.enqueue(t, meta={"watch_complete": False}))
                z["herab"] = True
            return {"written": {"events": 2}}

        def lesen(p):
            if z["herab"] and Path(p).name == name:
                raise PermissionError(32, "gesperrt")
            return echt(p)
        with patch("euler_spool._lesen_mit_retry", side_effect=lesen):
            erg = S.sende_offene(self.sp, senden)
        self.assertFalse(S.import_ok(erg))
        self.assertEqual(erg["bestaetigt"], 0)
        self.assertEqual(len(self.offen()), 1)

    # Codex v4 P2-2: Quittungsumzug scheitert -> kein Erfolg, Quittung geht nie verloren
    def test_quittungsumzug_scheitert_stopp_und_erhalt(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        echt = S._umbenennen

        def umb(src, dst):
            if Path(src).suffix == ".quittung":
                raise PermissionError(32, "gesperrt")
            return echt(src, dst)
        srv = FakeServer(ablehnen_bei=1)
        with patch("euler_spool._umbenennen", side_effect=umb):
            erg = S.sende_offene(self.sp, srv)
        self.assertEqual(erg["quarantaene"], 0)
        self.assertGreaterEqual(erg["fehlgeschlagen"], 1)
        rest = list((self.ordner / "offen").glob("*.quittung"))
        self.assertEqual(len(rest), 1)
        alt_machen(rest[0])
        erg2 = S.sende_offene(self.sp, srv)           # Nachtrag: Quittung wandert in die Quarantaene
        self.assertEqual(list((self.ordner / "offen").glob("*.quittung")), [])
        self.assertEqual(len(list((self.ordner / "quarantaene").glob("*.quittung"))), 1)
        self.assertFalse(S.import_ok(erg2))

    # Codex v4 P2-3: Aufraeumfehler stoppen vor dem Netz
    def test_aufraeumfehler_stoppt_vor_netz(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        rest = self.ordner / "offen" / (".00000000000000000001_" + "0" * 32 + ".json.1.2.tmp")
        rest.write_bytes(b"{halb")
        alt_machen(rest)
        srv = FakeServer()
        with patch("euler_spool.Path.unlink", side_effect=PermissionError(32, "gesperrt")):
            erg = S.sende_offene(self.sp, srv)
        self.assertEqual(srv.aufrufe, 0)
        self.assertEqual(erg["fehler"], "ablage")

    def test_bestand_stat_fehler_zaehlt_konservativ(self):
        (self.ordner / "quarantaene").mkdir(parents=True)
        (self.ordner / "quarantaene" / ("00000000000000000001_" + "a" * 32 + ".json")).write_bytes(b"x")
        with patch("euler_spool.Path.stat", side_effect=PermissionError(32, "gesperrt")):
            n, _b = self.sp._quar_bestand()
        self.assertEqual(n, 1)

    # Codex v4 P2-4: junge Nachweise werden nie wegen der Anzahl verdraengt
    def test_junge_nachweise_nicht_verdraengt_failclosed(self):
        with patch.object(S, "MAX_STATUS", 3):
            for i in range(3):
                self.sp._status_setzen(f"{i:032x}", "bestaetigt")
            with self.assertRaises(S.SpoolFehler):
                self.sp._status_setzen("f" * 32, "bestaetigt")
            self.assertEqual(self.sp.status(f"{0:032x}"), "bestaetigt")

    # Codex v4 P2-5 / Pruefer P3-3: nur echte Vollbestaetigung mit Netzkontakt zaehlt als Erfolg fuer Gift
    def test_wiederholt_zaehlt_nicht_als_erfolg_fuer_gift(self):
        a, b = teile(2, 0, start=0), teile(2, 0, start=50)
        self.assertTrue(self.sp.enqueue(a, meta={"watch_complete": True}))
        self.assertTrue(self.sp.enqueue(b, meta={"watch_complete": True}))

        def senden(teil):
            e = teil["events"][0]["event_id"]
            if e == "e0":
                raise S.SendeFehler(500)
            return {"written": {"events": 0}}                 # B: nur Duplikat (siehe unterwegs)
        fb = self.ordner / "offen" / self.offen()[1]
        q = S.leere_quittung(S._hash(list(b)))
        q.update(versuche=1, unterwegs=0)
        fb.with_suffix(".quittung").write_text(json.dumps(q), encoding="ascii")
        S.sende_offene(self.sp, senden)
        fa = self.ordner / "offen" / self.offen()[0]
        qa = self.sp.quittung_lesen(fa, self.sp._lesen(fa))
        self.assertEqual(qa["gift"], 0)

    # Pruefer v4 P3-2: Duplikat-Zusammenfuehrung verliert watch_complete=False nicht
    def test_duplikat_meta_und_verknuepfung(self):
        t = teile()
        self.assertTrue(self.sp.enqueue(t, meta={"watch_complete": True}))
        f = self.ordner / "offen" / self.offen()[0]
        b = json.loads(f.read_text())
        kopf = {k: b[k] for k in ("v", "id", "angelegt_ns", "zaehler", "teile")}
        kopf["meta"] = {"watch_complete": False}
        kopf["angelegt_ns"] += 7
        dup = self.ordner / "offen" / f"{kopf['angelegt_ns']:020d}_{b['id']}.json"
        dup.write_bytes(S._kanonisch({**kopf, "pruefsumme": S._hash(kopf)}))
        srv = FakeServer()
        erg = S.sende_offene(self.sp, srv)
        # out51 P2 (Bauleitung 26.12.): die Zusammenfuehrung behaelt watch_complete=False, deshalb wird das Buendel
        # zurueckgehalten statt gesendet (frueher: gesendet, dann watch_unvollstaendig)
        self.assertEqual(len(self.offen()), 1)
        b2 = json.loads((self.ordner / "offen" / self.offen()[0]).read_text())
        self.assertEqual((b2["id"], b2["meta"]["watch_complete"]), (b["id"], False))
        self.assertEqual((erg["zurueckgehalten"], erg["offen"], erg["bestaetigt"], srv.aufrufe), (1, 1, 0, 0))
        self.assertFalse(S.import_ok(erg))

    # Spool liefert die Metadaten vollstaendig bestaetigter Buendel (Raumabdeckung des Aufrufers)
    def test_bestaetigt_meta_nur_bei_vollbestaetigung(self):
        self.assertTrue(self.sp.enqueue(teile(start=0), meta={"market": "DE", "room_id": "123", "lauf": "ab" * 8,
                                                             "watch_complete": True}))
        erg = S.sende_offene(self.sp, FakeServer())
        self.assertEqual(erg["bestaetigt_meta"], [{"market": "DE", "room_id": "123", "lauf": "ab" * 8,
                                                   "watch_complete": True}])
        for falsch in ({"room_id": "x1"}, {"lauf": "zz"}, {"room_id": 5}):
            self.assertIs(self.sp.enqueue(teile(start=90), meta=falsch), False)

    def test_sperre_oeffnen_scheitert_ergebnis_statt_ausnahme(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        echt = self.sp._sperre

        def sperre(name, warte):
            if name == "ablage.lock":
                raise OSError("io")
            return echt(name, warte)
        with patch.object(self.sp, "_sperre", side_effect=sperre):
            erg = S.sende_offene(self.sp, FakeServer())
        self.assertEqual((erg["bestaetigt"], erg["fehler"]), (0, "ablage"))


if __name__ == "__main__":
    unittest.main()
