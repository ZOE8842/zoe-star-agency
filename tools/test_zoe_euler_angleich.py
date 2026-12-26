"""Angleichung zoe_euler.py an das laufende supporter_gifts.py (5883100b), Punkte 1 bis 7 aus dem
Abgleich vom 23.12.2026. Offline, kein Netz, keine Schluessel, keine Aenderung an supporter_gifts.py.
Die Gleichheitstests laden supporter_gifts.py NUR aus der festen Referenzkopie tools/referenz/supporter_gifts.py
(Pruefsumme geprueft, 00-Befund 25.12. P3-1), nie aus dem Drive. Fehlt die Kopie, werden nur diese Vergleiche
uebersprungen; weicht ihre Pruefsumme ab, scheitert der Test, statt Fremdes auszufuehren.
Aufruf: python -m pytest -q test_zoe_euler_angleich.py"""
from datetime import datetime, timezone
import hashlib
import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace as NS
import unittest

from test_zoe_euler import NOW, ROOM, HOST, HOST_ID, SENDER, LIST, msg, context

SG_PATH = Path(__file__).resolve().parent / "referenz" / "supporter_gifts.py"
SG_SHA256 = "3046f0f957171af02fb3e1738910a6272755de156456916752da787c21a64a31"   # wie test_euler_sg_vergleich (LF)


def load_sg():
    """Referenzkopie lesen, Pruefsumme pruefen, laden (beim Import keine Verbindung, nur Definitionen)."""
    if not SG_PATH.is_file():
        return None
    if hashlib.sha256(SG_PATH.read_bytes().replace(b"\r\n", b"\n")).hexdigest() != SG_SHA256:
        raise AssertionError("Referenzkopie supporter_gifts.py veraendert (Pruefsumme)")
    spec = importlib.util.spec_from_file_location("supporter_gifts_lesend", SG_PATH)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod  # dataclasses braucht das Modul im Modulverzeichnis
    spec.loader.exec_module(mod)
    return mod


SG = load_sg()


def one(*messages, room=None):
    return (room or context()).convert(dict(messages=list(messages)), LIST, NOW)["events"]


class TestAngleichung(unittest.TestCase):
    # Punkt 1: Host-Nachweis wie host_is_clear (host_sec_uid == creator_id)
    def test_host_nur_mit_passender_sec_uid(self):
        self.assertEqual([x["recipient_role"] for x in one(msg())], ["host"])
        for sec in (None, "C" * 24):
            r = context(host_sec=sec)
            self.assertEqual([x["recipient_role"] for x in one(msg(), room=r)], ["unknown"])
            self.assertEqual(r.stats["host_unclear"], 1)
        # Gast bleibt Gast (verworfen), auch ohne klaren Host
        r = context(host_sec=None)
        self.assertEqual(one(msg(toUser={"id": "7000000000000000009"}), room=r), [])
        self.assertEqual(r.stats["guest"], 1)

    # Punkt 2: Serie wie int(group_id) or int(message_id)
    def test_serie_fuehrende_nullen_und_ueberlang(self):
        self.assertEqual(one(msg(groupId="00123"))[0]["event_id"], f"g:{ROOM}:123:wl_19")
        lang = "9" * 40
        self.assertEqual(one(msg(groupId=lang))[0]["event_id"], f"g:{ROOM}:{lang}:wl_19")
        # 00123 und 123 sind dieselbe Serie -> ein Ereignis
        self.assertEqual(len(one(msg(1, groupId="00123"), msg(2, groupId="123"))), 1)
        # negative Gruppe -> wie supporter_gifts kein Ereignis (kein Ausweichen auf msgId)
        r = context()
        self.assertEqual(one(msg(groupId="-5"), room=r), [])
        self.assertEqual(r.stats["no_event_id"], 1)
        # Gruppe 0 -> msgId; Gruppe fehlt und msgId 0 -> kein Ereignis
        self.assertEqual(one(msg(9, groupId="0"))[0]["event_id"], f"g:{ROOM}:9:wl_19")
        bad = msg(groupId=None)
        bad["data"]["common"]["msgId"] = "0"
        self.assertEqual(one(bad), [])

    # Punkt 3: Duplikatschutz je Lauf ueber mehrere Room-Instanzen
    def test_neue_room_instanz_kein_doppel(self):
        seen = set()
        self.assertEqual(len(one(msg(1, groupId="44"), room=context(seen=seen))), 1)
        self.assertEqual(one(msg(2, groupId="44"), room=context(seen=seen)), [])
        self.assertIn(("DE", f"g:{ROOM}:44:wl_19"), seen)
        # Pruefer-P2 (0540): derselbe Raum unter anderem Markt im selben Lauf -> kein zweites Ereignis
        self.assertEqual(len(one(msg(3, groupId="44"), room=context("FR", seen=seen))), 0)
        # ohne gemeinsame Menge bleibt es je Instanz (bisheriges Verhalten)
        self.assertEqual(len(one(msg(4, groupId="44"), room=context())), 1)

    # Punkt 4: keine msgId-Pflicht
    def test_ohne_msgid(self):
        g = msg(groupId="77")
        del g["data"]["common"]["msgId"]
        self.assertEqual(one(g)[0]["event_id"], f"g:{ROOM}:77:wl_19")
        v = msg(2, "Member", action=1)
        del v["data"]["common"]["msgId"]
        self.assertEqual(one(v)[0]["event_id"], f"v:{ROOM}:wl_19")

    # Punkt 5: Abschluss wie streakable and streaking
    def test_abschluss(self):
        laufend = dict(name="Rose", type=1)
        self.assertEqual(one(msg(repeatEnd=0, gift=laufend)), [])
        self.assertEqual(len(one(msg(repeatEnd=1, gift=laufend))), 1)
        self.assertEqual(len(one(msg(repeatEnd=0, gift=dict(name="Rose", type=5, combo=False)))), 1)  # Einzelgeschenk
        self.assertEqual(one(msg(repeatEnd=0, gift=dict(name="Rose", type=1))), [])

    # Punkt 6 (EULER-0608, bewusste Abweichung von supporter_gifts): unbelegte Menge -> kein Datensatz, nie 1
    def test_anzahl(self):
        for i, raw in enumerate((0, "0", None, "", "x", -3, True)):
            m = msg(10 + i)
            if raw is None:
                del m["data"]["repeatCount"]
            else:
                m["data"]["repeatCount"] = raw
            self.assertEqual(one(m), [], raw)
        self.assertEqual(one(msg(2, repeatCount="7"))[0]["gift_count"], 7)
        self.assertEqual(one(msg(3, repeatCount=1000001)), [])

    # Punkt 7: Preisplausibilitaet
    def test_preisgrenze(self):
        self.assertEqual(len(one(msg(gift=dict(name="Rose", diamondCount=100), repeatCount=1000000))), 1)
        r = context()
        self.assertEqual(one(msg(gift=dict(name="Rose", diamondCount=101), repeatCount=1000000), room=r), [])
        self.assertEqual(r.stats["limit"], 1)
        self.assertEqual(one(msg(2, gift=dict(name="Rose", diamondCount=-1))), [])


