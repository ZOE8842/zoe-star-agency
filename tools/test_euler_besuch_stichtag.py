"""BESUCH-0850 / REAKTIVIERUNG-0720 / RUECKFRAGE-1748 (Buero 24.12., ueber Oberchat): Uebergangsschalter fuer die
Besuchskennung. Wird dieselbe Markierung im laufenden Raum reaktiviert (gleiche Watchlist-ID, neues activated_at),
bildet der Adapter bisher dieselbe Kennung v:{raum}:wl_{ref} und verwirft den naechsten Eintritt als duplicate.

VISIT_CUTOVER_MS (Standard None = AUS, Verhalten unveraendert). Nur ein Mensch setzt einen einmalig festgelegten
UTC-Millisekundenwert, gleich auf saemtlichen Sendern, und erst nach belegtem Ausschluss des alten Lesers als
Besuchssender (MISCHBETRIEB-0904). Massgeblich ist die Aktivierung: activated > Stichtag -> Suffix ":a{activated}";
am Stichtag selbst und davor bleibt die alte Kennung. Geschenke unveraendert. Nur kuenstliche Testdaten, kein Netz."""
import unittest
from unittest.mock import patch

import zoe_euler as e
from test_zoe_euler import LIST, NOW, ROOM, SENDER, context, msg

MAERKTE = ("DE", "FR")
REF = str(LIST["items"][0]["id"])


def liste(aktiviert_ms):
    return dict(generated_at=e.iso(NOW), count=1,
                items=[dict(id=LIST["items"][0]["id"], supporter_id=SENDER, activated_at=e.iso(aktiviert_ms))])


def besuch(i, zeit_ms):
    m = msg(i, "Member", action=1)
    m["data"]["common"]["createTime"] = str(zeit_ms)
    return m


def geschenk(i, zeit_ms, group):
    m = msg(i, groupId=group)
    m["data"]["common"]["createTime"] = str(zeit_ms)
    return m


def lauf(room, snapshot, *messages):
    return room.convert(dict(messages=list(messages)), snapshot, NOW)["events"]


ERSTE, ZWEITE = NOW - 5000, NOW - 1000          # erste Aktivierung, Reaktivierung derselben Markierung


class Stichtag(unittest.TestCase):
    def test_standard_aus_und_altverhalten(self):
        """Standard None: Verhalten wie bisher (REAKTIVIERUNG-0720 nachgestellt): zweiter Eintritt nach Reaktivierung
        ist duplicate, die alte Kennung bleibt."""
        self.assertIsNone(e.VISIT_CUTOVER_MS)
        for market in MAERKTE:
            with self.subTest(market=market):
                r = context(market)
                a = lauf(r, liste(ERSTE), besuch(1, NOW - 4000))
                b = lauf(r, liste(ZWEITE), besuch(2, NOW - 500))
                self.assertEqual([x["event_id"] for x in a], [f"v:{ROOM}:wl_{REF}"])
                self.assertEqual(b, [])
                self.assertEqual(r.stats["duplicate"], 1)

    def test_nach_stichtag_eigene_kennung_je_aktivierung(self):
        for market in MAERKTE:
            with self.subTest(market=market), patch.object(e, "VISIT_CUTOVER_MS", NOW - 3000):
                r = context(market)
                a = lauf(r, liste(ERSTE), besuch(1, NOW - 4000))
                b = lauf(r, liste(ZWEITE), besuch(2, NOW - 500))
                self.assertEqual([x["event_id"] for x in a], [f"v:{ROOM}:wl_{REF}"])            # vor Stichtag aktiviert
                self.assertEqual([x["event_id"] for x in b], [f"v:{ROOM}:wl_{REF}:a{ZWEITE}"])  # danach eigene ID
                self.assertEqual([x["market"] for x in b], [market])
                # Wiederholung derselben Aktivierung im selben Lauf: keine weitere Ausgabe
                self.assertEqual(lauf(r, liste(ZWEITE), besuch(3, NOW - 400)), [])

    def test_am_stichtag_alte_kennung(self):
        with patch.object(e, "VISIT_CUTOVER_MS", ZWEITE):
            for market in MAERKTE:
                with self.subTest(market=market):
                    rows = lauf(context(market), liste(ZWEITE), besuch(1, NOW - 500))
                    self.assertEqual([x["event_id"] for x in rows], [f"v:{ROOM}:wl_{REF}"])

    def test_gleiche_kennung_nach_neustart(self):
        """Neue Room-Instanz (Neustart) ergibt fuer dieselbe Aktivierung exakt dieselbe ID (Import-Deduplizierung)."""
        with patch.object(e, "VISIT_CUTOVER_MS", NOW - 3000):
            ids = [lauf(context("DE"), liste(ZWEITE), besuch(i, NOW - 500))[0]["event_id"] for i in (1, 2)]
            self.assertEqual(ids[0], ids[1])
            self.assertTrue(e.EVENT_ID_RE.fullmatch(ids[0]))

    def test_geschenke_unveraendert(self):
        for wert in (None, NOW - 3000):
            with self.subTest(stichtag=wert), patch.object(e, "VISIT_CUTOVER_MS", wert):
                rows = lauf(context("FR"), liste(ZWEITE), geschenk(1, NOW - 500, "77"))
                self.assertEqual([x["event_id"] for x in rows], [f"g:{ROOM}:77:wl_{REF}"])

    def test_zu_lange_kennung_wird_ausgelassen(self):
        """Die fertige ID geht weiter durch EVENT_ID_RE (EULER-0553): zu lang -> event_id_invalid, nie kuerzen."""
        with patch.object(e, "VISIT_CUTOVER_MS", NOW - 3000), patch.object(e, "EVENT_ID_RE", e.re.compile(r"[A-Za-z0-9:_.-]{3,30}")):
            r = context("DE")
            self.assertEqual(lauf(r, liste(ZWEITE), besuch(1, NOW - 500)), [])
            self.assertEqual(r.stats["event_id_invalid"], 1)


if __name__ == "__main__":
    unittest.main()
