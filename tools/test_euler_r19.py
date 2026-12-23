"""Runde 19 (Codex v18: 1 P2): Health meldet nie 'ok', wenn die Ablage nach dem Versand verloren geht.
Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import shutil
import sys
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402


class R19(TA.Aufrufer):
    def roh(self, ze):
        return A.lauf(aktiv=True, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll,
                      halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                      health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                      watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                      versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)

    def zustaende(self):
        return [z["state"] for p in self.health for z in p["health"]]

    def vorbereiten(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)

    def test_normalfall_ok(self):
        self.vorbereiten()
        self.roh(TA.FakeZE())
        self.assertEqual(self.zustaende(), ["ok"])                  # Gegenprobe: gesunder Lauf meldet ok

    def test_spool_weg_im_sperrgrund_kein_ok(self):
        self.vorbereiten()
        offen = self.spool.offen
        z = {"n": 0}

        class ZE(TA.FakeZE):
            def sperrgrund(s, d):
                z["n"] += 1
                if offen.exists() and z["n"] > 1 and not any(offen.glob("*.json")):   # erst NACH dem Versand
                    shutil.rmtree(offen)
                return None
        self.roh(ZE())
        self.assertNotIn("ok", self.zustaende())
        self.assertIn("ablage_weg", self.alarme)

    def test_spool_weg_beim_zeilenbau_kein_ok(self):
        self.vorbereiten()
        offen = self.spool.offen

        class ZE(TA.FakeZE):
            @staticmethod
            def health_row(*a, **k):
                if offen.exists():
                    shutil.rmtree(offen)                            # verschwindet nach der ok-Berechnung
                return TA.E.health_row(*a, **k)
        self.roh(ZE())
        self.assertNotIn("ok", self.zustaende())
        self.assertIn("ablage_weg", self.alarme)


class R19Pruefer(R19):
    """Pruefer v18 P3-1, P3-2, P3-4, P3-6."""

    def roh_kw(self, **kw):
        args = dict(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                    halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                    health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                    watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                    versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        args.update(kw)
        return A.lauf(**args)

    # P3-1: eigener Ablageverlust ist kein "fremder" Halt
    def test_ablageverlust_nicht_halt_extern(self):
        self.vorbereiten()

        def health(p):
            self.health.append(p)
            shutil.rmtree(self.halt_ordner)
        erg = self.roh_kw(health_senden=health)
        self.assertEqual(erg["zustand"], "ablage_weg")
        self.assertFalse(erg["halt_extern"])

    # P3-2: ein einzelner voruebergehender Fehler in der Ablagepruefung ist kein Dauerhalt
    def test_einzelner_listdir_fehler_kein_dauerhalt(self):
        from unittest.mock import patch
        self.vorbereiten()
        echt = A._ablage_ok
        z = {"n": 0, "an": False}

        def ablage(*a, **k):
            if z["an"] and z["n"] == 0:
                z["n"] += 1
                return False                                     # genau ein voruebergehender Fehlschlag im Lauf
            return echt(*a, **k)

        class ZE(TA.FakeZE):
            def euler_einmal(s, *a, **k):
                z["an"] = True                                   # erst im Lauf (nicht beim Start)
                return super().euler_einmal(*a, **k)
        with patch("euler_aufrufer._ablage_ok", side_effect=ablage):
            erg = self.roh_kw(ze=ZE())
        self.assertEqual(z["n"], 1)
        self.assertEqual(erg["zustand"], "gelaufen")
        self.assertFalse((self.halt_ordner / A.HALT_DATEI).exists())
        self.assertNotIn("ablage_weg", self.alarme)

    # P3-4: health_ungeklaert setzt den Prozess-Halt auch, wenn der Alarm wirft
    def test_health_ungeklaert_halt_vor_alarm(self):
        self.vorbereiten()

        def alarm(g):
            if g == "health_ungeklaert":
                raise ValueError("telegram")
            self.alarme.append(g)

        def health(_p):
            raise RuntimeError("x")
        with self.assertRaises(RuntimeError):
            self.roh_kw(health_senden=health, alarm_fn=alarm)
        self.assertEqual(A._PROZESS_HALT, "health_ungeklaert")

    # P3-6 (Schaerfung von r18): nach ablage_weg wird Health wirklich gesendet, als blocked/euler_halt
    def test_health_nach_ablage_weg_blocked(self):
        import test_euler_r15 as R15
        self.vorbereiten()
        q = self.spool.quar
        self.roh_kw(ze=R15.AdapterNah(lambda: shutil.rmtree(q)))
        self.assertTrue(self.health)
        zeilen = [z for p in self.health for z in p["health"]]
        self.assertTrue(zeilen)
        for z in zeilen:
            self.assertEqual(z["state"], "blocked")
            self.assertNotIn("lokal", str(z))


if __name__ == "__main__":
    unittest.main()
