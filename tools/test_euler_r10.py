"""Runde 10 (Codex + unabhaengiger Pruefer zu v9): zuerst rote Tests, dann Korrektur.
Nur Temp-Ordner, kein Netz, Adapter-Schnappschuss vendor/ = a18f7c7."""
import shutil
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402


def halt_scheitert():
    echt = A._halt_datei_anlegen

    def anlegen(p, g):
        if Path(p).name == A.HALT_DATEI:
            raise OSError("voll")
        return echt(p, g)
    return patch("euler_aufrufer._halt_datei_anlegen", side_effect=anlegen)


class R10(TA.Aufrufer):
    # Codex v9 P2-1 / Pruefer v9 P2-1
    def test_marker_weg_halt_unspeicherbar_blocked_und_kein_neustart(self):
        self.zuteilen([TA.raum()])
        srv = TA.Server()

        def senden(teil):
            (self.kontroll / A.VERSANDMARKER).unlink(missing_ok=True)
            return srv(teil)
        with halt_scheitert():
            erg = self.lauf(TA.FakeZE(), senden=senden)
        self.assertEqual(erg["zustand"], "blocked")
        A._PROZESS_HALT = None
        ze = TA.FakeZE()
        self.zuteilen([TA.raum()])
        self.assertEqual(self.lauf(ze)["zustand"], "halt_dauerhaft")
        self.assertEqual(ze.aufrufe, 0)

    # Codex v9 P2-2: Marker-Verlust waehrend Health
    def test_marker_weg_waehrend_health(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        marker = self.kontroll / A.VERSANDMARKER

        def health(_payload):
            marker.unlink(missing_ok=True)
        erg = A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                     halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(), health_senden=health,
                     api_key_fn=lambda: "x", approved=lambda *_: True, watchlist=lambda: TA.T.LIST,
                     kontingent=lambda *_: True, pause_fn=lambda: False, versand_freigabe=lambda: True, alarm_fn=self.alarme.append,
                     jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(erg["zustand"], "marker_weg")
        self.assertIn("marker_weg", self.alarme)
        A._PROZESS_HALT = None
        self.assertEqual(self.lauf(TA.FakeZE())["zustand"], "halt_dauerhaft")

    # Pruefer v9 P3-1: Marker-Verlust vor dem Health-Versand
    def test_marker_weg_vor_health(self):
        self.zuteilen([TA.raum()])
        marker = self.kontroll / A.VERSANDMARKER
        z = {"n": 0}

        class ZE(TA.FakeZE):
            def sperrgrund(s, d):
                z["n"] += 1
                if z["n"] >= 4:                        # nach dem Buendelversand, vor Health
                    marker.unlink(missing_ok=True)
                return None
        erg = self.lauf(ZE())
        self.assertIn(erg["zustand"], ("marker_weg", "blocked"))
        self.assertEqual(self.health, [])

    # Versand-Vorbehalt nicht schreibbar -> kein Netzaufruf
    def test_versand_vorbehalt_nicht_schreibbar_kein_netz(self):
        self.zuteilen([TA.raum()])
        echt = A._halt_datei_anlegen
        z = {"n": 0}

        def anlegen(p, g):
            if Path(p).name == A.VORBEHALT_DATEI and Path(p).parent == self.halt_ordner:
                z["n"] += 1
                if z["n"] >= 2:                        # 1 = Raum, 2 = Versand
                    raise OSError("voll")
            return echt(p, g)
        srv = TA.Server()
        with patch("euler_aufrufer._halt_datei_anlegen", side_effect=anlegen):
            erg = self.lauf(TA.FakeZE(), senden=srv)
        self.assertEqual((srv.ev, self.health), (set(), []))
        self.assertEqual(erg["zustand"], "versand_nicht_moeglich")

    def test_sauberer_lauf_hinterlaesst_keinen_vorbehalt(self):
        self.zuteilen([TA.raum()])
        self.assertEqual(self.lauf(TA.FakeZE())["zustand"], "gelaufen")
        self.assertFalse((self.halt_ordner / A.VORBEHALT_DATEI).exists())
        self.zuteilen([TA.raum()])
        self.assertEqual(self.lauf(TA.FakeZE())["zustand"], "gelaufen")

    # Codex v9 P2-3 / Pruefer P3-3: Spool und Unterordner nie still neu anlegen
    def test_quarantaene_defekt_legt_verschwundenen_spool_nicht_an(self):
        sp = S.Spool(Path(self.tmp.name) / "q" / "spool", min_frei=0)
        sp.anlegen = False
        p = sp.offen / ("00000000000000000001_" + "a" * 32 + ".json")
        self.assertFalse(sp.in_quarantaene(p, "buendel_defekt"))
        self.assertFalse((Path(self.tmp.name) / "q").exists())

    def test_fehlender_unterordner_nicht_eingerichtet(self):
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE())
        shutil.rmtree(self.spool.quar)
        self.zuteilen([TA.raum()])
        erg = A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                     halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                     health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                     watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                     versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(erg["zustand"], "nicht_eingerichtet")
        self.assertFalse(self.spool.quar.exists())

    # Pruefer v9 P3-4: paralleler Zweitstart meldet "doppelstart", nicht Dauerhalt
    def test_paralleler_zweitstart_doppelstart(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        s = A.Laufsperre(self.kontroll)
        self.assertTrue(s.nehmen())
        (self.halt_ordner / A.VORBEHALT_DATEI).write_text("", encoding="ascii")   # erster liest gerade
        try:
            erg = A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                         halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                         health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                         watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                         versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
            self.assertEqual(erg["zustand"], "doppelstart")
        finally:
            s.freigeben()

    # Pruefer v9 P3-2: vollstaendige Aufheben-Anleitung an EINER Stelle
    def test_aufheben_anleitung_vollstaendig(self):
        for name in (A.HALT_DATEI, A.VORBEHALT_DATEI, A.SENDESPERRE, A.VERSANDMARKER, A.REPARATUR,
                     "versuche.json.halt", "pruefung_noetig", "instanz.lock"):
            self.assertIn(name, A.AUFHEBEN)


if __name__ == "__main__":
    unittest.main()
