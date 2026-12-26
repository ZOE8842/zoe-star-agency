"""Euler-Feed (Entwurf, NUR EULER). Nur synthetische Antworten, lokaler Temp-Ordner, kein Netz, kein Schlüssel.
Aufruf nur über den Wächter: python -I -B euler_einstieg/waechter_lauf.py --lesend . euler_einstieg/neu test_euler_feed"""
import io
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE)]
import euler_feed as f
import euler_zuteilung as z

JETZT = datetime(2026, 12, 26, 11, 0, 0, tzinfo=timezone.utc)
SEC = "MS4wLjABAAAA" + "x" * 20
HOST_ID = "7123456789012345678"          # > 2**53: als Zahl in JavaScript nicht verlustfrei
ROOM_ID = "7450000000000000001"
SCHLUESSEL = "geheim-NIE-AUSGEBEN"


def js(text):
    """Wie der Lieferant: Dezimaltext als JavaScript-Zahl (double) gerundet, als ganze Zahl im JSON."""
    return int(Decimal(repr(float(text))))


def raum(**w):
    # Realistisch (Befund Bauleitung 26.12. 01:40): id ist bereits gerundet, id_str exakt
    owner = {"id_str": HOST_ID, "id": js(HOST_ID), "sec_uid": SEC, "display_id": "Test_Name"}
    owner.update(w.pop("owner", {}))
    r = {"id_str": ROOM_ID, "id": js(ROOM_ID), "user_count": 42, "owner": owner}
    r.update(w)
    return r


def huelle(raeume, code=200, status_code=200, verpacken=True):
    data = [{"type": 1, "data": r} for r in raeume] if verpacken else list(raeume)
    return {"code": code, "response": {"data": {"status_code": status_code, "extra": {}, "data": data}}, "region": ""}


class Antwort:
    def __init__(self, body, status=200):
        self.status, self._body = status, body

    def read(self, n=-1):
        roh = self._body if isinstance(self._body, bytes) else json.dumps(self._body).encode("utf-8")
        return roh if n is None or n < 0 else roh[:n]


class Anfrage:
    def __init__(self, host, timeout, methode, pfad, kopf):
        self.host, self.timeout, self.methode, self.pfad, self.kopf = host, timeout, methode, pfad, kopf

    @property
    def region(self):
        return self.pfad.rsplit("=", 1)[1]


class Oeffner:
    """Ersatz für http.client.HTTPSConnection: liefert der Reihe nach vorbereitete Antworten (int = Status ohne
    Inhalt, Exception = Fehler beim Senden) und merkt sich jede Anfrage samt Kopf (ohne sie auszugeben)."""

    def __init__(self, *antworten):
        self.antworten, self.anfragen, self.geschlossen = list(antworten), [], 0

    def __call__(self, host, timeout=None):
        server = self

        class Verbindung:
            def request(self, methode, pfad, headers=None):
                self.anfrage = Anfrage(host, timeout, methode, pfad, dict(headers or {}))
                server.anfragen.append(self.anfrage)
                self.a = server.antworten.pop(0)
                if isinstance(self.a, Exception):
                    raise self.a

            def getresponse(self):
                return Antwort(b"{}", status=self.a) if isinstance(self.a, int) else self.a

            def close(self):
                server.geschlossen += 1

        return Verbindung()


def raster_lesen(pfad: Path) -> list:
    """Wie live_raster_sync.read_feed: unvollständige letzte Zeile ignorieren, _batch_at aus seen_at_utc."""
    teile = pfad.read_bytes().split(b"\n")
    if teile and teile[-1].strip():
        teile = teile[:-1]
    rows = []
    for zeile in teile:
        if zeile.strip():
            r = json.loads(zeile.decode("utf-8"))
            rows.append({**r, "_batch_at": datetime.fromisoformat(r["seen_at_utc"].replace("Z", "+00:00"))})
    return rows


