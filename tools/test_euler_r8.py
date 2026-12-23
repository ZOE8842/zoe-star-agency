"""Runde 8 (Vorbedingung Oberchat zu v7): dauerhafter Halt auch AUSSERHALB des Kontrollordners, kein stilles
Neuanlegen, Aufheben nur durch einen Menschen. Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import shutil
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_aufrufer_r2 as TR2  # noqa: E402
import test_zoe_euler as T  # noqa: E402


class R8(TA.Aufrufer):
    def roh(self, ze, **kw):
        """lauf() OHNE Ersteinrichtung (prueft das Verhalten bei fehlenden Ablageorten)."""
        args = dict(aktiv=True, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=self.halt_ordner,
                    zuteilung_pfad=self.zut, senden=TA.Server(), health_senden=self.health.append,
                    api_key_fn=lambda: TA.GEHEIM, approved=lambda *_: True, watchlist=lambda: T.LIST,
                    kontingent=lambda *_: True, pause_fn=lambda: False, versand_freigabe=lambda: True, alarm_fn=self.alarme.append,
                    jetzt_ms_fn=lambda: T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def test_fehlender_kontrollordner_startet_nichts_und_legt_nichts_an(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        shutil.rmtree(self.kontroll)
        ze = TA.FakeZE()
        self.assertEqual(self.roh(ze)["zustand"], "nicht_eingerichtet")
        self.assertFalse(self.kontroll.exists())
        self.assertEqual(ze.aufrufe, 0)

    def test_fehlender_haltordner_oder_spool_startet_nichts(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        shutil.rmtree(self.halt_ordner)
        self.assertEqual(self.roh(TA.FakeZE())["zustand"], "nicht_eingerichtet")
        self.assertFalse(self.halt_ordner.exists())
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        shutil.rmtree(self.spool.ordner)
        self.assertEqual(self.roh(TA.FakeZE())["zustand"], "nicht_eingerichtet")

    def test_risiko_halt_ueberlebt_neuen_prozess_und_verschwundenen_ordner(self):
        self.zuteilen([TA.raum()])
        erg = self.lauf(TA.FakeZE(), senden=TA.Server(code=429))
        self.assertTrue(erg["risiko"])
        self.assertTrue((self.halt_ordner / A.HALT_DATEI).exists())
        self.assertTrue((self.kontroll / A.HALT_DATEI).exists())
        A._PROZESS_HALT = None                               # neuer Prozess
        shutil.rmtree(self.kontroll)                         # Kontrollordner verschwindet ...
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)   # ... und wird neu eingerichtet
        self.zuteilen([TA.raum()])
        srv = TA.Server()
        ze = TA.FakeZE()
        self.assertEqual(self.roh(ze, senden=srv)["zustand"], "halt_dauerhaft")
        self.assertEqual((ze.aufrufe, srv.ev), (0, set()))

    def test_ordner_weg_im_lauf_halt_aussen_dauerhaft(self):
        self.zuteilen([TA.raum()])
        self.lauf(TR2.OrdnerWeg(self.kontroll))
        self.assertTrue((self.halt_ordner / A.HALT_DATEI).exists())
        # nichts still neu angelegt (unter Windows kann nur die offene aufrufer.lock das Loeschen ueberleben)
        rest = set(p.name for p in self.kontroll.iterdir()) if self.kontroll.exists() else set()
        self.assertLessEqual(rest, {"aufrufer.lock", A.HALT_DATEI})   # Halt nur in bestehenden Ordner
        A._PROZESS_HALT = None
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        self.assertEqual(self.roh(TA.FakeZE())["zustand"], "halt_dauerhaft")

    def test_halt_verfaellt_nie_durch_zeit(self):
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE(), senden=TA.Server(code=401))
        A._PROZESS_HALT = None
        with patch("euler_aufrufer.time.time", return_value=time.time() + 400 * 86400):
            self.assertEqual(self.roh(TA.FakeZE())["zustand"], "halt_dauerhaft")

    def test_halt_in_nur_einem_ort_reicht(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        (self.kontroll / A.HALT_DATEI).write_text("Mensch", encoding="ascii")
        self.assertEqual(self.roh(TA.FakeZE())["zustand"], "halt_dauerhaft")
        (self.kontroll / A.HALT_DATEI).unlink()
        (self.halt_ordner / A.HALT_DATEI).mkdir()            # unlesbar/kein Dateityp: trotzdem Halt
        self.assertEqual(self.roh(TA.FakeZE())["zustand"], "halt_dauerhaft")

    def test_handsperre_lokal_schreibt_keinen_dauerhalt(self):
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE(modus="sperre"))
        self.assertFalse((self.halt_ordner / A.HALT_DATEI).exists())

    def test_haltordner_darf_nicht_im_kontrollordner_liegen(self):
        with self.assertRaises(ValueError):
            A.einrichten(self.kontroll, self.kontroll / "halt", self.spool.ordner)

    # Hinweise 00: Ablageort ist Datei / Auflisten scheitert / Schreiben des Halts scheitert
    def test_ablageort_ist_datei(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        shutil.rmtree(self.halt_ordner)
        self.halt_ordner.write_text("x", encoding="ascii")
        self.assertEqual(self.roh(TA.FakeZE())["zustand"], "nicht_eingerichtet")

    def test_auflisten_scheitert(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        echt = A.os.listdir

        def listdir(p):
            if Path(p) == self.halt_ordner:
                raise PermissionError(5, "verweigert")
            return echt(p)
        ze = TA.FakeZE()
        with patch("euler_aufrufer.os.listdir", side_effect=listdir):
            self.assertEqual(self.roh(ze)["zustand"], "nicht_eingerichtet")
        self.assertEqual(ze.aufrufe, 0)

    def test_halt_schreiben_scheitert_blocked_und_kein_weiterer_versuch(self):
        self.zuteilen([TA.raum(), TA.raum(room_id="777")])
        ze = TA.FakeZE(modus="ungeprueft")
        echt = A._halt_datei_anlegen

        def anlegen(pfad, grund):                     # nur der Halt scheitert, der Lauf-Vorbehalt nicht
            if Path(pfad).name == A.HALT_DATEI:
                raise OSError("voll")
            return echt(pfad, grund)
        with patch("euler_aufrufer._halt_datei_anlegen", side_effect=anlegen):
            erg = self.lauf(ze, max_raeume=2)
        self.assertEqual((erg["zustand"], ze.aufrufe), ("blocked", 1))
        self.assertIsNotNone(A._PROZESS_HALT)
        self.assertEqual(self.lauf(TA.FakeZE())["zustand"], "prozess_halt")

    def test_wiederhergestellter_kontrollordner_mit_altem_buch_startet_nicht(self):
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE(modus="ungeprueft"))
        A._PROZESS_HALT = None
        (self.kontroll / A.HALT_DATEI).unlink()              # Wiederherstellung ohne Halt im Kontrollordner
        (self.kontroll / "versuche.json").write_text("{}", encoding="ascii")
        self.assertEqual(self.roh(TA.FakeZE())["zustand"], "halt_dauerhaft")

    # Codex v7 P2-1 / Pruefer v7 P2-1: PAUSE vor Health und vor jedem weiteren Raum
    def _pause_ab(self, n):
        z = {"n": 0}

        def pause():
            z["n"] += 1
            return z["n"] > n
        return pause

    def test_pause_vor_health(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        self.roh(TA.FakeZE(), pause_fn=self._pause_ab(1))
        self.assertEqual(self.health, [])

    def test_pause_vor_weiterem_raum(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum(), TA.raum(room_id="777")])
        ze = TA.FakeZE()
        self.roh(ze, pause_fn=self._pause_ab(2), max_raeume=2)
        self.assertEqual(ze.aufrufe, 1)

    # Codex v7 P2-2 / Pruefer v7 P2-2: OSError bei der Abwertung
    def test_abwertung_oserror_halt_und_reparatur(self):
        self.zuteilen([TA.raum()])
        srv = TA.Server()
        with patch.object(self.spool, "meta_herabsetzen", side_effect=PermissionError(13, "x")):
            self.lauf(TA.FakeZE(watch=False), senden=srv)
        self.assertTrue((self.kontroll / A.REPARATUR).exists())
        self.assertEqual(A._PROZESS_HALT, "watch_reparatur")
        self.assertEqual(srv.ev, set())

    def test_spool_meta_herabsetzen_wandelt_oserror(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        import euler_spool as S
        with patch.object(S.Spool, "_sperre", side_effect=PermissionError(13, "x")):
            with self.assertRaises(S.SpoolFehler):
                self.spool.meta_herabsetzen("0123456789abcdef", "1")

    # Codex v7 P2-3: Reparaturvorbehalt VOR dem Raumlauf; nicht speicherbar -> kein Leser
    def test_reparaturvorbehalt_nicht_speicherbar_kein_leser(self):
        self.zuteilen([TA.raum()])
        ze = TA.FakeZE()
        with patch("euler_aufrufer._reparatur_merken", return_value=False):
            erg = self.lauf(ze)
        self.assertEqual(ze.aufrufe, 0)
        self.assertIn("reparatur_nicht_speicherbar", self.alarme)
        self.assertNotEqual(erg.get("zustand"), "gelaufen")

    def test_reparaturvorbehalt_wird_nach_erfolg_entfernt(self):
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE())
        self.assertFalse((self.kontroll / A.REPARATUR).exists())

    # Pruefer v7 P3-2/P3-3/P3-4
    def test_marker_weg_alarm_und_zustand(self):
        self.zuteilen([TA.raum()])
        srv = TA.Server()

        def senden(teil):
            (self.kontroll / A.VERSANDMARKER).unlink()
            return srv(teil)
        erg = self.lauf(TA.FakeZE(), senden=senden)
        self.assertEqual(erg["zustand"], "marker_weg")
        self.assertIn("marker_weg", self.alarme)

    def test_health_abgelehnt_kein_dauerblock(self):
        import euler_spool as S
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        erg = self.roh(TA.FakeZE(), health_senden=lambda _: (_ for _ in ()).throw(S.Abgelehnt()))
        self.assertEqual(erg["health_fehler"], "abgelehnt")
        self.assertFalse((self.kontroll / A.VERSANDMARKER).exists())

    def test_ersteinrichtung_nur_bewusst(self):
        self.assertEqual(self.roh(TA.FakeZE(), aktiv=False)["zustand"], "aus")
        self.assertFalse(self.kontroll.exists())
        self.assertFalse(self.halt_ordner.exists())


if __name__ == "__main__":
    unittest.main()
