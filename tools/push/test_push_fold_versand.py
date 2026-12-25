r"""
Tests für push_fold_versand.py OHNE Gerät und OHNE Netz (simuliertes Gerät + simulierter Server mit 0077-Regeln).
Aufruf:  python -I -m unittest tools\push\test_push_fold_versand.py   (aus dem Repo-Ordner)
"""
import sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import push_fold_versand as pv  # noqa: E402
import tempfile  # noqa: E402
pv.PROTOKOLL = Path(tempfile.gettempdir()) / "push_fold_test.log"   # Tests schreiben nie ins echte Versandprotokoll

LINK = "https://www.zoe-star.de/push#GEHEIMEKENNUNG_abcdefghijklmnop"


class FakeApi:
    """Server-Zustand wie 0077: claim nur bei passendem Handle, issue nur nach claim, keine Wiederholung bei unklar."""
    def __init__(self, handle="test_a"):
        self.handle, self.status, self.calls = handle, None, []

    def claim(self, cid, absender, chat):
        self.calls.append("claim")
        if chat.lower() != self.handle.lower():
            return {"ok": False, "reason": "wrong_recipient"}
        if self.status not in (None, "fehlgeschlagen"):
            return {"ok": False, "reason": "already_" + self.status}
        self.status = "vorbereitet"
        return {"ok": True, "link_revision": 0}

    def issue(self, cid, rev):
        self.calls.append("issue")
        if self.status != "vorbereitet":
            return {"ok": False, "reason": "not_claimed"}
        self.status = "link_ausgestellt"
        return {"ok": True, "revision": rev + 1, "handle": self.handle, "message": "Hey ...\n\n" + LINK}

    def mark(self, cid, status, note=None):
        self.calls.append("mark:" + status)
        self.note = note
        self.status = status
        return {"ok": True}


class FakeGeraet:
    def __init__(self, eigen="zoelandoo", chat="test_a", fehler=None, header_ok=True):
        self.eigen, self.chat, self.fehler, self.header_ok = eigen, chat, fehler, header_ok
        self.gesendet, self.ablage_geleert = [], False

    def absender_pruefen(self, absender):
        if self.eigen != absender:
            raise pv.Stopp("falscher Absender am Gerät")

    def chat_oeffnen(self, handle):
        return self.chat

    def chat_erneut_pruefen(self, handle):
        if not self.header_ok:
            raise pv.VorDemSenden("Kopfzeile passt vor dem Einfügen nicht mehr")

    def text_senden(self, text):
        if self.fehler:
            raise self.fehler
        self.gesendet.append(text)

    def zwischenablage_ueberschreiben(self):
        self.ablage_geleert = True


ROW = {"creator_id": "7100000000000000001", "handle": "test_a", "eligible": True, "submitted": False, "device_status": None}