class Abruf(unittest.TestCase):
    def test_anfrage_wie_zoe_euler_nur_region_und_schluessel_im_kopf(self):
        o = Oeffner(Antwort(huelle([raum()])))
        f.abrufen("DE", SCHLUESSEL, verbindung=o)
        req, = o.anfragen
        self.assertEqual((req.host, req.methode, req.pfad), ("api.eulerstream.com", "GET", "/tiktok/live/feed?region=DE"))
        # Genau ein Kopf, wie tools/zoe_euler.py: kein eigener oder nachgebauter User-Agent, kein Accept
        self.assertEqual(req.kopf, {"X-Api-Key": SCHLUESSEL})
        self.assertNotIn(SCHLUESSEL, req.pfad)
        self.assertEqual(req.timeout, f.TIMEOUT_S)
        self.assertEqual(o.geschlossen, 1)
        for verboten in ("webcast.tiktok.com", "max_time", "channel_id"):
            self.assertNotIn(verboten, req.pfad)
        # Standard ist die Klasse aus http.client (wie zoe_euler), kein urllib
        from http.client import HTTPSConnection
        import inspect
        self.assertIs(inspect.signature(f.abrufen).parameters["verbindung"].default, HTTPSConnection)
        self.assertIs(inspect.signature(f.lauf).parameters["verbindung"].default, HTTPSConnection)
        quelle = (HERE / "euler_feed.py").read_text(encoding="utf-8")
        self.assertNotIn("urllib.request", quelle)
        self.assertNotIn("User-Agent\":", quelle)

    def test_abbruch_und_fehler_ohne_schluessel_im_text(self):
        from http.client import RemoteDisconnected
        for code in (401, 403, 429):
            with self.subTest(code=code):
                o = Oeffner(code)
                with self.assertRaises(f.Abbruch) as ctx:
                    f.abrufen("DE", SCHLUESSEL, verbindung=o)
                self.assertEqual(ctx.exception.status, code)
                self.assertNotIn(SCHLUESSEL, str(ctx.exception))
                self.assertEqual((len(o.anfragen), o.geschlossen), (1, 1))   # kein zweiter Versuch
        # Größengrenze trennscharf: gültige JSON-Antwort, nur zu groß
        from unittest.mock import patch
        gross = Antwort(huelle([raum()] * 3))
        with patch.object(f, "MAX_ANTWORT", len(gross.read()) - 1), self.assertRaises(f.FeedFehler) as ctx:
            f.abrufen("DE", SCHLUESSEL, verbindung=Oeffner(gross))
        self.assertEqual(ctx.exception.args[0], "Antwort zu groß")
        with patch.object(f, "MAX_ANTWORT", len(gross.read())):
            self.assertEqual(f.abrufen("DE", SCHLUESSEL, verbindung=Oeffner(gross))["code"], 200)
        for a in (500, 204, OSError("netz"), RemoteDisconnected("zu"), Antwort(b"<html>"), Antwort({}, status=204)):
            with self.subTest(a=a), self.assertRaises(f.FeedFehler) as ctx:
                f.abrufen("DE", SCHLUESSEL, verbindung=Oeffner(a))
            self.assertNotIn(SCHLUESSEL, str(ctx.exception))
        with self.assertRaises(f.FeedFehler):
            f.abrufen("DE", "", verbindung=Oeffner())

    def test_sperrstatus_vor_dem_lesen_auch_wenn_lesen_scheitert(self):
        from http.client import IncompleteRead

        class KaputtesLesen(Antwort):
            def read(self, n=-1):
                raise IncompleteRead(b"")

        for code in (401, 403, 429):
            with self.subTest(code=code):
                o = Oeffner(KaputtesLesen(b"", status=code), Antwort(huelle([raum()])))
                with self.assertRaises(f.Abbruch) as ctx:
                    f.abrufen("DE", SCHLUESSEL, verbindung=o)
                self.assertEqual(ctx.exception.status, code)
                self.assertEqual(o.geschlossen, 1)

    def test_weiterleitung_wird_nie_verfolgt(self):
        for code in (301, 302, 307, 308):
            with self.subTest(code=code):
                o = Oeffner(code)
                with self.assertRaises(f.FeedFehler) as ctx:
                    f.abrufen("DE", SCHLUESSEL, verbindung=o)
                self.assertEqual(ctx.exception.args[0], f"HTTP {code}")
                self.assertEqual(len(o.anfragen), 1)                    # nur der eine Abruf bei Euler
                self.assertEqual(o.anfragen[0].host, "api.eulerstream.com")

    def test_huelle_auspacken(self):
        self.assertEqual(len(f.auspacken(huelle([raum(), raum(id_str="2")]))), 2)
        self.assertEqual(len(f.auspacken(huelle([raum()], status_code=0))), 1)      # TikTok-Originalwert
        self.assertEqual(len(f.auspacken(huelle([raum()], verpacken=False))), 1)    # Einträge direkt als Raum
        self.assertEqual(f.auspacken(huelle([])), [])
        kaputt = [None, [], {"code": 500}, huelle([raum()], code=201), huelle([raum()], status_code=1),
                  huelle([raum()], status_code=True), huelle([raum()], status_code=False),
                  {"code": 200, "response": {}}, {"code": 200, "response": {"data": {"status_code": 200}}},
                  {"code": 200, "response": {"data": {"status_code": 200, "data": {}}}}]
        for a in kaputt:
            with self.subTest(a=a), self.assertRaises(f.FeedFehler):
                f.auspacken(a)


