# -*- coding: utf-8 -*-
"""Vertragstests Agentursuche (Weg b). Kein Netz, keine Datenbank.
Aufruf: cd tools && python -B test_euler_agentursuche_vertrag.py"""
import unittest
from datetime import datetime, timedelta, timezone

import euler_agentursuche_vertrag as V

T0 = datetime(2026, 12, 23, 20, 0, 0, tzinfo=timezone.utc)
ERG = dict(treffer=[{"agency_id": "5", "name": "A"}], has_more=False)
A1 = V.Berechtigung("admin1", "admin", frozenset({"DE", "FR"}))
A2 = V.Berechtigung("admin2", "admin", frozenset({"DE", "FR"}))


class Uebernahmefrist(unittest.TestCase):
    def test_frist_endet_mit_grund_uebernahme_frist(self):
        w = V.Warteschlange()
        a = w.anfragen(A1, "ZOE STAR", T0)
        self.assertIsNotNone(w.uebernehmen(a.id, T0))
        w.fristen(T0 + timedelta(minutes=3, seconds=1))
        self.assertEqual((a.status, a.grund), ("unklar", "uebernahme_frist"))

    def test_nie_zurueck_auf_offen(self):
        w = V.Warteschlange()
        a = w.anfragen(A1, "ZOE STAR", T0)
        w.uebernehmen(a.id, T0)
        for minuten in (4, 10, 60):
            w.fristen(T0 + timedelta(minutes=minuten))
            self.assertNotEqual(a.status, "offen")
        self.assertEqual(w.offen(T0 + timedelta(minutes=60)), [])

    def test_verspaetetes_ergebnis_einmalig_mit_gueltigem_token(self):
        w = V.Warteschlange()
        a = w.anfragen(A1, "ZOE STAR", T0)
        tok = w.uebernehmen(a.id, T0)
        spaet = T0 + timedelta(minutes=5)
        self.assertEqual(w.ergebnis(a.id, tok, "ok", spaet, **ERG), 200)
        self.assertEqual(a.status, "ok")
        self.assertEqual(w.ergebnis(a.id, tok, "leer", spaet, treffer=[], has_more=False), 409)  # nur einmal
        self.assertEqual(w.ergebnis(a.id, tok, "ok", spaet, **ERG), 200)  # identische Wiederholung idempotent
        self.assertEqual(a.status, "ok")

    def test_falscher_token_abgelehnt(self):
        w = V.Warteschlange()
        a = w.anfragen(A1, "ZOE STAR", T0)
        w.uebernehmen(a.id, T0)
        self.assertEqual(w.ergebnis(a.id, "falsch", "ok", T0, **ERG), 409)
        self.assertEqual(a.status, "in_arbeit")


class Neuanfrage(unittest.TestCase):
    def test_nur_nach_endzustand_und_mit_neuem_token(self):
        w = V.Warteschlange()
        alt = w.anfragen(A1, "ZOE STAR", T0)
        tok_alt = w.uebernehmen(alt.id, T0)
        # alter Auftrag noch in_arbeit: neuer Klick liefert DENSELBEN Auftrag (kein zweiter Abruf)
        self.assertIs(w.anfragen(A1, "zoe star ", T0), alt)
        w.fristen(T0 + timedelta(minutes=4))  # alter Auftrag -> unklar (uebernahme_frist), Endzustand
        neu = w.anfragen(A1, "ZOE STAR", T0 + timedelta(minutes=4))
        self.assertIsNot(neu, alt)
        self.assertNotEqual(neu.id, alt.id)
        self.assertEqual(neu.status, "offen")
        tok_neu = w.uebernehmen(neu.id, T0 + timedelta(minutes=4))
        self.assertNotEqual(tok_neu, tok_alt)

    def test_vertrag_altes_token_aendert_neuen_auftrag_nicht(self):
        w = V.Warteschlange()
        alt = w.anfragen(A1, "ZOE STAR", T0)
        tok_alt = w.uebernehmen(alt.id, T0)
        t1 = T0 + timedelta(minutes=4)
        w.fristen(t1)
        neu = w.anfragen(A1, "ZOE STAR", t1)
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
        a = w.anfragen(A1, "ZOE STAR", T0)
        w.uebernehmen(a.id, T0)
        w.fristen(T0 + timedelta(minutes=4))
        self.assertEqual(w.offen(T0 + timedelta(minutes=5)), [])  # ohne neuen Klick entsteht nichts
        self.assertEqual(len(w.auftraege), 1)

    def test_offen_abgelaufen_ist_endzustand(self):
        w = V.Warteschlange()
        a = w.anfragen(A1, "ZOE STAR", T0)
        w.fristen(T0 + timedelta(minutes=16))
        self.assertEqual(a.status, "abgelaufen")
        self.assertIsNone(w.uebernehmen(a.id, T0 + timedelta(minutes=16)))

    def test_ungueltige_suche_und_limit(self):
        w = V.Warteschlange()
        # wie SQL 0090: ungueltiger Suchtext wird ohne Auftrag abgelehnt
        with self.assertRaises(ValueError):
            w.anfragen(A1, "ab", T0)
        self.assertEqual(w.auftraege, {})
        for i in range(V.MAX_OFFEN_JE_ADMIN):
            w.anfragen(A1, f"suche{i}", T0)
        with self.assertRaises(ValueError):
            w.anfragen(A1, "noch eine", T0)