class Tests(unittest.TestCase):
    def test_normalfall_genau_eine_nachricht(self):
        api, g = FakeApi(), FakeGeraet()
        self.assertEqual(pv.person_versenden(api, g, dict(ROW), "zoelandoo", lambda: True), "gesendet_unbestaetigt")
        self.assertEqual(len(g.gesendet), 1)
        self.assertTrue(g.ablage_geleert)
        self.assertEqual(api.calls, ["claim", "issue", "mark:gesendet_unbestaetigt"])

    def test_falscher_absender_stoppt_vor_jedem_serveraufruf(self):
        api, g = FakeApi(), FakeGeraet(eigen="anderer")
        with self.assertRaises(pv.Stopp):
            pv.person_versenden(api, g, dict(ROW), "zoelandoo", lambda: True)
        self.assertEqual(api.calls, [])
        self.assertEqual(g.gesendet, [])

    def test_vertauschter_chat_kein_link_kein_versand(self):
        api, g = FakeApi(), FakeGeraet(chat="test_b")
        with self.assertRaises(pv.Stopp):
            pv.person_versenden(api, g, dict(ROW), "zoelandoo", lambda: True)
        self.assertNotIn("issue", api.calls)
        self.assertEqual(g.gesendet, [])

    def test_fehler_vor_dem_senden_ist_fehlgeschlagen(self):
        api, g = FakeApi(), FakeGeraet(fehler=pv.VorDemSenden("Eingabefeld nicht gefunden"))
        r = pv.person_versenden(api, g, dict(ROW), "zoelandoo", lambda: True)
        self.assertTrue(r.startswith("fehlgeschlagen"))
        self.assertEqual(api.status, "fehlgeschlagen")
        self.assertTrue(g.ablage_geleert)

    def test_abbruch_nach_senden_ist_unklar_und_wird_nicht_wiederholt(self):
        api, g = FakeApi(), FakeGeraet(fehler=RuntimeError("Text wurde nicht abgeschickt"))
        r = pv.person_versenden(api, g, dict(ROW), "zoelandoo", lambda: True)
        self.assertTrue(r.startswith("UNKLAR"))
        self.assertEqual(api.status, "unklar")
        # zweiter Start: Plan meldet device_status=unklar -> übersprungen, kein claim
        row2 = dict(ROW, device_status="unklar")
        api.calls.clear()
        self.assertTrue(pv.person_versenden(api, FakeGeraet(), row2, "zoelandoo", lambda: True).startswith("übersprungen"))
        self.assertEqual(api.calls, [])

    def test_kopfzeile_vor_einfuegen_falsch(self):
        api, g = FakeApi(), FakeGeraet(header_ok=False)
        self.assertTrue(pv.person_versenden(api, g, dict(ROW), "zoelandoo", lambda: True).startswith("fehlgeschlagen"))
        self.assertEqual(g.gesendet, [])

    def test_antwort_da_oder_nicht_berechtigt_wird_uebersprungen(self):
        for row in (dict(ROW, submitted=True), dict(ROW, eligible=False), dict(ROW, device_status="gesendet_unbestaetigt")):
            api = FakeApi()
            self.assertTrue(pv.person_versenden(api, FakeGeraet(), row, "zoelandoo", lambda: True).startswith("übersprungen"))
            self.assertEqual(api.calls, [])

    def test_kein_link_im_protokoll(self):
        api, g = FakeApi(), FakeGeraet(fehler=RuntimeError("Fehler mit " + LINK))
        r = pv.person_versenden(api, g, dict(ROW), "zoelandoo", lambda: True)
        self.assertNotIn("GEHEIMEKENNUNG", r)
        self.assertNotIn("GEHEIMEKENNUNG", api.note or "")
        self.assertNotIn("GEHEIMEKENNUNG", pv.sicher("x /push#GEHEIMEKENNUNG_abcdefghijklmnop y"))

    def test_auswahl_eindeutig(self):
        plan = {"ok": True, "roster_complete": True, "rows": [dict(ROW), dict(ROW, creator_id="2", handle="TEST_A")]}
        with self.assertRaises(pv.Stopp):
            pv.auswaehlen(plan, "test_a")
        with self.assertRaises(pv.Stopp):
            pv.auswaehlen({"ok": True, "roster_complete": False, "rows": [ROW]}, "test_a")

    def test_geraet_ohne_freigabe_startet_nicht(self):
        with self.assertRaises(pv.Stopp):
            pv.FoldGeraet(r"C:\gibt\es\nicht", "")
        with self.assertRaises(pv.Stopp):
            pv.FoldGeraet(r"C:\gibt\es\nicht", "ja bitte")




# ---------------------------------------------------------------- Worker (0086, Regel F)
class FakeAuftragApi(FakeApi):
    def __init__(self, auftraege, beat_ok=lambda n: True, plan_origin=None):
        super().__init__()
        self.auftraege, self.beats, self.beat_ok, self.fertig = list(auftraege), 0, beat_ok, []
        self.woche, self.campaign_id, self.plan_origin = None, None, plan_origin

    def auftrag_holen(self):
        return {"ok": True, "order": self.auftraege.pop(0) if self.auftraege else None}

    def herzschlag(self, aid, tok):
        self.beats += 1
        return self.beat_ok(self.beats)

    def auftrag_abschliessen(self, aid, tok, status, note):
        self.fertig.append((aid, status)); return {"ok": True}

    def plan(self):
        return {"ok": True, "roster_complete": True, "rows": [dict(ROW, origin=self.plan_origin)]}


class WorkerGeraet(FakeGeraet):
    def __init__(self, **k):
        super().__init__(**k); self.herzschlag = lambda: False

    def zur_uebersicht(self): pass
    def warnung(self, voll=False): return ""

    def text_senden(self, text):
        if not self.herzschlag():
            raise pv.VorDemSenden("Auftrag nicht mehr gültig (Lease)")
        super().text_senden(text)


