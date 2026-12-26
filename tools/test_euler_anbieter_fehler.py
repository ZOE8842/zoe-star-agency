"""ANBIETERFEHLER-0445 (Bauleitung 26.12.2026, Agent 04): Regelklasse der Statuspruefung lokal, ohne Werte.
Nur eindeutig interne, voruebergehende Anbieterfehler (5xx, internal/system/server error) beenden allein den Lauf;
alles andere haelt wie bisher. Versand vorhandener Pakete nur ueber den vorhandenen Pfad und nur ohne Sendesperre,
ohne ungeklaerten Versand und ohne unvollstaendige Pruefung. Offline, Temp-Ordner, kein Netz."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

HIER = Path(__file__).resolve().parent
sys.path[:0] = [str(HIER), str(HIER / "vendor")]
import zoe_euler as e  # noqa: E402
import euler_aufrufer as A  # noqa: E402
import test_euler_aufrufer as TA  # noqa: E402
import test_zoe_euler_0637 as T0637  # noqa: E402
import euler_spool as S  # noqa: E402
from test_euler_spool import FakeServer, teile  # noqa: E402
from test_zoe_euler import NOW, LIST, msg, context  # noqa: E402

GEHEIM = ("Bearer-xyz-123", "7000000000000000001", "geheimer-worker-42")


def fehler(frame):
    try:
        e._kontrollstatus(frame)
    except e.EulerUngeprueft as exc:
        return exc
    return None


class Klassen(unittest.TestCase):
    def pruefe(self, frame, klasse, gruppe, voruebergehend):
        exc = fehler(frame)
        self.assertIsInstance(exc, e.EulerAnbieterFehler, frame)
        self.assertEqual(str(exc), "anbieter_fehler")            # nach aussen unveraendert
        self.assertEqual((exc.diagnose["klasse"], exc.diagnose["gruppe"], exc.voruebergehend),
                         (klasse, gruppe, voruebergehend))
        text = json.dumps(exc.diagnose)
        for g in GEHEIM + ("reconnecting", "draining", "busy"):
            self.assertNotIn(g, text)                              # keine Werte, IDs oder Rohtext
        return exc

    def test_room_status_unbekannter_state_und_status(self):
        self.pruefe(dict(messages=[dict(type="room.status", data=dict(state="reconnecting"))]),
                    "status_state_unbekannt", "status", False)
        exc = self.pruefe(dict(messages=[dict(type="room.status", data=dict(state="connected", status=2))]),
                          "status_code_unbekannt", "status", False)
        self.assertEqual((exc.diagnose["feld"], exc.diagnose["werttyp"], exc.diagnose["laenge"]), ("status", "zahl", 1))

    def test_worker_und_heartbeat_unbekannter_zustand(self):
        for typ in ("workerInfo", "heartbeat"):
            for wert in ("draining", "busy"):
                self.pruefe(dict(type=typ, data=dict(schemaVersion="v3", state=wert)), "wartung_state", typ, False)

    def test_fehlertypen(self):
        for typ in ("error", "room.error", "decodeError"):
            self.pruefe(dict(messages=[dict(type=typ, data=dict(detail="x"))]), "fehlertyp", "fehlertyp", False)
        # auch mit Servertext bleibt ein Fehlertyp ohne belegte Ursache Halt (nicht eindeutig)
        exc = fehler(dict(messages=[dict(type="error", data=dict(message="Internal Server Error"))]))
        self.assertFalse(exc.voruebergehend)

    def test_5xx_und_servertext_voruebergehend(self):
        for code in (500, "503"):
            exc = self.pruefe(dict(messages=[dict(type="room.status", data=dict(state="connected", status=code))]),
                              "feld_5xx", "status", True)
            self.assertEqual(exc.diagnose["ebene"], 1)
        self.pruefe(dict(type="heartbeat", data=dict(schemaVersion="v3", status=502)), "feld_5xx", "heartbeat", True)
        self.pruefe(dict(messages=[dict(type="room.status", data=dict(state="connected",
                                                                      message="internal server error"))]),
                    "text_serverfehler", "status", True)

    def test_gemischt_nicht_voruebergehend(self):
        exc = fehler(dict(messages=[dict(type="room.status", data=dict(state="connected", status=503)),
                                    dict(type="room.status", data=dict(state="reconnecting"))]))
        self.assertEqual(exc.diagnose["klasse"], "feld_5xx")       # erste Regel
        self.assertFalse(exc.voruebergehend)                       # aber nicht nur interne Klassen

    def test_nutzdaten_im_rahmen(self):
        exc = fehler(dict(messages=[msg(), dict(type="room.status", data=dict(state="connected", status=503))]))
        self.assertTrue(exc.diagnose["nutzdaten"])
        exc = fehler(dict(messages=[dict(type="room.status", data=dict(state="connected", status=503))]))
        self.assertFalse(exc.diagnose["nutzdaten"])

    def test_sperrcodes_bleiben_ablehnung(self):
        for code in (401, 403, 429):
            for frame in (dict(messages=[dict(type="room.status", data=dict(state="connected", status=code))]),
                          dict(type="heartbeat", data=dict(schemaVersion="v3", status=code))):
                exc = fehler(frame)
                self.assertEqual(str(exc), "ablehnungshinweis", frame)
                self.assertNotIsInstance(exc, e.EulerAnbieterFehler)

    def test_unbekannt_nie_erfolg(self):
        for frame in (dict(messages=[dict(type="room.status", data=dict(state="live"))]),
                      dict(type="workerInfo", data=dict(schemaVersion="v3", status="idle"))):
            self.assertIsNotNone(fehler(frame))


class Einzellauf(unittest.TestCase):
    def test_einzelraum_nur_bei_voruebergehend(self):
        basis = dict(zustand="euler_ungeprueft", grund="anbieter_fehler")
        self.assertTrue(e.einzelraum_fehler(dict(basis, raumbeleg=True, voruebergehend=True)))
        self.assertTrue(e.einzelraum_fehler(dict(basis, raumbeleg=False, voruebergehend=True)))
        self.assertTrue(e.einzelraum_fehler(dict(basis, grund="invalid_status", raumbeleg=False, voruebergehend=True)))
        for grund in ("kontingent", "queue_failed", "freigabe_ungueltig"):
            self.assertFalse(e.einzelraum_fehler(dict(basis, grund=grund, raumbeleg=False, voruebergehend=True)))
        for erg in (dict(basis, raumbeleg=True), dict(basis, raumbeleg=True, voruebergehend="ja"),
                    dict(basis, raumbeleg=True, voruebergehend=True, ende="normal_1000"),
                    dict(basis, grund="ablehnungshinweis", raumbeleg=False, voruebergehend=True),
                    e.EulerAnbieterFehler({"klassen": {"feld_5xx"}, "klasse": "feld_5xx"})):
            self.assertFalse(e.einzelraum_fehler(erg), erg)

    def test_versuchsbuch_kein_halt_nur_bei_voruebergehend(self):
        with tempfile.TemporaryDirectory() as tmp:
            buch = e.VersuchsBuch(Path(tmp) / "versuche.json")
            buch.anlegen()
            buch.nach_ergebnis(dict(zustand="euler_ungeprueft", grund="anbieter_fehler", raumbeleg=True,
                                    voruebergehend=True))
            self.assertFalse(buch.halt.exists())
            buch.nach_ergebnis(e.EulerAnbieterFehler({"klassen": {"wartung_state"}, "klasse": "wartung_state"}))
            self.assertTrue(buch.halt.exists())


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
class Verbindung(unittest.TestCase):
    def einmal(self, connect, frames, tmp):
        ws = MagicMock()
        ws.recv.side_effect = [json.dumps(f) for f in frames] + [T0637.Geschlossen(1000)]
        connect.return_value.__enter__.return_value = ws
        e.VersuchsBuch(Path(tmp) / "versuche.json").anlegen()
        room = context()
        out = e.euler_einmal(room, "test", "dummy", control_dir=tmp, approved=lambda *_: True,
                             watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
        return out, room

    def test_5xx_nach_belegen_ohne_dauerhalt_mit_diagnose(self, clock, connect):
        with tempfile.TemporaryDirectory() as tmp:
            out, room = self.einmal(connect, [dict(messages=[msg()]),
                                              dict(messages=[dict(type="room.status",
                                                                  data=dict(state="connected", status=503))])], tmp)
            self.assertEqual((out["zustand"], out["grund"], out["raumbeleg"]),
                             ("euler_ungeprueft", "anbieter_fehler", True))
            self.assertFalse((Path(tmp) / "GESPERRT.txt").exists())
            self.assertFalse((Path(tmp) / "versuche.json.halt").exists())
            buch = json.loads((Path(tmp) / "versuche.json").read_text())
            self.assertEqual(len(buch["rooms"]), 1)                # Versuch bleibt gebucht, kein zweiter
            stat = room.lesestatistik
            self.assertEqual((stat["status_klasse"], stat["status_gruppe"], stat["status_voruebergehend"]),
                             ("feld_5xx", "status", True))

    def test_unbekannter_zustand_beendet_nur_den_versuch(self, clock, connect):
        # Regel der Bauleitung 26.12.: unklarer Ausgang ohne Ablehnung -> kein Dauerhalt, Raum bleibt gebucht
        with tempfile.TemporaryDirectory() as tmp:
            out, room = self.einmal(connect, [dict(messages=[msg()]),
                                              dict(messages=[dict(type="room.status",
                                                                  data=dict(state="reconnecting"))])], tmp)
            self.assertEqual((out["zustand"], out["grund"], out["voruebergehend"]),
                             ("euler_ungeprueft", "anbieter_fehler", True))
            self.assertFalse((Path(tmp) / "GESPERRT.txt").exists())
            self.assertFalse((Path(tmp) / "versuche.json.halt").exists())
            self.assertEqual(len(json.loads((Path(tmp) / "versuche.json").read_text())["rooms"]), 1)
            self.assertEqual(room.lesestatistik["status_klasse"], "status_state_unbekannt")
            self.assertFalse(room.lesestatistik["status_voruebergehend"])   # Diagnose: nicht eindeutig intern

    def test_unlesbarer_rahmen_beendet_nur_den_versuch(self, clock, connect):
        with tempfile.TemporaryDirectory() as tmp:
            ws = MagicMock()
            ws.recv.side_effect = ["kein json", T0637.Geschlossen(1000)]
            connect.return_value.__enter__.return_value = ws
            e.VersuchsBuch(Path(tmp) / "versuche.json").anlegen()
            out = e.euler_einmal(context(), "test", "dummy", control_dir=tmp, approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
            self.assertEqual((out["grund"], out.get("voruebergehend")), ("invalid_status", True))
            self.assertFalse((Path(tmp) / "GESPERRT.txt").exists())

    def test_schliesscode_ablehnung_haelt(self, clock, connect):
        with tempfile.TemporaryDirectory() as tmp:
            ws = MagicMock()
            ws.recv.side_effect = [json.dumps(dict(messages=[msg()])), T0637.Geschlossen(4403)]
            connect.return_value.__enter__.return_value = ws
            e.VersuchsBuch(Path(tmp) / "versuche.json").anlegen()
            out = e.euler_einmal(context(), "test", "dummy", control_dir=tmp, approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
            self.assertNotIn("voruebergehend", out)
            self.assertTrue((Path(tmp) / "GESPERRT.txt").exists())

    def test_sonstiger_schliesscode_unklar_ohne_dauerhalt(self, clock, connect):
        # TEXTREGEL-B: nur 4401/4403/4429 als Schliesscode halten; 4006 ist unklar (kein GESPERRT.txt)
        with tempfile.TemporaryDirectory() as tmp:
            ws = MagicMock()
            ws.recv.side_effect = [json.dumps(dict(messages=[msg()])), T0637.Geschlossen(4006)]
            connect.return_value.__enter__.return_value = ws
            e.VersuchsBuch(Path(tmp) / "versuche.json").anlegen()
            out = e.euler_einmal(context(), "test", "dummy", control_dir=tmp, approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
            self.assertNotEqual(out.get("grund"), "ablehnungshinweis")
            self.assertFalse((Path(tmp) / "GESPERRT.txt").exists())

    def test_sperrcode_dauerhalt(self, clock, connect):
        with tempfile.TemporaryDirectory() as tmp:
            out, _ = self.einmal(connect, [dict(messages=[dict(type="room.status",
                                                               data=dict(state="connected", status=403))])], tmp)
            self.assertEqual(out["grund"], "ablehnungshinweis")
            self.assertTrue((Path(tmp) / "GESPERRT.txt").exists())


class FakeAnbieter(TA.FakeZE):
    anbieter_voruebergehend = staticmethod(e.anbieter_voruebergehend)

    def euler_einmal(self, room, handle, api_key, *, control_dir, approved, watchlist, kontingent, frist_s, enqueue):
        self.aufrufe += 1
        room.convert(TA.T.sample(), TA.T.LIST, TA.T.NOW, enqueue=enqueue)    # Pakete vor dem Fehler abgelegt
        erg = dict(zustand="euler_ungeprueft", grund="anbieter_fehler", raumbeleg=True)
        if self.modus == "intern":
            erg["voruebergehend"] = True
        return erg


class Versandpfad(unittest.TestCase):
    """Nur der vorhandene Versandpfad, kein neuer Raumzugriff. Nur die Hilfen aus TA.Aufrufer (ohne dessen Tests)."""
    setUp = TA.Aufrufer.setUp
    tearDown = TA.Aufrufer.tearDown
    zuteilen = TA.Aufrufer.zuteilen
    lauf = TA.Aufrufer.lauf

    def test_voruebergehend_versendet_ohne_halt(self):
        self.zuteilen([TA.raum(), TA.raum("FR", "9007199254740993124")])
        srv, ze = TA.Server(), FakeAnbieter("intern")
        erg = self.lauf(ze, senden=srv, max_raeume=2)
        self.assertEqual(ze.aufrufe, 1)                            # nur dieser Lauf endet, kein Folgeraum
        self.assertEqual(erg["versand"]["bestaetigt"], 1)
        self.assertFalse(erg["halt"])
        self.assertFalse((self.halt_ordner / A.HALT_DATEI).exists())
        self.assertIn("anbieter_fehler", self.alarme)

    def test_nicht_voruebergehend_haelt_ohne_versand(self):
        self.zuteilen([TA.raum()])
        srv = TA.Server()
        erg = self.lauf(FakeAnbieter("fest"), senden=srv)
        self.assertTrue(erg["halt"])
        self.assertIsNone(erg["versand"])
        self.assertEqual(srv.ev, set())

    def test_sendesperre_kein_versand(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        (self.kontroll / A.SENDESPERRE).write_text("http_429")
        srv = TA.Server()
        erg = self.lauf(FakeAnbieter("intern"), senden=srv)
        self.assertIsNone(erg.get("versand"))
        self.assertEqual(srv.ev, set())

    def test_unvollstaendige_pruefung_kein_versand(self):
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        (self.kontroll / A.REPARATUR).write_text("alt 1\n")
        srv = TA.Server()
        erg = self.lauf(FakeAnbieter("intern"), senden=srv)
        self.assertIsNone(erg.get("versand"))
        self.assertEqual(srv.ev, set())

    def test_ungeklaerter_versand_ohne_globale_sperre(self):
        # out56 Punkt 3: liegengebliebener Marker + Vorbehalt (Absturz vor jedem Quittungseintrag, also nichts
        # gesendet) -> Meldung, Archiv, der Lauf geht weiter und versendet regulaer
        self.zuteilen([TA.raum()])
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        (self.halt_ordner / A.VORBEHALT_DATEI).write_text("lauf")
        (self.kontroll / A.VERSANDMARKER).write_text("versand\n")
        srv, ze = TA.Server(), TA.FakeZE()
        erg = self.lauf(ze, senden=srv)
        self.assertEqual((erg["zustand"], ze.aufrufe, erg["versand"]["bestaetigt"]), ("gelaufen", 1, 1))
        self.assertEqual(self.alarme[0], "versand_ungeklaert")
        self.assertFalse((self.kontroll / A.VERSANDMARKER).exists())


class Lesezeit(unittest.TestCase):
    def test_nur_feste_listen_werden_gespeichert(self):
        with tempfile.TemporaryDirectory() as basis:
            tmp = Path(basis) / "zoe_euler"
            tmp.mkdir()
            A.einrichten(tmp, Path(basis) / "zoe_euler_halt", tmp / "spool")
            sperre = A.Laufsperre(Path(tmp))
            self.assertTrue(sperre.nehmen())
            try:
                messung = dict(start_utc_ms=NOW, lesen_ms=1, erstbeleg_ms=None, letzter_beleg_ms=None, belege=0,
                               mitglied=0, geschenk=0, status_klasse="feld_5xx", status_gruppe="status",
                               status_feld="status", status_ebene=1, status_werttyp="zahl", status_laenge=3,
                               status_nutzdaten=False, status_voruebergehend=True)
                self.assertTrue(A.lesezeit_festhalten(Path(tmp), "DE", messung, sperre=sperre))
                self.assertTrue(A.lesezeit_festhalten(Path(tmp), "FR", dict(messung, status_klasse="frei",
                                                                           status_feld=GEHEIM[0]), sperre=sperre))
            finally:
                sperre.freigeben()
            daten = json.loads((Path(tmp) / "lesezeit.json").read_text())
            self.assertEqual(daten[0]["status_klasse"], "feld_5xx")
            self.assertEqual(daten[0]["status_laenge"], 3)
            self.assertNotIn("status_klasse", daten[1])
            self.assertNotIn(GEHEIM[0], json.dumps(daten))


class ZweitesBuendel(TA.FakeZE):
    def euler_einmal(self, room, handle, api_key, *, control_dir, approved, watchlist, kontingent, frist_s, enqueue):
        self.aufrufe += 1
        room.convert(dict(messages=[TA.T.msg(11), TA.T.msg(12)]), TA.T.LIST, TA.T.NOW,
                     enqueue=enqueue)
        return {"zustand": "verbunden", "grund": None, "raumbeleg": True}


class RestVersand(unittest.TestCase):
    """VERSANDREST-0450: leere/verbrauchte Zuteilung, offene Altbestaende ueber den vorhandenen Versandpfad."""
    setUp = TA.Aufrufer.setUp
    tearDown = TA.Aufrufer.tearDown
    zuteilen = TA.Aufrufer.zuteilen

    def direkt(self, ze, *, senden, freigabe=True, pause=False, nur_versand=False, aufrufe=None):
        A.einrichten(self.kontroll, self.halt_ordner, self.spool.ordner)
        zaehler = aufrufe if aufrufe is not None else {}

        def watch():
            zaehler["watch"] = zaehler.get("watch", 0) + 1
            return TA.T.LIST

        def kontingent(*_):
            zaehler["kontingent"] = zaehler.get("kontingent", 0) + 1
            return True
        return A.lauf(aktiv=True, ze=ze, spool=self.spool, kontroll_ordner=self.kontroll, halt_ordner=self.halt_ordner,
                      zuteilung_pfad=self.zut, senden=senden, health_senden=self.health.append,
                      api_key_fn=lambda: TA.GEHEIM, approved=lambda *_: True, watchlist=watch, kontingent=kontingent,
                      pause_fn=lambda: pause, versand_freigabe=lambda: freigabe, alarm_fn=self.alarme.append,
                      jetzt_ms_fn=lambda: TA.T.NOW, nur_versand=nur_versand)

    def altbestand(self):
        """Ein vollstaendig abgelegtes Buendel aus einem frueheren Lauf ohne Versandfreigabe."""
        self.zuteilen([TA.raum()])
        erg = self.direkt(TA.FakeZE(), senden=TA.Server(), freigabe=False)
        self.assertIsNone(erg["versand"])
        self.assertEqual(len(list(self.spool.offen.glob("*.json"))), 1)
        self.zuteilen([])                                       # jetzt leere Zuteilung
        self.health.clear()

    def test_altbestand_geht_raus_ohne_raumzugriff(self):
        self.altbestand()
        srv, ze, zaehler = TA.Server(), TA.FakeZE(), {}
        erg = self.direkt(ze, senden=srv, nur_versand=True, aufrufe=zaehler)
        self.assertEqual((erg["zustand"], erg["raeume"], erg["versand"]["bestaetigt"]), ("nur_versand", 0, 1))
        self.assertEqual((ze.aufrufe, zaehler), (0, {}))       # kein Raum, keine Watchlist, keine Kontingentbuchung
        self.assertEqual(self.health, [])                       # kein Health, kein kuenstliches ok
        self.assertEqual(list(self.spool.offen.glob("*.json")), [])

    def test_sperren_bleiben(self):
        for fall in ("sendesperre", "quarantaene", "reparatur", "pause", "ungeklaert"):
            with self.subTest(fall=fall):
                self.setUp()
                self.altbestand()
                pause = fall == "pause"
                if fall == "sendesperre":
                    (self.kontroll / A.SENDESPERRE).write_text("http_429")
                elif fall == "quarantaene":
                    self.spool.quar.mkdir(exist_ok=True)
                    (self.spool.quar / ("0" * 20 + "_" + "f" * 32 + ".json")).write_text("{}", encoding="ascii")
                elif fall == "reparatur":
                    (self.kontroll / A.REPARATUR).write_text("alt 1\n")
                elif fall == "ungeklaert":
                    # out56 Punkt 3: Absturz NACH dem Quittungseintrag -> genau dieses Buendel bleibt gesichert
                    (self.halt_ordner / A.VORBEHALT_DATEI).write_text("lauf")
                    (self.kontroll / A.VERSANDMARKER).write_text("versand\n")
                    pfad = next(iter(self.spool.offen.glob("*.json")))
                    b = self.spool._lesen(pfad)
                    self.spool.quittung_schreiben(pfad, {"id": b["id"], "ergebnisse": {}, "versuche": 1,
                                                         "unterwegs": 0, "gift": 0})
                srv = TA.Server()
                erg = self.direkt(TA.FakeZE(), senden=srv, nur_versand=True, pause=pause)
                if fall == "ungeklaert":
                    self.assertEqual(erg["versand"]["ungeklaert"], 1, erg)
                else:
                    self.assertIsNone(erg.get("versand"), erg)
                self.assertEqual(srv.ev | srv.mt, set())
                self.tearDown()

    def test_grenze_reste_im_naechsten_lauf_ohne_kuenstliches_ok(self):
        self.altbestand()
        self.zuteilen([TA.raum()])
        self.direkt(ZweitesBuendel(), senden=TA.Server(), freigabe=False)   # zweites Buendel, andere Ereignisse
        self.zuteilen([])
        self.assertEqual(len(list(self.spool.offen.glob("*.json"))), 2)
        echt = TA.S.sende_offene
        with patch.object(TA.S, "sende_offene", lambda spool, senden, **kw: echt(spool, senden, max_buendel=1, **kw)):
            srv = TA.Server()
            erg = self.direkt(TA.FakeZE(), senden=srv, nur_versand=True)
            self.assertEqual(erg["versand"]["bestaetigt"], 1)
            self.assertEqual(len(list(self.spool.offen.glob("*.json"))), 1)   # Rest bleibt offen
            self.assertEqual(self.health, [])
            erg = self.direkt(TA.FakeZE(), senden=srv, nur_versand=True)
            v = erg["versand"]
            self.assertEqual((v["bestaetigt"] + v["wiederholt"], v["offen"], v["fehler"]), (1, 0, None), v)   # baut ab
        self.assertEqual(list(self.spool.offen.glob("*.json")), [])
        self.assertEqual(self.health, [])



class Umdeutung(unittest.TestCase):
    def test_5xx_nur_in_statusfeldern(self):
        exc = fehler(dict(type="heartbeat", data="500"))            # heartbeat-data ist kein Status
        self.assertEqual(exc.diagnose["klasse"], "wartung_data")
        self.assertFalse(exc.voruebergehend)
        exc = fehler(dict(type="workerInfo", data=dict(schemaVersion="v3", stats=dict(note="internal error"))))
        self.assertFalse(exc is not None and exc.voruebergehend)    # freies Feld: nie eindeutig intern


class Out48(unittest.TestCase):
    """Codex out48: Restversand ohne unvollstaendige Pruefung und ohne ungeklaerten Teil; echter euler_einmal-Weg."""
    setUp = TA.Aufrufer.setUp
    tearDown = TA.Aufrufer.tearDown
    zuteilen = TA.Aufrufer.zuteilen
    direkt = RestVersand.direkt

    def test_unvollstaendige_pruefung_wird_nicht_gesendet(self):
        self.zuteilen([TA.raum()])
        self.direkt(TA.FakeZE(watch=False), senden=TA.Server(), freigabe=False)   # watch_complete False
        self.zuteilen([])
        self.assertEqual(len(list(self.spool.offen.glob("*.json"))), 1)
        srv = TA.Server()
        erg = self.direkt(TA.FakeZE(), senden=srv, nur_versand=True)
        self.assertEqual(srv.ev | srv.mt, set())                    # kein Netzaufruf fuer dieses Buendel
        self.assertEqual((erg["versand"]["zurueckgehalten"], erg["versand"]["bestaetigt"]), (1, 0))
        self.assertEqual(len(list(self.spool.offen.glob("*.json"))), 1)

    def test_ungeklaerter_teil_sperrt_restversand(self):
        self.zuteilen([TA.raum()])
        self.direkt(TA.FakeZE(), senden=TA.Server(), freigabe=False)
        self.zuteilen([])
        pfad = next(iter(self.spool.offen.glob("*.json")))
        b = self.spool._lesen(pfad)
        self.spool.quittung_schreiben(pfad, {"id": b["id"], "ergebnisse": {}, "versuche": 1, "unterwegs": 0, "gift": 0})
        roh = pfad.with_suffix(".quittung").read_bytes()
        srv = TA.Server()
        erg = self.direkt(TA.FakeZE(), senden=srv, nur_versand=True)
        # out51 P2 (Bauleitung 26.12.): keine globale Sperre mehr, die Regel gilt je Buendel direkt im Sender: der Lauf
        # endet als "nur_versand", das ungeklaerte Buendel wird nicht gesendet und bleibt mit Quittung liegen
        self.assertEqual(erg["zustand"], "nur_versand")
        self.assertEqual((erg["versand"]["ungeklaert"], erg["versand"]["offen"], erg["versand"]["bestaetigt"]),
                         (1, 1, 0))
        self.assertEqual(srv.ev | srv.mt, set())
        self.assertIn("versand_ungeklaert", self.alarme)
        self.assertEqual(list(self.spool.offen.glob("*.json")), [pfad])
        self.assertEqual(pfad.with_suffix(".quittung").read_bytes(), roh)

    def test_regulaerer_versand_unveraendert(self):
        # out51 P2 (Bauleitung 26.12.): die Regel gilt in JEDEM Versandpfad; auch der regulaere Versand haelt ein
        # Buendel mit watch_complete False zurueck (frueher: gesendet, Auswertung danach, kein 'zurueckgehalten')
        self.zuteilen([TA.raum()])
        srv = TA.Server()
        erg = self.direkt(TA.FakeZE(watch=False), senden=srv)
        self.assertEqual((erg["versand"]["zurueckgehalten"], erg["versand"]["offen"], erg["versand"]["bestaetigt"]),
                         (1, 1, 0))
        self.assertEqual(srv.ev | srv.mt, set())
        self.assertIn("versand_zurueckgehalten", self.alarme)
        self.assertEqual(len(list(self.spool.offen.glob("*.json"))), 1)


class Out51Sender(unittest.TestCase):
    """out51 P2 (Bauleitung 26.12.): Regel je Buendel direkt gegen euler_spool.sende_offene, Spool im Temp-Ordner."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.ordner = Path(self.tmp.name) / "spool"
        self.sp = S.Spool(self.ordner, min_frei=0)

    def tearDown(self):
        self.tmp.cleanup()

    def ablegen(self, t, meta=None):
        # Buendel ablegen und seine Datei zurueckgeben (Name enthaelt die Buendel-ID)
        self.assertIs(self.sp.enqueue(t, meta=meta), True)
        p, = (self.ordner / "offen").glob(f"*_{S._hash(list(t))}.json")
        return p

    def ungeklaert_machen(self, p):
        # Quittung wie nach einem Absturz: Teil 0 "unterwegs", kein Ergebnis
        q = S.leere_quittung(self.sp._lesen(p)["id"])
        q.update(versuche=1, unterwegs=0)
        self.sp.quittung_schreiben(p, q)
        return p.with_suffix(".quittung").read_bytes()

    def quar_leer(self):
        quar = self.ordner / "quarantaene"
        self.assertEqual(list(quar.iterdir()) if quar.exists() else [], [])

    # (a) ungeklaertes Buendel bleibt liegen, das andere wird bestaetigt
    def test_a_ungeklaertes_bleibt_anderes_bestaetigt(self):
        pa = self.ablegen(teile(start=0), meta={"watch_complete": True})
        pb = self.ablegen(teile(start=50), meta={"watch_complete": True})
        roh_a, quitt_a = pa.read_bytes(), self.ungeklaert_machen(pa)
        srv = FakeServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertEqual((erg["bestaetigt"], erg["ungeklaert"], erg["offen"], erg["zurueckgehalten"]), (1, 1, 1, 0))
        self.assertFalse(S.import_ok(erg))
        self.assertEqual((srv.ev, srv.aufrufe), ({("DE", "e50"), ("DE", "e51")}, 2))   # nur Buendel B
        self.assertFalse(pb.exists())
        self.assertEqual((pa.read_bytes(), pa.with_suffix(".quittung").read_bytes()), (roh_a, quitt_a))
        self.quar_leer()

    # (b) Dublettenschutz: Zeitablauf beim ersten Teil -> derselbe Teil geht im zweiten Lauf nicht erneut raus
    def test_b_zeitablauf_kein_zweiter_versand(self):
        self.ablegen(teile(), meta={"watch_complete": True})
        gesehen = []
        srv = FakeServer()

        def senden(teil):
            gesehen.append(json.dumps(teil, sort_keys=True))
            if len(gesehen) == 1:
                raise TimeoutError("zeitablauf")           # Netz-Ausnahme: Server hat ihn evtl. angenommen
            return srv(teil)
        erg1 = S.sende_offene(self.sp, senden)
        self.assertEqual((erg1["fehlgeschlagen"], erg1["fehler"], erg1["bestaetigt"]), (1, "netz", 0))
        erg2 = S.sende_offene(self.sp, senden)
        self.assertEqual((erg2["ungeklaert"], erg2["offen"], erg2["bestaetigt"], erg2["fehlgeschlagen"]), (1, 1, 0, 0))
        self.assertEqual(len(gesehen), 1)                   # Server sah den Teil genau einmal
        self.assertIn('"events"', gesehen[0])
        self.assertFalse(S.import_ok(erg2))

    # (c) Quittungsabgleich: Buendel und Quittung liegen nach beiden Laeufen unveraendert vor, nichts in Quarantaene
    def test_c_buendel_und_quittung_bleiben_fuer_abgleich(self):
        p = self.ablegen(teile(), meta={"watch_complete": True})
        roh = p.read_bytes()

        def senden(teil):
            raise ConnectionError("netz")
        S.sende_offene(self.sp, senden)
        quitt1 = p.with_suffix(".quittung").read_bytes()
        q = json.loads(quitt1)
        self.assertEqual((q["unterwegs"], q["ergebnisse"]), (0, {}))
        erg2 = S.sende_offene(self.sp, lambda t: self.fail("kein erneuter Versand"))
        self.assertEqual((erg2["ungeklaert"], erg2["offen"], erg2["quarantaene"]), (1, 1, 0))
        self.assertEqual((p.read_bytes(), p.with_suffix(".quittung").read_bytes()), (roh, quitt1))
        self.assertIsNone(self.sp.status(S._hash(list(teile()))))   # nicht erledigt, nicht in Quarantaene
        self.quar_leer()

    # (d) Altbestand ohne watch_complete: mit ungeklaertem Teil nicht wiederholt, ohne ungeklaerten Teil gesendet
    def test_d_altbestand_ohne_watch_feld(self):
        pa = self.ablegen(teile(start=0))
        pb = self.ablegen(teile(start=50))
        self.assertNotIn("watch_complete", self.sp._lesen(pa)["meta"])
        quitt_a = self.ungeklaert_machen(pa)
        srv = FakeServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertEqual((erg["ungeklaert"], erg["bestaetigt"], erg["zurueckgehalten"], erg["offen"]), (1, 1, 0, 1))
        self.assertEqual(erg["watch_unvollstaendig"], 1)    # B: Altbestand ohne Feld, Auswertung wie bisher
        self.assertEqual((srv.ev, srv.aufrufe), ({("DE", "e50"), ("DE", "e51")}, 2))
        self.assertFalse(pb.exists())
        self.assertEqual(pa.with_suffix(".quittung").read_bytes(), quitt_a)
        self.assertFalse(S.import_ok(erg))
        self.quar_leer()

    # (e) watch_complete False wird zurueckgehalten, das vollstaendige Buendel daneben gesendet
    def test_e_unvollstaendig_zurueckgehalten_vollstaendig_gesendet(self):
        pa = self.ablegen(teile(start=0), meta={"watch_complete": False})
        pb = self.ablegen(teile(start=50), meta={"watch_complete": True})
        roh_a = pa.read_bytes()
        srv = FakeServer()
        erg = S.sende_offene(self.sp, srv)
        self.assertEqual((erg["zurueckgehalten"], erg["bestaetigt"], erg["ungeklaert"], erg["offen"]), (1, 1, 0, 1))
        self.assertEqual(erg["watch_unvollstaendig"], 0)
        self.assertEqual((srv.ev, srv.aufrufe), ({("DE", "e50"), ("DE", "e51")}, 2))
        self.assertFalse(pb.exists())
        self.assertEqual(pa.read_bytes(), roh_a)
        self.assertFalse(pa.with_suffix(".quittung").exists())   # nie versucht
        self.assertFalse(S.import_ok(erg))
        self.quar_leer()


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
class EchterWeg(unittest.TestCase):
    """out48 Punkt 3: voruebergehend kommt ueber den echten euler_einmal-Weg im Aufrufer an (kein Fake-Merkmal)."""
    setUp = TA.Aufrufer.setUp
    tearDown = TA.Aufrufer.tearDown
    zuteilen = TA.Aufrufer.zuteilen
    direkt = RestVersand.direkt

    def frames(self, connect, status):
        ws = MagicMock()
        ws.recv.side_effect = [json.dumps(dict(messages=[msg()])),
                               json.dumps(dict(messages=[dict(type="room.status", data=dict(state="connected",
                                                                                            status=status))]))
                               ] + [T0637.Geschlossen(1000)]
        connect.return_value.__enter__.return_value = ws

    def test_rueckgabe_traegt_voruebergehend(self, clock, connect):
        self.frames(connect, 503)
        with tempfile.TemporaryDirectory() as tmp:
            e.VersuchsBuch(Path(tmp) / "versuche.json").anlegen()
            out = e.euler_einmal(context(), "test", "dummy", control_dir=tmp, approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
        self.assertIs(out.get("voruebergehend"), True)
        self.assertTrue(e.anbieter_voruebergehend(out))

    def test_aufrufer_mit_echtem_adapter_ohne_dauerhalt(self, clock, connect):
        for status, halt in ((503, False), ("reconnecting", False), (403, True)):
            with self.subTest(status=status):
                self.setUp()
                ws = MagicMock()
                daten = (dict(state="connected", status=status) if type(status) is int else dict(state=status))
                ws.recv.side_effect = [json.dumps(dict(messages=[msg()])),
                                       json.dumps(dict(messages=[dict(type="room.status", data=daten)]))
                                       ] + [T0637.Geschlossen(1000)]
                connect.return_value.__enter__.return_value = ws
                self.zuteilen([TA.raum()])
                e.VersuchsBuch(self.kontroll / "versuche.json").anlegen()   # Ersteinrichtung wie im Betrieb
                erg = self.direkt(e, senden=TA.Server())
                self.assertEqual(erg["halt"], halt, erg)
                self.assertEqual((self.halt_ordner / A.HALT_DATEI).exists(), halt)
                self.assertEqual((self.kontroll / "GESPERRT.txt").exists(), halt)
                self.tearDown()


class Out51(unittest.TestCase):
    """Codex out51 Punkte 1 und 3: Ablehnung vor voruebergehend, Raum marktuebergreifend nur einmal."""
    def test_ablehnung_in_listen_und_statuslisten(self):
        for frame in (dict(messages=[dict(type="error", data=["captcha"])]),
                      dict(status=[403], messages=[msg()]),
                      dict(messages=[dict(type="room.error", data=dict(detail=[dict(reason="rate limit exceeded")]))]),
                      dict(messages=[dict(type="tiktok.disconnect", data=dict(reason=["Unauthorized"]))])):
            exc = fehler(frame)
            self.assertEqual(str(exc), "ablehnungshinweis", frame)

    def test_raumtexte_bleiben_keine_ablehnung(self):
        self.assertIsNone(fehler(dict(messages=[msg(kind="Chat", comment="captcha 403 banned"),
                                                dict(type="roomInfo", data=dict(title="blocked"))])))

    def test_io_fehler_nur_mit_satzliste_ist_ablehnung(self):
        # TEXTREGEL-B: nur die feste Satzliste; das fruehere Zugangsmuster (Wortnaehe) ist entfernt
        for text in ("invalid credentials", "Unauthorized client", "invalid api key", "token expired"):
            self.assertTrue(e._ablehnung_in_kette(OSError(text)), text)
        for text in ("auth expired", "bad token", "api key revoked", "connection reset by peer"):
            self.assertFalse(e._ablehnung_in_kette(OSError(text)), text)

    def test_raum_nie_ueber_maerkte_doppelt(self):
        with tempfile.TemporaryDirectory() as tmp:
            buch = e.VersuchsBuch(Path(tmp) / "versuche.json")
            buch.anlegen()
            self.assertTrue(buch.reserve_once({"market": "DE", "room_id": "7000000000000000001"}, "x"))
            self.assertFalse(buch.reserve_once({"market": "FR", "room_id": "7000000000000000001"}, "x"))
            self.assertTrue(buch.reserve_once({"market": "FR", "room_id": "7000000000000000002"}, "x"))


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=NOW * 1000000)
class Out51EchterWeg(unittest.TestCase):
    def einmal(self, connect, side_effect):
        ws = MagicMock()
        ws.recv.side_effect = side_effect
        connect.return_value.__enter__.return_value = ws
        with tempfile.TemporaryDirectory() as tmp:
            e.VersuchsBuch(Path(tmp) / "versuche.json").anlegen()
            out = e.euler_einmal(context(), "test", "dummy", control_dir=tmp, approved=lambda *_: True,
                                 watchlist=lambda: LIST, kontingent=lambda: True, enqueue=lambda _: True)
            return out, (Path(tmp) / "GESPERRT.txt").exists()

    def test_ablehnungen_halten_ueber_den_echten_weg(self, clock, connect):
        for seite in ([json.dumps(dict(messages=[dict(type="error", data=["captcha"])]))],
                      [json.dumps(dict(status=[403], messages=[msg()]))],
                      [OSError("invalid credentials")]):
            with self.subTest(seite=str(seite)[:40]):
                out, gesperrt = self.einmal(connect, seite)
                self.assertNotIn("voruebergehend", out)
                self.assertTrue(gesperrt)


