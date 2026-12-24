"""EULERBELEG-1006 (Buero 24.12., ueber Oberchat): Health room_euler "ok" bleibt Quellenstatus, ist aber kein Nachweis
fuer Besuche oder Geschenke. versand.abgleiche wird je Art und Status gezaehlt; nur "vollstaendig" bestaetigt alle
Zeilen eines Teils; Teilimporte und Wiederholungen werden getrennt ausgewiesen, nie einzeln zugeordnet.
Rueckgabewerte, Alarme und Health unveraendert. Nur kuenstliche Testdaten, kein Netz (WebSocket und Uhr gepatcht)."""
import contextlib
import io
import json
import unittest
from unittest.mock import MagicMock, patch

from test_euler_dienst import A, D, T, T0637, Basis, FakeImport
from test_euler_dienst_versand import EchterLauf, Fehler500NachImport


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
            "unbekannt": {"unbekannt": 1, "vollstaendig": 1}}})

    def test_ohne_versand_und_unbekannt(self):
        self.assertIsNone(D.versand_auswertung({"zustand": "pause"}))
        self.assertIsNone(D.versand_auswertung(None))
        self.assertEqual(D.versand_auswertung({"versand": {}}), {"abgleiche": None})
        self.assertEqual(D.versand_auswertung({"versand": {"abgleiche": "x"}}), {"abgleiche": None})
        self.assertEqual(D.versand_auswertung({"versand": {"abgleiche": []}}), {"abgleiche": {}})

    def test_wirft_nie(self):
        class Boese(dict):
            def get(self, *_a):
                raise RuntimeError("boese")
        self.assertEqual(D.versand_auswertung({"versand": {"abgleiche": [Boese()]}}), {"abgleiche": None})


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=T.NOW * 1000000)
class Beleg(Basis):
    # nur die Hilfen aus EchterLauf uebernehmen, nicht dessen Tests (sonst doppelt gepatcht und doppelt gelaufen)
    einrichten, zuteilen, lauf, nachrichten = (EchterLauf.einrichten, EchterLauf.zuteilen, EchterLauf.lauf,
                                               EchterLauf.nachrichten)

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
        self.assertEqual(aus["abgleich"], {"abgleiche": {"metrics": {"vollstaendig": 1}}})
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
        self.assertEqual(self.ausgabe(self.lauf(Fehler500NachImport(imp), []))[0], 3)
        A._PROZESS_HALT = None
        self.zuteilen("9007199254740993999")
        self.nachrichten(ws, "9007199254740993999")
        erg2 = self.lauf(imp, [])
        rc, aus = self.ausgabe(erg2)
        self.assertEqual(rc, 0)
        st = aus["abgleich"]["abgleiche"]
        self.assertGreaterEqual(sum(s.get("wiederholt", 0) for s in st.values()), 1, st)
        self.assertGreaterEqual(sum(s.get("vollstaendig", 0) for s in st.values()), 1, st)


if __name__ == "__main__":
    unittest.main()