AUFTRAG = {"id": 7, "token": "t", "week_start": "2026-12-23", "creator_id": ROW["creator_id"], "handle": "test_a"}


class WorkerTests(unittest.TestCase):
    def test_ohne_auftrag_kein_geraet(self):
        api = FakeAuftragApi([])
        erzeugt = []
        pv.worker(api, {"skripte": "x"}, "zoelandoo", vorbereitung=lambda k: object(), kopier_pruefung=lambda: True, geraet_fabrik=lambda a, sp: erzeugt.append(a), schlafen=lambda s: None)
        self.assertEqual(erzeugt, []); self.assertEqual(api.calls, [])

    def test_ein_auftrag_genau_eine_nachricht(self):
        api, g = FakeAuftragApi([dict(AUFTRAG)]), WorkerGeraet()
        pv.worker(api, {"skripte": "x"}, "zoelandoo", vorbereitung=lambda k: object(), kopier_pruefung=lambda: True, geraet_fabrik=lambda a, sp: g, schlafen=lambda s: None)
        self.assertEqual(len(g.gesendet), 1); self.assertEqual(api.fertig, [(7, "gesendet")])
        self.assertGreaterEqual(api.beats, 4)          # vor Profil, vor claim, vor issue, vor dem Tipp

    def test_lease_weg_vor_tipp_nichts_gesendet(self):
        api, g = FakeAuftragApi([dict(AUFTRAG)], beat_ok=lambda n: n < 4), WorkerGeraet()
        pv.worker(api, {"skripte": "x"}, "zoelandoo", vorbereitung=lambda k: object(), kopier_pruefung=lambda: True, geraet_fabrik=lambda a, sp: g, schlafen=lambda s: None)
        self.assertEqual(g.gesendet, []); self.assertEqual(api.fertig, [(7, "fehler")])

    def test_testeintrag_nur_mit_praefix(self):
        api, g = FakeAuftragApi([dict(AUFTRAG)], plan_origin="test"), WorkerGeraet()
        pv.worker(api, {"skripte": "x"}, "zoelandoo", vorbereitung=lambda k: object(), kopier_pruefung=lambda: True, geraet_fabrik=lambda a, sp: g, schlafen=lambda s: None)
        self.assertEqual(g.gesendet, []); self.assertEqual(api.fertig, [(7, "fehler")])
        api2, g2 = FakeAuftragApi([dict(AUFTRAG)], plan_origin="test"), WorkerGeraet()
        pv.worker(api2, {"skripte": "x"}, "zoelandoo", test_praefix=True, vorbereitung=lambda k: object(), kopier_pruefung=lambda: True, geraet_fabrik=lambda a, sp: g2, schlafen=lambda s: None)
        self.assertTrue(g2.gesendet[0].startswith("TEST – bitte ignorieren"))

    def test_ohne_worker_kein_versand_moeglich(self):
        self.assertFalse(hasattr(pv, "alle_versenden"))
        with self.assertRaises(pv.Stopp):
            pv.FoldGeraet(r"C:\gibt\es\nicht", True)


