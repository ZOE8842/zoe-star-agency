"""EULER-ONLY-0540 (Codex-Entscheidung 23.12.2026): P1 Empfaenger-Widerspruch, Punkte 8 bis 11 und
Laufrahmen nur fuer Euler. Offline, kein Netz, keine Schluessel. Aufruf: python -m pytest -q test_zoe_euler_0540.py"""
import unittest

import zoe_euler as e
from test_zoe_euler import NOW, ROOM, HOST, HOST_ID, SENDER, LIST, msg, context, sample


def one(*messages, room=None, realtime=False, snapshot=LIST, now=NOW):
    return (room or context()).convert(dict(messages=list(messages)), snapshot, now, realtime=realtime)["events"]


class TestP1Widerspruch(unittest.TestCase):
    def test_id_passt_sec_widerspricht_kein_host(self):
        for market in ("DE", "FR"):
            r = context(market)
            rows = one(msg(toUser={"id": HOST_ID, "secUid": "C" * 24}), room=r)
            self.assertEqual([x["recipient_role"] for x in rows], ["unknown"], market)
            self.assertEqual(r.stats["recipient_conflict"], 1, market)
            # gleiche sec_uid -> weiter host; ohne sec_uid -> wie supporter_gifts host
            self.assertEqual([x["recipient_role"] for x in one(msg(2, toUser={"id": HOST_ID, "secUid": HOST}),
                                                               room=context(market))], ["host"])
            self.assertEqual([x["recipient_role"] for x in one(msg(3, toUser={"id": HOST_ID}),
                                                               room=context(market))], ["host"])
            # ungueltige sec_uid (kein Format) widerspricht nicht
            self.assertEqual([x["recipient_role"] for x in one(msg(4, toUser={"id": HOST_ID, "secUid": "x"}),
                                                               room=context(market))], ["host"])


class TestPunkt8Zeit(unittest.TestCase):
    def test_kein_zeitbeleg_keine_ersatzzeit(self):
        for raw in (None, "", "0", "123", "abc"):
            m = msg()
            if raw is None:
                del m["data"]["common"]["createTime"]
            else:
                m["data"]["common"]["createTime"] = raw
            r = context()
            self.assertEqual(one(m, room=r), [], raw)
            self.assertEqual(r.stats["no_source_time"] + r.stats["invalid"], 1, raw)

    def test_vor_beginn_und_vor_aktivierung(self):
        vor_beginn = msg()
        vor_beginn["data"]["common"]["createTime"] = str(NOW - 20000)  # Sitzung ab NOW-10000
        self.assertEqual(one(vor_beginn), [])
        vor_aktiv = msg()
        vor_aktiv["data"]["common"]["createTime"] = str(NOW - 6000)    # Watchlist ab NOW-5000
        self.assertEqual(one(vor_aktiv), [])
        # Ankunft vor Aktivierung (Uhr des Dienstes) -> ebenfalls nicht
        self.assertEqual(one(msg(), now=NOW - 5001, snapshot=dict(LIST, generated_at=e.iso(NOW - 5001))), [])


class TestPunkt9Echtzeit(unittest.TestCase):
    def test_beide_grenzen(self):
        verbunden = e.iso(NOW - 3000)
        r = lambda: context(connected_at=verbunden)
        self.assertTrue(one(msg(), room=r(), realtime=True)[0]["realtime"])
        # aelter als 60 s -> nicht Echtzeit
        alt = msg()
        alt["data"]["common"]["createTime"] = str(NOW - 2000)
        self.assertTrue(one(alt, room=r(), realtime=True, now=NOW + 58000)[0]["realtime"])
        self.assertFalse(one(alt, room=r(), realtime=True, now=NOW + 58001)[0]["realtime"])
        # vor Verbindungsbeginn minus 5 s -> nicht Echtzeit (keine rueckwirkenden Alarme)
        frueh = msg()
        frueh["data"]["common"]["createTime"] = str(NOW - 4000)
        self.assertFalse(one(frueh, room=context(connected_at=e.iso(NOW + 2000)), realtime=True)[0]["realtime"])
        self.assertTrue(one(frueh, room=context(connected_at=e.iso(NOW + 1000)), realtime=True)[0]["realtime"])
        # ohne Verbindungsbeginn oder ohne realtime-Schalter -> nie Echtzeit
        self.assertFalse(one(msg(), room=context(), realtime=True)[0]["realtime"])
        self.assertFalse(one(msg(), room=r(), realtime=False)[0]["realtime"])