class Ui0514(unittest.TestCase):
    """Entscheidung Bauleitung UI-0514."""

    def _fertig(self, w, admin, query, status, t, bereich="DE", **erg):
        a = w.anfragen(admin, query, t, bereich=bereich)
        tok = w.uebernehmen(a.id, t)
        self.assertEqual(w.ergebnis(a.id, tok, status, t, messzeit=t, **erg), 200)
        return a

    def test_aufbewahrung_30_tage_automatisch_geloescht(self):
        w = V.Warteschlange()
        a = self._fertig(w, A1, "ZOE STAR", "ok", T0, **ERG)
        w.bereinigen(T0 + timedelta(days=29, hours=23))
        self.assertIn(a.id, w.auftraege)
        w.bereinigen(T0 + timedelta(days=30, seconds=1))
        self.assertNotIn(a.id, w.auftraege)

    def test_wiederverwendung_unter_24h_nur_ok_und_leer(self):
        for status, erg in (("ok", ERG), ("leer", dict(treffer=[], has_more=False))):
            with self.subTest(status=status):
                w = V.Warteschlange()
                a = self._fertig(w, A1, "ZOE STAR", status, T0, **erg)
                b = w.anfragen(A2, " zoe star", T0 + timedelta(hours=23), bereich="DE")
                self.assertIs(b, a)  # wiederverwendet, kein neuer Abruf
                self.assertEqual(b.messzeit, T0)  # Messzeit sichtbar
                c = w.anfragen(A2, "ZOE STAR", T0 + timedelta(hours=24, seconds=1), bereich="DE")
                self.assertIsNot(c, a)  # nach 24 h neuer Auftrag

    def test_keine_wiederverwendung_bei_anderen_endzustaenden(self):
        # seit DIREKTPRUEFUNG-0545 mit zulaessigem Grund je Status
        gruende = {"unklar": "ausgang_unklar", "fehler": "api_error", "abgelehnt": "zugang_abgelehnt",
                   "limitiert": "kontingent_euler", "gesperrt": "halt"}
        for status, grund in gruende.items():
            with self.subTest(status=status):
                w = V.Warteschlange()
                a = self._fertig(w, A1, "ZOE STAR", status, T0, grund=grund)
                self.assertIsNot(w.anfragen(A1, "ZOE STAR", T0 + timedelta(minutes=1), bereich="DE"), a)

    def test_keine_wiederverwendung_in_anderem_bereich(self):
        w = V.Warteschlange()
        a = self._fertig(w, A1, "ZOE STAR", "ok", T0, **ERG)
        self.assertIsNot(w.anfragen(A1, "ZOE STAR", T0 + timedelta(hours=1), bereich="FR"), a)

    def test_nur_agentur_id_und_name(self):
        w = V.Warteschlange()
        a = w.anfragen(A1, "ZOE STAR", T0)
        tok = w.uebernehmen(a.id, T0)
        for schlecht in ([{"agency_id": "5", "name": "A", "contact": "x"}],  # Zusatzfeld
                         [{"agency_id": "5a", "name": "A"}],  # ID nicht nur Ziffern
                         [{"agency_id": "5", "name": ""}],  # leerer Name
                         [{"agency_id": "5", "name": "A\nB"}],  # nicht druckbar
                         [{"agency_id": str(i), "name": "A"} for i in range(1, 27)]):  # mehr als 25
            self.assertEqual(w.ergebnis(a.id, tok, "ok", T0, treffer=schlecht, has_more=False), 409)
        self.assertEqual(a.status, "in_arbeit")
        self.assertEqual(w.ergebnis(a.id, tok, "ok", T0, **ERG), 200)

    def test_kein_suchtext_im_verlauf(self):
        w = V.Warteschlange()
        a = self._fertig(w, A1, "ZOE STAR", "ok", T0, **ERG)
        self.assertNotIn("ZOE", repr(a.verlauf))
        self.assertNotIn("zoe", repr(a.verlauf))


