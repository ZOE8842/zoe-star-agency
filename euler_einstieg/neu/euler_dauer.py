# -*- coding: utf-8 -*-
"""ENTWURF Euler-Dauerbetrieb fuer die LIVE-Raeume der eigenen Creator (Entscheidung Nesip 26.12. 13:08, Bauauftrag
00 AN_BAULEITUNG_2612_1310, Entwurf ENTWURF_DAUERBETRIEB.md). TEIL 1, nur Bausteine ohne offene Entscheidung:
Sitzungsbuch, Aufbaubuch (15 s, 120 je Stunde, 1.000 je Tag), Schliesscode-Entscheidung, Doppel-Erkennung ueber
die gesehenen Ereignisschluessel. Raumpruefung je Frame macht weiter zoe_euler.Room (unveraendert).

Noch NICHT enthalten (wartet auf Befund bzw. Entscheidung von 00/Aura): Lease und Halt bei verwaister Lease,
Sender-Takt (E1), Neuverbinden nach Abriss ohne Code (E2), Verbrauchsmessung (E3), Webhook-Abholung, Dienstschleife.
Kein Netz, kein Start, keine Euler-Buchung beim Import oder in diesen Bausteinen."""
from __future__ import annotations

import json
import os
from pathlib import Path

# --- Grenzen (ENTWURF_DAUERBETRIEB.md Abschnitt 4, gerechnet mit "1 Anfrage je Aufbau") ---------------------------
MAX_PARALLEL_DAUER = 30                 # gleichzeitige Dauer-Verbindungen (31 von 250 mit dem Takt)
AUFBAU_ABSTAND_MS = 15_000              # hoechstens 1 Aufbau je 15 s im ganzen Dienst (Schutz vor 4429 "zu schnell")
AUFBAU_MAX_STUNDE = 120                 # 30 Sitzungen x (1 Start + 3 Neuverbindungen) in einer schlechten Stunde
AUFBAU_MAX_TAG = 1_000                  # 2 % von 50.000; mit dem Takt (578) zusammen 3,2 %
LEBENSDAUER_MS = (7 * 60 + 50) * 60_000  # eigene Obergrenze vor Euler 4555 (8 h): geordnet neu verbinden
NEU_4006_MAX = 3                        # 4006 (keine Nachrichten): hoechstens 3 Neuverbindungen je Sitzung
NEU_ABSTAND_MS = 120_000                # zwischen zwei Aufbauten DERSELBEN Sitzung
LIVE_FRISCH_MS = 180_000                # "LIVE belegt": Feed-Sichtung hoechstens 3 Min. alt oder offener Webhook-Start
GESEHEN_MAX = 20_000                    # Ereignisschluessel je Sitzung (rollierend gekappt)
STUNDE_MS, TAG_MS = 3_600_000, 86_400_000

# Feste Ablehnungscodes (unveraendert, Nesips Betreiberregel): Stopp des GANZEN Dienstes ohne zweiten Versuch.
STOPP_CODES = frozenset({401, 403, 429, 4401, 4403, 4429, 4030004})
NORMALES_ENDE = frozenset({1000, 4005, 4404})   # nur MIT Raumbeleg ein sauberes Ende
KEINE_NACHRICHTEN = 4006                         # NO_MESSAGES_TIMEOUT (Euler-Doku)
LEBENSDAUER_CODE = 4555                          # MAX_LIFETIME_EXCEEDED (8 h, Euler-Doku)

# Aktionen der Schliesscode-Entscheidung
STOPP_DIENST = "stopp_dienst"           # alle Verbindungen beenden, Halt und Sendesperre, ein Mensch entscheidet
HALT = "halt"                           # Ende ohne Raumbeleg: Halt wie heute (Konzept Abschnitt 3)
NEU_VERBINDEN = "neu_verbinden"         # geordnet neu verbinden (frueheste Zeit im Ergebnis)
ENDE = "ende"                           # sauberes Ende der Sitzung
ENDE_ALARM = "ende_alarm"               # Sitzung endet, Alarm, kein Neuverbinden


def _atomar_schreiben(pfad: Path, daten) -> bool:
    """Alles oder nichts im lokalen Ordner (wie der Takt-Dienst). False bei jedem Fehler."""
    tmp = pfad.with_name(f".{pfad.name}.{os.getpid()}.tmp")
    try:
        with open(tmp, "w", encoding="ascii") as fh:
            fh.write(json.dumps(daten, ensure_ascii=True, sort_keys=True))
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, pfad)
        return True
    except OSError:
        try:
            tmp.unlink()
        except OSError:
            pass
        return False


