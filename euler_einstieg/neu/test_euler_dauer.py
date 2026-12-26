"""Tests ENTWURF Euler-Dauerbetrieb, Teil 1 nach Entwurf v0.2 (Sitzungszustaende, Aufbaubuch, Ergebnismatrix,
Gesehen-Journal mit Fachkennungen, Raumpruefung). Nur Temp-Ordner, kuenstliche Testdaten, Netz gesperrt.
Aufruf: python -B test_euler_dauer.py"""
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
    def buch(self, **kw):
        return DA.AufbauBuch(self.o / "aufbau_buch.json", **kw)

    def test_taktung_werte_und_kennzeichnung(self):
        # Entscheidung Aura: 60 gleichzeitig, 120 je Stunde, 1.000 je Tag, 15 s; eigene Taktung, kein Tariflimit
        self.assertEqual((DA.AUFBAU_ABSTAND_MS, DA.AUFBAU_MAX_STUNDE, DA.AUFBAU_MAX_TAG, DA.MAX_PARALLEL_DAUER),
                         (15_000, 120, 1_000, 60))
        t = DA.taktung_laden(self.o / "fehlt.json")
        self.assertEqual(t, {"max_parallel": 60, "abstand_ms": 15_000, "je_stunde": 120, "je_tag": 1_000,
                             "hinweis": "eigene Taktung, kein Tariflimit"})
        (self.o / "t.json").write_text(json.dumps({"je_stunde": 90, "je_tag": "viel", "abstand_ms": 0}),
                                       encoding="ascii")
        t = DA.taktung_laden(self.o / "t.json")
        self.assertEqual((t["je_stunde"], t["je_tag"], t["abstand_ms"]), (90, 1_000, 15_000))   # ungueltig: Standard
        (self.o / "t.json").write_text("{", encoding="ascii")
        self.assertEqual(DA.taktung_laden(self.o / "t.json")["je_stunde"], 120)

    def test_abstand(self):
        b = self.buch()
        self.assertTrue(b.buchen(J, M))
        self.assertFalse(b.frei(J + 14_999, M + 14_999))
        self.assertFalse(b.buchen(J + 14_999, M + 14_999))
        self.assertTrue(b.buchen(J + 15_000, M + 15_000))

    def test_stundengrenze(self):
        b = self.buch()
        t = 0
        for _ in range(120):
            self.assertTrue(b.buchen(J + t, M + t))
            t += 15_000
        self.assertFalse(b.frei(J + t, M + t))                      # Taktung: der 121. wartet (keine Abweisung)
        self.assertTrue(b.frei(J + 3_600_000, M + 3_600_000))      # der erste Eintrag ist nach 1 h verfallen

    def test_tagesgrenze(self):
        b = self.buch()
        eintraege = [[J - 4_000_000 - i * 60_000, M - 4_000_000 - i * 60_000] for i in range(1_000)]
        (self.o / "aufbau_buch.json").write_text(json.dumps(eintraege), encoding="ascii")
        self.assertFalse(b.frei(J, M))
        (self.o / "aufbau_buch.json").write_text(json.dumps(eintraege[:999]), encoding="ascii")
        self.assertTrue(b.frei(J, M))

    def test_fail_closed(self):
        b = self.buch()
        self.assertTrue(b.buchen(J, M))
        self.assertFalse(b.frei(J - 1, M + 60_000))                 # Uhr zurueckgestellt
        self.assertFalse(b.frei(J + 60_000, M - 1))                 # Laufzeituhr neu: konservativ
        for kaputt in ("{", "{}", "[[1]]", '[["a", 1]]', "[[-1, 2]]"):
            (self.o / "aufbau_buch.json").write_text(kaputt, encoding="ascii")
            self.assertFalse(b.frei(J + 60_000, M + 60_000), kaputt)
            self.assertFalse(b.buchen(J + 60_000, M + 60_000), kaputt)