class Out56(unittest.TestCase):
    """Codex out56: Ablehnung vor Formfehler, Zugangsmuster in Steuerdaten, Grenze ohne Ablehnung, Marker je Buendel."""
    setUp = TA.Aufrufer.setUp
    tearDown = TA.Aufrufer.tearDown
    zuteilen = TA.Aufrufer.zuteilen
    direkt = RestVersand.direkt

    def test_formfehler_verdeckt_keine_ablehnung(self):
        for frame in (dict(messages=[dict(status=[]), dict(status=403)]),
                      dict(status=403, messages=None),
                      dict(messages=[dict(type="room.status", data=dict(state="x", status=[[]])),
                                     dict(type="error", data="captcha")])):
            self.assertEqual(str(fehler(frame)), "ablehnungshinweis", frame)
        self.assertEqual(str(fehler(dict(messages=[dict(status=[])]))), "invalid_status")   # ohne Merkmal

    def test_zugangsmuster_in_steuerdaten(self):
        # TEXTREGEL-B: nur Saetze der festen Liste halten; sonstiger Fehlertext ist unklar
        exc = fehler(dict(messages=[dict(type="room.error", data=dict(reason="invalid credentials"))]))
        self.assertEqual(str(exc), "ablehnungshinweis")
        for text in ("auth expired", "bad token"):
            exc = fehler(dict(messages=[dict(type="room.error", data=dict(reason=text))]))
            self.assertEqual(str(exc), "anbieter_fehler", text)
        # Raumtexte (Nutzdaten) loesen das Zugangsmuster nie aus
        self.assertIsNone(fehler(dict(messages=[msg(kind="Chat", comment="bad token auth")])))

    def test_grenze_ist_unklar_keine_ablehnung(self):
        gross = dict(messages=[dict(type="room.error", data=dict(detail=[0] * 25000))])
        self.assertEqual(str(fehler(gross)), "invalid_status")
        self.assertFalse(e._ablehnung_tief([0] * 25000, bei_grenze=False))

    def test_marker_je_buendel_ueber_den_echten_einstieg(self):
        # altes Buendel mit ungeklaertem Teil + liegengebliebener Marker/Vorbehalt; neuer Lauf mit neuem Buendel
        self.zuteilen([TA.raum()])
        self.direkt(TA.FakeZE(), senden=TA.Server(), freigabe=False)
        alt = next(iter(self.spool.offen.glob("*.json")))
        b = self.spool._lesen(alt)
        self.spool.quittung_schreiben(alt, {"id": b["id"], "ergebnisse": {}, "versuche": 1, "unterwegs": 0, "gift": 0})
        (self.halt_ordner / A.VORBEHALT_DATEI).write_text("lauf")
        (self.kontroll / A.VERSANDMARKER).write_text("versand\n")
        self.zuteilen([TA.raum()])
        srv = TA.Server()
        erg = self.direkt(ZweitesBuendel(), senden=srv)
        self.assertEqual(erg["zustand"], "gelaufen")
        self.assertEqual((erg["versand"]["ungeklaert"], erg["versand"]["bestaetigt"]), (1, 1))
        self.assertTrue(alt.exists())                                # das ungeklaerte bleibt mit Quittung liegen
        self.assertIn("versand_ungeklaert", self.alarme)