class Zeile(unittest.TestCase):
    def test_felder_fuer_host_1619(self):
        for market in ("DE", "FR"):
            z_ = f.zeile(raum(), market, JETZT)
            self.assertEqual(z_, {"source": "euler", "market": market, "room_id": ROOM_ID, "sec_uid": SEC,
                                  "username": "test_name", "seen_at": "2026-12-26T12:00:00",
                                  "seen_at_utc": "2026-12-26T11:00:00Z", "zuschauer": 42, "host_id": HOST_ID})

    def test_host_id_verlustfrei_oder_gar_nicht(self):
        # Gültig: id_str allein, exakt gleiches id, belegte Rundung (> 2**53), id als gleicher Text
        for owner in ({"id": None}, {"id": int(HOST_ID)}, {"id": js(HOST_ID)}, {"id": HOST_ID}):
            with self.subTest(owner=owner):
                z_ = f.zeile(raum(owner=owner), "DE", JETZT)
                self.assertEqual(z_["host_id"], HOST_ID)
                self.assertNotIn("host_widerspruch", z_)
        klein = "123456789"                                              # <= 2**53: nur exakte Gleichheit
        self.assertEqual(f.zeile(raum(owner={"id_str": klein, "id": 123456789}), "DE", JETZT)["host_id"], klein)
        grenze = str(2 ** 53 + 1)                                        # knapp darüber: Rundung belegt
        self.assertEqual(f.zeile(raum(owner={"id_str": grenze, "id": js(grenze)}), "DE", JETZT)["host_id"], grenze)
        # Ohne gültigen id_str nie eine Host-ID, auch nicht aus einer (großen) Zahl in id
        for owner in ({"id_str": None, "id": int(HOST_ID)}, {"id_str": None, "id": js(HOST_ID)},
                      {"id_str": None, "id": float(HOST_ID)}, {"id_str": None, "id": None}, {"id_str": "", "id": None}):
            with self.subTest(owner=owner):
                z_ = f.zeile(raum(owner=owner), "DE", JETZT)
                self.assertNotIn("host_id", z_)
                self.assertNotIn("host_widerspruch", z_)
        # Echte Widersprüche: keine Host-ID, Widerspruch markiert
        for owner in ({"id": int(HOST_ID) + 1}, {"id": js(HOST_ID) + 1}, {"id": float(HOST_ID)}, {"id": True},
                      {"id": "7123456789012345856"}, {"id_str": klein, "id": 123456788},
                      {"id_str": klein, "id": js(klein) + 1}, {"id_str": "012"}, {"id_str": "１２"},
                      {"id_str": "1.0"}, {"id_str": "1" * 21}, {"id_str": 7123456789012345678}):
            with self.subTest(owner=owner):
                z_ = f.zeile(raum(owner=owner), "DE", JETZT)
                self.assertNotIn("host_id", z_)
                self.assertTrue(z_["host_widerspruch"])

    def test_rundung_nur_oberhalb_2_hoch_53(self):
        # Unterhalb der Grenze ist die Projektion die Zahl selbst; eine Abweichung ist dort nie eine Rundung
        self.assertEqual(f._dezimal(str(2 ** 53), 2 ** 53), (str(2 ** 53), False))
        self.assertEqual(f._dezimal(str(2 ** 53), 2 ** 53 + 1), (None, True))
        # Viele große IDs wie im Befund (40/40): exakter id_str + gerundetes id werden angenommen
        for n in range(40):
            text = str(7_000_000_000_000_000_000 + n * 1_234_567_891_234)
            self.assertEqual(f._dezimal(text, js(text)), (text, False))
            self.assertEqual(f._dezimal(text, js(text) + 2048), (None, True))

    def test_raum_id_nur_aus_id_str_mit_gegenprobe(self):
        self.assertEqual(f.zeile(raum(), "DE", JETZT)["room_id"], ROOM_ID)          # gerundetes id, exakter id_str
        self.assertEqual(f.zeile(raum(id=None), "DE", JETZT)["room_id"], ROOM_ID)
        self.assertNotEqual(str(js(ROOM_ID)), ROOM_ID)                               # Test misst echte Rundung
        for w in ({"id_str": None}, {"id_str": None, "id": int(ROOM_ID)}, {"id": js(ROOM_ID) + 4096},
                  {"id": float(ROOM_ID)}, {"id_str": "012"}):
            with self.subTest(w=w):
                self.assertIsNone(f.zeile(raum(**w), "DE", JETZT))

    def test_ohne_pflichtfelder_keine_zeile(self):
        ohne_owner = raum()
        ohne_owner["owner"] = None
        for r in (raum(owner={"sec_uid": ""}), raum(owner={"display_id": " "}), raum(owner={"sec_uid": None}),
                  raum(id_str=None, id=None), raum(id_str="abc", id=None), raum(id_str="5", id=6),
                  ohne_owner, {"owner": "x"}, None):
            with self.subTest(r=r):
                self.assertIsNone(f.zeile(r, "DE", JETZT))
        self.assertIsNone(f.zeile(raum(), "AT", JETZT))
        self.assertIsNone(f.zeile(raum(), "DE", JETZT.replace(tzinfo=None)))
        self.assertIsNone(f.zeile(raum(id_str=None), "DE", JETZT))           # gerundetes id allein reicht nie

    def test_zuschauer_nur_ganzzahl(self):
        for wert in ("42", 4.2, True, -1, None):
            with self.subTest(wert=wert):
                self.assertNotIn("zuschauer", f.zeile(raum(user_count=wert), "DE", JETZT))

    def test_entdoppeln_und_widerspruch_im_lauf(self):
        a = f.zeile(raum(), "DE", JETZT)
        zeilen = f.entdoppeln([a, dict(a), f.zeile(raum(id_str="2", id=2), "DE", JETZT)])
        self.assertEqual([x["room_id"] for x in zeilen], [ROOM_ID, "2"])
        self.assertEqual(zeilen[0]["host_id"], HOST_ID)
        for anders in ({"sec_uid": "B" * 32}, {"display_id": "andere"}, {"id_str": "99", "id": 99}):
            with self.subTest(anders=anders):
                b = f.zeile(raum(owner=anders), "DE", JETZT)
                erg, = f.entdoppeln([a, b])
                self.assertNotIn("host_id", erg)
                self.assertTrue(erg["host_widerspruch"])
                self.assertEqual(erg["sec_uid"], a["sec_uid"])            # erste Sichtung bleibt, ohne Host
        self.assertNotIn("host_widerspruch", a)                          # Eingabe unverändert


