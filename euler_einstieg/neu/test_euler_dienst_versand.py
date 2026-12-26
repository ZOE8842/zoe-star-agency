"""VERTRAG-0100 (Oberchat 24.12., App-Vertragstest 00): Ablehnung und unklarer Ausgang beim Versand nie still.
Quarantaene und offener 5xx -> fester Alarmgrund ohne Rohdaten, Rueckgabe 3; bestaetigter Erfolg -> 0.
Nur kuenstliche Testdaten, kein Netz (WebSocket und Uhr gepatcht)."""
import contextlib
import io
import json
import os
import types
import unittest
from unittest.mock import MagicMock, patch

from test_euler_dienst import (A, D, E, S, T, T0637, Basis, FakeImport, kandidat, sichtungen, zuteilen)


def leer(**kw):
    v = {"bestaetigt": 0, "offen": 0, "fehlgeschlagen": 0, "quarantaene": 0, "abgleich_fehler": 0, "fehler": None}
    v.update(kw)
    return v


class Befund(Basis):
    def voll(self):
        return {"LOCALAPPDATA": str(self.b), "LIVE_SYNC_URL": "https://x.example/api/sync/live-rooms",
                "LIVE_SYNC_BEARER": "t", "EULERSTREAM_API_KEY": "k"}

    def alarme(self):
        return [json.loads(z)["grund"] for z in self.p.alarme.read_text(encoding="ascii").splitlines()] \
            if self.p.alarme.exists() else []

    def test_main_rueckgabe_je_versandbefund(self):
        gelaufen = {"zustand": "gelaufen", "halt": False, "risiko": False}
        faelle = (
            (leer(bestaetigt=2), 0, None),                                            # bestaetigt
            (None, 0, None),                                                          # nichts gesendet
            (leer(quarantaene=1, bestaetigt=1), 3, "versand_quarantaene"),            # 400 / *_rejected / Raum
            (leer(abgleich_fehler=1), 3, "versand_quarantaene"),                      # Zaehler ungleich
            (leer(fehlgeschlagen=1, offen=1, fehler="server"), 3, "versand_unklar_server"),   # 5xx
            (leer(fehlgeschlagen=1, offen=2, fehler="netz"), 3, "versand_offen_netz"),
            (leer(fehlgeschlagen=1, offen=1, fehler="antwort"), 3, "versand_offen_antwort"),
            (leer(fehlgeschlagen=1, offen=1, fehler="<roh>"), 3, "versand_offen_unbekannt"),  # nie Rohtext
            # R2 (Pruefer/Codex P2): jeder Versandfehler meldet, auch ohne offenes Buendel
            (leer(fehlgeschlagen=1, offen=0, fehler="ablage"), 3, "versand_offen_ablage"),
            (leer(fehlgeschlagen=1, offen=0, fehler=None), 3, "versand_offen_unbekannt"),
            (dict(leer(fehlgeschlagen=1), gesperrt=True), 3, "versand_gesperrt"),
            (dict(leer(offen=1), zf_zurueckgestellt=1), 3, "versand_zurueckgestellt"),
            (dict(leer(bestaetigt=1), quarantaene_bestand=1), 3, "versand_quarantaene_bestand"),
            (dict(leer(bestaetigt=1), quarantaene_bestand=-1), 3, "versand_quarantaene_bestand"),
            (dict(leer(bestaetigt=1, offen=3), quarantaene_bestand=0), 0, None),      # >50 Buendel: Rest spaeter
        )
        self.an(self.p.schalter)
        self.kontingent()
        self.zuteilung_ein_raum()
        for versand, rc, grund in faelle:
            with self.subTest(versand=versand):
                if self.p.alarme.exists():
                    self.p.alarme.unlink()
                erg = dict(gelaufen, versand=versand)
                fake_a = types.SimpleNamespace(lauf=lambda **_: erg, zuteilung_lesen=A.zuteilung_lesen)
                with patch.dict(os.environ, self.voll(), clear=True), \
                        patch.object(D, "module_laden", return_value=(E, fake_a, S)), \
                        patch.object(D, "sched_laden", return_value=self.sched), \
                        contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()):
                    self.assertEqual(self.main(["--aktiv"]), rc)
                self.assertEqual(self.alarme(), [grund] if grund else [])
                self.assertEqual(json.loads(out.getvalue().strip().splitlines()[-1])["versand"], grund)

    def test_unklarer_ausgang_meldet_jeden_lauf(self):
        """Wiederholung nie still: derselbe 5xx-Befund wird in jedem Lauf erneut gemeldet (nicht einmalig)."""
        self.p.kontroll.mkdir(parents=True)
        erg = {"zustand": "gelaufen", "halt": False, "risiko": False,
               "versand": leer(fehlgeschlagen=1, offen=1, fehler="server")}
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(D.abschluss(self.p, erg), 3)
            self.assertEqual(D.abschluss(self.p, erg), 3)
        self.assertEqual(self.alarme(), ["versand_unklar_server", "versand_unklar_server"])

    def test_wartendes_buendel_ohne_neue_zuteilung_meldet(self):
        """Codex R1 P2: ohne Versand in diesem Lauf (keine/verbrauchte Zuteilung, Kontingent voll) liegt ein offenes
        oder quarantaeniertes Buendel nicht still: lesende Pruefung, Meldung, Rueckgabe 3."""
        (self.p.spool / "offen").mkdir(parents=True)
        (self.p.spool / "quarantaene").mkdir(parents=True)
        name = "0" * 20 + "_" + "a" * 32 + ".json"
        ohne = {"zustand": "keine_zuteilung"}
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(D.abschluss(self.p, ohne), 0)                    # leer: wie bisher
            self.assertEqual(D.warte_ende(self.p, self.sched), 0)
            (self.p.spool / "offen" / name).write_text("{}", encoding="ascii")
            (self.p.spool / "offen" / "fremd.txt").write_text("x", encoding="ascii")   # kein Buendelname
            self.assertEqual(D.abschluss(self.p, ohne), 3)
            self.assertEqual(D.warte_ende(self.p, self.sched), 3)
            self.assertEqual(D.abschluss(self.p, {"zustand": "pause"}), 0)    # bewusste PAUSE meldet nicht
            (self.p.spool / "quarantaene" / name).write_text("{}", encoding="ascii")
            self.assertEqual(D.warte_ende(self.p, self.sched), 3)
        self.assertEqual(self.alarme(), ["versand_offen_wartet", "versand_offen_wartet",
                                         "versand_quarantaene_bestand"])

    def test_main_zuteilung_verbraucht_mit_offenem_buendel(self):
        """VERSANDREST-0450 (Bauleitung 26.12., ersetzt STUFE0-P2b): verbrauchte Zuteilung mit offenem Buendel ->
        lauf(nur_versand=True) ueber den vorhandenen Versandpfad, ohne Raum und ohne erwartete Raeume."""
        self.an(self.p.schalter)
        self.kontingent()
        (self.p.spool / "offen").mkdir(parents=True)
        (self.p.spool / "offen" / ("0" * 20 + "_" + "b" * 32 + ".json")).write_text("{}", encoding="ascii")
        self.zuteilung_ein_raum()                    # STUFE0-P2/P2b: sonst endete main() schon frueher
        fake_a = types.SimpleNamespace(lauf=MagicMock(return_value={"zustand": "nur_versand", "halt": False,
                                                                    "risiko": False, "versand": leer(bestaetigt=1)}),
                                       zuteilung_lesen=A.zuteilung_lesen)
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", return_value=(E, fake_a, S)), \
                patch.object(D, "sched_laden", return_value=self.sched), \
                patch.object(D, "zuteilung_alt", return_value=False), \
                patch.object(D, "zuteilung_verbraucht", return_value=True), \
                patch.object(D, "kontingent_buchen", side_effect=AssertionError("keine Buchung")), \
                contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(self.main(["--aktiv"]), 0)
        self.assertIn("zuteilung_verbraucht", out.getvalue())   # P3: der verbraucht-Pfad wird wirklich erreicht
        kw = fake_a.lauf.call_args.kwargs
        self.assertIs(kw["nur_versand"], True)
        self.assertIsNone(kw["erwartete_raeume"])
        self.assertEqual(self.alarme(), [])

    def _main_ohne_zuteilung(self, buendel: bool):
        """STUFE0-P2 (00, 25.12.): fehlt zuteilung.json, endet main() VOR lauf() (kein Versand offener Buendel)."""
        self.an(self.p.schalter)
        self.kontingent()
        if buendel:
            (self.p.spool / "offen").mkdir(parents=True)
            (self.p.spool / "offen" / ("0" * 20 + "_" + "d" * 32 + ".json")).write_text("{}", encoding="ascii")
        self.assertFalse(self.p.zuteilung.exists())
        fake_a = types.SimpleNamespace(lauf=MagicMock(side_effect=AssertionError("kein Lauf, kein Versand")),
                                       zuteilung_lesen=A.zuteilung_lesen)
        puffer = io.StringIO()
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", return_value=(E, fake_a, S)), \
                patch.object(D, "sched_laden", return_value=self.sched), \
                contextlib.redirect_stdout(puffer), contextlib.redirect_stderr(io.StringIO()):
            rc = self.main(["--aktiv"])
        fake_a.lauf.assert_not_called()
        zeilen = [json.loads(z) for z in puffer.getvalue().splitlines() if z.startswith("{")]
        self.assertIn({"euler_dienst": "keine_zuteilung", "grund": "datei_fehlt"}, zeilen)
        return rc

    def _main_leere_zuteilung(self, buendel: bool):
        """STUFE0-P2b (00, 25.12.): vorhandene Zuteilung ohne Raeume endet VOR lauf(), offene Buendel bleiben liegen."""
        self.an(self.p.schalter)
        self.kontingent()
        self.zuteilung_leer()
        if buendel:
            (self.p.spool / "offen").mkdir(parents=True)
            (self.p.spool / "offen" / ("0" * 20 + "_" + "e" * 32 + ".json")).write_text("{}", encoding="ascii")
        vorher = sorted(x.name for x in (self.p.spool / "offen").iterdir()) if buendel else []
        # VERSANDREST-0450: mit offenem Buendel nur der Restversand (lauf mit nur_versand), ohne Buendel kein Lauf
        fake_a = types.SimpleNamespace(lauf=MagicMock(return_value={"zustand": "nur_versand", "halt": False,
                                                                    "risiko": False, "versand": leer(bestaetigt=1)})
                                       if buendel else MagicMock(side_effect=AssertionError("kein Lauf")),
                                       zuteilung_lesen=A.zuteilung_lesen)
        puffer = io.StringIO()
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", return_value=(E, fake_a, S)), \
                patch.object(D, "sched_laden", return_value=self.sched), \
                contextlib.redirect_stdout(puffer), contextlib.redirect_stderr(io.StringIO()):
            rc = self.main(["--aktiv"])
        if buendel:
            self.assertIs(fake_a.lauf.call_args.kwargs["nur_versand"], True)
        else:
            fake_a.lauf.assert_not_called()
        zeilen = [json.loads(z) for z in puffer.getvalue().splitlines() if z.startswith("{")]
        self.assertIn({"euler_dienst": "keine_raeume", "grund": "zuteilung_leer"}, zeilen)
        if buendel:
            self.assertEqual(sorted(x.name for x in (self.p.spool / "offen").iterdir()), vorher)   # Spion sendet nicht
        return rc

    def test_main_leere_zuteilung_kein_lauf_kein_versand(self):
        self.assertEqual(self._main_leere_zuteilung(buendel=False), 0)
        self.assertEqual(self.alarme(), [])

    def test_main_leere_zuteilung_offenes_buendel_restversand(self):
        """VERSANDREST-0450: leere Zuteilung mit offenem Buendel -> Restversand ueber den vorhandenen Pfad."""
        self.assertEqual(self._main_leere_zuteilung(buendel=True), 0)
        self.assertEqual(self.alarme(), [])

    def test_main_ohne_zuteilung_kein_lauf_kein_versand(self):
        self.assertEqual(self._main_ohne_zuteilung(buendel=False), 0)
        self.assertEqual(self.alarme(), [])

    def test_main_ohne_zuteilung_offenes_buendel_nur_meldung(self):
        """Offene Buendel werden nicht gesendet, nur lesend gemeldet (warte_ende), Rueckgabe 3."""
        self.assertEqual(self._main_ohne_zuteilung(buendel=True), 3)
        self.assertEqual(self.alarme(), ["versand_offen_wartet"])

    FRUEHE_PFADE = ("kontingent", "alt", "verbraucht", "fehlt", "leer")
    PFAD_MARKE = {"kontingent": "kein_kontingent", "alt": "zuteilung_alt", "verbraucht": "zuteilung_verbraucht",
                  "fehlt": '"grund": "datei_fehlt"', "leer": '"grund": "zuteilung_leer"'}

    def _main_frueh(self, pfad):
        """main() mit offenem Buendel ueber einen fruehen Ausstieg: 'kontingent', 'alt', 'verbraucht', 'fehlt'
        (keine zuteilung.json) oder 'leer' (Zuteilung ohne Raeume). Prueft, dass genau dieser Pfad erreicht wird."""
        if self.p.zuteilung.exists():
            self.p.zuteilung.unlink()
        if pfad == "leer":
            self.zuteilung_leer()
        elif pfad != "fehlt":
            self.zuteilung_ein_raum()
        # VERSANDREST-0450: dort Restversand statt Meldung; out56 Punkt 4: auch bei vollem Raumkontingent
        rest = pfad in ("leer", "verbraucht", "kontingent")
        fake_a = types.SimpleNamespace(lauf=MagicMock(return_value={"zustand": "nur_versand", "halt": False,
                                                                    "risiko": False, "versand": leer(bestaetigt=1)})
                                       if rest else MagicMock(side_effect=AssertionError("kein Lauf")),
                                       zuteilung_lesen=A.zuteilung_lesen)
        out = io.StringIO()
        with patch.dict(os.environ, self.voll(), clear=True), \
                patch.object(D, "module_laden", return_value=(E, fake_a, S)), \
                patch.object(D, "sched_laden", return_value=self.sched), \
                patch.object(D, "kontingent_frei", return_value=pfad != "kontingent"), \
                patch.object(D, "kontingent_uhr_fehler", return_value=False), \
                patch.object(D, "_kontingent_grenzen", return_value=(1, 4)), \
                patch.object(D, "_buch", return_value=[]), \
                patch.object(D, "zuteilung_alt", return_value=pfad == "alt"), \
                patch.object(D, "zuteilung_verbraucht", return_value=pfad == "verbraucht"), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            rc = self.main(["--aktiv"])
        self.assertIn(self.PFAD_MARKE[pfad], out.getvalue(), pfad)       # P3: Pfad nachweislich getroffen
        if not rest or fake_a.lauf.call_count == 0:
            fake_a.lauf.assert_not_called()
        else:
            self.assertIs(fake_a.lauf.call_args.kwargs["nur_versand"], True)
        self.letzter_lauf = fake_a.lauf.call_count
        return rc

    def test_pause_vor_fruehem_ausstieg(self):
        """R3 (Oberchat 24.12.): waehrend PAUSE (oder ausserhalb des Scout-Fensters) melden die fruehen Ausstiege kein
        wartendes Buendel, Rueckgabe 0; nach dem Ende der Pause wird wieder gemeldet. Alle drei fruehen Pfade."""
        self.an(self.p.schalter)
        self.kontingent()
        (self.p.spool / "offen").mkdir(parents=True)
        (self.p.spool / "offen" / ("0" * 20 + "_" + "c" * 32 + ".json")).write_text("{}", encoding="ascii")
        pause_datei = self.sched.PAUSE_FILE
        for pfad in self.FRUEHE_PFADE:                       # STUFE0-P2/P2b: auch ohne Datei und leer (P3 3)
            with self.subTest(pfad=pfad):
                if self.p.alarme.exists():
                    self.p.alarme.unlink()
                pause_datei.write_text("indefinite", encoding="utf-8")         # bewusste Pause
                self.assertEqual(self._main_frueh(pfad), 0)
                self.assertEqual(self.alarme(), [])
                self.sched.is_in_scout_window = lambda *_: False             # ausserhalb des Scout-Fensters
                pause_datei.unlink()
                self.assertEqual(self._main_frueh(pfad), 0)
                self.assertEqual(self.alarme(), [])
                self.sched.is_in_scout_window = lambda *_: True              # Pause vorbei: wieder melden
                if pfad in ("leer", "verbraucht", "kontingent"):             # VERSANDREST-0450/out56 P4
                    self.assertEqual(self._main_frueh(pfad), 0)
                    self.assertEqual((self.letzter_lauf, self.alarme()), (1, []))
                else:
                    self.assertEqual(self._main_frueh(pfad), 3)
                    self.assertEqual(self.alarme(), ["versand_offen_wartet"])

    def test_pausepruefung_fehler_ist_pause_mit_meldung(self):
        """Fehler beim Pruefen der Pause: fail-closed Pause (keine Bestandsmeldung, 0), aber nicht still."""
        self.p.kontroll.mkdir(parents=True)
        (self.p.spool / "offen").mkdir(parents=True)
        (self.p.spool / "offen" / ("0" * 20 + "_" + "d" * 32 + ".json")).write_text("{}", encoding="ascii")
        self.sched.PAUSE_FILE.write_text("kein Bereich", encoding="utf-8")   # unparsbar
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(D.warte_ende(self.p, self.sched), 0)
            with patch.object(D, "sched_laden", return_value=None):          # Zeitplan unlesbar
                self.assertEqual(D.warte_ende(self.p), 0)
        self.assertEqual(self.alarme(), ["pause_fehler", "zeitplan_unlesbar"])

    def test_abschluss_nennt_grund_ohne_alarm(self):
        """RAUMLISTE-0559 (Pruefung 02): keine_zuteilung mit Grund zuteilung_geaendert (Raster schrieb zwischen
        Vorpruefung und Laufsperre) endet bewusst ohne Alarm; der feste Grund steht aber in der Ausgabe. Nur feste
        Kurzcodes, nie Rohtext; ohne offene Buendel Rueckgabe 0, mit offenem Buendel nur lesende Meldung (3)."""
        self.p.kontroll.mkdir(parents=True)
        for grund, sichtbar in (("zuteilung_geaendert", "zuteilung_geaendert"), ("<roh text>", None), (None, None)):
            with self.subTest(grund=grund):
                erg = {"zustand": "keine_zuteilung", **({"grund": grund} if grund is not None else {})}
                with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()):
                    self.assertEqual(D.abschluss(self.p, erg), 0)
                zeile = json.loads(out.getvalue().strip().splitlines()[-1])
                self.assertEqual((zeile["euler_dienst"], zeile.get("grund")), ("keine_zuteilung", sichtbar))
        self.assertEqual(self.alarme(), [])
        (self.p.spool / "offen").mkdir(parents=True)
        (self.p.spool / "offen" / ("0" * 20 + "_" + "f" * 32 + ".json")).write_text("{}", encoding="ascii")
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(D.abschluss(self.p, {"zustand": "keine_zuteilung", "grund": "zuteilung_geaendert"}), 3)
        self.assertEqual(self.alarme(), ["versand_offen_wartet"])

    def test_risiko_bleibt_halt(self):
        """401/403/429 unveraendert: Risiko/Halt -> 3 (Befund zusaetzlich gemeldet)."""
        self.p.kontroll.mkdir(parents=True)
        erg = {"zustand": "risiko", "halt": True, "risiko": True,
               "versand": leer(fehlgeschlagen=1, offen=1, fehler="auth")}
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(D.abschluss(self.p, erg), 3)
        self.assertEqual(self.alarme(), ["versand_offen_auth"])


