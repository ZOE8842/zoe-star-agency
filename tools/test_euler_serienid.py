"""SERIENID-1420 (Buero 24.12., ueber Oberchat): Serienkennung nur aus str oder int.

Vertrag: supporter_gifts nimmt group_id/message_id aus den TikTokLive-Protobuf-Objekten (Ganzzahl), Euler v3 liefert
sie in den Testdaten als Zeichenkette (groupId "555", msgId str); das tatsaechliche Euler-Format ist bisher nur aus
Testdaten bekannt (Schema offen, EULER.md). bool und float sind nie gueltige Kennungen. Bisher
wurden True, 1.0 und 1.9 per int() zur Serie 1; eine fehlerhafte Meldung konnte so die gueltige Serie 1 belegen,
die richtige Menge ging verloren. Jetzt: solche Meldungen zaehlen als "invalid", die richtige bleibt erhalten.
SERIENTEST-1615: Zeichenketten nur als ASCII-Dezimalzahl (optional "-", Leerraum aussen); "+1", "1_0" und
Vollbreiten-Ziffern ("１０") nimmt int() an, sie kollidierten mit Serie 1 bzw. 10 und zaehlen jetzt als "invalid".
Unveraendert: gueltige IDs, fuehrende Nullen, Gruppenwert 0 (Rueckfall auf msgId), Wiederholungslogik.
Nur kuenstliche Testdaten, kein Netz."""
import unittest

import zoe_euler as e
from test_zoe_euler import LIST, NOW, context, msg

FALSCH = (True, 1.0, 1.9)
MAERKTE = ("DE", "FR")


def geschenk(i, *, group=None, msg_id=None, menge=3, ohne_group=False):
    m = msg(i, repeatCount=menge)
    d = m["data"]
    if ohne_group:
        d.pop("groupId", None)
    elif group is not None:
        d["groupId"] = group
    if msg_id is not None:
        d["common"]["msgId"] = msg_id
    return m


def lesen(room, *messages):
    out = room.convert(dict(messages=list(messages)), LIST, NOW)
    return out["events"]


