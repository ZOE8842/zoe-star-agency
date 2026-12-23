"""Runde 28 (Pruefer v26: 1 P2 + P3): eine nicht schreibbare Komponente blockiert nie den ganzen Versand,
wird aber auch nie als Original gesendet (zurueckgestellt, sichtbar, nie ok). Zuerst rot. Nur Temp-Ordner, kein Netz."""
import collections
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r25 as R25  # noqa: E402

RAUM, RAUM2 = "7000000000000000001", "7000000000000000002"
META = {"market": "DE", "room_id": RAUM, "lauf": R25.LAUF, "watch_complete": True}
SCHL = ("DE", RAUM, "room_ws", R25.T0)


def m(raum=RAUM, **kw):
    return ({"metrics": [dict(R25.basis("DE", raum), **kw)]},)


class R28(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    def fremder_raum(self):
        self.assertTrue(self.sp.enqueue(m(RAUM2, likes_total=5), meta=dict(META, room_id=RAUM2)))

    def test_volle_dateigrenze_blockiert_nicht(self):
        sp = S.Spool(Path(self.tmp.name) / "sp2", min_frei=0, max_dateien=2)
        R25.zwei_buendel(sp, "DE")
        srv = R25.SchluesselServer()
        erg = S.sende_offene(sp, srv)
        self.assertGreater(srv.aufrufe, 0)
        self.assertTrue(S.import_ok(erg), erg)                   # Zusammenfuehren braucht netto keine Datei mehr
        self.assertEqual((srv.metrics[SCHL].get("likes_total"), srv.metrics[SCHL].get("viewers_now")), (19, 7))

    def test_platte_voll_stellt_komponente_zurueck_rest_geht(self):
        R25.zwei_buendel(self.sp, "DE")
        self.fremder_raum()
        Frei = collections.namedtuple("Frei", "total used free")
        srv = R25.SchluesselServer()
        with patch("euler_spool.shutil.disk_usage", return_value=Frei(10, 10, 0)), \
                patch.object(self.sp, "min_frei", 1):
            erg = S.sende_offene(self.sp, srv)
        self.assertGreater(srv.aufrufe, 0)                       # fremder Raum wurde gesendet
        self.assertEqual(erg.get("zf_zurueckgestellt"), 2)
        self.assertFalse(S.import_ok(erg))
        self.assertNotIn(SCHL, srv.metrics)                      # Originale der Komponente NICHT gesendet
        erg2 = S.sende_offene(self.sp, srv)                       # Platz wieder da: zusammengefuehrt gesendet
        self.assertTrue(S.import_ok(erg2), erg2)
        self.assertEqual((srv.metrics[SCHL].get("likes_total"), srv.metrics[SCHL].get("viewers_now")), (19, 7))

    def test_ersetzt_voll_stellt_zurueck_ohne_journal(self):
        R25.zwei_buendel(self.sp, "DE")
        self.fremder_raum()
        srv = R25.SchluesselServer()
        with patch.object(S, "MAX_ERSETZT", 0):
            erg = S.sende_offene(self.sp, srv)
        self.assertEqual(erg.get("zf_zurueckgestellt"), 2)
        self.assertFalse((self.sp.ordner / S.ZF_JOURNAL).exists())
        self.assertGreater(srv.aufrufe, 0)
        self.assertTrue(self.sp.enqueue(m(RAUM2, likes_total=6), meta=dict(META, room_id=RAUM2)))   # enqueue geht

    def test_bereits_erledigter_inhalt_blockiert_nicht(self):
        a, b = m(likes_total=10, viewers_now=7), m(likes_total=12)   # Ergebnis weicht von beiden Originalen ab
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(META)))
        self.fremder_raum()
        bid = S._hash([{"metrics": [dict(R25.basis("DE"), likes_total=12, viewers_now=7)]}])
        self.sp._status_setzen(bid, "bestaetigt")                # gleicher Inhalt schon erledigt
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertGreater(srv.aufrufe, 0)
        self.assertNotIn(SCHL, srv.metrics)                      # nicht erneut, Originale nicht einzeln
        erg2 = S.sende_offene(self.sp, srv)
        self.assertEqual(list(self.sp.offen.glob("*.json")), [])  # keine Dauerblockade
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))     # Wiederholung dedupliziert
        self.assertEqual(list(self.sp.offen.glob("*.json")), [])
        del erg, erg2

    # P3-3: Ereignisteile 1:1 aus den Originalen
    def test_ereignisteile_unveraendert(self):
        R25.zwei_buendel(self.sp, "DE")
        orig = [b["teile"] for _p, b in self.sp.offene()]
        ev_orig = [t for teile in orig for t in teile if "events" in t]
        self.sp.zusammenfuehren()
        (p, b), = self.sp.offene()
        self.assertEqual([t for t in b["teile"] if "events" in t], ev_orig)

    # P3-4: zwei Dateien derselben ID werden nicht doppelt in den Ersatz geschrieben
    def test_doppelte_id_nicht_doppelt(self):
        R25.zwei_buendel(self.sp, "DE")
        (p1, _b1), _ = self.sp.offene()
        kopie = p1.with_name("0" * 19 + "1_" + S.NAME_RE.match(p1.name).group(2) + ".json")
        shutil.copy(p1, kopie)
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertTrue(S.import_ok(erg), erg)
        self.assertEqual(len(srv.events), 4)

    # P3-1: Temp-Rest eines verworfenen Ersatzbuendels wird nicht wiederbelebt
    def test_temp_rest_verworfener_ersatz_entfernt(self):
        R25.zwei_buendel(self.sp, "DE")
        echt = S._atomar_schreiben

        def schreiben(ziel, daten, *a, **kw):
            if Path(ziel).parent == self.sp.offen and Path(ziel).suffix == ".json":
                tmp = Path(ziel).with_name(f".{Path(ziel).name}.9.9.tmp")
                tmp.write_bytes(daten)                              # fsync erfolgt, Umbenennen nicht
                raise KeyboardInterrupt()
            return echt(ziel, daten, *a, **kw)
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            with self.assertRaises(KeyboardInterrupt):
                self.sp.zusammenfuehren()
        self.sp.zusammenfuehren()                                   # Wiederherstellung
        self.assertEqual(list(self.sp.offen.glob(".*.tmp")), [])


class R28Aufrufer(TA.Aufrufer):
    def test_zurueckgestellt_alarmiert(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        R25.zwei_buendel(self.spool, "DE")
        self.zuteilen([])
        with patch.object(S, "MAX_ERSETZT", 0):
            A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                   halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=R25.SchluesselServer(),
                   health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                   watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                   versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertIn("zusammenfuehrung_zurueckgestellt", self.alarme)


if __name__ == "__main__":
    unittest.main()
