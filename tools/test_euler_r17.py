"""Runde 17 (Codex v16: 2 P2): zuerst rote Tests, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import hashlib
import os
import shutil
import sys
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
from test_euler_spool import teile  # noqa: E402


def abbild(o: Path) -> dict:
    """Alle Dateien unter o mit Inhalt-Hash (zum Vergleich: nichts geschrieben/geloescht)."""
    return {str(p.relative_to(o)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(o.rglob("*")) if p.is_file()}


class R17Halt(TA.Aufrufer):
    """Codex v16 P2-1: Verlust des Halt-Ordners im Lauf -> Prozess-Halt + Alarm, auch wenn er leer zurueckkommt."""

    def roh(self, ze, **kw):
        args = dict(aktiv=True, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=self.halt_ordner,
                    zuteilung_pfad=self.zut, senden=TA.Server(), health_senden=self.health.append,
                    api_key_fn=lambda: "x", approved=lambda *_: True, watchlist=lambda: TA.T.LIST,
                    kontingent=lambda *_: True, pause_fn=lambda: False, versand_freigabe=lambda: True,
                    alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    def test_halt_ordner_weg_nach_vollem_raum(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        h = self.halt_ordner

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **k):
                erg = super().euler_einmal(*a, **k)              # Raum gelesen, Watchlist vollstaendig
                shutil.rmtree(h)
                return erg
        self.roh(ZE())
        self.assertIn("ablage_weg", self.alarme)
        self.assertIsNotNone(A._PROZESS_HALT)
        h.mkdir()                                                # kommt leer zurueck
        self.zuteilen([TA.raum()])
        ze2 = TA.FakeZE()
        self.assertEqual(self.roh(ze2)["zustand"], "prozess_halt")
        self.assertEqual(ze2.aufrufe, 0)

    def test_halt_ordner_weg_im_adapter_vor_verbindung(self):
        import test_euler_r15 as R15
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        ze = R15.AdapterNah(lambda: shutil.rmtree(self.halt_ordner))
        self.roh(ze)
        self.assertEqual(ze.verbunden, 0)
        self.assertIn("ablage_weg", self.alarme)
        self.assertIsNotNone(A._PROZESS_HALT)

    def test_versand_ablage_weg_setzt_prozess_halt(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        for i in range(2):
            self.assertTrue(self.spool.enqueue(teile(start=10 * i), meta={"watch_complete": True}))
        self.zuteilen([])
        srv = TA.Server()
        z = {"n": 0}

        def senden(teil):
            z["n"] += 1
            r = srv(teil)
            if z["n"] == 1:
                shutil.rmtree(self.halt_ordner)
            return r
        self.roh(TA.FakeZE(), senden=senden)
        self.assertEqual(z["n"], 1)
        self.assertIn("ablage_weg", self.alarme)
        self.assertIsNotNone(A._PROZESS_HALT)


@unittest.skipUnless(os.name == "nt", "nur Windows")
class R17Junction(TA.Aufrufer):
    """Codex v16 P2-2: nach einem Netzaufruf keine Datei-Operation durch einen ausgetauschten Ordner."""

    def setUp(self):
        super().setUp()
        self.fremd = Path(self.tmp.name) / "fremd"
        self.fremd.mkdir()

    def junction_statt(self, ordner: Path):
        import _winapi
        os.rename(ordner, Path(str(ordner) + "_alt"))
        shutil.copytree(Path(str(ordner) + "_alt"), self.fremd, dirs_exist_ok=True)   # gleich aussehendes Ziel
        _winapi.CreateJunction(str(self.fremd), str(ordner))
        self.addCleanup(lambda: os.path.lexists(ordner) and os.rmdir(ordner))

    def test_offen_getauscht_waehrend_senden(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        for i in range(2):
            self.assertTrue(self.spool.enqueue(teile(start=10 * i), meta={"watch_complete": True}))
        self.zuteilen([])
        srv = TA.Server()
        z = {"n": 0, "vorher": None}

        def senden(teil):
            z["n"] += 1
            r = srv(teil)
            if z["n"] == 1:
                self.junction_statt(self.spool.offen)
                z["vorher"] = abbild(self.fremd)
            return r
        A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
               halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=senden,
               health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
               watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
               versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(z["n"], 1)
        self.assertEqual(abbild(self.fremd), z["vorher"])           # nichts im fremden Ziel geschrieben/geloescht
        self.assertEqual(self.health, [])

    def test_spool_dateioperationen_nach_austausch(self):
        sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)
        self.assertTrue(sp.enqueue(teile(), meta={"watch_complete": True}))
        (p, b), = sp.offene()
        q = sp.quittung_lesen(p, b)
        self.junction_statt(sp.offen)
        vorher = abbild(self.fremd)
        with self.assertRaises(OSError):
            sp.quittung_schreiben(p, q)
        self.assertFalse(sp.in_quarantaene(p, "test"))
        with self.assertRaises((OSError, S.SpoolFehler)):
            sp.erledigt(p, b["id"])
        self.assertEqual(abbild(self.fremd), vorher)

    # Pruefer v16 P2: Quarantaene waehrend senden (400) gegen Junction getauscht
    def test_quarantaene_getauscht_bei_400(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(self.spool.enqueue(teile(n_ev=1, n_mt=0), meta={"watch_complete": True}))
        self.zuteilen([])
        z = {"vorher": None}

        def senden(teil):
            self.junction_statt(self.spool.quar)
            z["vorher"] = abbild(self.fremd)
            raise S.Abgelehnt()
        A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
               halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=senden,
               health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
               watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
               versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(abbild(self.fremd), z["vorher"])

    def test_marker_entfernen_nicht_durch_junction(self):
        import _winapi
        (self.fremd / A.VERSANDMARKER).write_bytes(b"versand\n")
        j = Path(self.tmp.name) / "kontroll_j"
        _winapi.CreateJunction(str(self.fremd), str(j))
        try:
            self.assertFalse(A._marker_entfernen(j / A.VERSANDMARKER))
        finally:
            os.rmdir(j)
        self.assertTrue((self.fremd / A.VERSANDMARKER).exists())


class R17P3(TA.Aufrufer):
    """Pruefer v16 P3-3/4/5/6."""

    def neu(self):
        sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)
        self.assertTrue(sp.enqueue(teile(), meta={"watch_complete": True}))
        (p, b), = sp.offene()
        return sp, p, b

    # P3-6: tiefe Verschachtelung in Buendel/Quittung/Statusbuch = Formfehler
    def test_tiefes_json_im_spool(self):
        sp, p, b = self.neu()
        p.with_suffix(".quittung").write_bytes(b"[" * 100000)
        with self.assertRaises(S.SpoolFehler):
            sp.quittung_lesen(p, b)
        p.with_suffix(".quittung").unlink()
        (sp.ordner / "quittungen.json").write_bytes(b"[" * 100000)
        with self.assertRaises(S.SpoolFehler):
            sp._status_laden()
        (sp.ordner / "quittungen.json").unlink()
        p.write_bytes(b"[" * 100000)
        self.assertIsNone(sp._lesen(p))

    # P3-3: Hardlink-Eintraege im Spool werden nicht als eigene Daten gelesen
    def test_hardlink_eintraege_im_spool(self):
        sp, p, b = self.neu()
        fremd = Path(self.tmp.name) / "fremd.bin"
        fremd.write_bytes(p.read_bytes())
        p.unlink()
        os.link(fremd, p)
        self.assertIsNone(sp._lesen(p))
        q = p.with_suffix(".quittung")
        f2 = Path(self.tmp.name) / "fremd.q"
        f2.write_bytes(b"{}")
        os.link(f2, q)
        with self.assertRaises(S.SpoolFehler):
            sp.quittung_lesen(p, b)
        st = Path(self.tmp.name) / "fremd.st"
        st.write_bytes(b"{}")
        os.link(st, sp.ordner / "quittungen.json")
        with self.assertRaises(S.SpoolFehler):
            sp._status_laden()

    # P3-4: neuer Prozess-Halt alarmiert sofort
    def test_halt_alarmiert_sofort(self):
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE(modus="ungeprueft"))
        self.assertIsNotNone(A._PROZESS_HALT)
        self.assertIn("halt_gesetzt", self.alarme)

    # P3-5: dauerhaft gesperrter Sender ist nicht still
    def test_sender_sperre_alarmiert(self):
        self.zuteilen([])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(self.spool.enqueue(teile(), meta={"watch_complete": True}))
        (self.spool.ordner / "sender.lock").mkdir()
        self.lauf(TA.FakeZE())
        self.assertIn("sender_sperre", self.alarme)


if __name__ == "__main__":
    unittest.main()
