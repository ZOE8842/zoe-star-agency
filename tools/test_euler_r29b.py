"""Runde 29b (Pruefer v28 P3-2/3/5/6/7): zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r25 as R25  # noqa: E402

RAUM = "7000000000000000001"
META = {"market": "DE", "room_id": RAUM, "lauf": R25.LAUF, "watch_complete": True}
SCHL = ("DE", RAUM, "room_ws", R25.T0)


def m(**kw):
    return ({"metrics": [dict(R25.basis("DE"), **kw)]},)


class R29b(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    def test_junger_temp_rest_wird_beim_festlegen_befoerdert(self):
        self.assertTrue(self.sp.enqueue(m(viewers_now=7), meta=dict(META)))
        (p, _b), = self.sp.offene()
        os.replace(p, p.with_name(f".{p.name}.1.2.tmp"))           # frischer Absturzrest (mtime jetzt)
        self.assertTrue(self.sp.enqueue(m(likes_total=19), meta=dict(META)))
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertTrue(S.import_ok(erg), erg)
        self.assertEqual((srv.metrics[SCHL].get("likes_total"), srv.metrics[SCHL].get("viewers_now")), (19, 7))

    def test_defekte_kopie_verhindert_merge_nicht(self):
        R25.zwei_buendel(self.sp, "DE")
        (p1, _b1), _ = self.sp.offene()
        kaputt = p1.with_name("0" * 19 + "1_" + S.NAME_RE.match(p1.name).group(2) + ".json")
        kaputt.write_bytes(b"{kaputt")
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        # out51 P2 (Bauleitung 26.12.): die Zusammenfuehrung findet trotz defekter Kopie statt; die defekte Kopie
        # wertet konservativ ab (watch_complete False), deshalb wird das zusammengefuehrte Buendel zurueckgehalten
        # statt gesendet (frueher: gesendet, Server sah 19/7). Geprueft wird die Zusammenfuehrung im Spool.
        liegen = [b for _p, b in self.sp.offene()]
        self.assertEqual(len(liegen), 1)
        self.assertIs(liegen[0]["meta"]["watch_complete"], False)
        mz = [z for t in liegen[0]["teile"] for z in t.get("metrics", [])]
        self.assertEqual([(z.get("likes_total"), z.get("viewers_now")) for z in mz], [(19, 7)])
        self.assertEqual((erg["zurueckgehalten"], erg["offen"], erg["bestaetigt"]), (1, 1, 0))
        self.assertEqual((srv.aufrufe, srv.metrics), (0, {}))

    def test_spaeteres_buendel_bleibt_streng(self):
        self.assertTrue(self.sp.enqueue(m(likes_total=19), meta=dict(META)))
        self.assertTrue(self.sp.enqueue(m(likes_total=20), meta=dict(META)))
        faden = {}
        echt = S.Spool._zf_gruppen

        def gruppen(selbst):
            n = echt(selbst)
            t = threading.Thread(target=lambda: faden.update(ok=selbst.enqueue(m(viewers_now=7), meta=dict(META))))
            faden["t"] = t
            t.start()
            return n
        srv = R25.SchluesselServer()
        with patch.object(S, "ABLAGE_WARTE_S", 10), patch.object(S.Spool, "_zf_gruppen", gruppen):
            erg = S.sende_offene(self.sp, srv)
        faden["t"].join(15)
        self.assertTrue(faden.get("ok"))
        self.assertTrue(S.import_ok(erg), erg)
        self.assertEqual(len(list(self.sp.offen.glob("*.json"))), 1)   # liegt fuer den naechsten Lauf

    def test_absturz_zwischen_zwei_ersatzbuendeln(self):
        ev_a = [{"events": [R25.ev("DE", f"a{t}_{i}") for i in range(3)]} for t in range(7)]
        a = tuple(ev_a) + ({"metrics": [dict(R25.basis("DE"), likes_total=19)]},)
        b = ({"events": [R25.ev("DE", "b0")]}, {"metrics": [dict(R25.basis("DE"), viewers_now=7)]})
        self.assertTrue(self.sp.enqueue(a, meta=dict(META)))
        self.assertTrue(self.sp.enqueue(b, meta=dict(META)))
        echt = S._atomar_schreiben
        z = {"n": 0}

        def schreiben(ziel, daten, *aa, **kw):
            if Path(ziel).parent == self.sp.offen and Path(ziel).suffix == ".json":
                z["n"] += 1
                if z["n"] == 2:
                    raise KeyboardInterrupt()                       # erstes Ersatzbuendel liegt, zweites nicht
            return echt(ziel, daten, *aa, **kw)
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            with self.assertRaises(KeyboardInterrupt):
                self.sp.zusammenfuehren()
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertTrue(S.import_ok(erg), erg)
        self.assertEqual(len(srv.events), 22)
        self.assertEqual((srv.metrics[SCHL].get("likes_total"), srv.metrics[SCHL].get("viewers_now")), (19, 7))

    def test_ersatz_nach_bytes_gestueckelt(self):
        gross = "x" * 900_000
        a = tuple({"events": [dict(R25.ev("DE", f"a{t}"), pad=gross)]} for t in range(7)) + (
            {"metrics": [dict(R25.basis("DE"), likes_total=19)]},)
        b = tuple({"events": [dict(R25.ev("DE", f"b{t}"), pad=gross)]} for t in range(7)) + (
            {"metrics": [dict(R25.basis("DE"), viewers_now=7)]},)
        sp = S.Spool(Path(self.tmp.name) / "gross", min_frei=0)
        with patch.object(S, "MAX_BYTES_BUENDEL", 7_000_000):
            self.assertTrue(sp.enqueue(a, meta=dict(META)))
            self.assertTrue(sp.enqueue(b, meta=dict(META)))
            sp.zusammenfuehren()
            self.assertEqual(sp.zf_zurueckgestellt, set())       # nie Dauerzurueckstellung wegen Groesse
            for q in sp.offen.glob("*.json"):
                self.assertLessEqual(q.stat().st_size, 7_000_000)


class R29Ende(TA.Aufrufer):
    """Ende-zu-Ende ueber A.lauf: zwei Raeume je Markt -> Health ok. Seit v33 (OHNE-LIKES-1450) wird die reine
    Like-Lieferung nicht mehr abgelegt; die Zusammenfuehrung selbst pruefen die Spool-Tests oben."""

    def test_zwei_raeume_je_markt_health_ok(self):
        orte = [("DE", "7000000000000000011"), ("DE", "7000000000000000012"),
                ("FR", "7000000000000000021"), ("FR", "7000000000000000022")]
        self.zuteilen([TA.raum(market=mk, room_id=rid, handle=f"h_{mk.lower()}{i}") for i, (mk, rid) in enumerate(orte)])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)

        class ZE(TA.FakeZE):
            def euler_einmal(s, room, handle, api_key, *, enqueue, **kw):
                s.aufrufe += 1
                frames = TA.T.sample()
                for f in frames["messages"]:
                    f["data"]["common"]["roomId"] = room.base["room_id"]   # Beispielnachrichten je Raum
                room.convert(frames, TA.T.LIST, TA.T.NOW, enqueue=enqueue)
                erg = {"zustand": "verbunden", "grund": None, "raumbeleg": True}
                z = dict(room.base, source="room_ws", measured_at=R25.T0)
                assert enqueue(({"metrics": [dict(z, likes_total=19)]},))
                assert enqueue(({"metrics": [dict(z, viewers_now=7)]},))   # zweiter recv-Aufruf
                return erg
        srv = R25.SchluesselServer()
        ev_srv = TA.Server()

        def senden(teil):
            (art, _zeilen), = teil.items()
            return ev_srv(teil) if art == "events" else srv(teil)
        A.lauf(aktiv=True, ze=ZE(), spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=self.halt_ordner,
               zuteilung_pfad=self.zut, senden=senden, health_senden=self.health.append, api_key_fn=lambda: "x",
               approved=lambda *_: True, watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True,
               pause_fn=lambda: False, versand_freigabe=lambda: True, alarm_fn=self.alarme.append,
               jetzt_ms_fn=lambda: TA.T.NOW, max_raeume=4)
        for mk, rid in orte:
            zeile = srv.metrics[(mk, rid, "room_ws", R25.T0)]
            # v33 (OHNE-LIKES-1450): Likes werden nicht mehr abgelegt; Zuschauer kommen weiter an
            self.assertEqual((zeile.get("likes_total"), zeile.get("viewers_now")), (None, 7))
        zust = {r["market"]: r["state"] for p in self.health for r in p["health"]}
        self.assertEqual(zust, {"DE": "ok", "FR": "ok"})


if __name__ == "__main__":
    unittest.main()
