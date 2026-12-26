"""Runde 15 (Codex v14: 2 P2): zuerst rote Tests, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r13 as R13  # noqa: E402


class AdapterNah(TA.FakeZE):
    """Bildet die Reihenfolge des Adapters nach: Freigabe, Kontingent, Freigabe (guard), erst dann Verbindung."""

    def __init__(self, waehrend_kontingent=None, **kw):
        super().__init__(**kw)
        self.waehrend_kontingent = waehrend_kontingent
        self.verbunden = 0

    def euler_einmal(self, room, handle, api_key, *, control_dir, approved, watchlist, kontingent, frist_s, enqueue):
        self.aufrufe += 1
        if approved(room.base.copy(), handle) is not True:
            return {"zustand": "lokale_startsperre", "grund": "locked_or_unauthorized", "sperre": "lokal"}
        if self.waehrend_kontingent:
            self.waehrend_kontingent()
        if kontingent() is not True:
            return {"zustand": "euler_ungeprueft", "grund": "kontingent"}
        if approved(room.base.copy(), handle) is not True:      # guard() vor der Verbindung
            return {"zustand": "lokale_startsperre", "grund": "locked_or_unauthorized", "sperre": "lokal"}
        self.verbunden += 1
        return super().euler_einmal(room, handle, api_key, control_dir=control_dir, approved=approved,
                                    watchlist=watchlist, kontingent=kontingent, frist_s=frist_s, enqueue=enqueue)


class R15(R13.R13):
    def roh2(self, ze, pause=None, **kw):
        args = dict(aktiv=True, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True,
                    pause_fn=pause or (lambda: False), versand_freigabe=lambda: True, alarm_fn=self.alarme.append,
                    jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def vorbereiten(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)

    # Codex v14 P2-1: Halt waehrend des Kontingentabrufs -> keine Verbindung
    def test_halt_waehrend_kontingent_keine_verbindung(self):
        self.vorbereiten()
        h = self.halt_ordner
        ze = AdapterNah(lambda: (h / A.HALT_DATEI).write_text("Mensch", encoding="ascii"))
        self.roh2(ze)
        self.assertEqual(ze.verbunden, 0)
        self.assertEqual(self.health, [])

    def test_pause_waehrend_kontingent_keine_verbindung(self):
        self.vorbereiten()
        p = {"an": False}
        ze = AdapterNah(lambda: p.update(an=True))
        self.roh2(ze, pause=lambda: p["an"])
        self.assertEqual(ze.verbunden, 0)

    def test_kontrollordner_weg_waehrend_kontingent_keine_verbindung(self):
        self.vorbereiten()
        ze = AdapterNah(lambda: os.rename(self.spool.ordner / "quarantaene", self.spool.ordner / "q2"))
        self.roh2(ze)
        self.assertEqual(ze.verbunden, 0)

    def test_ohne_stoerung_verbindet(self):
        self.vorbereiten()
        ze = AdapterNah()
        self.assertEqual(self.roh2(ze)["zustand"], "gelaufen")
        self.assertEqual(ze.verbunden, 1)

    def test_freigabe_false_bleibt_false(self):
        self.vorbereiten()
        ze = AdapterNah()
        self.roh2(ze, approved=lambda *_: False)
        self.assertEqual(ze.verbunden, 0)

    # Codex v14 P2-2: zuteilung.json selbst darf kein Umleitungseintrag sein
    @unittest.skipUnless(os.name == "nt", "nur Windows")
    def test_zuteilung_als_junction_abgewiesen(self):
        import _winapi
        self.kontroll.mkdir(parents=True)
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        _winapi.CreateJunction(str(self.alt), str(self.zut))           # Eintrag zuteilung.json -> alter Ordner
        try:
            gelesen = []
            echt = A._lesen_ohne_umleitung if hasattr(A, "_lesen_ohne_umleitung") else None
            ze = TA.FakeZE()
            if echt:
                with patch("euler_aufrufer._lesen_ohne_umleitung",
                           side_effect=lambda p, *a, **k: (gelesen.append(str(p)), echt(p, *a, **k))[1]):
                    erg = self.roh2(ze)
            else:
                erg = self.roh2(ze)
            self.assertEqual((erg["zustand"], erg.get("grund"), ze.aufrufe), ("keine_zuteilung", "zuteilung_ort", 0))
            self.assertEqual(gelesen, [])
            with self.assertRaises((ValueError, S.SpoolFehler, OSError)):
                A.zuteilung_schreiben(self.zut, [TA.raum()], TA.T.NOW)
        finally:
            os.rmdir(self.zut)
        self.alt_unberuehrt()

    @unittest.skipUnless(os.name == "nt", "nur Windows")
    def test_zuteilung_lesen_folgt_keiner_umleitung(self):
        import _winapi
        self.kontroll.mkdir(parents=True)
        _winapi.CreateJunction(str(self.alt), str(self.zut))
        try:
            with self.assertRaises(A.ZuteilungFehler):
                A.zuteilung_lesen(self.zut, TA.T.NOW)                 # direkt aufgerufen: trotzdem kein Folgen
        finally:
            os.rmdir(self.zut)
        self.alt_unberuehrt()

    def test_datei_symlink_abgewiesen(self):
        self.kontroll.mkdir(parents=True)
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        try:
            os.symlink(self.alt_sperre, self.zut)
        except (OSError, NotImplementedError):
            self.skipTest("kein Symlink-Recht")
        try:
            ze = TA.FakeZE()
            erg = self.roh2(ze)
            self.assertEqual((erg["zustand"], ze.aufrufe), ("keine_zuteilung", 0))
            with self.assertRaises(A.ZuteilungFehler):
                A.zuteilung_lesen(self.zut, TA.T.NOW)
        finally:
            os.unlink(self.zut)
        self.alt_unberuehrt()

    def test_zuteilung_normal_lesbar_und_begrenzt(self):
        self.zuteilen([TA.raum()])
        self.assertEqual(len(A.zuteilung_lesen(self.zut, TA.T.NOW)), 1)
        self.zut.write_bytes(b" " * (A.ZUTEILUNG_MAX_BYTES + 1))
        with self.assertRaises(A.ZuteilungFehler):
            A.zuteilung_lesen(self.zut, TA.T.NOW)

    def test_lauf_liest_nur_ueber_sicheren_weg(self):
        self.vorbereiten()
        gelesen = []
        echt = A._lesen_ohne_umleitung
        echt_rt = Path.read_text

        def rt(selbst, *a, **k):
            if selbst.name == A.ZUTEILUNG_NAME:
                raise AssertionError("zuteilung ueber read_text")
            return echt_rt(selbst, *a, **k)
        with patch("euler_aufrufer._lesen_ohne_umleitung",
                   side_effect=lambda p, *a, **k: (gelesen.append(str(p)), echt(p, *a, **k))[1]), \
                patch.object(Path, "read_text", rt):
            self.assertEqual(self.roh2(TA.FakeZE())["zustand"], "gelaufen")
        self.assertEqual(gelesen, [str(self.zut)])


    # Pruefer v14 P3-1: 8.3-Kurzname als Umweg -> schon per Zeichenkette unzulaessig, kein Zugriff
    def test_kurzname_unzulaessig_ohne_zugriff(self):
        t = Path(self.tmp.name)
        for k in (t / "ZOE_LI~1", t / "zoe_li~2" / "k"):
            with self.assertRaises(S.SpoolFehler):
                S.Spool(k)._ordner_pruefen()
            pfade = []
            e_stat, e_lstat = os.stat, os.lstat

            def rec(f):
                def w(p, *a, **kw):
                    pfade.append(os.fspath(p) if not isinstance(p, int) else "")
                    return f(p, *a, **kw)
                return w
            with patch("os.stat", rec(e_stat)), patch("os.lstat", rec(e_lstat)):
                erg = self.roh2(TA.FakeZE(), kontroll_ordner=k, zuteilung_pfad=k / "zuteilung.json")
            self.assertEqual(erg["zustand"], "nicht_eingerichtet")
            self.assertEqual([p for p in pfade if "~" in p], [])
        self.assertIn("ablage_unzulaessig", self.alarme)
        self.alt_unberuehrt()

    # Pruefer v14 P3-3: Formfehler der Zuteilung alarmieren (veraltet bleibt still)
    def test_zuteilung_formfehler_alarmiert(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zut.write_bytes(b"{kaputt")
        self.assertEqual(self.roh2(TA.FakeZE())["zustand"], "keine_zuteilung")
        self.assertIn("zuteilung_unlesbar", self.alarme)
        self.alarme.clear()
        self.zuteilen([TA.raum()], alter_ms=A.ZUTEILUNG_MAX_ALTER_MS + 1000)
        self.assertEqual(self.roh2(TA.FakeZE())["zustand"], "keine_zuteilung")
        self.assertEqual(self.alarme, [])

    # Pruefer v14 P3-4: Halt geht der Ortspruefung der Zuteilung vor
    def test_halt_vor_zuteilung_ort(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        (self.halt_ordner / A.HALT_DATEI).write_text("Mensch", encoding="ascii")
        anders = Path(self.tmp.name) / "anders"
        anders.mkdir()
        erg = self.roh2(TA.FakeZE(), zuteilung_pfad=anders / "zuteilung.json")
        self.assertEqual(erg["zustand"], "halt_dauerhaft")
        self.assertIn("halt_dauerhaft", self.alarme)


if __name__ == "__main__":
    unittest.main()