class TestPunkt10Watchlist(unittest.TestCase):
    def item(self, i, sec, act=NOW - 5000, **extra):
        return dict(id=i, supporter_id=sec, activated_at=e.iso(act), **extra)

    def snap(self, items):
        return dict(generated_at=e.iso(NOW), count=len(items), items=items)

    def test_ungueltige_zeile_auslassen(self):
        items = [self.item(19, SENDER), self.item(20, "kurz"), self.item(21, "b" * 24),  # kein Grossbuchstabe
                 self.item(22, "D" * 24, active=False), {"id": 23}]
        refs, complete = e.watch_index(self.snap(items), NOW)
        self.assertEqual(refs, {SENDER: ("19", NOW - 5000)})
        self.assertFalse(complete)
        rows = one(msg(), snapshot=self.snap(items))
        self.assertEqual([x["supporter_ref"] for x in rows], ["wl:19"])

    def test_widerspruechliche_identitaeten(self):
        # eine sec_uid mit zwei IDs -> raus
        refs, complete = e.watch_index(self.snap([self.item(19, SENDER), self.item(20, SENDER)]), NOW)
        self.assertEqual((refs, complete), ({}, False))
        # eine ID mit zwei sec_uid -> beide raus
        refs, complete = e.watch_index(self.snap([self.item(19, SENDER), self.item(19, "E" * 24)]), NOW)
        self.assertEqual((refs, complete), ({}, False))
        self.assertEqual(one(msg(), snapshot=self.snap([self.item(19, SENDER), self.item(19, "E" * 24)])), [])

    def test_alter_und_gesamtantwort(self):
        self.assertEqual(e.watch_index(dict(LIST, generated_at=e.iso(NOW - 300001)), NOW), ({}, False))
        self.assertEqual(e.watch_index(dict(LIST, count=2), NOW), ({}, False))
        self.assertEqual(e.watch_index({"items": []}, NOW), ({}, False))
        self.assertEqual(e.watch_index(LIST, NOW)[1], True)


class TestPunkt11HostId(unittest.TestCase):
    def test_fehlende_host_id_unknown(self):
        for hid in (None, "", "0"):
            r = context(host_id=hid)
            self.assertEqual([x["recipient_role"] for x in one(msg(), room=r)], ["unknown"], hid)
            self.assertEqual(r.stats["host_unclear"], 1, hid)
        with self.assertRaises(ValueError):
            context(host_id="abc")       # ungueltige (nicht fehlende) ID bleibt unzulaessig
        with self.assertRaises(ValueError):
            e.Room("DE", ROOM, "kurz", e.iso(NOW - 10000))  # Raumzulassung bleibt streng


