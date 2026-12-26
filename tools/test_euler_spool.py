"""Tests ENTWURF EULER-QUEUE-0916 (02). Nur Testdaten, nur Temp-Ordner, kein Netz.
Aufruf: python -I -B -m unittest discover -s C:\\Projects\\_zoe_euler_spool -p "test_*.py" """
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import euler_spool as S  # noqa: E402
S._TEST_BASIS = tempfile.gettempdir()   # Tests: Temp als zugelassene Basis (Betrieb: LOCALAPPDATA ohne Temp)


def ev(i, market="DE", room="7000000000000000001"):
    return {"market": market, "room_id": room, "event_id": f"e{i}", "kind": "gift"}


def mt(i, market="DE", room="7000000000000000001"):
    return {"market": market, "room_id": room, "source": "room_euler", "measured_at": f"2026-12-23T08:{i:02d}:00Z"}


def teile(n_ev=2, n_mt=1, start=0):
    out = []
    if n_ev:
        out.append({"events": [ev(start + i) for i in range(n_ev)]})
    if n_mt:
        out.append({"metrics": [mt(start + i) for i in range(n_mt)]})
    return tuple(out)


class FakeServer:
    """Wie live_ingest: unique (market,event_id) bzw. (market,room_id,source,measured_at)."""
    def __init__(self, ablehnen_bei=None, fehler_bei=None):
        self.ev, self.mt, self.aufrufe = set(), set(), 0
        self.ablehnen_bei, self.fehler_bei = ablehnen_bei, fehler_bei

    def __call__(self, teil):
        self.aufrufe += 1
        if self.fehler_bei == self.aufrufe:
            raise ConnectionError("netz")
        if self.ablehnen_bei == self.aufrufe:
            raise S.Abgelehnt()
        (art, zeilen), = teil.items()
        neu = 0
        for z in zeilen:
            k = (z["market"], z["event_id"]) if art == "events" else (z["market"], z["room_id"], z["source"], z["measured_at"])
            ziel = self.ev if art == "events" else self.mt
            if k not in ziel:
                ziel.add(k)
                neu += 1
        return {"ok": True, "written": {art: neu}}


