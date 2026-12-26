# -*- coding: utf-8 -*-
"""ENTWURF Euler-Dauerbetrieb fuer die LIVE-Raeume der eigenen Creator (Entscheidung Nesip 26.12. 13:08, Bauauftrag
00 AN_BAULEITUNG_2612_1310, Entwurf ENTWURF_DAUERBETRIEB.md v0.2). TEIL 1, nur Bausteine ohne offene Entscheidung,
abgeglichen mit v0.2 (Codex out76):
  * Sitzungsbuch mit Zustaenden offen/verbunden/wiederverbindung/beendet/ungeklaert (Abschnitt 4)
  * Aufbaubuch: Abstand, Stunden- und Tagesgrenze, zwei Uhren (Abschnitt 11, [NEU LOKAL])
  * Ergebnismatrix fuer den Dauerpfad mit Reichweite (Abschnitt 3)
  * Gesehen-Journal mit Fachkennungen des Adapters, ohne Kappung, gekoppelt an den Spool (Abschnitt 6)
Raumpruefung je Frame macht weiter zoe_euler.Room (unveraendert).

Noch NICHT enthalten: Raumreservierung und Wiederanlauf (Abschnitt 2), Risiko-Riegel, Dauerpfad im Adapter, Sender,
Watchlist-Wechsel, Webhook/Cursor, Dienstschleife. Offene Entscheidungen E1 bis E3 sind nicht vorweggenommen.
Kein Netz, kein Start, keine Euler-Buchung beim Import oder in diesen Bausteinen."""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

# --- Eigene Taktung (Entscheidung Aura 26.12., Entwurf v0.2 Abschnitt 11): Schutz vor 4429 gegenueber dem Anbieter,
# KEIN Tariflimit und KEINE Abschaltbedingung. Kein eigener LIVE-Raum wird abgewiesen: ist eine Grenze erreicht, wird
# verzoegert verbunden und die Wartezeit sichtbar gemeldet. Werte als Standard; ueberschreibbar in DAUER_TAKTUNG.json.
TAKTUNG_HINWEIS = "eigene Taktung, kein Tariflimit"
MAX_PARALLEL_DAUER = 60                  # gleichzeitige Dauer-Verbindungen (61 von 250 mit dem Takt)
AUFBAU_ABSTAND_MS = 15_000               # Abstand zweier Aufbauten
AUFBAU_MAX_STUNDE = 120                  # Aufbauten je gleitender Stunde
AUFBAU_MAX_TAG = 1_000                   # Aufbauten je gleitenden 24 h
NEU_ABRISS_MAX = 1                       # E2 (Aura ja): nach Abriss ohne Code hoechstens EINMAL neu verbinden
LEBENSDAUER_MS = (7 * 60 + 50) * 60_000  # vor Euler 4555 (8 h) geordnet neu verbinden
NEU_MAX = 3                              # Neuverbindungen je Sitzung und Art (4006 bzw. Socket-Ende 1000)
NEU_ABSTAND_MS = 120_000                 # zwischen zwei Aufbauten DERSELBEN Sitzung
STUNDE_MS, TAG_MS = 3_600_000, 86_400_000
JOURNAL_HALTEN_MS = TAG_MS               # Journal frühestens 24 h nach "beendet" und ohne offenes Buendel loeschen

# Vorgeschriebene Risiko-Codes (unveraendert, Nesips Betreiberregel): gemeinsamer Risiko-Riegel, beide Dienste.
RISIKO_CODES = frozenset({401, 403, 429, 4401, 4403, 4429, 4030004})
LIVE_ENDE = frozenset({4005, 4404})      # belegtes LIVE-Ende (mit Raumbeleg)
SOCKET_ENDE = 1000                       # nur Socket-Ende, kein LIVE-Beleg
KEINE_NACHRICHTEN = 4006                 # NO_MESSAGES_TIMEOUT (Euler-Doku)
LEBENSDAUER_CODE = 4555                  # MAX_LIFETIME_EXCEEDED (Euler-Doku)
# Einzelraumfehler des installierten Stands (zoe_euler.einzelraum_fehler): bleiben auf den Raum begrenzt
EINZELRAUM_GRUENDE = frozenset({"transport_ohne_code", "kein_raumbeleg", "raum_gewechselt", "raum_beendet",
                                "raum_getrennt", "antwort_unlesbar"})

# Reichweite (Ergebnismatrix): Raum < Sitzung < dauerhaft (Dienst) < dauerhaft beide (Risiko-Riegel)
RISIKO = "risiko"                        # dauerhaft, gemeinsamer Riegel fuer Takt UND Dauer, ein Mensch entscheidet
DAUERHALT = "dauerhalt"                  # dauerhaft nur fuer den Dauerdienst (wie Takt bei uebrigen Codes)
NEU_VERBINDEN = "neu_verbinden"          # Sitzung: geordnet neu verbinden (Zeitpunkt im Ergebnis)
ENDE = "ende"                            # Raum: Sitzung beendet
ENDE_ALARM = "ende_alarm"                # Raum: Sitzung beendet mit Alarm, kein Neuverbinden