class TestLaufrahmen(unittest.TestCase):
    def test_eine_menge_ein_leser_nur_euler(self):
        lauf = e.EulerLauf()
        a = lauf.open_room("DE", ROOM, HOST, e.iso(NOW - 10000), host_id=HOST_ID, host_sec_uid=HOST)
        self.assertIs(a.seen, lauf.seen)
        with self.assertRaises(PermissionError):
            lauf.open_room("DE", ROOM, HOST, e.iso(NOW - 10000))                  # zweiter Leser
        with self.assertRaises(PermissionError):
            lauf.open_room("FR", ROOM, HOST, e.iso(NOW - 10000), source="tiktoklive")  # kein Rueckfall
        self.assertEqual(len(lauf.convert("DE", ROOM, dict(messages=[msg(1, groupId="5")]), LIST, NOW)["events"]), 1)
        # Raum geschlossen und neu geoeffnet (neue Instanz): Duplikatschutz gilt weiter fuer den Lauf
        self.assertTrue(lauf.close_room("DE", ROOM))
        lauf.open_room("DE", ROOM, HOST, e.iso(NOW - 10000), host_id=HOST_ID, host_sec_uid=HOST)
        self.assertEqual(lauf.convert("DE", ROOM, dict(messages=[msg(2, groupId="5")]), LIST, NOW)["events"], [])
        with self.assertRaises(PermissionError):
            lauf.convert("FR", ROOM, dict(messages=[]), LIST, NOW)                  # nicht geoeffnet
        # Codex-P2: dieselbe Raum-ID unter anderem Markt ist ebenfalls ein zweiter Leser
        with self.assertRaises(PermissionError):
            lauf.open_room("FR", ROOM, HOST, e.iso(NOW - 10000))
        self.assertEqual(lauf.stats["paralleler_leser"], 2)
        self.assertEqual(lauf.stats["fremde_quelle"], 1)

    def test_kommazahl_ist_unbelegt(self):
        # Codex-P2: 1.9 darf keine belegte 1 werden
        for i, raw in enumerate((1.9, 2.0, "1.5", "1e3", float("nan"))):
            m = msg(30 + i)
            m["data"]["repeatCount"] = raw
            self.assertEqual(one(m), [], raw)  # EULER-0608: unbelegt -> kein Datensatz
        m = msg(40)
        m["data"]["repeatCount"] = " 12 "
        self.assertEqual(one(m)[0]["gift_count"], 12)


if __name__ == "__main__":
    unittest.main()


class TestPrueferBefunde(unittest.TestCase):
    def snap(self, items):
        return dict(generated_at=e.iso(NOW), count=len(items), items=items)

    def test_widerspruch_ueber_ungueltige_zeile(self):
        # Pruefer-P2 1: id 19 mit gueltiger SENDER-Zeile und einer zweiten, sonst ungueltigen Zeile anderer sec_uid
        for bad in (dict(id=19, supporter_id="F" * 24, activated_at="kaputt"),
                    dict(id=19, supporter_id="f" * 24, activated_at=e.iso(NOW - 5000))):
            items = [dict(id=19, supporter_id=SENDER, activated_at=e.iso(NOW - 5000)), bad]
            self.assertEqual(e.watch_index(self.snap(items), NOW), ({}, False))
            self.assertEqual(one(msg(), snapshot=self.snap(items)), [])
        # gleiche sec_uid mit zweiter ID in ungueltiger Zeile
        items = [dict(id=19, supporter_id=SENDER, activated_at=e.iso(NOW - 5000)),
                 dict(id=20, supporter_id=SENDER, activated_at="kaputt")]
        self.assertEqual(e.watch_index(self.snap(items), NOW), ({}, False))

    def test_marktwechsel_im_lauf(self):
        # Pruefer-P2 2: Raum schliessen und unter anderem Markt neu oeffnen -> abgewiesen, kein Doppel
        lauf = e.EulerLauf()
        lauf.open_room("DE", ROOM, HOST, e.iso(NOW - 10000), host_id=HOST_ID, host_sec_uid=HOST)
        self.assertEqual(len(lauf.convert("DE", ROOM, dict(messages=[msg(1, groupId="3")]), LIST, NOW)["events"]), 1)
        lauf.close_room("DE", ROOM)
        with self.assertRaises(PermissionError):
            lauf.open_room("FR", ROOM, HOST, e.iso(NOW - 10000))
        self.assertEqual(lauf.stats["marktwechsel"], 1)
        # auch ohne Laufrahmen: gemeinsame Menge verhindert das Doppel ueber Maerkte
        seen = set()
        self.assertEqual(len(one(msg(1, groupId="3"), room=context("DE", seen=seen))), 1)
        self.assertEqual(one(msg(2, groupId="3"), room=context("FR", seen=seen)), [])

    def test_ohne_geschenkobjekt_nichts(self):
        # Pruefer-P3 3: fehlendes gift-Objekt -> kein Ereignis (sonst Menge zu niedrig / Alarm zu frueh)
        for g in (None, "x"):
            m = msg(gift=g) if g is not None else msg()
            if g is None:
                del m["data"]["gift"]
            r = context()
            self.assertEqual(one(m, room=r), [])
            self.assertEqual(r.stats["no_gift"], 1)
        # repeatEnd "1" beendet die Serie wie 1
        self.assertEqual(len(one(msg(5, repeatEnd="1", gift=dict(name="Rose", type=1)))), 1)