class Schreiben(unittest.TestCase):
    def test_tagesdatei_je_markt_berliner_tag_eine_zeile_je_write(self):
        spaet = datetime(2026, 12, 26, 23, 30, tzinfo=timezone.utc)      # Berlin: 27.12. 00:30
        with tempfile.TemporaryDirectory() as tmp:
            ordner = Path(tmp)
            for market, name in (("DE", "feed_live_seen_2026-12-27.jsonl"), ("FR", "feed_live_seen_fr_2026-12-27.jsonl")):
                zeilen = f.entdoppeln([f.zeile(raum(), market, spaet), f.zeile(raum(id_str="2", id=2), market, spaet)])
                self.assertEqual(f.schreiben(ordner, market, zeilen, spaet), 2)
                roh = (ordner / name).read_bytes()
                self.assertTrue(roh.endswith(b"\n"))
                self.assertEqual(roh.count(b"\n"), 2)
                self.assertEqual([json.loads(x) for x in roh.splitlines()], zeilen)
            self.assertEqual(sorted(p.name for p in ordner.iterdir()),
                             ["feed_live_seen_2026-12-27.jsonl", "feed_live_seen_fr_2026-12-27.jsonl"])
            # Anhängen, nie neu schreiben
            self.assertEqual(f.schreiben(ordner, "DE", [f.zeile(raum(id_str="3", id=3), "DE", spaet)], spaet), 1)
            self.assertEqual((ordner / "feed_live_seen_2026-12-27.jsonl").read_bytes().count(b"\n"), 3)
            self.assertEqual(f.schreiben(ordner / "fehlt", "DE", zeilen, spaet), 0)
            self.assertEqual(f.schreiben(ordner, "AT", zeilen, spaet), 0)
            self.assertEqual(f.schreiben(ordner, "DE", [], spaet), 0)

    def test_umleitung_und_nicht_kodierbares_werden_nie_geschrieben(self):
        import os
        with tempfile.TemporaryDirectory() as tmp:
            ordner = Path(tmp)
            # Einzelnes Surrogat im Namen: nur diese Zeile entfällt, die andere wird geschrieben
            gut = f.zeile(raum(id_str="2", id=2), "DE", JETZT)
            schlecht = f.zeile(raum(owner={"display_id": "a\ud800b"}), "DE", JETZT)
            self.assertEqual(f.schreiben(ordner, "DE", [schlecht, gut], JETZT), 1)
            # Tagesdatei ist kein normaler Ordnereintrag (hier ein Ordner): nichts schreiben
            (ordner / "unter").mkdir()
            (ordner / "unter" / "feed_live_seen_2026-12-26.jsonl").mkdir()
            self.assertEqual(f.schreiben(ordner / "unter", "DE", [gut], JETZT), 0)
            # Eltern mit Umleitung werden erkannt (Prüfung über lstat je Ebene)
            from unittest.mock import patch
            echt = os.lstat

            class Umleitung:
                st_mode = 0o040000
                st_file_attributes = 0x400

            with patch.object(f.os, "lstat", lambda p: Umleitung() if Path(p) == ordner else echt(p)):
                self.assertFalse(f._ohne_umleitung(ordner / "unter"))
            self.assertTrue(f._ohne_umleitung(ordner / "unter"))

    def test_umlaute_utf8_wie_scout_fetch(self):
        with tempfile.TemporaryDirectory() as tmp:
            z_ = f.zeile(raum(owner={"display_id": "Jürgen"}), "DE", JETZT)
            f.schreiben(Path(tmp), "DE", [z_], JETZT)
            roh = (Path(tmp) / "feed_live_seen_2026-12-26.jsonl").read_bytes()
            self.assertIn("jürgen".encode("utf-8"), roh)