class Direktpruefung0545(unittest.TestCase):
    """Bauleitung DIREKTPRUEFUNG-0545 Punkt 3."""

    def _auftrag(self, w, t=T0, wer=A1, bereich="DE"):
        a = w.anfragen(wer, "ZOE STAR", t, bereich=bereich)
        return a, w.uebernehmen(a.id, t)

    # 1) leere Liste, Messzeit getrennt vom Eingang, Wiederverwendung nur mit gueltiger Messzeit
    def test_ohne_treffer_einheitlich_leere_liste(self):
        for status, grund in (("leer", None), ("unklar", "ausgang_unklar"), ("fehler", "api_error"),
                              ("gesperrt", "halt"), ("abgelehnt", "zugang_abgelehnt")):
            with self.subTest(status=status):
                w = V.Warteschlange()
                a, tok = self._auftrag(w)
                has_more = False if status == "leer" else None
                self.assertEqual(w.ergebnis(a.id, tok, status, T0, grund=grund, treffer=None, has_more=has_more,
                                            messzeit=T0), 200)
                self.assertEqual(a.ergebnis["treffer"], [])

    def test_messzeit_und_eingang_getrennt(self):
        w = V.Warteschlange()
        a, tok = self._auftrag(w)
        mess = T0 + timedelta(seconds=10)
        eingang = T0 + timedelta(seconds=40)
        self.assertEqual(w.ergebnis(a.id, tok, "ok", eingang, messzeit=mess, **ERG), 200)
        self.assertEqual((a.messzeit, a.eingang_at), (mess, eingang))

    def test_wiederverwendung_nur_mit_gueltiger_messzeit(self):
        for messzeit in (None, T0 + timedelta(minutes=5), T0 - timedelta(hours=1), "T0"):  # fehlt/Zukunft/vor Anfrage/Typ
            with self.subTest(messzeit=messzeit):
                w = V.Warteschlange()
                a, tok = self._auftrag(w)
                code = w.ergebnis(a.id, tok, "ok", T0 + timedelta(seconds=1), messzeit=messzeit, **ERG)
                if code == 200:  # angenommen, aber ohne gueltige Messzeit nicht wiederverwendbar
                    self.assertIsNot(w.anfragen(A1, "ZOE STAR", T0 + timedelta(minutes=1), bereich="DE"), a)

    def test_wiederverwendung_alter_nach_messzeit(self):
        w = V.Warteschlange()
        a, tok = self._auftrag(w)
        w.ergebnis(a.id, tok, "ok", T0 + timedelta(minutes=2), messzeit=T0, **ERG)  # Eingang spaeter als Messung
        self.assertIs(w.anfragen(A1, "ZOE STAR", T0 + timedelta(hours=23, minutes=59), bereich="DE"), a)
        self.assertIsNot(w.anfragen(A1, "ZOE STAR", T0 + timedelta(hours=24), bereich="DE"), a)

    # 2) Rolle und Markt serverseitig, Admin-Antwort ohne Token/Interna, Gruende je Status, Frist nur Server
    def test_rolle_und_markt_serverseitig(self):
        w = V.Warteschlange()
        with self.assertRaises(PermissionError):
            w.anfragen(V.Berechtigung("u1", "viewer", frozenset({"DE"})), "ZOE STAR", T0, bereich="DE")
        with self.assertRaises(PermissionError):
            w.anfragen(V.Berechtigung("u2", "admin", frozenset({"FR"})), "ZOE STAR", T0, bereich="DE")
        a = w.anfragen(A1, "ZOE STAR", T0, bereich="DE")
        with self.assertRaises(PermissionError):
            w.admin_ansicht(a.id, V.Berechtigung("u2", "admin", frozenset({"FR"})), T0)

    def test_admin_antwort_ohne_token_und_interna(self):
        w = V.Warteschlange()
        a, tok = self._auftrag(w)
        w.ergebnis(a.id, tok, "ok", T0, messzeit=T0, **ERG)
        antwort = w.admin_ansicht(a.id, A1, T0)
        self.assertEqual(set(antwort), {"id", "status", "grund", "treffer", "has_more", "messzeit", "angefragt_at",
                                        "bereich", "hinweis"})
        self.assertNotIn(tok, repr(antwort))
        self.assertIsInstance(antwort["treffer"], list)
        for t_ in antwort["treffer"]:
            self.assertEqual(set(t_), {"agency_id", "name"})
        self.assertIn("kein Nachweis einer Mitgliedschaft", antwort["hinweis"])

    def test_gruende_je_status(self):
        for status, grund, erwartet in (("gesperrt", "halt", 200), ("gesperrt", "erfunden", 409),
                                        ("unklar", "ausgang_unklar", 200), ("unklar", "uebernahme_frist", 409),
                                        ("ok", "halt", 409), ("fehler", "api_error", 200), ("fehler", None, 409),
                                        ("limitiert", "kontingent_euler", 200), ("abgelehnt", "zugang_abgelehnt", 200)):
            with self.subTest(status=status, grund=grund):
                w = V.Warteschlange()
                a, tok = self._auftrag(w)
                erg = ERG if status == "ok" else {}
                self.assertEqual(w.ergebnis(a.id, tok, status, T0, grund=grund, messzeit=T0, **erg), erwartet)

    def test_uebernahmefrist_stellt_nur_der_server_fest(self):
        w = V.Warteschlange()
        a, tok = self._auftrag(w)
        # Haupt-PC darf "uebernahme_frist" nicht melden (409), nur der Server setzt sie
        self.assertEqual(w.ergebnis(a.id, tok, "unklar", T0, grund="uebernahme_frist"), 409)
        self.assertEqual(a.status, "in_arbeit")
        w.fristen(T0 + timedelta(minutes=4))
        self.assertEqual((a.status, a.grund), ("unklar", "uebernahme_frist"))

    # 3) Loeschung spaetestens 30 Tage ab Anfrage, automatisch, Grenztest
    def test_loeschung_grenze_30_tage_automatisch(self):
        w = V.Warteschlange()
        a, tok = self._auftrag(w)
        w.ergebnis(a.id, tok, "ok", T0, messzeit=T0, **ERG)
        w.offen(T0 + timedelta(days=30) - timedelta(seconds=1))  # beliebige Operation, kein expliziter Aufruf
        self.assertIn(a.id, w.auftraege)
        w.offen(T0 + timedelta(days=30))  # genau 30 Tage: spaetestens jetzt geloescht
        self.assertNotIn(a.id, w.auftraege)

    def test_loeschung_auch_bei_admin_ansicht(self):
        w = V.Warteschlange()
        a, tok = self._auftrag(w)
        with self.assertRaises(KeyError):
            w.admin_ansicht(a.id, A1, T0 + timedelta(days=30, seconds=1))

    def test_bezeichnung_quelle_und_keine_kontakte(self):
        self.assertEqual(V.TREFFER_QUELLE, "euler_agency_catalog.name")
        w = V.Warteschlange()
        a, tok = self._auftrag(w)
        for schlecht in ({"agency_id": "5", "name": "A", "display_name": "B"},
                         {"agency_id": "5", "name": "A", "contact": "x@y"}):
            self.assertEqual(w.ergebnis(a.id, tok, "ok", T0, messzeit=T0, treffer=[schlecht], has_more=False), 409)