class TestEuler0553Laenge(unittest.TestCase):
    def test_event_id_hoechstens_200_zeichen(self):
        # 19-stellige Raum-ID, wl_19: 172 Ziffern -> 200 Zeichen zulaessig, 173 -> 201 Zeichen verworfen
        for market in ("DE", "FR"):
            r = context(market)
            ok = one(msg(1, groupId="1" * 172), room=r)
            self.assertEqual([len(x["event_id"]) for x in ok], [200], market)
            r = context(market)
            self.assertEqual(one(msg(2, groupId="1" * 173), room=r), [], market)
            self.assertEqual(r.stats["event_id_invalid"], 1, market)
            self.assertEqual(r.seen, set(), market)                       # nicht als gesehen gemerkt
            # fuehrende Nullen zaehlen nach der Normalisierung nicht: 50 Nullen + 172 Ziffern -> 200 Zeichen
            r = context(market)
            self.assertEqual([len(x["event_id"]) for x in one(msg(3, groupId="0" * 50 + "1" * 172), room=r)], [200])
            r = context(market)
            self.assertEqual(one(msg(4, groupId="0" * 50 + "1" * 173), room=r), [])
            # kein Ausweichen auf msgId bei zu langer Gruppe
            self.assertEqual(r.stats["event_id_invalid"], 1)


class TestEuler0608Menge(unittest.TestCase):
    def test_codex_minimaltest(self):
        for market in ("DE", "FR"):
            for bad in (0, "x", None):
                room = context(market)

                def emit(n):
                    m = msg(repeatCount=n)
                    if n is None:
                        del m["data"]["repeatCount"]
                    return room.convert(dict(messages=[m]), LIST, NOW)["events"]
                self.assertFalse(emit(bad))
                self.assertEqual([r["gift_count"] for r in emit(3)], [3])
                self.assertFalse(emit(3))
                self.assertEqual(room.stats["count_unbelegt"], 1)

    def test_beide_reihenfolgen_ein_und_zwei_buendel(self):
        for market in ("DE", "FR"):
            # unbelegt dann gueltig im selben Buendel -> genau ein Datensatz mit 3
            rows = one(msg(1, groupId="8", repeatCount=0), msg(2, groupId="8", repeatCount=3), room=context(market))
            self.assertEqual([x["gift_count"] for x in rows], [3], market)
            # gueltig dann unbelegt im selben Buendel -> genau ein Datensatz mit 3
            rows = one(msg(1, groupId="8", repeatCount=3), msg(2, groupId="8", repeatCount="x"), room=context(market))
            self.assertEqual([x["gift_count"] for x in rows], [3], market)
            # getrennte Buendel, beide Reihenfolgen
            r = context(market)
            self.assertEqual(one(msg(1, groupId="9", repeatCount=0), room=r), [])
            self.assertEqual([x["gift_count"] for x in one(msg(2, groupId="9", repeatCount=3), room=r)], [3])
            self.assertEqual(one(msg(3, groupId="9", repeatCount=3), room=r), [])
            r = context(market)
            self.assertEqual([x["gift_count"] for x in one(msg(1, groupId="10", repeatCount=3), room=r)], [3])
            self.assertEqual(one(msg(2, groupId="10", repeatCount=0), room=r), [])
            # unbelegt merkt die ID nicht
            r = context(market)
            one(msg(1, groupId="11", repeatCount=None), room=r)
            self.assertEqual(r.seen, set())
