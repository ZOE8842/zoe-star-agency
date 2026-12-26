"""NUR-EULER-0637: Euler ist der einzige Weg; vier getrennte Zustaende; GESPERRT.txt-Pruefung unveraendert.
Offline, kein Netz (connect ist ersetzt), keine Schluessel. Aufruf: python -m pytest -q test_zoe_euler_0637.py"""
import ast
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, MagicMock

import zoe_euler as e
from test_zoe_euler import NOW, ROOM, HOST, HOST_ID, LIST, msg, context

SRC = Path(e.__file__).read_text(encoding="utf-8")


class Abgelehnt(Exception):
    """Nachbildung einer Euler-Ablehnung mit eigenem HTTP-Status (wie websockets InvalidStatus)."""
    def __init__(self, status):
        super().__init__("x")
        self.response = MagicMock(status_code=status)


def run(tmp, *, reserve, approved=lambda *_: True, watch=lambda: LIST, room=None):
    return e.probe(room or context(), "test", "testschluessel", control_dir=tmp, approved=approved,
                   reserve_once=reserve, watchlist=watch)


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
class TestNurEuler(unittest.TestCase):
    def test_lokale_sperre_ist_kein_euler_fehler(self, clock, connect):
        with tempfile.TemporaryDirectory() as tmp:
            for name in ("GESPERRT.txt", "gesperrt.TXT"):
                lock = Path(tmp) / name
                lock.touch()
                reserve = MagicMock(return_value=True)
                with self.assertRaises(e.LokaleStartsperre) as c:
                    run(tmp, reserve=reserve)
                self.assertEqual(e.zustand(c.exception), "lokale_startsperre")
                self.assertNotIsInstance(c.exception, (e.EulerAbgelehnt, e.EulerUngeprueft))
                reserve.assert_not_called()
                lock.unlink()
            # fehlende Freigabe ebenfalls lokal
            with self.assertRaises(e.LokaleStartsperre):
                run(tmp, reserve=MagicMock(return_value=True), approved=lambda *_: False)
            connect.assert_not_called()

    def test_ungeprueft_ohne_kontakt(self, clock, connect):
        with tempfile.TemporaryDirectory() as tmp:
            for kw in (dict(reserve=MagicMock(return_value=False)),
                       dict(reserve=MagicMock(return_value=True), watch=lambda: dict(LIST, count=2))):
                with self.assertRaises(e.EulerNichtVersucht) as c:
                    run(tmp, **kw)
                self.assertEqual(e.zustand(c.exception), "euler_ungeprueft")
            connect.assert_not_called()

    def test_fehler_und_ablehnung_ohne_zweiten_versuch(self, clock, connect):
        with tempfile.TemporaryDirectory() as tmp:
            connect.side_effect = RuntimeError("geheim")
            with self.assertRaisesRegex(e.EulerUngeprueft, "^source_stop_unknown$") as c:
                run(tmp, reserve=MagicMock(return_value=True))
            self.assertEqual(e.zustand(c.exception), "euler_ungeprueft")
            self.assertEqual(connect.call_count, 1)
            connect.reset_mock()
            connect.side_effect = Abgelehnt(403)
            with self.assertRaisesRegex(e.EulerAbgelehnt, "^source_stop_403$") as c:
                run(tmp, reserve=MagicMock(return_value=True))
            self.assertEqual(e.zustand(c.exception), "euler_abgelehnt")
            self.assertEqual(connect.call_count, 1)        # kein zweiter Versuch innerhalb von probe

    def test_lauf_einmal_je_raum(self, clock, connect):
        with tempfile.TemporaryDirectory() as tmp:
            lauf = e.EulerLauf()
            room = lauf.open_room("DE", ROOM, HOST, e.iso(NOW - 10000), host_id=HOST_ID, host_sec_uid=HOST)
            connect.side_effect = Abgelehnt(429)
            reserve = lambda base, _h: lauf.versuch(base["market"], base["room_id"])
            with self.assertRaises(e.EulerAbgelehnt):
                run(tmp, reserve=reserve, room=room)
            with self.assertRaises(e.EulerNichtVersucht):          # zweiter Anlauf abgewiesen
                run(tmp, reserve=reserve, room=room)
            lauf.close_room("DE", ROOM)
            room = lauf.open_room("DE", ROOM, HOST, e.iso(NOW - 10000), host_id=HOST_ID, host_sec_uid=HOST)
            with self.assertRaises(e.EulerNichtVersucht):          # auch nach Neuoeffnen kein neuer Versuch
                run(tmp, reserve=reserve, room=room)
            self.assertEqual(connect.call_count, 1)
            self.assertEqual(lauf.stats["zweiter_versuch"], 2)

    def test_verbunden(self, clock, connect):
        with tempfile.TemporaryDirectory() as tmp:
            ws = MagicMock()
            ws.recv.side_effect = [json.dumps(dict(messages=[msg()]))] + [TimeoutError()] * 3
            connect.return_value.__enter__.return_value = ws
            ticks = iter([0, 1, 2, 3, 999, 999, 999])
            with patch("zoe_euler.time.monotonic", side_effect=lambda: next(ticks)):
                out = run(tmp, reserve=MagicMock(return_value=True))
            self.assertEqual(out["zustand"], "verbunden")
            self.assertEqual(e.zustand(out), "verbunden")
            self.assertEqual(connect.call_count, 1)


