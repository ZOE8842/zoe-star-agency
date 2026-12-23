"""Runde 12 (Codex zu v11: 2 P2 + P3; Pruefer: 1 P2 + P3): zuerst rote Tests, dann Korrektur.
Nur Temp-Ordner, kein Netz."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
from test_euler_spool import teile  # noqa: E402


class R12(TA.Aufrufer):
    def roh(self, ze, **kw):
        args = dict(aktiv=True, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=self.halt_ordner,
                    zuteilung_pfad=self.zut, senden=TA.Server(), health_senden=self.health.append,
                    api_key_fn=lambda: "x", approved=lambda *_: True, watchlist=lambda: TA.T.LIST,
                    kontingent=lambda *_: True, pause_fn=lambda: False, versand_freigabe=lambda: True,
                    alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    # Codex v11 P2-1: Versand nur mit ausdruecklicher Freigabe, auch ohne Raeume
    def test_versand_ohne_freigabe_auch_bei_leerer_zuteilung(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(self.spool.enqueue(teile(), meta={"watch_complete": True}))   # Altbestand
        self.zuteilen([])
        srv = TA.Server()
        for frei in (lambda: False, lambda: None, lambda: "ja"):
            self.roh(TA.FakeZE(), senden=srv, versand_freigabe=frei)
            self.assertEqual((srv.ev, srv.mt), (set(), set()))
        self.roh(TA.FakeZE(), senden=srv, versand_freigabe=lambda: True)
        self.assertNotEqual(srv.ev, set())

    def test_freigabe_wird_vor_jedem_teil_geprueft(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(self.spool.enqueue(teile(), meta={"watch_complete": True}))
        self.zuteilen([])
        z = {"n": 0}

        def frei():
            z["n"] += 1
            return z["n"] <= 2                          # Freigabe wird waehrend des Versands entzogen
        srv = TA.Server()
        self.roh(TA.FakeZE(), senden=srv, versand_freigabe=frei)
        self.assertLessEqual(len(srv.ev) + len(srv.mt), 2)
        self.assertEqual(srv.mt, set())

    # Codex v11 P2-2: externer Dauerhalt waehrend euler_einmal + eigener Halt -> kein Health
    def test_externer_halt_vor_eigenem_halt_kein_health(self):
        self.zuteilen([TA.raum()])
        h = self.halt_ordner

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **k):
                s.aufrufe += 1
                (h / A.HALT_DATEI).write_text("Mensch", encoding="ascii")
                return {"zustand": "euler_ungeprueft", "grund": "kontingent"}
        self.lauf(ZE())
        self.assertEqual(self.health, [])

    # Codex v11 P3 / Pruefer P3-1: Marker vor Health nicht schreibbar -> Alarm + Zustand
    def test_marker_vor_health_nicht_schreibbar_alarm(self):
        self.zuteilen([TA.raum()])
        echt = S._atomar_schreiben
        z = {"n": 0}

        def schreiben(ziel, daten, *a, **k):
            if Path(ziel).name == A.VERSANDMARKER:
                z["n"] += 1
                if z["n"] >= 2:                         # 1 = Buendel, 2 = Health
                    raise OSError("voll")
            return echt(ziel, daten, *a, **k)
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            erg = self.lauf(TA.FakeZE())
        self.assertIn("marker_nicht_speicherbar", self.alarme)
        self.assertEqual(erg["zustand"], "versand_nicht_moeglich")

    # Pruefer v11 P2: Absturz im Raumlesen (nur Vorbehalt) -> Alarm, nicht still
    def test_nur_vorbehalt_alarmiert(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        (self.halt_ordner / A.VORBEHALT_DATEI).write_text("", encoding="ascii")
        self.zuteilen([TA.raum()])
        ze = TA.FakeZE()
        erg = self.roh(ze)
        self.assertEqual((erg["zustand"], ze.aufrufe), ("halt_dauerhaft", 0))
        self.assertIn("lauf_ungeklaert", self.alarme)

    # Pruefer v11 P3-2: Vorbehalt nicht speicherbar -> keine Teilkopie bleibt liegen
    def test_vorbehalt_teilkopie_wird_entfernt(self):
        self.zuteilen([TA.raum()])
        echt = A._halt_datei_anlegen

        def anlegen(p, g):
            if Path(p).name == A.VORBEHALT_DATEI and Path(p).parent == self.halt_ordner:
                raise OSError("voll")
            return echt(p, g)
        with patch("euler_aufrufer._halt_datei_anlegen", side_effect=anlegen):
            self.lauf(TA.FakeZE())
        self.assertFalse((self.kontroll / A.VORBEHALT_DATEI).exists())
        self.zuteilen([TA.raum()])
        self.assertNotEqual(self.lauf(TA.FakeZE())["zustand"], "halt_dauerhaft")

    # Pruefer v11 P3-3: Prozess-Halt watch_reparatur alarmiert
    def test_watch_reparatur_alarm(self):
        self.zuteilen([TA.raum()])
        with patch.object(self.spool, "meta_herabsetzen", side_effect=S.SpoolFehler("x")):
            self.lauf(TA.FakeZE(watch=False))
        self.assertIn("watch_reparatur", self.alarme)

    # Pruefer v11 P3-7: unbekannte Health-Ausnahme ohne Originaltext weitergeben
    def test_health_ausnahme_ohne_originaltext(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])

        def health(_p):
            raise RuntimeError("geheim-token-123")
        with self.assertRaises(RuntimeError) as ctx:
            self.roh(TA.FakeZE(), health_senden=health)
        self.assertNotIn("geheim", str(ctx.exception))
        self.assertIsNone(ctx.exception.__cause__)

    # Pruefer v11 P3-4/P3-5: AUFHEBEN praezise
    def test_aufheben_praezise(self):
        self.assertIn("automatische GESPERRT.txt", A.AUFHEBEN)
        self.assertNotIn("kein Code hebt einen dieser Punkte selbst auf", A.AUFHEBEN)


if __name__ == "__main__":
    unittest.main()