# ---------------------------------------------------------------- Codex-P1 Update 7.2: feste Allowlist, Pflicht-Auftrag
class P1Tests(unittest.TestCase):
    def test_nur_der_de_fold(self):
        ok = {"ro.serialno": "R3GL60D0VQV", "ro.product.model": "SM-F976B"}
        pv.geraet_pruefen(ok.get)                                          # kein Fehler
        for falsch in ({"ro.serialno": "R3GL708RYXB", "ro.product.model": "SM-F976B"},   # Fold France
                       {"ro.serialno": "R58MA213J3K", "ro.product.model": "SM-A525F"},   # anderes Handy (z. B. Stiive)
                       {"ro.serialno": "R3GL60D0VQV", "ro.product.model": "X"}, {}):
            with self.assertRaises(pv.Stopp):
                pv.geraet_pruefen(falsch.get)

    def test_absender_fest_und_stiive_gesperrt(self):
        self.assertTrue(pv.absender_erlaubt("@zoelandoo"))
        for h in ("stiive42", "@stiive42", "zoe.star.agency", "", None):
            self.assertFalse(pv.absender_erlaubt(h))
        with self.assertRaises(pv.Stopp):
            pv.person_versenden(FakeApi(), FakeGeraet(), dict(ROW), "stiive42", lambda: True)

    def test_ohne_herzschlag_kein_versand(self):
        api, g = FakeApi(), FakeGeraet()
        with self.assertRaises(pv.Stopp):
            pv.person_versenden(api, g, dict(ROW), "zoelandoo")
        self.assertEqual(api.calls, []); self.assertEqual(g.gesendet, [])

    def test_db_aufrufe_nur_mit_auftrag(self):
        api = object.__new__(pv.DbApi)                                      # ohne Netz/Schlüssel
        api._rpc = lambda fn, args: self.fail("darf ohne Auftrag nicht aufgerufen werden")
        for f in (lambda: api.claim("1", "zoelandoo", "test_a"), lambda: api.issue("1", 0), lambda: api.mark("1", "unklar")):
            with self.assertRaises(pv.Stopp):
                f()

    def test_geraet_nur_mit_gueltigem_auftrag(self):
        for p in (None, "", True, 7, lambda: False):
            with self.assertRaises(pv.Stopp):
                pv.FoldGeraet("kein_ordner", p)



# ---------------------------------------------------------------- Fehlerabschluss 25.12.: erst bereit, dann abholen
class VorbereitungTests(unittest.TestCase):
    def test_fold_belegt_kein_auftrag_abgeholt(self):
        api = FakeAuftragApi([dict(AUFTRAG)])
        def belegt(k):
            raise pv.Stopp("Fold belegt")
        with self.assertRaises(pv.Stopp):
            pv.worker(api, {"skripte": "x"}, "zoelandoo", vorbereitung=belegt, geraet_fabrik=lambda a, sp: None, schlafen=lambda s: None)
        self.assertEqual(len(api.auftraege), 1)                 # Auftrag liegt weiter in der Warteschlange
        self.assertEqual(api.fertig, [])

    def test_sperre_wird_an_das_geraet_gegeben(self):
        api, gesehen = FakeAuftragApi([dict(AUFTRAG)]), []
        marke = object()
        def fabrik(beat, sperre):
            gesehen.append(sperre); return WorkerGeraet()
        pv.worker(api, {"skripte": "x"}, "zoelandoo", vorbereitung=lambda k: marke, kopier_pruefung=lambda: True,
                  geraet_fabrik=fabrik, schlafen=lambda s: None)
        self.assertEqual(gesehen, [marke])                       # dieselbe Sperre, keine zweite
        self.assertEqual(api.fertig, [(7, "gesendet")])

    def test_kopierdienst_weg_kein_weiterer_auftrag(self):
        api = FakeAuftragApi([dict(AUFTRAG), dict(AUFTRAG, id=8)])
        zustand = iter([True, False])                            # beim 2. Abholen ist der Dienst weg
        pv.worker(api, {"skripte": "x"}, "zoelandoo", vorbereitung=lambda k: object(), kopier_pruefung=lambda: next(zustand),
                  geraet_fabrik=lambda a, sp: WorkerGeraet(), schlafen=lambda s: None)
        self.assertEqual(api.fertig, [(7, "gesendet")]); self.assertEqual(len(api.auftraege), 1)

    def test_vorbereiten_wandelt_belegt_in_stopp(self):
        import types
        mod = types.ModuleType("fold_sperre")
        def holen(wer):
            raise SystemExit("Fold ist gerade von einem anderen Sende-Programm belegt")
        mod.holen = holen
        alt_mod, alt_k = sys.modules.get("fold_sperre"), pv.kopierdienst_bereit
        sys.modules["fold_sperre"] = mod
        try:
            with self.assertRaises(pv.Stopp):
                pv.vorbereiten({"skripte": "x"})
            mod.holen = lambda wer: "handle"
            pv.kopierdienst_bereit = lambda: False
            with self.assertRaises(pv.Stopp):
                pv.vorbereiten({"skripte": "x"})
            pv.kopierdienst_bereit = lambda: True
            self.assertEqual(pv.vorbereiten({"skripte": "x"}), "handle")
        finally:
            pv.kopierdienst_bereit = alt_k
            if alt_mod is None:
                sys.modules.pop("fold_sperre", None)
            else:
                sys.modules["fold_sperre"] = alt_mod

    def test_kopierdienst_ohne_start_nicht_bereit(self):
        alt = pv.KOPIERDIENST
        try:
            pv.KOPIERDIENST = ("127.0.0.1", 1)                   # Port 1: nie offen
            self.assertFalse(pv.kopierdienst_bereit(starten=False))
        finally:
            pv.KOPIERDIENST = alt


