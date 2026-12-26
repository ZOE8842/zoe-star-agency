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
        # VERTRAG-0100 (00, Vertragstest auf bd7fe4d): dazu -1 s; 0, -1 ms, -30 s, knapp darueber, obere Grenze
        for alter, ok in ((-30000, True), (-30001, False), (-1000, True), (-1, True), (0, True),
                          (300000, True), (300001, False)):
            for zulu in (False, True):                                   # R2 (Pruefer P3): Server liefert "...Z"
                with self.subTest(alter=alter, zulu=zulu):
                    s = snap(-alter)
                    if zulu:
                        s = dict(s, generated_at=s["generated_at"].replace("+00:00", "Z"))
                        self.assertTrue(s["generated_at"].endswith("Z"))
                    refs, complete = e.watch_index(s, NOW)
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
        # R2 (Codex/Pruefer P3): je abgelehnter Grenze und ungueltigem Wert ein frischer Kontrollordner
        faelle = (("zukunft_30001", snap(30001)), ("alter_300001", snap(-300001)),
                  ("kein_datum", dict(LIST, generated_at="kein Datum")),
                  ("fehlt", {k: v for k, v in LIST.items() if k != "generated_at"}))
        for name, wl in faelle:
            with self.subTest(fall=name):
                ordner = Path(self.tmp.name) / name
                ordner.mkdir()
                e.VersuchsBuch(ordner / "versuche.json").anlegen()
                kontingent = MagicMock(return_value=True)
                out = e.euler_einmal(context(), "test", "testschluessel", control_dir=str(ordner),
                                     approved=lambda *_: True, watchlist=lambda wl=wl: wl,
                                     kontingent=kontingent, enqueue=lambda _: True)
                self.assertEqual(out["grund"], "empty_watchlist")
                self.assertTrue((ordner / "GESPERRT.txt").exists())             # eigene Euler-Sperre
                self.assertTrue((ordner / "versuche.json.halt").exists())       # Halt im Versuchsbuch
                buch = json.loads((ordner / "versuche.json").read_text())
                self.assertEqual(buch["rooms"], [])                             # kein Versuch reserviert
                self.assertIs(buch["pruefung_noetig"], True)                    # Halt bis zur Pruefung
                # bestehende Reihenfolge, unveraendert: kontingent() laeuft VOR der Watchlist-Pruefung
                kontingent.assert_called_once()
                self.assertNotIn("testschluessel", json.dumps(out))
        connect.assert_not_called()                                             # kein Euler-WebSocket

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


    def test_probe_zeitfortschritt_im_leseloop(self, clock, connect):
        # R2 (Pruefer P3): Start bei Alter -30 000, Frames 30 s und 60 s spaeter: Liste bleibt gueltig
        t = [NOW]                                                        # lokale Uhr in ms
        schritte = iter([(30000, json.dumps(dict(messages=[msg(1)]))),
                         (60000, json.dumps(dict(messages=[msg(2)]))),
                         (60000, _Geschlossen(1000))])
        def recv(**_):
            versatz, wert = next(schritte)
            t[0] = NOW + versatz                                         # Frame kommt 30 s bzw. 60 s nach Start
            if isinstance(wert, BaseException):
                raise wert
            return wert
        ws = MagicMock()
        ws.recv.side_effect = recv
        connect.return_value.__enter__.return_value = ws
        room = context()
        with patch("zoe_euler.time.time_ns", side_effect=lambda: t[0] * 1000000):
            e.probe(room, "test", "testschluessel", control_dir=str(self.euler), approved=lambda *_: True,
                    reserve_once=MagicMock(return_value=True), watchlist=lambda: snap(30000))
        self.assertIs(room.watch_complete_lauf, True)
        self.assertEqual(room.stats["raumbeleg"], 2)                     # R3: genau beide Frames verarbeitet
        self.assertEqual(room.stats["unmarked"], 0)
        self.assertEqual(len({k for _, k in room.seen}), 2)               # beide Geschenke markiert und gemerkt

    def test_probe_ablauf_waehrend_des_lesens_je_markt(self, clock, connect):
        # R3 (Codex/Pruefer P3, Befund WATCHLIST-2220 im echten Empfangspfad): Liste beim Start 250 s alt, EIN Abruf.
        # Frame bei +40 s (Alter 290 000): markiert. Frame bei +55 s (Alter 305 000): unmarkiert, Lauf unvollstaendig.
        # Wuerde probe die Startzeit statt der laufenden Uhr nutzen, waere auch der zweite Frame markiert.
        for market in ("DE", "FR"):
            with self.subTest(market=market):
                ordner = Path(self.tmp.name) / ("ablauf_" + market)
                ordner.mkdir()
                t = [NOW]
                schritte = iter([(40000, json.dumps(eintritt_und_geschenk(P1, NOW + 40000, 10))),
                                 (55000, json.dumps(eintritt_und_geschenk(P2, NOW + 55000, 20))),
                                 (55000, _Geschlossen(1000))])
                def recv(**_):
                    versatz, wert = next(schritte)
                    t[0] = NOW + versatz
                    if isinstance(wert, BaseException):
                        raise wert
                    return wert
                ws = MagicMock()
                ws.recv.side_effect = recv
                connect.return_value.__enter__.return_value = ws
                room = context(market=market)
                abruf = MagicMock(return_value=liste(NOW - 250000))
                with patch("zoe_euler.time.time_ns", side_effect=lambda: t[0] * 1000000):
                    e.probe(room, "test", "testschluessel", control_dir=str(ordner), approved=lambda *_: True,
                            reserve_once=MagicMock(return_value=True), watchlist=abruf)
                abruf.assert_called_once()                                   # keine neue Liste im Lauf
                self.assertEqual(room.stats["raumbeleg"], 4)
                self.assertEqual(room.stats["unmarked"], 2)                  # Eintritt und Geschenk nach Ablauf
                self.assertEqual(room.stats["watch_incomplete"], 1)
                self.assertEqual({m for m, _ in room.seen}, {market, "*"})    # seen fuehrt Markt und "*"
                self.assertEqual(len({k for _, k in room.seen}), 2)          # nur Eintritt und Geschenk vor Ablauf
                self.assertIs(room.watch_complete_lauf, False)