class Out57(unittest.TestCase):
    """Codex out57: enge Zugangsregel, gleiche Regel fuer heartbeat/workerInfo, Status vor langen Listen, Archivnamen."""
    def test_normale_texte_kein_halt(self):
        for text in ("token valid", "key accepted", "session started", "auth ok"):
            frame = dict(messages=[dict(type="room.status", data=dict(state="connected", message=text))])
            self.assertIsNone(fehler(frame), text)
        self.assertFalse(e._ablehnung_in_kette(OSError("token valid")))
        self.assertFalse(e._ablehnung_in_kette(OSError("missing api key")))       # TEXTREGEL-B: kein Listensatz
        self.assertTrue(e._ablehnung_in_kette(OSError("invalid api key")))

    def test_heartbeat_und_worker_mit_zugangsregel(self):
        for typ in ("heartbeat", "workerInfo"):
            frame = dict(type=typ, data=dict(schemaVersion="v3", reason="invalid credentials"))
            self.assertEqual(str(fehler(frame)), "ablehnungshinweis", typ)
            for text in ("auth expired", "bad token"):                  # TEXTREGEL-B: unklar, kein Halt
                frame = dict(type=typ, data=dict(schemaVersion="v3", reason=text))
                self.assertEqual(str(fehler(frame)), "anbieter_fehler", (typ, text))
            self.assertIsNone(fehler(dict(type=typ, data=dict(schemaVersion="v3", state="ok", reason="token valid"))))

    def test_lange_liste_verdeckt_keinen_status(self):
        for frame in (dict(messages=[dict(type="room.error", data=dict(detail=[0] * 20001, status=403))]),
                      dict(liste=[0] * 20001, status=403, messages=[msg()]),
                      dict(messages=[dict(type="error", data=dict(a=[[0] * 20001], b=dict(reason="captcha")))])):
            self.assertEqual(str(fehler(frame)), "ablehnungshinweis")

    def test_versandarchiv_eindeutig_nie_ueberschrieben(self):
        with tempfile.TemporaryDirectory() as basis:
            k, h = Path(basis) / "k", Path(basis) / "h"
            k.mkdir()
            h.mkdir()
            for runde in ("eins", "zwei"):
                (k / A.VERSANDMARKER).write_text(runde, encoding="ascii")
                self.assertTrue(A._versandrest_archivieren(k, h))
            inhalte = sorted(x.read_text(encoding="ascii") for x in (k / "archiv_versand").rglob("*") if x.is_file())
            self.assertEqual(inhalte, ["eins", "zwei"])          # beide Belege erhalten, auch in derselben Sekunde


