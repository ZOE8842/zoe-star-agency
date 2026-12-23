"""Runde 35 (Codex v34 P2): die ORIGINAL-Lieferung wird mit allen reinen Pruefungen des Spools geprueft
(Struktur, JSON ohne NaN, Groesse), bevor Likes gefiltert werden. Zuerst rot, dann Korrektur. Nur Temp-Ordner."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import test_euler_r25 as R25  # noqa: E402
import test_euler_r33b as R33b  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402


class R35(R33b.R33b):
    def test_nan_im_like_wert_sichtbar_abgelehnt(self):
        def lief(room):
            z = dict(room.base, source="room_ws", measured_at=R25.T0, likes_total=float("nan"), viewers_now=7)
            nur_like = dict(room.base, source="room_ws", measured_at=R25.T0, likes_total=float("inf"))
            return [({"metrics": [z]},), ({"metrics": [nur_like]},)]
        self.assertEqual(self.ergebnisse(lief), [False, False])

    def test_zu_grosse_original_lieferung_sichtbar_abgelehnt(self):
        def lief(room):
            basis = dict(room.base, source="room_ws")
            zeilen = [dict(basis, measured_at=f"2026-12-23T12:00:{i:02d}.000Z", likes_total=i) for i in range(40)]
            zeilen.append(dict(basis, measured_at=R25.T0, viewers_now=7))
            return [({"metrics": zeilen},)]
        with patch.object(S, "MAX_BYTES_BUENDEL", 3000):          # Original zu gross, gefiltert waere es klein
            self.assertEqual(self.ergebnisse(lief), [False])

    def test_gueltige_lieferung_mit_likes_weiter_erfolg(self):
        def lief(room):
            z = dict(room.base, source="room_ws", measured_at=R25.T0, likes_total=19, viewers_now=7)
            return [({"metrics": [z]},)]
        self.assertEqual(self.ergebnisse(lief), [True])


class R35Weitere(R33b.R33b):
    """Pruefer v34: weitere Abweichungen vom Spool (bytes, Schluessel keine Zeichenkette); P3-1 Thread ohne Alarm."""

    def test_bytes_und_fremder_schluessel_sichtbar_abgelehnt(self):
        def lief(room):
            z1 = dict(room.base, source="room_ws", measured_at=R25.T0, likes_total=b"x")
            z2 = dict(room.base, source="room_ws", measured_at=R25.T0, likes_total=1)
            z2[2] = None
            return [({"metrics": [z1]},), ({"metrics": [z2]},)]
        self.assertEqual(self.ergebnisse(lief), [False, False])

    def test_reine_like_lieferung_ohne_alarm_aus_dem_thread(self):
        import threading
        from unittest.mock import patch
        import euler_aufrufer as A
        aufrufe = []
        echt = A._ablage_ok
        z = {"an": False}

        def ablage(*a, **kw):
            if z["an"]:
                return False
            return echt(*a, **kw)

        def lief(room):
            z["an"] = True
            return [({"metrics": [dict(room.base, source="room_ws", measured_at=R25.T0, likes_total=1)]},)]
        echt_alarm = self.alarme.append

        def alarm(g):
            aufrufe.append(threading.current_thread().name)
            echt_alarm(g)
        with patch("euler_aufrufer._ablage_ok", side_effect=ablage):
            self.alarme = []
            A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
            self.zuteilen([TA.raum()])
            out = []

            class ZE(TA.FakeZE):
                def euler_einmal(s, room, handle, api_key, *, enqueue, **kw):
                    erg = super().euler_einmal(room, handle, api_key, enqueue=enqueue, **kw)
                    t = threading.Thread(target=lambda: out.append(enqueue(lief(room)[0])), name="zoe-euler-enqueue")
                    t.start()
                    t.join()
                    return erg
            A.lauf(aktiv=True, ze=ZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                   halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=TA.Server(),
                   health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                   watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                   versand_freigabe=lambda: True, alarm_fn=alarm, jetzt_ms_fn=lambda: TA.T.NOW)
        # v36 (Pruefer v35 P3-2): der Thread prueft nur die Spool-Orte (intakt) -> True; den Ablageverlust
        # (hier _ablage_ok False) haelt der Hauptlauf fest, nie der Adapter-Thread
        self.assertEqual(out, [True])
        self.assertNotIn("zoe-euler-enqueue", aufrufe)            # kein Alarm/Halt aus dem Adapter-Thread
        self.assertTrue(aufrufe)                                  # der Hauptlauf hat den Verlust alarmiert


class R35Zaehler(TA.Aufrufer):
    """PAKETPRUEFUNG-1519 Punkt 1: ohne Freigabe Aufrufzaehler von senden und health_senden je 0."""

    def test_ohne_freigabe_aufrufzaehler_null(self):
        import euler_aufrufer as A
        from test_euler_spool import teile
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.assertTrue(self.spool.enqueue(teile(), meta={"watch_complete": True}))    # Altbestand
        self.zuteilen([TA.raum()])
        z = {"senden": 0, "health": 0}

        def senden(teil):
            z["senden"] += 1
            return TA.Server()(teil)

        def health(p):
            z["health"] += 1
        for frei in (lambda: False, lambda: None):
            A._PROZESS_HALT = None
            A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                   halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=senden, health_senden=health,
                   api_key_fn=lambda: "x", approved=lambda *_: True, watchlist=lambda: TA.T.LIST,
                   kontingent=lambda *_: True, pause_fn=lambda: False, versand_freigabe=frei,
                   alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertEqual(z, {"senden": 0, "health": 0})


if __name__ == "__main__":
    unittest.main()