class Geschlossen(Exception):
    """Nachbildung eines Euler-Schliesscodes nach geoeffneter Verbindung (wie websockets ConnectionClosed)."""
    def __init__(self, code):
        super().__init__("x")
        self.rcvd = MagicMock(code=code)


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
class TestSchliesscodes(unittest.TestCase):
    def lauf(self, connect, code, frames=()):
        ws = MagicMock()
        ws.recv.side_effect = [json.dumps(f) for f in frames] + [Geschlossen(code)]
        connect.return_value.__enter__.return_value = ws
        with tempfile.TemporaryDirectory() as tmp:
            return run(tmp, reserve=MagicMock(return_value=True))

    def test_normales_ende_ist_keine_ablehnung(self, clock, connect):
        # 0641: je Code mit und ohne Raumbeleg; ohne Beleg bleibt es ungeprueft
        beleg = dict(messages=[msg()])
        for code in (1000, 4005, 4404):
            out = self.lauf(connect, code)
            self.assertEqual((out["zustand"], out["ende"], out["raumbeleg"]), ("euler_ungeprueft", f"normal_{code}", False), code)
            out = self.lauf(connect, code, [beleg])
            self.assertEqual((out["zustand"], out["ende"], out["raumbeleg"]), ("verbunden", f"normal_{code}", True), code)
            self.assertEqual(out["ereignisse"], 1, code)

    def test_kein_beleg_aus_status_oder_roominfo(self, clock, connect):
        # room.status connected/connecting und roomInfo (Struktur nicht belegt) sind kein Verbindungsbeleg
        for frames in ([dict(messages=[dict(type="room.status", data=dict(roomId=ROOM, state="connected"))])],
                       [dict(messages=[dict(type="room.status", data=dict(roomId=ROOM, state="connecting"))])],
                       [dict(messages=[dict(type="roomInfo", data=dict(roomId=ROOM))])],
                       [dict(messages=[dict(type="roomInfo", data=dict(roomId="456"))])],
                       [dict(messages=[dict(type="workerInfo", data=dict(schemaVersion="v3"))])], []):
            out = self.lauf(connect, 1000, frames)
            self.assertEqual((out["zustand"], out["raumbeleg"], out["ereignisse"]), ("euler_ungeprueft", False, 0), frames)

    def test_widerspruch_stoppt(self, clock, connect):
        falsch = msg()
        falsch["data"]["common"]["roomId"] = "456"
        for frames in ([dict(messages=[falsch])],
                       [dict(messages=[dict(type="room.status", data=dict(roomId="456", state="connected"))])]):
            with self.assertRaises(e.EulerUngeprueft):
                self.lauf(connect, 1000, frames)

    def test_fremder_permissionerror_ist_ungeprueft(self, clock, connect):
        # Codex-P2 0637: ein PermissionError aus connect() ist keine lokale Sperre
        connect.side_effect = PermissionError("netz")
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(e.EulerUngeprueft) as c:
            run(tmp, reserve=MagicMock(return_value=True))
        self.assertEqual(e.zustand(c.exception), "euler_ungeprueft")

    def test_uebrige_codes_abgelehnt(self, clock, connect):
        # TEXTREGEL-B: nur die festen Ablehnungscodes halten; jeder andere Schliesscode ist unklar
        for code in (4401, 4403, 4429):
            with self.assertRaises(e.EulerAbgelehnt, msg=code) as c:
                self.lauf(connect, code)
            self.assertEqual(e.zustand(c.exception), "euler_abgelehnt")
        for code in (4400, 4500, 4556, 4557, 1011, 4006, 4408, 4555, 4999):
            with self.assertRaises(e.EulerUngeprueft, msg=code) as c:
                self.lauf(connect, code)
            self.assertEqual(str(c.exception), "source_stop_unknown", code)
        for status in (401, 403, 429):
            connect.side_effect = Abgelehnt(status)
            with tempfile.TemporaryDirectory() as tmp, self.assertRaises(e.EulerAbgelehnt):
                run(tmp, reserve=MagicMock(return_value=True))


