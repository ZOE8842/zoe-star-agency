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
_TEST_LAUFZEIT = Path(tempfile.mkdtemp(prefix="push_fold_test_"))   # 00: alle Laufzeitpfade auf Temp
pv.LAUFZEIT, pv.FEHLERBILDER, pv.BILD_STATUS = _TEST_LAUFZEIT, _TEST_LAUFZEIT / "fehlerbilder", _TEST_LAUFZEIT / "bild_status.json"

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

    def chat_zurueck(self, handle):
        # 26.12.: geprüfter Rückweg in den Chat nach dem Kopieren
        if getattr(self, "zurueck_fehler", None):
            raise self.zurueck_fehler
        self.zurueck = getattr(self, "zurueck", []) + [handle]


ROW = {"creator_id": "7100000000000000001", "handle": "test_a", "eligible": True, "submitted": False, "device_status": None}


class Tests(unittest.TestCase):
    def test_normalfall_genau_eine_nachricht(self):
        api, g = FakeApi(), FakeGeraet()
        self.assertEqual(pv.person_versenden(api, g, dict(ROW), "zoelandoo", lambda: True), "gesendet_unbestaetigt")
        self.assertEqual(len(g.gesendet), 1)
        self.assertFalse(g.ablage_geleert)                 # 26.12.: kein Überschreiben je Person mehr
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
        self.assertFalse(g.ablage_geleert)                 # 26.12.: kein Überschreiben je Person mehr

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


# ---------------------------------------------------------------- Bildschritt (26.12.2026)
BILD_KONF = {"album": "ZOE Push", "datei": "push_info.jpg", "groesse": 429597,
             "sha256": "707b0a662ae38e4c756ed337fc1c113abcc6d1a491d71c273e0e22523b3d9ae5"}


class BildGeraet(WorkerGeraet):
    """Simuliertes Gerät mit Bildschritt: bild_fehler = Ausnahme beim Bild, geprueft = bild_pruefen aufgerufen."""
    def __init__(self, bild_fehler=None, pruef_fehler=None, **k):
        super().__init__(**k)
        self.bild_fehler, self.pruef_fehler, self.bilder, self.geprueft, self.reihenfolge = bild_fehler, pruef_fehler, [], 0, []

    def text_senden(self, text):
        super().text_senden(text); self.reihenfolge.append("text")

    def bild_pruefen(self, bild):
        self.geprueft += 1
        if self.pruef_fehler:
            raise self.pruef_fehler

    def bild_senden(self, bild):
        if self.bild_fehler:
            raise self.bild_fehler
        self.bilder.append(bild["pfad"]); self.reihenfolge.append("bild")


