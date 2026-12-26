"""EULERBELEG-1006 (Buero 24.12., ueber Oberchat): Health room_euler "ok" bleibt Quellenstatus, ist aber kein Nachweis
fuer Besuche oder Geschenke. versand.abgleiche wird je Art und Status gezaehlt; nur "vollstaendig" bestaetigt alle
Zeilen eines Teils; Teilimporte und Wiederholungen werden getrennt ausgewiesen, nie einzeln zugeordnet.
EULERNULL-1035: events mit Status wiederholt gelten als unbestaetigt (auch bei einer Zeile), dazu ein Hinweis.
Rueckgabewerte, Alarme und Health unveraendert. Nur kuenstliche Testdaten, kein Netz (WebSocket und Uhr gepatcht)."""
import contextlib
import io
import json
import unittest
from unittest.mock import MagicMock, patch

from test_euler_dienst import A, D, S, T, T0637, Basis, FakeImport
import test_euler_dienst_versand as V        # Modul statt Klasse: sonst findet unittest dessen Tests hier ein zweites Mal


class NurErstesEreignis(FakeImport):
    """Wie FakeImport, schreibt aber je events-Teil nur das erste Ereignis (Teilimport -> fehlbetrag)."""
    def __call__(self, teil):
        (art, zeilen), = teil.items()
        if art == "events" and len(zeilen) > 1:
            return super().__call__({art: zeilen[:1]})
        return super().__call__(teil)