ZUSTAENDE = ("offen", "verbunden", "wiederverbindung", "beendet", "ungeklaert")
_UEBERGAENGE = {"offen": {"verbunden", "beendet", "ungeklaert"},
                "verbunden": {"wiederverbindung", "beendet", "ungeklaert"},
                "wiederverbindung": {"verbunden", "beendet", "ungeklaert"},
                "beendet": set(), "ungeklaert": set()}          # beendet/ungeklaert oeffnen nie wieder
_EVENT_ID = re.compile(r"[A-Za-z0-9:_.-]{3,200}")             # = zoe_euler.EVENT_ID_RE


def taktung_laden(pfad) -> dict:
    """Eigene Taktung aus DAUER_TAKTUNG.json (optional). Fehlt die Datei oder ist ein Wert ungueltig, gilt der
    Standard fuer diesen Wert. Nie eine Abschaltung: die Taktung verzoegert nur."""
    werte = {"max_parallel": MAX_PARALLEL_DAUER, "abstand_ms": AUFBAU_ABSTAND_MS, "je_stunde": AUFBAU_MAX_STUNDE,
             "je_tag": AUFBAU_MAX_TAG}
    try:
        d = json.loads(Path(pfad).read_text(encoding="ascii")) if Path(pfad).exists() else {}
    except (OSError, ValueError, UnicodeError):
        d = {}
    if isinstance(d, dict):
        for k in werte:
            v = d.get(k)
            if type(v) is int and 1 <= v <= 1_000_000:
                werte[k] = v
    werte["hinweis"] = TAKTUNG_HINWEIS
    return werte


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
    """Zeitpunkte aller Verbindungsaufbauten, je (utc_ms, mono_ms) wie das Kontingentbuch des Takts. Ein Eintrag
    verfaellt nur, wenn BEIDE Uhren die Frist belegen. Formfehler und eine Uhr in der Zukunft sind fail-closed.
    (Die Bootgeneration fuer die monotone Uhr kommt mit dem Wiederanlauf, v0.2 Abschnitt 12.)"""

    def __init__(self, pfad, abstand_ms=AUFBAU_ABSTAND_MS, je_stunde=AUFBAU_MAX_STUNDE, je_tag=AUFBAU_MAX_TAG):
        self.pfad = Path(pfad)
        self.abstand_ms, self.je_stunde, self.je_tag = abstand_ms, je_stunde, je_tag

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
        if juengster is not None and juengster < self.abstand_ms:
            return None
        if stunde + 1 > self.je_stunde or len(tag) + 1 > self.je_tag:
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
_FELDER = ("market", "quelle", "zustand", "beginn_ms", "aufbauten", "neu_4006", "neu_1000", "neu_lebensdauer",
           "neu_abriss", "letzter_aufbau_ms", "ende_ms", "grund")
_ARTEN = ("start", "neu_4006", "neu_1000", "neu_lebensdauer", "neu_abriss")


