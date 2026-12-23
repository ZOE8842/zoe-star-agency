# -*- coding: utf-8 -*-
"""Vertragstests Agentursuche (Weg b). Kein Netz, keine Datenbank.
Aufruf: cd tools && python -B test_euler_agentursuche_vertrag.py"""
import unittest
from datetime import datetime, timedelta, timezone

import euler_agentursuche_vertrag as V

T0 = datetime(2026, 12, 23, 20, 0, 0, tzinfo=timezone.utc)
ERG = dict(treffer=[{"agency_id": "5", "name": "A"}], has_more=False)


class Uebernahmefrist(unittest.TestCase):
    def test_frist_endet_mit_grund_uebernahme_frist(self):
        w = V.Warteschlange()
        a = w.anfragen("admin1", "ZOE STAR", T0)
        self.assertIsNotNone(w.uebernehmen(a.id, T0))
        w.fristen(T0 + timedelta(minutes=3, seconds=1))
        self.assertEqual((a.status, a.grund), ("unklar", "uebernahme_frist"))

    def test_nie_zurueck_auf_offen(self):
        w = V.Warteschlange()
        a = w.anfragen("admin1", "ZOE STAR", T0)
        w.uebernehmen(a.id, T0)
        for minuten in (4, 10, 60):
            w.fristen(T0 + timedelta(minutes=minuten))
            self.assertNotEqual(a.status, "offen")
        self.assertEqual(w.offen(T0 + timedelta(minutes=60)), [])

    def test_verspaetetes_ergebnis_einmalig_mit_gueltigem_token(self):
        w = V.Warteschlange()
        a = w.anfragen("admin1", "ZOE STAR", T0)
        tok = w.uebernehmen(a.id, T0)
        spaet = T0 + timedelta(minutes=5)
        self.assertEqual(w.ergebnis(a.id, tok, "ok", spaet, **ERG), 200)
        self.assertEqual(a.status, "ok")
        self.assertEqual(w.ergebnis(a.id, tok, "leer", spaet, treffer=[], has_more=False), 409)  # nur einmal
        self.assertEqual(w.ergebnis(a.id, tok, "ok", spaet, **ERG), 200)  # identische Wiederholung idempotent
        self.assertEqual(a.status, "ok")

    def test_falscher_token_abgelehnt(self):
        w = V.Warteschlange()
        a = w.anfragen("admin1", "ZOE STAR", T0)
        w.uebernehmen(a.id, T0)
        self.assertEqual(w.ergebnis(a.id, "falsch", "ok", T0, **ERG), 409)
        self.assertEqual(a.status, "in_arbeit")


class Neuanfrage(unittest.TestCase):
    def test_nur_nach_endzustand_und_mit_neuem_token(self):
        w = V.Warteschlange()
        alt = w.anfragen("admin1", "ZOE STAR", T0)
        tok_alt = w.uebernehmen(alt.id, T0)
        # alter Auftrag noch in_arbeit: neuer Klick liefert DENSELBEN Auftrag (kein zweiter Abruf)
        self.assertIs(w.anfragen("admin1", "zoe star ", T0), alt)
        w.fristen(T0 + timedelta(minutes=4))  # alter Auftrag -> unklar (uebernahme_frist), Endzustand
        neu = w.anfragen("admin1", "ZOE STAR", T0 + timedelta(minutes=4))
        self.assertIsNot(neu, alt)
        self.assertNotEqual(neu.id, alt.id)
        self.assertEqual(neu.status, "offen")
        tok_neu = w.uebernehmen(neu.id, T0 + timedelta(minutes=4))
        self.assertNotEqual(tok_neu, tok_alt)

    def test_vertrag_altes_token_aendert_neuen_auftrag_nicht(self):
        w = V.Warteschlange()
        alt = w.anfragen("admin1", "ZOE STAR", T0)
        tok_alt = w.uebernehmen(alt.id, T0)
        t1 = T0 + timedelta(minutes=4)
        w.fristen(t1)
        neu = w.anfragen("admin1", "ZOE STAR", t1)
        tok_neu = w.uebernehmen(neu.id, t1)
        # verspaetetes Ergebnis mit altem Token: gegen den NEUEN Auftrag -> 409, neuer bleibt unveraendert
        self.assertEqual(w.ergebnis(neu.id, tok_alt, "ok", t1, **ERG), 409)
        self.assertEqual((neu.status, neu.ergebnis), ("in_arbeit", None))
        # gegen den ALTEN Auftrag: einmalig erlaubt, aendert aber nur den alten
        self.assertEqual(w.ergebnis(alt.id, tok_alt, "ok", t1, **ERG), 200)
        self.assertEqual(alt.status, "ok")
        self.assertEqual((neu.status, neu.ergebnis), ("in_arbeit", None))
        # der neue Auftrag schliesst nur mit seinem eigenen Token
        self.assertEqual(w.ergebnis(neu.id, tok_neu, "leer", t1, treffer=[], has_more=False), 200)
        self.assertEqual(neu.status, "leer")

    def test_kein_automatischer_zweiter_versuch(self):
        w = V.Warteschlange()
        a = w.anfragen("admin1", "ZOE STAR", T0)
        w.uebernehmen(a.id, T0)
        w.fristen(T0 + timedelta(minutes=4))
        self.assertEqual(w.offen(T0 + timedelta(minutes=5)), [])  # ohne neuen Klick entsteht nichts
        self.assertEqual(len(w.auftraege), 1)

    def test_offen_abgelaufen_ist_endzustand(self):
        w = V.Warteschlange()
        a = w.anfragen("admin1", "ZOE STAR", T0)
        w.fristen(T0 + timedelta(minutes=16))
        self.assertEqual(a.status, "abgelaufen")
        self.assertIsNone(w.uebernehmen(a.id, T0 + timedelta(minutes=16)))

    def test_ungueltige_suche_und_limit(self):
        w = V.Warteschlange()
        self.assertEqual(w.anfragen("admin1", "ab", T0).status, "ungueltig")
        for i in range(V.MAX_OFFEN_JE_ADMIN):
            w.anfragen("admin1", f"suche{i}", T0)
        with self.assertRaises(ValueError):
            w.anfragen("admin1", "noch eine", T0)


if __name__ == "__main__":
    unittest.main(verbosity=1)
