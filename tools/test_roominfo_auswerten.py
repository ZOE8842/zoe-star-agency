"""Tests HOST-1619 Auswertehilfe. Offline, nur kuenstliche Daten, Temp-Ordner, keine Werte in der Ausgabe.
Die Eingabedateien entstehen ueber den echten Weg der Felddiagnose (zoe_euler.roominfo_typen ->
euler_aufrufer.roominfo_festhalten), damit das Schema nicht auseinanderlaeuft. Aufruf: python -I -B test_roominfo_auswerten.py"""
import contextlib
import io
import json
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HIER = Path(__file__).resolve().parent
sys.path.insert(0, str(HIER / "tools"))
sys.path.insert(0, str(HIER))
import zoe_euler as e  # noqa: E402
import euler_spool as S  # noqa: E402
import test_euler_spool  # noqa: E402,F401   (S._TEST_BASIS = Temp)
import euler_aufrufer as A  # noqa: E402
import roominfo_auswerten as R  # noqa: E402

GEHEIM = ("6900000000000000777", "7000000000000000555", "QQQQsecQQQQ")
MIT_HOST = {"data": {"user": {"numeric_uid": GEHEIM[0], "sec_uid": GEHEIM[2]}, "room_info": {"id": GEHEIM[1]}}}
OHNE_HOST = {"data": {"room_info": {"id": GEHEIM[1], "status": 2}}}
PFADE = frozenset(e.ROOMINFO_PFADE)


