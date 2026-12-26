"""Tests ENTWURF Euler-Dienst (BETRIEB-1936). Nur Temp-Ordner, kuenstliche Testdaten, Netz gesperrt (socket.connect wirft),
Euler-Verbindung nachgebildet, keine Zugangsdaten, keine Produktionsdatei. Aufruf: python -B test_euler_dienst.py"""
import contextlib
import importlib.util
import io
import json
import os
import socket
import sys
import tempfile
import types
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

HIER = Path(__file__).resolve().parent
# EULERNULL-1035 Punkt 4: im Arbeitsordner liegt tools\ neben neu\ (LIESMICH); im frischen Checkout liegt es im
# Wurzelordner des Repos. Beides geht.
TOOLS = HIER.parent / "tools" if (HIER.parent / "tools").is_dir() else HIER.parent.parent / "tools"
sys.dont_write_bytecode = True
sys.path[:0] = [str(HIER), str(TOOLS)]
import euler_spool as S  # noqa: E402
import test_euler_spool  # noqa: E402,F401   (S._TEST_BASIS = Temp)
import euler_aufrufer as A  # noqa: E402
import zoe_euler as E  # noqa: E402
import test_zoe_euler as T  # noqa: E402
import test_zoe_euler_0637 as T0637  # noqa: E402
import euler_dienst as D  # noqa: E402
import euler_zuteilung as Z  # noqa: E402

NETZ = patch.object(socket.socket, "connect", side_effect=AssertionError("Netz gesperrt"))
NETZ.start()
CREATOR = T.HOST                                   # "A"*24, Room-tauglich
WATCH_ID = T.LIST["items"][0]["id"]


ARBEITSORDNER = (HIER.parent / "tools").is_dir()   # voller Aufbau wie bei 02 (LIESMICH): alles Pflicht


def kopie_noetig(pfad: Path) -> Path:
    """Nur fuer Produktionskopien, die bewusst NICHT im Repo liegen (basis/live_raster_sync.py, kopie/, Export der
    Pruefdienst-Aufgabe). Im frischen Checkout wird der Test mit Grund uebersprungen; im Arbeitsordner fehlt dann
    ein Teil des Aufbaus, und der Test scheitert (Pruefer/Codex P3: kein stilles Gruen)."""
    if not pfad.exists() and not ARBEITSORDNER:
        raise unittest.SkipTest(f"Produktionskopie fehlt: {pfad.relative_to(HIER.parent).as_posix()} (siehe LIESMICH)")
    return pfad


def lade_sched(pause_datei):
    """_schedule aus der Basis-Kopie, PAUSE-Datei auf Temp umgebogen."""
    spec = importlib.util.spec_from_file_location("sched_test", HIER.parent / "basis" / "_schedule.py")   # im Repo
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    m.PAUSE_FILE = Path(pause_datei)
    return m


class Basis(unittest.TestCase):
    def setUp(self):
        A._PROZESS_HALT = None
        self.tmp = tempfile.TemporaryDirectory(dir=tempfile.gettempdir())
        self.b = Path(self.tmp.name)
        self.p = D.Pfade(self.b)
        self.sched = lade_sched(self.b / "PAUSE.txt")
        self.sched.is_in_scout_window = lambda *_: True               # Pruefer R1 P3-6: unabhaengig von der Uhrzeit
        # 00-Befund 25.12. (P2-1 b): nie die produktive _schedule.py (G:) laden; fehlt sie, gilt Pause (fail-closed)
        umbiegen = patch.object(D, "SCHEDULE_PFAD", self.b / "kein_schedule.py")
        umbiegen.start()
        self.addCleanup(umbiegen.stop)

    def sperre_frei(self):
        sperren = getattr(D, "_SPERRE", [])
        while sperren:
            sperren.pop().close()

    def main(self, argv):
        self.sperre_frei()
        try:
            return D.main(argv)
        finally:
            self.sperre_frei()

    def tearDown(self):
        A._PROZESS_HALT = None
        self.sperre_frei()
        self.tmp.cleanup()

    def an(self, *pfade):
        for p in pfade:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(b"an")

    def kontingent(self, stunde=4, tag=20):
        self.p.kontroll.mkdir(parents=True, exist_ok=True)
        self.p.kontingent.write_text(json.dumps({"v": 1, "raeume_je_stunde": stunde, "raeume_je_tag": tag}),
                                     encoding="utf-8")

    def zuteilung_leer(self):
        """STUFE0-P2: main() laeuft nur noch mit vorhandener zuteilung.json; Tests, die lauf() ueber main() pruefen,
        legen eine frische, leere Zuteilung an (wie sie der Raster-Haken schreibt)."""
        self.p.kontroll.mkdir(parents=True, exist_ok=True)
        A.zuteilung_schreiben(self.p.zuteilung, [], D.jetzt_ms())

    def zuteilung_ein_raum(self):
        """STUFE0-P2b: seit auch eine leere Zuteilung vor lauf() endet, brauchen Tests, die lauf() bzw. die spaeteren
        fruehen Ausstiege ueber main() pruefen, eine frische Zuteilung mit genau einem gueltigen Raum."""
        self.p.kontroll.mkdir(parents=True, exist_ok=True)
        A.zuteilung_schreiben(self.p.zuteilung, [{"market": "DE", "room_id": T.ROOM, "creator_id": CREATOR,
                                                  "handle": "test_creator", "started_at": E.iso(T.NOW - 10_000),
                                                  "eigen": True}], D.jetzt_ms())


