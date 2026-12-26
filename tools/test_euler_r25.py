"""Runde 25: (a) Oberchat EULER-METRIKEN-1330 - Messzeilen mit gleichem Schluessel aus getrennten Buendeln vor dem
Versand zusammenfuehren (nur ungesendete), dauerhaft ablegen, absturzsicher; (b) Codex v24: nach einer Wiederholungs-
pause laufen alle Pruefungen erneut. Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import json
import os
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
import test_euler_r15 as R15  # noqa: E402

T0 = "2026-12-23T12:00:00.000Z"
LAUF = "0123456789abcdef"


def basis(markt, raum="7000000000000000001"):
    return {"market": markt, "room_id": raum, "creator_id": "1", "source": "room_ws", "measured_at": T0}


def ev(markt, i, raum="7000000000000000001"):
    return {"event_id": f"v:{raum}:wl_{markt}{i}", "market": markt, "room_id": raum, "category": "visit"}


class SchluesselServer:
    """Wie die Datenbank: metrics ON CONFLICT (market, room_id, source, measured_at) DO NOTHING; events je event_id."""

    def __init__(self):
        self.metrics, self.events, self.aufrufe = {}, {}, 0

    def __call__(self, teil):
        self.aufrufe += 1
        (art, zeilen), = teil.items()
        neu = 0
        for z in zeilen:
            if art == "metrics":
                k = tuple(z[x] for x in ("market", "room_id", "source", "measured_at"))
                if k not in self.metrics:
                    self.metrics[k] = dict(z)
                    neu += 1
            else:
                if z["event_id"] not in self.events:
                    self.events[z["event_id"]] = dict(z)
                    neu += 1
        return {"written": {art: neu}}


def zwei_buendel(sp, markt):
    meta = {"market": markt, "room_id": "7000000000000000001", "lauf": LAUF, "watch_complete": True}
    b1 = ({"events": [ev(markt, 1), ev(markt, 2)]}, {"metrics": [dict(basis(markt), likes_total=19)]})
    b2 = ({"events": [ev(markt, 3), ev(markt, 4)]}, {"metrics": [dict(basis(markt), viewers_now=7, likes_total=None)]})
    assert sp.enqueue(b1, meta=dict(meta))
    assert sp.enqueue(b2, meta=dict(meta))


class R25Zusammenfuehren(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    def test_de_und_fr_zusammengefuehrt(self):
        for markt in ("DE", "FR"):
            zwei_buendel(self.sp, markt)
        srv = SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertTrue(S.import_ok(erg), erg)
        for markt in ("DE", "FR"):
            zeile = srv.metrics[(markt, "7000000000000000001", "room_ws", T0)]
            self.assertEqual((zeile.get("viewers_now"), zeile.get("likes_total")), (7, 19))
            self.assertEqual(len([e for e in srv.events if f"wl_{markt}" in e]), 4)
        self.assertEqual(len(srv.metrics), 2)

    def test_null_ueberschreibt_nicht_letzter_wert_zaehlt(self):
        meta = {"market": "DE", "room_id": "7000000000000000001", "lauf": LAUF, "watch_complete": True}
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(basis("DE"), likes_total=10, viewers_now=3)]},), meta=meta))
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(basis("DE"), likes_total=12, viewers_now=None)]},),
                                        meta=meta))
        srv = SchluesselServer()
        S.sende_offene(self.sp, srv)
        z = srv.metrics[("DE", "7000000000000000001", "room_ws", T0)]
        self.assertEqual((z["likes_total"], z["viewers_now"]), (12, 3))

    def test_stand_vor_dem_senden_dauerhaft_und_stabil(self):
        zwei_buendel(self.sp, "DE")
        stand = {}

        def senden(teil):
            if not stand:                                       # beim ersten Netzaufruf: Ablage ansehen
                stand["dateien"] = sorted(p.name for p in self.sp.offen.glob("*.json"))
                (p, b), = self.sp.offene()
                stand["teile"] = b["teile"]
            return {"written": {k: len(v) for k, v in teil.items()}}
        S.sende_offene(self.sp, senden)
        self.assertEqual(len(stand["dateien"]), 1)               # genau ein zusammengefuehrtes Buendel liegt
        metr = [z for t in stand["teile"] for k, zs in t.items() if k == "metrics" for z in zs]
        self.assertEqual(len(metr), 1)
        evs = [z["event_id"] for t in stand["teile"] for k, zs in t.items() if k == "events" for z in zs]
        self.assertEqual(evs, [f"v:7000000000000000001:wl_DE{i}" for i in (1, 2, 3, 4)])   # stabile Reihenfolge

    def test_versandtes_buendel_wird_nicht_umgeschrieben_degraded(self):
        meta = {"market": "DE", "room_id": "7000000000000000001", "lauf": LAUF, "watch_complete": True}
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(basis("DE"), likes_total=19)]},), meta=dict(meta)))
        srv = SchluesselServer()
        erg1 = S.sende_offene(self.sp, srv)                       # erste Zeile ist versandt
        self.assertTrue(S.import_ok(erg1))
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(basis("DE"), viewers_now=7)]},), meta=dict(meta)))
        erg2 = S.sende_offene(self.sp, srv)
        self.assertFalse(S.import_ok(erg2))                       # Zuschauer gehen beim Import verloren: degraded
        self.assertGreater(erg2["abgleich_fehler"], 0)
        self.assertNotIn("viewers_now", srv.metrics[("DE", "7000000000000000001", "room_ws", T0)])

    def test_versand_unklar_wird_nicht_umgeschrieben(self):
        meta = {"market": "DE", "room_id": "7000000000000000001", "lauf": LAUF, "watch_complete": True}
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(basis("DE"), likes_total=19)]},), meta=dict(meta)))

        def kaputt(teil):
            raise OSError("netz")                                  # Versand unklar (unterwegs bleibt stehen)
        S.sende_offene(self.sp, kaputt)
        (p1, b1), = self.sp.offene()
        vorher = p1.read_bytes()
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(basis("DE"), viewers_now=7)]},), meta=dict(meta)))
        srv = SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertFalse(S.import_ok(erg))
        if p1.exists():
            self.assertEqual(p1.read_bytes(), vorher)              # versuchtes Buendel unveraendert
        self.assertTrue(any(x == b1["id"] for x, _ in self.sp._status_laden().items()) or p1.exists())

    def test_verschiedene_laeufe_oder_raeume_nicht_vermischt(self):
        m1 = {"market": "DE", "room_id": "7000000000000000001", "lauf": LAUF, "watch_complete": True}
        m2 = dict(m1, lauf="fedcba9876543210")
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(basis("DE"), likes_total=1)]},), meta=m1))
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(basis("DE"), viewers_now=2)]},), meta=m2))
        S.sende_offene(self.sp, lambda t: {"written": {k: len(v) for k, v in t.items()}})
        self.assertEqual(len(list(self.sp.offen.glob("*.json"))), 0)   # beide unabhaengig gesendet (kein Absturz)

    def test_watch_complete_konservativ(self):
        m = {"market": "DE", "room_id": "7000000000000000001", "lauf": LAUF}
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(basis("DE"), likes_total=1)]},), meta=dict(m, watch_complete=True)))
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(basis("DE"), viewers_now=2)]},), meta=dict(m, watch_complete=False)))
        srv = SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        # out51 P2 (Bauleitung 26.12.): das zusammengefuehrte Buendel traegt konservativ watch_complete=False und
        # wird deshalb zurueckgehalten statt gesendet (frueher: gesendet, dann watch_unvollstaendig)
        liegen = [b for _p, b in self.sp.offene()]
        self.assertEqual(len(liegen), 1)
        self.assertIs(liegen[0]["meta"]["watch_complete"], False)
        z, = liegen[0]["teile"][0]["metrics"]
        self.assertEqual((z.get("viewers_now"), z.get("likes_total")), (2, 1))   # Zusammenfuehrung erhalten
        self.assertEqual((erg["zurueckgehalten"], erg["offen"], erg["watch_unvollstaendig"], srv.aufrufe), (1, 1, 0, 0))
        self.assertFalse(S.import_ok(erg))


class R25Absturz(unittest.TestCase):
    """Punkt 5: Absturz zwischen Zusammenfuehren, Ablegen und Senden."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)
        zwei_buendel(self.sp, "DE")

    def tearDown(self):
        self.tmp.cleanup()

    def pruefen_danach(self):
        srv = SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertTrue(S.import_ok(erg), erg)
        z = srv.metrics[("DE", "7000000000000000001", "room_ws", T0)]
        self.assertEqual((z.get("viewers_now"), z.get("likes_total")), (7, 19))
        self.assertEqual(len(srv.events), 4)
        self.assertEqual(list(self.sp.offen.glob("*.json")), [])
        self.assertFalse((self.sp.ordner / S.ZF_JOURNAL).exists())

    def test_absturz_vor_neuem_buendel(self):
        echt = S._atomar_schreiben

        def schreiben(ziel, daten, *a, **kw):
            if Path(ziel).parent == self.sp.offen and Path(ziel).suffix == ".json":
                raise KeyboardInterrupt()                           # nach dem Journal, vor dem neuen Buendel
            return echt(ziel, daten, *a, **kw)
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben):
            with self.assertRaises(KeyboardInterrupt):
                S.sende_offene(self.sp, lambda t: self.fail("kein Versand"))
        self.assertTrue((self.sp.ordner / S.ZF_JOURNAL).exists())
        self.pruefen_danach()

    def test_absturz_nach_neuem_buendel_vor_loeschen(self):
        echt = Path.unlink
        z = {"n": 0}

        def loeschen(selbst, *a, **kw):
            if selbst.parent == self.sp.offen and selbst.suffix == ".json" and z["n"] == 0:
                z["n"] += 1
                raise KeyboardInterrupt()                           # neues Buendel liegt, alte noch da
            return echt(selbst, *a, **kw)
        with patch.object(Path, "unlink", loeschen):
            with self.assertRaises(KeyboardInterrupt):
                S.sende_offene(self.sp, lambda t: self.fail("kein Versand"))
        self.assertEqual(len(list(self.sp.offen.glob("*.json"))), 3)
        self.pruefen_danach()

    def test_absturz_nach_loeschen_eines_alten(self):
        echt = Path.unlink
        z = {"n": 0}

        def loeschen(selbst, *a, **kw):
            if selbst.parent == self.sp.offen and selbst.suffix == ".json":
                z["n"] += 1
                if z["n"] == 2:
                    raise KeyboardInterrupt()                       # ein altes geloescht, eines noch da
            return echt(selbst, *a, **kw)
        with patch.object(Path, "unlink", loeschen):
            with self.assertRaises(KeyboardInterrupt):
                S.sende_offene(self.sp, lambda t: self.fail("kein Versand"))
        self.pruefen_danach()

    def test_absturz_nach_ablegen_vor_senden(self):
        def senden(teil):
            raise KeyboardInterrupt()                               # Stand liegt, Netzaufruf bricht ab
        with self.assertRaises(KeyboardInterrupt):
            S.sende_offene(self.sp, senden)
        self.assertEqual(len(list(self.sp.offen.glob("*.json"))), 1)
        self.assertFalse((self.sp.ordner / S.ZF_JOURNAL).exists())

    def test_kaputtes_journal_stoppt(self):
        (self.sp.ordner / S.ZF_JOURNAL).write_text("{kaputt", encoding="ascii")
        erg = S.sende_offene(self.sp, lambda t: self.fail("kein Versand"))
        self.assertEqual(erg["fehler"], "ablage")
        self.assertFalse(S.import_ok(erg))