class Out58(unittest.TestCase):
    """Codex out58 Punkte 2 und 3 (die Textpunkte 1 und 4 warten auf die Bauleitung)."""
    def test_grenze_verdeckt_kein_geschwisterobjekt(self):
        for frame in (dict(messages=[dict(type="room.error", data=dict(detail=[0] * 20001, response=dict(status=403)))]),
                      dict(messages=[dict(type="error", data=dict(a=[[0] * 20001], b=dict(c=dict(reason="captcha"))))]),
                      dict(messages=[dict(type="room.status", data=dict(state="connected", x=[0] * 20001,
                                                                         y=[dict(code=429)]))])):
            self.assertEqual(str(fehler(frame)), "ablehnungshinweis", str(frame)[:80])

    def test_heartbeat_formfehler_verdeckt_keinen_zugang(self):
        for typ in ("heartbeat", "workerInfo"):
            meldung = dict(type=typ, data=dict(schemaVersion="v3", reason="token expired", status=True))
            for frame in (meldung, dict(messages=[meldung])):         # als Rahmen und als Meldung im Rahmen
                self.assertEqual(str(fehler(frame)), "ablehnungshinweis", typ)
            meldung = dict(type=typ, data=dict(schemaVersion="v3", reason="auth expired", status=True))
            self.assertNotEqual(str(fehler(meldung)), "ablehnungshinweis", typ)   # TEXTREGEL-B: kein Listensatz

    def test_lange_messreihe_bleibt_unklar(self):
        self.assertEqual(str(fehler(dict(messages=[dict(type="room.error", data=dict(detail=[0] * 25000))]))),
                         "invalid_status")


