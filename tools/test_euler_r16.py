"""Runde 16 (Codex v15: 2 P2; Pruefer v15: 1 P2 + P3): zuerst rote Tests, dann Korrektur.
Nur Temp-Ordner (Nachbildung des alten Leser-Ordners), kein Netz."""
import os
import sys
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r13 as R13  # noqa: E402
import test_euler_r15 as R15  # noqa: E402
from test_euler_spool import teile  # noqa: E402


class R16Pruefer(R13.R13):
    """Pruefer v15: P2 Hardlink + P3-1 bis P3-6."""

    def roh2(self, ze=None, **kw):
        args = dict(aktiv=True, ze=ze or TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                    versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def einrichten(self):
        self.kontroll.mkdir(parents=True, exist_ok=True)
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)

    def junction(self, name):
        import _winapi
        _winapi.CreateJunction(str(self.alt), str(self.kontroll / name))
        self.addCleanup(lambda: os.path.lexists(self.kontroll / name) and os.rmdir(self.kontroll / name))

    def mitschreiben(self):
        pfade = {"stat": [], "lesen": [], "open": []}
        e_stat, e_rt, e_open = os.stat, Path.read_text, os.open

        def st(p, *a, **k):
            pfade["stat"].append(os.fspath(p) if not isinstance(p, int) else "")
            return e_stat(p, *a, **k)

        def rt(selbst, *a, **k):
            pfade["lesen"].append(str(selbst))
            return e_rt(selbst, *a, **k)

        def op(p, *a, **k):
            pfade["open"].append(os.fspath(p))
            return e_open(p, *a, **k)
        return pfade, (patch("os.stat", st), patch.object(Path, "read_text", rt), patch("os.open", op))

    # P2: Hardlink als zuteilung.json
    def test_hardlink_zuteilung_abgewiesen(self):
        self.einrichten()
        os.link(self.alt_sperre, self.zut)
        try:
            gelesen = []
            echt = A._lesen_ohne_umleitung
            ze = TA.FakeZE()
            with patch("euler_aufrufer._lesen_ohne_umleitung",
                       side_effect=lambda p, *a, **k: (gelesen.append(str(p)), echt(p, *a, **k))[1]):
                erg = self.roh2(ze)
            self.assertEqual((erg["zustand"], erg.get("grund"), ze.aufrufe, gelesen),
                             ("keine_zuteilung", "zuteilung_ort", 0, []))
            with self.assertRaises(A.ZuteilungFehler):
                A.zuteilung_lesen(self.zut, TA.T.NOW)
            with self.assertRaises((ValueError, S.SpoolFehler, OSError)):
                A.zuteilung_schreiben(self.zut, [TA.raum()], TA.T.NOW)
        finally:
            os.unlink(self.zut)
        self.alt_unberuehrt()

    # P3-1: Ablage verschwindet waehrend des Adapterlaufs -> Alarm + Prozess-Halt
    def test_ablage_weg_im_adapterlauf(self):
        self.einrichten()
        self.zuteilen([TA.raum()])
        ze = R15.AdapterNah(lambda: os.rename(self.spool.ordner / "quarantaene", self.spool.ordner / "q2"))
        self.roh2(ze)
        self.assertEqual(ze.verbunden, 0)
        self.assertIn("ablage_weg", self.alarme)
        self.assertIsNotNone(A._PROZESS_HALT)                     # ablage_weg oder spezifischer (watch_reparatur)

    # P3-2: tief verschachteltes JSON
    def test_tiefes_json(self):
        self.einrichten()
        self.zut.write_bytes(b"[" * 100000)
        self.assertEqual(self.roh2()["zustand"], "keine_zuteilung")
        self.assertIn("zuteilung_unlesbar", self.alarme)

    # P3-3: feste Dateinamen folgen keiner Umleitung
    @unittest.skipUnless(os.name == "nt", "nur Windows")
    def test_reparatur_als_junction(self):
        self.einrichten()
        self.zuteilen([TA.raum()])
        self.junction(A.REPARATUR)
        pfade, patches = self.mitschreiben()
        with patches[0], patches[1], patches[2]:
            erg = self.roh2()
        j = str(self.kontroll / A.REPARATUR)
        self.assertEqual(erg["zustand"], "reparatur_noetig")
        self.assertNotIn(j, pfade["stat"] + pfade["lesen"] + pfade["open"])
        self.alt_unberuehrt()

    @unittest.skipUnless(os.name == "nt", "nur Windows")
    def test_sendesperre_und_marker_als_junction(self):
        for name, zustand in ((A.SENDESPERRE, "sendesperre"), (A.VERSANDMARKER, "versand_ungeklaert")):
            self.einrichten()
            self.zuteilen([TA.raum()])
            self.junction(name)
            pfade, patches = self.mitschreiben()
            with patches[0], patches[1], patches[2]:
                erg = self.roh2()
            self.assertEqual(erg["zustand"], zustand)
            self.assertNotIn(str(self.kontroll / name), pfade["stat"] + pfade["lesen"] + pfade["open"])
            os.rmdir(self.kontroll / name)
        self.alt_unberuehrt()

    # P3-3/P3-4: aufrufer.lock als Junction, Ordner oder Hardlink -> nie oeffnen, Alarm statt stillem doppelstart
    def test_laufsperre_eintrag_unzulaessig(self):
        self.einrichten()
        self.zuteilen([TA.raum()])
        lock = self.kontroll / "aufrufer.lock"
        faelle = [("ordner", lambda: lock.mkdir(), lambda: lock.rmdir()),
                  ("hardlink", lambda: os.link(self.alt_sperre, lock), lambda: lock.unlink())]
        if os.name == "nt":
            faelle.append(("junction", lambda: self.junction("aufrufer.lock"), lambda: os.rmdir(lock)))
        for art, an, ab in faelle:
            self.alarme.clear()
            an()
            pfade, patches = self.mitschreiben()
            ze = TA.FakeZE()
            with patches[2]:
                erg = self.roh2(ze)
            ab()
            self.assertEqual((erg["zustand"], ze.aufrufe), ("laufsperre_fehler", 0), art)
            self.assertIn("laufsperre_fehler", self.alarme, art)
            self.assertNotIn(str(lock), pfade["open"], art)
        self.alt_unberuehrt()

    def test_echte_doppelsperre_bleibt_doppelstart(self):
        self.einrichten()
        self.zuteilen([TA.raum()])
        fremd = A.Laufsperre(self.kontroll)
        self.assertTrue(fremd.nehmen())
        try:
            self.assertEqual(self.roh2()["zustand"], "doppelstart")
        finally:
            fremd.freigeben()
        self.assertNotIn("laufsperre_fehler", self.alarme)

    def test_spool_sperre_folgt_keinem_hardlink(self):
        self.einrichten()
        os.link(self.alt_sperre, self.spool.ordner / "ablage.lock")
        try:
            self.assertIsNone(self.spool._sperre("ablage.lock", 0))
        finally:
            (self.spool.ordner / "ablage.lock").unlink()
        self.alt_unberuehrt()

    # P3-5: nur druckbare ASCII-Zeichen im Ablagepfad
    def test_nur_ascii_pfade(self):
        t = Path(self.tmp.name)
        for o in (t / "zoe_live_raſter", t / "müller" / "x", t / "a\tb"):
            with self.assertRaises(S.SpoolFehler, msg=repr(str(o))):
                S.Spool(o)._ordner_pruefen()

    # P3-6: kurzer Lesekonflikt wird wiederholt (kein Alarm-Rauschen)
    @unittest.skipUnless(os.name == "nt", "nur Windows")
    def test_kurzer_lesekonflikt_wiederholt(self):
        import ctypes
        from ctypes import wintypes
        self.zuteilen([TA.raum()])
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.CreateFileW.restype = wintypes.HANDLE
        k32.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
                                    wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
        k32.CloseHandle.argtypes = [wintypes.HANDLE]
        h = k32.CreateFileW(str(self.zut), 0x80000000, 0, None, 3, 0x80, None)   # exklusiv, kein Teilen
        self.assertNotEqual(h, wintypes.HANDLE(-1).value)
        t = threading.Timer(0.03, lambda: k32.CloseHandle(h))
        t.start()
        try:
            self.assertEqual(len(A.zuteilung_lesen(self.zut, TA.T.NOW)), 1)
        finally:
            t.join()