class BildTests(unittest.TestCase):
    def setUp(self):
        self.alt = pv.BILD_STATUS
        self.tmp = tempfile.TemporaryDirectory()
        pv.BILD_STATUS = Path(self.tmp.name) / "bild_status.json"

    def tearDown(self):
        pv.BILD_STATUS = self.alt
        self.tmp.cleanup()

    def lauf(self, g, konf_bild=BILD_KONF, auftraege=None):
        api = FakeAuftragApi(auftraege if auftraege is not None else [dict(AUFTRAG)])
        konf = {"skripte": "x", **({"bild": dict(konf_bild)} if konf_bild else {})}
        pv.worker(api, konf, "zoelandoo", vorbereitung=lambda k: object(), kopier_pruefung=lambda: True,
                  geraet_fabrik=lambda a, sp: g, schlafen=lambda s: None)
        return api

    def test_ohne_bild_wie_bisher(self):
        g = BildGeraet()
        api = self.lauf(g, konf_bild=None)
        self.assertEqual((g.reihenfolge, g.geprueft, api.fertig), (["text"], 0, [(7, "gesendet")]))
        self.assertFalse(pv.BILD_STATUS.exists())

    def test_bild_nach_text_an_dieselbe_person(self):
        g = BildGeraet()
        api = self.lauf(g)
        self.assertEqual(g.reihenfolge, ["text", "bild"])
        self.assertEqual(g.bilder, ["/sdcard/Pictures/ZOE Push/push_info.jpg"])
        self.assertEqual(g.geprueft, 1)
        self.assertEqual(api.fertig, [(7, "gesendet")])
        z = pv._bild_zustand()
        self.assertEqual(z["2026-12-23|" + ROW["creator_id"]]["zustand"], "gesendet_unbestaetigt")

    def test_kein_bild_ohne_text(self):
        g = BildGeraet(fehler=pv.VorDemSenden("Eingabefeld nicht gefunden"))
        api = self.lauf(g)
        self.assertEqual((g.bilder, api.fertig), ([], [(7, "fehler")]))
        self.assertFalse(pv.BILD_STATUS.exists())

    def test_bild_vor_dem_tipp_gescheitert_lauf_geht_weiter(self):
        g = BildGeraet(bild_fehler=pv.VorDemSenden("Album nicht geöffnet"))
        api = self.lauf(g, auftraege=[dict(AUFTRAG), dict(AUFTRAG, id=8)])
        self.assertEqual(api.fertig[0], (7, "gesendet"))
        self.assertEqual(len(api.fertig), 2)                       # kein Stopp
        self.assertEqual(pv._bild_zustand()["2026-12-23|" + ROW["creator_id"]]["zustand"], "nicht_gesendet")

    def test_bild_unklar_stoppt_und_wird_nie_wiederholt(self):
        g = BildGeraet(bild_fehler=RuntimeError("Medienauswahl nach dem Senden noch offen"))
        api = self.lauf(g, auftraege=[dict(AUFTRAG), dict(AUFTRAG, id=8)])
        self.assertEqual(api.fertig, [(7, "gesendet")])           # Stopp nach dem ersten Auftrag
        g2 = BildGeraet()
        r = pv.bild_versenden(g2, dict(ROW), pv.bild_konfig({"bild": BILD_KONF}), lambda: True, "2026-12-23")
        self.assertTrue(r.startswith("Bild übersprungen: schon unklar"))
        self.assertEqual(g2.bilder, [])

    def test_hoechstens_ein_bild_je_woche_und_person(self):
        g, b = BildGeraet(), pv.bild_konfig({"bild": BILD_KONF})
        self.assertEqual(pv.bild_versenden(g, dict(ROW), b, lambda: True, "2026-12-23"), "Bild gesendet_unbestaetigt")
        self.assertTrue(pv.bild_versenden(g, dict(ROW), b, lambda: True, "2026-12-23").startswith("Bild übersprungen"))
        self.assertEqual(pv.bild_versenden(g, dict(ROW), b, lambda: True, "2026-12-30"), "Bild gesendet_unbestaetigt")
        self.assertEqual(len(g.bilder), 2)

    def test_absturz_nach_beginn_kein_zweites_bild(self):
        g, b = BildGeraet(bild_fehler=KeyboardInterrupt()), pv.bild_konfig({"bild": BILD_KONF})
        with self.assertRaises(KeyboardInterrupt):
            pv.bild_versenden(g, dict(ROW), b, lambda: True, "2026-12-23")
        self.assertEqual(pv._bild_zustand()["2026-12-23|" + ROW["creator_id"]]["zustand"], "begonnen")
        self.assertTrue(pv.bild_versenden(BildGeraet(), dict(ROW), b, lambda: True, "2026-12-23").startswith("Bild übersprungen"))

    def test_lease_weg_im_bildschritt_beendet_den_lauf(self):
        g = BildGeraet(bild_fehler=pv.VorDemSenden("Auftrag nicht mehr gültig (Lease)"))
        api = self.lauf(g, auftraege=[dict(AUFTRAG), dict(AUFTRAG, id=8)])
        self.assertEqual(api.fertig, [(7, "gesendet")])

    def test_lease_weg_kein_bild(self):
        g = BildGeraet()
        r = pv.bild_versenden(g, dict(ROW), pv.bild_konfig({"bild": BILD_KONF}), lambda: False, "2026-12-23")
        self.assertTrue(r.startswith("Bild nicht gesendet"))
        self.assertEqual(g.bilder, [])

    def test_bildpruefung_scheitert_nichts_gesendet(self):
        g = BildGeraet(pruef_fehler=pv.Stopp("Bild auf dem Fold ist nicht die freigegebene Datei (SHA-256)"))
        api = self.lauf(g)
        self.assertEqual((g.reihenfolge, api.fertig), ([], [(7, "fehler")]))
        self.assertEqual(api.calls, [])

    def test_bildkonfig_streng(self):
        self.assertIsNone(pv.bild_konfig({}))
        for falsch in ({"album": "x;rm", "datei": "a.jpg", "groesse": 1, "sha256": "0" * 64},
                       {"album": "ZOE Push", "datei": "../a.jpg", "groesse": 1, "sha256": "0" * 64},
                       {"album": "ZOE Push", "datei": "a.jpg", "groesse": 0, "sha256": "0" * 64},
                       {"album": "ZOE Push", "datei": "a.jpg", "groesse": 1, "sha256": "xyz"},
                       {"album": "ZOE Push", "datei": "a.jpg'", "groesse": 1, "sha256": "0" * 64},
                       {"album": "ZOE Push"}):
            with self.assertRaises(pv.Stopp):
                pv.bild_konfig({"bild": falsch})

    def test_zustand_unlesbar_stoppt(self):
        pv.BILD_STATUS.write_text("{kaputt", encoding="utf-8")
        with self.assertRaises(pv.Stopp):
            pv.bild_versenden(BildGeraet(), dict(ROW), pv.bild_konfig({"bild": BILD_KONF}), lambda: True, "2026-12-23")