@unittest.skipIf(SG is None, "supporter_gifts.py nicht vorhanden (nur lesender Vergleich)")
class TestGleichMitSupporterGifts(unittest.TestCase):
    """Gleiche Eingaben an beide Module; verglichen werden event_id, Rolle, Anzahl und Art (oder None)."""

    def sg_gift(self, *, group=0, msg_id=1, to_id=HOST_ID, host_id=HOST_ID, host_sec=HOST,
                count=3, per=10, streakable=False, streaking=False, tally=None):
        tally = tally if tally is not None else SG.Tally()
        ev = NS(from_user=NS(sec_uid=SENDER), to_user=NS(id=int(to_id) if to_id else 0), group_id=group,
                base_message=NS(message_id=msg_id, create_time=NOW), repeat_count=count, streaking=streaking,
                gift=NS(streakable=streakable, diamond_count=per, name="Rose"))
        watch = {SENDER: SG.Watch(ref="wl:19", since=datetime.fromtimestamp((NOW - 5000) / 1000, timezone.utc))}
        room = dict(room_id=ROOM, market="DE", creator_id=HOST)
        t = datetime.fromtimestamp(NOW / 1000, timezone.utc)
        out = SG.gift_event(ev, room, host_id, host_sec, watch, t, False, tally)
        return None if out is None else (out["event_id"], out["recipient_role"], out["gift_count"], out["kind"])

    def eu_gift(self, *, group=None, msg_id="1", to_id=HOST_ID, host_id=HOST_ID, host_sec=HOST,
                count=3, per=10, gtype=5, end=1, room=None):
        m = msg(1, groupId=group, toUser={"id": to_id} if to_id else None, repeatCount=count, repeatEnd=end,
                gift=dict(name="Rose", diamondCount=per, type=gtype))
        if msg_id is None:
            del m["data"]["common"]["msgId"]
        else:
            m["data"]["common"]["msgId"] = msg_id
        rows = one(m, room=room or context(host_id=host_id, host_sec=host_sec))
        return (rows[0]["event_id"], rows[0]["recipient_role"], rows[0]["gift_count"], rows[0]["kind"]) if rows else None

    def test_faelle_gleich(self):
        faelle = [
            (dict(), dict()),                                                   # Normalfall, Host klar
            (dict(group=123), dict(group="00123")),                             # fuehrende Nullen
            (dict(group=int("9" * 40)), dict(group="9" * 40)),                  # ueberlange Serie
            (dict(group=0, msg_id=55), dict(group="0", msg_id="55")),           # Gruppe 0 -> msgId
            (dict(group=0, msg_id=0), dict(group="0", msg_id="0")),             # beide 0 -> nichts
            (dict(group=-5), dict(group="-5")),                                 # negative Gruppe -> nichts
            (dict(to_id=None), dict(to_id=None)),                               # ohne Empfaenger -> unknown
            (dict(to_id="7000000000000000009"), dict(to_id="7000000000000000009")),  # Gast -> nichts
            (dict(host_sec="C" * 24), dict(host_sec="C" * 24)),                 # Host-sec passt nicht -> unknown
            (dict(count=0), dict(count=0)),                                     # 0 -> 1
            (dict(count=1000001), dict(count=1000001)),                         # zu viel -> nichts
            (dict(count=1000000, per=101), dict(count=1000000, per=101)),       # Preisgrenze -> nichts
            (dict(streakable=True, streaking=True), dict(gtype=1, end=0)),   # offene Serie -> nichts
            (dict(streakable=True, streaking=False), dict(gtype=1, end=1)),  # Serie fertig -> Ereignis
            (dict(streakable=False, streaking=True), dict(gtype=5, end=0)), # Einzelgeschenk -> Ereignis
        ]
        # Codex-Review: GLEICHE Rohwerte an beide Module (Strings wie bei Euler)
        lang0 = "0" * 64 + "123"
        faelle += [
            (dict(group=lang0), dict(group=lang0)),                             # >64 Stellen, mit Nullen
            (dict(group="9" * 80), dict(group="9" * 80)),                       # 80 Stellen
            (dict(group=" 77 "), dict(group=" 77 ")),                           # Leerraum wie int()
            (dict(count="7", per="10"), dict(count="7", per="10")),             # Anzahl/Preis als String
            (dict(count="0", per="0"), dict(count="0", per="0")),               # "0" -> 1
            (dict(group="0", msg_id="55"), dict(group="0", msg_id="55")),       # Gruppe "0" -> msgId
        ]
        # Bewusste Abweichung (EULER-0608): supporter_gifts zaehlt eine unbelegte Menge als 1,
        # Euler gibt dafuer KEINEN Datensatz aus. Fuer diese Faelle ist der Erwartungswert None.
        unbelegt = ({"count": 0}, {"count": "0", "per": "0"})
        for b, a in faelle:
            with self.subTest(b=b):
                erwartet = self.sg_gift(**b)
                if b in unbelegt:
                    erwartet = None
                self.assertEqual(self.eu_gift(**a), erwartet)

    def sg_visit(self, *, msg_id=1, tally):
        ev = NS(user=NS(sec_uid=SENDER), base_message=NS(message_id=msg_id, create_time=NOW))
        watch = {SENDER: SG.Watch(ref="wl:19", since=datetime.fromtimestamp((NOW - 5000) / 1000, timezone.utc))}
        room = dict(room_id=ROOM, market="DE", creator_id=HOST)
        out = SG.visit_event(ev, room, watch, datetime.fromtimestamp(NOW / 1000, timezone.utc), False, tally)
        return None if out is None else (out["event_id"], out["recipient_role"], out["kind"])

    def eu_visit(self, *, msg_id="1", room):
        m = msg(1, "Member", action=1)
        if msg_id is None:
            del m["data"]["common"]["msgId"]
        rows = one(m, room=room)
        return (rows[0]["event_id"], rows[0]["recipient_role"], rows[0]["kind"]) if rows else None

    def test_besuch_gleich_ohne_msgid_und_doppelt(self):
        tally, seen = SG.Tally(), set()
        b = (self.sg_visit(msg_id=0, tally=tally), self.sg_visit(msg_id=2, tally=tally))
        a = (self.eu_visit(msg_id=None, room=context(seen=seen)), self.eu_visit(msg_id="2", room=context(seen=seen)))
        self.assertEqual(a, b)
        self.assertEqual(a[0], (f"v:{ROOM}:wl_19", "unknown", "visit"))
        self.assertIsNone(a[1])

    def test_duplikat_ueber_instanzen_gleich(self):
        tally = SG.Tally()
        first = self.sg_gift(group=44, tally=tally)
        second = self.sg_gift(group=44, msg_id=2, tally=tally)
        seen = set()
        a1 = self.eu_gift(group="44", room=context(seen=seen))
        a2 = self.eu_gift(group="44", msg_id="2", room=context(seen=seen))
        self.assertEqual((a1, a2), (first, second))
        self.assertIsNone(a2)


if __name__ == "__main__":
    unittest.main()