class SitzungsBuch:
    """Je room_id (ueber alle Maerkte eindeutig, wie 0ff751c) genau eine Sitzung. Keine Handles, keine Ereignisse,
    keine Personendaten. beendet/ungeklaert oeffnen nie wieder (Replay, alte Starts, Feed). Beendete Eintraege bleiben
    im Buch (v0.2 Abschnitt 4: mindestens 30 Tage; das Aufraeumen kommt mit dem Dienst)."""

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
                                              and set(v) == set(_FELDER) and v["zustand"] in ZUSTAENDE
                                              for k, v in d.items()):
            return None
        return d

    def anlegen(self, room_id: str, market: str, quelle: str, jetzt: int) -> bool:
        """True nur, wenn die room_id noch nie eine Sitzung hatte und das Buch geschrieben ist. Webhook und Feed
        fuer denselben Raum ergeben so nie zwei Sitzungen. Ohne room_id keine Sitzung (v0.2 Abschnitt 1)."""
        d = self.lesen()
        if (d is None or not (isinstance(room_id, str) and room_id.isdigit() and room_id != "0")
                or market not in ("DE", "FR") or quelle not in ("webhook", "feed") or room_id in d):
            return False
        d[room_id] = dict(market=market, quelle=quelle, zustand="offen", beginn_ms=jetzt, aufbauten=0, neu_4006=0,
                          neu_1000=0, neu_lebensdauer=0, neu_abriss=0, letzter_aufbau_ms=None, ende_ms=None,
                          grund=None)
        return _atomar_schreiben(self.pfad, d)

    def _wechsel(self, room_id, neu, jetzt, grund=None, art=None) -> bool:
        d = self.lesen()
        s = d.get(room_id) if d else None
        if s is None or neu not in _UEBERGAENGE[s["zustand"]]:
            return False
        if neu == "verbunden":
            if art not in _ARTEN:
                return False
            if (art == "start") != (s["zustand"] == "offen"):
                return False                            # erster Aufbau nur aus "offen", weitere nur als Neuverbinden
            s["aufbauten"] += 1
            s["letzter_aufbau_ms"] = jetzt
            if art != "start":
                s[art] += 1
        if neu in ("beendet", "ungeklaert"):
            if not (isinstance(grund, str) and grund.isascii() and 0 < len(grund) <= 40):
                return False
            s["ende_ms"], s["grund"] = jetzt, grund
        s["zustand"] = neu
        return _atomar_schreiben(self.pfad, d)

    def verbunden(self, room_id, jetzt, art="start") -> bool:
        return self._wechsel(room_id, "verbunden", jetzt, art=art)

    def wiederverbindung(self, room_id, jetzt) -> bool:
        return self._wechsel(room_id, "wiederverbindung", jetzt)

    def beenden(self, room_id, jetzt, grund) -> bool:
        return self._wechsel(room_id, "beendet", jetzt, grund=grund)

    def ungeklaert(self, room_id, jetzt, grund) -> bool:
        return self._wechsel(room_id, "ungeklaert", jetzt, grund=grund)

    def aktive(self):
        d = self.lesen()
        return None if d is None else sorted(k for k, v in d.items() if v["zustand"] in ("offen", "verbunden",
                                                                                          "wiederverbindung"))


# --- Ergebnismatrix (Dauerpfad) ---------------------------------------------------------------------------------
def entscheidung(*, code, ablehnung: bool, raumbeleg: bool, live_belegt: bool, sitzung: dict, jetzt: int,
                 grund: str | None = None, lebensdauer_erreicht: bool = False) -> dict:
    """Wirkung nach dem Ende EINER Dauer-Verbindung (Entwurf v0.2 Abschnitt 3).
    code: Schliesscode bzw. HTTP-Status (int) oder None (Abriss ohne Code). ablehnung: der Adapter hat eine
    Ablehnung bzw. ein Risiko-Signal belegt (Captcha, Verifikation, Logout, Satzliste, fremde roomId).
    grund: fester Grund des Adapters (fuer die Einzelraumfehler des installierten Stands).
    live_belegt: frische Feed-Sichtung, frischer Raumbeleg oder Webhook-Start (Abschnitt 4), nie nur der Wunsch.
    Rueckgabe {"aktion", "ebene", "grund"[, "frueheste_ms", "art"]}."""
    if ablehnung or (type(code) is int and code in RISIKO_CODES):
        # 4429 eingeschlossen: auch bei "zu schnell" kein Neuverbinden (Vorgabe 00); gilt fuer beide Dienste
        return {"aktion": RISIKO, "ebene": "dauerhaft_beide", "grund": "ablehnung" if ablehnung else f"code_{code}"}
    if not raumbeleg:
        # installierter Stand (einzelraum_fehler/nach_ergebnis): Einzelraumfehler bleiben auf den Raum begrenzt
        if grund in EINZELRAUM_GRUENDE or code is None or code in LIVE_ENDE or code == SOCKET_ENDE:
            return {"aktion": ENDE_ALARM, "ebene": "raum", "grund": grund or "kein_raumbeleg"}
        return {"aktion": DAUERHALT, "ebene": "dauerhaft", "grund": grund or f"code_{code}"}
    frueheste = max(jetzt, (sitzung.get("letzter_aufbau_ms") or 0) + NEU_ABSTAND_MS)
    if type(code) is int and code in LIVE_ENDE:
        return {"aktion": ENDE, "ebene": "raum", "grund": f"live_ende_{code}"}
    if code == LEBENSDAUER_CODE or lebensdauer_erreicht:
        if live_belegt:
            return {"aktion": NEU_VERBINDEN, "ebene": "sitzung", "frueheste_ms": frueheste, "art": "neu_lebensdauer",
                    "grund": "lebensdauer"}
        return {"aktion": ENDE, "ebene": "raum", "grund": "lebensdauer_nicht_live"}
    if code in (KEINE_NACHRICHTEN, SOCKET_ENDE):
        art = "neu_4006" if code == KEINE_NACHRICHTEN else "neu_1000"
        if live_belegt and sitzung.get(art, 0) < NEU_MAX:
            return {"aktion": NEU_VERBINDEN, "ebene": "sitzung", "frueheste_ms": frueheste, "art": art,
                    "grund": "keine_nachrichten" if code == KEINE_NACHRICHTEN else "socket_ende"}
        return {"aktion": ENDE, "ebene": "raum", "grund": "keine_nachrichten" if code == KEINE_NACHRICHTEN
                else "socket_ende"}
    if code is None:
        # E2 (Aura ja, 26.12.): AUSDRUECKLICHE AUSNAHME NUR fuer den Dauerbetrieb von der Bauleitungsregel "unklarer
        # Ausgang: denselben Raum nicht wiederholen". Nach Abriss ohne Code mit Raumbeleg EINMAL neu verbinden,
        # fruehestens nach 120 s und nur bei belegtem LIVE. Eine belegte Ablehnung (oben) verbindet nie neu.
        if live_belegt and sitzung.get("neu_abriss", 0) < NEU_ABRISS_MAX:
            return {"aktion": NEU_VERBINDEN, "ebene": "sitzung", "frueheste_ms": frueheste, "art": "neu_abriss",
                    "grund": "abriss_ohne_code"}
        return {"aktion": ENDE_ALARM, "ebene": "raum", "grund": "abriss_ohne_code"}
    # uebrige Codes (z. B. 4400, 1011): wie der Takt heute dauerhaft, keine Lockerung ohne Anordnung
    return {"aktion": DAUERHALT, "ebene": "dauerhaft", "grund": f"code_{code}"}