class FoldBildTests(unittest.TestCase):
    """FoldGeraet.bild_pruefen/bild_senden mit simulierter Oberfläche (ohne adb)."""
    class UI:
        def __init__(self, ls="push_info.jpg", groesse="429597", sha=BILD_KONF["sha256"], markier_fehler=None,
                     nach=None):
            self.ls, self.groesse, self.sha, self.markier_fehler, self.tipps, self.geschlossen = ls, groesse, sha, markier_fehler, [], 0
            self.nach = nach if nach is not None else [{"cls": "android.widget.ImageView", "text": "", "desc": "", "b": [500, 1400, 1000, 1900]}, {"cls": "EditText", "text": "Schreib etwas", "desc": "", "b": [0, 2000, 1000, 2100]}]
            self.vor = [{"cls": "EditText", "text": "Schreib etwas", "desc": "", "b": [0, 2000, 1000, 2100]}]
            self.offen, self.getippt = False, False

        def adb(self, *a):
            c = a[-1]
            if c.startswith("ls"): return self.ls
            if c.startswith("stat"): return self.groesse
            if c.startswith("sha256sum"): return self.sha + "  /sdcard/Pictures/ZOE Push/push_info.jpg"
            return ""

        def medien_oeffnen(self): self.offen = True
        def album_waehlen(self, name): pass

        def markiere(self, zellen, gesamt):
            if self.markier_fehler: raise self.markier_fehler
            assert zellen == [1] and gesamt == 1
            return {"b": [10, 10, 20, 20]}

        def tippe_b(self, b, warten=0):
            if b == [1, 1, 2, 2]: self.geschlossen += 1; self.offen = False
            else: self.tipps.append(b); self.offen = False; self.getippt = True

        def auswahl_zu(self, k=None): return {"b": [1, 1, 2, 2]} if self.offen else None
        def knoten(self): return self.nach if self.getippt else self.vor

    def geraet(self, ui, kopf_ok=True):
        g = pv.FoldGeraet.__new__(pv.FoldGeraet)
        g.ui, g.herzschlag, g._profilname = ui, (lambda: True), "Probe"
        g.ss = type("SS", (), {"chat_pruefen": staticmethod(lambda n, p: kopf_ok)})
        g.warnung = lambda voll=False: ""
        return g

    def setUp(self):
        self.alt = pv.BILD_WARTEN; pv.BILD_WARTEN = 0
        self.b = pv.bild_konfig({"bild": BILD_KONF})

    def tearDown(self):
        pv.BILD_WARTEN = self.alt

    def test_pruefung_verlangt_genau_die_datei(self):
        self.geraet(self.UI()).bild_pruefen(self.b)
        for ui in (self.UI(ls="push_info.jpg\nanderes.jpg"), self.UI(groesse="1"), self.UI(sha="0" * 64), self.UI(ls="")):
            with self.assertRaises(pv.Stopp):
                self.geraet(ui).bild_pruefen(self.b)

    def test_senden_mit_zustellpruefung(self):
        ui = self.UI()
        self.geraet(ui).bild_senden(self.b)
        self.assertEqual(ui.tipps, [[10, 10, 20, 20]])

    def test_markieren_scheitert_vor_dem_tipp_auswahl_wird_geschlossen(self):
        ui = self.UI(markier_fehler=RuntimeError("Zelle 1 ließ sich nicht markieren"))
        with self.assertRaises(pv.VorDemSenden):
            self.geraet(ui).bild_senden(self.b)
        self.assertEqual((ui.tipps, ui.geschlossen), ([], 1))

    def test_lease_weg_vor_tipp(self):
        ui = self.UI(); g = self.geraet(ui); g.herzschlag = lambda: False
        with self.assertRaises(pv.VorDemSenden):
            g.bild_senden(self.b)
        self.assertEqual(ui.tipps, [])

    def test_zustellhinweis_nach_tipp_ist_unklar(self):
        ui = self.UI(nach=[{"cls": "TextView", "text": "Nicht gesendet. Tippe, um es erneut zu versuchen", "desc": "", "b": [0, 0, 1, 1]},
                           {"cls": "EditText", "text": "Schreib etwas", "desc": "", "b": [0, 2000, 1000, 2100]}])
        with self.assertRaises(RuntimeError) as e:
            self.geraet(ui).bild_senden(self.b)
        self.assertNotIsInstance(e.exception, pv.VorDemSenden)

    def test_ohne_neuen_bildbeitrag_unklar(self):
        for nach in ([{"cls": "EditText", "text": "Schreib etwas", "desc": "", "b": [0, 2000, 1000, 2100]}],                                                          # kein Bild
                     [{"cls": "android.widget.ImageView", "text": "", "desc": "", "b": [500, 1400, 1000, 1900]}, {"cls": "android.widget.ProgressBar", "text": "", "desc": "", "b": [0, 0, 1, 1]}, {"cls": "EditText", "text": "Schreib etwas", "desc": "", "b": [0, 2000, 1000, 2100]}],  # lädt noch
                     [{"cls": "android.widget.ImageView", "text": "", "desc": "", "b": [500, 200, 1000, 700]}, {"cls": "EditText", "text": "Schreib etwas", "desc": "", "b": [0, 2000, 1000, 2100]}]):  # weit oben
            ui = self.UI(nach=nach)
            with self.assertRaises(RuntimeError) as e:
                self.geraet(ui).bild_senden(self.b)
            self.assertNotIsInstance(e.exception, pv.VorDemSenden)

    def test_unlesbarer_chat_vor_dem_bild_nichts_gesendet(self):
        ui = self.UI(); ui.vor = []
        with self.assertRaises(pv.VorDemSenden):
            self.geraet(ui).bild_senden(self.b)
        self.assertEqual(ui.tipps, [])

    def test_altes_bild_an_derselben_stelle_ist_kein_nachweis(self):
        ui = self.UI(); ui.vor = [{"cls": "android.widget.ImageView", "text": "", "desc": "", "b": [500, 1400, 1000, 1900]}, {"cls": "EditText", "text": "Schreib etwas", "desc": "", "b": [0, 2000, 1000, 2100]}]
        with self.assertRaises(RuntimeError):
            self.geraet(ui).bild_senden(self.b)

    def test_falscher_chat_nach_tipp_ist_unklar(self):
        with self.assertRaises(RuntimeError):
            self.geraet(self.UI(), kopf_ok=False).bild_senden(self.b)


