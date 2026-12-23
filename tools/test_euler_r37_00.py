"""00 (23.12.2026, Uebernahme v37): Empfaenger-ID in Ziffernform pruefen, bevor ein Geschenk als Gast verworfen wird
(Hinweis 02 / Oberchat P3-1 zu zoe_euler.py). Nur Testdaten, kein Netz."""
import unittest

import test_zoe_euler as T


class EmpfaengerForm(unittest.TestCase):
    def test_kaputte_empfaenger_id_mit_host_ist_unknown_nicht_gast(self):
        # mit belegtem Host: kaputte ID ("abc", fuehrende Null, Leerzeichen, zu lang) -> genau ein Geschenk unknown
        for kaputt in ("abc", "0123", " 7", "7 ", "1" * 21):
            r = T.context()
            out = r.convert(dict(messages=[T.msg(1, toUser={"id": kaputt})]), T.LIST, T.NOW)["events"]
            self.assertEqual([x["recipient_role"] for x in out], ["unknown"], kaputt)
            self.assertEqual(r.stats["recipient_form"], 1, kaputt)
            self.assertEqual(r.stats["guest"], 0, kaputt)

    def test_gueltige_fremde_id_bleibt_gast(self):
        r = T.context()
        out = r.convert(dict(messages=[T.msg(1, toUser={"id": "7"})]), T.LIST, T.NOW)["events"]
        self.assertEqual(out, [])
        self.assertEqual(r.stats["guest"], 1)

    def test_ohne_host_unveraendert_unknown(self):
        r = T.context(host_id=None)
        out = r.convert(dict(messages=[T.msg(1, toUser={"id": "abc"})]), T.LIST, T.NOW)["events"]
        self.assertEqual([x["recipient_role"] for x in out], ["unknown"])


if __name__ == "__main__":
    unittest.main()


# ---- Hinweise 02/Oberchat zur Uebernahme v37: doppelte JSON-Schluessel, Testluecken ----
import json  # noqa: E402

import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_euler_r37 as R  # noqa: E402


class DoppelteSchluessel(TA.Aufrufer):
    def test_doppelter_schluessel_im_beleg_lehnt_die_zuteilung_ab(self):
        self.zuteilen([R.mit_beleg(TA.raum())])
        roh = self.zut.read_text(encoding="ascii")
        marke = '"host_beleg": {'
        if marke not in roh:
            marke = '"host_beleg":{'
        self.assertEqual(roh.count(marke), 1)
        self.zut.write_text(roh.replace(marke, marke + '"host_id": "7", '), encoding="ascii")
        with self.assertRaises(A.ZuteilungFehler) as f:
            A.zuteilung_lesen(self.zut, T.NOW, max_raeume=None)
        self.assertEqual(str(f.exception), "zuteilung_unlesbar")

    def test_doppelte_room_id_beleg_nur_in_zeile_2_wirkt_nicht(self):
        r = TA.raum()
        self.zuteilen([r, R.mit_beleg(r)])
        (z,) = A.zuteilung_lesen(self.zut, T.NOW, max_raeume=None)
        self.assertEqual((z["host_id"], z["host_sec_uid"]), (None, None))


class FreigabeLuecken(R.R37Freigabe):
    def test_ausnahme_dann_true_sendet_nichts(self):
        self.zuteilen([TA.raum()])
        folge = iter(["boom"])

        def frei():
            if next(folge, None) == "boom":
                raise RuntimeError("offline")
            return True
        erg, n = self.lauf_mit(frei)
        self.assertEqual((n, self.health), (0, []))

    def test_true_false_true_kein_health(self):
        self.zuteilen([TA.raum()])
        folge = iter([True, False])

        def frei():
            return next(folge, True)
        erg, n = self.lauf_mit(frei)
        self.assertEqual(self.health, [])