# --- Gesehen-Journal (Fachkennungen, gekoppelt an den Spool) ----------------------------------------------------
class GesehenJournal:
    """Fachkennungen (event_id des Adapters: v:<raum>:wl_<ref>[:a..], g:<raum>:<Serie groupId/msgId>:wl_<ref>) einer
    Sitzung. Kein Ersatzhash, keine Kappung. Reihenfolge (v0.2 Abschnitt 6): Room.convert legt zuerst dauerhaft im
    Spool ab und merkt die Kennungen erst danach; anschliessend haengt der Dienst sie hier an (append + fsync).
    Neustart: gesehen = Journal + Kennungen der noch offenen Spool-Buendel. Endgueltige Eindeutigkeit liegt beim
    Server (bekannte event_id zaehlt 0); das Journal verhindert nur unnoetigen Versand, nie einen Verlust."""

    def __init__(self, pfad):
        self.pfad = Path(pfad)

    def laden(self, spool_kennungen=()):
        """Menge fuer zoe_euler.Room(seen=...) als ("*", event_id), oder None (Journal unlesbar: dann diese Sitzung
        nicht lesen, sonst droht unnoetige Doppelsendung ohne Erklaerung)."""
        kennungen = set()
        try:
            text = self.pfad.read_text(encoding="ascii") if self.pfad.exists() else ""
        except (OSError, UnicodeError):
            return None
        zeilen = text.split("\n")
        rest = zeilen.pop()                             # Text nach dem letzten Zeilenende (leer, wenn vollstaendig)
        for zeile in zeilen:
            if not _EVENT_ID.fullmatch(zeile):
                return None                             # fremder Inhalt: kein Lesen dieser Sitzung
            kennungen.add(zeile)
        # Eine abgebrochene letzte Zeile (Absturz beim Anhaengen) zaehlt nicht. Ihre Kennung steht ohnehin im Spool,
        # weil erst nach der Spool-Annahme angehaengt wird.
        del rest
        for k in spool_kennungen:
            if isinstance(k, str) and _EVENT_ID.fullmatch(k):
                kennungen.add(k)
            else:
                return None
        return {("*", k) for k in kennungen}

    def anhaengen(self, kennungen) -> bool:
        """Erst NACH der dauerhaften Spool-Annahme aufrufen. False bei Fehler (dann bleibt der Spool die Quelle)."""
        neu = [k for k in kennungen]
        if not all(isinstance(k, str) and _EVENT_ID.fullmatch(k) for k in neu):
            return False
        if not neu:
            return True
        try:
            with open(self.pfad, "a", encoding="ascii") as fh:
                fh.write("".join(k + "\n" for k in neu))
                fh.flush()
                os.fsync(fh.fileno())
            return True
        except OSError:
            return False

    @staticmethod
    def darf_loeschen(sitzung: dict, offene_buendel: int, jetzt: int) -> bool:
        """Nur, wenn die Sitzung beendet ist, mindestens 24 h vergangen sind und kein Buendel der Sitzung offen ist."""
        return (isinstance(sitzung, dict) and sitzung.get("zustand") == "beendet"
                and type(sitzung.get("ende_ms")) is int and jetzt - sitzung["ende_ms"] >= JOURNAL_HALTEN_MS
                and offene_buendel == 0)
