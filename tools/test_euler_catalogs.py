# -*- coding: utf-8 -*-
"""Tests euler_catalogs.py (Vorlage Codex PAKETE-1639, ergaenzt von 04). Kein Netz.
Aufruf: cd tools && python -B test_euler_catalogs.py"""
import unittest
from unittest.mock import Mock

from euler_catalogs import RaumKatalog, agencies, gift_listed, room_gifts

R = "9007199254740993123"
A = {"agency_id": int(R), "name": "Test Agency", "contact": "excluded"}


def response(**kw):
    return Mock(return_value=(200, dict(code=200, **kw)))


def gift(**kw):
    info = dict(room_id=R, page_gifts=[9, 9], gift_overrides={})
    info.update(kw)
    return room_gifts(response(response=info), R, success_code=200)


class Catalogs(unittest.TestCase):
    def test_routes(self):
        get = response(agencies=[A, A], has_more=True)
        self.assertEqual(agencies(get, "Test", success_code=200), ("ok", (((R, "Test Agency"),), True)))
        get.assert_called_once_with("/webcast/agencies/catalog/search", {"query": "Test", "page": 1})
        get = response()
        self.assertEqual(room_gifts(get, R, success_code=200)[0], "unverified_room")
        get.assert_called_once_with("/webcast/rooms/" + R + "/gifts", {})

    def test_conflict(self):
        self.assertEqual(agencies(response(agencies=[A, dict(A, name="Other")], has_more=False), "Test",
                                  success_code=200)[0], "conflict")

    def test_empty(self):
        self.assertEqual(agencies(response(agencies=[], has_more=False), "Test", success_code=200)[0], "empty")
        self.assertEqual(gift(page_gifts=[])[0], "empty")

    def test_room(self):
        self.assertIs(gift_listed(gift(), R, "9"), True)
        self.assertIs(gift_listed(gift(), R, "8"), False)
        self.assertIsNone(gift_listed(gift(), "123", "9"))
        self.assertEqual(gift(room_id="123")[0], "unverified_room")

    def test_types(self):
        for v in [True, 0, 1.5, "9", None]:
            self.assertEqual(gift(page_gifts=[v])[0], "invalid")
            self.assertEqual(agencies(response(agencies=[dict(A, agency_id=v)], has_more=False), "Test",
                                      success_code=200)[0], "invalid")

    def test_einzelner_unsichtbarer_name_verwirft_nur_den_eintrag(self):
        # 00: "ZOE\u00a0Agency" o. ae. darf nicht die ganze Antwort ungueltig machen
        rows = [dict(A, agency_id=1, name="Gut Eins"), dict(A, agency_id=2, name="ZOE\u00a0Agency"),
                dict(A, agency_id=3, name="A\u200dB"), dict(A, agency_id=4, name="Steuer\x07"),
                dict(A, agency_id=5, name="\u200b"), dict(A, agency_id=6, name="   "), dict(A, agency_id=7, name="Gut Zwei")]
        zaehler = {}
        erg = agencies(response(agencies=rows, has_more=False), "Test", success_code=200, zaehler=zaehler)
        self.assertEqual(erg, ("ok", ((("1", "Gut Eins"), ("7", "Gut Zwei")), False)))
        self.assertEqual(zaehler, {"verworfen": 5})

    def test_alle_namen_unbrauchbar_ergibt_fehlerzustand_nie_leer(self):
        # Bauleitung: "leer" heisst ohne Treffer; alles verworfen ist ein Fehlerzustand
        rows = [dict(A, agency_id=1, name="\ufeff"), dict(A, agency_id=2, name="X\u2028Y")]
        zaehler = {}
        self.assertEqual(agencies(response(agencies=rows, has_more=True), "Test", success_code=200, zaehler=zaehler),
                         ("invalid", None))
        self.assertEqual(zaehler, {"verworfen": 2})

    def test_ohne_verwerfen_wie_bisher(self):
        zaehler = {}
        self.assertEqual(agencies(response(agencies=[], has_more=False), "Test", success_code=200, zaehler=zaehler),
                         ("empty", ((), False)))
        self.assertEqual(zaehler, {"verworfen": 0})

    def test_nur_kombinierende_zeichen_unsichtbar(self):
        # 00: U+034F (CGJ) und U+FE0F (Variationsselektor) sind Mn und zaehlen nicht als sichtbar
        rows = [dict(A, agency_id=1, name="\u034f"), dict(A, agency_id=2, name="\ufe0f"),
                dict(A, agency_id=3, name="A\ufe0f")]
        zaehler = {}
        erg = agencies(response(agencies=rows, has_more=False), "Test", success_code=200, zaehler=zaehler)
        self.assertEqual(erg, ("ok", ((("3", "A\ufe0f"),), False)))  # sichtbarer Name unveraendert
        self.assertEqual(zaehler, {"verworfen": 2})

    def test_namen_werden_nicht_umgeschrieben(self):
        erg = agencies(response(agencies=[dict(A, name=" Test Agency ")], has_more=False), "Test", success_code=200)
        self.assertEqual(erg, ("ok", (((R, " Test Agency "),), False)))

    def test_struktur_bleibt_streng(self):
        for row in ([1], [dict(A, agency_id="9")], [dict(A, name=5)], [dict(A, name="x" * 257)]):
            self.assertEqual(agencies(response(agencies=row, has_more=False), "Test", success_code=200)[0], "invalid")
        gut_und_kaputt = [dict(A, agency_id=1, name="ZOE\u00a0Agency"), dict(A, agency_id=True, name="X")]
        self.assertEqual(agencies(response(agencies=gut_und_kaputt, has_more=False), "Test", success_code=200)[0], "invalid")

    def test_no_retry(self):
        for fn, arg in [(room_gifts, R), (agencies, "Test")]:
            for answer, reason in [((403, {}), "denied"), ((401, {}), "denied"), ((429, {}), "limited"),
                                   ((302, {}), "http_error"), ((200, {"code": 404}), "api_error"),
                                   ((200, {}), "invalid"), ((200, {"code": False}), "invalid"), ((200, None), "invalid")]:
                get = Mock(return_value=answer)
                self.assertEqual(fn(get, arg, success_code=200), (reason, None))
                self.assertEqual(get.call_count, 1)
            self.assertEqual(fn(Mock(side_effect=TimeoutError), arg, success_code=200), ("client_error", None))

    def test_before_request(self):
        get = Mock()
        agencies(get, "xx", success_code=200)
        agencies(get, "Test\n", success_code=200)  # nicht druckbar
        room_gifts(get, "../", success_code=200)
        room_gifts(get, R + "\n", success_code=200)  # \Z: kein Zeilenende
        room_gifts(get, R, success_code=None)  # kein belegter Erfolgscode -> kein Abruf
        agencies(get, "Test", success_code=404)
        get.assert_not_called()

    def test_http_200_allein_kein_erfolg(self):
        # HTTP 200 mit fachlichem Fehler gilt nicht als Erfolg
        self.assertEqual(room_gifts(Mock(return_value=(200, {"code": 500})), R, success_code=200), ("api_error", None))

    def test_keine_kontakte_in_ausgabe(self):
        erg = agencies(response(agencies=[dict(A, website_url="https://x", tiktok_user_id="123")], has_more=False),
                       "Test", success_code=200)
        self.assertEqual(erg[0], "ok")
        self.assertNotIn("excluded", repr(erg))
        self.assertNotIn("https://x", repr(erg))


    def test_has_more_pflicht_und_hoechstens_25(self):
        self.assertEqual(agencies(response(agencies=[A]), "Test", success_code=200)[0], "invalid")
        self.assertEqual(agencies(response(agencies=[A], has_more=None), "Test", success_code=200)[0], "invalid")
        rows = [dict(A, agency_id=i + 1) for i in range(26)]
        self.assertEqual(agencies(response(agencies=rows, has_more=True), "Test", success_code=200)[0], "invalid")