# --- Aufbaubuch -------------------------------------------------------------------------------------------------
class AufbauBuch:
    """Zeitpunkte aller Verbindungsaufbauten des Dauerdienstes, je (utc_ms, mono_ms) wie das Kontingentbuch des Takts.
    Ein Eintrag verfaellt nur, wenn BEIDE Uhren die Frist belegen. Jeder Formfehler und jede Uhr in der Zukunft
    (Uhr zurueckgestellt) ist fail-closed: kein Aufbau."""

    def __init__(self, pfad):
        self.pfad = Path(pfad)

    def _lesen(self):
        try:
            if not self.pfad.exists():
                return []
            x = json.loads(self.pfad.read_text(encoding="ascii"))
        except (OSError, ValueError, UnicodeError):
            return None
        if not isinstance(x, list):
            return None
        out = []
        for v in x:
            if not (isinstance(v, list) and len(v) == 2 and all(type(t) is int and t >= 0 for t in v)):
                return None
            out.append((v[0], v[1]))
        return out

    def _rest(self, jetzt: int, mono: int):
        """Gueltige Eintraege der letzten 24 h, oder None, wenn kein Aufbau zulaessig ist."""
        buch = self._lesen()
        if buch is None or type(jetzt) is not int or type(mono) is not int:
            return None
        stunde, tag, juengster = 0, [], None
        for utc, start in buch:
            if utc > jetzt or start > mono:
                return None                             # Uhr zurueck oder Laufzeituhr neu: fail-closed
            alter = min(jetzt - utc, mono - start)
            juengster = alter if juengster is None else min(juengster, alter)
            if alter < STUNDE_MS:
                stunde += 1
            if alter < TAG_MS:
                tag.append((utc, start))
        if juengster is not None and juengster < AUFBAU_ABSTAND_MS:
            return None
        if stunde + 1 > AUFBAU_MAX_STUNDE or len(tag) + 1 > AUFBAU_MAX_TAG:
            return None
        return tag

    def frei(self, jetzt: int, mono: int) -> bool:
        return self._rest(jetzt, mono) is not None

    def buchen(self, jetzt: int, mono: int) -> bool:
        """Genau True nur mit freiem Platz UND dauerhaft gebuchtem Aufbau. Erst danach darf verbunden werden."""
        rest = self._rest(jetzt, mono)
        if rest is None:
            return False
        return _atomar_schreiben(self.pfad, [list(x) for x in rest] + [[jetzt, mono]])


# --- Sitzungsbuch -----------------------------------------------------------------------------------------------
_FELDER = ("market", "quelle", "beginn_ms", "aufbauten", "neu_4006", "neu_lebensdauer", "letzter_aufbau_ms",
           "ende_ms", "grund")


class SitzungsBuch:
    """Je room_id (ueber alle Maerkte eindeutig, wie 0ff751c) genau eine Sitzung. Keine Handles, keine Ereignisse,
    keine Personendaten. Eine beendete Sitzung wird nie wieder geoeffnet (ein neuer LIVE-Start kommt mit neuer
    room_id als neue Sitzung)."""

    def __init__(self, pfad):
        self.pfad = Path(pfad)

    def lesen(self):
        try:
            if not self.pfad.exists():
                return {}
            d = json.loads(self.pfad.read_text(encoding="ascii"))
        except (OSError, ValueError, UnicodeError):
            return None
        if not isinstance(d, dict) or not all(isinstance(k, str) and k.isdigit() and isinstance(v, dict)
                                              and set(v) == set(_FELDER) for k, v in d.items()):
            return None
        return d

    def anlegen(self, room_id: str, market: str, quelle: str, jetzt: int) -> bool:
        """True nur, wenn die room_id noch nie eine Sitzung hatte und das Buch geschrieben ist. Webhook und Feed
        fuer denselben Raum ergeben so nie zwei Sitzungen."""
        d = self.lesen()
        if (d is None or not (isinstance(room_id, str) and room_id.isdigit()) or market not in ("DE", "FR")
                or quelle not in ("webhook", "feed") or room_id in d):
            return False
        d[room_id] = dict(market=market, quelle=quelle, beginn_ms=jetzt, aufbauten=0, neu_4006=0,
                          neu_lebensdauer=0, letzter_aufbau_ms=None, ende_ms=None, grund=None)
        return _atomar_schreiben(self.pfad, d)

    def aufbau(self, room_id: str, jetzt: int, art: str = "start") -> bool:
        """Vermerkt einen Aufbau der Sitzung (art: start, neu_4006, neu_lebensdauer)."""
        d = self.lesen()
        s = d.get(room_id) if d else None
        if s is None or s["ende_ms"] is not None or art not in ("start", "neu_4006", "neu_lebensdauer"):
            return False
        s["aufbauten"] += 1
        s["letzter_aufbau_ms"] = jetzt
        if art != "start":
            s[art] += 1
        return _atomar_schreiben(self.pfad, d)

    def beenden(self, room_id: str, jetzt: int, grund: str) -> bool:
        d = self.lesen()
        s = d.get(room_id) if d else None
        if s is None or s["ende_ms"] is not None or not (isinstance(grund, str) and grund.isascii()
                                                          and 0 < len(grund) <= 40):
            return False
        s["ende_ms"], s["grund"] = jetzt, grund
        return _atomar_schreiben(self.pfad, d)

    def aktive(self):
        d = self.lesen()
        return None if d is None else sorted(k for k, v in d.items() if v["ende_ms"] is None)


