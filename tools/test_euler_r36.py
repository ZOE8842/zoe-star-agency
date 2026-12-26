"""Runde 36 (Codex v35 P2): eine gescheiterte Vorpruefung liefert verbindlich False; das Original wird nie ungefiltert
gespeichert. Zuerst rot, dann Korrektur. Nur Temp-Ordner, kein Netz."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_r25 as R25  # noqa: E402
import test_euler_r33b as R33b  # noqa: E402


class R36(R33b.R33b):
    def groesse_original(self, z, meta):
        t, zaehler = S.teile_pruefen(({"metrics": [z]},))
        kopf = {"v": S.VERSION, "id": S._hash(t), "angelegt_ns": 10 ** 18, "meta": meta, "zaehler": zaehler,
                "teile": t}
        return len(S._kanonisch({**kopf, "pruefsumme": S._hash(kopf)}))

    def test_vorpruefung_rechnet_wie_spool_mit_19_stellen(self):
        meta = {"market": "DE", "room_id": "7000000000000000001", "lauf": "0" * 16, "watch_complete": True}
        z = dict(R25.basis("DE"), likes_total=19, viewers_now=7)
        n = self.groesse_original(z, meta)
        with patch.object(S, "MAX_BYTES_BUENDEL", n):
            self.assertTrue(A.lieferung_wie_spool_gueltig(({"metrics": [z]},), meta))   # passt genau
        with patch.object(S, "MAX_BYTES_BUENDEL", n - 1):
            self.assertFalse(A.lieferung_wie_spool_gueltig(({"metrics": [z]},), meta))

    def test_gescheiterte_vorpruefung_liefert_false_ohne_ablage(self):
        gespeichert = []
        echt = S.Spool.enqueue

        def enqueue(selbst, parts, meta=None):
            gespeichert.append(parts)
            return echt(selbst, parts, meta=meta)

        def lief(room):
            z = dict(room.base, source="room_ws", measured_at=R25.T0, likes_total=19, viewers_now=7)
            return [({"metrics": [z]},)]
        echt_pruef = A.lieferung_wie_spool_gueltig

        def pruef(teile, meta):
            zeilen = [z for t in teile for k, zs in t.items() if k == "metrics" for z in zs]
            if any(z.get("viewers_now") == 7 and z.get("likes_total") == 19 for z in zeilen):
                return False                               # nur die Testlieferung scheitert in der Vorpruefung
            return echt_pruef(teile, meta)
        with patch.object(S.Spool, "enqueue", enqueue), \
                patch("euler_aufrufer.lieferung_wie_spool_gueltig", side_effect=pruef):
            out = self.ergebnisse(lief)
        self.assertEqual(out, [False])
        self.assertFalse(any("likes_total" in z for p in gespeichert for t in (p or ()) if isinstance(t, dict)
                             for k, zs in t.items() for z in zs if isinstance(z, dict)))


if __name__ == "__main__":
    unittest.main()