class Serienkennung(unittest.TestCase):
    def test_falscher_typ_belegt_serie_1_nicht(self):
        """Erst fehlerhafte Kennung mit Menge 1, dann gueltige Kennung 1 mit Menge 3: es bleibt die 3."""
        for market in MAERKTE:
            for wert in FALSCH:
                for feld in ("groupId", "msgId"):
                    with self.subTest(market=market, wert=wert, feld=feld):
                        r = context(market)
                        if feld == "groupId":
                            falsch, richtig = geschenk(1, group=wert, menge=1), geschenk(2, group="1", menge=3)
                        else:
                            falsch = geschenk(1, ohne_group=True, msg_id=wert, menge=1)
                            richtig = geschenk(2, ohne_group=True, msg_id="1", menge=3)
                        rows = lesen(r, falsch, richtig)
                        self.assertEqual([(x["event_id"].split(":")[2], x["gift_count"]) for x in rows], [("1", 3)])
                        self.assertEqual(r.stats["invalid"], 1)
                        self.assertEqual(rows[0]["market"], market)

    def test_zeichenketten_kollidieren_nicht(self):
        """SERIENTEST-1615: "+1", "1_0", "１０" (Vollbreite) belegen weder Serie 1 noch 10; die gueltige Meldung zaehlt."""
        for market in MAERKTE:
            for wert, ziel in (("+1", "1"), ("1_0", "10"), ("\uff11\uff10", "10")):
                for feld in ("groupId", "msgId"):
                    with self.subTest(market=market, wert=wert, feld=feld):
                        r = context(market)
                        if feld == "groupId":
                            falsch, richtig = geschenk(1, group=wert, menge=1), geschenk(2, group=ziel, menge=3)
                        else:
                            falsch = geschenk(1, ohne_group=True, msg_id=wert, menge=1)
                            richtig = geschenk(2, ohne_group=True, msg_id=ziel, menge=3)
                        rows = lesen(r, falsch, richtig)
                        self.assertEqual([(x["event_id"].split(":")[2], x["gift_count"]) for x in rows], [(ziel, 3)])
                        self.assertEqual(r.stats["invalid"], 1)

    def test_gruppe_false_oder_null_komma_null_blockiert_nicht(self):
        """groupId False/0.0 -> invalid; die spaetere gueltige Meldung mit Gruppe 0 und GLEICHER msgId zaehlt."""
        for market in MAERKTE:
            for wert in (False, 0.0, "+0"):          # SERIENBELEG-1631: "+0" zaehlt ebenfalls invalid
                with self.subTest(market=market, wert=wert):
                    r = context(market)
                    rows = lesen(r, geschenk(1, group=wert, msg_id="5", menge=1),
                                 geschenk(2, group=0, msg_id="5", menge=3))
                    self.assertEqual([(x["event_id"].split(":")[2], x["gift_count"]) for x in rows], [("5", 3)])
                    self.assertEqual(r.stats["invalid"], 1)

    def test_falscher_typ_allein_kein_ereignis(self):
        for market in MAERKTE:
            for wert in FALSCH:
                with self.subTest(market=market, wert=wert):
                    r = context(market)
                    self.assertEqual(lesen(r, geschenk(1, group=wert)), [])
                    self.assertEqual(r.stats["invalid"], 1)
                    r2 = context(market)
                    self.assertEqual(lesen(r2, geschenk(1, ohne_group=True, msg_id=wert)), [])
                    self.assertEqual(r2.stats["invalid"], 1)

    def test_gueltige_ids_unveraendert(self):
        """int und str wie bisher, fuehrende Nullen wie int(), Gruppenwert 0/"0"/None -> msgId."""
        for market in MAERKTE:
            faelle = ((geschenk(1, group=7), "7"), (geschenk(1, group="7"), "7"), (geschenk(1, group="007"), "7"),
                      (geschenk(5, group=0), "5"), (geschenk(5, group="0"), "5"), (geschenk(5, ohne_group=True), "5"),
                      (geschenk(1, ohne_group=True, msg_id=42), "42"), (geschenk(1, ohne_group=True, msg_id="042"), "42"),
                      (geschenk(1, group=None), "1"))
            for m, serie in faelle:
                with self.subTest(market=market, group=m["data"].get("groupId"), msg_id=m["data"]["common"]["msgId"]):
                    rows = lesen(context(market), m)
                    self.assertEqual([x["event_id"].split(":")[2] for x in rows], [serie])

    def test_serie_null_und_negativ_wie_bisher(self):
        for market in MAERKTE:
            for m in (geschenk(1, group="0", msg_id="0"), geschenk(1, group=-3), geschenk(1, ohne_group=True, msg_id="-2")):
                with self.subTest(market=market, group=m["data"].get("groupId")):
                    r = context(market)
                    self.assertEqual(lesen(r, m), [])
                    self.assertEqual(r.stats["no_event_id"], 1)

    def test_wiederholung_unveraendert(self):
        """Gleiche gueltige Serie zweimal: erstes Ereignis gilt, zweites ist duplicate (wie Tally.seen_ids)."""
        for market in MAERKTE:
            with self.subTest(market=market):
                r = context(market)
                rows = lesen(r, geschenk(1, group="1", menge=3), geschenk(2, group=1, menge=5))
                self.assertEqual([x["gift_count"] for x in rows], [3])
                self.assertEqual(r.stats["duplicate"], 1)

    def test_series_id_direkt(self):
        for wert in FALSCH + (1.5, [1], {"a": 1}):
            with self.subTest(wert=wert), self.assertRaises(ValueError):
                e.series_id(wert)
        for wert, n in ((None, 0), ("", 0), (0, 0), ("0", 0), (12, 12), ("012", 12), (" 7 ", 7)):
            with self.subTest(wert=wert):
                self.assertEqual(e.series_id(wert), n)
        with self.assertRaises(ValueError):
            e.series_id("abc")                       # wie bisher int("abc")
        # SERIENTEST-1615: nur ASCII-Ziffern; Rest wie bisher
        for wert in ("+1", "1_0", "\uff11\uff10", "\u0661", "1.0", "  ", "1 2", "--1"):
            with self.subTest(wert=wert), self.assertRaises(ValueError):
                e.series_id(wert)
        for wert, n in (("-5", -5), (" 007 ", 7), ("-0", 0), ("\t9\n", 9), ("9007199254740993", 9007199254740993)):
            with self.subTest(wert=wert):
                self.assertEqual(e.series_id(wert), n)


if __name__ == "__main__":
    unittest.main()