class Schalter(Basis):
    def test_ohne_aktiv_aus_ohne_dateizugriff(self):
        out = io.StringIO()
        with patch.dict(os.environ, {"LOCALAPPDATA": str(self.b)}), patch.object(D, "Pfade",
                                                                            side_effect=AssertionError("kein Zugriff")), \
                contextlib.redirect_stdout(out):
            self.assertEqual(self.main([]), 0)
        self.assertIn("aus", out.getvalue())
        self.assertEqual(list(self.b.iterdir()), [])

    def voll(self):
        return {"LOCALAPPDATA": str(self.b), "LIVE_SYNC_URL": "https://x.example/api/sync/live-rooms",
                "LIVE_SYNC_BEARER": "t", "EULERSTREAM_API_KEY": "k"}

    def test_ohne_schalterdatei_aus_kein_lauf(self):
        self.kontingent()                                                  # Pruefer R0 P3-5: alles andere da
        for inhalt in (None, b"aus", b"an ", b"AN", b""):
            if inhalt is not None:
                self.p.kontroll.mkdir(parents=True, exist_ok=True)
                self.p.schalter.write_bytes(inhalt)
            with patch.dict(os.environ, self.voll(), clear=True), \
                    patch.object(D, "module_laden", side_effect=AssertionError("nie laden")), \
                    contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(self.main(["--aktiv"]), 0, inhalt)
        self.assertFalse(self.p.halt.exists())
        self.assertFalse(self.p.spool.exists())

    def test_schalter_exakt(self):
        for inhalt, soll in ((b"an", True), (b"an\n", True), (b"an\r\n", True), (b" an", False), (b"x" * 40, False)):
            self.p.kontroll.mkdir(parents=True, exist_ok=True)
            self.p.schalter.write_bytes(inhalt)
            self.assertEqual(D.genau_an(self.p.schalter), soll, inhalt)
        self.p.schalter.unlink()
        self.p.schalter.mkdir()
        self.assertFalse(D.genau_an(self.p.schalter))

    def test_main_rueckgabe_und_verdrahtung(self):
        """Mutationen M18/M26: Rueckgabecode je Ergebnis; lauf() bekommt max_raeume=1, frist_s=60."""
        self.an(self.p.schalter)
        self.kontingent()
        self.zuteilung_ein_raum()
        gesehen = {}

        def lauf_spion(**kw):
            gesehen.update(kw)
            return ergebnis[0]
        for erg, rc in (({"zustand": "gelaufen", "halt": False, "risiko": False}, 0),
                        ({"zustand": "gelaufen", "halt": True, "risiko": False}, 3),
                        ({"zustand": "pause"}, 0), ({"zustand": "keine_zuteilung"}, 0),
                        ({"zustand": "halt_dauerhaft"}, 3)):
            ergebnis = [erg]
            fake_a = types.SimpleNamespace(lauf=lauf_spion, zuteilung_lesen=A.zuteilung_lesen)
            with patch.dict(os.environ, self.voll(), clear=True), \
                    patch.object(D, "module_laden", return_value=(E, fake_a, S)), \
                    patch.object(D, "sched_laden", return_value=self.sched), \
                    contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(self.main(["--aktiv"]), rc, erg)
        self.assertEqual((gesehen["max_raeume"], gesehen["frist_s"], gesehen["aktiv"]), (1, 60, True))
        self.assertEqual(Path(gesehen["kontroll_ordner"]), self.p.kontroll)
        self.assertEqual(Path(gesehen["halt_ordner"]), self.p.halt)
        self.assertEqual(Path(gesehen["zuteilung_pfad"]), self.p.zuteilung)
        self.assertEqual(gesehen["api_key_fn"](), "k")
        self.assertEqual([r["room_id"] for r in gesehen["erwartete_raeume"]], [T.ROOM])
        self.assertEqual(gesehen["max_alter_ms"], 180000)

    def test_vorpruefung_defekt_gibt_leere_vorgabe(self):
        """RAUMLISTE-P3: Scheitert die Vorpruefung, bekommt lauf() die leere Vorgabe [] (nie None), damit der
        Aufrufer unter Laufsperre nichts zulaesst."""
        self.an(self.p.schalter)
        self.kontingent()
        self.zuteilung_ein_raum()
        gesehen = {}

        def lauf_spion(**kw):
            gesehen.update(kw)
            return {"zustand": "keine_zuteilung", "grund": "zuteilung_geaendert"}

        def defekt(*_a, **_k):
            raise A.ZuteilungFehler("zuteilung_defekt")
        fake_a = types.SimpleNamespace(lauf=lauf_spion, zuteilung_lesen=defekt)
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", return_value=(E, fake_a, S)), \
                patch.object(D, "sched_laden", return_value=self.sched), \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(self.main(["--aktiv"]), 0)
        self.assertIn("erwartete_raeume", gesehen)
        self.assertIsNotNone(gesehen["erwartete_raeume"])
        self.assertEqual(gesehen["erwartete_raeume"], [])

    def test_kontingent_uhr_alarm(self):
        """Pruefer R1 P3-3: Zukunftsbuchung stoppt nicht still."""
        self.an(self.p.schalter)
        self.kontingent()
        self.p.kontingent_buch.write_text(json.dumps([D.jetzt_ms() + 3_600_000]), encoding="utf-8")
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", side_effect=AssertionError("nie laden")), \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(self.main(["--aktiv"]), 0)
        self.assertIn("kontingent_uhr", self.p.alarme.read_text(encoding="utf-8"))

    def test_doppelstart_dienstsperre(self):
        """Codex R1 P2: ein zweiter Dienstprozess (hier: zweiter Griff im selben Prozess) laeuft nie parallel."""
        self.an(self.p.schalter)
        self.kontingent()
        self.assertTrue(D.dienst_sperre(self.p))
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", side_effect=AssertionError("nie laden")), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(D.main(["--aktiv"]), 0)
        self.assertIn("doppelstart", out.getvalue())
        self.sperre_frei()
        self.assertTrue(D.dienst_sperre(self.p))                          # nach Freigabe wieder frei

    def fake_a(self):
        return types.SimpleNamespace(lauf=MagicMock(side_effect=AssertionError("nie")),
                                     zuteilung_lesen=A.zuteilung_lesen)

    def test_verbraucht_ueber_maerkte(self):
        """Pruefer-2 R2 P2: Raum unter DE gebucht, Zuteilung unter FR -> verbraucht."""
        self.p.kontroll.mkdir(parents=True, exist_ok=True)
        E.VersuchsBuch(self.p.kontroll / "versuche.json").anlegen()
        jetzt = datetime.fromtimestamp(D.jetzt_ms() / 1000, timezone.utc)
        zuteilen(self.p.kontroll, [kandidat(market="FR", status_at=E.iso(D.jetzt_ms() - 30_000))], [], jetzt=jetzt)
        self.assertFalse(D.zuteilung_verbraucht(self.p, A, D.jetzt_ms()))
        self.assertTrue(E.VersuchsBuch(self.p.kontroll / "versuche.json").reserve_once(
            {"market": "DE", "room_id": T.ROOM}))
        self.assertTrue(D.zuteilung_verbraucht(self.p, A, D.jetzt_ms()))

    def test_alte_zuteilung_kein_lauf(self):
        """Pruefer-2 R2 P3-1: Zuteilung aelter als 3 Min. -> Ende vor lauf()."""
        self.an(self.p.schalter)
        self.kontingent()
        jetzt = D.jetzt_ms()
        self.p.zuteilung.write_text(json.dumps({"v": 1, "erzeugt_ms": jetzt - 181_000, "raeume": []}),
                                    encoding="ascii")
        self.assertTrue(D.zuteilung_alt(self.p, jetzt))
        self.assertFalse(D.zuteilung_alt(self.p, jetzt - 2_000))           # 179 s: noch gueltig
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", return_value=(E, self.fake_a(), S)), \
                patch.object(D, "sched_laden", return_value=self.sched), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(self.main(["--aktiv"]), 0)
        self.assertIn("zuteilung_alt", out.getvalue())
        self.p.zuteilung.unlink()
        self.assertFalse(D.zuteilung_alt(self.p, jetzt))                   # fehlt: lauf() entscheidet

    def test_alarme_statt_stiller_stopps(self):
        """Pruefer-2 R2 P3-2 und Pruefer-1 R2 P3-3: Konfigurationsfehler und ungueltiges Kontingent alarmieren,
        derselbe Alarm direkt hintereinander nur einmal; fehlender Kontrollordner = nicht_eingerichtet."""
        self.an(self.p.schalter)
        umgebung = {"LOCALAPPDATA": str(self.b)}
        for _ in range(2):
            with patch.dict(os.environ, umgebung, clear=True), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(self.main(["--aktiv"]), 2)
        zeilen = [json.loads(z)["grund"] for z in self.p.alarme.read_text(encoding="utf-8").splitlines()]
        self.assertEqual(zeilen, ["konfig_fehler"])                        # einmalig
        self.p.kontingent.write_text("kaputt", encoding="utf-8")
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", side_effect=AssertionError("nie laden")), \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(self.main(["--aktiv"]), 0)
        self.assertIn("kontingent_ungueltig", self.p.alarme.read_text(encoding="utf-8"))
        self.kontingent()
        self.p.kontingent_buch.write_text(json.dumps([D.jetzt_ms() + 3_600_000]), encoding="utf-8")
        for _ in range(3):
            with patch.dict(os.environ, self.voll(), clear=True), \
                    patch.object(D, "module_laden", side_effect=AssertionError("nie laden")), \
                    contextlib.redirect_stdout(io.StringIO()):
                self.main(["--aktiv"])
        zeilen = [json.loads(z)["grund"] for z in self.p.alarme.read_text(encoding="utf-8").splitlines()]
        self.assertEqual(zeilen.count("kontingent_uhr"), 1)
        # ohne Kontrollordner (Schalter woanders gaebe es nicht): nicht_eingerichtet statt doppelstart
        with patch.object(D, "genau_an", return_value=True), patch.dict(os.environ, {**self.voll(),
                "LOCALAPPDATA": str(self.b / "leer")}, clear=True), contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(self.main(["--aktiv"]), 0)
        self.assertIn("nicht_eingerichtet", out.getvalue())

    def test_main_gibt_sender_weiter(self):
        """Pruefer-1 und -2 R2: ohne sender=... waere risiko_festhalten im Betrieb wirkungslos."""
        self.an(self.p.schalter)
        self.kontingent()
        self.zuteilung_ein_raum()
        gesehen = {}

        def spion(p, **kw):
            gesehen.update(kw)
            return {"zustand": "gelaufen", "halt": False, "risiko": False}
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", return_value=(E, self.fake_a(), S)), \
                patch.object(D, "sched_laden", return_value=self.sched), patch.object(D, "lauf_einmal", spion), \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(self.main(["--aktiv"]), 0)
        self.assertIsInstance(gesehen["sender"], D.Sender)
        self.assertEqual(gesehen["senden"], gesehen["sender"].senden)
        self.assertEqual(gesehen["watchlist"], gesehen["sender"].watchlist)

    def test_zeitzone_fehlt_alarm_kein_lauf(self):
        """Runde 4 (Befund Codex: fehlende tzdata -> stille Pause): Zeitzone nicht ladbar -> Alarm, kein Lauf."""
        self.an(self.p.schalter)
        self.kontingent()
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", return_value=(E, self.fake_a(), S)), \
                patch.object(D, "_berlin", side_effect=Exception("tzdata fehlt")), \
                patch.object(D, "sched_laden", side_effect=AssertionError("nie laden")), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(self.main(["--aktiv"]), 0)
        self.assertIn("zeitzone", out.getvalue().lower())
        self.assertIn("zeitzone_fehlt", self.p.alarme.read_text(encoding="utf-8"))

    def test_zeitplan_unlesbar_alarm_kein_lauf(self):
        """Pruefer R0 P3-10: keine stille Dauerpause."""
        self.an(self.p.schalter)
        self.kontingent()
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", return_value=(E, types.SimpleNamespace(
                    lauf=MagicMock(side_effect=AssertionError("nie")), zuteilung_lesen=A.zuteilung_lesen), S)), \
                patch.object(D, "sched_laden", return_value=None), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(self.main(["--aktiv"]), 0)
        self.assertIn("zeitplan_unlesbar", self.p.alarme.read_text(encoding="utf-8"))

    def test_verbrauchte_zuteilung_kein_lauf(self):
        """Pruefer R0 P2-2: dieselbe Zuteilung ein zweites Mal -> Ende vor lauf(), keine Buchung, kein Halt."""
        self.an(self.p.schalter)
        self.kontingent()
        E.VersuchsBuch(self.p.kontroll / "versuche.json").anlegen()
        jetzt = datetime.fromtimestamp(D.jetzt_ms() / 1000, timezone.utc)
        zuteilen(self.p.kontroll, [kandidat(status_at=E.iso(D.jetzt_ms() - 30_000))], [], jetzt=jetzt)
        self.assertTrue(E.VersuchsBuch(self.p.kontroll / "versuche.json").reserve_once(
            {"market": "DE", "room_id": T.ROOM}))
        self.assertTrue(D.zuteilung_verbraucht(self.p, A, D.jetzt_ms()))
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", return_value=(E, types.SimpleNamespace(
                    lauf=MagicMock(side_effect=AssertionError("nie")), zuteilung_lesen=A.zuteilung_lesen), S)), \
                patch.object(D, "sched_laden", return_value=self.sched), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(self.main(["--aktiv"]), 0)
        self.assertFalse(self.p.kontingent_buch.exists())
        self.assertFalse(self.p.halt.exists())
        (self.p.kontroll / "versuche.json").write_text("kaputt", encoding="utf-8")
        self.assertFalse(D.zuteilung_verbraucht(self.p, A, D.jetzt_ms()))   # unlesbar: lauf() entscheidet

    def test_konfig_fehlt_kein_lauf(self):
        self.an(self.p.schalter)
        self.kontingent()
        for env in ({}, {"LIVE_SYNC_URL": "http://x/api/sync/live-rooms", "LIVE_SYNC_BEARER": "t",
                         "EULERSTREAM_API_KEY": "k"},
                    {"LIVE_SYNC_URL": "https://x.example/api/sync/live-rooms", "EULERSTREAM_API_KEY": "k"},
                    {"LIVE_SYNC_URL": "https://x.example/api/sync/live-rooms", "LIVE_SYNC_BEARER": "t"}):
            umgebung = {k: v for k, v in os.environ.items()
                        if k not in ("LIVE_SYNC_URL", "LIVE_SYNC_BEARER", "BACKSTAGE_SYNC_BEARER", "EULERSTREAM_API_KEY")}
            umgebung.update(env, LOCALAPPDATA=str(self.b))
            out = io.StringIO()
            with patch.dict(os.environ, umgebung, clear=True), \
                    patch.object(D, "module_laden", side_effect=AssertionError("nie laden")), \
                    contextlib.redirect_stdout(out):
                self.assertEqual(self.main(["--aktiv"]), 2, env)
            for geheim in ("k", "t"):
                self.assertNotIn(f'"{geheim}"', out.getvalue())

    def test_kontingent_fehlt_oder_voll_kein_lauf(self):
        self.an(self.p.schalter)
        env = {"LOCALAPPDATA": str(self.b), "LIVE_SYNC_URL": "https://x.example/api/sync/live-rooms",
               "LIVE_SYNC_BEARER": "t", "EULERSTREAM_API_KEY": "k"}
        with patch.dict(os.environ, env), patch.object(D, "module_laden", side_effect=AssertionError("nie laden")), \
                patch.object(D, "sched_laden", return_value=self.sched), \
                contextlib.redirect_stdout(io.StringIO()):                  # 00-Befund 25.12. P2-1 (a)
            self.assertEqual(self.main(["--aktiv"]), 0)                     # KONTINGENT.json fehlt
            self.kontingent(stunde=1)
            jetzt = D.jetzt_ms()
            self.p.kontingent_buch.write_text(json.dumps([jetzt - 1000]), encoding="utf-8")
            self.assertEqual(self.main(["--aktiv"]), 0)                     # voll


class SchedulePfad(Basis):
    def test_schedule_pfad_zur_laufzeit(self):
        """00-Befund 25.12. (P2-1 b): sched_laden() wertet SCHEDULE_PFAD beim Aufruf aus. In Tests zeigt er auf Temp;
        fehlt die Datei, liefert sched_laden None (fail-closed Pause), ohne je G: zu lesen."""
        self.assertEqual(D.SCHEDULE_PFAD, self.b / "kein_schedule.py")
        self.assertIsNone(D.sched_laden())
        attrappe = self.b / "attrappe_schedule.py"
        attrappe.write_text("KENNUNG = 'attrappe'\n", encoding="utf-8")
        with patch.object(D, "SCHEDULE_PFAD", attrappe):
            self.assertEqual(getattr(D.sched_laden(), "KENNUNG", None), "attrappe")