class R25Pausen(TA.Aufrufer):
    """Codex v24: nach einer Wiederholungspause alle Pruefungen erneut (PAUSE/Sperre in der Pause)."""

    def roh(self, **kw):
        args = dict(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                    versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def einmal_vorbehalt_wackeln(self, nach, welcher=1):
        """lexists(Vorbehalt) liefert beim welcher-ten Aufruf (ab nach()) genau einmal False; die Pause setzt PAUSE."""
        echt = os.path.lexists
        z = {"n": 0, "k": 0}
        ziel = os.path.normcase(str(self.halt_ordner / A.VORBEHALT_DATEI))

        def le(pfad):
            if nach() and z["n"] == 0 and os.path.normcase(os.fspath(pfad)) == ziel:
                z["k"] += 1
                if z["k"] == welcher:
                    z["n"] += 1
                    return False
            return echt(pfad)
        return le, z

    def test_pause_in_der_pause_vor_buendelteil(self):
        from test_euler_spool import teile
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(self.spool.enqueue(teile(n_ev=1, n_mt=0), meta={"watch_complete": True}))
        self.zuteilen([])
        p = {"an": False}
        srv = TA.Server()
        le, z = self.einmal_vorbehalt_wackeln(lambda: (self.kontroll / A.VERSANDMARKER).exists(), welcher=2)
        with patch("os.path.lexists", side_effect=le), \
                patch("euler_aufrufer.time.sleep", side_effect=lambda _s: p.update(an=True)):
            self.roh(senden=srv, pause_fn=lambda: p["an"])
        self.assertEqual(z["n"], 1)
        self.assertEqual((srv.ev, srv.mt), (set(), set()))

    def test_pause_in_der_pause_im_adapter_guard(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        p = {"an": False, "kont": False}
        ze = R15.AdapterNah(lambda: p.update(kont=True))
        le, z = self.einmal_vorbehalt_wackeln(lambda: p["kont"])
        with patch("os.path.lexists", side_effect=le), \
                patch("euler_aufrufer.time.sleep", side_effect=lambda _s: p.update(an=True)):
            self.roh(ze=ze, pause_fn=lambda: p["an"])
        self.assertEqual(z["n"], 1)
        self.assertEqual(ze.verbunden, 0)

    def test_neue_sperre_waehrend_ablage_retry_vor_health(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        flag = {"sperre": None}
        echt_ok = A._ablage_ok
        echt_s = S._atomar_schreiben
        z = {"marker": 0, "fehl": 0}

        class ZE(TA.FakeZE):
            def sperrgrund(s, d):
                return flag["sperre"]

        def schreiben(ziel, daten, *a, **kw):
            r = echt_s(ziel, daten, *a, **kw)
            if Path(ziel).name == A.VERSANDMARKER:
                z["marker"] += 1
            return r
        aufrufe = {"n": 0}

        def ablage(*a, **kw):
            if z["marker"] >= 2:
                aufrufe["n"] += 1
                if aufrufe["n"] in (2, 3):                        # abschliessende volle Pruefung + erster Versuch
                    z["fehl"] += 1                                # danach wackeln -> Wiederholungspause
                    return False
            return echt_ok(*a, **kw)
        with patch("euler_spool._atomar_schreiben", side_effect=schreiben), \
                patch("euler_aufrufer._ablage_ok", side_effect=ablage), \
                patch("euler_aufrufer.time.sleep", side_effect=lambda _s: flag.update(sperre="euler_halt")):
            self.roh(ze=ZE())
        self.assertEqual(z["fehl"], 2)
        self.assertNotIn("ok", [r["state"] for q in self.health for r in q["health"]])


if __name__ == "__main__":
    unittest.main()