class Out59(unittest.TestCase):
    """Codex out59: Vorlauf mit Zyklenschutz und Budget; Zahlen nur unter Status-/Codeschluesseln."""
    def test_zyklus_endet_ohne_ablehnung(self):
        x = {}
        x["next"] = x
        x["status"] = "ok"
        self.assertFalse(e._ablehnung_felder(x))
        self.assertFalse(e._ablehnung_tief(x))

    def test_budget_ist_unklar_keine_ablehnung(self):
        breit = {"status": [0] * (e.VORLAUF_BUDGET + 10)}
        with self.assertRaisesRegex(e.EulerUngeprueft, "^invalid_status$"):
            e._ablehnung_felder(breit)
        self.assertFalse(e._ablehnung_felder(breit, bei_grenze=False))

    def test_nutzdaten_id_unter_message_ist_keine_ablehnung(self):
        huelle = dict(type="WebcastChatMessage", message=dict(padding=[0] * 10, payload=dict(id=403)), data={})
        self.assertIsNone(fehler(dict(messages=[huelle])))
        self.assertFalse(e._ablehnung_felder({"message": {"payload": {"id": 403}}}))

    def test_status_und_texte_bleiben_erkannt(self):
        self.assertTrue(e._ablehnung_felder({"x": {"status": 403}}))
        self.assertTrue(e._ablehnung_felder({"status": [200, 429]}))
        self.assertTrue(e._ablehnung_felder({"detail": {"reason": "captcha"}}))
        self.assertFalse(e._ablehnung_felder({"reason": 403}))      # Zahl unter Textschluessel zaehlt nicht