class Basis(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.ordner = Path(self.tmp.name) / "spool"
        self.sp = S.Spool(self.ordner, min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    def offen_dateien(self):
        return sorted(p.name for p in (self.ordner / "offen").glob("*.json"))


class Ablage(Basis):
    def test_ok_alle_teile_in_einer_datei(self):
        self.assertIs(self.sp.enqueue(teile(), meta={"market": "DE", "watch_complete": True}), True)
        f = self.offen_dateien()
        self.assertEqual(len(f), 1)
        b = json.loads((self.ordner / "offen" / f[0]).read_text(encoding="ascii"))
        self.assertEqual(b["zaehler"], {"events": 2, "metrics": 1})
        self.assertEqual(len(b["teile"]), 2)
        self.assertFalse(list((self.ordner / "offen").glob(".*tmp")))

    def test_ungueltige_form_false_ohne_datei(self):
        for parts in [[], (), ({"events": []},), ({"x": [1]},), ({"events": [ev(1)], "metrics": [mt(1)]},),
                      ({"events": ["roh"]},), [{"events": [ev(1)]}], ({"events": [ev(i) for i in range(2001)]},)]:
            self.assertIs(self.sp.enqueue(parts), False, parts if len(str(parts)) < 80 else "gross")
        self.assertEqual(self.offen_dateien(), [])

    def test_meta_nur_erlaubte_felder(self):
        self.assertIs(self.sp.enqueue(teile(), meta={"secUid": "x"}), False)
        self.assertIs(self.sp.enqueue(teile(), meta={"market": "AT"}), False)

    def test_doppelt_ablegen_eine_datei(self):
        self.assertTrue(self.sp.enqueue(teile()))
        self.assertTrue(self.sp.enqueue(teile()))
        self.assertEqual(len(self.offen_dateien()), 1)

    def test_ablage_voll_dateien_und_bytes_und_platte(self):
        sp = S.Spool(self.ordner, min_frei=0, max_dateien=1)
        self.assertTrue(sp.enqueue(teile(start=0)))
        self.assertIs(sp.enqueue(teile(start=10)), False)
        self.assertEqual(sp.letzter_fehler, "ablage_voll_dateien")
        sp2 = S.Spool(self.ordner, min_frei=0, max_bytes_gesamt=10)
        self.assertIs(sp2.enqueue(teile(start=20)), False)
        self.assertEqual(sp2.letzter_fehler, "ablage_voll_bytes")
        sp3 = S.Spool(self.ordner, min_frei=10 ** 18)
        self.assertIs(sp3.enqueue(teile(start=30)), False)
        self.assertEqual(sp3.letzter_fehler, "platte_voll")
        self.assertEqual(len(self.offen_dateien()), 1)

    def test_nicht_schreibbar(self):
        datei = Path(self.tmp.name) / "keinordner"
        datei.write_text("x")
        self.assertIs(S.Spool(datei, min_frei=0).enqueue(teile()), False)

    def test_fsync_oder_replace_scheitert_keine_reste(self):
        for ziel in ("euler_spool.os.fsync", "euler_spool._umbenennen"):
            with patch(ziel, side_effect=OSError("io")):
                self.assertIs(self.sp.enqueue(teile()), False)
            self.assertEqual(self.offen_dateien(), [])
            self.assertFalse([p for p in (self.ordner / "offen").iterdir()])   # kein Temp-Rest

    def test_quittungen_defekt_fail_closed(self):
        self.ordner.mkdir(parents=True)
        (self.ordner / "quittungen.json").write_text("{kaputt", encoding="ascii")
        self.assertIs(self.sp.enqueue(teile()), False)
        self.assertEqual(self.sp.letzter_fehler, "quittungen_defekt")

    def test_drive_und_alter_leser_abgewiesen(self):
        for o in ("G:/Meine Ablage/x", str(Path(self.tmp.name) / "zoe_live_raster" / "spool")):
            sp = S.Spool(o, min_frei=0)
            self.assertIs(sp.enqueue(teile()), False)
            self.assertEqual(sp.letzter_fehler, "ordner_unzulaessig")

    def test_temp_rest_wird_befoerdert(self):
        # Strom weg nach fsync, vor dem Umbenennen: Temp liegt noch -> naechster Zugriff befoerdert
        self.assertTrue(self.sp.enqueue(teile(start=0)))
        f = self.ordner / "offen" / self.offen_dateien()[0]
        rest = f.with_name(f".{f.name}.1.2.tmp")
        os.replace(f, rest)
        self.assertTrue(self.sp.sender_sperren())     # Aufraeumen nur unter der Sendersperre
        self.assertEqual(self.sp.offene(), [])        # junger Rest: koennte gerade geschrieben werden
        self.assertTrue(rest.exists())
        alt = rest.stat().st_mtime - 2 * S.TMP_ALTER_S
        os.utime(rest, (alt, alt))
        kaputt = f.with_name(".00000000000000000001_" + "0" * 32 + ".json.1.3.tmp")
        kaputt.write_bytes(b"{halb")
        os.utime(kaputt, (alt, alt))
        self.assertEqual(len(self.sp.offene()), 1)
        self.assertFalse(kaputt.exists())             # alter, ungueltiger Rest wird geloescht
        self.assertEqual(len(self.offen_dateien()), 1)
        self.assertFalse(rest.exists())
        self.sp.sender_freigeben()


class Versand(Basis):
    def test_absturz_zwischen_ablage_und_versand(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        del self.sp                                   # "Absturz": neue Instanz liest von der Platte
        sp = S.Spool(self.ordner, min_frei=0)
        srv = FakeServer()
        erg = S.sende_offene(sp, srv)
        self.assertEqual((erg["bestaetigt"], erg["offen"]), (1, 0))
        self.assertEqual((len(srv.ev), len(srv.mt)), (2, 1))
        self.assertTrue(S.import_ok(erg))
        self.assertEqual(self.offen_dateien(), [])

    def test_netzfehler_bleibt_offen_bestaetigter_teil_nicht_erneut(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        srv = FakeServer(fehler_bei=2)
        erg = S.sende_offene(self.sp, srv)
        self.assertEqual((erg["bestaetigt"], erg["fehlgeschlagen"]), (0, 1))
        self.assertFalse(S.import_ok(erg))
        self.assertEqual(len(self.offen_dateien()), 1)
        srv.fehler_bei = None
        n = srv.aufrufe
        erg2 = S.sende_offene(self.sp, srv)
        # out51 P2 (Bauleitung 26.12.): der Netzfehler-Teil steht "unterwegs" ohne Ergebnis -> ungeklaert, das
        # Buendel wird nie erneut gesendet (auch der bestaetigte Teil nicht), bleibt mit Quittung liegen
        self.assertEqual(srv.aufrufe - n, 0)
        self.assertEqual((erg2["bestaetigt"], erg2["ungeklaert"], erg2["offen"]), (0, 1, 1))
        self.assertFalse(S.import_ok(erg2))
        self.assertEqual(len(self.offen_dateien()), 1)
        self.assertEqual((len(srv.ev), len(srv.mt)), (2, 0))

    def test_absturz_nach_serverannahme_vor_quittung_keine_doppelzaehlung(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        srv = FakeServer()
        echt = self.sp.quittung_schreiben
        zaehler = {"n": 0}

        def stirbt(p, q):
            zaehler["n"] += 1
            if zaehler["n"] == 3:                     # 1 = Versuch, 2 = unterwegs, 3 = Teil-Quittung -> Absturz
                raise OSError("absturz")
            return echt(p, q)
        with patch.object(self.sp, "quittung_schreiben", side_effect=stirbt):
            erg = S.sende_offene(self.sp, srv)
        self.assertEqual(erg["fehlgeschlagen"], 1)
        n = srv.aufrufe
        erg2 = S.sende_offene(self.sp, srv)
        # out51 P2 (Bauleitung 26.12.): Teil 0 steht "unterwegs" ohne Ergebnis -> ungeklaert, KEIN erneuter Versand
        # (frueher: Wiederholung mit Status "wiederholt"); Server zaehlt nichts doppelt, Buendel bleibt liegen
        self.assertEqual(srv.aufrufe, n)
        self.assertEqual((erg2["bestaetigt"], erg2["ungeklaert"], erg2["offen"]), (0, 1, 1))
        self.assertEqual((len(srv.ev), len(srv.mt)), (2, 0))
        self.assertEqual(erg2["abgleiche"], [])
        self.assertEqual((erg2["abgleich_fehler"], erg2["wiederholt"], erg2["quarantaene"]), (0, 0, 0))
        self.assertEqual(len(self.offen_dateien()), 1)
        self.assertFalse(S.import_ok(erg2))           # ungeklaert = offen -> ehrlich kein ok

    def test_absturz_nach_quittung_vor_loeschen_kein_neuversand(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        srv = FakeServer()

        def stirbt(p, bid, zustand="bestaetigt"):
            self.sp._status_setzen(bid, zustand)      # Nachweis liegt, Loeschen kommt nicht mehr
            raise OSError("absturz")
        with patch.object(self.sp, "erledigt", side_effect=stirbt):
            erg0 = S.sende_offene(self.sp, srv)       # Ergebnis kommt trotzdem zurueck
        self.assertEqual((erg0["fehlgeschlagen"], erg0["bestaetigt"]), (1, 0))
        self.assertFalse(S.import_ok(erg0))
        n = srv.aufrufe
        self.assertEqual(n, 2)
        erg = S.sende_offene(self.sp, srv)
        self.assertEqual(srv.aufrufe, n)              # nichts erneut gesendet
        self.assertEqual(self.offen_dateien(), [])
        self.assertEqual(erg["bestaetigt"], 0)
        self.assertIs(self.sp.enqueue(teile()), True)  # gleiches Buendel: bestaetigt -> nicht neu abgelegt
        self.assertEqual(self.offen_dateien(), [])

    def test_server_lehnt_ab_quarantaene_nie_erneut(self):
        self.assertTrue(self.sp.enqueue(teile(start=0), meta={"watch_complete": True}))
        self.assertTrue(self.sp.enqueue(teile(start=50), meta={"watch_complete": True}))
        srv = FakeServer(ablehnen_bei=1)
        erg = S.sende_offene(self.sp, srv)
        # Buendel 1: events abgelehnt, metrics trotzdem gesendet -> Quarantaene; Buendel 2 normal
        self.assertEqual((erg["quarantaene"], erg["offen"], erg["bestaetigt"]), (1, 0, 1))
        self.assertEqual((srv.aufrufe, len(srv.ev), len(srv.mt)), (4, 2, 2))
        self.assertFalse(S.import_ok(erg))
        q = list((self.ordner / "quarantaene").glob("*.json"))
        self.assertEqual(len(q), 1)
        self.assertEqual((self.ordner / "quarantaene" / (q[0].name + ".grund")).read_text(), "server_400")
        S.sende_offene(self.sp, srv)
        self.assertEqual(srv.aufrufe, 4)              # nie erneut
        self.assertIs(self.sp.enqueue(teile(start=0)), True)   # abgelehntes Buendel nicht neu ablegen
        self.assertEqual(self.offen_dateien(), [])

    def test_unbelegte_antwort_bleibt_offen(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        erg = S.sende_offene(self.sp, lambda teil: {"ok": False})
        self.assertEqual((erg["bestaetigt"], erg["fehlgeschlagen"]), (0, 1))
        self.assertEqual(len(self.offen_dateien()), 1)
        self.assertFalse(S.import_ok(erg))

    def test_stiller_fehlbetrag_quarantaene(self):
        self.assertTrue(self.sp.enqueue(teile(n_mt=0), meta={"watch_complete": True}))
        erg = S.sende_offene(self.sp, lambda teil: {"written": {"events": 1}})   # 2 gesendet, 1 angenommen
        self.assertEqual((erg["quarantaene"], erg["abgleich_fehler"]), (1, 1))
        self.assertFalse(S.import_ok(erg))
        q = list((self.ordner / "quarantaene").glob("*.json"))
        self.assertEqual((self.ordner / "quarantaene" / (q[0].name + ".grund")).read_text(), "abgleich_fehlbetrag")

    def test_defekt_plus_gueltig_kein_import_ok(self):
        self.assertTrue(self.sp.enqueue(teile(start=0), meta={"watch_complete": True}))
        self.assertTrue(self.sp.enqueue(teile(start=50), meta={"watch_complete": True}))
        f = self.ordner / "offen" / self.offen_dateien()[0]
        f.write_bytes(f.read_bytes().replace(b'"watch_complete":true', b'"watch_complete":false'))  # meta manipuliert
        erg = S.sende_offene(self.sp, FakeServer())
        self.assertEqual((erg["bestaetigt"], erg["quarantaene"]), (1, 1))
        self.assertFalse(S.import_ok(erg))

    def test_zweiter_sender_gesperrt(self):
        self.assertTrue(self.sp.enqueue(teile()))
        anderer = S.Spool(self.ordner, min_frei=0)
        self.assertTrue(anderer.sender_sperren())
        erg = S.sende_offene(self.sp, FakeServer())
        self.assertTrue(erg["gesperrt"])
        self.assertEqual(len(self.offen_dateien()), 1)
        anderer.sender_freigeben()
        self.assertEqual(S.sende_offene(self.sp, FakeServer())["bestaetigt"], 1)

    def test_liegengebliebene_sperrdatei_blockiert_nicht(self):
        self.ordner.mkdir(parents=True)
        (self.ordner / "sender.lock").write_bytes(b"")   # Datei eines abgestuerzten Senders
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": True}))
        self.assertEqual(S.sende_offene(self.sp, FakeServer())["bestaetigt"], 1)

    def test_defekte_quittung_quarantaene_nie_erneut(self):
        self.assertTrue(self.sp.enqueue(teile(start=0), meta={"watch_complete": True}))
        self.assertTrue(self.sp.enqueue(teile(start=50), meta={"watch_complete": True}))
        f = self.ordner / "offen" / self.offen_dateien()[0]
        f.with_suffix(".quittung").write_text("{kaputt", encoding="ascii")
        srv = FakeServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertEqual((erg["quarantaene"], erg["bestaetigt"], srv.aufrufe), (1, 1, 2))  # zweites laeuft weiter
        self.assertTrue((self.ordner / "quarantaene" / f.with_suffix(".quittung").name).exists())
        self.assertFalse(S.import_ok(erg))

    def test_fehlbetrag_bei_nicht_unterwegs_gewesenem_teil(self):
        self.assertFalse(S.abgleich({"events": 3}, {"written": {"events": 1}}, wiederholung=True)["ok"])
        self.assertFalse(S.abgleich({"events": 3}, {"written": {"events": 2}}, wiederholung=False)["ok"])

    def test_defekte_datei_quarantaene(self):
        self.assertTrue(self.sp.enqueue(teile()))
        f = self.ordner / "offen" / self.offen_dateien()[0]
        f.write_bytes(f.read_bytes().replace(b'"e0"', b'"eX"'))   # Inhalt passt nicht zum Hash
        erg = S.sende_offene(self.sp, FakeServer())
        self.assertEqual(erg["bestaetigt"], 0)
        self.assertEqual(self.offen_dateien(), [])
        self.assertEqual(len(list((self.ordner / "quarantaene").glob("*.json"))), 1)

    def test_watchlist_unvollstaendig_kein_ok(self):
        self.assertTrue(self.sp.enqueue(teile(), meta={"watch_complete": False}))
        srv = FakeServer()
        erg = S.sende_offene(self.sp, srv)
        # out51 P2 (Bauleitung 26.12.): watch_complete False wird nicht gesendet, sondern zurueckgehalten
        self.assertEqual((erg["bestaetigt"], erg["zurueckgehalten"], erg["offen"], srv.aufrufe), (0, 1, 1, 0))
        self.assertEqual(len(self.offen_dateien()), 1)
        self.assertFalse(S.import_ok(erg))


class Zustand(unittest.TestCase):
    def test_abgleich(self):
        self.assertTrue(S.abgleich({"events": 3}, {"written": {"events": 3}})["ok"])
        self.assertFalse(S.abgleich({"events": 3}, {"written": {"events": 2}, "events_rejected": 1})["ok"])
        self.assertFalse(S.abgleich({"events": 3}, {"written": {"events": 2}})["ok"])          # stiller Fehlbetrag
        self.assertEqual(S.abgleich({"events": 3}, {"written": {"events": 0}}, wiederholung=True)["arten"]["events"]["status"], "wiederholt")
        self.assertFalse(S.abgleich({"events": 3}, {"written": {"events": 4}})["ok"])
        self.assertFalse(S.abgleich({"events": 3}, {"ok": True})["ok"])
        self.assertFalse(S.abgleich({"events": 3}, {"written": {"events": True}})["ok"])

    def test_import_ok_nie_ohne_buendel(self):
        self.assertFalse(S.import_ok({"bestaetigt": 0}))
        self.assertTrue(S.import_ok({"bestaetigt": 1}))
        for k in ("offen", "fehlgeschlagen", "quarantaene", "watch_unvollstaendig", "abgleich_fehler", "wiederholt"):
            self.assertFalse(S.import_ok({"bestaetigt": 1, k: 1}), k)


class AnschlussAdapter(Basis):
    """Schnappschuss von tools/zoe_euler.py (prep/euler-n04, Arbeitsstand 00) nur als Testgrundlage."""
    def test_convert_legt_ab_und_merkt_erst_danach(self):
        import test_zoe_euler as T
        import zoe_euler as E
        r = T.context("DE")
        rows = r.convert(T.sample(), T.LIST, T.NOW,
                         enqueue=lambda parts: self.sp.enqueue(parts, meta={"market": "DE", "watch_complete": r.watch_complete_lauf}))
        self.assertEqual(len(self.offen_dateien()), 1)
        self.assertTrue(r.seen)
        b = json.loads((self.ordner / "offen" / self.offen_dateien()[0]).read_text(encoding="ascii"))
        self.assertEqual(b["zaehler"]["events"], len(rows["events"]))
        self.assertNotIn("secUid", json.dumps(b))
        r2 = T.context("FR")
        voll = S.Spool(self.ordner, min_frei=10 ** 18)
        with self.assertRaisesRegex(E.EulerUngeprueft, "^queue_failed$"):
            r2.convert(T.sample(), T.LIST, T.NOW, enqueue=voll.enqueue)
        self.assertFalse(r2.seen)                     # Ablage gescheitert -> nichts als gesehen gemerkt


if __name__ == "__main__":
    unittest.main()
