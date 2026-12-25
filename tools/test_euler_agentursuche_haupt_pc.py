# -*- coding: utf-8 -*-
"""Tests Haupt-PC-Modul Agentursuche. Kein Netz, keine DB: Server und Suche sind Attrappen.
Aufruf: cd tools && python -B test_euler_agentursuche_haupt_pc.py"""
import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

import euler_agentursuche_haupt_pc as H

T0 = datetime(2026, 12, 25, 6, 0, 0, tzinfo=timezone.utc)


class Server:
    """Attrappe der Sync-Endpunkte (Form laut Vertrag)."""

    def __init__(self, items, ergebnis_fehler=0):
        self.items = list(items)
        self.uebernommen, self.gemeldet = [], []
        self.ergebnis_fehler = ergebnis_fehler
        self.offen_aufrufe = 0

    def offen(self):
        self.offen_aufrufe += 1
        return {"items": [{"id": i, "query": f"suche {i}", "gueltig_bis": "x"} for i in self.items],
                "count": len(self.items)}

    def uebernahme(self, auftrag_id):
        self.uebernommen.append(auftrag_id)
        return {"code": 200, "id": auftrag_id, "token": "tok-" + auftrag_id}

    def ergebnis(self, auftrag_id, token, payload):
        if self.ergebnis_fehler > 0:
            self.ergebnis_fehler -= 1
            raise ConnectionError("sync weg")
        self.gemeldet.append((auftrag_id, token, payload))
        return {"code": 200}


def suche_mit(zustaende):
    aufrufe = []

    def suche(client, query):
        aufrufe.append(query)
        z = zustaende[len(aufrufe) - 1] if len(aufrufe) <= len(zustaende) else ("empty", ((), False))
        return z
    suche.aufrufe = aufrufe
    return suche