class Auswerten(unittest.TestCase):
    def setUp(self):
        self.netz = patch.object(socket.socket, "connect", side_effect=AssertionError("Netz gesperrt"))
        self.netz.start()
        self.tmp = tempfile.TemporaryDirectory()
        self.ordner = Path(self.tmp.name)
        self.datei = self.ordner / A.ROOMINFO_DATEI

    def tearDown(self):
        self.netz.stop()
        self.tmp.cleanup()

    def festhalten(self, nutzlast, markt="DE"):
        self.assertTrue(A.roominfo_festhalten(self.ordner, e.roominfo_typen(nutzlast), markt, PFADE))

    def lauf(self, pfad=None):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            rc = R.main([str(pfad or self.datei)])
        return rc, out.getvalue(), json.loads(out.getvalue())

    def test_stabiles_feld_wird_kandidat_ohne_wert(self):
        for _ in range(3):
            self.festhalten(MIT_HOST)
        rc, text, aus = self.lauf()
        self.assertEqual(rc, 0)
        de = aus["maerkte"]["DE"]
        self.assertEqual((de["nachrichten"], de["urteil"]), (3, "kandidat_feld"))
        self.assertEqual(sorted(de["stabile_felder"]), ["data.user.numeric_uid", "data.user.sec_uid"])
        self.assertEqual(aus["empfaenger"], "unknown")
        for w in GEHEIM:
            self.assertNotIn(w, text)                         # nie ein Wert, auch nicht die Raum-ID
        self.assertNotIn("data.room_info.id", de["stabile_felder"])   # Raum-ID ist kein Host-Kandidat

    def test_feld_nicht_in_jeder_nachricht(self):
        self.festhalten(MIT_HOST)
        self.festhalten(OHNE_HOST)
        rc, _, aus = self.lauf()
        de = aus["maerkte"]["DE"]
        self.assertEqual((rc, de["urteil"], de["stabile_felder"]), (0, "kein_kandidat", []))
        k = {x["pfad"]: x for x in de["kandidaten"]}
        self.assertFalse(k["data.user.numeric_uid"]["in_jeder_nachricht"])

    def test_typwechsel_ist_kein_kandidat(self):
        self.festhalten(MIT_HOST)
        self.festhalten({"data": {"user": {"numeric_uid": None, "sec_uid": GEHEIM[2]}}})
        _, _, aus = self.lauf()
        de = aus["maerkte"]["DE"]
        k = {x["pfad"]: x for x in de["kandidaten"]}
        self.assertEqual(k["data.user.numeric_uid"]["typen"], {"null": 1, "str": 1})
        self.assertEqual(de["urteil"], "kein_kandidat")       # sec_uid allein reicht nicht fuer host_id

    def test_unlesbare_nachricht_verhindert_stabil(self):
        self.festhalten(MIT_HOST)
        self.festhalten("{kaputt")                            # json_text, nicht lesbar -> Form "unlesbar"
        _, _, aus = self.lauf()
        self.assertEqual(aus["maerkte"]["DE"]["urteil"], "kein_kandidat")

    def test_maerkte_getrennt(self):
        self.festhalten(MIT_HOST, "DE")
        self.festhalten(OHNE_HOST, "FR")
        _, _, aus = self.lauf()
        self.assertEqual((aus["maerkte"]["DE"]["urteil"], aus["maerkte"]["FR"]["urteil"]),
                         ("kandidat_feld", "kein_kandidat"))

    def schreiben(self, daten: bytes):
        self.datei.write_bytes(daten)
        return self.lauf()

    def test_fail_closed(self):
        gut = {"v": 1, "maerkte": {"DE": {"nachrichten": 1, "formen": {"objekt": 1},
                                          "felder": {"data.user.numeric_uid=str": 1}}}}
        rc, _, aus = self.schreiben(json.dumps(gut).encode("ascii"))
        self.assertEqual((rc, aus["maerkte"]["DE"]["urteil"]), (0, "kandidat_feld"))
        faelle = {
            "datei_fehlt": None,
            "kein_json": b"{",
            "doppelter_schluessel": b'{"v": 1, "v": 1, "maerkte": {}}',
            "schema": json.dumps({"v": 2, "maerkte": {}}).encode(),
            "feld": json.dumps({"v": 1, "maerkte": {"DE": {"nachrichten": 1, "formen": {"objekt": 1},
                                                           "felder": {"data.geheim.wert=str": 1}}}}).encode(),
            "zaehler_widerspruch": json.dumps({"v": 1, "maerkte": {"DE": {"nachrichten": 1, "formen": {"objekt": 1},
                                                                          "felder": {"data.user.id=str": 2}}}}).encode(),
            "zaehler": json.dumps({"v": 1, "maerkte": {"DE": {"nachrichten": True, "formen": {},
                                                              "felder": {}}}}).encode(),
            "zu_gross": b" " * (R.MAX_BYTES + 1),
        }
        for grund, daten in faelle.items():
            with self.subTest(grund=grund):
                if daten is None:
                    self.datei.unlink(missing_ok=True)
                    rc, _, aus = self.lauf(self.ordner / "fehlt.json")
                else:
                    rc, _, aus = self.schreiben(daten)
                self.assertEqual((rc, aus["fehler"], aus["empfaenger"]), (2, grund, "unknown"))

    def test_fail_closed_codex_r1(self):
        """Codex R1 P2: Version typstreng; Feldzaehler je Pfad (ueber alle Typen) hoechstens die Zahl der
        auswertbaren Nachrichten (objekt/json_text)."""
        def datei(v=1, formen=None, felder=None, n=1):
            return json.dumps({"v": v, "maerkte": {"DE": {"nachrichten": n, "formen": formen or {"objekt": n},
                                                          "felder": felder or {}}}}).encode()
        faelle = {
            "v_bool": (datei(v=True), "schema"),
            "v_float": (b'{"v": 1.0, "maerkte": {}}', "schema"),
            "zwei_typen_eine_nachricht": (datei(felder={"owner.id=str": 1, "owner.id=int": 1}), "zaehler_widerspruch"),
            "feld_ohne_auswertbare_nachricht": (datei(formen={"unlesbar": 1}, felder={"owner.id=str": 1}),
                                                "zaehler_widerspruch"),
        }
        for name, (daten, grund) in faelle.items():
            with self.subTest(fall=name):
                rc, _, aus = self.schreiben(daten)
                self.assertEqual((rc, aus.get("fehler")), (2, grund))

    def test_weitere_gueltige_faelle(self):
        """Codex R1 P3: json_text-Form, stabile ganze Zahl, bool ist kein Kandidat, leere Diagnose."""
        for _ in range(2):
            self.festhalten(json.dumps({"owner": {"id": 6900000000000000777}}))   # json_text, int
        _, text, aus = self.lauf()
        de = aus["maerkte"]["DE"]
        self.assertEqual((de["formen"], de["urteil"], de["stabile_felder"]), ({"json_text": 2}, "kandidat_feld",
                                                                              ["owner.id"]))
        self.assertNotIn("6900000000000000777", text)
        self.datei.unlink()
        for _ in range(2):
            self.festhalten({"owner": {"id": True}})
        _, _, aus = self.lauf()
        self.assertEqual(aus["maerkte"]["DE"]["urteil"], "kein_kandidat")
        rc, _, aus = self.schreiben(b'{"v": 1, "maerkte": {}}')
        self.assertEqual((rc, aus["maerkte"], aus["empfaenger"]), (0, {}, "unknown"))

    def test_schreibt_nichts(self):
        """Begrenzter Nachweis (Codex R1 P3): gesperrt sind Path.write_bytes/write_text, verglichen wird der
        Temp-Ordner. Andere Schreibwege prueft der Test nicht; der Code hat keine (nur read_bytes, print)."""
        self.festhalten(MIT_HOST)
        vorher = {p: p.read_bytes() for p in self.ordner.iterdir()}
        with patch("pathlib.Path.write_bytes", side_effect=AssertionError("nie schreiben")), \
                patch("pathlib.Path.write_text", side_effect=AssertionError("nie schreiben")):
            rc, _, _ = self.lauf()
        self.assertEqual(rc, 0)
        self.assertEqual({p: p.read_bytes() for p in self.ordner.iterdir()}, vorher)

    def test_art(self):
        for pfad, soll in (("data.user.numeric_uid", "host_id"), ("owner.id_str", "host_id"),
                           ("data.room_info.owner_user_id", "host_id"), ("data.anchor.secUid", "host_sec_uid"),
                           ("data.room_info.id", None), ("owner.roomId", None), ("data.user.unique_id", None)):
            self.assertEqual(R.art(pfad), soll, pfad)


if __name__ == "__main__":
    unittest.main()
