"""Toleranz fuer eine leicht nachgehende lokale Uhr in watch_index (Auftrag Oberchat 23.12.2026 22:14).

generated_at setzt der App-Server mit seiner eigenen Uhr. jetzt_lokal - generated_at = Antwortlaufzeit + Abweichung
der lokalen Uhr. Geht die lokale Uhr nach, wird der Wert negativ, obwohl die Watchlist frisch ist; bisher endete das
mit empty_watchlist und Halt. Neu: -WATCH_CLOCK_SKEW_MS <= jetzt - generated_at <= WATCH_MAX_AGE_MS (30 000 / 300 000).
Weiter in der Zukunft als 30 s bleibt abgelehnt, ebenso alles aelter als 5 Min. Nur kuenstliche Testdaten, kein Netz.
"""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, MagicMock

import zoe_euler as e
from test_zoe_euler import NOW, LIST, SENDER, msg, context


def snap(delta_ms):
    """Watchlist wie LIST, generated_at = NOW + delta_ms (positiv = in der Zukunft der lokalen Uhr).
    Aktivierung frueh genug (NOW - 400 s), damit sie fuer jedes geprueften Alter vor generated_at liegt."""
    item = dict(LIST["items"][0], activated_at=e.iso(NOW - 400000))
    return dict(LIST, generated_at=e.iso(NOW + delta_ms), items=[item])


class TestGrenzen(unittest.TestCase):
    def test_konstanten(self):
        self.assertEqual(e.WATCH_CLOCK_SKEW_MS, 30000)
        self.assertEqual(e.WATCH_MAX_AGE_MS, 300000)             # Obergrenze unveraendert

    def test_alter_grenzen(self):
        # Alter = NOW - generated_at
        for alter, ok in ((-30000, True), (-30001, False), (-1, True), (0, True),
                          (300000, True), (300001, False)):
            with self.subTest(alter=alter):
                refs, complete = e.watch_index(snap(-alter), NOW)
                self.assertIs(complete, ok)
                if ok:
                    self.assertIn(SENDER, refs)
                else:
                    self.assertEqual((refs, complete), ({}, False))

    def test_fehlender_oder_ungueltiger_zeitstempel(self):
        ohne = {k: v for k, v in LIST.items() if k != "generated_at"}
        for bad in (ohne, dict(LIST, generated_at=None), dict(LIST, generated_at=NOW),
                    dict(LIST, generated_at=str(NOW)), dict(LIST, generated_at="kein Datum"),
                    dict(LIST, generated_at=""), dict(LIST, generated_at=True),
                    dict(LIST, generated_at=e.iso(NOW).replace("+00:00", ""))):   # ohne Zeitzone
            with self.subTest(bad=bad.get("generated_at", "fehlt")):
                self.assertEqual(e.watch_index(bad, NOW), ({}, False))

    def test_aktivierung_nach_generated_at_bleibt_ungueltig(self):
        # unveraendert: activated_at > generated_at macht die Zeile ungueltig, auch innerhalb der Toleranz
        item = dict(LIST["items"][0], activated_at=e.iso(NOW + 20001))
        self.assertEqual(e.watch_index(dict(snap(20000), items=[item]), NOW), ({}, False))


class TestNachgehendeUhrImRaum(unittest.TestCase):
    def test_geschenk_vor_lokaler_aktivierungszeit_bleibt_unmarkiert(self):
        # Watchlist 20 s "in der Zukunft", Aktivierung 10 s nach lokaler Uhr: konservativ unmarkiert
        # (bestehende Regel now < activated in Room._read), kein negativer Wert gelangt weiter.
        item = dict(LIST["items"][0], activated_at=e.iso(NOW + 10000))
        watch = dict(snap(20000), items=[item])
        room = context()
        m = msg()
        m["data"]["common"]["createTime"] = str(NOW + 15000)
        rows = room.convert(dict(messages=[m]), watch, NOW)
        self.assertEqual(rows["events"], [])
        self.assertEqual(room.stats["unmarked"], 1)
        self.assertIs(rows["watch_complete"], True)

    def test_geschenk_innerhalb_toleranz_markiert(self):
        room = context()
        rows = room.convert(dict(messages=[msg()]), snap(25000), NOW)
        self.assertEqual(len(rows["events"]), 1)
        self.assertIs(rows["watch_complete"], True)


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
class TestHaltVorReserve(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.euler = Path(self.tmp.name) / "zoe_euler"
        self.euler.mkdir()
        e.VersuchsBuch(self.euler / "versuche.json").anlegen()

    def tearDown(self):
        self.tmp.cleanup()

    def test_probe_ablehnung_vor_reserve_once(self, clock, connect):
        reserve = MagicMock(return_value=True)
        with self.assertRaises(e.EulerNichtVersucht) as ctx:
            e.probe(context(), "test", "testschluessel", control_dir=str(self.euler),
                    approved=lambda *_: True, reserve_once=reserve, watchlist=lambda: snap(30001))
        self.assertEqual(str(ctx.exception), "empty_watchlist")
        reserve.assert_not_called()
        connect.assert_not_called()

    def test_euler_einmal_halt_ohne_versuch(self, clock, connect):
        out = e.euler_einmal(context(), "test", "testschluessel", control_dir=str(self.euler),
                             approved=lambda *_: True, watchlist=lambda: snap(30001),
                             kontingent=lambda: True, enqueue=lambda _: True)
        self.assertEqual(out["grund"], "empty_watchlist")
        self.assertTrue((self.euler / "GESPERRT.txt").exists())             # eigene Euler-Sperre
        self.assertTrue((self.euler / "versuche.json.halt").exists())       # Halt im Versuchsbuch
        buch = json.loads((self.euler / "versuche.json").read_text())
        self.assertEqual(buch["rooms"], [])                                 # kein Versuch reserviert
        self.assertIs(buch["pruefung_noetig"], True)                        # Halt bis zur Pruefung
        connect.assert_not_called()                                         # kein Euler-Kontakt
        self.assertNotIn("testschluessel", json.dumps(out))

    def test_euler_einmal_innerhalb_toleranz_verbindet(self, clock, connect):
        ws = MagicMock()
        ws.recv.side_effect = [json.dumps(dict(messages=[msg()])), _Geschlossen(1000)]
        connect.return_value.__enter__.return_value = ws
        out = e.euler_einmal(context(), "test", "testschluessel", control_dir=str(self.euler),
                             approved=lambda *_: True, watchlist=lambda: snap(30000),
                             kontingent=lambda: True, enqueue=lambda _: True)
        self.assertEqual(out["zustand"], "verbunden")
        self.assertEqual(connect.call_count, 1)
        self.assertFalse((self.euler / "GESPERRT.txt").exists())


from test_zoe_euler_0637 import Geschlossen as _Geschlossen  # noqa: E402


if __name__ == "__main__":
    unittest.main()