class Basis(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.spool = H.Spool(Path(self.tmp.name) / "agentursuche_spool.json")
        self.an = mock.patch.object(H, "AGENTURSUCHE_AKTIV", True)
        self.an.start()
        self.kat = mock.patch.object(H.R, "KATALOGE_AKTIV", True)
        self.kat.start()

    def tearDown(self):
        self.an.stop()
        self.kat.stop()
        self.tmp.cleanup()

    def lauf(self, server, suche):
        return H.lauf(server, client=object(), spool=self.spool, uhr=lambda: T0, suche=suche)


class Schalter(Basis):
    def test_aus_nimmt_keinen_auftrag(self):
        for modul, attr in ((H, "AGENTURSUCHE_AKTIV"), (H.R, "KATALOGE_AKTIV")):
            with self.subTest(attr=attr), mock.patch.object(modul, attr, False):
                s = Server(["a"])
                self.assertEqual(self.lauf(s, suche_mit([]))["zustand"], "aus")
                self.assertEqual((s.offen_aufrufe, s.uebernommen), (0, []))


class Ablauf(Basis):
    def test_hoechstens_drei_je_lauf(self):
        s = Server(["a", "b", "c", "d", "e"])
        suche = suche_mit([])
        self.lauf(s, suche)
        self.assertEqual(len(s.uebernommen), 3)
        self.assertEqual(len(suche.aufrufe), 3)

    def test_zuordnung_der_zustaende(self):
        faelle = [
            (("ok", ((("5", "Agentur A"),), True)), "ok", None),
            (("empty", ((), False)), "leer", None),
            (("denied", None), "abgelehnt", "zugang_abgelehnt"),
            (("limited", None), "limitiert", "kontingent_euler"),
            (("client_error", None), "unklar", "ausgang_unklar"),
            (("gesperrt_kontingent_erschoepft", None), "gesperrt", "kontingent_erschoepft"),
            (("gesperrt_halt", None), "gesperrt", "halt"),
            (("aus", None), "gesperrt", "aus"),
            (("invalid", None), "fehler", "invalid"),
            (("api_error", None), "fehler", "api_error"),
            (("invalid_query", None), "ungueltig", "parameter_ungueltig"),
            (("irgendwas", None), "unklar", "ausgang_unklar"),  # unbekannt -> vorsichtig unklar
        ]
        for zustand, status, grund in faelle:
            with self.subTest(zustand=zustand[0]):
                self.assertEqual(H.zuordnen(zustand[0]), (status, grund))

    def test_meldung_inhalt_und_messzeit(self):
        s = Server(["a", "b"])
        self.lauf(s, suche_mit([("ok", ((("5", "Agentur A"),), True)), ("denied", None)]))
        (_, tok_a, p_a) = s.gemeldet[0]
        self.assertEqual(tok_a, "tok-a")
        self.assertEqual(p_a, {"status": "ok", "grund": None, "treffer": [{"agency_id": "5", "name": "Agentur A"}],
                               "has_more": True, "messzeit": T0.isoformat()})
        (_, _, p_b) = s.gemeldet[1]
        self.assertEqual(p_b, {"status": "abgelehnt", "grund": "zugang_abgelehnt", "treffer": [], "has_more": None,
                               "messzeit": None})

    def test_halt_stoppt_weitere_auftraege(self):
        for haltzustand in ("denied", "limited", "client_error", "gesperrt_halt", "gesperrt_belegt"):
            with self.subTest(z=haltzustand):
                s = Server(["a", "b", "c"])
                suche = suche_mit([(haltzustand, None)])
                erg = self.lauf(s, suche)
                self.assertEqual(len(suche.aufrufe), 1)
                self.assertEqual(s.uebernommen, ["a"])  # b und c werden nicht uebernommen
                self.assertTrue(erg["halt"])

    def test_kein_suchtext_im_ergebnis_oder_spool(self):
        s = Server(["a"], ergebnis_fehler=1)
        self.lauf(s, suche_mit([("empty", ((), False))]))
        self.assertNotIn("suche a", (Path(self.tmp.name) / "agentursuche_spool.json").read_text(encoding="utf-8"))


class SpoolWeg(Basis):
    def test_melden_wird_wiederholt_nie_die_abfrage(self):
        s = Server(["a"], ergebnis_fehler=1)
        suche = suche_mit([("ok", ((("5", "A"),), False))])
        self.lauf(s, suche)
        self.assertEqual(s.gemeldet, [])
        self.assertEqual(len(self.spool.offen()), 1)
        s.items = ["a"]  # Eine veraltete Liste darf auch nach der Wiederholung keinen neuen Abruf starten.
        self.lauf(s, suche)
        self.assertEqual(len(suche.aufrufe), 1)  # keine zweite Euler-Abfrage
        self.assertEqual([g[0] for g in s.gemeldet], ["a"])
        self.assertEqual(self.spool.offen(), [])

    def test_spool_vor_dem_melden_geschrieben(self):
        s = Server(["a"])
        gesehen = {}
        alt = s.ergebnis

        def ergebnis(auftrag_id, token, payload):
            gesehen["spool"] = [e["id"] for e in self.spool.offen()]
            return alt(auftrag_id, token, payload)
        s.ergebnis = ergebnis
        self.lauf(s, suche_mit([("empty", ((), False))]))
        self.assertEqual(gesehen["spool"], ["a"])  # schon gespoolt, bevor gemeldet wird
        self.assertEqual(self.spool.offen(), [])

    def test_409_entfernt_eintrag_ohne_wiederholung(self):
        s = Server(["a"])
        s.ergebnis = lambda i, t, p: {"code": 409}
        r = self.lauf(s, suche_mit([]))
        self.assertEqual((r["zustand"], r["gemeldet"], r["konflikte"]), ("meldung_abgelehnt", 0, 1))
        self.assertEqual(self.spool.offen(), [])

    def test_uebernahme_falscher_auftrag_und_abbruch_der_suche(self):
        suche = suche_mit([])
        s = Server(["a", "b"])
        s.uebernahme = lambda i: {"code": 200, "id": "anderer", "token": "t"}
        self.assertTrue(self.lauf(s, suche)["halt"])
        self.assertFalse(suche.aufrufe)
        s = Server(["a", "b"])
        r = self.lauf(s, mock.Mock(side_effect=TimeoutError()))
        self.assertTrue(r["halt"])
        self.assertEqual(s.uebernommen, ["a"])
        self.assertEqual(s.gemeldet[0][2]["status"], "unklar")

    def test_kaputter_spool_blockiert_lauf(self):
        (Path(self.tmp.name) / "agentursuche_spool.json").write_text("{kaputt", encoding="utf-8")
        s = Server(["a"])
        erg = self.lauf(s, suche_mit([]))
        self.assertEqual(erg["zustand"], "spool_unlesbar")
        self.assertEqual(s.uebernommen, [])


class Token(Basis):
    """Oberchat Punkt 4: Uebernahme-Token verschwindet nach bestaetigter Meldung aus dem Spool und gelangt nie
    in Protokolle oder die Lauf-Zusammenfassung; nicht bestaetigte Meldungen bleiben erhalten."""

    def _spooltext(self):
        p = Path(self.tmp.name) / "agentursuche_spool.json"
        return p.read_text(encoding="utf-8") if p.exists() else ""

    def test_token_weg_nach_bestaetigung(self):
        s = Server(["a"])
        erg = self.lauf(s, suche_mit([("empty", ((), False))]))
        self.assertNotIn("tok-a", self._spooltext())
        self.assertNotIn("tok-a", json.dumps(erg))

    def test_token_bleibt_nur_bis_zur_bestaetigung(self):
        s = Server(["a"], ergebnis_fehler=1)
        erg = self.lauf(s, suche_mit([("empty", ((), False))]))
        self.assertIn("tok-a", self._spooltext())  # unbestaetigt: bleibt fuer die Wiederholung
        self.assertNotIn("tok-a", json.dumps(erg))
        s.items = []
        erg2 = self.lauf(s, suche_mit([]))
        self.assertNotIn("tok-a", self._spooltext())  # nach Bestaetigung weg
        self.assertNotIn("tok-a", json.dumps(erg2))

    def test_token_nie_im_protokoll(self):
        import logging
        with self.assertLogs(level="DEBUG") as log:
            logging.getLogger().debug("start")  # Protokoll sicher vorhanden
            s = Server(["a", "b"], ergebnis_fehler=1)
            self.lauf(s, suche_mit([("empty", ((), False)), ("ok", ((("5", "A"),), False))]))
        self.assertNotIn("tok-", "\n".join(log.output))

    def test_unbestaetigte_bleiben_bei_409_anderer(self):
        s = Server(["a", "b"])
        antworten = iter([ConnectionError("weg"), {"code": 200}])

        def ergebnis(i, t, p):
            a = next(antworten)
            if isinstance(a, Exception):
                raise a
            return a
        s.ergebnis = ergebnis
        self.lauf(s, suche_mit([("empty", ((), False)), ("empty", ((), False))]))
        self.assertEqual([e["id"] for e in self.spool.offen()], ["a"])


class Konsistenz00(unittest.TestCase):
    """00 zu 4f69203 Punkt 1: Sperrcodes und Serverliste muessen zusammenpassen, sonst 409 und Verlust."""

    def test_jede_sperre_ergibt_zulaessigen_grund(self):
        import euler_agentursuche_vertrag as V
        for code in sorted(H.R.SPERR_CODES):
            with self.subTest(code=code):
                status, grund = H.zuordnen("gesperrt_" + code)
                self.assertIn(grund, V.GRUENDE[status])
        for zustand in ("aus", "unverified_code", "invalid_query", "ok", "empty", "denied", "limited",
                        "client_error", "invalid", "api_error", "http_error", "conflict", "irgendwas"):
            with self.subTest(zustand=zustand):
                status, grund = H.zuordnen(zustand)
                self.assertIn(grund, V.GRUENDE[status])

    def test_sql_gesperrt_liste_gleich_modell(self):
        import re
        import euler_agentursuche_vertrag as V
        sql = (Path(__file__).resolve().parent.parent / "supabase" / "entwurf"
               / "0090_euler_agentursuche_ENTWURF.sql").read_text(encoding="utf-8")
        block = re.search(r"when 'gesperrt' then p_grund in \((.*?)\)", sql, re.S).group(1)
        self.assertEqual(set(re.findall(r"'([a-z0-9_]+)'", block)), set(V.GRUENDE["gesperrt"]))


class Zugang(Basis):
    def test_leerlauf_und_abgewiesene_auftraege_loeschen_keinen_halt(self):
        s = Server(["a"])
        s.zustaende = []
        s.zustand = lambda p: s.zustaende.append(p) or {"code": 200}
        self.lauf(s, suche_mit([("denied", None)]))
        s.items = []
        self.lauf(s, suche_mit([]))
        s.items = ["b"]
        self.lauf(s, suche_mit([("invalid_query", None)]))
        s.uebernahme = lambda i: {"code": 409}
        self.lauf(s, suche_mit([]))
        self.assertEqual([z["zugang"] for z in s.zustaende], ["halt"])

    def test_nachmeldung_allein_belegt_keine_bereitschaft(self):
        s = Server([], ergebnis_fehler=0)
        s.zustand = mock.Mock()
        self.spool.hinzufuegen("a", "tok-a", {"status": "leer", "treffer": []})
        self.assertEqual(self.lauf(s, suche_mit([]))["gemeldet"], 1)
        s.zustand.assert_not_called()

    def test_halt_wird_gemeldet(self):
        s = Server(["a", "b"])
        s.zustaende = []
        s.zustand = lambda p: s.zustaende.append(p) or {"code": 200}
        self.lauf(s, suche_mit([("denied", None)]))
        self.assertEqual(s.zustaende, [{"zugang": "halt", "grund": "zugang_abgelehnt", "zeit": T0.isoformat()}])

    def test_kontingent_und_bereit(self):
        s = Server(["a"])
        s.zustaende = []
        s.zustand = lambda p: s.zustaende.append(p) or {"code": 200}
        self.lauf(s, suche_mit([("gesperrt_kontingent_erschoepft", None)]))
        self.assertEqual(s.zustaende[-1]["zugang"], "kontingent_erschoepft")
        s.items = ["b"]
        self.lauf(s, suche_mit([("empty", ((), False))]))
        self.assertEqual(s.zustaende[-1], {"zugang": "bereit", "grund": None, "zeit": T0.isoformat()})

    def test_meldefehler_aendert_lauf_nicht(self):
        s = Server(["a"])
        s.zustand = mock.Mock(side_effect=ConnectionError("weg"))
        self.assertEqual(self.lauf(s, suche_mit([("empty", ((), False))]))["zustand"], "fertig")

    def test_aus_meldet_nichts(self):
        with mock.patch.object(H, "AGENTURSUCHE_AKTIV", False):
            s = Server(["a"])
            s.zustand = mock.Mock()
            self.lauf(s, suche_mit([]))
            s.zustand.assert_not_called()


class Zeitzone(Basis):
    """00 zu 3613ded Punkt 2: zustand.zeit und ergebnis.messzeit nur mit Zeitzone (sonst 409 bzw. leer)."""

    def _zeiten(self, uhr):
        s = Server(["a"])
        s.zustaende = []
        s.zustand = lambda p: s.zustaende.append(p) or {"code": 200}
        H.lauf(s, client=object(), spool=self.spool, uhr=uhr, suche=suche_mit([("empty", ((), False))]))
        return [s.gemeldet[0][2]["messzeit"], s.zustaende[0]["zeit"]]

    def test_naive_uhr_ergibt_zeit_mit_zone(self):
        for z in self._zeiten(lambda: datetime(2026, 12, 25, 7, 0, 0)):
            self.assertIsNotNone(datetime.fromisoformat(z).utcoffset())

    def test_kaputte_uhr_ergibt_zeit_mit_zone(self):
        def kaputt():
            raise OSError("uhr weg")
        for z in self._zeiten(kaputt):
            self.assertIsNotNone(datetime.fromisoformat(z).utcoffset())

    def test_standarduhr_utc(self):
        self.assertEqual(H.uhr_utc().utcoffset().total_seconds(), 0)
        s = Server(["a"])
        H.lauf(s, client=object(), spool=self.spool, suche=suche_mit([("empty", ((), False))]))
        self.assertIsNotNone(datetime.fromisoformat(s.gemeldet[0][2]["messzeit"]).utcoffset())

    def test_aware_uhr_bleibt(self):
        self.assertEqual(self._zeiten(lambda: T0), [T0.isoformat(), T0.isoformat()])


class Groesse(Basis):
    """AGENTUR-0702: ein Ergebnis darf nie an der 40-kB-Grenze der Route scheitern und verworfen werden."""

    TREFFER = tuple((str(10**15 + i), "\U0001F600" * 256) for i in range(25))

    def _gesendet(self, s):
        aid, tok, payload = s.gemeldet[0]
        return payload, len(json.dumps({"id": aid, "token": tok, **payload}, ensure_ascii=False).encode("utf-8"))

    def test_volle_liste_mit_4_byte_zeichen_passt_ungekuerzt(self):
        s = Server(["a"])
        self.lauf(s, suche_mit([("ok", (self.TREFFER, False))]))
        payload, groesse = self._gesendet(s)
        self.assertLessEqual(groesse, H.MAX_ERGEBNIS_BYTES)  # UTF-8: ca. 27 KB statt ca. 78 KB mit Escapes
        self.assertEqual(len(payload["treffer"]), 25)
        self.assertFalse(payload["has_more"])

    def test_sicherheitsnetz_kuerzt_statt_zu_verwerfen(self):
        with mock.patch.object(H, "MAX_ERGEBNIS_BYTES", 10_000):
            s = Server(["a"])
            self.lauf(s, suche_mit([("ok", (self.TREFFER, False))]))
            payload, groesse = self._gesendet(s)
            self.assertLessEqual(groesse, 10_000)
        self.assertTrue(0 < len(payload["treffer"]) < 25)
        self.assertTrue(payload["has_more"])  # gekuerzt: weitere Treffer vorhanden
        self.assertEqual([t["agency_id"] for t in payload["treffer"]],
                         [k for k, _ in self.TREFFER[:len(payload["treffer"])]])
        self.assertEqual(self.spool.offen(), [])  # gemeldet, nichts verworfen oder haengen geblieben

    def test_kleine_liste_unveraendert(self):
        s = Server(["a"])
        self.lauf(s, suche_mit([("ok", ((("123", "Agentur Ä"),), False))]))
        self.assertEqual(s.gemeldet[0][2]["treffer"], [{"agency_id": "123", "name": "Agentur Ä"}])
        self.assertFalse(s.gemeldet[0][2]["has_more"])

    def test_413_des_adapters_laesst_ergebnis_im_spool(self):
        # echter Adapter mit Attrappen-Opener: Route lehnt mit 413 ab -> ausstehend, nie verworfen
        import io
        import urllib.error
        import euler_agentursuche_sync as SY

        class Opener:
            def open(self, req, timeout=None):
                if req.full_url.endswith("/ergebnis"):
                    raise urllib.error.HTTPError(req.full_url, 413, "x", {}, io.BytesIO(b"{}"))
                body = ({"items": [{"id": "a", "query": "q", "gueltig_bis": "x"}], "count": 1}
                        if "/offen" in req.full_url else {"code": 200, "id": "a", "token": "tok-a"})
                r = io.BytesIO(json.dumps(body).encode())
                r.status = 200
                return r
        srv = SY.SyncServer(basis="https://zoe.example", bearer_fn=lambda: "test-bearer", opener=Opener())
        srv.zustand = lambda p: {"code": 200}
        with mock.patch.object(SY, "SYNC_AKTIV", True):
            st = self.lauf(srv, suche_mit([("empty", ((), False))]))
        self.assertEqual((st["ausstehend"], st["konflikte"]), (1, 0))
        self.assertEqual([e["id"] for e in self.spool.offen()], ["a"])


class Sichtbar(Basis):
    """00: Admin und Sync lehnen Namen ohne sichtbares Zeichen ab (409 fuer das ganze Ergebnis) -> vorher verwerfen."""

    UNSICHTBAR = ("\u200b\u00a0", "\u200d", "\ufeff", "\u3000 ", "   ", "\u2028")

    def test_unsichtbare_treffer_verworfen_rest_bleibt(self):
        treffer = tuple((str(i + 1), n) for i, n in enumerate(self.UNSICHTBAR)) + (("99", "Agentur A"),)
        s = Server(["a"])
        self.lauf(s, suche_mit([("ok", (treffer, True))]))
        p = s.gemeldet[0][2]
        self.assertEqual((p["status"], p["grund"]), ("ok", None))
        self.assertEqual(p["treffer"], [{"agency_id": "99", "name": "Agentur A"}])
        self.assertTrue(p["has_more"])  # unveraendert

    def test_alle_unsichtbar_ergibt_fehlerzustand_nie_leer(self):
        treffer = tuple((str(i + 1), n) for i, n in enumerate(self.UNSICHTBAR))
        s = Server(["a"])
        st = self.lauf(s, suche_mit([("ok", (treffer, False))]))
        p = s.gemeldet[0][2]
        self.assertEqual((p["status"], p["grund"], p["treffer"], p["messzeit"]), ("fehler", "invalid", [], None))
        self.assertEqual(st["verworfen"], len(self.UNSICHTBAR))
        self.assertFalse(st["halt"])

    def test_einige_verworfen_zaehler_ohne_inhalt(self):
        s = Server(["a"])
        st = self.lauf(s, suche_mit([("ok", ((("1", "\u200b"), ("2", "Agentur A")), False))]))
        self.assertEqual(st["verworfen"], 1)
        self.assertEqual(s.gemeldet[0][2]["status"], "ok")
        self.assertNotIn("verworfen", s.gemeldet[0][2])  # nicht im Spool/Koerper

    def test_keiner_verworfen_zaehler_null(self):
        s = Server(["a"])
        st = self.lauf(s, suche_mit([("empty", ((), False))]))
        self.assertEqual((st["verworfen"], s.gemeldet[0][2]["status"]), (0, "leer"))

    def test_nur_mn_zeichen_unsichtbar_sichtbare_unveraendert(self):
        s = Server(["a"])
        st = self.lauf(s, suche_mit([("ok", ((("1", "\u034f"), ("2", "\ufe0f"), ("3", "A\ufe0f"), ("4", "1"),
                                                 ("5", "!"), ("6", "\u20ac")), False))]))
        self.assertEqual(s.gemeldet[0][2]["treffer"], [{"agency_id": "3", "name": "A\ufe0f"},
                                                      {"agency_id": "4", "name": "1"},
                                                      {"agency_id": "5", "name": "!"},
                                                      {"agency_id": "6", "name": "\u20ac"}])
        self.assertEqual(st["verworfen"], 2)

    def test_nur_mn_alle_verworfen_fehler(self):
        s = Server(["a"])
        self.lauf(s, suche_mit([("ok", ((("1", "\u034f\ufe0f"),), False))]))
        self.assertEqual((s.gemeldet[0][2]["status"], s.gemeldet[0][2]["grund"]), ("fehler", "invalid"))

    def test_sichtbare_namen_mit_formatzeichen_bleiben(self):
        s = Server(["a"])
        self.lauf(s, suche_mit([("ok", ((("7", "A\u200dB"),), False))]))
        self.assertEqual(s.gemeldet[0][2]["treffer"], [{"agency_id": "7", "name": "A\u200dB"}])


class Uebersprungen(Basis):
    def test_offen_mit_uebersprungen_wird_normal_bearbeitet(self):
        s = Server(["a"])
        basis = s.offen
        s.offen = lambda: {**basis(), "uebersprungen": 2}
        st = self.lauf(s, suche_mit([("empty", ((), False))]))
        self.assertEqual((st["zustand"], st["gemeldet"]), ("fertig", 1))


if __name__ == "__main__":
    unittest.main(verbosity=1)
