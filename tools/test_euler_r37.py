"""Runde 37 (HOST-1619, Codex P0): host_id und host_sec_uid nur aus einem geprueften Raumbeleg der Zuteilung
(host_beleg: gleicher Markt, Raum, Creator, Sitzungsbeginn; host_sec_uid == creator_id) an open_room weiterreichen.
Fehlender/widerspruechlicher Beleg -> keine Hostzuordnung (unknown, kein Gast verworfen). Dazu P3-B (00):
ein einmal nicht erteilte Versandfreigabe gilt fuer den ganzen Lauf; P3-2 (Pruefer v36): ein spaeter fremder Halt
steht auch ohne Freigabe im Ergebnis. Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import json
import socket
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_zoe_euler as T  # noqa: E402

GAST_ID = "6900000000000000999"


def beleg(r, **aenderung):
    b = {"host_id": T.HOST_ID, "host_sec_uid": r["creator_id"], "market": r["market"], "room_id": r["room_id"],
         "creator_id": r["creator_id"], "started_at": r["started_at"]}
    b.update(aenderung)
    return b


def mit_beleg(r, **aenderung):
    return dict(r, host_beleg=beleg(r, **aenderung))


class GastZE(TA.FakeZE):
    """Ein Geschenk an eine eindeutig andere Empfaenger-ID (Gast) und ein Besuch."""

    def euler_einmal(self, room, handle, api_key, *, enqueue, **kw):
        self.aufrufe += 1
        frames = dict(messages=[T.msg(1, toUser=dict(secUid=T.SENDER, id=GAST_ID)), T.msg(2, "Member", action=1)])
        room.convert(frames, T.LIST, T.NOW, enqueue=enqueue)
        return {"zustand": "verbunden", "grund": None, "raumbeleg": True}


class R37Lesen(TA.Aufrufer):
    def lesen(self, zeilen):
        self.zuteilen(zeilen)
        return A.zuteilung_lesen(self.zut, T.NOW, max_raeume=None)

    def test_gueltiger_beleg_wird_uebernommen(self):
        r = TA.raum()
        (z,) = self.lesen([mit_beleg(r)])
        self.assertEqual((z["host_id"], z["host_sec_uid"]), (T.HOST_ID, T.HOST))
        self.assertNotIn("host_beleg", z)

    def test_ohne_oder_flacher_beleg_keine_kennungen(self):
        r = TA.raum()
        for zeile in (r, dict(r, host_id=T.HOST_ID, host_sec_uid=T.HOST)):
            (z,) = self.lesen([zeile])
            self.assertEqual((z["host_id"], z["host_sec_uid"]), (None, None))

    def test_widerspruch_oder_formfehler_keine_kennungen_ohne_zuteilungsfehler(self):
        r = TA.raum()
        falsch = [
            dict(market="FR"), dict(room_id="7000000000000000002"), dict(creator_id="C" * 24),
            dict(started_at=TA.E.iso(T.NOW - 20000)),
            dict(host_sec_uid="C" * 24), dict(host_sec_uid=None), dict(host_id="0"), dict(host_id=""),
            dict(host_id=int(T.HOST_ID)), dict(host_id="0" + T.HOST_ID[1:]), dict(host_id="1" * 21),
            dict(host_id="١٢٣"), dict(host_id=T.HOST_ID + "\n"), dict(host_id=None),
            dict(room_id=int(r["room_id"])), dict(zusatz="x"),
        ]
        zeilen = [mit_beleg(dict(r, room_id=str(7000000000000000100 + i)), **f) for i, f in enumerate(falsch)]
        zeilen += [dict(r, room_id=str(7000000000000000200 + i), host_beleg=x)
                   for i, x in enumerate((None, [], "x", 5, {}, {"host_id": T.HOST_ID}))]
        aus = self.lesen(zeilen)
        self.assertEqual(len(aus), len(zeilen))                     # kein Raum faellt weg, kein Fehler
        self.assertEqual({(z["host_id"], z["host_sec_uid"]) for z in aus}, {(None, None)})

    def test_fehlender_schluessel_im_beleg(self):
        r = TA.raum()
        for k in ("host_id", "host_sec_uid", "market", "room_id", "creator_id", "started_at"):
            b = beleg(r)
            del b[k]
            (z,) = self.lesen([dict(r, host_beleg=b)])
            self.assertEqual((z["host_id"], z["host_sec_uid"]), (None, None), k)


class R37Lauf(TA.Aufrufer):
    """Ueber lauf bis zum Import (Testserver), DE/FR, eigen/fremd, ohne Netz."""

    def ereignisse(self, zeile, ze=None):
        A._PROZESS_HALT = None
        self.zuteilen([zeile])
        s = TA.Server()
        with patch.object(socket.socket, "connect", side_effect=AssertionError("offline")) as sock:
            erg = self.lauf(ze or TA.FakeZE(), senden=s)
            sock.assert_not_called()
        return erg, [json.loads(x) for x in s.ev]

    def faelle(self):
        for m in ("DE", "FR"):
            for eigen in (True, False):
                yield m, eigen, TA.raum(market=m, eigen=eigen)

    def test_mit_beleg_geschenk_host(self):
        for m, eigen, r in self.faelle():
            with self.subTest(m=m, eigen=eigen):
                self.setUp()
                erg, rows = self.ereignisse(mit_beleg(r))
                self.assertEqual([x["recipient_role"] for x in rows if x["kind"] == "gift"], ["host"])
                self.assertEqual(sum(x["kind"] == "visit" for x in rows), 1)
                self.assertEqual([z["state"] for p in self.health for z in p["health"]], ["ok"])
                self.tearDown()

    def test_ohne_beleg_oder_flach_unknown(self):
        for m, eigen, r in self.faelle():
            for zeile in (r, dict(r, host_id=T.HOST_ID, host_sec_uid=T.HOST),
                          mit_beleg(r, started_at="2026-12-22T00:00:00Z"), mit_beleg(r, host_sec_uid="C" * 24)):
                with self.subTest(m=m, eigen=eigen, zeile=sorted(zeile)):
                    self.setUp()
                    erg, rows = self.ereignisse(zeile)
                    self.assertEqual([x["recipient_role"] for x in rows if x["kind"] == "gift"], ["unknown"])
                    self.tearDown()

    def test_gast_nur_mit_belegtem_host_verworfen(self):
        for m, eigen, r in self.faelle():
            with self.subTest(m=m, eigen=eigen):
                self.setUp()
                erg, rows = self.ereignisse(mit_beleg(r), GastZE())
                self.assertEqual([x["kind"] for x in rows], ["visit"])          # Gast-Geschenk verworfen
                self.tearDown()
                self.setUp()
                erg, rows = self.ereignisse(mit_beleg(r, market="FR" if m == "DE" else "DE"), GastZE())
                self.assertEqual([x["recipient_role"] for x in rows if x["kind"] == "gift"], ["unknown"])
                self.assertEqual(sum(x["kind"] == "visit" for x in rows), 1)
                self.tearDown()

    def test_open_room_erhaelt_nur_belegte_kennungen(self):
        gesehen = []
        echt = TA.FakeZE.EulerLauf.open_room

        def open_room(selbst, *a, **kw):
            gesehen.append((kw.get("host_id"), kw.get("host_sec_uid")))
            return echt(selbst, *a, **kw)
        r = TA.raum()
        with patch.object(TA.FakeZE.EulerLauf, "open_room", open_room):
            self.ereignisse(mit_beleg(r))
            self.setUp()
            self.ereignisse(dict(r, host_id=T.HOST_ID, host_sec_uid=T.HOST))
        self.assertEqual(gesehen, [(T.HOST_ID, T.HOST), (None, None)])


class R37Freigabe(TA.Aufrufer):
    def lauf_mit(self, frei, ze=None):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        z = {"senden": 0}

        def senden(teil):
            z["senden"] += 1
            return TA.Server()(teil)
        erg = A.lauf(aktiv=True, ze=ze or TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                     halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=senden,
                     health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                     watchlist=lambda: T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                     versand_freigabe=frei, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: T.NOW)
        return erg, z["senden"]

    def test_einmal_nicht_freigegeben_gilt_fuer_den_lauf(self):
        self.zuteilen([TA.raum()])
        antworten = iter([False])

        def frei():
            return next(antworten, True)                     # zuerst False, danach True
        erg, n = self.lauf_mit(frei)
        self.assertEqual((n, self.health), (0, []))

    def test_spaeter_fremder_halt_ohne_freigabe_im_ergebnis(self):
        self.zuteilen([TA.raum()])
        halt = self.halt_ordner

        class ZE(TA.FakeZE):
            def euler_einmal(s, room, handle, api_key, **kw):
                erg = super().euler_einmal(room, handle, api_key, **kw)
                (halt / A.HALT_DATEI).write_text("Mensch\n", encoding="ascii")
                return erg
        erg, n = self.lauf_mit(lambda: False, ZE())
        self.assertEqual((n, self.health), (0, []))
        self.assertTrue(erg["halt"])
        self.assertTrue(erg.get("halt_extern"))


if __name__ == "__main__":
    unittest.main()