# Befund WATCHLIST-2220 (Codex, Oberchat 23.12.): die Liste wird je Raumversuch (probe) EINMAL geholt und gilt hoechstens
# 300 000 ms nach generated_at. Laeuft sie waehrend des Lesens ab, bleiben Ereignisse unmarkiert und der Lauf bleibt
# unvollstaendig, auch wenn danach eine neue Liste kommt. Je DE und FR, drei markierte Testpersonen, Eintritt und
# Geschenk im selben Raum. Keine Verlaengerung der Gueltigkeit.
P1, P2, P3 = "C" * 24, "D" * 24, "E" * 24


def liste(generated_ms):
    items = [dict(id=31 + i, supporter_id=s, activated_at=e.iso(NOW - 400000)) for i, s in enumerate((P1, P2, P3))]
    return dict(generated_at=e.iso(generated_ms), count=3, items=items)


def eintritt_und_geschenk(person, at, start_id):
    besuch = msg(start_id, "Member", action=1)
    geschenk = msg(start_id + 1)
    for m in (besuch, geschenk):
        m["data"]["user"]["secUid"] = person
        m["data"]["common"]["createTime"] = str(at)
    return dict(messages=[besuch, geschenk])


class TestAblaufWaehrendDesLesens(unittest.TestCase):
    def lauf(self, market):
        room = context(market=market)
        g = NOW - 300000                                               # Liste 1: genau 300 000 ms alt bei NOW
        alt = liste(g)
        r1 = room.convert(eintritt_und_geschenk(P1, NOW, 10), alt, NOW)                 # Alter 300 000
        r2 = room.convert(eintritt_und_geschenk(P2, NOW + 1, 20), alt, NOW + 1)         # Alter 300 001
        lauf_nach_ablauf = room.watch_complete_lauf
        neu = liste(g + 301000)                                        # neue Liste bei 301 000 ms
        r3 = room.convert(eintritt_und_geschenk(P3, NOW + 1000, 30), neu, NOW + 1000)
        return room, r1, r2, lauf_nach_ablauf, r3

    def test_de_und_fr(self):
        for market in ("DE", "FR"):
            with self.subTest(market=market):
                room, r1, r2, lauf_nach_ablauf, r3 = self.lauf(market)
                self.assertEqual(sorted(x["kind"] for x in r1["events"]), ["gift", "visit"])    # 300 000: gilt
                self.assertIs(r1["watch_complete"], True)
                self.assertEqual(r2["events"], [])                                           # 300 001: verworfen
                self.assertEqual(room.stats["unmarked"], 2)          # R3: genau diese zwei, wegen Ablauf
                self.assertEqual(room.stats["watch_incomplete"], 1)
                self.assertIs(r2["watch_complete"], False)
                self.assertIs(lauf_nach_ablauf, False)
                self.assertEqual(sorted(x["kind"] for x in r3["events"]), ["gift", "visit"])    # neue Liste gilt
                self.assertIs(r3["watch_complete"], True)
                self.assertIs(room.watch_complete_lauf, False)       # Lauf bleibt unvollstaendig (nicht geheilt)
                self.assertTrue(all(x["market"] == market for x in r1["events"] + r3["events"]))
                self.assertEqual({x["supporter_ref"] for x in r1["events"]}, {"wl:31"})
                self.assertEqual({x["supporter_ref"] for x in r3["events"]}, {"wl:33"})

    def test_mit_uhr_toleranz_keine_verlaengerung_ueber_300000(self):
        # Liste 30 s "in der Zukunft" der lokalen Uhr: gilt bis Alter 300 000, nicht laenger
        room = context()
        zukunft = liste(NOW + 30000)
        r1 = room.convert(eintritt_und_geschenk(P1, NOW + 330000, 10), zukunft, NOW + 330000)
        r2 = room.convert(eintritt_und_geschenk(P2, NOW + 330001, 20), zukunft, NOW + 330001)
        self.assertEqual(len(r1["events"]), 2)
        self.assertEqual(r2["events"], [])
        self.assertEqual((room.stats["unmarked"], room.stats["watch_incomplete"]), (2, 1))
        self.assertIs(room.watch_complete_lauf, False)


from test_zoe_euler_0637 import Geschlossen as _Geschlossen  # noqa: E402


if __name__ == "__main__":
    unittest.main()