class Verdrahtung(Basis):
    def test_url_pruefung(self):
        self.assertIsNone(D.pruefe_url("https://zoe.example/api/sync/live-rooms"))
        for u in ("", "http://zoe.example/api/sync/live-rooms", "https://zoe.example/api/sync/live-rooms?x=1",
                  "https://u:p@zoe.example/api/sync/live-rooms", "https://zoe.example/api/sync/anders",
                  "https:///api/sync/live-rooms", None):
            self.assertIsNotNone(D.pruefe_url(u), u)

    def opener(self, *, wirft=None, antwort=b'{"written": {"events": 1}}'):
        o = MagicMock()
        if wirft is not None:
            o.open.side_effect = wirft
        else:
            o.open.return_value.__enter__.return_value.read.return_value = antwort
        return o

    def test_senden_fehlerabbildung(self):
        """HTTPError -> S.SendeFehler(code), damit 401/403/429 die Stoppregel ausloesen (urllib-HTTPError ist OSError)."""
        for code in (400, 401, 403, 413, 422, 429, 500):
            s = D.Sender("https://zoe.example/api/sync/live-rooms", "testtoken")   # 401/403/429 sperren den Sender
            fehler = urllib.error.HTTPError("u", code, "x", {}, None)
            with patch.object(D, "_OPENER", self.opener(wirft=fehler)):
                with self.assertRaises(S.SendeFehler) as c:
                    s.senden({"events": []})
            self.assertEqual(c.exception.status, code)
        with patch.object(D, "_OPENER", self.opener(wirft=urllib.error.URLError("weg"))):
            with self.assertRaises(OSError) as c:
                s.senden({"events": []})
            self.assertNotIsInstance(c.exception, S.SendeFehler)
        with patch.object(D, "_OPENER", self.opener(antwort=b"[1]")):
            with self.assertRaises(S.SendeFehler):
                s.senden({"events": []})
        o = self.opener()
        with patch.object(D, "_OPENER", o):
            self.assertEqual(s.senden({"events": [1]}), {"written": {"events": 1}})
        req = o.open.call_args[0][0]
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(req.full_url, "https://zoe.example/api/sync/live-rooms")
        self.assertEqual(json.loads(req.data), {"events": [1]})             # Teil unveraendert
        self.assertEqual(req.headers["Authorization"], "Bearer testtoken")
        self.assertNotIn("testtoken", repr(s))

    def test_risiko_sperrt_weitere_aufrufe(self):
        """Pruefer R0 P2-1: 401/403/429 (auch der Watchlist) -> jeder weitere Aufruf wirft ohne Netz."""
        for code in (401, 403, 429):
            s = D.Sender("https://zoe.example/api/sync/live-rooms", "testtoken")
            o = self.opener(wirft=urllib.error.HTTPError("u", code, "x", {}, None))
            with patch.object(D, "_OPENER", o):
                with self.assertRaises(S.SendeFehler):
                    s.watchlist()
                for f in (s.senden, s.health_senden):
                    with self.assertRaises(S.SendeFehler) as c:
                        f({"events": []})
                    self.assertEqual(c.exception.status, code)
            self.assertEqual(o.open.call_count, 1)
        s = D.Sender("https://zoe.example/api/sync/live-rooms", "testtoken")
        o = self.opener(wirft=urllib.error.HTTPError("u", 500, "x", {}, None))
        with patch.object(D, "_OPENER", o):
            for _ in range(2):
                with self.assertRaises(S.SendeFehler):
                    s.senden({"events": []})
        self.assertEqual(o.open.call_count, 2)                            # 500 sperrt nicht

    def test_leere_antwort_und_abbruch(self):
        """Codex R0 P3: leerer Koerper ist kein JSON; Pruefer R0 P3-1: http.client.HTTPException -> netz."""
        import http.client
        s = D.Sender("https://zoe.example/api/sync/live-rooms", "testtoken")
        for roh in (b"", b"  ", b"\xff", b"{kaputt"):
            with patch.object(D, "_OPENER", self.opener(antwort=roh)):
                with self.assertRaises(S.SendeFehler) as c:
                    s.health_senden({"health": []})
                self.assertEqual(c.exception.status, 598)
        for fehler in (http.client.IncompleteRead(b"x"), TimeoutError("t"), http.client.RemoteDisconnected("x")):
            with patch.object(D, "_OPENER", self.opener(wirft=fehler)):
                with self.assertRaises(OSError) as c:
                    s.senden({"events": []})
                self.assertNotIsInstance(c.exception, S.SendeFehler)

    def test_kontingent_uhr_rueckwaerts(self):
        """Codex R0 P2-1: Buchung in der Zukunft (Uhr zurueckgestellt) -> kein Platz, fail-closed."""
        jetzt = 1_800_000_000_000
        self.kontingent(stunde=1, tag=5)
        self.assertTrue(D.kontingent_buchen(self.p, jetzt))
        self.assertFalse(D.kontingent_frei(self.p, jetzt - 3_600_000))    # Uhr eine Stunde zurueck
        self.assertFalse(D.kontingent_buchen(self.p, jetzt - 7_200_000))
        self.assertFalse(D.kontingent_frei(self.p, jetzt + 3_600_001))
        with patch.object(D, "_laufzeit_ms", return_value=D._laufzeit_ms() + 3_600_001):
            self.assertTrue(D.kontingent_frei(self.p, jetzt + 3_600_001))
        self.assertFalse(D.kontingent_frei(self.p, jetzt - 1))              # schon 1 ms zurueck sperrt
        self.assertFalse(D.kontingent_frei(self.p, jetzt - 60_000))
        self.assertTrue(D.kontingent_uhr_fehler(self.p, jetzt - 1))
        self.assertFalse(D.kontingent_uhr_fehler(self.p, jetzt))

    def test_pause_scout_fenster(self):
        """Pruefer R0 P3-7: ausserhalb des Scout-Fensters wie im Raster keine Verbindung (Pause)."""
        self.sched.is_in_scout_window = lambda *_: False
        self.assertTrue(D.pause_fn(self.sched)())
        self.sched.is_in_scout_window = lambda *_: True
        self.assertFalse(D.pause_fn(self.sched)())
        del self.sched.is_in_scout_window
        self.assertTrue(D.pause_fn(self.sched)())                          # fehlt: Pause

    def test_pause_fehler_wird_vermerkt(self):
        """Runde 4: ein Fehler in der Pausepruefung (z. B. ZoneInfo, Scout-Fenster) bleibt Pause, wird aber vermerkt;
        eine regulaere Pause (PAUSE.txt aktiv) vermerkt nichts."""
        fehler = []
        self.sched.is_in_scout_window = MagicMock(side_effect=ValueError("keine Zeitzone"))
        self.assertTrue(D.pause_fn(self.sched, fehler)())
        self.assertEqual(fehler, ["ValueError"])
        fehler.clear()
        self.sched.is_in_scout_window = lambda *_: True
        (self.b / "PAUSE.txt").write_text("indefinite", encoding="utf-8")
        self.assertTrue(D.pause_fn(self.sched, fehler)())
        self.assertEqual(fehler, [])
        with patch.object(D, "_berlin", side_effect=Exception("tzdata fehlt")):
            (self.b / "PAUSE.txt").write_text("00:00-00:01", encoding="utf-8")
            self.assertTrue(D.pause_fn(self.sched, fehler)())
        self.assertEqual(fehler, ["Exception"])

    def test_pause_leer_oder_unparsbar_vermerkt(self):
        """Runde 4b (Pruefer-2 R4 P3): leere oder unlesbare PAUSE.txt pausiert, aber nicht still."""
        self.sched.is_in_scout_window = lambda *_: True
        for inhalt, grund in (("", "pause_leer"), ("unparsbar", "pause_unparsbar"),
                              ("von 25:00 bis 26:00", "pause_unparsbar")):
            fehler = []
            (self.b / "PAUSE.txt").write_text(inhalt, encoding="utf-8")
            self.assertTrue(D.pause_fn(self.sched, fehler)(), inhalt)
            self.assertEqual(fehler, [grund], inhalt)
        for inhalt in ("indefinite", "00:00 bis 23:59", "von 01:00 bis 02:00"):   # gueltig: kein Vermerk
            fehler = []
            (self.b / "PAUSE.txt").write_text(inhalt, encoding="utf-8")
            D.pause_fn(self.sched, fehler)()
            self.assertEqual(fehler, [], inhalt)

    def test_alarm_trotz_stderr_fehler(self):
        """Pruefer R0 P3-8: zuerst die Datei, ein stderr-Fehler verliert den Alarm nicht."""
        self.p.kontroll.mkdir(parents=True)
        kaputt = MagicMock()
        kaputt.write.side_effect = OSError("stderr weg")
        with patch.object(sys, "stderr", kaputt):
            D.alarm_fn(self.p)("test_grund")
        self.assertIn("test_grund", self.p.alarme.read_text(encoding="utf-8"))

    def test_weiterleitung_ist_fehler(self):
        h = D._KeineWeiterleitung()
        self.assertIsNone(h.redirect_request(MagicMock(), None, 302, "x", {}, "https://anders.example/"))

    def test_watchlist_roh(self):
        s = D.Sender("https://zoe.example/api/sync/live-rooms", "testtoken")
        roh = json.dumps(T.LIST).encode()
        o = self.opener(antwort=roh)
        with patch.object(D, "_OPENER", o):
            self.assertEqual(s.watchlist(), T.LIST)                        # generated_at bleibt erhalten
        req = o.open.call_args[0][0]
        self.assertEqual((req.get_method(), req.full_url), ("GET", "https://zoe.example/api/sync/live-rooms/watchlist"))
        with patch.object(D, "_OPENER", self.opener(wirft=urllib.error.HTTPError("u", 429, "x", {}, None))):
            with self.assertRaises(S.SendeFehler):
                s.watchlist()

    def test_kontingent_buchen(self):
        jetzt = 1_800_000_000_000
        self.assertFalse(D.kontingent_frei(self.p, jetzt))                 # ohne KONTINGENT.json nie
        self.assertFalse(D.kontingent_buchen(self.p, jetzt))
        self.kontingent(stunde=2, tag=3)
        self.assertTrue(D.kontingent_frei(self.p, jetzt))
        self.assertTrue(D.kontingent_buchen(self.p, jetzt))
        self.assertTrue(D.kontingent_buchen(self.p, jetzt + 1))
        self.assertFalse(D.kontingent_buchen(self.p, jetzt + 2))           # 2 je Stunde
        mono = D._laufzeit_ms()
        with patch.object(D, "_laufzeit_ms", return_value=mono + 3_600_001):
            self.assertTrue(D.kontingent_buchen(self.p, jetzt + 3_600_001))
        with patch.object(D, "_laufzeit_ms", return_value=mono + 7_300_000):
            self.assertFalse(D.kontingent_buchen(self.p, jetzt + 7_300_000))   # 3 je Tag
        self.assertEqual(len(json.loads(self.p.kontingent_buch.read_text(encoding="utf-8"))), 3)
        for kaputt in ('{"v": 1, "raeume_je_stunde": 0, "raeume_je_tag": 3}', '{"v": 2}', "x",
                       '{"v": 1, "raeume_je_stunde": true, "raeume_je_tag": 3}'):
            self.p.kontingent.write_text(kaputt, encoding="utf-8")
            self.assertFalse(D.kontingent_frei(self.p, jetzt + 90_000_000), kaputt)
        self.kontingent()
        self.p.kontingent_buch.write_text("kaputt", encoding="utf-8")
        self.assertFalse(D.kontingent_buchen(self.p, jetzt + 90_000_000))   # fail-closed

    def test_freigaben_exakt(self):
        self.assertIs(D.raum_freigabe(self.p)({"market": "DE", "room_id": "1"}, "x"), False)   # lokale Sperre
        self.assertIs(D.versand_freigabe(self.p)(), False)
        self.an(self.p.freigabe_raum, self.p.freigabe_versand)
        self.assertIs(D.raum_freigabe(self.p)({"market": "DE", "room_id": "1"}, "x"), True)
        self.assertIs(D.versand_freigabe(self.p)(), True)

    def test_alarm_wirft_nie(self):
        alarm = D.alarm_fn(self.p)
        alarm("test_grund")                                               # Ordner fehlt: still
        self.p.kontroll.mkdir(parents=True)
        alarm("test_grund")
        zeilen = self.p.alarme.read_text(encoding="utf-8").splitlines()
        self.assertEqual(json.loads(zeilen[-1])["grund"], "test_grund")
        with patch("builtins.open", side_effect=OSError("voll")):
            alarm("noch_einer")
        alarm(object())                                                   # kein Text: still

    def test_pause_streng(self):
        pause = D.pause_fn(self.sched)
        self.assertFalse(pause())
        for inhalt in ("", "indefinite", "unparsbar", "00:00-23:59"):
            (self.b / "PAUSE.txt").write_text(inhalt, encoding="utf-8")
            self.assertTrue(pause(), inhalt)
        self.assertTrue(D.pause_fn(None)())                               # Modul fehlt: Pause
        kaputt = types.SimpleNamespace(PAUSE_FILE=MagicMock(exists=MagicMock(side_effect=OSError("x"))))
        self.assertTrue(D.pause_fn(kaputt)())


_RASTER = None


def waehlen():
    """select_candidates aus basis/live_raster_sync.py (Produktionsstand; Laden fuehrt kein Netz aus)."""
    global _RASTER
    if _RASTER is None:
        spec = importlib.util.spec_from_file_location("raster_basis_test",
                                                      kopie_noetig(HIER.parent / "basis" / "live_raster_sync.py"))
        _RASTER = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(_RASTER)
    return _RASTER.select_candidates