# ---------------------------------------------------------------- Wiedereinstieg in den Chat (26.12.2026)
class RueckwegUI:
    """Simulierte Oberfläche: Nach dem Kopieren steht die TikTok-Startseite vorne (kein Eingabefeld), erst ein neues
    Öffnen des Chats bringt das Feld zurück. adb-Aufrufe werden mitgeschrieben (Einfügen = keycombination 113 50)."""
    def __init__(self, wieder_ok=True):
        self.zustand, self.wieder_ok, self.adb_calls, self.tipps = "chat", wieder_ok, [], []
        self.feldtext = "Schreib etwas"
        self.ablage, self.kopiert = None, 0

    def adb(self, *a):
        self.adb_calls.append(" ".join(a))
        c = a[-1]
        if "keycombination 113 29" in c and self.zustand == "chat":
            self.markiert = True
        if "keyevent 67" in c and getattr(self, "markiert", False):
            self.feldtext, self.markiert = "Schreib etwas", False
        if "keycombination 113 50" in c and self.zustand == "chat":
            self.feldtext = self.ablage or ""
        if c.startswith("input text") and self.zustand == "chat":
            self.feldtext += c.split("'")[1]
        return ""

    def text_kopieren(self, text, erzwingen=False):
        self.zustand, self.ablage = "chrome", text
        self.kopiert += 1

    def tiktok_vorne(self):
        self.zustand = "start"            # LAUNCHER bringt die Startaufgabe, nicht den Chat

    def knoten(self):
        if self.zustand == "chat":
            return [{"cls": "EditText", "text": self.feldtext, "desc": "", "b": [0, 2000, 1000, 2100]},
                    {"cls": "ImageView", "text": "", "desc": "", "b": [1200, 2000, 1300, 2100]}]
        return [{"cls": "FrameLayout", "text": "", "desc": "", "b": [0, 0, 1, 1]}]

    def tippe_b(self, b, warten=0):
        self.tipps.append(b)
        if b[0] >= 1200:
            self.feldtext = "Schreib etwas"   # Senden-Pfeil: Feld wieder leer

    def mitte(self, b):
        return ((b[0] + b[2]) // 2, (b[1] + b[3]) // 2)

    def feld_leeren(self):
        self.feldtext = "Schreib etwas"


class RueckwegTests(unittest.TestCase):
    def geraet(self, ui):
        g = pv.FoldGeraet.__new__(pv.FoldGeraet)
        g.ui, g.herzschlag, g._profilname, g._handle = ui, (lambda: True), "Probe", "test_a"
        g.ss = type("SS", (), {"chat_pruefen": staticmethod(lambda n, p: ui.zustand == "chat")})
        g.warnung = lambda voll=False: ""
        g.bilder = []
        g.fehlerbild = lambda anlass: g.bilder.append(anlass)

        def oeffnen(handle):
            if ui.wieder_ok:
                ui.zustand = "chat"
            g._handle = handle
            return handle if ui.wieder_ok else "anderer"
        g.chat_oeffnen = oeffnen
        return g

    def test_nach_dem_kopieren_wird_der_chat_neu_geoeffnet_und_dann_eingefuegt(self):
        ui = RueckwegUI()
        g = self.geraet(ui)
        g.text_senden("Hey ...\n\n" + LINK)
        self.assertTrue(any("keycombination 113 50" in c for c in ui.adb_calls))
        self.assertEqual(len(ui.tipps), 2)                      # Feld antippen + Senden-Pfeil

    def test_rueckweg_scheitert_nichts_eingefuegt_fehlerbild(self):
        ui = RueckwegUI(wieder_ok=False)
        g = self.geraet(ui)
        with self.assertRaises(pv.VorDemSenden):
            g.text_senden("Hey ...\n\n" + LINK)
        self.assertFalse(any("113 50" in c or c.startswith("shell input text") for c in ui.adb_calls))
        self.assertIn("chat_zurueck", g.bilder)
        self.assertEqual(ui.tipps, [])

    def test_alter_fehler_ohne_rueckweg_waere_aufgetreten(self):
        # Gegenprobe: genau der Ablauf vom 26.12. (nur LAUNCHER) findet kein Feld
        ui = RueckwegUI()
        ui.text_kopieren("x"); ui.tiktok_vorne()
        self.assertFalse([e for e in ui.knoten() if e["cls"] == "EditText"])

    def test_person_versenden_rueckweg_fehler_ist_fehlgeschlagen_nicht_unklar(self):
        api, g = FakeApi(), FakeGeraet(fehler=pv.VorDemSenden("Chat nach dem Kopieren nicht wieder geöffnet"))
        r = pv.person_versenden(api, g, dict(ROW), "zoelandoo", lambda: True)
        self.assertTrue(r.startswith("fehlgeschlagen (nicht gesendet)"))
        self.assertEqual(api.calls[-1], "mark:fehlgeschlagen")

    def test_bild_im_selben_chat_ohne_neuoeffnen(self):
        alt = pv.BILD_STATUS
        import tempfile as tf
        d = tf.TemporaryDirectory()
        pv.BILD_STATUS = Path(d.name) / "b.json"
        try:
            g = BildGeraet()
            b = pv.bild_konfig({"bild": BILD_KONF})
            self.assertEqual(pv.bild_versenden(g, dict(ROW), b, lambda: True, "2026-12-30"), "Bild gesendet_unbestaetigt")
            self.assertFalse(hasattr(g, "zurueck"))           # kein App-Wechsel, kein Neuöffnen
            g2 = BildGeraet(header_ok=False)
            r = pv.bild_versenden(g2, dict(ROW, creator_id="7100000000000000009"), b, lambda: True, "2026-12-30")
            self.assertTrue(r.startswith("Bild nicht gesendet"))
            self.assertEqual(g2.bilder, [])
        finally:
            pv.BILD_STATUS = alt
            d.cleanup()


class FeldTestTests(unittest.TestCase):
    class G:
        def __init__(self, zurueck_ok=True):
            self.schritte, self.zurueck_ok = [], zurueck_ok
            self.ui = type("UI", (), {"text_kopieren": lambda s2, t, erzwingen=False: self.schritte.append("kopieren:" + t)})()
        def zur_uebersicht(self): self.schritte.append("uebersicht")
        def warnung(self, voll=False): return ""
        def absender_pruefen(self, a): self.schritte.append("absender")
        def chat_oeffnen(self, h): self.schritte.append("chat"); return h
        def chat_zurueck(self, h):
            self.schritte.append("zurueck")
            if not self.zurueck_ok:
                raise pv.VorDemSenden("Chat nach dem Kopieren nicht wieder geöffnet")
        def _feld(self): self.schritte.append("feld"); return {}
        def text_senden(self, t): raise AssertionError("Feldtest darf nichts senden")
        def bild_senden(self, b): raise AssertionError("Feldtest darf nichts senden")

    def test_feldtest_ohne_auftrag_ohne_einfuegen(self):
        g = self.G()
        frei = []
        r = pv.feld_test({"skripte": "x", "absender": "zoelandoo"}, "julien.473", geraet_fabrik=lambda sp: g,
                         vorbereitung=lambda k: type("S", (), {"close": lambda s2: frei.append(1)})())
        self.assertEqual(r, 0)
        self.assertEqual(g.schritte, ["uebersicht", "absender", "chat", "kopieren:.", "zurueck", "feld", "uebersicht"])
        self.assertEqual(frei, [1])                            # Fold-Sperre wieder freigegeben

    def test_feldtest_meldet_fehler(self):
        g = self.G(zurueck_ok=False)
        r = pv.feld_test({"skripte": "x", "absender": "zoelandoo"}, "julien.473", geraet_fabrik=lambda sp: g,
                         vorbereitung=lambda k: object())
        self.assertEqual(r, 3)
        self.assertNotIn("feld", g.schritte)

    def test_feldtest_ungueltiger_handle(self):
        self.assertEqual(pv.feld_test({}, "a b;rm", geraet_fabrik=lambda sp: None, vorbereitung=lambda k: object()), 2)


# ---------------------------------------------------------------- Zwischenablage je Sprache einmal (Nesip 26.12. 13:30)
class AblageTests(RueckwegTests):
    LINK2 = "https://www.zoe-star.de/push#ZWEITEKENNUNG_abcdefghijklmnop"

    def test_zweite_person_gleiche_sprache_ohne_chrome(self):
        ui = RueckwegUI()
        g = self.geraet(ui)
        g._ablage = None
        g.text_senden("Hey ...\n\n" + LINK)
        ui.zustand = "chat"                                     # nächste Person: Chat geöffnet
        g.text_senden("Hey ...\n\n" + self.LINK2)
        self.assertEqual(ui.kopiert, 1)                         # nur EIN Kopiervorgang für beide
        self.assertFalse(any(self.LINK2 in (ui.ablage or "") for _ in [0]))   # Link nie in der Zwischenablage

    def test_andere_sprache_wird_einmal_neu_kopiert(self):
        ui = RueckwegUI()
        g = self.geraet(ui)
        g._ablage = None
        g.text_senden("Hey ...\n\n" + LINK)
        ui.zustand = "chat"
        g.text_senden("Salut ...\n\n" + self.LINK2)
        self.assertEqual(ui.kopiert, 2)

    def test_ueberschriebene_ablage_wird_einmal_neu_kopiert(self):
        ui = RueckwegUI()
        g = self.geraet(ui)
        g._ablage = "Hey ..."                                   # Worker glaubt, der Körper liegt in der Ablage
        ui.ablage = "etwas anderes"                             # ... aber ein anderes Programm hat sie überschrieben
        g.text_senden("Hey ...\n\n" + LINK)
        self.assertEqual(ui.kopiert, 1)
        self.assertEqual(len(ui.tipps), 3)                      # Feld, Feld (2. Durchgang), Senden-Pfeil

    def test_ablage_bleibt_falsch_nichts_gesendet(self):
        ui = RueckwegUI()
        g = self.geraet(ui)
        g._ablage = None
        orig = ui.text_kopieren
        ui.text_kopieren = lambda t, erzwingen=False: (orig(t), setattr(ui, "ablage", "kaputt"))
        with self.assertRaises(pv.VorDemSenden):
            g.text_senden("Hey ...\n\n" + LINK)
        self.assertFalse(any(t[0] >= 1200 for t in ui.tipps))  # kein Senden-Pfeil
        self.assertFalse(any(c.startswith("shell input text") for c in ui.adb_calls))   # Link nie eingegeben

    def test_person_versenden_ueberschreibt_ablage_nicht(self):
        api, g = FakeApi(), FakeGeraet()
        self.assertEqual(pv.person_versenden(api, g, dict(ROW), "zoelandoo", lambda: True), "gesendet_unbestaetigt")
        self.assertFalse(g.ablage_geleert)


# ---------------------------------------------------------------- LIVE, später (26.12. 18:35)
class LiveSpaeterTests(unittest.TestCase):
    def geraet(self, dumps, ss_verhalten):
        """dumps: Folge der knoten()-Ergebnisse; ss_verhalten(ui) bildet schulung_senden.chat_oeffnen nach."""
        g = pv.FoldGeraet.__new__(pv.FoldGeraet)
        folge = list(dumps)
        ui = type("UI", (), {})()
        ui.knoten = lambda: folge.pop(0) if folge else []
        ui.profil_username = lambda: next((e["text"] for e in ui.knoten() if e["text"].startswith("@")), "")
        ui.notweg = []
        g.ui = ui
        g.ss = type("SS", (), {"chat_oeffnen": staticmethod(lambda p: ss_verhalten(ui, p))})
        return g, ui

    @staticmethod
    def schulung_wie_im_original(ui, p):
        # wie schulung_senden.chat_oeffnen: bis zu 3 Leseversuche, dann Screenshot + LIVE-Notweg
        for _ in range(3):
            user = ui.profil_username()
            if user:
                return user
        ui.notweg.append("screenshot+tipp")
        raise RuntimeError("falscher Chat")

    def test_leeres_profil_sofort_live_spaeter_ohne_notweg(self):
        g, ui = self.geraet([[], [], [], [], [], []], self.schulung_wie_im_original)
        with self.assertRaises(pv.Stopp) as e:
            g.chat_oeffnen("probe.a")
        self.assertTrue(str(e.exception).startswith("LIVE, später"))
        self.assertEqual(ui.notweg, [])                          # kein Tipp an fester Stelle, kein Screenshot

    def test_einmal_leer_dann_lesbar_geht_normal_weiter(self):
        name = [{"cls": "TextView", "text": "@probe.a", "desc": "", "b": [0, 0, 1, 1]}]
        g, ui = self.geraet([[], name], self.schulung_wie_im_original)
        self.assertEqual(g.chat_oeffnen("probe.a"), "probe.a")

    def test_befuellt_ohne_name_ist_kein_live(self):
        andere = [{"cls": "TextView", "text": "Hallo", "desc": "", "b": [0, 0, 1, 1]}]
        g, ui = self.geraet([andere, andere, andere], self.schulung_wie_im_original)
        with self.assertRaises(pv.Stopp) as e:
            g.chat_oeffnen("probe.a")
        self.assertTrue(str(e.exception).startswith("Chat nicht eindeutig"))   # normaler Fehlerweg, nicht LIVE

    def test_profil_username_wird_wiederhergestellt(self):
        g, ui = self.geraet([[], [], [], []], self.schulung_wie_im_original)
        orig = ui.profil_username
        with self.assertRaises(pv.Stopp):
            g.chat_oeffnen("probe.a")
        self.assertIs(ui.profil_username, orig)

    def test_lauf_live_spaeter_ist_uebersprungen_und_kein_stopp(self):
        class G(WorkerGeraet):
            def chat_oeffnen(self, handle):
                raise pv.Stopp("LIVE, später: Profil nicht lesbar (vermutlich LIVE), nichts gesendet")
        api = FakeAuftragApi([dict(AUFTRAG, id=i) for i in range(1, 6)])
        pv.worker(api, {"skripte": "x"}, "zoelandoo", vorbereitung=lambda k: object(), kopier_pruefung=lambda: True,
                  geraet_fabrik=lambda a, sp: G(), schlafen=lambda s: None)
        self.assertEqual([s for _, s in api.fertig], ["uebersprungen"] * 5)   # alle 5 abgearbeitet, kein Stopp nach 4
        self.assertEqual(api.calls, [])                          # kein claim, kein issue


# ---------------------------------------------------------------- 0104: einmal zurückstellen (Worker-Teil)
class RequeueApi(FakeAuftragApi):
    def __init__(self, auftraege, requeue_ok=True):
        super().__init__(auftraege)
        self.requeue_ok, self.zurueck = requeue_ok, []

    def auftrag_zurueckstellen(self, aid, tok, note):
        self.zurueck.append((aid, note[:12]))
        if self.requeue_ok and sum(1 for a, _ in self.zurueck if a == aid) == 1:
            self.auftraege.append(dict(AUFTRAG, id=aid))        # derselbe Auftrag wieder ans Ende
            return True
        return False


class RequeueTests(unittest.TestCase):
    def lauf(self, api, g):
        pv.worker(api, {"skripte": "x"}, "zoelandoo", vorbereitung=lambda k: object(), kopier_pruefung=lambda: True,
                  geraet_fabrik=lambda a, sp: g, schlafen=lambda s: None)

    def test_live_vor_claim_einmal_zurueck_dann_uebersprungen(self):
        class G(WorkerGeraet):
            def chat_oeffnen(self, handle):
                raise pv.Stopp("LIVE, später: Profil nicht lesbar (vermutlich LIVE), nichts gesendet")
        api = RequeueApi([dict(AUFTRAG)])
        self.lauf(api, G())
        self.assertEqual([a for a, _ in api.zurueck], [7, 7])    # zweiter Versuch von der DB abgelehnt
        self.assertEqual(api.fertig, [(7, "uebersprungen")])     # erst dann abgeschlossen
        self.assertEqual(api.calls, [])                          # kein claim, kein issue

    def test_live_beim_rueckweg_requeue_nichts_gesendet_kein_zweites_issue(self):
        class G(WorkerGeraet):
            def text_senden(self, text):
                raise pv.LiveBeimRueckweg("LIVE, später: Profil nicht lesbar (vermutlich LIVE), nichts gesendet")
        api = RequeueApi([dict(AUFTRAG)], requeue_ok=True)
        api.auftraege_nach = None
        g = G()
        # nach dem Zurückstellen ist das Profil wieder lesbar -> zweiter Durchgang sendet normal
        zaehler = {"n": 0}
        orig = G.text_senden
        def einmal_live(self, text):
            zaehler["n"] += 1
            if zaehler["n"] == 1:
                return orig(self, text)
            self.gesendet.append(text)
        G.text_senden = einmal_live
        self.lauf(api, g)
        self.assertEqual(api.zurueck, [(7, "LIVE, später")])
        self.assertEqual(api.fertig, [(7, "gesendet")])
        self.assertEqual(api.calls.count("issue"), 2)            # je Durchgang genau ein issue, im LIVE-Durchgang kein zweites
        self.assertIn("mark:fehlgeschlagen", api.calls)          # Gerätestand nach LIVE freigegeben
        self.assertEqual(len(g.gesendet), 1)

    def test_live_beim_rueckweg_ohne_requeue_bleibt_fehler(self):
        class G(WorkerGeraet):
            def text_senden(self, text):
                raise pv.LiveBeimRueckweg("LIVE, später: Profil nicht lesbar (vermutlich LIVE), nichts gesendet")
        api = RequeueApi([dict(AUFTRAG)], requeue_ok=False)
        self.lauf(api, G())
        self.assertEqual(api.fertig, [(7, "fehler")])

    def test_zweiter_durchgang_bekommt_neuen_link(self):
        class LinkApi(RequeueApi):
            n = 0
            def issue(self, cid, rev):
                r = super().issue(cid, rev)
                LinkApi.n += 1
                if r.get("ok"):
                    r["message"] = "Hey ...\n\nhttps://www.zoe-star.de/push#KENNUNG" + str(LinkApi.n) + "_abcdefghijklmnopq"
                return r
            def mark(self, cid, status, note=None):
                r = super().mark(cid, status, note)
                if status == "fehlgeschlagen":
                    self.status = "fehlgeschlagen"              # Gerät freigegeben -> neuer claim möglich
                return r
        class G(WorkerGeraet):
            def text_senden(self, text):
                if not self.gesendet and not getattr(self, "einmal", False):
                    self.einmal = True
                    raise pv.LiveBeimRueckweg("LIVE, später: Profil nicht lesbar (vermutlich LIVE), nichts gesendet")
                self.gesendet.append(text)
        api, g = LinkApi([dict(AUFTRAG)], requeue_ok=True), G()
        self.lauf(api, g)
        self.assertEqual(api.fertig, [(7, "gesendet")])
        self.assertEqual(len(g.gesendet), 1)
        self.assertIn("KENNUNG2_", g.gesendet[0])                # gesendet wird nur der NEUE Link
        self.assertNotIn("KENNUNG1_", g.gesendet[0])

    def test_ohne_migration_wie_bisher_uebersprungen(self):
        class G(WorkerGeraet):
            def chat_oeffnen(self, handle):
                raise pv.Stopp("LIVE, später: Profil nicht lesbar (vermutlich LIVE), nichts gesendet")
        api = RequeueApi([dict(AUFTRAG)], requeue_ok=False)
        self.lauf(api, G())
        self.assertEqual(api.fertig, [(7, "uebersprungen")])

    def test_rueckweg_live_wird_als_liveBeimRueckweg_gemeldet(self):
        g = pv.FoldGeraet.__new__(pv.FoldGeraet)
        g.fehlerbild = lambda a: (_ for _ in ()).throw(AssertionError("kein Fehlerbefund bei LIVE"))
        def oeffnen(handle):
            raise pv.Stopp("LIVE, später: Profil nicht lesbar (vermutlich LIVE), nichts gesendet")
        g.chat_oeffnen = oeffnen
        with self.assertRaises(pv.LiveBeimRueckweg):
            g.chat_zurueck("probe.a")
        self.assertTrue(issubclass(pv.LiveBeimRueckweg, pv.VorDemSenden))


class LiveRueckwegEchtTests(RueckwegTests):
    def test_text_senden_reicht_live_beim_rueckweg_unveraendert_weiter(self):
        ui = RueckwegUI()
        g = self.geraet(ui)
        g._ablage = None
        def live(handle):
            raise pv.LiveBeimRueckweg("LIVE, später: Profil nicht lesbar (vermutlich LIVE), nichts gesendet")
        g.chat_zurueck = live
        ui.feld_leeren = lambda: (_ for _ in ()).throw(RuntimeError("Profilseite unlesbar"))
        with self.assertRaises(pv.LiveBeimRueckweg):
            g.text_senden("Hey ...\n\n" + LINK)
        self.assertFalse(any("113 50" in c or c.startswith("shell input text") for c in ui.adb_calls))


if __name__ == "__main__":
    unittest.main()