class Auswertung(unittest.TestCase):
    def test_zaehler_je_art_und_status(self):
        erg = {"versand": {"abgleiche": [
            {"art": "events", "gesendet": 2, "angenommen": 2, "status": "vollstaendig"},
            {"art": "events", "gesendet": 2, "angenommen": 1, "status": "fehlbetrag"},
            {"art": "metrics", "gesendet": 1, "angenommen": 0, "status": "wiederholt"},
            {"art": "metrics", "gesendet": 1, "angenommen": 1, "status": "vollstaendig"},
            {"art": "events", "status": "<roh>"}, {"art": "x", "status": "vollstaendig"}, "kaputt"]}}
        self.assertEqual(D.versand_auswertung(erg), {"abgleiche": {
            "events": {"fehlbetrag": 1, "unbekannt": 1, "vollstaendig": 1},
            "metrics": {"vollstaendig": 1, "wiederholt": 1},
            "unbekannt": {"unbekannt": 1, "vollstaendig": 1}},
            "unbestaetigt": {"events": 0}})                                    # metrics-wiederholt zaehlt hier nicht

    def test_events_wiederholt_unbestaetigt_auch_bei_einer_zeile(self):
        """EULERNULL-1035: jeder events-Teil mit wiederholt ist unbestaetigt, auch mit gesendet 1; dazu der Hinweis."""
        erg = {"versand": {"abgleiche": [
            {"art": "events", "gesendet": 1, "angenommen": 0, "status": "wiederholt"},
            {"art": "events", "gesendet": 3, "angenommen": 0, "status": "wiederholt"},
            {"art": "events", "gesendet": 1, "angenommen": 1, "status": "vollstaendig"}]}}
        a = D.versand_auswertung(erg)
        self.assertEqual(a["abgleiche"]["events"], {"vollstaendig": 1, "wiederholt": 2})
        self.assertEqual(a["unbestaetigt"], {"events": 2})
        self.assertEqual(D.versand_hinweis(a), "events_wiederholt_unbestaetigt")
        for ohne in (None, {"abgleiche": None}, {"abgleiche": {}, "unbestaetigt": {"events": 0}}, "x",
                     {"unbestaetigt": {"events": True}}, {"unbestaetigt": "x"}):
            with self.subTest(ohne=ohne):
                self.assertIsNone(D.versand_hinweis(ohne))

    def test_ohne_versand_und_unbekannt(self):
        self.assertIsNone(D.versand_auswertung({"zustand": "pause"}))
        self.assertIsNone(D.versand_auswertung(None))
        self.assertEqual(D.versand_auswertung({"versand": {}}), {"abgleiche": None})
        self.assertEqual(D.versand_auswertung({"versand": {"abgleiche": "x"}}), {"abgleiche": None})
        self.assertEqual(D.versand_auswertung({"versand": {"abgleiche": []}}),
                         {"abgleiche": {}, "unbestaetigt": {"events": 0}})

    def test_wirft_nie(self):
        class Boese(dict):
            def get(self, *_a):
                raise RuntimeError("boese")
        self.assertEqual(D.versand_auswertung({"versand": {"abgleiche": [Boese()]}}), {"abgleiche": None})

        class ImmerGleich(str):                       # Pruefer-P3: __eq__ immer True darf nie als Schluessel durchgehen
            def __eq__(self, _o):
                return True
            __hash__ = str.__hash__
        a = D.versand_auswertung({"versand": {"abgleiche": [{"art": ImmerGleich("x"), "status": ImmerGleich("y")}]}})
        self.assertEqual(a["abgleiche"], {"unbekannt": {"unbekannt": 1}})
        json.dumps(a)


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=T.NOW * 1000000)
class Beleg(Basis):
    # Hilfen aus V.EchterLauf (ohne dessen Tests zu erben)
    einrichten, zuteilen, lauf, nachrichten = (V.EchterLauf.einrichten, V.EchterLauf.zuteilen, V.EchterLauf.lauf,
                                               V.EchterLauf.nachrichten)

    def ausgabe(self, erg):
        puffer = io.StringIO()
        with contextlib.redirect_stdout(puffer), contextlib.redirect_stderr(io.StringIO()):
            rc = D.abschluss(self.p, erg)
        return rc, json.loads(puffer.getvalue().strip().splitlines()[-1])

    def ws(self, connect, *messages):
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        ws.recv.side_effect = [json.dumps(dict(messages=list(messages))), T0637.Geschlossen(1000)]
        return ws

    def test_raum_fehlt_erstantwort_verloren_sieht_aus_wie_wiederholung(self, clock, connect):
        """EULERNULL-1035 nachgestellt: Raum fehlt in live_rooms (App schreibt 0), ein einzelner Besuch, die Erstantwort
        geht verloren (500 nach dem Import). Der naechste Lauf sendet das Buendel erneut: 0 neue Zeilen -> wiederholt,
        kein Versandbefund, Rueckgabe 0, obwohl der Besuch NIE gespeichert wurde. Neu: events-wiederholt ist
        unbestaetigt und es gibt den Hinweis; Rueckgabe, Alarme und Health bleiben wie bisher (Health nicht ok)."""
        self.einrichten()
        ws = self.ws(connect, T.msg(2, "Member", action=1))                   # genau ein Besuch, sonst nichts
        neu = "9007199254740993999"
        imp = FakeImport({("DE", neu)})                                         # T.ROOM fehlt in live_rooms
        rc1, aus1 = self.ausgabe(self.lauf(V.Fehler500NachImport(imp), []))
        self.assertEqual((rc1, aus1["versand"]), (3, "versand_unklar_server"))  # erste Netzstoerung wird gemeldet
        self.assertEqual(imp.events, {})                                        # App hat nichts gespeichert
        A._PROZESS_HALT = None
        self.zuteilen(neu)
        self.nachrichten(ws, neu)
        health = []
        erg2 = self.lauf(imp, health)
        rc2, aus2 = self.ausgabe(erg2)
        # out51 P2 (Bauleitung 26.12.): der ungeklaerte Teil wird NIE erneut gesendet. Damit entsteht auch kein
        # scheinbares "wiederholt" mehr, das einen nie gespeicherten Besuch verdeckt; das Buendel bleibt mit Quittung
        # liegen und wird gemeldet (versand_ungeklaert, Rueckgabe 3). Das neue Buendel des zweiten Raums geht durch.
        self.assertEqual(D.versand_befund(erg2), "versand_ungeklaert")
        self.assertEqual(rc2, 3)
        self.assertEqual((erg2["versand"]["ungeklaert"], erg2["versand"]["wiederholt"]), (1, 0))
        self.assertFalse(any(e["room_id"] == T.ROOM for e in imp.events.values()))   # Besuch fehlt weiterhin
        ev = aus2["abgleich"]["abgleiche"]["events"]
        self.assertEqual((ev.get("wiederholt", 0), ev.get("vollstaendig")), (0, 1), ev)   # nur der neue Raum
        self.assertIsNone(aus2["hinweis"])                                      # keine unbestaetigte Wiederholung
        liegt = [q for q in (self.p.spool / "offen").glob("*.quittung")
                 if json.loads(q.read_text(encoding="utf-8"))["unterwegs"] is not None]
        self.assertEqual(len(liegt), 1)                                         # Quittung fuer den Abgleich bleibt
        zeilen = [h for t in health for h in t["health"]]
        self.assertTrue(zeilen, health)                                         # Health wurde wirklich gemeldet
        self.assertTrue(all(h["state"] != "ok" for h in zeilen), zeilen)
        self.assertFalse(S.import_ok(erg2["versand"]))                          # import_ok bleibt richtig falsch
        self.assertFalse(any(m.get("room_id") == T.ROOM for m in erg2["versand"]["bestaetigt_meta"]))
        self.assertEqual(self.alarme_liste()[0], "versand_unklar_server")
        self.assertIn("versand_ungeklaert", self.alarme_liste())                # nie still
        text = json.dumps(aus2)
        for roh in (T.ROOM, neu, T.SENDER, T.HOST, "wl:"):
            self.assertNotIn(roh, text)

    def alarme_liste(self):
        return [json.loads(z)["grund"] for z in self.p.alarme.read_text(encoding="ascii").splitlines()] \
            if self.p.alarme.exists() else []

    def test_health_ok_ohne_ereignis_ist_nur_quellenstatus(self, clock, connect):
        """Buero-Test nachgebildet: vollstaendige Watchlist und ein importierter Zuschauerwert -> room_euler ok,
        obwohl es weder Besuch noch Geschenk gibt. Die Auswertung weist dann nur metrics aus, keine events."""
        self.einrichten()
        self.ws(connect, T.msg(3, "RoomUserSeq", total="5"))
        imp, health = FakeImport({("DE", T.ROOM)}), []
        erg = self.lauf(imp, health)
        self.assertEqual(health[0]["health"][0]["state"], "ok")                 # Quellenstatus wie bisher
        self.assertEqual(imp.events, {})                                        # kein Besuch, kein Geschenk
        rc, aus = self.ausgabe(erg)
        self.assertEqual(rc, 0)
        self.assertEqual(aus["abgleich"], {"abgleiche": {"metrics": {"vollstaendig": 1}},
                                           "unbestaetigt": {"events": 0}})
        self.assertIsNone(aus["hinweis"])
        self.assertNotIn("events", aus["abgleich"]["abgleiche"])

    def test_besuch_und_geschenk_vollstaendig(self, clock, connect):
        self.einrichten()
        m1, m2 = T.msg(1), T.msg(2, "Member", action=1)
        self.ws(connect, m1, m2)
        imp = FakeImport({("DE", T.ROOM)})
        erg = self.lauf(imp, [])
        rc, aus = self.ausgabe(erg)
        self.assertEqual(rc, 0)
        self.assertEqual(aus["abgleich"]["abgleiche"]["events"], {"vollstaendig": 1})
        # Nachweis je Ereignisart nur ueber Zuordnung und Historie (wie readMarkedEvents), nicht aus den Zaehlern
        hist = imp.historie(T.LIST)
        self.assertEqual(sorted(e["kind"] for e in hist), ["gift", "visit"])

    def test_teilimport_fehlbetrag_getrennt_rueckgabe_wie_bisher(self, clock, connect):
        """Ein von zwei Ereignissen angenommen -> fehlbetrag (Quarantaene wie bisher, Rueckgabe 3); die Auswertung
        nennt nur den Teilstatus, keine Zeile wird als geschrieben zugeordnet."""
        self.einrichten()
        self.ws(connect, T.msg(1), T.msg(2, "Member", action=1))
        erg = self.lauf(NurErstesEreignis({("DE", T.ROOM)}), [])
        self.assertEqual(D.versand_befund(erg), "versand_quarantaene")
        rc, aus = self.ausgabe(erg)
        self.assertEqual(rc, 3)
        self.assertEqual(aus["versand"], "versand_quarantaene")
        self.assertEqual(aus["abgleich"]["abgleiche"]["events"], {"fehlbetrag": 1})
        text = json.dumps(aus)
        for roh in (T.ROOM, T.SENDER, T.HOST, "wl:", "Rose"):
            self.assertNotIn(roh, text)

    def test_wiederholung_ist_kein_neuer_beleg(self, clock, connect):
        """500 nach dem Import, dann idempotente Wiederholung im naechsten Lauf: dort 'wiederholt' (0 neue Zeilen),
        getrennt von 'vollstaendig' ausgewiesen; Rueckgabe wie bisher."""
        self.einrichten()
        ws = self.ws(connect, T.msg(1), T.msg(2, "Member", action=1))
        imp = FakeImport({("DE", T.ROOM), ("DE", "9007199254740993999")})
        self.assertEqual(self.ausgabe(self.lauf(V.Fehler500NachImport(imp), []))[0], 3)
        A._PROZESS_HALT = None
        self.zuteilen("9007199254740993999")
        self.nachrichten(ws, "9007199254740993999")
        vorher = dict(imp.events)
        erg2 = self.lauf(imp, [])
        rc, aus = self.ausgabe(erg2)
        # out51 P2 (Bauleitung 26.12.): keine Wiederholung des ungeklaerten Teils, also auch kein neuer Beleg daraus.
        # Gemeldet als versand_ungeklaert (Rueckgabe 3); vollstaendig nur fuer den neuen Raum.
        self.assertEqual(rc, 3)
        st = aus["abgleich"]["abgleiche"]
        self.assertEqual(sum(s.get("wiederholt", 0) for s in st.values()), 0, st)
        self.assertGreaterEqual(sum(s.get("vollstaendig", 0) for s in st.values()), 1, st)
        self.assertEqual(erg2["versand"]["ungeklaert"], 1)
        # der Erstimport war gespeichert; er bleibt genau einmal (kein Doppelimport desselben Teils)
        self.assertTrue(any(e["room_id"] == T.ROOM for e in imp.events.values()))
        for k, e in vorher.items():
            self.assertEqual(imp.events[k], e)
        self.assertIsNone(aus["hinweis"])


if __name__ == "__main__":
    unittest.main()