class Out60(unittest.TestCase):
    """Codex out60: Budget zaehlt jedes Element sofort; Besuch je (Objekt, geerbter Schluessel)."""
    def test_geteilte_liste_unter_status_und_reason(self):
        a = [403]
        self.assertTrue(e._ablehnung_felder({"reason": a, "status": a}))
        self.assertTrue(e._ablehnung_felder({"status": a, "reason": a}))

    def test_budget_zaehlt_skalare_und_vormerkungen(self):
        breit = {"status": [0] * (e.VORLAUF_BUDGET + 5)}                    # ausgewertete Skalare (benannt)
        with self.assertRaisesRegex(e.EulerUngeprueft, "^invalid_status$"):
            e._ablehnung_felder(breit)
        viele = [{} for _ in range(e.VORLAUF_BUDGET + 5)]                  # nur Vormerkungen
        with self.assertRaisesRegex(e.EulerUngeprueft, "^invalid_status$"):
            e._ablehnung_felder(viele)
        self.assertFalse(e._ablehnung_felder(viele, bei_grenze=False))


class Out61(unittest.TestCase):
    """Codex out61: Skalare ohne benannten Schluessel werden weder gezaehlt noch vorgemerkt."""
    def test_grosser_gueltiger_frame_laeuft_durch(self):
        huelle = dict(type="WebcastLikeMessage", message=dict(payload=dict(items=list(range(200001)))), data={})
        self.assertIsNone(fehler(dict(messages=[huelle, msg()])))
        self.assertFalse(e._ablehnung_felder({"payload": {"items": [1] * 250000}}))

    def test_viele_objekte_ueber_budget_unklar_nie_ablehnung(self):
        viele = {"liste": [{"x": 1} for _ in range(e.VORLAUF_BUDGET + 5)]}
        with self.assertRaisesRegex(e.EulerUngeprueft, "^invalid_status$"):
            e._ablehnung_felder(viele)
        self.assertFalse(e._ablehnung_felder(viele, bei_grenze=False))

    def test_direkte_faelle_bleiben(self):
        self.assertTrue(e._ablehnung_felder({"items": [0] * 300000, "status": 403}))
        self.assertTrue(e._ablehnung_felder({"a": {"reason": "captcha"}, "b": [1] * 300000}))



SAETZE = ("unauthorized", "Forbidden", "access denied", "captcha", "verification required", "verification needed",
          "verification failed", "invalid credentials", "invalid api key", "invalid token", "token expired",
          "authentication failed", "authentication required", "device blocked", "rate limit exceeded",
          "too many requests", "logout", "verificationNeeded", "TOO_MANY_REQUESTS")
CODES = (401, 403, 429, 4401, 4403, 4429, 4030004, "403", "4030004")
KEIN_HALT = ("session is not expired", "no token required", "missing translation key", "token valid")