class LaufUndHost(unittest.TestCase):
    def lauf(self, oeffner, maerkte=("DE", "FR"), stichproben=2):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        ausgaben = []
        rc = f.lauf(Path(self.tmp.name), SCHLUESSEL, maerkte, stichproben, verbindung=oeffner, schlafen=lambda s: None,
                    uhr=lambda: JETZT, ausgabe=ausgaben.append)
        for a in ausgaben:
            self.assertNotIn(SCHLUESSEL, a)
        return rc, ausgaben

    def datei(self, market):
        p = Path(self.tmp.name) / f.DATEI[market].format(JETZT.astimezone(f.BERLIN))
        return raster_lesen(p) if p.exists() else []

    def test_stichproben_entdoppelt_und_vom_verbraucher_belegt(self):
        o = Oeffner(Antwort(huelle([raum()])), Antwort(huelle([raum(), raum(id_str="2", id=2)])),
                    Antwort(huelle([raum(id_str="3", id=3, owner={"sec_uid": "S" * 30})])), Antwort(huelle([])))
        rc, _ = self.lauf(o)
        self.assertEqual(rc, 0)
        self.assertEqual([r.region for r in o.anfragen], ["DE", "DE", "FR", "FR"])
        de = self.datei("DE")
        self.assertEqual(sorted(r["room_id"] for r in de), sorted([ROOM_ID, "2"]))
        self.assertEqual([r["room_id"] for r in self.datei("FR")], ["3"])
        # HOST-1619: der Verbraucher (euler_zuteilung) belegt den Host aus genau dieser Zeile
        raum_zeile = dict(market="DE", room_id=ROOM_ID, creator_id=SEC, handle="test_name",
                          status_at=JETZT.isoformat())
        eintrag = z._zeile(raum_zeile, de, set(), JETZT + timedelta(seconds=5))
        self.assertEqual(eintrag["host_beleg"]["host_id"], HOST_ID)
        self.assertEqual(eintrag["host_beleg"]["host_sec_uid"], SEC)

    def test_widerspruch_ergibt_keinen_host_beleg(self):
        o = Oeffner(Antwort(huelle([raum()])), Antwort(huelle([raum(owner={"id_str": "99", "id": 99})])))
        rc, _ = self.lauf(o, ("DE",))
        self.assertEqual(rc, 0)
        de = self.datei("DE")
        self.assertNotIn("host_id", de[0])
        raum_zeile = dict(market="DE", room_id=ROOM_ID, creator_id=SEC, handle="test_name", status_at=JETZT.isoformat())
        self.assertNotIn("host_beleg", z._zeile(raum_zeile, de, set(), JETZT))

    def test_abbruch_bei_401_403_429_beendet_ganzen_lauf(self):
        for code in (401, 403, 429):
            with self.subTest(code=code):
                o = Oeffner(Antwort(huelle([raum()])), code, Antwort(huelle([raum(id_str="3", id=3)])))
                rc, ausgaben = self.lauf(o)
                self.assertEqual(rc, 3)
                self.assertEqual(len(o.anfragen), 2)                    # kein FR-Abruf mehr
                self.assertEqual([r["room_id"] for r in self.datei("DE")], [ROOM_ID])   # Gesehenes bleibt
                self.assertEqual(self.datei("FR"), [])
                self.assertTrue(any(f"HTTP {code}" in a for a in ausgaben))

    def test_on_rooms_je_stichprobe_nur_im_speicher(self):
        erhalten = []
        o = Oeffner(Antwort(huelle([raum()])), Antwort(huelle([raum(), raum(id_str="2", id=2)])), Antwort(b"kaputt"),
                    Antwort(huelle([raum(id_str="3", id=3)])), 429)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        rc = f.lauf(Path(self.tmp.name), SCHLUESSEL, ("DE", "FR"), 3, verbindung=o, schlafen=lambda s: None,
                    uhr=lambda: JETZT, ausgabe=lambda s: None,
                    on_rooms=lambda m, r: erhalten.append((m, [x.get("id_str") for x in r])))
        self.assertEqual(rc, 3)
        # Je erfolgreich ausgepackter Stichprobe genau ein Aufruf, unbrauchbare Antwort und Abbruch ohne Aufruf
        self.assertEqual(erhalten, [("DE", [ROOM_ID]), ("DE", [ROOM_ID, "2"]), ("FR", ["3"])])
        # Keine zusätzliche Datei: nur die beiden Tagesdateien des Rasters
        self.assertEqual(sorted(p.name for p in Path(self.tmp.name).iterdir()),
                         ["feed_live_seen_2026-12-26.jsonl", "feed_live_seen_fr_2026-12-26.jsonl"])

    def test_on_rooms_fehler_stoppt_die_mitschrift_nicht(self):
        def kaputt(m, r):
            raise RuntimeError(SCHLUESSEL)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        ausgaben = []
        rc = f.lauf(Path(self.tmp.name), SCHLUESSEL, ("DE",), 1, verbindung=Oeffner(Antwort(huelle([raum()]))),
                    schlafen=lambda s: None, uhr=lambda: JETZT, ausgabe=ausgaben.append, on_rooms=kaputt)
        self.assertEqual(rc, 0)
        self.assertEqual([r["room_id"] for r in self.datei("DE")], [ROOM_ID])
        self.assertTrue(any("on_rooms fehlgeschlagen (RuntimeError)" in a for a in ausgaben))
        self.assertFalse(any(SCHLUESSEL in a for a in ausgaben))

    def test_ohne_on_rooms_wie_bisher(self):
        rc, _ = self.lauf(Oeffner(Antwort(huelle([raum()]))), ("DE",), 1)
        self.assertEqual(rc, 0)

    def test_sperrmeldung_in_der_huelle_stoppt_sofort(self):
        for code in (401, 403, 429):
            for antwort in ({"code": code, "message": "gesperrt"}, huelle([raum()], status_code=code)):
                with self.subTest(code=code, antwort=antwort):
                    with self.assertRaises(f.Abbruch):
                        f.auspacken(antwort)
                    o = Oeffner(Antwort(antwort), Antwort(huelle([raum()])))
                    rc, _ = self.lauf(o)
                    self.assertEqual(rc, 3)
                    self.assertEqual(len(o.anfragen), 1)                # keine Wiederholung, kein FR

    def test_sperrstatus_mit_kaputtem_lesen_beendet_ganzen_lauf(self):
        from http.client import IncompleteRead

        class KaputtesLesen(Antwort):
            def read(self, n=-1):
                raise IncompleteRead(b"")

        o = Oeffner(KaputtesLesen(b"", status=403), Antwort(huelle([raum(id_str="3", id=3)])))
        rc, _ = self.lauf(o)
        self.assertEqual(rc, 3)
        self.assertEqual(len(o.anfragen), 1)
        self.assertEqual(o.geschlossen, 1)

    def test_rueckruf_kann_die_feed_zeilen_nicht_veraendern(self):
        def veraendern(m, raeume):
            for r in raeume:
                r["id_str"] = "1"
                r["owner"]["id_str"] = "2"
                r["owner"]["sec_uid"] = "X" * 30
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        f.lauf(Path(self.tmp.name), SCHLUESSEL, ("DE",), 1, verbindung=Oeffner(Antwort(huelle([raum()]))),
               schlafen=lambda s: None, uhr=lambda: JETZT, ausgabe=lambda s: None, on_rooms=veraendern)
        zeile_, = self.datei("DE")
        self.assertEqual((zeile_["room_id"], zeile_["host_id"], zeile_["sec_uid"]), (ROOM_ID, HOST_ID, SEC))

    def test_schreibfehler_beendet_den_lauf_nicht_hart(self):
        from unittest.mock import patch
        ausgaben = []
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        echt = f.schreiben
        aufrufe = []

        def schreiben(ordner, market, zeilen, jetzt):
            aufrufe.append(market)
            if market == "DE":
                raise OSError("laufwerk weg")
            return echt(ordner, market, zeilen, jetzt)

        with patch.object(f, "schreiben", schreiben):
            rc = f.lauf(Path(self.tmp.name), SCHLUESSEL, ("DE", "FR"), 1,
                        verbindung=Oeffner(Antwort(huelle([raum()])), Antwort(huelle([raum(id_str="3", id=3)]))),
                        schlafen=lambda s: None, uhr=lambda: JETZT, ausgabe=ausgaben.append)
        self.assertEqual(rc, 0)
        self.assertEqual(aufrufe, ["DE", "FR"])                          # FR läuft trotz Fehler bei DE
        self.assertEqual([r["room_id"] for r in self.datei("FR")], ["3"])
        self.assertTrue(any("nicht geschrieben (OSError)" in a for a in ausgaben))
        # Auch im Abbruchzweig bleibt der Rückgabewert 3
        with patch.object(f, "schreiben", schreiben):
            rc = f.lauf(Path(self.tmp.name), SCHLUESSEL, ("DE", "FR"), 2,
                        verbindung=Oeffner(Antwort(huelle([raum()])), 429), schlafen=lambda s: None,
                        uhr=lambda: JETZT, ausgabe=ausgaben.append)
        self.assertEqual(rc, 3)

    def test_fehler_beendet_nur_den_markt_leer_ist_kein_erfolg(self):
        o = Oeffner(Antwort(b"kaputt"), Antwort(huelle([raum(id_str="3", id=3)])), Antwort(huelle([])))
        rc, _ = self.lauf(o)
        self.assertEqual(rc, 0)
        self.assertEqual(len(o.anfragen), 3)                            # DE nach Fehler abgebrochen, FR zweimal
        self.assertEqual(self.datei("DE"), [])
        rc, _ = self.lauf(Oeffner(Antwort(huelle([])), Antwort(huelle([]))), ("DE",))
        self.assertEqual(rc, 4)


class Main(unittest.TestCase):
    def test_ohne_aktiv_oder_schluessel_kein_abruf(self):
        import os
        from unittest.mock import patch
        aufgerufen = []
        with patch.object(f, "lauf", lambda *a, **k: aufgerufen.append(1) or 0), \
                patch.dict(os.environ, {}, clear=False):
            os.environ.pop(f.SCHLUESSEL_ENV, None)
            self.assertEqual(f.main([]), 2)
            self.assertEqual(f.main(["--aktiv"]), 2)
        self.assertEqual(aufgerufen, [])

    def test_kein_direkter_tiktok_weg_im_quelltext(self):
        quelle = (HERE / "euler_feed.py").read_text(encoding="utf-8")
        code = "\n".join(z_ for z_ in quelle.splitlines() if not z_.lstrip().startswith("#"))
        code = code.split('"""', 2)[2]                                   # Modul-Docstring (Beschreibung) auslassen
        for verboten in ("webcast.tiktok.com", "tiktok.com/webcast", "TikTokLiveClient", "max_time", "channel_id"):
            self.assertNotIn(verboten, code)


if __name__ == "__main__":
    unittest.main()