def raeume(*rs):
    return {(r["market"], r["room_id"]): r for r in rs}


def zuteilen(kontroll, rs, rows, team=frozenset(), verbunden=False, jetzt=None):
    jetzt = jetzt or datetime.fromtimestamp(T.NOW / 1000, timezone.utc)
    return Z.schreiben(kontroll, raeume(*rs), set(team), set(), jetzt, 0, waehlen(), rows, jetzt, verbunden=verbunden)


def kandidat(**kw):
    r = {"market": "DE", "room_id": T.ROOM, "creator_id": CREATOR, "handle": "test_creator", "status": "live",
         "status_at": E.iso(T.NOW - 30_000), "in_master": True, "viewers_now": 5}
    r.update(kw)
    return r


def sichtungen(room=T.ROOM, *alter_s):
    return [{"room_id": room, "_batch_at": datetime.fromtimestamp((T.NOW - a * 1000) / 1000, timezone.utc)}
            for a in (alter_s or (60,))]


class Zuteilung(Basis):
    def setUp(self):
        super().setUp()
        self.p.kontroll.mkdir(parents=True)
        E.VersuchsBuch(self.p.kontroll / "versuche.json").anlegen()
        self.jetzt = datetime.fromtimestamp(T.NOW / 1000, timezone.utc)

    def lies(self):
        return A.zuteilung_lesen(self.p.kontroll / "zuteilung.json", T.NOW)

    def test_schreiben_lesbar_wie_aufrufer_und_room(self):
        n = zuteilen(self.p.kontroll, [kandidat()], sichtungen(T.ROOM, 300, 60), {"test_creator"})
        self.assertEqual(n, 1)
        raeume_ = self.lies()
        self.assertEqual(len(raeume_), 1)
        r = raeume_[0]
        self.assertEqual((r["market"], r["room_id"], r["creator_id"], r["eigen"]), ("DE", T.ROOM, CREATOR, True))
        self.assertEqual(E.timestamp(r["started_at"]), T.NOW - 300_000)  # frueheste Sichtung, kein Sitzungsbeginn
        self.assertNotIn("host_beleg", r)                               # HOST-1619 offen: kein Beleg
        E.Room(r["market"], r["room_id"], r["creator_id"], r["started_at"])   # Adapter nimmt die Zeile an
        roh = (self.p.kontroll / "zuteilung.json").read_bytes()
        self.assertEqual(json.loads(roh)["raeume"],
                         [{k: v for k, v in z.items() if not k.startswith("host_")} for z in raeume_])
        self.assertEqual((r["host_id"], r["host_sec_uid"]), (None, None))

    def test_filter(self):
        boese = [kandidat(room_id="0123"), kandidat(creator_id="kurz"), kandidat(creator_id="A" * 23 + "."),
                 kandidat(handle="Gross"), kandidat(market="US")]
        self.assertEqual(zuteilen(self.p.kontroll, boese, sichtungen()), 0)
        self.assertEqual(self.lies(), [])
        buch = E.VersuchsBuch(self.p.kontroll / "versuche.json")
        self.assertTrue(buch.reserve_once({"market": "DE", "room_id": T.ROOM}))
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat()], sichtungen()), 0)
        # Versuchsbuch unlesbar -> LEERE Zuteilung (Pruefer R0 P3-2: keine alte bleibt gueltig)
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat(room_id="7000000000000000001")], sichtungen()), 1)
        (self.p.kontroll / "versuche.json").write_text("kaputt", encoding="utf-8")
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat(room_id="7000000000000000002")], sichtungen()), 0)
        self.assertEqual(self.lies(), [])

    def test_versuchte_raeume_verdraengen_nicht(self):
        """Codex R0 P2-2: erst ausfiltern, dann waehlen - ein versuchter Spitzenraum blockiert keinen anderen."""
        rs = [kandidat(room_id=str(7000000000000000010 + i), handle=f"raum{i}", viewers_now=100 - i) for i in range(5)]
        buch = E.VersuchsBuch(self.p.kontroll / "versuche.json")
        for i in range(4):
            self.assertEqual(zuteilen(self.p.kontroll, rs, []), 1)
            r = self.lies()[0]
            self.assertEqual(r["handle"], f"raum{i}")                   # meiste Zuschauer zuerst (Raster-Rang)
            self.assertTrue(buch.reserve_once({"market": "DE", "room_id": r["room_id"]}))
        self.assertEqual(zuteilen(self.p.kontroll, rs, []), 1)
        self.assertEqual(self.lies()[0]["handle"], "raum4")
        self.assertTrue(buch.reserve_once({"market": "DE", "room_id": self.lies()[0]["room_id"]}))
        self.assertEqual(zuteilen(self.p.kontroll, rs, []), 0)            # alle versucht: leer

    def test_raster_attribut_bleibt(self):
        w = waehlen()
        w.beide_gruppen = "vorher"
        zuteilen(self.p.kontroll, [kandidat(), kandidat(room_id="7000000000000000001", handle="m", in_master=True)],
                 [], {"test_creator"})
        self.assertEqual(w.beide_gruppen, "vorher")
        del w.beide_gruppen
        zuteilen(self.p.kontroll, [kandidat()], [])
        self.assertFalse(hasattr(w, "beide_gruppen"))

    def test_hoechstens_ein_raum_und_ohne_sichtung_status_at(self):
        n = zuteilen(self.p.kontroll, [kandidat(), kandidat(room_id="7000000000000000001", handle="zwei")], [])
        self.assertEqual(n, 1)
        r = self.lies()[0]
        self.assertEqual((r["room_id"], r["eigen"]), (T.ROOM, False))
        self.assertEqual(E.timestamp(r["started_at"]), T.NOW - 30_000)

    def test_sichtung_in_der_zukunft_zaehlt_nicht(self):
        """Mutation M24: eine Sichtung nach 'jetzt' darf started_at nicht verschieben."""
        zukunft = [{"room_id": T.ROOM, "_batch_at": datetime.fromtimestamp((T.NOW + 60_000) / 1000, timezone.utc)}]
        zuteilen(self.p.kontroll, [kandidat()], zukunft + sichtungen(T.ROOM, 90))
        self.assertEqual(E.timestamp(self.lies()[0]["started_at"]), T.NOW - 90_000)
        zuteilen(self.p.kontroll, [kandidat()], zukunft)                   # nur Zukunft: zaehlt nicht
        self.assertEqual(E.timestamp(self.lies()[0]["started_at"]), T.NOW - 30_000)   # = status_at

    def test_marktwechsel_kein_zweiter_versuch(self):
        """Pruefer-2 R2 P2: ein unter DE versuchter Raum wird unter FR nie erneut zugeteilt (und umgekehrt)."""
        buch = E.VersuchsBuch(self.p.kontroll / "versuche.json")
        self.assertTrue(buch.reserve_once({"market": "DE", "room_id": T.ROOM}))
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat(market="FR")], []), 0)
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat(market="DE")], []), 0)
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat(market="FR", room_id="7000000000000000001")], []), 1)

    def test_fremde_sec_uid_erneuert_keine_sichtung(self):
        """SICHTUNG-0020 (Buero, 24.12.): eine Sichtung derselben room_id mit abweichender gueltiger sec_uid
        (anderer Creator) liefert weder Frische noch den fruehesten Zeitpunkt. SICHTUNG-0035: ist das Feld da, zaehlt
        nur der exakte Vergleich; nur ein ganz fehlendes Feld behaelt den Vergleich allein per room_id."""
        jetzt = datetime.fromtimestamp(T.NOW / 1000, timezone.utc)
        for markt in ("DE", "FR"):
            with self.subTest(markt=markt):
                r = kandidat(market=markt, status_at=E.iso(T.NOW - 400000))
                fremd = dict(sichtungen(T.ROOM, 1)[0], sec_uid="B" * 24)
                gleich = dict(sichtungen(T.ROOM, 30)[0], sec_uid=CREATOR)
                self.assertIsNone(Z._zeile(r, [fremd], set(), jetzt))           # fremd macht nicht frisch
                self.assertIsNotNone(Z._zeile(r, [gleich], set(), jetzt))
                self.assertIsNotNone(Z._zeile(r, sichtungen(), set(), jetzt))   # ohne sec_uid: wie bisher
                # fremde, aeltere Sichtung verschiebt den fruehesten Zeitpunkt nicht
                frisch = kandidat(market=markt, status_at=E.iso(T.NOW - 30000))
                alt_fremd = dict(sichtungen(T.ROOM, 200)[0], sec_uid="B" * 24)
                z = Z._zeile(frisch, [alt_fremd, gleich], set(), jetzt)
                self.assertEqual(E.timestamp(z["started_at"]), T.NOW - 30000)
                # SICHTUNG-0035: vorhandenes, unbrauchbares Feld bestaetigt keine Sichtung (auch "" wie scout_fetch
                # bei fehlender ID schreibt, und Raster-Format mit Punkt)
                for uid in ("kurz", "", None, 123, [], {}, "b.c", "B" * 23 + "."):
                    with self.subTest(markt=markt, uid=repr(uid)):
                        kaputt = dict(sichtungen(T.ROOM, 200)[0], sec_uid=uid)
                        self.assertIsNone(Z._zeile(r, [kaputt], set(), jetzt))
                        z = Z._zeile(frisch, [kaputt, gleich], set(), jetzt)
                        self.assertEqual(E.timestamp(z["started_at"]), T.NOW - 30000)
                # Pruefer R20: alte gleiche Sichtung plus frische fremde haelt einen alten Raum nicht frisch
                alt_gleich = dict(sichtungen(T.ROOM, 350)[0], sec_uid=CREATOR)
                self.assertIsNone(Z._zeile(r, [alt_gleich, fremd], set(), jetzt))
                # fehlendes Feld: bisheriger Vergleich per room_id (zaehlt fuer Frische und Start)
                ohne = sichtungen(T.ROOM, 200)[0]
                self.assertNotIn("sec_uid", ohne)
                self.assertIsNotNone(Z._zeile(r, [ohne], set(), jetzt))
                z = Z._zeile(frisch, [ohne, gleich], set(), jetzt)
                self.assertEqual(E.timestamp(z["started_at"]), T.NOW - 200000)
                # Pruefer/Codex R21 P2: frisches status_at aus einer Zeile mit leerer ID belegt keine Frische,
                # sobald Feed-Zeilen fuer die room_id vorliegen (status_at nur Ersatz ohne jede Zeile)
                leer = dict(sichtungen(T.ROOM, 1)[0], sec_uid="")
                status_frisch = kandidat(market=markt, status_at=E.iso(T.NOW - 1000))
                self.assertIsNone(Z._zeile(status_frisch, [alt_gleich, leer], set(), jetzt))
                self.assertIsNotNone(Z._zeile(status_frisch, [], set(), jetzt))         # ohne Zeilen: Ersatz

    def test_leere_sec_uid_ueber_echte_raster_zusammenfuehrung(self):
        """Codex R21 P2: echte Kette basis/live_raster_sync.build_feed -> _zeile. Neuere Zeile derselben room_id mit
        sec_uid "" (so schreibt scout_fetch bei fehlender ID): Raster behaelt die alte creator_id, nimmt aber status_at
        der neuen Zeile. Die Zuteilung darf daraus keine Frische ableiten."""
        jetzt = datetime.fromtimestamp(T.NOW / 1000, timezone.utc)
        waehlen()                                                              # laedt basis/live_raster_sync.py
        raster = _RASTER
        def zeile(alter_s, sec):
            return {"username": "test_creator", "room_id": T.ROOM, "sec_uid": sec, "zuschauer": 5,
                    "channel": "test", "_batch_at": datetime.fromtimestamp((T.NOW - alter_s * 1000) / 1000, timezone.utc)}
        for lang, markt in (("de", "DE"), ("fr", "FR")):
            with self.subTest(markt=markt):
                rows = [zeile(400, CREATOR), zeile(1, "")]
                rooms, _, _ = raster.build_feed(rows, {"test_creator": lang})
                r = rooms[(markt, T.ROOM)]
                self.assertEqual(r["creator_id"], CREATOR)                     # alte ID behalten (Raster)
                self.assertEqual(E.timestamp(r["status_at"]), T.NOW - 1000)    # status_at der leeren Zeile
                self.assertIsNone(Z._zeile(r, rows, set(), jetzt))
                gut = [zeile(400, CREATOR), zeile(1, CREATOR)]                 # Gegenprobe: gueltige neue Zeile
                rooms, _, _ = raster.build_feed(gut, {"test_creator": lang})
                self.assertIsNotNone(Z._zeile(rooms[(markt, T.ROOM)], gut, set(), jetzt))

    def test_frische_id_mit_fremdem_handle(self):
        """PAAR-0051 (Buero, 24.12.), direkt: der gewaehlte Handle muss zum juengsten belegten Paar aus ID und
        Handle passen; ein neuer Name mit passender ID bleibt zulaessig; Konflikt gleicher Zeit -> None."""
        jetzt = datetime.fromtimestamp(T.NOW / 1000, timezone.utc)
        for markt in ("DE", "FR"):
            with self.subTest(markt=markt):
                r = kandidat(market=markt, handle="anderer", status_at=E.iso(T.NOW - 1000))
                alt = dict(sichtungen(T.ROOM, 60)[0], sec_uid=CREATOR, username="test_creator")
                neu = dict(sichtungen(T.ROOM, 1)[0], sec_uid="", username="anderer")
                self.assertIsNone(Z._zeile(r, [alt, neu], set(), jetzt))
                neu["sec_uid"] = CREATOR
                self.assertIsNotNone(Z._zeile(r, [neu, alt], set(), jetzt))
                konflikt = dict(neu, username="test_creator")
                self.assertIsNone(Z._zeile(r, [neu, konflikt], set(), jetzt))
                self.assertIsNone(Z._zeile(r, [konflikt, neu], set(), jetzt))      # R3: auch umgekehrt
                # zwei gleichzeitige Paare, normalisiert gleicher Name: kein Konflikt
                self.assertIsNotNone(Z._zeile(r, [neu, dict(neu, username="@Anderer")], set(), jetzt))
                # Normalisierung wie der Raster (norm_handle): Leerraum entfernen, klein, fuehrende @
                for roh in ("@Anderer", " anderer ", "@@ANDERER", "and erer"):
                    self.assertIsNotNone(Z._zeile(r, [dict(neu, username=roh)], set(), jetzt), roh)
                # username vorhanden, aber kein Text: belegt kein Paar -> None
                self.assertIsNone(Z._zeile(r, [dict(neu, username=None)], set(), jetzt))
                # username fehlt ganz (aeltere Eingaben ohne Namen): kein Paarvergleich, wie bisher
                ohne_name = {k: v for k, v in neu.items() if k != "username"}
                self.assertIsNotNone(Z._zeile(r, [ohne_name], set(), jetzt))

    def test_norm_handle_gleich_wie_raster(self):
        """Abgleich mit 00 (PAAR-0051): euler_zuteilung.norm_handle == live_raster_sync.norm_handle (Basis)."""
        waehlen()
        for roh in ("@Anna", " anna ", "an na", "@@anna", "ANNA", "\tA n\nna@", "", None, 7, ["anna"]):
            with self.subTest(roh=repr(roh)):
                self.assertEqual(Z.norm_handle(roh), _RASTER.norm_handle(roh))

    def test_mischidentitaet_ueber_echte_raster_zusammenfuehrung(self):
        """PAAR-0051 ueber den echten build_feed (basis/live_raster_sync.py): gueltige ID A mit Handle 'test_creator',
        danach gleicher Raum mit leerer ID und Handle 'anderer'. Der Raster behaelt A und nimmt 'anderer' -> die
        Zuteilung darf das gemischte Paar nicht zuteilen, weder bei 60 s noch bei 301 s. Echte Umbenennung mit
        passender ID bleibt zulaessig."""
        jetzt = datetime.fromtimestamp(T.NOW / 1000, timezone.utc)
        waehlen()
        raster = _RASTER
        def zeile(alter_s, sec, name):
            return {"username": name, "room_id": T.ROOM, "sec_uid": sec, "zuschauer": 5, "channel": "test",
                    "_batch_at": datetime.fromtimestamp((T.NOW - alter_s * 1000) / 1000, timezone.utc)}
        for lang, markt in (("de", "DE"), ("fr", "FR")):
            master = {"test_creator": lang, "anderer": lang, "neuer_name": lang}
            for alter in (60, 301):
                with self.subTest(markt=markt, alter=alter):
                    rows = [zeile(alter, CREATOR, "test_creator"), zeile(1, "", "anderer")]
                    rooms, _, _ = raster.build_feed(rows, master)
                    r = rooms[(markt, T.ROOM)]
                    self.assertEqual((r["creator_id"], r["handle"]), (CREATOR, "anderer"))   # gemischt (Raster)
                    self.assertIsNone(Z._zeile(r, rows, set(), jetzt))
            with self.subTest(markt=markt, fall="umbenennung"):
                rows = [zeile(60, CREATOR, "test_creator"), zeile(1, CREATOR, "neuer_name")]
                rooms, _, _ = raster.build_feed(rows, master)
                r = rooms[(markt, T.ROOM)]
                self.assertEqual((r["creator_id"], r["handle"]), (CREATOR, "neuer_name"))
                z = Z._zeile(r, rows, set(), jetzt)
                self.assertIsNotNone(z)
                self.assertEqual(z["handle"], "neuer_name")

    def test_nur_frisch_gesehene_raeume(self):
        """Pruefer-2 R2 P3-1: letzte Sichtung (Feed oder status_at) hoechstens 5 Min. vor dem Schreiben."""
        alt = kandidat(status_at=E.iso(T.NOW - 301_000))
        self.assertEqual(zuteilen(self.p.kontroll, [alt], []), 0)
        self.assertEqual(zuteilen(self.p.kontroll, [alt], sichtungen(T.ROOM, 299)), 1)   # Feed frischer
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat(status_at=E.iso(T.NOW - 299_000))], []), 1)

    def test_pruefung_noetig_leer(self):
        """Pruefer-2 R2 P3-4: Versuchsbuch mit pruefung_noetig -> leere Zuteilung."""
        (self.p.kontroll / "versuche.json").write_text(json.dumps({"rooms": [], "pruefung_noetig": True}),
                                                      encoding="utf-8")
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat()], []), 0)
        self.assertEqual(self.lies(), [])

    def test_raster_verbunden_schreibt_leer(self):
        zuteilen(self.p.kontroll, [kandidat()], [])
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat()], [], verbunden=True), 0)
        self.assertEqual(self.lies(), [])

    def test_umleitung_auch_im_elternordner(self):
        import _winapi
        ziel = self.b / "echt"
        (ziel / "zoe_euler").mkdir(parents=True)
        E.VersuchsBuch(ziel / "zoe_euler" / "versuche.json").anlegen()
        _winapi.CreateJunction(str(ziel), str(self.b / "umweg"))
        self.assertEqual(zuteilen(self.b / "umweg" / "zoe_euler", [kandidat()], []), 0)
        self.assertFalse((ziel / "zoe_euler" / "zuteilung.json").exists())
        self.assertEqual(zuteilen(ziel / "zoe_euler", [kandidat()], []), 1)       # ohne Umweg geht es
        os.rmdir(self.b / "umweg")

    def test_kein_ordner_kein_schreiben(self):
        self.assertEqual(zuteilen(self.b / "gibt_es_nicht", [kandidat()], sichtungen()), 0)
        self.assertFalse((self.b / "gibt_es_nicht").exists())