class Sitzungen(Basis):
    def buch(self):
        return DA.SitzungsBuch(self.o / "sitzungen.json")

    def test_eine_sitzung_je_raum_ueber_quellen_und_maerkte(self):
        b = self.buch()
        self.assertTrue(b.anlegen(T.ROOM, "DE", "webhook", J))
        self.assertFalse(b.anlegen(T.ROOM, "DE", "feed", J + 1))
        self.assertFalse(b.anlegen(T.ROOM, "FR", "webhook", J + 2))
        self.assertEqual(b.aktive(), [T.ROOM])

    def test_ohne_room_id_keine_sitzung(self):
        b = self.buch()
        for room in (None, "", "0", "abc", 7):
            self.assertFalse(b.anlegen(room, "DE", "webhook", J), room)

    def test_zustaende_und_uebergaenge(self):
        b = self.buch()
        b.anlegen(T.ROOM, "DE", "feed", J)
        self.assertFalse(b.verbunden(T.ROOM, J, "neu_4006"))         # erster Aufbau nur als "start"
        self.assertTrue(b.verbunden(T.ROOM, J, "start"))
        self.assertFalse(b.verbunden(T.ROOM, J + 1, "start"))        # kein zweiter Start
        self.assertTrue(b.wiederverbindung(T.ROOM, J + 2))
        self.assertTrue(b.verbunden(T.ROOM, J + 3, "neu_1000"))
        self.assertTrue(b.wiederverbindung(T.ROOM, J + 4))
        self.assertTrue(b.verbunden(T.ROOM, J + 5, "neu_lebensdauer"))
        self.assertTrue(b.wiederverbindung(T.ROOM, J + 6))
        self.assertTrue(b.verbunden(T.ROOM, J + 7, "neu_abriss"))
        s = b.lesen()[T.ROOM]
        self.assertEqual((s["zustand"], s["aufbauten"], s["neu_1000"], s["neu_lebensdauer"], s["neu_abriss"],
                          s["letzter_aufbau_ms"]), ("verbunden", 4, 1, 1, 1, J + 7))
        self.assertEqual(set(s), set(DA._FELDER))                   # keine Handles, keine Ereignisse

    def test_beendet_und_ungeklaert_oeffnen_nie_wieder(self):
        for ende in ("beenden", "ungeklaert"):
            with self.subTest(ende=ende):
                (self.o / "sitzungen.json").unlink(missing_ok=True)
                b = self.buch()
                b.anlegen(T.ROOM, "DE", "webhook", J)
                b.verbunden(T.ROOM, J)
                self.assertTrue(getattr(b, ende)(T.ROOM, J + 5, "live_ende_4005"))
                for versuch in (lambda: b.verbunden(T.ROOM, J + 6, "neu_1000"), lambda: b.wiederverbindung(T.ROOM, J + 6),
                                lambda: b.beenden(T.ROOM, J + 6, "x"), lambda: b.anlegen(T.ROOM, "DE", "webhook", J + 7),
                                lambda: b.anlegen(T.ROOM, "FR", "feed", J + 7)):
                    self.assertFalse(versuch())                     # Replay, Feed, alter Start: bleibt zu
                self.assertEqual(b.aktive(), [])
                self.assertIn(T.ROOM, b.lesen())                    # Eintrag bleibt erhalten

    def test_kaputtes_buch(self):
        b = self.buch()
        (self.o / "sitzungen.json").write_text("{", encoding="ascii")
        self.assertIsNone(b.lesen())
        self.assertIsNone(b.aktive())
        self.assertFalse(b.anlegen(T.ROOM, "DE", "feed", J))