class Fehler500NachImport:
    """Wie die App: importiert zuerst (live_ingest), antwortet dann mit 500 (Ausgang fuer den Dienst unklar)."""
    def __init__(self, imp, mal=1):
        self.imp, self.rest = imp, mal

    def __call__(self, teil):
        antwort = self.imp(teil)
        if self.rest > 0:
            self.rest -= 1
            raise S.SendeFehler(500)
        return antwort


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=T.NOW * 1000000)
class EchterLauf(Basis):
    """Echter Adapter und echter Aufrufer ueber den Dienst (wie test_euler_dienst.Integration)."""

    def einrichten(self, room=T.ROOM):
        A.einrichten(self.p.kontroll, self.p.halt, self.p.spool)
        E.VersuchsBuch(self.p.kontroll / "versuche.json").anlegen()
        self.an(self.p.schalter, self.p.freigabe_raum, self.p.freigabe_versand)
        self.kontingent()
        self.zuteilen(room)

    def zuteilen(self, room):
        self.assertEqual(zuteilen(self.p.kontroll, [kandidat(room_id=room)], sichtungen(room, 120), {"test_creator"}), 1)

    def lauf(self, imp, health):
        return D.lauf_einmal(self.p, ze=E, A=A, S=S, senden=imp, health_senden=health.append,
                             watchlist=lambda: T.LIST, api_key="testschluessel", sched=self.sched,
                             jetzt_ms_fn=lambda: T.NOW, spool_min_frei=0)

    def abschluss(self, erg):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return D.abschluss(self.p, erg)

    def alarme(self):
        return [json.loads(z)["grund"] for z in self.p.alarme.read_text(encoding="ascii").splitlines()] \
            if self.p.alarme.exists() else []

    def nachrichten(self, ws, room=T.ROOM):
        m1, m2 = T.msg(1, "Member", action=1), T.msg(2)
        for m in (m1, m2):
            m["data"]["common"]["roomId"] = room
        ws.recv.side_effect = [json.dumps(dict(messages=[m1, m2])), T0637.Geschlossen(1000)]

    def test_bestaetigter_erfolg_rueckgabe_0(self, clock, connect):
        self.einrichten()
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        self.nachrichten(ws)
        erg = self.lauf(FakeImport({("DE", T.ROOM)}), [])
        self.assertIsNone(D.versand_befund(erg), erg.get("versand"))
        self.assertEqual(self.abschluss(erg), 0)
        self.assertEqual(self.alarme(), [])

    def test_unbekannter_raum_quarantaene_meldet(self, clock, connect):
        self.einrichten()
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        self.nachrichten(ws)
        erg = self.lauf(FakeImport(set()), [])                          # App kennt den Raum nicht: 0 geschrieben
        self.assertEqual(D.versand_befund(erg), "versand_quarantaene", erg.get("versand"))
        self.assertFalse(erg.get("halt"))                               # kein neuer Halt
        self.assertEqual(self.abschluss(erg), 3)
        self.assertEqual(self.alarme(), ["versand_quarantaene"])
        self.assertNotIn("testschluessel", self.p.alarme.read_text(encoding="ascii"))

    def test_quarantaene_bleibt_im_folgelauf_sichtbar(self, clock, connect):
        """Codex R1 P2: nach einer Quarantaene meldet auch der naechste regulaere Lauf (Bestand), Rueckgabe 3."""
        self.einrichten()
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        self.nachrichten(ws)
        self.assertEqual(self.abschluss(self.lauf(FakeImport(set()), [])), 3)
        A._PROZESS_HALT = None
        self.zuteilen("9007199254740993999")
        self.nachrichten(ws, "9007199254740993999")
        erg2 = self.lauf(FakeImport({("DE", "9007199254740993999")}), [])
        self.assertEqual((erg2.get("versand") or {}).get("quarantaene"), 0, erg2.get("versand"))
        self.assertEqual(D.versand_befund(erg2), "versand_quarantaene_bestand", erg2.get("versand"))
        self.assertEqual(self.abschluss(erg2), 3)
        self.assertEqual(self.alarme(), ["versand_quarantaene", "versand_quarantaene_bestand"])

    def test_ablagefehler_beim_festlegen_meldet(self, clock, connect):
        """Pruefer R1 P2: festlegen() scheitert -> fehlgeschlagen, offen 0, fehler 'ablage' -> Meldung, Rueckgabe 3."""
        self.einrichten()
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        self.nachrichten(ws)
        with patch.object(S.Spool, "festlegen", side_effect=S.IOFehler("test")):
            erg = self.lauf(FakeImport({("DE", T.ROOM)}), [])
        v = erg.get("versand") or {}
        self.assertEqual((v.get("fehler"), v.get("offen")), ("ablage", 0), v)
        self.assertEqual(D.versand_befund(erg), "versand_offen_ablage")
        self.assertEqual(self.abschluss(erg), 3)

    def test_500_nach_import_unklar_dann_idempotent(self, clock, connect):
        """500 nach dem Import: unklar (nicht Erfolg), Buendel offen, Meldung; naechster Lauf wiederholt idempotent,
        die App zaehlt das Duplikat mit 0, nichts doppelt."""
        self.einrichten()
        ws = MagicMock()
        connect.return_value.__enter__.return_value = ws
        self.nachrichten(ws)
        imp = FakeImport({("DE", T.ROOM), ("DE", "9007199254740993999")})
        erg = self.lauf(Fehler500NachImport(imp), [])
        self.assertEqual(D.versand_befund(erg), "versand_unklar_server", erg.get("versand"))
        self.assertFalse(erg.get("halt"))
        self.assertEqual(self.abschluss(erg), 3)
        events_nach_500 = dict(imp.events)
        self.assertTrue(events_nach_500)                                # die App hatte schon importiert
        # naechster regulaerer Lauf (neuer Raum). out51 P2 (Bauleitung 26.12.): das ungeklaerte Buendel wird NICHT
        # wiederholt, es bleibt mit Quittung liegen und wird gemeldet; das neue Buendel geht durch.
        A._PROZESS_HALT = None
        self.zuteilen("9007199254740993999")
        self.nachrichten(ws, "9007199254740993999")
        erg2 = self.lauf(imp, [])
        v2 = erg2.get("versand") or {}
        self.assertEqual((v2.get("offen"), v2.get("ungeklaert"), v2.get("wiederholt", 0)), (1, 1, 0), v2)
        self.assertGreaterEqual(v2.get("bestaetigt", 0), 1, v2)       # der neue Raum kam an
        self.assertEqual(D.versand_befund(erg2), "versand_ungeklaert", v2)
        self.assertEqual(self.abschluss(erg2), 3)
        for k, e in events_nach_500.items():                           # keine Doppelbuchung
            self.assertEqual(imp.events[k], e)
        self.assertEqual(sum(1 for (m, _) in imp.events if m == "DE"), len(imp.events))


if __name__ == "__main__":
    unittest.main()