HAKEN_ANFANG = "    # ENTWURF EULER-ZUTEILUNG"
HAKEN_ENDE = "    # ENDE ENTWURF EULER-ZUTEILUNG\n"


def haken_block():
    q = kopie_noetig(HIER.parent / "kopie" / "live_raster_sync.py").read_bytes().decode("utf-8").replace("\r\n", "\n")
    i = q.index(HAKEN_ANFANG)
    return q[i:q.index(HAKEN_ENDE, i) + len(HAKEN_ENDE)]


class RasterHaken(Basis):
    def test_nur_der_haken_ist_neu_und_crlf_bleibt(self):
        roh = kopie_noetig(HIER.parent / "kopie" / "live_raster_sync.py").read_bytes()
        self.assertEqual(roh.count(b"\n"), roh.count(b"\r\n"))
        neu = roh.decode("utf-8").replace("\r\n", "\n")
        alt = kopie_noetig(HIER.parent / "basis" / "live_raster_sync.py").read_bytes().decode("utf-8").replace("\r\n", "\n")
        for zeile in ("        gespeichert = True\n", "        gespeichert = False\n"):
            self.assertEqual(neu.count(zeile), 1)
            neu = neu.replace(zeile, "")
        neu = neu.replace(haken_block(), "")
        neu = neu.replace('''            if r.get("source") != "euler":
                continue
            at = seen_to_utc(r)''', "            at = seen_to_utc(r)")
        neu = neu.replace('feed_markt_zustand(dict(fr_stand, today_problem=fr_stand["problem"]), None, now)',
                          "feed_markt_zustand(stats, fr_stand, now)")
        if "_ez_unsicher = set()" in neu:
            neu = neu.replace(", *, unsicher=None)", ")").replace(", unsicher=_ez_unsicher)", ")")
            neu = neu.replace("    _ez_unsicher = set()\n", "")
            neu = neu.replace('''    try:
        return _seen_to_utc(r)
    except (OverflowError, ValueError, OSError):
        return None


def _seen_to_utc(r: dict) -> datetime | None:
''', "")
            neu = neu.replace('''            if unsicher is not None and r.get("room_id") and (at is None or at > now
                    or (at >= cutoff and (not isinstance(r.get("sec_uid"), str) or not r["sec_uid"].strip()))):
                unsicher.add(str(r["room_id"]).strip())
''', "")
            neu = neu.replace('''    for _ez_row in rows:
        if str(_ez_row.get("room_id")).strip() in _ez_unsicher:
            _ez_row["host_widerspruch"] = True
''', "")
            neu = neu.replace('''            if not isinstance(r, dict) or not r.get("room_id"):
                continue
            at = seen_to_utc(r)
            if not r.get("sec_uid") or at is None or not (cutoff <= at <= now + timedelta(minutes=2)):''',
                              '''            if not isinstance(r, dict) or not r.get("room_id") or not r.get("sec_uid"):
                continue
            at = seen_to_utc(r)
            if at is None or not (cutoff <= at <= now + timedelta(minutes=2)):''')
        self.assertEqual(neu, alt)

    def test_raster_zeitfilter_bis_zum_host(self):
        import textwrap
        path = kopie_noetig(HIER.parent / "kopie" / "live_raster_sync.py")
        src = path.read_text(encoding="utf-8")
        if "_ez_unsicher = set()" not in src:
            self.skipTest("Alte externe Rasterkopie vor Zeitfilter. Mit patch_raster.py neu erzeugen.")
        spec = importlib.util.spec_from_file_location("raster_mit_zeitfilter", path)
        raster = importlib.util.module_from_spec(spec)
        # Abhaengigkeiten wie supporter_gifts liegen in der separaten Basis-Kopie.
        raster.__file__ = str(kopie_noetig(HIER.parent / "basis" / "live_raster_sync.py"))
        exec(compile(src, str(path), "exec"), vars(raster))
        start = src.index("    _ez_unsicher = set()")
        teil = textwrap.dedent(src[start:src.index('["host_widerspruch"] = True', start)+len('["host_widerspruch"] = True')])
        now = datetime.fromtimestamp(T.NOW / 1000, timezone.utc)
        day = now.astimezone(raster.BERLIN).date()
        folder = self.b / "feed"
        folder.mkdir()
        de, fr = [folder / fmt.format(day) for fmt in (raster.FEED_FILE_FMT, raster.FR_FEED_FILE_FMT)]
        ok = dict(room_id=T.ROOM, source="euler", market="DE", sec_uid=CREATOR,
                  username="test_creator", host_id=T.HOST_ID, seen_at_utc=E.iso(T.NOW))
        fremd = dict(ok, quelle="fr_suche")
        del fremd["source"]
        for datei in (de, fr):
            datei.write_text(json.dumps(fremd) + "\n")
        rows, stats = raster.read_feed(folder, 20, now)
        self.assertEqual((rows, stats["newest"]), ([], None))
        self.assertEqual(raster.read_fr_feed(folder, now), [])
        self.assertIsNone(raster.fr_feed_stand(folder, now)["newest"])
        for datei in (de, fr):
            for zeit in (None, E.iso(T.NOW + 900_000), "0001-01-01T00:00:00+05:00"):
                for rid in (T.ROOM, " "+T.ROOM+" ", "7000000000000000012"):
                    de.write_text(json.dumps(ok) + "\n")
                    fr.write_text("")
                    with datei.open("a") as out:
                        out.write(json.dumps(dict(ok, room_id=rid, sec_uid="C"*24, seen_at_utc=zeit)) + "\n")
                    ctx = dict(vars(raster), now=now, feed_dir=folder, a=types.SimpleNamespace(minutes=20))
                    exec(teil, ctx)
                    self.assertEqual(len(ctx["rows"]), 1)
                    result = Z._zeile(kandidat(), ctx["rows"], set(), now)
                    self.assertEqual("host_beleg" in result, rid.strip() != T.ROOM)
        de.write_text(json.dumps(ok) + "\n")
        for uid in (None, "", 0, False, "  "):
            bad = dict(ok, room_id=" "+T.ROOM+" ", market="FR", sec_uid=uid, host_id="456")
            fr.write_text(json.dumps(bad) + "\n")
            ctx = dict(vars(raster), now=now, feed_dir=folder, a=types.SimpleNamespace(minutes=20))
            exec(teil, ctx)
            self.assertTrue(ctx["rows"][0]["host_widerspruch"])
            self.assertNotIn("host_beleg", Z._zeile(kandidat(), ctx["rows"], set(), now))

    def test_namen_im_haken_nicht_lokal_in_main(self):
        import symtable
        q = kopie_noetig(HIER.parent / "kopie" / "live_raster_sync.py").read_bytes().decode("utf-8")
        main = [c for c in symtable.symtable(q, "r", "exec").get_children() if c.get_name() == "_main"][0]
        lokal = {x.get_name() for x in main.get_symbols() if x.is_local()}
        haken = symtable.symtable("def f():\n" + haken_block(), "h", "exec").get_children()[0]
        frei = {x.get_name() for x in haken.get_symbols() if not x.is_local()}
        self.assertEqual((frei & lokal) - {"a", "rooms", "rows", "team_handles", "state", "now", "runde",
                                           "connect", "gespeichert"}, set())
        self.assertNotIn("pending", frei)                                 # am Haken ist pending die Ereignisliste

    def ns(self, **kw):
        ns = {"gespeichert": True, "_ilu": importlib.util, "Path": Path, "os": os, "sys": sys,
              "__file__": str(HIER / "live_raster_sync.py"), "rooms": raeume(kandidat()), "rows": sichtungen(),
              "team_handles": set(), "pending": [{"event_id": "x"}], "runde": 0, "connect": False,
              "state": {"pending_checks": []},
              "select_candidates": waehlen(), "now": datetime.fromtimestamp(T.NOW / 1000, timezone.utc),
              "now_utc": lambda: datetime.fromtimestamp(T.NOW / 1000, timezone.utc),
              "a": types.SimpleNamespace(feed_dir=None, overview=[], allow_local=False, dry_run=False)}
        ns.update(kw)
        exec(compile("def f():\n    if False:\n        import threading\n" + haken_block(), "haken", "exec"), ns)
        return ns

    def laufen(self, ns):
        err = io.StringIO()
        with patch.dict(os.environ, {"LOCALAPPDATA": str(self.b)}), contextlib.redirect_stderr(err):
            ns["f"]()
        return err.getvalue()

    def test_aus_stumm(self):
        geladen = []
        ilu = types.SimpleNamespace(spec_from_file_location=lambda *x: geladen.append(1))
        for inhalt in (None, b"aus", b""):
            if inhalt is not None:
                self.p.kontroll.mkdir(parents=True, exist_ok=True)
                self.p.schalter.write_bytes(inhalt)
            self.assertEqual(self.laufen(self.ns(_ilu=ilu)), "")
        self.assertEqual(geladen, [])
        self.assertFalse((self.p.kontroll / "zuteilung.json").exists())

    def test_an_schreibt_zuteilung(self):
        self.an(self.p.schalter)
        E.VersuchsBuch(self.p.kontroll / "versuche.json").anlegen()
        err = self.laufen(self.ns())
        self.assertIn("Euler-Zuteilung: 1", err)
        self.assertEqual(len(A.zuteilung_lesen(self.p.kontroll / "zuteilung.json", T.NOW)), 1)

    def test_offene_pruefung_zuerst_wie_raster(self):
        """Pruefer R1 P3-1: offene Pruefungen aus state.pending_checks haben Vorrang (wie select_candidates)."""
        self.an(self.p.schalter)
        E.VersuchsBuch(self.p.kontroll / "versuche.json").anlegen()
        a_, b_ = kandidat(viewers_now=100), kandidat(room_id="7000000000000000001", handle="zwei", viewers_now=1)
        self.laufen(self.ns(rooms=raeume(a_, b_), state={"pending_checks": [{"market": "DE",
                                                                            "room_id": "7000000000000000001"}]}))
        self.assertEqual(A.zuteilung_lesen(self.p.kontroll / "zuteilung.json", T.NOW)[0]["handle"], "zwei")
        self.laufen(self.ns(rooms=raeume(a_, b_)))
        self.assertEqual(A.zuteilung_lesen(self.p.kontroll / "zuteilung.json", T.NOW)[0]["handle"], "test_creator")

    def test_raster_verbunden_leere_zuteilung(self):
        """Pruefer R0 P2-3: hat der Raster selbst verbunden, nie zwei Leser - leere Zuteilung."""
        self.an(self.p.schalter)
        E.VersuchsBuch(self.p.kontroll / "versuche.json").anlegen()
        self.assertIn("Euler-Zuteilung: 0", self.laufen(self.ns(connect=True)))
        self.assertEqual(A.zuteilung_lesen(self.p.kontroll / "zuteilung.json", T.NOW), [])

    def test_leeres_localappdata(self):
        """Mutation M28: ohne LOCALAPPDATA kein relativer Ordner 'zoe_euler' im Arbeitsverzeichnis."""
        alt = os.getcwd()
        os.chdir(self.b)
        try:
            self.an(Path("zoe_euler") / "EULER_DIENST_AN.txt")
            E.VersuchsBuch(Path("zoe_euler") / "versuche.json").anlegen()
            err = io.StringIO()
            with patch.dict(os.environ, {"LOCALAPPDATA": ""}), contextlib.redirect_stderr(err):
                self.ns()["f"]()
            self.assertEqual(err.getvalue(), "")
            self.assertFalse((Path("zoe_euler") / "zuteilung.json").exists())
        finally:
            os.chdir(alt)

    def test_testoptionen_und_fehler(self):
        self.an(self.p.schalter)
        E.VersuchsBuch(self.p.kontroll / "versuche.json").anlegen()
        for extra in ({"feed_dir": "x"}, {"overview": ["DE=x"]}, {"allow_local": True}, {"dry_run": True}):
            a = types.SimpleNamespace(**{**dict(feed_dir=None, overview=[], allow_local=False, dry_run=False), **extra})
            self.laufen(self.ns(a=a))
            self.assertFalse((self.p.kontroll / "zuteilung.json").exists(), extra)
        self.laufen(self.ns(_ilu=types.SimpleNamespace(spec_from_file_location=MagicMock(side_effect=OSError("x")))))
        self.laufen(self.ns(gespeichert=False))
        self.assertFalse((self.p.kontroll / "zuteilung.json").exists())


