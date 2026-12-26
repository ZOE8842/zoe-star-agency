"""Runde 30b (Pruefer v29 P3-1/3/4): zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r25 as R25  # noqa: E402
import test_euler_r29 as R29  # noqa: E402

RAUM = "7000000000000000001"
META = {"market": "DE", "room_id": RAUM, "lauf": R25.LAUF, "watch_complete": True}


class R30b(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sp = S.Spool(Path(self.tmp.name) / "sp", min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    # P3-1: Grund der Zurueckstellung im Ergebnis
    def test_grund_der_zurueckstellung(self):
        h = R29.R29("setUp")
        h.sp = self.sp
        bid = h._grosse_komponente()
        self.sp._status_setzen(bid, "quarantaene")
        erg = S.sende_offene(self.sp, R25.SchluesselServer())
        self.assertEqual(erg.get("zf_gruende"), ["zf_status_unklar"])

    # P3-4: defekte Kopie MIT Quittung -> alle Kopien der ID in die Quarantaene, nichts erneut senden
    def test_defekte_kopie_mit_quittung_alles_quarantaene(self):
        self.assertTrue(self.sp.enqueue(({"metrics": [dict(R25.basis("DE"), likes_total=1)]},), meta=dict(META)))
        (p, b), = self.sp.offene()
        kaputt = p.with_name("0" * 19 + "1_" + b["id"] + ".json")
        kaputt.write_bytes(b"{kaputt")
        q = S.leere_quittung(b["id"])
        q["versuche"] = 1
        q["ergebnisse"] = {"0": {"status": "vollstaendig", "gesendet": 1, "angenommen": 1}}
        kaputt.with_suffix(".quittung").write_bytes(S._kanonisch(q))
        srv = R25.SchluesselServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertEqual(srv.aufrufe, 0)
        self.assertFalse(S.import_ok(erg))
        self.assertEqual(list(self.sp.offen.glob("*.json")), [])


class R30bAufrufer(TA.Aufrufer):
    def test_alarm_nennt_grund(self):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        R25.zwei_buendel(self.spool, "DE")
        self.zuteilen([])
        with patch.object(S, "MAX_ERSETZT", 0):
            A.lauf(aktiv=True, ze=TA.FakeZE(), spool=self.spool, kontroll_ordner=self.kontroll,
                   halt_ordner=self.halt_ordner, zuteilung_pfad=self.zut, senden=R25.SchluesselServer(),
                   health_senden=self.health.append, api_key_fn=lambda: "x", approved=lambda *_: True,
                   watchlist=lambda: TA.T.LIST, kontingent=lambda *_: True, pause_fn=lambda: False,
                   versand_freigabe=lambda: True, alarm_fn=self.alarme.append, jetzt_ms_fn=lambda: TA.T.NOW)
        self.assertIn("zusammenfuehrung_zurueckgestellt", self.alarme)
        self.assertIn("zusammenfuehrung_ersetzt_voll", self.alarme)


if __name__ == "__main__":
    unittest.main()
