"""Runde 11 (Codex PASS zu v10 mit 2 P3, Pruefer 1 P2 + P3): zuerst rote Tests, dann Korrektur.
Nur Temp-Ordner, kein Netz."""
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


class R11(TA.Aufrufer):
    def roh(self, ze, **kw):
        args = dict(aktiv=True, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=self.halt_ordner,
                    zuteilung_pfad=self.zut, senden=TA.Server(), health_senden=self.health.append,
                    api_key_fn=lambda: "x", approved=lambda *_: True, watchlist=lambda: TA.T.LIST,
                    kontingent=lambda *_: True, pause_fn=lambda: False, versand_freigabe=lambda: True, alarm_fn=self.alarme.append,
                    jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    # Pruefer v10 P2-1: Marker nicht schreibbar in der Buendelphase -> Alarm, Vorbehalt weg, keine Dauerblockade
    def test_marker_nicht_schreibbar_keine_stille_dauerblockade(self):
        self.zuteilen([TA.raum()])
        echt = S._atomar_schreiben

        def schreiben(ziel, daten, *a, **k):
            if Path(ziel).name == A.VERSANDMARKER:
                raise OSError("voll")
            return echt(ziel, daten, *a, **k)
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            erg = self.lauf(TA.FakeZE())
        self.assertEqual(erg["zustand"], "versand_nicht_moeglich")
        self.assertIn("marker_nicht_speicherbar", self.alarme)
        self.assertFalse((self.halt_ordner / A.VORBEHALT_DATEI).exists())
        self.zuteilen([TA.raum()])
        self.assertNotEqual(self.lauf(TA.FakeZE())["zustand"], "halt_dauerhaft")

    # Pruefer v10 P3-1: Absturz im Versand (Vorbehalt + Marker liegen) -> "versand_ungeklaert" + Alarm
    def test_absturz_im_versand_meldet_versand_ungeklaert(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        (self.halt_ordner / A.VORBEHALT_DATEI).write_text("", encoding="ascii")
        (self.kontroll / A.VERSANDMARKER).write_text("versand\n", encoding="ascii")
        self.zuteilen([TA.raum()])
        ze = TA.FakeZE()
        erg = self.roh(ze)
        # out56 Punkt 3 (Bauleitung: je Buendel, keine globale Sperre): Meldung, Marker und Vorbehalt archiviert
        # (nicht geloescht), der Lauf geht weiter; die Quittungen sichern ungeklaerte Teile je Buendel.
        self.assertEqual((erg["zustand"], self.alarme[0], ze.aufrufe), ("gelaufen", "versand_ungeklaert", 1))
        archiv = list((self.kontroll / "archiv_versand").rglob("*"))
        self.assertTrue(any(x.name.endswith(A.VERSANDMARKER) for x in archiv), archiv)
        self.assertTrue(any(x.name.endswith(A.VORBEHALT_DATEI) for x in archiv), archiv)

    # Codex v10 P3-1: Marker-Verlust zusammen mit 429 bzw. unerwarteter Health-Ausnahme wird erkannt
    def test_marker_weg_plus_health_429(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        marker = self.kontroll / A.VERSANDMARKER

        def health(_p):
            marker.unlink(missing_ok=True)
            raise S.SendeFehler(429)
        erg = self.roh(TA.FakeZE(), health_senden=health)
        self.assertTrue(erg["risiko"])
        self.assertIn("marker_weg", self.alarme)

    def test_marker_weg_plus_unerwartete_health_ausnahme(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        marker = self.kontroll / A.VERSANDMARKER

        def health(_p):
            marker.unlink(missing_ok=True)
            raise RuntimeError("unbekannt")
        with self.assertRaises(RuntimeError):
            self.roh(TA.FakeZE(), health_senden=health)
        self.assertIn("marker_weg", self.alarme)
        self.assertTrue((self.halt_ordner / A.HALT_DATEI).exists())

    # Pruefer v10 P3-6: verschaerfter Test (Halt speicherbar -> genau "marker_weg")
    def test_marker_weg_vor_health_genau(self):
        self.zuteilen([TA.raum()])
        marker = self.kontroll / A.VERSANDMARKER
        z = {"n": 0}

        class ZE(TA.FakeZE):
            def sperrgrund(s, d):
                z["n"] += 1
                if z["n"] >= 4:
                    marker.unlink(missing_ok=True)
                return None
        self.assertEqual(self.lauf(ZE())["zustand"], "marker_weg")

    # Codex v10 P3-2 / Pruefer P3-2: Aufheben-Anleitung eindeutig und mit Prozess-Neustart
    def test_aufheben_eindeutig_mit_neustart(self):
        self.assertIn("neu starten", A.AUFHEBEN)
        self.assertNotIn("bzw.", A.AUFHEBEN)
        self.assertIn("versuche.json.halt", A.AUFHEBEN)
        self.assertIn("pruefung_noetig", A.AUFHEBEN)

    # Pruefer v10 P3-5: fehlender Quarantaene-Ordner im Betrieb -> Bestand fail-closed
    def test_quar_bestand_failclosed_ohne_ordner(self):
        sp = S.Spool(Path(self.tmp.name) / "x" / "spool", min_frei=0)
        sp.anlegen = False
        self.assertEqual(sp._quar_bestand()[0], -1)
        self.assertFalse(S.import_ok({"bestaetigt": 1, "quarantaene_bestand": -1}))


if __name__ == "__main__":
    unittest.main()