class FakeImport:
    """Nachbildung des App-Imports (live_ingest): Ereignis nur bei bekanntem Raum, je (market, event_id) einmal;
    Historie wie readMarkedEvents (supporter_marked, ab activated_at). Antwort {"written": {art: neu}}."""
    def __init__(self, raeume):
        self.raeume, self.events, self.metrics, self.teile = set(raeume), {}, {}, []

    def __call__(self, teil):
        self.teile.append(json.loads(json.dumps(teil)))
        (art, zeilen), = teil.items()
        neu = 0
        for z in zeilen:
            if (z["market"], z["room_id"]) not in self.raeume:
                continue
            if art == "events":
                k = (z["market"], z["event_id"])
                if k not in self.events:
                    self.events[k] = z
                    neu += 1
            else:
                k = json.dumps(z, sort_keys=True)
                if k not in self.metrics:
                    self.metrics[k] = z
                    neu += 1
        return {"written": {art: neu}}

    def historie(self, watch):
        aktiv = {f"wl:{i['id']}": E.timestamp(i["activated_at"]) for i in watch["items"]}
        return [e for e in self.events.values()
                if e.get("supporter_marked") is True and e.get("supporter_ref") in aktiv
                and E.timestamp(e["occurred_at"]) >= aktiv[e["supporter_ref"]]]


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=T.NOW * 1000000)
class Integration(Basis):
    """Echter Adapter (zoe_euler.euler_einmal/probe) und echter Aufrufer (euler_aufrufer.lauf) ueber den Dienst."""

    def einrichten(self):
        A.einrichten(self.p.kontroll, self.p.halt, self.p.spool)
        E.VersuchsBuch(self.p.kontroll / "versuche.json").anlegen()
        self.an(self.p.schalter, self.p.freigabe_raum, self.p.freigabe_versand)
        self.kontingent()
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat()], sichtungen(T.ROOM, 120), {"test_creator"}), 1)

    def lauf(self, imp, health):
        return D.lauf_einmal(self.p, ze=E, A=A, S=S, senden=imp, health_senden=health.append,
                             watchlist=lambda: T.LIST, api_key="testschluessel", sched=self.sched,
                             jetzt_ms_fn=lambda: T.NOW, spool_min_frei=0)

    def nachrichten(self, ws, *msgs, code=1000):
        ws.recv.side_effect = [json.dumps(dict(messages=list(msgs))), T0637.Geschlossen(code)]

    def test_de_fr_im_selben_lauf(self, clock, connect):
        self.einrichten()
        jetzt = datetime.fromtimestamp(T.NOW / 1000, timezone.utc)
        regions = [("DE", T.ROOM), ("FR", "7000000000000000012")]
        rooms = [kandidat(market=m, room_id=r, handle="test_" + m.lower()) for m, r in regions]
        rows = [dict(market=r["market"], source="euler", room_id=r["room_id"], host_id=T.HOST_ID,
                     username=r["handle"], sec_uid=CREATOR, _batch_at=jetzt) for r in rooms]
        self.assertEqual(zuteilen(self.p.kontroll, rooms, rows), 2)
        vorab = A.zuteilung_lesen(self.p.zuteilung, T.NOW, max_raeume=None)
        sockets = []
        for r in vorab:
            ws = MagicMock()
            msgs = [T.msg(1), T.msg(2, "RoomUserSeq", total="7")]
            for msg in msgs:
                msg["data"]["common"]["roomId"] = r["room_id"]
            self.nachrichten(ws.__enter__.return_value, *msgs)
            sockets.append(ws)
        connect.side_effect = sockets
        imp, health = FakeImport(set(regions)), []
        erg = D.lauf_einmal(self.p, ze=E, A=A, S=S, senden=imp, health_senden=health.append,
                            watchlist=lambda: T.LIST, api_key="test", sched=self.sched,
                            jetzt_ms_fn=lambda: T.NOW, spool_min_frei=0, erwartete_raeume=vorab)
        self.assertTrue(D.erfolg(erg), erg)
        self.assertEqual(connect.call_count, 2)
        self.assertEqual({(g["market"], g["room_id"]) for g in imp.historie(T.LIST)
                          if g["recipient_role"] == "host" and g["realtime"]}, set(regions))
        self.assertEqual({h["market"] for packet in health for h in packet["health"]
                          if h["state"] == "ok" and h["service"] == "room_euler"}, {"DE", "FR"})

    def test_besuch_und_geschenk_getrennt_bis_zur_historie(self, clock, connect):
        self.einrichten()
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        self.nachrichten(ws, T.msg(1, "Member", action=1), T.msg(2))          # Besuch und Geschenk des Supporters
        imp, health = FakeImport({("DE", T.ROOM)}), []
        erg = self.lauf(imp, health)
        self.assertEqual((erg["zustand"], erg["halt"], erg["risiko"]), ("gelaufen", False, False), erg)
        self.assertTrue(D.erfolg(erg))
        connect.assert_called_once()                                          # genau eine Euler-Verbindung
        self.assertIn("wss://ws.eulerstream.com", str(connect.call_args))
        hist = sorted(imp.historie(T.LIST), key=lambda e: e["kind"])
        self.assertEqual([e["kind"] for e in hist], ["gift", "visit"])          # getrennt, je genau einmal
        gift, visit = hist
        self.assertEqual(gift["supporter_ref"], f"wl:{WATCH_ID}")
        self.assertEqual(gift["recipient_role"], "unknown")                  # ohne host_beleg (HOST-1619)
        self.assertIsNone(gift["diamonds"])
        self.assertEqual(gift["gift_count"], 3)
        self.assertIsNone(visit["gift_count"])
        self.assertEqual(visit["recipient_role"], "unknown")
        self.assertTrue(all(e["event_id"].startswith(("g:", "v:")) for e in hist))
        self.assertFalse(any("likes_total" in m for m in imp.metrics.values()))
        self.assertEqual([h["service"] for t in health for h in t["health"]], ["room_euler"])
        self.assertEqual(health[0]["health"][0]["state"], "ok")
        self.assertNotIn("TikTokLive", sys.modules)                         # kein Rueckfall auf den Altleser
        self.assertNotIn("testschluessel", json.dumps(erg))

    def test_euler_ablehnung_halt_kein_zweiter_versuch(self, clock, connect):
        self.einrichten()
        connect.side_effect = T0637.Abgelehnt(403)
        imp, health = FakeImport({("DE", T.ROOM)}), []
        erg = self.lauf(imp, health)
        self.assertFalse(D.erfolg(erg))
        self.assertTrue(erg.get("halt"), erg)
        self.assertEqual(connect.call_count, 1)
        self.assertEqual(imp.events, {})
        self.assertTrue(any(n.name in (A.HALT_DATEI, "GESPERRT.txt", "versuche.json.halt")
                            for n in self.p.kontroll.iterdir()))
        # zweiter Lauf: Dauerhalt, kein Euler-Kontakt
        A._PROZESS_HALT = None
        connect.reset_mock()
        self.assertEqual(self.lauf(imp, []).get("zustand"), "halt_dauerhaft")
        connect.assert_not_called()
        self.assertNotIn("TikTokLive", sys.modules)

    def test_ohne_raumfreigabe_lokal_kein_kontakt(self, clock, connect):
        self.einrichten()
        self.p.freigabe_raum.unlink()
        imp, health = FakeImport({("DE", T.ROOM)}), []
        erg = self.lauf(imp, health)
        connect.assert_not_called()
        self.assertEqual(imp.teile, [])
        self.assertFalse(D.erfolg(erg))
        self.assertFalse(any(n.name == A.HALT_DATEI for n in self.p.halt.iterdir()))   # lokal, kein Dauerhalt

    def test_ohne_versandfreigabe_nichts_raus(self, clock, connect):
        self.einrichten()
        self.p.freigabe_versand.unlink()
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        self.nachrichten(ws, T.msg(2))
        imp, health = FakeImport({("DE", T.ROOM)}), []
        self.lauf(imp, health)
        self.assertEqual((imp.teile, health), ([], []))
        self.assertTrue(any((self.p.spool / "offen").iterdir()))             # bleibt lokal liegen

    def test_kontingent_voll_im_lauf_kein_kontakt(self, clock, connect):
        self.einrichten()
        self.kontingent(stunde=1)
        self.p.kontingent_buch.write_text(json.dumps([T.NOW - 1000]), encoding="utf-8")
        imp, health = FakeImport({("DE", T.ROOM)}), []
        erg = self.lauf(imp, health)
        self.assertFalse(D.erfolg(erg), erg)
        self.assertTrue(erg.get("halt"), erg)                               # Budgetgrenze des Adapters: Halt
        connect.assert_not_called()

    def test_altleser_sperre_unberuehrt(self, clock, connect):
        alt = self.b / "zoe_live_raster" / "GESPERRT.txt"
        alt.parent.mkdir()
        alt.write_text("Altleser gesperrt", encoding="utf-8")
        vorher = (alt.read_bytes(), alt.stat().st_mtime_ns)
        self.einrichten()
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        self.nachrichten(ws, T.msg(2))
        self.lauf(FakeImport({("DE", T.ROOM)}), [])
        self.assertEqual((alt.read_bytes(), alt.stat().st_mtime_ns), vorher)
        for p in (self.p.kontroll, self.p.halt, self.p.spool):
            self.assertNotIn("zoe_live_raster", str(p))

    def test_watchlist_429_sperrt_versand(self, clock, connect):
        """Pruefer R0 P2-1 durchgehend: echte Sender-Huelle, Watchlist 429 -> kein weiterer Netzaufruf (auch kein
        Health), Sendesperre durch den Risiko-Pfad von lauf(), Halt."""
        self.einrichten()
        o = MagicMock()
        o.open.side_effect = urllib.error.HTTPError("u", 429, "x", {}, None)
        sender = D.Sender("https://zoe.example/api/sync/live-rooms", "testtoken")
        with patch.object(D, "_OPENER", o):
            erg = D.lauf_einmal(self.p, ze=E, A=A, S=S, senden=sender.senden, health_senden=sender.health_senden,
                                watchlist=sender.watchlist, api_key="testschluessel", sched=self.sched,
                                jetzt_ms_fn=lambda: T.NOW, spool_min_frei=0)
        self.assertEqual(o.open.call_count, 1)                              # nur die Watchlist
        self.assertFalse(D.erfolg(erg))
        self.assertTrue(erg.get("halt"), erg)
        connect.assert_not_called()
        self.assertTrue((self.p.kontroll / A.SENDESPERRE).exists())

    def test_watchlist_429_ohne_versandfreigabe_sendesperre(self, clock, connect):
        self.einrichten()
        self.p.freigabe_versand.unlink()
        o = MagicMock()
        o.open.side_effect = urllib.error.HTTPError("u", 403, "x", {}, None)
        sender = D.Sender("https://zoe.example/api/sync/live-rooms", "testtoken")
        with patch.object(D, "_OPENER", o):
            D.lauf_einmal(self.p, ze=E, A=A, S=S, senden=sender.senden, health_senden=sender.health_senden,
                          watchlist=sender.watchlist, api_key="testschluessel", sched=self.sched,
                          jetzt_ms_fn=lambda: T.NOW, spool_min_frei=0, sender=sender)
        self.assertEqual(o.open.call_count, 1)
        self.assertTrue((self.p.kontroll / A.SENDESPERRE).exists())
        self.assertIn("risiko_http_403", self.p.alarme.read_text(encoding="utf-8"))

    def test_pause_fehler_im_lauf_alarm(self, clock, connect):
        """Runde 4: wirft die Pausepruefung im Lauf, gibt es keinen Kontakt und den Alarm pause_fehler."""
        self.einrichten()
        self.sched.is_in_scout_window = MagicMock(side_effect=ValueError("keine Zeitzone"))
        erg = self.lauf(FakeImport({("DE", T.ROOM)}), [])
        self.assertEqual(erg["zustand"], "pause")
        connect.assert_not_called()
        self.assertIn("pause_fehler", self.p.alarme.read_text(encoding="utf-8"))

    def test_regulaere_pause_kein_alarm(self, clock, connect):
        self.einrichten()
        (self.b / "PAUSE.txt").write_text("indefinite", encoding="utf-8")
        self.assertEqual(self.lauf(FakeImport({("DE", T.ROOM)}), [])["zustand"], "pause")
        connect.assert_not_called()
        self.assertFalse(self.p.alarme.exists() and "pause_fehler" in self.p.alarme.read_text(encoding="utf-8"))

    def test_zweiter_lauf_gleiche_zuteilung_vorher_erkannt(self, clock, connect):
        self.einrichten()
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        self.nachrichten(ws, T.msg(2))
        self.assertTrue(D.erfolg(self.lauf(FakeImport({("DE", T.ROOM)}), [])))
        self.assertTrue(D.zuteilung_verbraucht(self.p, A, T.NOW))

    def test_raum_unbekannt_beim_import_degraded(self, clock, connect):
        """Raum noch nicht in live_rooms (Raster-Sync fehlt): App verwirft still, Health nie ok."""
        self.einrichten()
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        self.nachrichten(ws, T.msg(2))
        health = []
        erg = self.lauf(FakeImport(set()), health)
        self.assertTrue(health)
        self.assertTrue(all(h["state"] != "ok" for t in health for h in t["health"]))


