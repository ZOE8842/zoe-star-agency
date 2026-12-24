"""SERIENID-1420 (Buero 24.12., ueber Oberchat): Serienkennung nur aus str oder int.

Vertrag: supporter_gifts nimmt group_id/message_id aus den TikTokLive-Protobuf-Objekten (Ganzzahl), Euler v3 liefert
sie in JSON als Zeichenkette (Tests: groupId "555", msgId str). bool und float sind nie gueltige Kennungen. Bisher
wurden True, 1.0 und 1.9 per int() zur Serie 1; eine fehlerhafte Meldung konnte so die gueltige Serie 1 belegen,
die richtige Menge ging verloren. Jetzt: solche Meldungen zaehlen als "invalid", die richtige bleibt erhalten.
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


if __name__ == "__main__":
    unittest.main()
