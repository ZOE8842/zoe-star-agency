"""Runde 7 (Codex + unabhaengiger Pruefer zu v6): zuerst rote Tests, dann Korrektur.
Nur Temp-Ordner, kein Netz, Adapter-Schnappschuss vendor/ = a18f7c7."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_zoe_euler as T  # noqa: E402
from test_euler_spool import FakeServer, teile  # noqa: E402


class R7(TA.Aufrufer):
    def lauf_mit(self, ze, *, senden=None, health_senden=None, pause_fn=None, max_raeume=1):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        return A.lauf(aktiv=True, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll,
                      halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut,
                      senden=senden or TA.Server(), health_senden=health_senden or self.health.append,
                      api_key_fn=lambda: TA.GEHEIM, approved=lambda *_: True, watchlist=lambda: T.LIST,
                      kontingent=lambda *_: True, pause_fn=pause_fn or (lambda: False), versand_freigabe=lambda: True, alarm_fn=self.alarme.append,
                      jetzt_ms_fn=lambda: T.NOW, max_raeume=max_raeume)

    # Codex v6 P2-1: zurueckgegebene Startsperre (approved=False, "lokal") gibt den Versand nicht frei
    def test_startsperre_lokal_kein_buendelversand(self):
        self.assertTrue(self.spool.enqueue(teile(), meta={"watch_complete": True}))   # Altbestand
        self.zuteilen([TA.raum()])
        srv = TA.Server()
        erg = self.lauf(TA.FakeZE(modus="sperre"), senden=srv)
        self.assertEqual((srv.ev, srv.mt), (set(), set()))
        self.assertIsNone(erg["versand"])

    # Codex v6 P2-2 / Pruefer P3-3: gescheiterte Abwertung stoppt Raumschleife und Versand, Reparatur bleibt
    def test_abwertung_scheitert_stopp_und_reparatur(self):
        self.zuteilen([TA.raum(), TA.raum(room_id="777")])
        ze = TA.FakeZE(watch=False)
        srv = TA.Server()
        with patch.object(self.spool, "meta_herabsetzen", side_effect=S.SpoolFehler("ablage_belegt")):
            erg = self.lauf(ze, senden=srv, max_raeume=2)
        self.assertEqual((ze.aufrufe, srv.ev), (1, set()))
        self.assertTrue((self.kontroll / A.REPARATUR).exists())
        A._PROZESS_HALT = None                             # neuer Prozess
        erg2 = self.lauf(TA.FakeZE(), senden=srv)           # Reparatur gelingt jetzt, dann normal
        self.assertFalse((self.kontroll / A.REPARATUR).exists())
        self.assertEqual(erg2["zustand"], "gelaufen")

    # Codex v6 P2-3 / Pruefer P3-1: Ausnahme in vor_netz = lokaler Stopp ohne Gift
    def test_vor_netz_ausnahme_lokaler_stopp(self):
        sp = self.spool
        for s in (0, 50):
            self.assertTrue(sp.enqueue(teile(2, 0, start=s), meta={"watch_complete": True}))
        z = {"n": 0}

        def vor_netz():
            z["n"] += 1
            if z["n"] == 3:   # Runde 22: vor_netz je Teil zweimal (vor und nach der Unterwegs-Quittung);
                raise PermissionError(32, "gesperrt")   # = erste Pruefung des zweiten Buendels (wie bisher)
            return True
        aufrufe = {"n": 0}

        def senden(teil):
            aufrufe["n"] += 1
            return {"written": {"events": 2}}
        erg = S.sende_offene(sp, senden, vor_netz=vor_netz)
        self.assertEqual((aufrufe["n"], erg["fehler"]), (1, "sperre"))
        f = sp.offen / sorted(p.name for p in sp.offen.glob("*.json"))[0]
        self.assertEqual(sp.quittung_lesen(f, sp._lesen(f))["gift"], 0)

    # Codex v6 P2-4 / Pruefer P2-2: Marker verschwindet waehrend des Versands -> kein weiterer Netzaufruf
    def test_marker_weg_kein_health_und_halt(self):
        self.zuteilen([TA.raum()])
        srv = TA.Server()

        def senden(teil):
            (self.kontroll / A.VERSANDMARKER).unlink()
            return srv(teil)
        erg = self.lauf(TA.FakeZE(), senden=senden)
        self.assertEqual(self.health, [])
        self.assertIsNotNone(A._PROZESS_HALT)

    # Pruefer v6 P2-2: Risiko setzt Prozess-Halt, auch wenn Sendesperre und Marker verloren gehen
    def test_risiko_prozesshalt_auch_ohne_dateien(self):
        self.zuteilen([TA.raum()])
        echt = S._atomar_schreiben

        def schreiben(ziel, daten, *a, **k):
            if Path(ziel).name == A.SENDESPERRE:
                raise OSError("weg")
            return echt(ziel, daten, *a, **k)

        def senden(teil):
            try:
                (self.kontroll / A.VERSANDMARKER).unlink()
            except FileNotFoundError:
                pass
            raise S.SendeFehler(429)
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            erg = self.lauf(TA.FakeZE(), senden=senden)
        self.assertTrue(erg["risiko"])
        srv = TA.Server()
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE(), senden=srv)
        self.assertEqual(srv.ev, set())

    # Pruefer v6 P2-1: 5xx/Netz beim Health-Versand blockiert nicht dauerhaft, Alarm bei Blockade
    def test_health_5xx_kein_dauerblock(self):
        self.zuteilen([TA.raum()])
        erg = self.lauf_mit(TA.FakeZE(), health_senden=lambda _: (_ for _ in ()).throw(S.SendeFehler(503)))
        self.assertEqual(erg["health_fehler"], "server")
        self.assertFalse((self.kontroll / A.VERSANDMARKER).exists())
        self.zuteilen([TA.raum()])
        self.assertNotEqual(self.lauf(TA.FakeZE())["zustand"], "versand_ungeklaert")

    def test_versand_ungeklaert_alarmiert(self):
        self.kontroll.mkdir(parents=True, exist_ok=True)
        (self.kontroll / A.VERSANDMARKER).write_text("x", encoding="ascii")
        # out56 Punkt 3: Meldung und Archiv des Markers, kein globaler Stopp (je Buendel ueber die Quittungen)
        self.zuteilen([TA.raum()])
        self.assertEqual(self.lauf(TA.FakeZE())["zustand"], "gelaufen")
        self.assertEqual(self.alarme[0], "versand_ungeklaert")
        self.assertFalse((self.kontroll / A.VERSANDMARKER).exists())
        self.assertTrue(list((self.kontroll / "archiv_versand").rglob("*" + A.VERSANDMARKER)))

    # Pruefer v6 P3-2: PAUSE waehrend des Laufs stoppt den Versand
    def test_pause_waehrend_lauf(self):
        self.zuteilen([TA.raum()])
        z = {"n": 0}

        def pause():
            z["n"] += 1
            return z["n"] > 1                               # beim Start frei, danach PAUSE
        srv = TA.Server()
        self.lauf_mit(TA.FakeZE(), senden=srv, pause_fn=pause)
        self.assertEqual(srv.ev, set())

    # Pruefer v6 P3-6: Marker-Entfernen wiederholt kurz bei Sharing-Fehler
    def test_marker_entfernen_mit_wiederholung(self):
        self.zuteilen([TA.raum()])
        echt = Path.unlink
        z = {"n": 0}

        def unlink(p, *a, **k):
            if Path(p).name == A.VERSANDMARKER and z["n"] == 0:
                z["n"] += 1
                raise PermissionError(32, "gesperrt")
            return echt(p, *a, **k)
        with patch("euler_aufrufer.Path.unlink", unlink):
            erg = self.lauf(TA.FakeZE())
        self.assertEqual(erg["zustand"], "gelaufen")
        self.assertFalse((self.kontroll / A.VERSANDMARKER).exists())

    # Pruefer v6 P3-4: schon bestaetigte IDs nur aufraeumen, Status nicht verjuengen
    def test_bestaetigte_id_nur_aufraeumen(self):
        sp = self.spool
        self.assertTrue(sp.enqueue(teile(), meta={"watch_complete": True}))
        bid = S._hash(list(teile()))
        sp._status_setzen(bid, "bestaetigt")
        vorher = sp._status_laden()[bid][1]
        with patch("euler_spool.time.time", return_value=__import__("time").time() + 100):
            S.sende_offene(sp, FakeServer())
        self.assertEqual(sp._status_laden()[bid][1], vorher)


if __name__ == "__main__":
    unittest.main()
