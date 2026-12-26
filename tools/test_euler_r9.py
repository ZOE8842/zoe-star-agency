"""Runde 9 (Rueckfragen Oberchat zu v8): Halt-Orte eindeutig, und ein Lauf-Vorbehalt verhindert den naechsten Start,
wenn der Halt an keinem Ort geschrieben werden konnte. Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402


class R9(TA.Aufrufer):
    def test_halt_orte_eindeutig_kontroll_und_halt_ordner(self):
        self.assertEqual(A.HALT_ORTE, ("kontroll_ordner", "halt_ordner"))     # Spool ist KEIN Halt-Ort
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE(), senden=TA.Server(code=429))
        self.assertTrue((self.kontroll / A.HALT_DATEI).exists())
        self.assertTrue((self.halt_ordner / A.HALT_DATEI).exists())
        self.assertFalse((self.spool.ordner / A.HALT_DATEI).exists())

    def test_halt_nirgends_schreibbar_naechster_prozess_startet_nicht(self):
        self.zuteilen([TA.raum()])
        echt = A._halt_datei_anlegen

        def anlegen(pfad, grund):
            if Path(pfad).name == A.HALT_DATEI:
                raise OSError("voll")
            return echt(pfad, grund)
        with patch("euler_aufrufer._halt_datei_anlegen", side_effect=anlegen):
            erg = self.lauf(TA.FakeZE(modus="ungeprueft"))
        self.assertEqual(erg["zustand"], "blocked")
        A._PROZESS_HALT = None                               # neuer Prozess
        ze = TA.FakeZE()
        self.zuteilen([TA.raum()])
        self.assertEqual(self.lauf(ze)["zustand"], "halt_dauerhaft")
        self.assertEqual(ze.aufrufe, 0)

    def test_vorbehalt_nicht_schreibbar_kein_leser(self):
        self.zuteilen([TA.raum()])
        echt = A._halt_datei_anlegen

        def anlegen(pfad, grund):
            if Path(pfad).name == A.VORBEHALT_DATEI:
                raise OSError("voll")
            return echt(pfad, grund)
        ze = TA.FakeZE()
        with patch("euler_aufrufer._halt_datei_anlegen", side_effect=anlegen):
            self.lauf(ze)
        self.assertEqual(ze.aufrufe, 0)
        self.assertIn("vorbehalt_nicht_speicherbar", self.alarme)

    def test_sauberer_lauf_entfernt_vorbehalt(self):
        self.zuteilen([TA.raum()])
        self.assertEqual(self.lauf(TA.FakeZE())["zustand"], "gelaufen")
        for o in (self.kontroll, self.halt_ordner):
            self.assertFalse((o / A.VORBEHALT_DATEI).exists())

    def test_handsperre_entfernt_vorbehalt_und_blockiert_nicht_dauerhaft(self):
        self.zuteilen([TA.raum()])
        self.lauf(TA.FakeZE(modus="sperre"))
        self.assertFalse((self.halt_ordner / A.VORBEHALT_DATEI).exists())
        self.zuteilen([TA.raum()])
        self.assertNotEqual(self.lauf(TA.FakeZE())["zustand"], "halt_dauerhaft")

    def test_liegengebliebener_vorbehalt_gilt_als_halt(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        (self.halt_ordner / A.VORBEHALT_DATEI).write_text("", encoding="ascii")   # Absturz mitten im Raum
        self.zuteilen([TA.raum()])
        ze = TA.FakeZE()
        self.assertEqual(self.lauf(ze)["zustand"], "halt_dauerhaft")
        self.assertEqual(ze.aufrufe, 0)


class R9Pruefer(TA.Aufrufer):
    """Befunde des unabhaengigen Pruefers zu v8."""

    # P2-1: Dauerhalt von aussen waehrend des Laufs -> kein Health
    def test_halt_aussen_im_lauf_kein_health(self):
        self.zuteilen([TA.raum()])
        h = self.halt_ordner

        class ZE(TA.FakeZE):
            def euler_einmal(s, room, *a, **k):
                e = TA.FakeZE.euler_einmal(s, room, *a, **k)
                (h / A.HALT_DATEI).write_text("Mensch", encoding="ascii")
                return e
        srv = TA.Server()
        self.lauf(ZE(), senden=srv)
        self.assertEqual(srv.ev, set())
        self.assertEqual(self.health, [])

    def test_halt_ordner_weg_im_lauf_kein_health(self):
        self.zuteilen([TA.raum()])
        h = self.halt_ordner

        class ZE(TA.FakeZE):
            def euler_einmal(s, room, *a, **k):
                e = TA.FakeZE.euler_einmal(s, room, *a, **k)
                import shutil
                shutil.rmtree(h, ignore_errors=True)
                return e
        self.lauf(ZE())
        self.assertEqual(self.health, [])

    # P3-1: Abbruch (BaseException) schreibt den Dauerhalt und wird weitergereicht
    def test_abbruch_schreibt_halt(self):
        self.zuteilen([TA.raum()])

        class Abbruch(TA.FakeZE):
            def euler_einmal(s, *a, **k):
                s.aufrufe += 1
                raise KeyboardInterrupt()
        with self.assertRaises(KeyboardInterrupt):
            self.lauf(Abbruch())
        self.assertTrue((self.halt_ordner / A.HALT_DATEI).exists())

    # P3-2: Halt nicht speicherbar bei Risiko -> "blocked"
    def test_risiko_halt_nicht_speicherbar_blocked(self):
        self.zuteilen([TA.raum()])
        echt = A._halt_datei_anlegen

        def anlegen(pfad, grund):
            if Path(pfad).name == A.HALT_DATEI:
                raise OSError("voll")
            return echt(pfad, grund)
        with patch("euler_aufrufer._halt_datei_anlegen", side_effect=anlegen):
            erg = self.lauf(TA.FakeZE(), senden=TA.Server(code=429))
        self.assertEqual(erg["zustand"], "blocked")

    # P3-4: Health-Ablehnung als SendeFehler(400/413/422) = "abgelehnt"
    def test_health_sendefehler_400_abgelehnt(self):
        import euler_spool as S
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        erg = A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                     halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                     health_senden=lambda _: (_ for _ in ()).throw(S.SendeFehler(422)), api_key_fn=lambda: "x",
                     approved=lambda *_: True, watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True,
                     pause_fn=lambda: False, versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(erg["health_fehler"], "abgelehnt")

    def test_ohne_code_kein_dauerhalt(self):
        self.zuteilen([TA.raum()])
        class Abbruch(TA.FakeZE):
            def euler_einmal(s, *a, **k):
                s.aufrufe += 1
                return dict(zustand="euler_ungeprueft", grund="transport_ohne_code", raumbeleg=False)
        ze = Abbruch()
        erg = self.lauf(ze)
        self.assertEqual(ze.aufrufe, 1)
        self.assertFalse(erg["halt"])
        self.assertEqual(erg["zustand"], "transport_ohne_code")
        self.assertFalse((self.halt_ordner / A.HALT_DATEI).exists())
        self.assertFalse((self.kontroll / A.HALT_DATEI).exists())

    def test_raumwechsel_laesst_zweiten_markt_zu(self):
        self.zuteilen([TA.raum("DE", "12345678901234567"), TA.raum("FR")])
        class Wechsel(TA.FakeZE):
            def euler_einmal(s, room, *a, **k):
                if room.base["market"] == "DE":
                    s.aufrufe += 1
                    return dict(zustand="euler_ungeprueft", grund="raum_gewechselt", raumbeleg=False)
                return super().euler_einmal(room, *a, **k)
        ze = Wechsel()
        erg = self.lauf(ze, max_raeume=2)
        self.assertEqual(ze.aufrufe, 2)
        self.assertIn("raum_gewechselt", self.alarme)
        self.assertFalse(erg["halt"])
        self.assertFalse((self.kontroll / A.HALT_DATEI).exists())

    # P3-5: "verbunden" nur mit Raumbeleg is True
    def test_verbunden_ohne_raumbeleg_ist_halt(self):
        self.zuteilen([TA.raum()])

        class OhneBeleg(TA.FakeZE):
            def euler_einmal(s, *a, **k):
                s.aufrufe += 1
                return {"zustand": "verbunden", "grund": None}      # kein raumbeleg
        erg = self.lauf(OhneBeleg())
        self.assertTrue(erg["halt"])
        self.assertTrue((self.halt_ordner / A.HALT_DATEI).exists())

    # P3-6: Trennung der Orte und keine Junction auch im Lauf
    def test_lauf_prueft_trennung_der_orte(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        erg = A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                     halt_ordner=self.kontroll, zuteilung_pfad=self.zut, senden=TA.Server(),
                     health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                     watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                     versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(erg["zustand"], "nicht_eingerichtet")

    @unittest.skipUnless(__import__("os").name == "nt", "nur Windows")
    def test_halt_ordner_als_junction_abgewiesen(self):
        import _winapi
        ziel = Path(self.tmp.name) / "anderswo"
        ziel.mkdir()
        _winapi.CreateJunction(str(ziel), str(self.halt_ordner))
        A.einrichten(self.kontroll, Path(self.tmp.name) / "h2", self.spool.ordner)
        self.zuteilen([TA.raum()])
        erg = A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                     halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                     health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                     watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                     versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(erg["zustand"], "nicht_eingerichtet")
        __import__("os").rmdir(self.halt_ordner)

    # P3-7: Gross-/Kleinschreibung
    def test_halt_kleingeschrieben_gilt(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        (self.halt_ordner / A.HALT_DATEI.lower()).write_text("Mensch", encoding="ascii")
        self.zuteilen([TA.raum()])
        self.assertEqual(self.lauf(TA.FakeZE())["zustand"], "halt_dauerhaft")

    # P3-8: Quarantaene legt keinen verschwundenen Spool still neu an
    def test_quarantaene_legt_nichts_an(self):
        import euler_spool as S
        sp = S.Spool(Path(self.tmp.name) / "q" / "spool", min_frei=0)
        sp.anlegen = False
        p = sp.offen / ("00000000000000000001_" + "a" * 32 + ".json")
        self.assertFalse(sp.in_quarantaene(p, "server_400"))
        self.assertFalse((Path(self.tmp.name) / "q").exists())

    # P3-10: Grund wird gefiltert
    def test_grund_gefiltert(self):
        self.zuteilen([TA.raum()])

        class Wirr(TA.FakeZE):
            def euler_einmal(s, *a, **k):
                s.aufrufe += 1
                return {"zustand": "euler_ungeprueft", "grund": "C:\\pfad mit Geheimnis"}
        self.lauf(Wirr())
        self.assertRegex(A._PROZESS_HALT, r"^[a-z0-9_]{1,40}$")


if __name__ == "__main__":
    unittest.main()
