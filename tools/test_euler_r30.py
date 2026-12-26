"""Runde 30 (Codex v29: 3 P2): zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r25 as R25  # noqa: E402
import test_euler_r29 as R29  # noqa: E402

RAUM = "7000000000000000001"
META = {"market": "DE", "room_id": RAUM, "lauf": R25.LAUF, "watch_complete": True}
SCHL = ("DE", RAUM, "room_ws", R25.T0)


class R30Spool(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    def abwertung_zurueckgehalten(self, erg, srv):
        # out51 P2 (Bauleitung 26.12.): fehlendes watch_complete wertet konservativ ab (False bleibt im Spool),
        # deshalb wird das Buendel zurueckgehalten statt gesendet (frueher: gesendet, danach watch_unvollstaendig)
        self.assertEqual([b["meta"].get("watch_complete") for _p, b in self.sp.offene()], [False])
        self.assertEqual((erg["zurueckgehalten"], erg["offen"], erg["bestaetigt"], erg["watch_unvollstaendig"]),
                         (1, 1, 0, 0))
        self.assertEqual(srv.aufrufe, 0)
        self.assertFalse(S.import_ok(erg))

    # P2-1: abgelaufenes "wiederholt" haelt eine Komponente nicht dauerhaft zurueck
    def test_wiederholt_verfaellt_ohne_fremden_schreibzugriff(self):
        h = R29.R29("setUp")
        h.sp = self.sp
        bid = h._grosse_komponente()
        self.sp._status_setzen(bid, "wiederholt")
        erg1 = S.sende_offene(self.sp, R25.SchluesselServer())
        self.assertEqual(erg1["zf_zurueckgestellt"], 2)
        spaeter = time.time() + S.STATUS_HALTE_S + 3600
        srv = R25.SchluesselServer()
        with patch("euler_spool.time.time", return_value=spaeter):
            erg2 = S.sende_offene(self.sp, srv)
        self.assertEqual(erg2["zf_zurueckgestellt"], 0)
        self.assertEqual((srv.metrics[SCHL].get("likes_total"), srv.metrics[SCHL].get("viewers_now")), (19, 7))

    def test_quarantaene_verfaellt_nie(self):
        bid = "a" * 32
        self.sp.ordner.mkdir(parents=True)
        self.sp._status_setzen(bid, "quarantaene")
        with patch("euler_spool.time.time", return_value=time.time() + 400 * 86400):
            self.assertIn(bid, self.sp._status_laden())

    # P2-3: fehlendes watch_complete beim Replay eines ersetzten Originals = unvollstaendig
    def test_replay_ohne_watch_feld_wertet_ab(self):
        a = ({"metrics": [dict(R25.basis("DE"), likes_total=10)]},)
        b = ({"metrics": [dict(R25.basis("DE"), viewers_now=7)]},)
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(META)))
        self.sp.zusammenfuehren()
        ohne = {k: v for k, v in META.items() if k != "watch_complete"}
        self.assertTrue(self.sp.enqueue(a, meta=ohne))
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.abwertung_zurueckgehalten(erg, srv)   # out51 P2 (Bauleitung 26.12.): frueher watch_unvollstaendig

    def test_duplikat_ohne_watch_feld_wertet_ab(self):
        R25.zwei_buendel(self.sp, "DE")
        (p1, b1), _ = self.sp.offene()
        kopf = {k: b1[k] for k in ("v", "id", "angelegt_ns", "zaehler", "teile")}
        kopf["meta"] = {k: v for k, v in b1["meta"].items() if k != "watch_complete"}
        kopie = p1.with_name("0" * 19 + "1_" + b1["id"] + ".json")
        kopie.write_bytes(S._kanonisch({**kopf, "pruefsumme": S._hash(kopf)}))
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.abwertung_zurueckgehalten(erg, srv)   # out51 P2 (Bauleitung 26.12.): frueher watch_unvollstaendig


class R30Marker(TA.Aufrufer):
    # P2-2: ein im Lauf schon gesetzter Marker wird vor Health nie neu angelegt
    def test_marker_weg_waehrend_vorbehalt_vor_health(self):
        import os
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        echt = os.path.lexists
        ziel = os.path.normcase(str(self.halt_ordner / A.VORBEHALT_DATEI))
        z = {"weg": False}

        def le(pfad):
            if (not z["weg"] and os.path.normcase(os.fspath(pfad)) == ziel
                    and not any(self.spool.offen.glob("*.json")) and (self.kontroll / A.VERSANDMARKER).exists()):
                z["weg"] = True
                (self.kontroll / A.VERSANDMARKER).unlink()       # Marker verschwindet in der Vorbehaltspruefung
            return echt(pfad)
        with patch("os.path.lexists", side_effect=le):
            erg = A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                         halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                         health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                         watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                         versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertTrue(z["weg"])
        self.assertEqual(self.health, [])
        self.assertIn("marker_weg", self.alarme)
        self.assertTrue(erg["halt"])

if __name__ == "__main__":
    unittest.main()