# ---------------------------------------------------------------- Codex-P2 (00, 25.12.): Sperrfreigabe, Weiterleitung
class SperrAttrappe:
    def __init__(self):
        self.closed, self.freigaben = False, 0

    def seek(self, n): pass
    def fileno(self): raise OSError("keine echte Datei")

    def close(self):
        self.freigaben += 1; self.closed = True


class FreigabeTests(unittest.TestCase):
    def test_freigabe_bei_normalem_ende(self):
        sp = SperrAttrappe()
        pv.worker(FakeAuftragApi([dict(AUFTRAG)]), {"skripte": "x"}, "zoelandoo", vorbereitung=lambda k: sp,
                  kopier_pruefung=lambda: True, geraet_fabrik=lambda a, s: WorkerGeraet(), schlafen=lambda s: None)
        self.assertEqual(sp.freigaben, 1)

    def test_freigabe_bei_ausnahme_im_lauf(self):
        sp = SperrAttrappe()
        api = FakeAuftragApi([])
        def kaputt():
            raise RuntimeError("DB weg")
        api.auftrag_holen = kaputt
        with self.assertRaises(RuntimeError):
            pv.worker(api, {"skripte": "x"}, "zoelandoo", vorbereitung=lambda k: sp, kopier_pruefung=lambda: True,
                      geraet_fabrik=lambda a, s: WorkerGeraet(), schlafen=lambda s: None)
        self.assertEqual(sp.freigaben, 1)

    def test_freigabe_wenn_kopierdienst_fehlt(self):
        import types
        sp = SperrAttrappe()
        mod = types.ModuleType("fold_sperre"); mod.holen = lambda wer: sp
        alt_mod, alt_k = sys.modules.get("fold_sperre"), pv.kopierdienst_bereit
        sys.modules["fold_sperre"] = mod; pv.kopierdienst_bereit = lambda: False
        try:
            with self.assertRaises(pv.Stopp):
                pv.vorbereiten({"skripte": "x"})
            self.assertEqual(sp.freigaben, 1)
            sp2 = SperrAttrappe(); mod.holen = lambda wer: sp2
            def platzt():
                raise OSError("Popen fehlgeschlagen")
            pv.kopierdienst_bereit = platzt                     # Codex P2: Prüfung wirft -> trotzdem frei
            with self.assertRaises(OSError):
                pv.vorbereiten({"skripte": "x"})
            self.assertEqual(sp2.freigaben, 1)
        finally:
            pv.kopierdienst_bereit = alt_k
            if alt_mod is None:
                sys.modules.pop("fold_sperre", None)
            else:
                sys.modules["fold_sperre"] = alt_mod


class WeiterleitungTest(unittest.TestCase):
    def _server(self, handler):
        import http.server, threading
        srv = http.server.HTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.shutdown)
        return srv.server_address

    def test_weiterleitung_wird_nicht_gefolgt(self):
        import http.server
        class Umleitung(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(302); self.send_header("Location", "http://example.org/k.html"); self.end_headers()
            def log_message(self, *a): pass
        alt = pv.KOPIERDIENST
        try:
            pv.KOPIERDIENST = self._server(Umleitung)
            self.assertFalse(pv.kopierdienst_bereit(starten=False))
        finally:
            pv.KOPIERDIENST = alt

    def test_echte_kopierseite_ist_bereit(self):
        import http.server
        class Seite(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                b = b"<button>KOPIEREN</button>"
                self.send_response(200); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
            def log_message(self, *a): pass
        alt = pv.KOPIERDIENST
        try:
            pv.KOPIERDIENST = self._server(Seite)
            self.assertTrue(pv.kopierdienst_bereit(starten=False))
        finally:
            pv.KOPIERDIENST = alt


if __name__ == "__main__":
    unittest.main()