class Sitzung(unittest.TestCase):
    def test_nach_wechsel_dauerhaft_leer(self):
        k = RaumKatalog("lauf1", "s1")
        k.merken("lauf1", "s2", gift())
        self.assertFalse(k.merken("lauf1", "s1", gift()))
        self.assertIsNone(k.gelistet("lauf1", "s1", R, "9"))

    def test_nur_selber_lauf_und_sitzung(self):
        k = RaumKatalog("lauf1", "s1")
        self.assertTrue(k.merken("lauf1", "s1", gift()))
        self.assertIs(k.gelistet("lauf1", "s1", R, "9"), True)
        self.assertIsNone(k.gelistet("lauf1", "s1", "123", "9"))  # anderer Raum: keine Aussage
        self.assertIsNone(k.gelistet("lauf2", "s1", R, "9"))  # anderer Lauf: verworfen
        self.assertIsNone(k.gelistet("lauf1", "s1", R, "9"))  # und danach auch fuer den alten Lauf weg

    def test_sitzungswechsel_verwirft(self):
        k = RaumKatalog("lauf1", "s1")
        k.merken("lauf1", "s1", gift())
        self.assertFalse(k.merken("lauf1", "s2", gift()))
        self.assertIsNone(k.gelistet("lauf1", "s1", R, "9"))

    def test_fehler_wird_nicht_gemerkt(self):
        k = RaumKatalog("lauf1", "s1")
        self.assertFalse(k.merken("lauf1", "s1", ("api_error", None)))
        self.assertFalse(k.merken("lauf1", "s1", gift(page_gifts=[])))  # leer: keine Aussage
        self.assertIsNone(k.gelistet("lauf1", "s1", R, "9"))

    def test_ohne_lauf_kein_katalog(self):
        with self.assertRaises(ValueError):
            RaumKatalog("", "s1")


if __name__ == "__main__":
    unittest.main(verbosity=1)