class TextregelB(unittest.TestCase):
    """TEXTREGEL-B (Entscheidung 26.12. ueber 00): Dauerhalt nur bei festen Codes in Status-/Codefeldern bzw. als
    Schliesscode und bei der festen Satzliste. Jeder andere Fehlertext ist unklar: kein Halt, aber gemeldet."""

    def halt(self, frame, wert):
        self.assertEqual(str(fehler(frame)), "ablehnungshinweis", (wert, frame))

    def test_jeder_satz_haelt_ueberall(self):
        for s in SAETZE:
            for frame in (dict(messages=[dict(type="room.status", data=dict(state="ended", message=s))]),
                          dict(messages=[dict(type="room.error", data=dict(reason=[s]))]),               # Liste
                          dict(messages=[dict(type="error", data=dict(detail=dict(info=dict(text=s))))]),  # Unterobjekt
                          dict(messages=[dict(type="tiktok.disconnect", data=dict(reason=[dict(message=s)]))]),
                          dict(type="heartbeat", data=dict(schemaVersion="v3", reason=s)),
                          dict(messages=[dict(type="workerInfo", data=dict(schemaVersion="v3", message=s))]),
                          dict(reason=s, messages=[msg()])):                                              # Rahmen
                self.halt(frame, s)
            self.assertTrue(e._ablehnung_in_kette(OSError(s)), s)

    def test_jeder_code_haelt_in_status_und_codefeldern(self):
        for c in CODES:
            for frame in (dict(messages=[dict(type="room.status", data=dict(state="ended", status=c))]),
                          dict(messages=[dict(type="room.error", data=dict(code=[c]))]),                 # Liste
                          dict(messages=[dict(type="error", data=dict(data=dict(statusCode=c)))]),       # Unterobjekt
                          dict(type="heartbeat", data=dict(schemaVersion="v3", status=c)),
                          dict(messages=[dict(type="workerInfo", data=dict(schemaVersion="v3", errorCode=c))]),
                          dict(status=c, messages=[msg()])):                                             # Rahmen
                self.halt(frame, c)

    def test_code_ausserhalb_der_codefelder_ist_unklar(self):
        for frame in (dict(messages=[dict(type="room.status", data=dict(state="ended", message="4403"))]),
                      dict(type="heartbeat", data=dict(data=429))):
            self.assertEqual(str(fehler(frame)), "anbieter_fehler", frame)

    def test_keine_halttexte(self):
        for t in KEIN_HALT:
            for frame in (dict(messages=[dict(type="room.status", data=dict(state="ended", message=t))]),
                          dict(messages=[dict(type="room.error", data=dict(reason=t))]),
                          dict(type="heartbeat", data=dict(schemaVersion="v3", reason=t))):
                self.assertNotEqual(str(fehler(frame)), "ablehnungshinweis", (t, frame))
            self.assertFalse(e._ablehnung_in_kette(OSError(t)), t)

    def test_markiert_abgelaufen_ist_unklar_und_gemeldet(self):
        t = "Your token has been marked as expired."
        for frame in (dict(messages=[dict(type="room.status", data=dict(state="ended", message=t))]),
                      dict(messages=[dict(type="room.status", data=dict(state="connected", reason=t))]),
                      dict(messages=[dict(type="room.error", data=dict(reason=t))]),
                      dict(type="heartbeat", data=dict(schemaVersion="v3", reason=t))):
            exc = fehler(frame)
            self.assertIsInstance(exc, e.EulerAnbieterFehler, frame)                # gemeldet (Alarm)
            self.assertEqual(str(exc), "anbieter_fehler")                           # kein Dauerhalt
        self.assertFalse(e._ablehnung_in_kette(OSError(t)))

    def test_frueheres_zugangsmuster_ist_unklar(self):
        for t in ("auth expired", "bad token", "api key revoked", "authentication error"):
            exc = fehler(dict(messages=[dict(type="room.status", data=dict(state="ended", message=t))]))
            self.assertEqual(str(exc), "anbieter_fehler", t)
            self.assertFalse(e._ablehnung_in_kette(OSError(t)), t)


RISIKO = ("verification is required", "logged out", "CaptchaRequired", "captcha_required", "reCAPTCHA",
          "error 4030004 seen", "userLoggedOut", "Verification pending", "log out")


def _orte(t):
    """Steuer-Textfeld bei connected und ended, Fehlermeldung, heartbeat/workerInfo, Unterobjekt, Rahmen."""
    return (dict(messages=[dict(type="room.status", data=dict(state="connected", message=t))]),
            dict(messages=[dict(type="room.status", data=dict(state="ended", reason=t))]),
            dict(messages=[dict(type="room.error", data=dict(reason=t))]),
            dict(type="heartbeat", data=dict(schemaVersion="v3", reason=t)),
            dict(messages=[dict(type="workerInfo", data=dict(detail=dict(info=dict(text=t))))]),
            dict(reason=t, messages=[msg()]))


class _Grund(Exception):
    """Schliesscode mit Grund (wie websockets ConnectionClosed.rcvd)."""
    def __init__(self, code, reason=""):
        super().__init__("x")
        from types import SimpleNamespace
        self.rcvd = SimpleNamespace(code=code, reason=reason)


class Out63(unittest.TestCase):
    def test_risiko_signale_ueberall_sofort_stopp(self):
        # Punkt 1: Betreiberregel Captcha, 4030004, Verifikation, Logout = sofort Stopp, jede Schreibweise
        for t in RISIKO:
            for frame in _orte(t):
                self.assertEqual(str(fehler(frame)), "ablehnungshinweis", (t, frame))
            self.assertTrue(e._ablehnung_in_kette(OSError(t)), t)

    def test_risiko_signale_ohne_fehltreffer(self):
        for t in ("catalog output", "logbook outline", "id 74030004123"):
            for frame in _orte(t)[:2]:
                self.assertNotEqual(str(fehler(frame)), "ablehnungshinweis", (t, frame))

    def test_wartung_mit_vorlauf(self):
        # Punkt 3: heartbeat/workerInfo laufen durch denselben Vorlauf wie error
        for typ in ("heartbeat", "workerInfo"):
            for t in ("captcha", "too many requests"):
                meldung = dict(type=typ, data=dict(detail=dict(info=dict(text=t))))
                for frame in (meldung, dict(messages=[meldung])):
                    self.assertEqual(str(fehler(frame)), "ablehnungshinweis", (typ, t))

    def test_wartung_zahl_nur_unter_statusschluessel(self):
        # Punkt 4: connection: [403] ist kein Ablehnungscode
        for typ in ("heartbeat", "workerInfo"):
            for frame in (dict(type=typ, data=dict(schemaVersion="v3", connection=[403])),
                          dict(type=typ, data=dict(schemaVersion="v3", connection=dict(peers=[429, 4403])))):
                self.assertNotEqual(str(fehler(frame)), "ablehnungshinweis", frame)
            self.assertEqual(str(fehler(dict(type=typ, data=dict(schemaVersion="v3", status=[403])))),
                             "ablehnungshinweis")

    def test_verneinte_saetze_halten_nicht(self):
        # Punkt 5: nur fuer die Satzliste
        for t in ("authentication required: false", "token expired: false", "token expired=false",
                  "no unauthorized requests detected", "not forbidden"):
            frame = dict(messages=[dict(type="room.status", data=dict(state="connected", message=t))])
            self.assertNotEqual(str(fehler(frame)), "ablehnungshinweis", t)
            self.assertFalse(e._ablehnung_in_kette(OSError(t)), t)
        self.assertEqual(str(fehler(dict(messages=[dict(type="room.status", data=dict(
            state="connected", message="token expired: true"))]))), "ablehnungshinweis")

    def test_allgemeine_fehlerwoerter_unklar(self):
        # Punkt 6: Versuch endet, Alarm, kein Dauerhalt
        for t in ("request rejected", "throttled", "access restricted", "account suspended", "upstream failure"):
            exc = fehler(dict(messages=[dict(type="room.status", data=dict(state="connected", message=t))]))
            self.assertIsInstance(exc, e.EulerAnbieterFehler, t)
            self.assertEqual(str(exc), "anbieter_fehler", t)