class Aufgabe(unittest.TestCase):
    def test_entwurf_meldet_prozessende_direkt(self):
        import xml.etree.ElementTree as ET
        ns = {"t": "http://schemas.microsoft.com/windows/2004/02/mit/task"}

        neu = ET.parse(HIER.parent / "entwurf" / "ZOE-Euler-Dienst.xml")
        f = lambda x, k: x.findtext(k, namespaces=ns)  # noqa: E731
        self.assertEqual(f(neu, "t:Settings/t:Enabled"), "false")
        self.assertEqual(f(neu, "t:Settings/t:MultipleInstancesPolicy"), "IgnoreNew")
        self.assertEqual(f(neu, "t:Settings/t:ExecutionTimeLimit"), "PT10M")
        self.assertIn("T00:03:45", f(neu, "t:Triggers/t:TimeTrigger/t:StartBoundary"))
        self.assertEqual(len(neu.findall("t:Actions/t:Exec", ns)), 1)
        self.assertIsNone(neu.find("t:Settings/t:RestartOnFailure", ns))
        self.assertEqual(f(neu, "t:Actions/t:Exec/t:Command"), r"PYTHON_EXE_PLATZHALTER\pythonw.exe")
        ordner = f(neu, "t:Actions/t:Exec/t:WorkingDirectory")
        self.assertEqual(f(neu, "t:Actions/t:Exec/t:Arguments"), rf'-I -B "{ordner}\euler_dienst.py" --aktiv')
        self.assertEqual(f(neu, "t:Triggers/t:TimeTrigger/t:Repetition/t:Interval"), "PT5M")

    def test_entwurf_benutzer_wie_pruefdienst(self):
        import xml.etree.ElementTree as ET
        ns = {"t": "http://schemas.microsoft.com/windows/2004/02/mit/task"}
        ordner = HIER.parent / "entwurf"
        neu = ET.parse(ordner / "ZOE-Euler-Dienst.xml")
        alt = ET.parse(kopie_noetig(ordner / "_export_ZOE-Pruefdienst-DE.xml"))
        for k in ("t:Principals/t:Principal/t:UserId", "t:Principals/t:Principal/t:LogonType"):
            self.assertEqual(neu.findtext(k, namespaces=ns), alt.findtext(k, namespaces=ns))



