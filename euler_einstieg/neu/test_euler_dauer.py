"""Tests ENTWURF Euler-Dauerbetrieb, Teil 1 (Sitzungen, Aufbaubuch, Schliesscodes, Doppel-Erkennung, Raumpruefung).
Nur Temp-Ordner, kuenstliche Testdaten, Netz gesperrt. Aufruf: python -B test_euler_dauer.py"""
import json
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
TOOLS = HIER.parent / "tools" if (HIER.parent / "tools").is_dir() else HIER.parent.parent / "tools"
sys.dont_write_bytecode = True
sys.path[:0] = [str(HIER), str(TOOLS)]
import zoe_euler as E  # noqa: E402
import test_zoe_euler as T  # noqa: E402
import euler_dauer as DA  # noqa: E402

NETZ = patch.object(socket.socket, "connect", side_effect=AssertionError("Netz gesperrt"))
NETZ.start()
J, M = 1_800_000_000_000, 10 ** 12                     # feste Zeiten: UTC und Laufzeituhr


class Basis(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.o = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()


class Aufbaubuch(Basis):
    def buch(self):
        return DA.AufbauBuch(self.o / "aufbau_buch.json")

    def test_abstand_15_s(self):
        b = self.buch()
        self.assertTrue(b.buchen(J, M))
        self.assertFalse(b.frei(J + 14_999, M + 14_999))
        self.assertFalse(b.buchen(J + 14_999, M + 14_999))
        self.assertTrue(b.buchen(J + 15_000, M + 15_000))

    def test_120_je_stunde(self):
        b = self.buch()
        t = 0
        for _ in range(120):
            self.assertTrue(b.buchen(J + t, M + t))
            t += 15_000
        self.assertEqual(t, 1_800_000)                 # 120 x 15 s = 30 Min.
        self.assertFalse(b.frei(J + t, M + t))         # die 121. in der gleitenden Stunde nicht
        spaeter = 3_600_000                            # der erste Eintrag ist nach 1 h verfallen
        self.assertTrue(b.frei(J + spaeter, M + spaeter))

    def test_1000_je_tag(self):
        b = self.buch()
        eintraege = [[J - 4_000_000 - i * 60_000, M - 4_000_000 - i * 60_000] for i in range(1_000)]
        (self.o / "aufbau_buch.json").write_text(json.dumps(eintraege), encoding="ascii")
        self.assertFalse(b.frei(J, M))                 # 1.000 in 24 h, alle aelter als 1 h
        (self.o / "aufbau_buch.json").write_text(json.dumps(eintraege[:999]), encoding="ascii")
        self.assertTrue(b.frei(J, M))

    def test_fail_closed(self):
        b = self.buch()
        self.assertTrue(b.buchen(J, M))
        self.assertFalse(b.frei(J - 1, M + 60_000))    # Uhr zurueckgestellt
        self.assertFalse(b.frei(J + 60_000, M - 1))    # Laufzeituhr neu (Neustart): konservativ
        for kaputt in ("{", "{}", "[[1]]", '[["a", 1]]', "[[-1, 2]]"):
            (self.o / "aufbau_buch.json").write_text(kaputt, encoding="ascii")
            self.assertFalse(b.frei(J + 60_000, M + 60_000), kaputt)
            self.assertFalse(b.buchen(J + 60_000, M + 60_000), kaputt)


class Sitzungen(Basis):
    def buch(self):
        return DA.SitzungsBuch(self.o / "sitzungen.json")

    def test_eine_sitzung_je_raum_auch_ueber_quellen_und_maerkte(self):
        b = self.buch()
        self.assertTrue(b.anlegen(T.ROOM, "DE", "webhook", J))
        self.assertFalse(b.anlegen(T.ROOM, "DE", "feed", J + 1))      # Feed-Abgleich findet denselben Raum
        self.assertFalse(b.anlegen(T.ROOM, "FR", "webhook", J + 2))   # room_id ueber alle Maerkte eindeutig
        self.assertEqual(b.aktive(), [T.ROOM])

    def test_beendet_nie_wieder_offen(self):
        b = self.buch()
        self.assertTrue(b.anlegen(T.ROOM, "DE", "feed", J))
        self.assertTrue(b.aufbau(T.ROOM, J))
        self.assertTrue(b.beenden(T.ROOM, J + 5, "ende_4005"))
        self.assertFalse(b.beenden(T.ROOM, J + 6, "ende_4005"))
        self.assertFalse(b.aufbau(T.ROOM, J + 7))
        self.assertFalse(b.anlegen(T.ROOM, "DE", "webhook", J + 8))
        self.assertEqual(b.aktive(), [])

    def test_zaehler_und_ohne_personendaten(self):
        b = self.buch()
        b.anlegen(T.ROOM, "FR", "webhook", J)
        b.aufbau(T.ROOM, J, "start")
        b.aufbau(T.ROOM, J + 1, "neu_4006")
        b.aufbau(T.ROOM, J + 2, "neu_lebensdauer")
        s = b.lesen()[T.ROOM]
        self.assertEqual((s["aufbauten"], s["neu_4006"], s["neu_lebensdauer"], s["letzter_aufbau_ms"]),
                         (3, 1, 1, J + 2))
        self.assertEqual(set(s), set(DA._FELDER))     # keine Handles, keine Ereignisse
        self.assertFalse(b.aufbau(T.ROOM, J + 3, "irgendwas"))

    def test_ungueltig_und_kaputt(self):
        b = self.buch()
        for room, markt, quelle in (("abc", "DE", "feed"), (T.ROOM, "US", "feed"), (T.ROOM, "DE", "hand")):
            self.assertFalse(b.anlegen(room, markt, quelle, J))
        (self.o / "sitzungen.json").write_text("{", encoding="ascii")
        self.assertIsNone(b.lesen())
        self.assertIsNone(b.aktive())
        self.assertFalse(b.anlegen(T.ROOM, "DE", "feed", J))           # kaputtes Buch: kein neuer Start


class Schliesscodes(unittest.TestCase):
    def ent(self, code, *, ablehnung=False, beleg=True, live=True, sitzung=None, jetzt=J, lebensdauer=False):
        return DA.entscheidung(code=code, ablehnung=ablehnung, raumbeleg=beleg, live_belegt=live,
                               sitzung=sitzung or {"letzter_aufbau_ms": J - 600_000, "neu_4006": 0},
                               jetzt=jetzt, lebensdauer_erreicht=lebensdauer)

    def test_stoppcodes_beenden_den_dienst_ohne_neuverbinden(self):
        for code in (401, 403, 429, 4401, 4403, 4429, 4030004):
            for beleg in (True, False):
                for live in (True, False):
                    erg = self.ent(code, beleg=beleg, live=live)
                    self.assertEqual(erg["aktion"], DA.STOPP_DIENST, (code, beleg, live))
                    self.assertNotIn("frueheste_ms", erg)

    def test_4429_auch_bei_zu_schnell_kein_neuverbinden(self):
        erg = self.ent(4429, sitzung={"letzter_aufbau_ms": J - 1, "neu_4006": 0})
        self.assertEqual(erg, {"aktion": DA.STOPP_DIENST, "grund": "code_4429"})

    def test_ablehnung_aus_dem_adapter(self):
        # Captcha, Verifikation, Logout, Satzliste, fremde roomId: der Adapter belegt die Ablehnung
        for code in (None, 1000, 4005, 4006, 4555):
            self.assertEqual(self.ent(code, ablehnung=True)["aktion"], DA.STOPP_DIENST, code)

    def test_ohne_raumbeleg_halt(self):
        for code in (None, 1000, 4005, 4404, 4006, 4555, 4400):
            self.assertEqual(self.ent(code, beleg=False)["aktion"], DA.HALT, code)

    def test_4555_neu_verbinden_nur_bei_belegtem_live(self):
        erg = self.ent(4555)
        self.assertEqual((erg["aktion"], erg["art"]), (DA.NEU_VERBINDEN, "neu_lebensdauer"))
        self.assertEqual(self.ent(4555, live=False)["aktion"], DA.ENDE)
        erg = self.ent(None, lebensdauer=True)                         # eigene Obergrenze 7 h 50 Min.
        self.assertEqual(erg["aktion"], DA.NEU_VERBINDEN)

    def test_4006_nur_bei_belegtem_live_hoechstens_dreimal(self):
        for n in range(3):
            erg = self.ent(4006, sitzung={"letzter_aufbau_ms": J - 600_000, "neu_4006": n})
            self.assertEqual(erg["aktion"], DA.NEU_VERBINDEN, n)
        self.assertEqual(self.ent(4006, sitzung={"letzter_aufbau_ms": J - 600_000, "neu_4006": 3})["aktion"],
                         DA.ENDE)
        self.assertEqual(self.ent(4006, live=False)["aktion"], DA.ENDE)

    def test_abstand_zwischen_aufbauten_der_sitzung(self):
        erg = self.ent(4006, sitzung={"letzter_aufbau_ms": J - 10_000, "neu_4006": 0})
        self.assertEqual(erg["frueheste_ms"], J - 10_000 + DA.NEU_ABSTAND_MS)
        erg = self.ent(4555, sitzung={"letzter_aufbau_ms": J - 600_000, "neu_4006": 0})
        self.assertEqual(erg["frueheste_ms"], J)

    def test_normales_ende(self):
        for code in (1000, 4005, 4404):
            for live in (True, False):
                self.assertEqual(self.ent(code, live=live)["aktion"], DA.ENDE, (code, live))

    def test_abriss_und_unbekannte_codes(self):
        self.assertEqual(self.ent(None), {"aktion": DA.ENDE_ALARM, "grund": "abriss_ohne_code"})   # E2 offen
        for code in (4400, 1011, 4999):
            self.assertEqual(self.ent(code)["aktion"], DA.ENDE_ALARM, code)


class DoppelUndRaum(Basis):
    def raum(self, seen):
        return T.context(seen=seen)

    def test_kein_doppelzaehlen_ueber_neuverbinden_und_neustart(self):
        sp = DA.GesehenSpeicher(self.o / "gesehen.json")
        seen = sp.laden()
        buendel = dict(messages=[T.msg(1), T.msg(2)])
        erste = self.raum(seen).convert(buendel, T.LIST, T.NOW)["events"]
        self.assertEqual(len(erste), 2)
        self.assertTrue(sp.speichern(seen))
        # Neuverbinden in derselben Sitzung: neue Room-Instanz, gleiche Menge
        self.assertEqual(self.raum(seen).convert(buendel, T.LIST, T.NOW)["events"], [])
        # Neustart des Dienstes: Menge aus der Datei
        neu = DA.GesehenSpeicher(self.o / "gesehen.json").laden()
        self.assertEqual(self.raum(neu).convert(buendel, T.LIST, T.NOW)["events"], [])
        self.assertEqual(len(self.raum(neu).convert(dict(messages=[T.msg(3)]), T.LIST, T.NOW)["events"]), 1)

    def test_kaputte_gesehen_datei_verhindert_lesen(self):
        (self.o / "gesehen.json").write_text("[[\"XX\", 1]]", encoding="ascii")
        self.assertIsNone(DA.GesehenSpeicher(self.o / "gesehen.json").laden())

    def test_kappung_behaelt_die_juengsten(self):
        sp = DA.GesehenSpeicher(self.o / "gesehen.json", grenze=3)
        seen = sp.laden()
        for i in range(5):
            seen.add(("DE", f"k{i}"))
            self.assertTrue(sp.speichern(seen))
        self.assertEqual(len(json.loads((self.o / "gesehen.json").read_text())), 3)
        self.assertEqual(len(seen), 5)                 # im Speicher bleibt alles erhalten
        self.assertIn(("DE", "k4"), DA.GesehenSpeicher(self.o / "gesehen.json", grenze=3).laden())

    def test_raumpruefung_je_frame_unveraendert(self):
        # Eine Webcast-Nachricht mit fremder roomId stoppt die Verbindung (zoe_euler.Room, wie 0ff751c)
        fremd = T.msg(1)
        fremd["data"]["common"]["roomId"] = "9007199254740993999"
        with self.assertRaises(RuntimeError) as c:
            self.raum(set()).convert(dict(messages=[fremd]), T.LIST, T.NOW)
        self.assertEqual(str(c.exception), "wrong_room")
        null = T.msg(2)
        null["data"]["common"]["roomId"] = "0"            # Null-Raum: fehlende Angabe, kein Beleg, kein Stopp
        self.assertEqual(self.raum(set()).convert(dict(messages=[null]), T.LIST, T.NOW)["events"], [])


if __name__ == "__main__":
    try:
        unittest.main()
    finally:
        NETZ.stop()