# --- Schliesscode-Entscheidung ----------------------------------------------------------------------------------
def entscheidung(*, code, ablehnung: bool, raumbeleg: bool, live_belegt: bool, sitzung: dict, jetzt: int,
                 lebensdauer_erreicht: bool = False) -> dict:
    """Was nach dem Ende EINER Verbindung geschieht (ENTWURF_DAUERBETRIEB.md Abschnitt 3).
    code: Schliesscode bzw. HTTP-Status (int) oder None (Abriss ohne Code).
    ablehnung: der Adapter hat eine Ablehnung bzw. ein Risiko-Signal belegt (Captcha, Verifikation, Logout,
    Satzliste, fremde roomId ...). live_belegt: frische Feed-Sichtung oder offener Webhook-Start, nie nur der Wunsch.
    Rueckgabe {"aktion": ..., "frueheste_ms": ... (nur bei NEU_VERBINDEN), "grund": ...}."""
    if ablehnung or (type(code) is int and code in STOPP_CODES):
        # 4429 ausdruecklich eingeschlossen: auch bei "zu schnell" kein Neuverbinden (Vorgabe 00)
        return {"aktion": STOPP_DIENST, "grund": "ablehnung" if ablehnung else f"code_{code}"}
    if not raumbeleg:
        return {"aktion": HALT, "grund": "ohne_raumbeleg"}      # Konzept 3, unveraendert
    frueheste = (sitzung.get("letzter_aufbau_ms") or 0) + NEU_ABSTAND_MS
    if code == LEBENSDAUER_CODE or lebensdauer_erreicht:
        if live_belegt:
            return {"aktion": NEU_VERBINDEN, "frueheste_ms": max(jetzt, frueheste), "art": "neu_lebensdauer",
                    "grund": "lebensdauer"}
        return {"aktion": ENDE, "grund": "lebensdauer_nicht_live"}
    if code == KEINE_NACHRICHTEN:
        if live_belegt and sitzung.get("neu_4006", 0) < NEU_4006_MAX:
            return {"aktion": NEU_VERBINDEN, "frueheste_ms": max(jetzt, frueheste), "art": "neu_4006",
                    "grund": "keine_nachrichten"}
        return {"aktion": ENDE, "grund": "keine_nachrichten"}
    if type(code) is int and code in NORMALES_ENDE:
        return {"aktion": ENDE, "grund": f"ende_{code}"}
    if code is None:
        # Abriss ohne Code: Entscheidung E2 offen. Bis zur Freigabe: Ende mit Alarm, kein Neuverbinden.
        return {"aktion": ENDE_ALARM, "grund": "abriss_ohne_code"}
    return {"aktion": ENDE_ALARM, "grund": "code_unbekannt"}


# --- Doppel-Erkennung -------------------------------------------------------------------------------------------
class GesehenSpeicher:
    """Ereignisschluessel (market, event_id) einer Sitzung, dauerhaft ueber Neuverbindungen und Neustarts. Die Menge
    wird als seen an zoe_euler.Room uebergeben: Room.convert verwirft bekannte Ereignisse und merkt neue erst nach
    vollstaendig abgelegtem Buendel (unveraendert). Gekappt auf GESEHEN_MAX, die aeltesten fallen zuerst."""

    def __init__(self, pfad, grenze: int = GESEHEN_MAX):
        self.pfad = Path(pfad)
        self.grenze = grenze
        self.reihenfolge = []

    def laden(self):
        """Menge oder None (Datei unlesbar/fremd: dann KEIN Lesen dieser Sitzung, sonst drohen Doppelzaehlungen)."""
        try:
            if not self.pfad.exists():
                self.reihenfolge = []
                return set()
            x = json.loads(self.pfad.read_text(encoding="ascii"))
        except (OSError, ValueError, UnicodeError):
            return None
        if not (isinstance(x, list) and all(isinstance(v, list) and len(v) == 2 and v[0] in ("DE", "FR", "*")
                                            and isinstance(v[1], str) and 0 < len(v[1]) <= 200 for v in x)):
            return None
        self.reihenfolge = [tuple(v) for v in x]
        return set(self.reihenfolge)

    def speichern(self, gesehen: set) -> bool:
        neu = [k for k in gesehen if k not in set(self.reihenfolge)]
        reihe = [k for k in self.reihenfolge if k in gesehen] + sorted(neu)
        reihe = reihe[-self.grenze:]
        if not _atomar_schreiben(self.pfad, [list(k) for k in reihe]):
            return False
        self.reihenfolge = reihe          # die Menge im Speicher bleibt vollstaendig (nur die Datei ist gekappt)
        return True