class Out64(unittest.TestCase):
    def test_verifikation_mit_abstand_und_captcha_gemischt(self):
        # Punkt 1: Abstand egal; Captcha auf dem nur klein geschriebenen Rohtext
        for t in ("verification is now required", "verification has failed", "please verify the request pending",
                  "Verification for this account was requested", "cAPTCHARequired", "reCaPtChARequired"):
            for frame in _orte(t):
                self.assertEqual(str(fehler(frame)), "ablehnungshinweis", (t, frame))
            self.assertTrue(e._ablehnung_in_kette(OSError(t)), t)

    def test_strukturierte_risikoflags(self):
        # Punkt 2: Feldname traegt ein Risiko-Signal, Wert wahr = Stopp; false/0 nicht
        for name in ("captchaRequired", "verificationRequired", "loggedOut", "captcha", "logout"):
            for wert in (True, 1, "true", "yes", "TRUE"):
                for frame in (dict(messages=[dict(type="room.status", data={"state": "connected", name: wert})]),
                              dict(type="heartbeat", data={"schemaVersion": "v3", "detail": {name: wert}}),
                              dict(messages=[dict(type="workerInfo", data={name: wert})]),
                              dict(messages=[msg()], **{name: wert})):
                    self.assertEqual(str(fehler(frame)), "ablehnungshinweis", (name, wert, frame))
            for wert in (False, 0, "false", "no", ""):
                frame = dict(type="heartbeat", data={"schemaVersion": "v3", "detail": {name: wert}})
                self.assertNotEqual(str(fehler(frame)), "ablehnungshinweis", (name, wert))

class Out64Bauleitung(unittest.TestCase):
    """BEFUND_905981A_0802: ganze Wendungen, Aufhebung durch Verneinung davor bzw. positives Ergebnis danach;
    echte Ablehnungen (Codes, Wartezeit) haben Vorrang."""

    def verbunden(self, t):
        return dict(messages=[dict(type="room.status", data=dict(state="connected", message=t))])

    def test_gegenbeispiele_ohne_halt(self):
        for t in ("no verification required", "captcha passed", "not forbidden", "logout button enabled",
                  "logout=false", "no logout detected", "verification passed", "mycaptchaWorker ready",
                  "captcha: false", "Captcha solved", "verification not required", "kein captcha"):
            self.assertNotEqual(str(fehler(self.verbunden(t))), "ablehnungshinweis", t)
            self.assertFalse(e._ablehnung_in_kette(OSError(t)), t)

    def test_positive_gegenproben_mit_halt(self):
        for t in ("captcha required", "captchaRequired", "verification has failed", "logged out"):
            self.assertEqual(str(fehler(self.verbunden(t))), "ablehnungshinweis", t)
        frame = dict(messages=[dict(type="room.status", data=dict(state="connected", status=403, message="ok"))])
        self.assertEqual(str(fehler(frame)), "ablehnungshinweis")
        frame = dict(messages=[dict(type="room.status", data=dict(state="connected", message="4030004 ok"))])
        self.assertEqual(str(fehler(frame)), "ablehnungshinweis")             # Code hat Vorrang

    def test_wartezeit_ist_ablehnung(self):
        for name in ("retryAfter", "retry_after", "Retry-After"):
            for wert in (30, "30", 1.5):
                frame = dict(messages=[dict(type="room.status", data={"state": "connected", "message": "ok",
                                                                        name: wert})])
                self.assertEqual(str(fehler(frame)), "ablehnungshinweis", (name, wert))
            frame = dict(messages=[dict(type="room.status", data={"state": "connected", name: 0})])
            self.assertNotEqual(str(fehler(frame)), "ablehnungshinweis", name)

    def test_flags_ganze_wendung(self):
        for name in ("captchaPassed", "mycaptchaWorker", "logoutEnabled"):
            frame = dict(type="heartbeat", data={"schemaVersion": "v3", "detail": {name: True}})
            self.assertNotEqual(str(fehler(frame)), "ablehnungshinweis", name)

@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=T0637.NOW * 1000000)
class Out63Schliesscode(unittest.TestCase):
    def lauf(self, connect, fehlerobjekt):
        ws = MagicMock()
        ws.recv.side_effect = [json.dumps(dict(messages=[msg()])), fehlerobjekt]
        connect.return_value.__enter__.return_value = ws
        with tempfile.TemporaryDirectory() as tmp:
            return T0637.run(tmp, reserve=MagicMock(return_value=True))

    def test_kette_unabhaengig_vom_code(self, clock, connect):
        # Punkt 2: 4006 mit Grund "captcha" ist ein Stopp, kein source_stop_unknown
        for code in (4006, 4555, 1011, 1000):
            with self.assertRaises(e.EulerUngeprueft, msg=code) as c:
                self.lauf(connect, _Grund(code, "captcha"))
            self.assertEqual(str(c.exception), "ablehnungshinweis", code)

    def test_code_als_text(self, clock, connect):
        with self.assertRaises(e.EulerAbgelehnt):
            self.lauf(connect, _Grund("4403"))
        with self.assertRaises(e.EulerUngeprueft) as c:
            self.lauf(connect, _Grund("4006"))
        self.assertEqual(str(c.exception), "source_stop_unknown")

class Out65(unittest.TestCase):
    def verbunden(self, **d):
        return dict(messages=[dict(type="room.status", data=dict(state="connected", **d))])

    def test_wartezeit_nur_echte_zahl_oder_zukunftsdatum(self):
        # Punkt 1
        for wert in ("0.0", "00", "-1", "abc", "nan", "inf", -5, 0.0, float("nan"), "", "false",
                     "Wed, 21 Oct 2015 07:28:00 GMT"):
            self.assertNotEqual(str(fehler(self.verbunden(retryAfter=wert))), "ablehnungshinweis", wert)
        for wert in ("30", "1.5", 2, 0.5, "Fri, 01 Jan 2100 00:00:00 GMT"):
            self.assertEqual(str(fehler(self.verbunden(retryAfter=wert))), "ablehnungshinweis", wert)

    def test_flagnamen_doppelt_normalisiert(self):
        # Punkt 2: camelCase bleibt erhalten; bei Flags genuegt der Name allein
        for name in ("userLoggedOut", "isCaptchaRequired", "verification", "captcha", "Verify", "needsVerification"):
            for frame in (self.verbunden(**{name: True}),
                          dict(type="heartbeat", data={"schemaVersion": "v3", "detail": {name: "yes"}})):
                self.assertEqual(str(fehler(frame)), "ablehnungshinweis", (name, frame))
        for name in ("verificationPassed", "captchaSolved", "noVerification", "userLoggedIn"):
            self.assertNotEqual(str(fehler(self.verbunden(**{name: True}))), "ablehnungshinweis", name)
        self.assertNotEqual(str(fehler(self.verbunden(verification=False))), "ablehnungshinweis")

    def test_verifikation_nur_im_selben_teilsatz(self):
        # Punkt 3
        for t in ("verification not required; no action needed", "verification done. action needed",
                  "verify ok, update pending", "verification complete\nretry needed"):
            self.assertNotEqual(str(fehler(self.verbunden(message=t))), "ablehnungshinweis", t)
            self.assertFalse(e._ablehnung_in_kette(OSError(t)), t)
        for t in ("all good; verification is now required", "verification has failed, sorry"):
            self.assertEqual(str(fehler(self.verbunden(message=t))), "ablehnungshinweis", t)


class _Antwort:
    def __init__(self, status, headers):
        self.status_code = status
        self.headers = headers


@patch("websockets.sync.client.connect")
@patch("zoe_euler.time.time_ns", return_value=T0637.NOW * 1000000)
class Out65Handshake(unittest.TestCase):
    def lauf(self, connect, exc):
        connect.side_effect = exc
        with tempfile.TemporaryDirectory() as tmp:
            return T0637.run(tmp, reserve=MagicMock(return_value=True))

    def test_retry_after_im_handshake(self, clock, connect):
        # Punkt 4: 503 mit Retry-After 30 ist ein Stopp, nicht source_stop_unknown
        for kopf in ({"Retry-After": "30"}, {"retry-after": "5"}):
            exc = ConnectionError("x")
            exc.response = _Antwort(503, kopf)
            with self.assertRaises(e.EulerUngeprueft) as c:
                self.lauf(connect, exc)
            self.assertEqual(str(c.exception), "ablehnungshinweis", kopf)
        for kopf in ({"Retry-After": "0"}, {"Retry-After": "-1"}, {}):
            exc = ConnectionError("x")
            exc.response = _Antwort(503, kopf)
            with self.assertRaises(e.EulerUngeprueft) as c:
                self.lauf(connect, exc)
            self.assertNotEqual(str(c.exception), "ablehnungshinweis", kopf)

    def test_kette_kopfzeilen(self, clock, connect):
        from websockets.datastructures import Headers
        exc = OSError("x")
        exc.response = _Antwort(503, Headers([("Retry-After", "30")]))
        self.assertTrue(e._ablehnung_in_kette(exc))
        exc.response = _Antwort(503, Headers([("Retry-After", "0")]))
        self.assertFalse(e._ablehnung_in_kette(exc))

if __name__ == "__main__":
    unittest.main(verbosity=1)