@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=T.NOW * 1000000)
class Kontingentpuffer(Basis):
    """KONTINGENTPUFFER-1215 / out74: Puffer 26/578, Vorrang des im Versuchsbuch nicht zuletzt versuchten Markts
    (einzige Quelle, keine eigene Datei), Doppelbuchungsschutz unveraendert. Echter Aufrufer, echte Buchung."""

    MONO = 10 ** 12                                        # feste Laufzeituhr: beide Uhren belegen das Alter

    def setUp(self):
        super().setUp()
        uhr = patch.object(D, "_laufzeit_ms", return_value=self.MONO)
        uhr.start()
        self.addCleanup(uhr.stop)

    def grundlage(self):
        A.einrichten(self.p.kontroll, self.p.halt, self.p.spool)
        E.VersuchsBuch(self.p.kontroll / "versuche.json").anlegen()
        self.an(self.p.schalter, self.p.freigabe_raum, self.p.freigabe_versand)

    def zuteilung(self, takt, maerkte=("DE", "FR")):
        """Neue Zuteilung je Takt mit eigenen Raeumen (ein Raum wird nie wiederholt)."""
        jetzt = datetime.fromtimestamp(T.NOW / 1000, timezone.utc)
        regions = [(m, f"70000000000000{takt:03d}{i:02d}") for i, m in enumerate(maerkte)]
        rooms = [kandidat(market=m, room_id=r, handle="test_" + m.lower()) for m, r in regions]
        rows = [dict(market=r["market"], source="euler", room_id=r["room_id"], host_id=T.HOST_ID,
                     username=r["handle"], sec_uid=CREATOR, _batch_at=jetzt) for r in rooms]
        self.assertEqual(zuteilen(self.p.kontroll, rooms, rows), len(rooms))
        return regions, A.zuteilung_lesen(self.p.zuteilung, T.NOW, max_raeume=None)

    def ws(self, room_id, schluss=1000):
        ws = MagicMock()
        msgs = [T.msg(1), T.msg(2, "RoomUserSeq", total="7")]
        for msg in msgs:
            msg["data"]["common"]["roomId"] = room_id
        ws.__enter__.return_value.recv.side_effect = [json.dumps(dict(messages=msgs)), T0637.Geschlossen(schluss)]
        return ws

    def takt(self, connect, regions, vorab, schluesse=None):
        # out74 NIEDRIG: Antwort je Raum ueber den Handle in der Verbindungsadresse, nicht nach Reihenfolge
        from urllib.parse import parse_qs, urlsplit
        je_handle = {"test_" + m.lower(): (m, r) for m, r in regions}

        def verbinden(url, *_a, **_k):
            m, r = je_handle[parse_qs(urlsplit(url).query)["uniqueId"][0]]
            return self.ws(r, (schluesse or {}).get(m, 1000))
        connect.side_effect = verbinden
        self.imp, health = FakeImport(set(regions)), []
        return D.lauf_einmal(self.p, ze=E, A=A, S=S, senden=self.imp, health_senden=health.append,
                             watchlist=lambda: T.LIST, api_key="test", sched=self.sched,
                             jetzt_ms_fn=lambda: T.NOW, spool_min_frei=0, erwartete_raeume=vorab)

    def belegt(self):
        """Maerkte mit erfolgreichem Echtzeit-Beleg des Hosts (Raumpruefung bestanden, kein Raumwechsel)."""
        return {g["market"] for g in self.imp.historie(T.LIST) if g["recipient_role"] == "host" and g["realtime"]}

    def versucht(self):
        return [x.split(":", 1)[0] for x in json.loads((self.p.kontroll / "versuche.json").read_text())["rooms"]]

    def alarme(self):
        return [json.loads(z)["grund"] for z in self.p.alarme.read_text().splitlines()] if self.p.alarme.exists() else []

    def buch(self, eintraege):
        D._buch_schreiben(self.p, [(t, self.MONO - (T.NOW - t)) for t in eintraege])

    def test_neue_grenzen_und_verwerfen_darueber(self, clock, connect):
        # (c) Werte ueber 26 bzw. 578 werden weiter verworfen (dann nie frei)
        self.assertEqual((D.KONTINGENT_MAX_STUNDE, D.KONTINGENT_MAX_TAG), (26, 578))
        self.kontingent(stunde=26, tag=578)
        self.assertTrue(D.kontingent_frei(self.p, T.NOW, 2))
        for stunde, tag in ((27, 578), (26, 579), (36, 864)):
            self.kontingent(stunde=stunde, tag=tag)
            self.assertFalse(D.kontingent_frei(self.p, T.NOW), (stunde, tag))

    def fenster(self, stunde, tag):
        """12 Paare im 5-Minuten-Takt, das aelteste 3.599 s alt: Takt 1 s frueher als vor einer Stunde."""
        self.kontingent(stunde=stunde, tag=tag)
        eintraege = []
        for takt in range(12):
            t = T.NOW - 3_599_000 + takt * 300_000
            eintraege += [t, t + 52_000]
        self.buch(eintraege)

    def test_fenstergrenze_beide_maerkte_echt_gebucht(self, clock, connect):
        # (a) 24 Buchungen liegen noch in der gleitenden Stunde. Unter 24/576 ist dann KEIN Platz frei (der Befund vom
        # 26.12. hatte 23 belegt, also einen frei); mit 26/578 werden beide Maerkte gelesen, je einzeln gebucht.
        self.grundlage()
        self.fenster(24, 576)
        self.assertFalse(D.kontingent_frei(self.p, T.NOW, 1))  # Fensterfehler des alten Werts, isoliert
        self.fenster(26, 578)
        regions, vorab = self.zuteilung(1)
        erg = self.takt(connect, regions, vorab)
        self.assertTrue(D.erfolg(erg), erg)
        self.assertEqual(connect.call_count, 2)
        self.assertEqual(sorted(self.versucht()), ["DE", "FR"])
        self.assertEqual(len(D._buch(self.p)), 26)             # zwei echte Einzelbuchungen dazu

    def test_tagesgrenze_576_plus_2(self, clock, connect):
        self.kontingent(stunde=26, tag=578)
        alt = [T.NOW - 3_700_000 - i * 100_000 for i in range(576)]   # aelter als 1 h, juenger als 24 h
        self.buch(alt)
        self.assertTrue(D.kontingent_frei(self.p, T.NOW, 2))
        self.buch(alt + [T.NOW - 3_650_000])
        self.assertTrue(D.kontingent_frei(self.p, T.NOW, 1))
        self.assertFalse(D.kontingent_frei(self.p, T.NOW, 2))
        self.kontingent(stunde=24, tag=576)
        self.buch(alt)
        self.assertFalse(D.kontingent_frei(self.p, T.NOW, 1))  # alter Wert: an der Tagesgrenze kein Platz

    def test_abwechslung_echter_aufrufer_kein_doppelausfall(self, clock, connect):
        # (b) je Takt nur ein freier Platz: der zuletzt nicht versuchte Markt kommt zuerst
        self.grundlage()
        for takt, markt in zip(range(1, 5), ("DE", "FR", "DE", "FR")):
            self.kontingent(stunde=takt, tag=578)               # genau ein Platz frei (bisherige Buchungen + 1)
            regions, vorab = self.zuteilung(takt)
            connect.reset_mock()
            erg = self.takt(connect, regions, vorab)
            self.assertTrue(D.erfolg(erg), erg)
            self.assertEqual(connect.call_count, 1)            # weiterhin einzeln: genau ein Versuch
            self.assertEqual(self.belegt(), {markt})           # auch FR mit eigenem Raum belegt
        self.assertEqual(self.versucht(), ["DE", "FR", "DE", "FR"])
        self.assertNotIn("raum_gewechselt", self.alarme())
        self.assertEqual(D.vorrang_aus_buch(self.p), ("DE", True))

    def test_frueher_ausstieg_behaelt_vorrang(self, clock, connect):
        self.grundlage()
        self.kontingent(stunde=1, tag=578)
        regions, vorab = self.zuteilung(1)
        self.takt(connect, regions, vorab)                     # Takt 1: DE gelesen, FR ist dran
        self.kontingent(stunde=2, tag=578)
        regions, vorab = self.zuteilung(2)
        self.zuteilung(3)                                      # Raster schrieb neu: zuteilung_geaendert, kein Versuch
        connect.reset_mock()
        erg = self.takt(connect, regions, vorab)
        self.assertEqual(erg.get("grund"), "zuteilung_geaendert", erg)
        self.assertEqual(connect.call_count, 0)
        self.assertEqual(D.vorrang_aus_buch(self.p), ("FR", True))   # nicht versucht: Vorrang bleibt
        regions, vorab = self.zuteilung(4)
        self.takt(connect, regions, vorab)
        self.assertEqual(self.versucht(), ["DE", "FR"])

    def test_abbruch_beim_paar_vor_dem_zweiten_markt(self, clock, connect):
        self.grundlage()
        self.kontingent(stunde=26, tag=578)
        regions, vorab = self.zuteilung(1)
        self.takt(connect, regions, vorab, schluesse={"DE": 4403})   # Ablehnung beim ersten Markt: Halt
        self.assertEqual(self.versucht(), ["DE"])
        self.assertEqual(D.vorrang_aus_buch(self.p), ("FR", True))   # FR nicht versucht: Vorrang

    def test_einzelmarkt_ohne_vorrangdatei(self, clock, connect):
        self.grundlage()
        self.kontingent(stunde=26, tag=578)
        regions, vorab = self.zuteilung(1, maerkte=("DE",))
        self.takt(connect, regions, vorab)
        self.assertEqual(self.versucht(), ["DE"])
        self.assertFalse((self.p.kontroll / "markt_vorrang.json").exists())   # keine eigene Vorrangdatei

    def test_veraltete_vorrangdatei_wirkt_nicht(self, clock, connect):
        # out74 MITTEL: gueltige Datei, gescheiterter Wechsel (die Datei sagt weiter DE, obwohl DE zuletzt versucht
        # wurde). Danach ein Takt mit einem Platz: der zuvor ausgelassene Markt FR wird gelesen. Quelle ist das Buch.
        self.grundlage()
        self.kontingent(stunde=1, tag=578)
        regions, vorab = self.zuteilung(1)
        self.takt(connect, regions, vorab)                     # leeres Buch: Reihenfolge der Zuteilung, DE
        veraltet = json.dumps({"v": 1, "markt": "DE"})
        for takt, markt in ((2, "FR"), (3, "DE")):
            (self.p.kontroll / "markt_vorrang.json").write_text(veraltet, encoding="ascii")
            self.kontingent(stunde=takt, tag=578)
            regions, vorab = self.zuteilung(takt)
            erg = self.takt(connect, regions, vorab)
            self.assertTrue(D.erfolg(erg), erg)
            self.assertEqual(self.belegt(), {markt})
        self.assertEqual(self.versucht(), ["DE", "FR", "DE"])

    def test_unlesbares_buch_meldet_ohne_halt(self, clock, connect):
        self.grundlage()
        self.kontingent(stunde=1, tag=578)
        regions, vorab = self.zuteilung(1)
        with patch.object(D, "_gebuchte_schluessel", return_value=None):
            erg = self.takt(connect, regions, vorab)
        self.assertFalse(erg.get("halt"), erg)
        self.assertIn("vorrang_ungueltig", self.alarme())
        self.assertEqual(self.versucht(), ["DE"])

    def test_doppelbuchungsschutz_unveraendert(self, clock, connect):
        # (d) dieselbe Zuteilung gilt als verbraucht, derselbe Raum nie zweimal
        self.grundlage()
        self.kontingent(stunde=26, tag=578)
        regions, vorab = self.zuteilung(1)
        self.takt(connect, regions, vorab)
        self.assertTrue(D.zuteilung_verbraucht(self.p, A, T.NOW, vorab))
        buch = E.VersuchsBuch(self.p.kontroll / "versuche.json")
        for m, r in regions:
            self.assertFalse(buch.reserve_once({"market": m, "room_id": r}, "test"))


if __name__ == "__main__":
    try:
        unittest.main()
    finally:
        NETZ.stop()
