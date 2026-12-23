"""Runde 33b (Codex v33 P2): fehlerhafte Adapter-Lieferungen bleiben sichtbar abgelehnt, auch wenn der Like-Filter
sie leeren wuerde. Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import sys
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r25 as R25  # noqa: E402


class R33b(TA.Aufrufer):
    def ergebnisse(self, lieferungen):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        self.zuteilen([TA.raum()])
        out = []

        class ZE(TA.FakeZE):
            def euler_einmal(s, room, handle, api_key, *, enqueue, **kw):
                erg = super().euler_einmal(room, handle, api_key, enqueue=enqueue, **kw)
                for x in lieferungen(room):
                    out.append(enqueue(x))
                return erg
        A.lauf(aktiv=True, ze=ZE(), spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=self.halt_ordner,
               zuteilung_pfad=self.zut, senden=TA.Server(), health_senden=self.health.append, api_key_fn=lambda: "x",
               approved=lambda *_: True, watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True,
               pause_fn=lambda: False, versand_freigabe=lambda: True, alarm_fn=self.alarme.append,
               jetzt_ms_fn=lambda: TA.T.NOW)
        return out

    def test_fehlerhafte_lieferungen_sichtbar_abgelehnt(self):
        def lief(room):
            z = dict(room.base, source="room_ws", measured_at=R25.T0, likes_total=1)
            zu_viele = tuple({"metrics": [dict(z)]} for _ in range(S.MAX_TEILE + 1))   # Teilegrenze ueberschritten
            gemischt = ({"metrics": []}, {"events": [R25.ev("DE", 1)]})      # kaputter Teil + gueltige Ereignisse
            return [None, (), ({"metrics": []},), ({"metrics": [{}]},), zu_viele, gemischt]
        vorher = len(list(self.spool.offen.glob("*.json"))) if self.spool.offen.exists() else 0
        self.assertEqual(self.ergebnisse(lief), [False] * 6)
        del vorher

    def test_gueltige_reine_like_lieferung_ist_erfolg(self):
        def lief(room):
            z = dict(room.base, source="room_ws", measured_at=R25.T0, likes_total=1)
            return [({"metrics": [z]},)]
        self.assertEqual(self.ergebnisse(lief), [True])


if __name__ == "__main__":
    unittest.main()
