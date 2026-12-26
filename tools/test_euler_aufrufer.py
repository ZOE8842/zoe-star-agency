"""Tests ENTWURF Euler-Aufrufer. Nur Testdaten, Temp-Ordner, kein Netz, keine Zugangsdaten."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import test_euler_spool  # noqa: E402,F401  (setzt S._TEST_BASIS auf Temp)
import euler_aufrufer as A  # noqa: E402
import zoe_euler as E  # noqa: E402
import test_zoe_euler as T  # noqa: E402

GEHEIM = "nur-ein-testschluessel"


class FakeZE:
    """Echte EulerLauf/health_row des Adapters, euler_einmal ohne Netz (wandelt Testframes)."""
    EulerLauf = E.EulerLauf
    health_row = staticmethod(E.health_row)

    def __init__(self, modus="verbunden", watch=True, sperre=None, leer=False):
        self.modus, self.watch, self.aufrufe, self.sperre_wert, self.leer = modus, watch, 0, sperre, leer

    def sperrgrund(self, control_dir):
        return self.sperre_wert

    def euler_einmal(self, room, handle, api_key, *, control_dir, approved, watchlist, kontingent, frist_s, enqueue):
        self.aufrufe += 1
        if self.modus == "sperre":
            return {"zustand": "lokale_startsperre", "grund": "locked_or_unauthorized", "sperre": "lokal"}
        if self.modus == "ungeprueft":
            return {"zustand": "euler_ungeprueft", "grund": "queue_failed"}
        if self.leer:
            return {"zustand": "verbunden", "grund": None, "raumbeleg": True}   # Raumbeleg ohne Nutzdaten
        liste = T.LIST if self.watch else dict(T.LIST, count=5)      # count != items -> unvollstaendig
        room.convert(T.sample(), liste, T.NOW, enqueue=enqueue)
        return {"zustand": "verbunden", "grund": None, "raumbeleg": True}


class Server:
    def __init__(self, code=None):
        self.ev, self.mt, self.code = set(), set(), code

    def __call__(self, teil):
        if self.code:
            raise S.SendeFehler(self.code)
        (art, zeilen), = teil.items()
        neu = 0
        for z in zeilen:
            k = json.dumps(z, sort_keys=True)
            ziel = self.ev if art == "events" else self.mt
            if k not in ziel:
                ziel.add(k)
                neu += 1
        return {"written": {art: neu}}


def raum(market="DE", room_id=T.ROOM, eigen=True, handle="test_creator"):
    return {"market": market, "room_id": room_id, "creator_id": T.HOST, "handle": handle,
            "started_at": E.iso(T.NOW - 10000), "eigen": eigen}


class Aufrufer(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        b = Path(self.tmp.name)
        self.kontroll, self.zut = b / "zoe_euler", b / "zoe_euler" / "zuteilung.json"
        self.halt_ordner = b / "zoe_euler_halt"          # dauerhafter Halt ausserhalb des Kontrollordners
        self.spool = S.Spool(b / "zoe_euler" / "spool", min_frei=0)
        self.health, self.alarme = [], []
        A._PROZESS_HALT = None                     # Prozess-Halt gilt je Prozess; Tests laufen im selben Prozess

    def tearDown(self):
        self.tmp.cleanup()

    def zuteilen(self, raeume, alter_ms=0):
        self.kontroll.mkdir(parents=True, exist_ok=True)
        A.zuteilung_schreiben(self.zut, raeume, T.NOW - alter_ms)

    def lauf(self, ze, *, aktiv=True, senden=None, pause=False, max_raeume=1, **optionen):
        if aktiv is True and A._PROZESS_HALT is None and self.kontroll.exists():
            A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)   # bewusste Ersteinrichtung (Test)
        return A.lauf(aktiv=aktiv, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll,
                      halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut,
                      senden=senden or Server(), health_senden=self.health.append, api_key_fn=lambda: GEHEIM,
                      approved=lambda *_: True, watchlist=lambda: T.LIST, kontingent=lambda *_: True,
                      pause_fn=lambda: pause, versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: T.NOW,
                      max_raeume=max_raeume, **optionen)

    def test_dienst_zuteilung_vor_start_geaendert(self):
        self.zuteilen([raum()])
        vorgabe = A.zuteilung_lesen(self.zut, T.NOW, max_raeume=None)
        for fall in ("fehlt", "leer", "ersetzt", "zu_alt"):
            with self.subTest(fall=fall):
                if fall == "fehlt":
                    self.zut.unlink()
                elif fall == "leer":
                    self.zuteilen([])
                elif fall == "ersetzt":
                    self.zuteilen([raum(handle="anderer_creator")])
                else:
                    self.zuteilen([raum()], alter_ms=180001)
                erg = self.lauf(None, erwartete_raeume=vorgabe, max_alter_ms=180000)
                self.assertEqual(erg["zustand"], "keine_zuteilung")
                self.assertEqual(erg["grund"], "zuteilung_alt" if fall == "zu_alt" else "zuteilung_geaendert")
                self.assertEqual(self.health, [])

        # Derselbe Inhalt am Altersgrenzwert darf weiterhin verarbeitet werden.
        self.zuteilen([raum()], alter_ms=180000)
        ze = FakeZE()
        erg = self.lauf(ze, erwartete_raeume=vorgabe, max_alter_ms=180000)
        self.assertEqual((erg["zustand"], ze.aufrufe), ("gelaufen", 1))

    def test_dienst_leere_vorgabe_laesst_nichts_zu(self):
        """RAUMLISTE-P3: Eine leere Vorgabe (Dienst konnte nicht vorpruefen) laesst weder eine leere noch eine
        gueltige Zuteilung zu. Sonst liefe lauf() mit 0 Raeumen weiter und saehe Versand vor."""
        for raeume in ([], [raum()]):
            with self.subTest(raeume=len(raeume)):
                self.zuteilen(raeume)
                ze = FakeZE()
                erg = self.lauf(ze, erwartete_raeume=[], max_alter_ms=180000)
                self.assertEqual((erg["zustand"], erg.get("grund")), ("keine_zuteilung", "zuteilung_geaendert"))
                self.assertEqual((ze.aufrufe, self.health, self.alarme), (0, [], []))   # bewusst ohne Alarm

    def test_standard_aus_ohne_dateizugriff(self):
        for aktiv in (False, None, "true", 1):
            self.assertEqual(self.lauf(FakeZE(), aktiv=aktiv), {"zustand": "aus"})
        self.assertFalse(self.kontroll.exists())

    def test_pause(self):
        self.assertEqual(self.lauf(FakeZE(), pause=True)["zustand"], "pause")

    def test_doppelstart(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        s = A.Laufsperre(self.kontroll)
        self.assertTrue(s.nehmen())
        try:
            self.assertEqual(self.lauf(FakeZE())["zustand"], "doppelstart")
        finally:
            s.freigeben()

    def test_gluecksfall_ok_und_health_im_selben_sync(self):
        self.zuteilen([raum()])
        ze = FakeZE()
        erg = self.lauf(ze)
        self.assertEqual((erg["zustand"], ze.aufrufe, erg["versand"]["bestaetigt"]), ("gelaufen", 1, 1))
        self.assertEqual(len(self.health), 1)
        row = self.health[0]["health"][0]
        self.assertEqual((row["service"], row["market"], row["state"]), ("room_euler", "DE", "ok"))
        self.assertNotIn(GEHEIM, json.dumps(erg) + json.dumps(self.health))

    def test_lesezeit_nur_lokal_ohne_rohdaten(self):
        class Leser(FakeZE):
            def euler_einmal(self, room, *args, **kw):
                room.connected = T.NOW
                with E._Lesezeit(room):
                    erg = super().euler_einmal(room, *args, **kw)
                room.lesestatistik["privat"] = GEHEIM
                return erg
        self.zuteilen([raum()])
        erg = self.lauf(Leser())
        text = (self.kontroll / "lesezeit.json").read_text()
        self.assertNotIn(GEHEIM, text)
        self.assertNotIn(T.ROOM, text)
        self.assertNotIn("lesen_ms", json.dumps([erg, self.health]))
        self.assertEqual(json.loads(text)[0]["markt"], "DE")
        self.assertEqual(erg["versand"]["bestaetigt"], 1)

    def test_messfehler_ohne_importstopp(self):
        class Leser(FakeZE):
            def euler_einmal(self, room, *args, **kw):
                room.lesezeit_fehlt = True
                return super().euler_einmal(room, *args, **kw)
        self.zuteilen([raum()])
        erg = self.lauf(Leser())
        self.assertIn("lesezeit_fehlt", self.alarme)
        self.assertFalse(erg["halt"])
        self.assertEqual(erg["versand"]["bestaetigt"], 1)
        self.assertFalse((self.kontroll / "lesezeit.json").exists())

    def test_lesezeit_defekte_datei_laesst_import_weiterlaufen(self):
        class Leser(FakeZE):
            def euler_einmal(self, room, *args, **kw):
                room.connected = T.NOW
                with E._Lesezeit(room):
                    return super().euler_einmal(room, *args, **kw)
        self.zuteilen([raum()])
        ziel = self.kontroll / "lesezeit.json"
        ziel.write_text("kaputt")
        erg = self.lauf(Leser())
        self.assertIn("lesezeit_fehlt", self.alarme)
        self.assertEqual(ziel.read_text(), "kaputt")
        self.assertEqual(erg["versand"]["bestaetigt"], 1)
        self.assertFalse(erg["halt"])

    def test_lesezeit_nur_feste_abweichungsklassen(self):
        self.kontroll.mkdir()
        ziel = self.kontroll / "lesezeit.json"
        basis = dict(start_utc_ms=T.NOW, lesen_ms=1050, erstbeleg_ms=None, letzter_beleg_ms=None,
                     belege=0, mitglied=0, geschenk=0)
        kurz = dict(basis, abweichung_quelle="webcast", abweichung_art="zahl_exakt")
        gut = dict(kurz, gruppe="Link", stellen=19, info_soll=True, info_ist=False)
        fremd = dict(kurz, gruppe=GEHEIM, stellen=123456, info_soll=1, info_ist=GEHEIM)
        for messung in (basis, gut, dict(gut, abweichung_quelle=GEHEIM), dict(gut, abweichung_art=GEHEIM), fremd):
            self.assertTrue(A.lesezeit_festhalten(self.kontroll, "DE", messung))
        self.assertEqual(json.loads(ziel.read_text()), [dict(x, markt="DE") for x in (basis, gut, basis, basis, kurz)])

    def test_lesezeit_begrenzt_und_saeubert_bestand(self):
        self.kontroll.mkdir()
        ziel = self.kontroll / "lesezeit.json"
        messung = dict(start_utc_ms=T.NOW, lesen_ms=1050, erstbeleg_ms=None, letzter_beleg_ms=None,
                       belege=0, mitglied=0, geschenk=0)
        ziel.write_text(json.dumps([dict(messung, markt="DE", name=GEHEIM)] * 576))
        sperre = A.Laufsperre(self.kontroll)
        self.assertTrue(sperre.nehmen())
        try:
            self.assertFalse(A.lesezeit_festhalten(self.kontroll, "FR", messung))
        finally:
            sperre.freigeben()
        self.assertFalse(A.lesezeit_festhalten(self.kontroll, "FR", messung, sperre=sperre))
        self.assertTrue(A.lesezeit_festhalten(self.kontroll, "FR", messung))
        self.assertNotIn(GEHEIM, ziel.read_text())
        daten = json.loads(ziel.read_text())
        self.assertEqual(len(daten), 576)
        self.assertEqual(daten[-1], dict(messung, markt="FR"))

    def test_unvollstaendige_watchlist_kein_ok(self):
        self.zuteilen([raum()])
        erg = self.lauf(FakeZE(watch=False))
        self.assertNotEqual(erg["health"][0]["state"], "ok")

    def test_zuteilung_alt_oder_kaputt(self):
        self.zuteilen([raum()], alter_ms=A.ZUTEILUNG_MAX_ALTER_MS + 1)
        self.assertEqual(self.lauf(FakeZE())["zustand"], "keine_zuteilung")
        self.zuteilen([dict(raum(), market="AT")])
        self.assertEqual(self.lauf(FakeZE())["grund"], "raum_form")
        self.zut.write_text("{kaputt", encoding="ascii")
        self.assertEqual(self.lauf(FakeZE())["grund"], "zuteilung_unlesbar")

    def test_zuteilung_eindeutig_eigene_zuerst_begrenzt(self):
        self.zuteilen([raum(room_id="111", eigen=False), raum(room_id="222"), raum(market="FR", room_id="111"),
                       raum(room_id="333")])
        r = A.zuteilung_lesen(self.zut, T.NOW, max_raeume=10)
        self.assertEqual([x["room_id"] for x in r], ["222", "333", "111"][:A.MAX_RAEUME_HART])
        self.assertEqual(len(A.zuteilung_lesen(self.zut, T.NOW)), 1)          # Standard: 1 Raum

    def test_euler_sperre_halt_kein_weiterer_raum(self):
        self.zuteilen([raum(), raum(room_id="444")])
        ze = FakeZE(modus="sperre")
        erg = self.lauf(ze, max_raeume=2)
        self.assertEqual((ze.aufrufe, erg["halt"]), (1, True))
        row = erg["health"][0]
        self.assertEqual(row["state"], "degraded")

    def test_401_403_429_dauerhafte_sendesperre_und_alarm(self):
        for code in (401, 403, 429):
            self.setUp()
            self.zuteilen([raum()])
            erg = self.lauf(FakeZE(), senden=Server(code=code))
            self.assertTrue(erg["risiko"])
            self.assertEqual((self.health, len(self.alarme)), ([], 1))
            self.assertEqual(len(list((self.spool.offen).glob("*.json"))), 1)    # Daten bleiben liegen
            srv = Server()
            self.assertEqual(self.lauf(FakeZE(), senden=srv)["zustand"], "prozess_halt")  # selber Prozess
            A._PROZESS_HALT = None                                                         # neuer Prozess
            self.assertEqual(self.lauf(FakeZE(), senden=srv)["zustand"], "halt_dauerhaft")   # neuer Prozess
            self.assertEqual(srv.ev, set())
            self.tearDown()

    def test_429_beim_health_versand(self):
        self.zuteilen([raum()])

        def health_429(_payload):
            raise S.SendeFehler(429)
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        erg = A.lauf(aktiv=True, ze=FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                     halt_ordner=self.halt_ordner,
                     zuteilung_pfad=self.zut, senden=Server(), health_senden=health_429, api_key_fn=lambda: GEHEIM,
                     approved=lambda *_: True, watchlist=lambda: T.LIST, kontingent=lambda *_: True,
                     pause_fn=lambda: False, versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: T.NOW)
        self.assertTrue(erg["risiko"])
        self.assertTrue((self.kontroll / A.SENDESPERRE).exists())
        self.assertEqual(self.lauf(FakeZE())["zustand"], "prozess_halt")
        A._PROZESS_HALT = None
        self.assertEqual(self.lauf(FakeZE())["zustand"], "halt_dauerhaft")

    def test_euler_sperre_kein_versand_buendel_bleiben(self):
        self.zuteilen([raum()])
        srv = Server()
        erg = self.lauf(FakeZE(sperre="lokal"), senden=srv)
        self.assertEqual((srv.ev, erg["versand"]), (set(), None))
        self.assertEqual(len(list(self.spool.offen.glob("*.json"))), 1)
        self.assertEqual(erg["health"][0]["state"], "degraded")
        self.assertEqual(self.lauf(FakeZE(), senden=srv)["versand"]["bestaetigt"], 1)   # nach Freigabe

    def test_leere_zuteilung_mit_sperre_kein_versand(self):
        self.zuteilen([raum()])
        self.lauf(FakeZE(sperre="euler_halt"))          # Buendel liegt
        self.zuteilen([])
        srv = Server()
        erg = self.lauf(FakeZE(sperre="euler_halt"), senden=srv)
        self.assertEqual((srv.ev, erg["versand"]), (set(), None))

    def test_ungeprueft_stoppt_raumschleife(self):
        self.zuteilen([raum(), raum(room_id="555")])
        ze = FakeZE(modus="ungeprueft")
        erg = self.lauf(ze, max_raeume=2)
        self.assertEqual((ze.aufrufe, erg["halt"]), (1, True))

    def test_abdeckung_je_raum_und_sollmenge(self):
        # DE mit Daten, FR nur Raumbeleg ohne Nutzdaten -> FR nie ok
        self.zuteilen([raum(), raum(market="FR", room_id="777", eigen=False)])

        class ZweiMaerkte(FakeZE):
            def euler_einmal(self, room, *a, **k):
                if room.base["market"] == "FR":
                    self.aufrufe += 1
                    return {"zustand": "verbunden", "grund": None, "raumbeleg": True}
                return FakeZE.euler_einmal(self, room, *a, **k)
        erg = self.lauf(ZweiMaerkte(), max_raeume=2)
        st = {r["market"]: r["state"] for r in erg["health"]}
        self.assertEqual(st["DE"], "ok")
        self.assertNotEqual(st["FR"], "ok")
        # Sollmenge: zwei DE-Raeume zugeteilt, Grenze 1 -> DE nicht ok (Teilabdeckung)
        self.setUp()
        self.zuteilen([raum(), raum(room_id="888")])
        erg = self.lauf(FakeZE(), max_raeume=1)
        self.assertNotEqual(erg["health"][0]["state"], "ok")
        self.tearDown()

    def test_altbestand_belegt_keine_abdeckung(self):
        self.zuteilen([raum()])
        self.lauf(FakeZE(sperre="lokal"))               # Buendel aus Lauf 1 liegt
        self.zuteilen([raum()])
        erg = self.lauf(FakeZE(leer=True))              # Lauf 2 liest ohne Daten, sendet Altbestand
        self.assertEqual(erg["versand"]["bestaetigt"], 1)
        self.assertNotEqual(erg["health"][0]["state"], "ok")

    def test_main_standard_aus_und_entwurf_verweigert(self):
        self.assertEqual(A.main([]), 0)
        self.assertEqual(A.main(["--aktiv"]), 3)


if __name__ == "__main__":
    unittest.main()