class TestVersuchsBuch(unittest.TestCase):
    def test_dauerhaft_ueber_laeufe(self):
        with tempfile.TemporaryDirectory() as tmp:
            pfad = Path(tmp) / "euler_versuche.json"
            e.VersuchsBuch(pfad).anlegen()
            base = dict(market="DE", room_id=ROOM)
            self.assertTrue(e.VersuchsBuch(pfad).reserve_once(base))
            self.assertFalse(e.VersuchsBuch(pfad).reserve_once(base))          # neuer Lauf, gleicher Raum
            self.assertTrue(e.VersuchsBuch(pfad).reserve_once(dict(base, room_id="9007199254740993999")))

    def test_nach_fehler_ohne_code_halt_bis_mensch(self):
        with tempfile.TemporaryDirectory() as tmp:
            pfad = Path(tmp) / "euler_versuche.json"
            e.VersuchsBuch(pfad).anlegen()
            b = e.VersuchsBuch(pfad)
            self.assertTrue(b.reserve_once(dict(market="DE", room_id="111")))
            self.assertEqual(b.nach_ergebnis(e.EulerUngeprueft("source_stop_unknown")), "euler_ungeprueft")
            self.assertFalse(b.reserve_once(dict(market="DE", room_id="222")))      # gleicher Prozess
            self.assertFalse(e.VersuchsBuch(pfad).reserve_once(dict(market="FR", room_id="333")))  # neuer Lauf
            self.assertTrue(json.loads(pfad.read_text())["pruefung_noetig"])
            # Ablehnung haelt ebenfalls an; Erfolg nicht
            p2 = Path(tmp) / "b2.json"
            e.VersuchsBuch(p2).anlegen()
            b2 = e.VersuchsBuch(p2)
            b2.reserve_once(dict(market="DE", room_id="111"))
            b2.nach_ergebnis({"zustand": "verbunden"})
            self.assertTrue(e.VersuchsBuch(p2).reserve_once(dict(market="DE", room_id="222")))
            b2.nach_ergebnis(e.EulerAbgelehnt("source_stop_4403"))
            self.assertFalse(e.VersuchsBuch(p2).reserve_once(dict(market="DE", room_id="333")))
            # Halt steht doppelt: nur Datei zuruecksetzen reicht nicht, die .halt-Marke bleibt
            data = json.loads(p2.read_text()); data["pruefung_noetig"] = False; p2.write_text(json.dumps(data))
            self.assertFalse(e.VersuchsBuch(p2).reserve_once(dict(market="DE", room_id="444")))
            # Mensch setzt beides zurueck -> neuer Raum moeglich, alter bleibt verbraucht
            (Path(tmp) / "b2.json.halt").unlink()
            self.assertTrue(e.VersuchsBuch(p2).reserve_once(dict(market="DE", room_id="444")))
            self.assertFalse(e.VersuchsBuch(p2).reserve_once(dict(market="DE", room_id="111")))

    def test_codex_0641_halt_auch_ohne_beleg_und_sperrdatei(self):
        with tempfile.TemporaryDirectory() as tmp:
            pfad = Path(tmp) / "b.json"
            e.VersuchsBuch(pfad).anlegen()
            b = e.VersuchsBuch(pfad)
            self.assertTrue(b.reserve_once(dict(market="DE", room_id="1")))
            # P2: euler_ungeprueft-Ergebnis ohne Raumbeleg haelt ebenfalls an
            self.assertEqual(b.nach_ergebnis({"zustand": "euler_ungeprueft", "raumbeleg": False}), "euler_ungeprueft")
            self.assertFalse(e.VersuchsBuch(pfad).reserve_once(dict(market="DE", room_id="2")))
            # eigene lokale Sperre haelt nicht an (Euler wurde nicht kontaktiert)
            p2 = Path(tmp) / "c.json"
            e.VersuchsBuch(p2).anlegen()
            c = e.VersuchsBuch(p2)
            c.nach_ergebnis(e.LokaleStartsperre("locked_or_unauthorized"))
            self.assertTrue(e.VersuchsBuch(p2).reserve_once(dict(market="DE", room_id="3")))
            # Codex-P2: EulerNichtVersucht (z. B. leere Watchlist) haelt dagegen an
            d = Path(tmp) / "d.json"
            e.VersuchsBuch(d).anlegen()
            e.VersuchsBuch(d).nach_ergebnis(e.EulerNichtVersucht("empty_watchlist"))
            self.assertFalse(e.VersuchsBuch(d).reserve_once(dict(market="DE", room_id="5")))
            # P1: liegt die Sperrdatei (anderer Prozess), gibt es keinen Versuch
            (Path(tmp) / "c.json.lock").write_text("")
            self.assertFalse(e.VersuchsBuch(p2).reserve_once(dict(market="DE", room_id="4")))
            # P2: Halt nicht speicherbar (Sperre belegt, .halt nicht schreibbar) -> laut melden
            (Path(tmp) / "c.json.halt").mkdir()
            with self.assertRaisesRegex(RuntimeError, "versuchsbuch_halt_nicht_gespeichert"):
                e.VersuchsBuch(p2).nach_ergebnis(e.EulerUngeprueft("source_stop_unknown"))

    def test_parallele_reservierung_nur_einmal(self):
        # zwei Prozesse gleichzeitig: genau einer erhaelt den Versuch
        import subprocess, sys, textwrap
        with tempfile.TemporaryDirectory() as tmp:
            e.VersuchsBuch(Path(tmp) / "p.json").anlegen()
            code = textwrap.dedent(f"""
                import sys; sys.path.insert(0, {str(Path(e.__file__).parent)!r})
                import zoe_euler as e
                print(e.VersuchsBuch({str(Path(tmp) / 'p.json')!r}).reserve_once(dict(market='DE', room_id='7')))
            """)
            procs = [subprocess.Popen([sys.executable, "-B", "-c", code], stdout=subprocess.PIPE, text=True) for _ in range(6)]
            out = [p.communicate(timeout=60)[0].strip() for p in procs]
            self.assertEqual(out.count("True"), 1, out)
            self.assertEqual(json.loads((Path(tmp) / "p.json").read_text())["rooms"], ["DE:7"])

    def test_unlesbar_kein_versuch(self):
        with tempfile.TemporaryDirectory() as tmp:
            pfad = Path(tmp) / "euler_versuche.json"
            for inhalt in ("{kaputt", "[]", '{"rooms": "x", "pruefung_noetig": false}', '{"rooms": []}'):
                pfad.write_text(inhalt)
                self.assertFalse(e.VersuchsBuch(pfad).reserve_once(dict(market="DE", room_id="111")), inhalt)
            self.assertFalse(e.VersuchsBuch(Path(tmp) / "fehlt" / "x.json").reserve_once(dict(market="DE", room_id="1")))
            # Pruefer-P2-3: fehlende Datei ist kein frischer Stand
            neu = Path(tmp) / "neu.json"
            self.assertFalse(e.VersuchsBuch(neu).reserve_once(dict(market="DE", room_id="1")))
            e.VersuchsBuch(neu).anlegen()
            with self.assertRaises(FileExistsError):
                e.VersuchsBuch(neu).anlegen()                     # nie ueberschreiben
            self.assertTrue(e.VersuchsBuch(neu).reserve_once(dict(market="DE", room_id="1")))
            # Pruefer-P3-2: kaputte Datei wird beim Halt nicht ueberschrieben, .halt reicht
            pfad.write_text("{kaputt")
            e.VersuchsBuch(pfad).nach_ergebnis(e.EulerUngeprueft("source_stop_unknown"))
            self.assertEqual(pfad.read_text(), "{kaputt")
            self.assertTrue((Path(tmp) / "euler_versuche.json.halt").exists())


