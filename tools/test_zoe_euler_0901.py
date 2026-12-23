"""EULER-WERT-0901: Diamantwert und eigene Zustandsmeldung. Offline, kein Netz, keine Schluessel.

Wert: Codex meldet, Room._read schreibe immer diamonds=None. Das ist hier ABSICHT und als Vertrag getestet:
Eulers eigene Doku/Schema belegt nicht, ob gift.diamondCount Einzelpreis oder Summe ist und wie Combo-Serien
zaehlen (nur Drittquellen: tik.tools, TikTokLive-Doku "diamondCount x repeatCount"). Das laufende
supporter_gifts.py setzt per Auftrag 23.12. ebenfalls diamonds=None ("kein Hochrechnen"). Ohne Beleg am
echten Euler-Ereignis bleibt der Wert unbestaetigt und wird nicht angezeigt; keine Schaetzung, keine Gutschrift.
"""
import unittest

import zoe_euler as e
from test_zoe_euler import NOW, LIST, msg, context


class TestWert0901(unittest.TestCase):
    def test_diamanten_bleiben_unbestaetigt(self):
        # belegte Menge (3) und belegter Preis (10), Echtzeit: trotzdem KEIN Wert (Vertrag bis Beleg)
        for market in ("DE", "FR"):
            room = context(market, connected_at=e.iso(NOW - 5000))
            out = room.convert(dict(messages=[msg(1)]), LIST, NOW, realtime=True)
            gift = out["events"][0]
            self.assertEqual((gift["gift_count"], gift["diamonds"], gift["realtime"]), (3, None, True))

    def test_vertrag_wie_supporter_gifts(self):
        src = open(e.__file__, encoding="utf-8").read()
        self.assertIn("gift_count=count, gift_name=name, diamonds=None", src)


class TestHealth0901(unittest.TestCase):
    def test_abbildung(self):
        ok = e.health_row("DE", "verbunden", NOW, importiert=True, abdeckung=(2, 2))
        self.assertEqual((ok["service"], ok["market"], ok["state"], ok["last_error_kind"]), ("room_euler", "DE", "ok", None))
        self.assertEqual(ok["last_success_at"], e.iso(NOW))
        # Pruefer-2 P1: Verbindung ohne angenommenen Import ist KEIN ok
        ohne = e.health_row("DE", "verbunden", NOW)
        self.assertEqual((ohne["state"], ohne["last_error_kind"], ohne["last_success_at"]), ("degraded", "kein_import", None))
        ab = e.health_row("FR", "euler_abgelehnt", NOW, grund="handshake_403")
        self.assertEqual((ab["state"], ab["last_error_kind"], ab["last_success_at"]), ("blocked", "handshake_403", None))
        un = e.health_row("DE", "euler_ungeprueft", NOW, grund="ungueltig Grund!")   # unzulaessiger Grund -> Zustand
        self.assertEqual((un["state"], un["last_error_kind"]), ("degraded", "euler_ungeprueft"))
        # Pruefer-B P2: ein Raum von mehreren ist kein Markt-ok; ohne Abdeckungsangabe ebenfalls nicht
        for abd in ((1, 2), None, (0, 0), (True, True)):
            teil = e.health_row("DE", "verbunden", NOW, importiert=True, abdeckung=abd)
            self.assertEqual(teil["state"], "degraded", abd)
        self.assertEqual(e.health_row("DE", "verbunden", NOW, importiert=True, abdeckung=(1, 2))["last_error_kind"], "teilabdeckung")
        lok = e.health_row("DE", "lokale_startsperre", NOW, sperre="lokal")          # Pruefer-2 P3: meldet "aus"
        self.assertEqual((lok["state"], lok["last_error_kind"]), ("degraded", "lokale_startsperre"))
        for bad in (("XX", "verbunden"), ("DE", "irgendwas")):
            with self.assertRaises(ValueError):
                e.health_row(*bad, NOW)


if __name__ == "__main__":
    unittest.main()