class Ergebnismatrix(unittest.TestCase):
    def ent(self, code, *, ablehnung=False, beleg=True, live=True, sitzung=None, grund=None, lebensdauer=False):
        return DA.entscheidung(code=code, ablehnung=ablehnung, raumbeleg=beleg, live_belegt=live,
                               sitzung=sitzung or {"letzter_aufbau_ms": J - 600_000}, jetzt=J, grund=grund,
                               lebensdauer_erreicht=lebensdauer)

    def test_risiko_codes_gemeinsamer_riegel_ohne_neuverbinden(self):
        for code in (401, 403, 429, 4401, 4403, 4429, 4030004):
            for beleg in (True, False):
                for live in (True, False):
                    erg = self.ent(code, beleg=beleg, live=live)
                    self.assertEqual((erg["aktion"], erg["ebene"]), (DA.RISIKO, "dauerhaft_beide"), code)
                    self.assertNotIn("frueheste_ms", erg)

    def test_4429_zu_schnell_bleibt_stopp(self):
        self.assertEqual(self.ent(4429, sitzung={"letzter_aufbau_ms": J - 1})["aktion"], DA.RISIKO)

    def test_ablehnung_aus_dem_adapter(self):
        for code in (None, 1000, 4005, 4006, 4555):
            self.assertEqual(self.ent(code, ablehnung=True)["aktion"], DA.RISIKO, code)

    def test_einzelraumfehler_bleiben_auf_den_raum_begrenzt(self):
        # installierter Stand: einzelraum_fehler / nach_ergebnis, kein neuer Dauerhalt
        for grund in sorted(DA.EINZELRAUM_GRUENDE):
            erg = self.ent(None, beleg=False, grund=grund)
            self.assertEqual((erg["aktion"], erg["ebene"]), (DA.ENDE_ALARM, "raum"), grund)
        for code in (1000, 4005, 4404):
            self.assertEqual(self.ent(code, beleg=False)["ebene"], "raum", code)
        self.assertEqual(sorted(DA.EINZELRAUM_GRUENDE), sorted(("transport_ohne_code", "kein_raumbeleg",
                         "raum_gewechselt", "raum_beendet", "raum_getrennt", "antwort_unlesbar")))
        erg = {"zustand": "euler_ungeprueft", "ende": None, "grund": "kein_raumbeleg", "raumbeleg": False}
        self.assertTrue(E.einzelraum_fehler(erg))                  # derselbe Fall im Adapter

    def test_uebrige_codes_wie_takt_dauerhaft(self):
        for code in (4400, 1011, 4999):
            for beleg in (True, False):
                self.assertEqual(self.ent(code, beleg=beleg)["aktion"], DA.DAUERHALT, (code, beleg))
        for code in (4006, 4555):                                   # ohne jeden Beleg: wie Takt, keine Lockerung
            self.assertEqual(self.ent(code, beleg=False)["aktion"], DA.DAUERHALT, code)

    def test_live_ende_belegt(self):
        for code in (4005, 4404):
            for live in (True, False):
                erg = self.ent(code, live=live)
                self.assertEqual((erg["aktion"], erg["ebene"]), (DA.ENDE, "raum"), (code, live))

    def test_socket_ende_1000_ist_kein_live_ende(self):
        erg = self.ent(1000)
        self.assertEqual((erg["aktion"], erg["art"]), (DA.NEU_VERBINDEN, "neu_1000"))
        self.assertEqual(self.ent(1000, live=False)["aktion"], DA.ENDE)
        self.assertEqual(self.ent(1000, sitzung={"letzter_aufbau_ms": J - 600_000, "neu_1000": 3})["aktion"], DA.ENDE)

    def test_4555_und_lebensdauer_nur_bei_belegtem_live(self):
        self.assertEqual(self.ent(4555)["art"], "neu_lebensdauer")
        self.assertEqual(self.ent(4555, live=False)["aktion"], DA.ENDE)
        self.assertEqual(self.ent(None, lebensdauer=True)["aktion"], DA.NEU_VERBINDEN)

    def test_4006_hoechstens_dreimal_bei_belegtem_live(self):
        for n in range(3):
            self.assertEqual(self.ent(4006, sitzung={"letzter_aufbau_ms": J - 600_000, "neu_4006": n})["aktion"],
                             DA.NEU_VERBINDEN, n)
        self.assertEqual(self.ent(4006, sitzung={"letzter_aufbau_ms": J - 600_000, "neu_4006": 3})["aktion"], DA.ENDE)
        self.assertEqual(self.ent(4006, live=False)["aktion"], DA.ENDE)

    def test_abstand_der_sitzung(self):
        self.assertEqual(self.ent(4006, sitzung={"letzter_aufbau_ms": J - 10_000})["frueheste_ms"],
                         J - 10_000 + DA.NEU_ABSTAND_MS)
        self.assertEqual(self.ent(4555)["frueheste_ms"], J)

    def test_e2_abriss_einmal_neu_nur_bei_belegtem_live(self):
        # E2 (Aura ja): Ausnahme nur im Dauerbetrieb, einmal, >= 120 s, nur bei belegtem LIVE
        erg = self.ent(None, sitzung={"letzter_aufbau_ms": J - 10_000, "neu_abriss": 0})
        self.assertEqual((erg["aktion"], erg["art"], erg["frueheste_ms"]),
                         (DA.NEU_VERBINDEN, "neu_abriss", J - 10_000 + DA.NEU_ABSTAND_MS))
        self.assertEqual(self.ent(None, sitzung={"letzter_aufbau_ms": J - 600_000, "neu_abriss": 1}),
                         {"aktion": DA.ENDE_ALARM, "ebene": "raum", "grund": "abriss_ohne_code"})   # zweiter Abriss
        self.assertEqual(self.ent(None, live=False)["aktion"], DA.ENDE_ALARM)
        self.assertEqual(self.ent(None, ablehnung=True)["aktion"], DA.RISIKO)       # belegte Ablehnung: nie neu
        self.assertEqual(self.ent(None, beleg=False, grund="transport_ohne_code")["aktion"], DA.ENDE_ALARM)