@unittest.skipUnless(os.name == "nt", "nur Windows")
class R16Junction(TA.Aufrufer):
    """Codex v15 P2-1: Halt-Ordner waehrend des Versands gegen eine Junction getauscht."""

    def setUp(self):
        super().setUp()
        self.leer = Path(self.tmp.name) / "fremd"
        self.leer.mkdir()

    def tauschen(self):
        import _winapi
        os.rename(self.halt_ordner, Path(self.tmp.name) / "halt_alt")
        _winapi.CreateJunction(str(self.leer), str(self.halt_ordner))

    def tearDown(self):
        if os.path.lexists(self.halt_ordner) and os.lstat(self.halt_ordner).st_file_attributes & 0x400:
            os.rmdir(self.halt_ordner)
        super().tearDown()

    def roh(self, senden, health=None):
        return A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                      halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=senden,
                      health_senden=health or self.health.append, api_key_fn=lambda: "x",
                      approved=lambda *_: True, watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True,
                      pause_fn=lambda: False, versand_freigabe=lambda: True, alarm_fn=self.alarme.append,
                      jetzt_ms_fn=lambda: TA.T.NOW)

    def test_tausch_zwischen_teilen_stoppt_versand_und_health(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        for i in range(3):
            self.assertTrue(self.spool.enqueue(teile(start=10 * i), meta={"watch_complete": True}))
        self.zuteilen([])
        srv = TA.Server()
        z = {"n": 0}

        def senden(teil):
            z["n"] += 1
            r = srv(teil)
            if z["n"] == 1:
                self.tauschen()
            return r
        self.roh(senden)
        self.assertEqual(z["n"], 1)                                # kein weiterer Netzaufruf
        self.assertEqual(self.health, [])
        self.assertEqual(os.listdir(self.leer), [])                # nichts am Ziel geschrieben

    def test_tausch_dann_429_schreibt_nicht_ins_ziel(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(self.spool.enqueue(teile(), meta={"watch_complete": True}))
        self.zuteilen([])

        def senden(teil):
            self.tauschen()
            raise S.SendeFehler(429)
        self.roh(senden)
        self.assertEqual(os.listdir(self.leer), [])
        self.assertIsNotNone(A._PROZESS_HALT)

    def test_schreibhelfer_folgen_keiner_junction(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.tauschen()
        self.assertFalse(A._halt_dauerhaft(self.kontroll, self.halt_ordner, "x"))
        self.assertFalse(A._vorbehalt_setzen(self.kontroll, self.halt_ordner))
        self.assertTrue(A._halt_liegt(self.halt_ordner))         # Umleitung gilt als Halt (fail-closed)
        self.assertEqual(os.listdir(self.leer), [])

    def test_ohne_tausch_alle_teile(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        for i in range(3):
            self.assertTrue(self.spool.enqueue(teile(start=10 * i), meta={"watch_complete": True}))
        self.zuteilen([])
        z = {"n": 0}
        srv = TA.Server()

        def senden(teil):
            z["n"] += 1
            return srv(teil)
        self.roh(senden)
        self.assertGreater(z["n"], 1)


class R16Temp(unittest.TestCase):
    """Codex v15 P2-2: Windows-Alias 'Temp.' / abschliessendes Leerzeichen umgeht die Temp-Sperre."""

    def test_komponente_mit_punkt_oder_leerzeichen_am_ende(self):
        t = Path(S._TEST_BASIS)
        for o in (t / "Temp." / "spool", t / "abc " / "spool", t / "x" / "y.", str(t) + "\\x\\..\\y"):
            with self.assertRaises(S.SpoolFehler, msg=str(o)):
                S.Spool(o)._ordner_pruefen()

    @unittest.skipUnless(os.name == "nt", "nur Windows")
    def test_betrieb_temp_alias_abgewiesen(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            lad = Path(d) / "lad"
            (lad / "Temp").mkdir(parents=True)
            with patch.dict(os.environ, {"LOCALAPPDATA": str(lad)}), patch.object(S, "_TEST_BASIS", None):
                with self.assertRaises(S.SpoolFehler):
                    S.Spool(lad / "Temp." / "spool")._ordner_pruefen()
                gut = S.Spool(lad / "zoe_euler" / "spool")
                gut._ordner_pruefen()                                     # normaler Ort bleibt zulaessig
                # aufgeloester Pfad unter Temp (Verteidigung in der Tiefe)
                with patch("os.path.realpath", return_value=str(lad / "Temp" / "spool")):
                    with self.assertRaises(S.SpoolFehler):
                        gut._keine_umleitung()

    def test_normale_namen_bleiben_zulaessig(self):
        t = Path(S._TEST_BASIS)
        for o in (t / "zoe_euler" / "spool", t / "a.b" / "c", t / "v1.2x"):
            S.Spool(o)._ordner_pruefen()


if __name__ == "__main__":
    unittest.main()
