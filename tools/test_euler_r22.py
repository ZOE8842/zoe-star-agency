"""Runde 22 (Codex v21: 2 P2): zuerst rote Tests, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import sys
import tempfile
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r15 as R15  # noqa: E402
from test_euler_spool import teile  # noqa: E402


class R22Spool(unittest.TestCase):
    """Codex v21 P2-1: nach dem Schreiben der Unterwegs-Quittung vor senden() erneut vor_netz()."""

    def test_vor_netz_nach_unterwegs_quittung(self):
        with tempfile.TemporaryDirectory() as d:
            sp = S.Spool(Path(d) / "sp", min_frei=0)
            self.assertTrue(sp.enqueue(teile(n_ev=1, n_mt=0), meta={"watch_complete": True}))
            z = {"vn": 0, "send": 0}

            def vor_netz():
                z["vn"] += 1
                return z["vn"] == 1                                   # Sperre entsteht beim Quittungsschreiben

            def senden(teil):
                z["send"] += 1
                return {"written": {k: len(v) for k, v in teil.items()}}
            erg = S.sende_offene(sp, senden, vor_netz=vor_netz)
            self.assertEqual(z["send"], 0)
            self.assertEqual(erg["fehler"], "sperre")
            (p, b), = sp.offene()
            q = sp.quittung_lesen(p, b)
            self.assertIsNone(q["unterwegs"])                         # sicher nicht gesendet: kein "wiederholt"
            self.assertEqual(q["ergebnisse"], {})

    def test_normalfall_sendet(self):
        with tempfile.TemporaryDirectory() as d:
            sp = S.Spool(Path(d) / "sp", min_frei=0)
            self.assertTrue(sp.enqueue(teile(n_ev=1, n_mt=0), meta={"watch_complete": True}))
            z = {"send": 0}

            def senden(teil):
                z["send"] += 1
                return {"written": {k: len(v) for k, v in teil.items()}}
            erg = S.sende_offene(sp, senden, vor_netz=lambda: True)
            self.assertEqual((z["send"], erg["bestaetigt"]), (1, 1))


class R22Aufrufer(TA.Aufrufer):
    """Codex v21 P2-2: neu gesetzte Sendesperre verhindert den Euler-Start."""

    def test_sendesperre_im_kontingent_keine_verbindung(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        ze = R15.AdapterNah(lambda: (self.kontroll / A.SENDESPERRE).write_text("x", encoding="ascii"))
        A.lauf(aktiv=True, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=self.halt_ordner,
               zuteilung_pfad=self.zut, senden=TA.Server(), health_senden=self.health.append,
               api_key_fn=lambda: "x", approved=lambda *_: True, watchlist=lambda: TA.T.LIST,
               kontingent=lambda *_: True, pause_fn=lambda: False, versand_freigabe=lambda: True,
               alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(ze.verbunden, 0)
        self.assertEqual(self.health, [])

    def test_sendesperre_vor_zweitem_raum(self):
        self.zuteilen([TA.raum(), TA.raum(room_id="7" * 19)])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        k = self.kontroll
        z = {"n": 0}

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **kw):
                z["n"] += 1
                (k / A.SENDESPERRE).write_text("x", encoding="ascii")
                return super().euler_einmal(*a, **kw)
        A.lauf(aktiv=True, ze=ZE(), spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=self.halt_ordner,
               zuteilung_pfad=self.zut, senden=TA.Server(), health_senden=self.health.append,
               api_key_fn=lambda: "x", approved=lambda *_: True, watchlist=lambda: TA.T.LIST,
               kontingent=lambda *_: True, pause_fn=lambda: False, versand_freigabe=lambda: True,
               alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW, max_raeume=2)
        self.assertEqual(z["n"], 1)


class R22Pruefer(TA.Aufrufer):
    """Pruefer v21: P2 (Halt nach vorbehalt_weg nicht gespeichert) + P3-1/2/3."""

    def roh(self, **kw):
        args = dict(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                    versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def vorbereiten(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)

    def test_vorbehalt_weg_halt_nicht_speicherbar_kein_neustart(self):
        from unittest.mock import patch
        self.vorbereiten()
        v = self.halt_ordner / A.VORBEHALT_DATEI
        echt = A._halt_datei_anlegen

        def anlegen(p, g):
            if Path(p).name == A.HALT_DATEI:
                raise OSError("voll")
            return echt(p, g)
        ze = R15.AdapterNah(lambda: v.unlink())
        with patch("euler_aufrufer._halt_datei_anlegen", side_effect=anlegen):
            self.roh(ze=ze)
        self.assertEqual(ze.verbunden, 0)
        A._PROZESS_HALT = None                                     # neuer Prozess
        self.zuteilen([TA.raum()])
        ze2 = TA.FakeZE()
        self.assertIn(self.roh(ze=ze2)["zustand"], ("halt_dauerhaft", "versand_ungeklaert"))
        self.assertEqual(ze2.aufrufe, 0)

    # P3-1: Ergebnis meldet den gesetzten Halt
    def test_vorbehalt_weg_vor_health_halt_im_ergebnis(self):
        from unittest.mock import patch
        self.vorbereiten()
        echt = S._atomar_schreiben
        z = {"n": 0}

        def schreiben(ziel, daten, *a, **kw):
            r = echt(ziel, daten, *a, **kw)
            if Path(ziel).name == A.VERSANDMARKER:
                z["n"] += 1
                if z["n"] == 2:
                    (self.halt_ordner / A.VORBEHALT_DATEI).unlink()
            return r
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            erg = self.roh()
        self.assertTrue(erg["halt"])

    # P3-2: frisch erkannte euler_halt-Sperre geht vor einer frueheren Handsperre "lokal"
    def test_frische_euler_sperre_vor_handsperre(self):
        self.vorbereiten()
        z = {"n": 0}

        class ZE(TA.FakeZE):
            def sperrgrund(s, d):
                z["n"] += 1
                return "lokal" if z["n"] == 1 else "euler_halt"
        self.roh(ze=ZE(modus="sperre"))
        zeilen = [r for p in self.health for r in p["health"]]
        self.assertTrue(zeilen)
        self.assertEqual([r["state"] for r in zeilen], ["blocked"])

    # P3-3: ein einzelner voruebergehender Fehler in der Vorbehaltspruefung ist kein Dauerhalt
    def test_vorbehalt_pruefen_wiederholt(self):
        import os
        from unittest.mock import patch
        self.vorbereiten()
        echt = os.path.lexists
        z = {"an": False, "n": 0}
        ziel = os.path.normcase(str(self.halt_ordner / A.VORBEHALT_DATEI))

        def le(pfad):
            if z["an"] and z["n"] == 0 and os.path.normcase(os.fspath(pfad)) == ziel:
                z["n"] += 1
                return False                                   # genau ein voruebergehender Fehlschlag
            return echt(pfad)
        ze = R15.AdapterNah(lambda: z.update(an=True))
        with patch("os.path.lexists", side_effect=le):
            erg = self.roh(ze=ze)
        self.assertEqual(z["n"], 1)
        self.assertEqual(ze.verbunden, 1)
        self.assertNotIn("vorbehalt_weg", self.alarme)
        self.assertEqual(erg["zustand"], "gelaufen")

if __name__ == "__main__":
    unittest.main()