class JournalUndRaum(Basis):
    def raum(self, seen):
        return T.context(seen=seen)

    def kennungen(self, rows):
        return [ev["event_id"] for ev in rows["events"]]

    def test_fachkennungen_des_adapters(self):
        rows = self.raum(set()).convert(dict(messages=[T.msg(1), T.msg(2, "Member", action=1)]), T.LIST, T.NOW)
        ids = self.kennungen(rows)
        self.assertTrue(ids and all(i.startswith(("g:", "v:")) for i in ids), ids)   # groupId/msgId bzw. Besuch
        self.assertTrue(DA.GesehenJournal(self.o / "g.jsonl").anhaengen(ids))

    def test_kein_doppelzaehlen_ueber_neuverbinden_und_neustart(self):
        j = DA.GesehenJournal(self.o / "gesehen.jsonl")
        seen = j.laden()
        buendel = dict(messages=[T.msg(1), T.msg(2)])
        erste = self.raum(seen).convert(buendel, T.LIST, T.NOW)
        self.assertEqual(len(erste["events"]), 2)
        self.assertTrue(j.anhaengen(self.kennungen(erste)))       # erst nach der Spool-Annahme
        self.assertEqual(self.raum(seen).convert(buendel, T.LIST, T.NOW)["events"], [])          # Neuverbinden
        neu = DA.GesehenJournal(self.o / "gesehen.jsonl").laden()                                # Neustart
        self.assertEqual(self.raum(neu).convert(buendel, T.LIST, T.NOW)["events"], [])
        self.assertEqual(len(self.raum(neu).convert(dict(messages=[T.msg(3)]), T.LIST, T.NOW)["events"]), 1)

    def test_absturz_zwischen_spool_und_journal(self):
        # Spool hat das Buendel angenommen, das Journal nicht: die Kennungen der offenen Spool-Buendel zaehlen mit
        ids = self.kennungen(self.raum(set()).convert(dict(messages=[T.msg(1)]), T.LIST, T.NOW))
        seen = DA.GesehenJournal(self.o / "gesehen.jsonl").laden(spool_kennungen=ids)
        self.assertEqual(self.raum(seen).convert(dict(messages=[T.msg(1)]), T.LIST, T.NOW)["events"], [])
        # Absturz VOR der Spool-Annahme: nichts gilt als gesehen, das Ereignis wird neu abgelegt (kein Verlust)
        seen = DA.GesehenJournal(self.o / "gesehen.jsonl").laden()
        self.assertEqual(len(self.raum(seen).convert(dict(messages=[T.msg(1)]), T.LIST, T.NOW)["events"]), 1)

    def test_abgebrochene_letzte_zeile_und_fremder_inhalt(self):
        p = self.o / "gesehen.jsonl"
        p.write_text("g:1:2:wl_x\nv:1:wl_y\ng:1:3:wl", encoding="ascii")    # Absturz beim Anhaengen
        self.assertEqual(DA.GesehenJournal(p).laden(), {("*", "g:1:2:wl_x"), ("*", "v:1:wl_y")})
        p.write_text("g:1:2:wl_x\n<fremd>\nv:1:wl_y\n", encoding="ascii")
        self.assertIsNone(DA.GesehenJournal(p).laden())
        self.assertIsNone(DA.GesehenJournal(self.o / "leer.jsonl").laden(spool_kennungen=["<fremd>"]))
        self.assertFalse(DA.GesehenJournal(p).anhaengen(["ok:id", "nicht ok"]))

    def test_keine_kappung_ueber_20000(self):
        j = DA.GesehenJournal(self.o / "gesehen.jsonl")
        ids = [f"g:{T.ROOM}:{i}:wl_x" for i in range(25_000)]
        self.assertTrue(j.anhaengen(ids))
        self.assertEqual(len(j.laden()), 25_000)

    def test_loeschen_erst_24h_nach_ende_ohne_offene_buendel(self):
        s = {"zustand": "beendet", "ende_ms": J}
        self.assertFalse(DA.GesehenJournal.darf_loeschen(s, 0, J + DA.TAG_MS - 1))
        self.assertFalse(DA.GesehenJournal.darf_loeschen(s, 1, J + DA.TAG_MS))
        self.assertFalse(DA.GesehenJournal.darf_loeschen({"zustand": "verbunden", "ende_ms": None}, 0, J * 2))
        self.assertTrue(DA.GesehenJournal.darf_loeschen(s, 0, J + DA.TAG_MS))

    def test_raumpruefung_je_frame_unveraendert(self):
        fremd = T.msg(1)
        fremd["data"]["common"]["roomId"] = "9007199254740993999"
        with self.assertRaises(RuntimeError) as c:
            self.raum(set()).convert(dict(messages=[fremd]), T.LIST, T.NOW)
        self.assertEqual(str(c.exception), "wrong_room")
        null = T.msg(2)
        null["data"]["common"]["roomId"] = "0"
        self.assertEqual(self.raum(set()).convert(dict(messages=[null]), T.LIST, T.NOW)["events"], [])


if __name__ == "__main__":
    try:
        unittest.main()
    finally:
        NETZ.stop()