class Loeschlauf(unittest.TestCase):
    """Zeitgesteuerter Serverlauf: loescht ohne jede Nutzung rechtzeitig, auch bei Taktabstand und einem
    ausgefallenen Lauf (Hinweis Oberchat zu e848b28)."""

    def test_schwelle_mit_vorlauf(self):
        # zwei Taktabstaende plus Puffer vor der 30-Tage-Grenze
        self.assertLessEqual(V.LOESCH_SCHWELLE + 2 * V.LOESCH_TAKT, V.AUFBEWAHRUNG)

    def test_ohne_operation_rechtzeitig_weg_auch_bei_ausfall(self):
        # fuer jede Phase des Taktes: Laeufe alle LOESCH_TAKT, der erste Lauf nach Erreichen der Schwelle faellt
        # aus; der naechste muss loeschen, und zwar spaetestens 30 Tage nach der Anfrage. Keine andere Operation.
        schritt = timedelta(minutes=30)
        phase = timedelta(0)
        while phase < V.LOESCH_TAKT:
            with self.subTest(phase=str(phase)):
                w = V.Warteschlange()
                a = w.anfragen(A1, "ZOE STAR", T0)
                lauf = T0 + phase
                ausgefallen = False
                geloescht_um = None
                while lauf - T0 <= V.AUFBEWAHRUNG + V.LOESCH_TAKT:
                    if not ausgefallen and lauf - a.angefragt_at >= V.LOESCH_SCHWELLE:
                        ausgefallen = True  # genau dieser Lauf faellt aus (schlimmster Fall)
                    else:
                        w.loeschlauf(lauf)
                        if a.id not in w.auftraege and geloescht_um is None:
                            geloescht_um = lauf
                    lauf += V.LOESCH_TAKT
                self.assertIsNotNone(geloescht_um)
                self.assertLessEqual(geloescht_um - T0, V.AUFBEWAHRUNG)
            phase += schritt

    def test_loeschlauf_loescht_nicht_zu_frueh(self):
        w = V.Warteschlange()
        a = w.anfragen(A1, "ZOE STAR", T0)
        w.loeschlauf(T0 + V.LOESCH_SCHWELLE - timedelta(seconds=1))
        self.assertIn(a.id, w.auftraege)
        w.loeschlauf(T0 + V.LOESCH_SCHWELLE)
        self.assertNotIn(a.id, w.auftraege)

    def test_ueberwachung_letzter_lauf(self):
        w = V.Warteschlange()
        self.assertFalse(w.loeschlauf_ueberfaellig(T0))  # noch nie gelaufen gilt ab Start als frisch
        w.loeschlauf(T0)
        self.assertFalse(w.loeschlauf_ueberfaellig(T0 + 2 * V.LOESCH_TAKT))
        self.assertTrue(w.loeschlauf_ueberfaellig(T0 + 2 * V.LOESCH_TAKT + timedelta(seconds=1)))


class Doppelt00(unittest.TestCase):
    def test_doppelte_agency_id_abgelehnt(self):
        w = V.Warteschlange()
        a = w.anfragen(A1, "ZOE STAR", T0)
        tok = w.uebernehmen(a.id, T0)
        doppelt = [{"agency_id": "5", "name": "A"}, {"agency_id": "5", "name": "B"}]
        self.assertEqual(w.ergebnis(a.id, tok, "ok", T0, treffer=doppelt, has_more=False), 409)
        gleich = [{"agency_id": "5", "name": "A"}, {"agency_id": "5", "name": "A"}]
        self.assertEqual(w.ergebnis(a.id, tok, "ok", T0, treffer=gleich, has_more=False), 409)


if __name__ == "__main__":
    unittest.main(verbosity=1)