class TestKeinAndererLeser(unittest.TestCase):
    def test_kein_tiktoklive_und_kein_rueckfall_im_modul(self):
        tree = ast.parse(SRC)
        imports = [n for n in ast.walk(tree) if isinstance(n, (ast.Import, ast.ImportFrom))]
        names = [a.name for n in imports for a in getattr(n, "names", [])] + [getattr(n, "module", "") or "" for n in imports]
        self.assertFalse([x for x in names if "tiktoklive" in x.lower()], names)
        # einziger Verbindungsweg ist wss://ws.eulerstream.com in probe()
        self.assertEqual(SRC.count('connect("wss://'), 1)
        self.assertIn('connect("wss://ws.eulerstream.com?"', SRC)
        self.assertNotIn("TikTokLiveClient", SRC)

    def test_sperrpruefung_unveraendert(self):
        # Pruefung der GESPERRT.txt vor dem Handshake: kein Ausnahmeweg, kein Ablauf, kein Umbenennen
        self.assertIn('any(f.name.casefold() == "gesperrt.txt" for f in path.iterdir())', SRC)
        probe = SRC[SRC.index("def probe("):]
        self.assertLess(probe.index("    guard()\n    # Gratisplan"), probe.index('connect("wss://'))
        for verboten in ("mtime", "st_mtime", "unlink", "rename", "replace(", "timedelta"):
            self.assertNotIn(verboten, probe[:probe.index("def guard")] + probe[probe.index("def guard"):probe.index("if not re.fullmatch")])
        self.assertEqual(set(e.ZUSTAENDE), {"lokale_startsperre", "euler_ungeprueft", "euler_abgelehnt", "verbunden"})


if __name__ == "__main__":
    unittest.main()


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
class TestBelegNurAusDiesemLauf(unittest.TestCase):
    def test_frueherer_beleg_zaehlt_nicht(self, clock, connect):
        # Pruefer-P3-4: ein Room mit Beleg aus frueherem convert gilt ohne eigenen Beleg nicht als verbunden
        r = context()
        r.convert(dict(messages=[msg()]), LIST, NOW)
        self.assertGreater(r.stats["raumbeleg"], 0)
        ws = MagicMock()
        ws.recv.side_effect = [Geschlossen(1000)]
        connect.return_value.__enter__.return_value = ws
        with tempfile.TemporaryDirectory() as tmp:
            out = run(tmp, reserve=MagicMock(return_value=True), room=r)
        self.assertEqual((out["zustand"], out["raumbeleg"]), ("euler_ungeprueft", False))
