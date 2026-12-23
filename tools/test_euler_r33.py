"""Runde 33 (Oberchat OHNE-LIKES-1450, freigegeben): likes_total vor enqueue entfernen, Zeilen ohne verbleibenden
Messwert nicht ablegen. Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import sys
import tempfile
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r25 as R25  # noqa: E402

RAUM = "7000000000000000001"
META = {"market": "DE", "room_id": RAUM, "lauf": R25.LAUF, "watch_complete": True}
SCHL = ("DE", RAUM, "room_ws", R25.T0)


def zeile(**kw):
    return dict(R25.basis("DE"), **kw)


class R33Filter(unittest.TestCase):
    def test_reine_like_zeile_faellt_weg(self):
        self.assertIsNone(A.ohne_likes(({"metrics": [zeile(likes_total=19)]},)))

    def test_like_wird_entfernt_zuschauer_bleiben(self):
        teile = A.ohne_likes(({"metrics": [zeile(likes_total=19, viewers_now=7, viewers_total=40)]},))
        (t,), = [teile]
        self.assertEqual(t["metrics"], [zeile(viewers_now=7, viewers_total=40)])

    def test_zuschauer_null_bleibt(self):
        teile = A.ohne_likes(({"metrics": [zeile(likes_total=5, viewers_now=0)]},))
        self.assertEqual(teile[0]["metrics"], [zeile(viewers_now=0)])

    def test_ereignisse_unveraendert(self):
        ev = ({"events": [R25.ev("DE", 1), R25.ev("DE", 2)]}, {"metrics": [zeile(likes_total=1)]})
        teile = A.ohne_likes(ev)
        self.assertEqual(teile, ({"events": [R25.ev("DE", 1), R25.ev("DE", 2)]},))

    def test_leerer_wert_zaehlt_nicht(self):
        self.assertIsNone(A.ohne_likes(({"metrics": [zeile(likes_total=3, viewers_now=None)]},)))


class R33Spool(unittest.TestCase):
    """Nachtraegliche Werte nach bestaetigtem Erstversand (Datenbank: ON CONFLICT DO NOTHING)."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)
        self.srv = R25.SchluesselServer()
        self.assertTrue(self.sp.enqueue(A.ohne_likes(({"metrics": [zeile(viewers_now=7, likes_total=19)]},)),
                                        meta=dict(META)))
        self.assertTrue(S.import_ok(S.sende_offene(self.sp, self.srv)))

    def tearDown(self):
        self.tmp.cleanup()

    def test_nachtraeglicher_reiner_like_wert_nicht_degraded(self):
        spaet = A.ohne_likes(({"events": [R25.ev("DE", 9)]}, {"metrics": [zeile(likes_total=25)]}))
        self.assertTrue(self.sp.enqueue(spaet, meta=dict(META)))
        erg = S.sende_offene(self.sp, self.srv)
        self.assertTrue(S.import_ok(erg), erg)
        self.assertEqual(erg["abgleich_fehler"], 0)
        self.assertNotIn("likes_total", self.srv.metrics[SCHL])

    def test_nachtraeglicher_zuschauerwert_weiter_degraded(self):
        spaet = A.ohne_likes(({"metrics": [zeile(viewers_now=8, likes_total=25)]},))
        self.assertTrue(self.sp.enqueue(spaet, meta=dict(META)))
        erg = S.sende_offene(self.sp, self.srv)
        self.assertFalse(S.import_ok(erg))
        self.assertGreater(erg["abgleich_fehler"], 0)


class R33Aufrufer(TA.Aufrufer):
    """Der Aufrufer filtert jedes enqueue des Adapters."""

    def test_lauf_legt_keine_likes_ab(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        gesehen = []

        class ZE(TA.FakeZE):
            def euler_einmal(s, room, handle, api_key, *, enqueue, **kw):
                erg = super().euler_einmal(room, handle, api_key, enqueue=enqueue, **kw)
                z = dict(room.base, source="room_ws", measured_at=R25.T0)
                assert enqueue(({"metrics": [dict(z, likes_total=19)]},))          # reine Like-Zeile
                assert enqueue(({"metrics": [dict(z, measured_at="2026-12-23T12:00:01.000Z",
                                                  viewers_now=0, likes_total=3)]},))
                return erg

        def senden(teil):
            gesehen.append(teil)
            return TA.Server()(teil)
        A.lauf(aktiv=True, ze=ZE(), spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=self.halt_ordner,
               zuteilung_pfad=self.zut, senden=senden, health_senden=self.health.append, api_key_fn=lambda: "x",
               approved=lambda *_: True, watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True,
               pause_fn=lambda: False, versand_freigabe=lambda: True, alarm_fn=self.alarme.append,
               jetzt_ms_fn=lambda: TA.T.NOW)
        zeilen = [z for t in gesehen for k, zs in t.items() if k == "metrics" for z in zs]
        self.assertTrue(zeilen)
        self.assertFalse(any("likes_total" in z for z in zeilen))
        self.assertIn(0, [z.get("viewers_now") for z in zeilen])          # Zuschauer 0 bleibt erhalten
        self.assertEqual([r["state"] for p in self.health for r in p["health"]], ["ok"])


class R33Text(unittest.TestCase):
    def test_kopf_nennt_a18f7c7(self):
        kopf = Path(S.__file__).read_text(encoding="utf-8").splitlines()[:12]
        self.assertTrue(any("a18f7c7" in z for z in kopf))
        self.assertFalse(any("1e54064" in z for z in kopf))

    def test_aufheben_schritt7(self):
        zeile7 = [z for z in A.AUFHEBEN.splitlines() if z.strip().startswith("7.")][0]
        self.assertIn("die in Schritt 1 gesetzte Handsperre", zeile7)
        self.assertIn(r"%LOCALAPPDATA%\zoe_euler\GESPERRT.txt", zeile7)


if __name__ == "__main__":
    unittest.main()
