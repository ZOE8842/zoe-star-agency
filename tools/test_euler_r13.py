"""Runde 13 (Oberchat zu v12): Die GESPERRT.txt des alten Lesers bleibt unberuehrt; der Euler-Kontrollordner kann nie
dessen Ordner sein (auch nicht ueber Gross-/Kleinschreibung, '..' oder eine Junction). Nur Temp-Ordner, nie der echte
Ordner des alten Lesers. Zuerst rot, dann Korrektur."""
import hashlib
import os
import sys
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402


class R13(TA.Aufrufer):
    def setUp(self):
        super().setUp()
        self.alt = Path(self.tmp.name) / "zoe_live_raster"          # Nachbildung im Temp-Ordner
        self.alt.mkdir()
        self.alt_sperre = self.alt / "GESPERRT.txt"
        self.alt_sperre.write_text("Keine Raumverbindung mehr bis Nesip entscheidet.\n", encoding="utf-8")
        self.alt_hash = hashlib.sha256(self.alt_sperre.read_bytes()).hexdigest()

    def roh(self, kontroll, halt, spool_ordner):
        sp = S.Spool(spool_ordner, min_frei=0)
        return A.lauf(aktiv=True, ze=TA.FakeZE(), spool=sp, kontroll_ordner=kontroll, halt_ordner=halt,
                      zuteilung_pfad=Path(kontroll) / "zuteilung.json", senden=TA.Server(),
                      health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                      watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                      versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)

    def alt_unberuehrt(self):
        self.assertEqual(hashlib.sha256(self.alt_sperre.read_bytes()).hexdigest(), self.alt_hash)
        self.assertEqual(sorted(p.name for p in self.alt.iterdir()), ["GESPERRT.txt"])

    def varianten(self):
        t = Path(self.tmp.name)
        return [self.alt, t / "ZOE_Live_Raster", t / "x" / ".." / "zoe_live_raster", t / "Zoe_LIVE_raster" / "k"]

    def test_alter_ordner_als_kontrollordner_abgewiesen(self):
        for k in self.varianten():
            with self.assertRaises((ValueError, S.SpoolFehler), msg=str(k)):
                A.einrichten(k, self.halt_ordner, self.spool.ordner)
            self.assertEqual(self.roh(k, self.halt_ordner, self.spool.ordner)["zustand"], "nicht_eingerichtet", str(k))
        self.alt_unberuehrt()

    def test_alter_ordner_als_halt_oder_spool_abgewiesen(self):
        for o in self.varianten():
            with self.assertRaises((ValueError, S.SpoolFehler)):
                A.einrichten(self.kontroll, o, self.spool.ordner)
            with self.assertRaises((ValueError, S.SpoolFehler)):
                A.einrichten(self.kontroll, self.halt_ordner, o)
        self.alt_unberuehrt()

    @unittest.skipUnless(os.name == "nt", "nur Windows")
    def test_junction_auf_alten_ordner_abgewiesen(self):
        import _winapi
        link = Path(self.tmp.name) / "harmlos"
        _winapi.CreateJunction(str(self.alt), str(link))
        try:
            with self.assertRaises((ValueError, S.SpoolFehler)):
                A.einrichten(link / "k", self.halt_ordner, self.spool.ordner)
            self.assertEqual(self.roh(link, self.halt_ordner, self.spool.ordner)["zustand"], "nicht_eingerichtet")
        finally:
            os.rmdir(link)
        self.alt_unberuehrt()

    def test_normaler_lauf_beruehrt_alten_ordner_nicht(self):
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE(), senden=TA.Server(code=429))     # auch nach Risiko-Halt
        A._PROZESS_HALT = None
        self.lauf(TA.FakeZE())
        self.alt_unberuehrt()

    def test_aufheben_nennt_pfade_und_schuetzt_alten_leser(self):
        self.assertIn(r"%LOCALAPPDATA%\zoe_euler\GESPERRT.txt", A.AUFHEBEN)
        self.assertIn(r"%LOCALAPPDATA%\zoe_live_raster\GESPERRT.txt", A.AUFHEBEN)
        self.assertIn("unberuehrt", A.AUFHEBEN)


class R13Pruefung(TA.Aufrufer):
    """Befunde Codex (1 P2) und Pruefer (P3) zu v12."""

    # Codex v12 P2: im Versandwaechter erkannter externer Halt bleibt bis Laufende bestehen
    def test_extern_im_versandwaechter_bleibt_bis_laufende(self):
        from test_euler_spool import teile
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(self.spool.enqueue(teile(), meta={"watch_complete": True}))
        self.zuteilen([TA.raum()])
        h = self.halt_ordner
        z = {"n": 0}

        def frei():
            z["n"] += 1
            if z["n"] == 1:
                (h / A.HALT_DATEI).write_text("Mensch", encoding="ascii")   # erscheint beim Versandwaechter
            return True

        class ZE(TA.FakeZE):
            def sperrgrund(s, d):
                if (h / A.HALT_DATEI).exists():
                    (h / A.HALT_DATEI).unlink()                                # verschwindet vor dem Health-Check
                return None
        srv = TA.Server()
        A.lauf(aktiv=True, ze=ZE(), spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=h,
               zuteilung_pfad=self.zut, senden=srv, health_senden=self.health.append, api_key_fn=lambda: "x",
               approved=lambda *_: True, watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True,
               pause_fn=lambda: False, versand_freigabe=frei, alarm_fn=self.alarme.append,
               jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual((srv.ev, srv.mt, self.health), (set(), set(), []))

    # Pruefer v12 P3-1: auch __context__ ohne Originalausnahme
    def test_health_ausnahme_ohne_kontext(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])

        def health(_p):
            raise RuntimeError("geheim-token-123")
        with self.assertRaises(RuntimeError) as ctx:
            A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                   halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(), health_senden=health,
                   api_key_fn=lambda: "x", approved=lambda *_: True, watchlist=lambda: TA.T.LIST,
                   kontingent=lambda *_: True, pause_fn=lambda: False, versand_freigabe=lambda: True,
                   alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertIsNone(ctx.exception.__context__)
        self.assertIsNone(ctx.exception.__cause__)

    # Pruefer v12 P3-2: Dauerhalt beim Start alarmiert
    def test_dauerhalt_beim_start_alarmiert(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        (self.halt_ordner / A.HALT_DATEI).write_text("Mensch", encoding="ascii")
        self.zuteilen([TA.raum()])
        self.assertEqual(self.lauf(TA.FakeZE())["zustand"], "halt_dauerhaft")
        self.assertIn("halt_dauerhaft", self.alarme)

    # Pruefer v12 P3-3: nach frueherer Einrichtung verschwundener Ort alarmiert
    def test_nicht_eingerichtet_nach_einrichtung_alarmiert(self):
        import shutil
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE())                                      # legt aufrufer.lock an
        shutil.rmtree(self.halt_ordner)
        erg = A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                     halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                     health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                     watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                     versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(erg["zustand"], "nicht_eingerichtet")          # ohne erneute Einrichtung
        self.assertIn("nicht_eingerichtet", self.alarme)


if __name__ == "__main__":
    unittest.main()
