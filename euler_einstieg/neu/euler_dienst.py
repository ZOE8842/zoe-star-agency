#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ENTWURF Euler-Dienst (BETRIEB-1936, 23.12.2026) - produktiver Einstieg fuer euler_aufrufer.lauf(). NICHT AKTIV.
Runde 4b (Vorstaende _r0.._r4, Patch: patch_r4.py + Runde 4b direkt).

Befund 12f7f07: euler_aufrufer.main() beendet --aktiv selbst (Rueckgabe 3); kein anderer Aufrufer von lauf() (Repo,
03_Skripte, Raster). Dieser Dienst verdrahtet lauf() mit echten, eng begrenzten Funktionen. Nur Euler, kein Rueckfall
auf den Altleser. Eulers eigene Ablehnungen, Notstopps, Versuchsbuch und Budgetgrenze bleiben im Adapter/Aufrufer.

Standard AUS, doppelt: ohne --aktiv Ende ohne jeden Dateizugriff; ohne Schalterdatei
%LOCALAPPDATA%\\zoe_euler\\EULER_DIENST_AN.txt (Inhalt genau "an") Ende ohne Modul, ohne Ordner, ohne Netz.
Vor lauf() ausserdem: Sync-Ziel (LIVE_SYNC_URL, nur https://<host>/api/sync/live-rooms), Bearer (LIVE_SYNC_BEARER oder
BACKSTAGE_SYNC_BEARER) und Euler-Schluessel (EULERSTREAM_API_KEY, wie der Raster) in der Umgebung, sonst Rueckgabe 2;
Kontingent KONTINGENT.json (von Hand nach Tarifpruefung, kein limits()-Abruf) mit freiem Platz, sonst Ende ohne Lauf.

Verdrahtung (alles im eigenen Euler-Kontrollordner %LOCALAPPDATA%\\zoe_euler, nie im Ordner des Altlesers):
  ze/A/S       zoe_euler, euler_aufrufer, euler_spool aus dem Ordner dieser Datei.
  spool        <kontroll>\\spool (Ersteinrichtung euler_aufrufer.einrichten + VersuchsBuch.anlegen durch 00/Mensch).
  halt_ordner  %LOCALAPPDATA%\\zoe_euler_halt.   zuteilung  <kontroll>\\zuteilung.json (schreibt der Raster-Haken).
  senden/health_senden  POST an das Sync-Ziel mit Bearer; HTTPError -> euler_spool.SendeFehler(code) (sonst waere
               401/403/429 ein OSError "netz" und die Stoppregel griffe nicht), Weiterleitung = Fehler, 30 s.
  watchlist    GET <ziel>/watchlist, Rohantwort (generated_at bleibt; supporter_gifts.fetch_watch passt nicht).
  approved     <kontroll>\\FREIGABE_RAUM.txt genau "an" -> True, sonst False (= lokale Sperre, kein Kontakt, kein Halt).
  versand_freigabe <kontroll>\\FREIGABE_VERSAND.txt genau "an".
  kontingent   bucht je Raumversuch einen Platz in kontingent_buch.json, nur unter KONTINGENT.json-Grenzen.
  pause_fn     strenge PAUSE wie der Pruefdienst (_schedule.PAUSE_FILE: leer/unlesbar/unparsbar = Pause).
  alarm_fn     Zeile in <kontroll>\\alarme.jsonl + stderr; wirft nie (lauf() ruft sie ungeschuetzt).
  Je ein Raum pro Markt, nacheinander, frist_s 60 je Raum.
Kein Raumstart in Tests, kein limits(), keine Aufgabe, keine Produktionsdatei. Ausgabe nur der Zustand.
"""
from __future__ import annotations

import argparse
import http.client
import importlib.util as _ilu
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HIER = Path(__file__).resolve().parent
SCHEDULE_PFAD = Path(r"G:\Meine Ablage\TikTok Agency\03_Skripte\_schedule.py")
SYNC_PFAD = "/api/sync/live-rooms"
GENAU_AN = (b"an", b"an\n", b"an\r\n")
# Kapazitaet des 5-Minuten-Takts, kein Euler-Tariflimit. Ein Prozess, keine parallelen Leser.
# Kleinere Werte aus KONTINGENT.json bleiben wirksam. Kein automatischer Mehrverbrauch bei
# einem einzelnen Markt. Regelbedarf bei zwei Maerkten: 12 x 2 je Stunde, 288 x 2 je Tag.
MAX_RAEUME = 2
FRIST_S = 60                                           # lokal: Adapterfrist je Versuch (inkl. Auf-/Abbau)
# KONTINGENTPUFFER-1215 (Entscheidung Aura nach Vorlage der Bauleitung, EULER_TAKT_ANTWORT_1217, ueber 00):
# 24/576 liess keinen Puffer. Eine Buchung zaehlt, solange sie juenger als 3.600.000 ms ist. Startet ein Takt nur
# 1 s frueher als eine Stunde zuvor (Befund DE 11:08:46 / 11:18:46 am 26.12.), liegen noch 12 Paare = 24 Buchungen
# im Fenster; die Paarpruefung braucht dann 24 + 2 = 26 (25 reicht nicht). Daher je Fenstergrenze genau ein Paar
# mehr: 26 je gleitender Stunde, 576 + 2 = 578 je gleitenden 24 Stunden. Der Takt bleibt hoechstens zwei Versuche
# alle fuenf Minuten nacheinander; der Puffer erlaubt keine zusaetzlichen Laeufe. KONTINGENT.json muss mit diesem
# Code zusammen auf 26/578 gesetzt werden (hoehere Werte verwirft der Code, auch der alte Stand verwirft 26/578).
KONTINGENT_MAX_STUNDE, KONTINGENT_MAX_TAG = 26, 578
VORRANG_DATEI = "markt_vorrang.json"                  # ausgelassener Markt (nur Marktkuerzel, keine Raum-IDs)
ZEITLIMIT_S = 30
ZUTEILUNG_MAX_ALTER_S = 180                           # Pruefer-2 R2 P3-1: Dienst startet ~50 s nach dem Raster


class Pfade:
    """Alle Orte aus EINER Basis (%LOCALAPPDATA%); Tests geben eine Temp-Basis."""

    def __init__(self, basis):
        b = Path(basis)
        self.kontroll = b / "zoe_euler"
        self.halt = b / "zoe_euler_halt"
        self.spool = self.kontroll / "spool"
        self.zuteilung = self.kontroll / "zuteilung.json"
        self.schalter = self.kontroll / "EULER_DIENST_AN.txt"
        self.freigabe_raum = self.kontroll / "FREIGABE_RAUM.txt"
        self.freigabe_versand = self.kontroll / "FREIGABE_VERSAND.txt"
        self.kontingent = self.kontroll / "KONTINGENT.json"
        self.kontingent_buch = self.kontroll / "kontingent_buch.json"
        self.alarme = self.kontroll / "alarme.jsonl"


def jetzt_ms() -> int:
    return int(time.time() * 1000)


def genau_an(p: Path) -> bool:
    try:
        return p.is_file() and not p.is_symlink() and p.stat().st_size <= 16 and p.read_bytes() in GENAU_AN
    except (OSError, ValueError):
        return False


def pruefe_url(url) -> str | None:
    """Wie live_raster_sync.check_url (ohne lokale Ausnahme): nur https://<host>/api/sync/live-rooms."""
    if not isinstance(url, str) or not url:
        return "kein_ziel"
    try:
        u = urllib.parse.urlsplit(url)
    except ValueError:
        return "ziel_ungueltig"
    if u.scheme != "https" or not u.hostname or u.username or u.password or u.query or u.fragment:
        return "ziel_ungueltig"
    if u.path.rstrip("/") != SYNC_PFAD:
        return "ziel_ungueltig"
    return None


class _KeineWeiterleitung(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None                                  # jede 3xx-Antwort wird HTTPError


_OPENER = urllib.request.build_opener(_KeineWeiterleitung)


RISIKO_CODES = (401, 403, 429)


class Sender:
    """senden/health_senden/watchlist ueber das Sync-Ziel. Der Bearer steht nie in repr oder Ausgaben.
    Pruefer R0 P2-1: Ein 401/403/429 aus IRGENDEINEM Aufruf (auch der Watchlist, die probe ausserhalb der Stoppregel
    abfragt) sperrt alle weiteren Aufrufe dieses Prozesses: sie werfen SendeFehler(code) ohne Netzaufruf, damit lauf()
    beim naechsten Versand seinen Risiko-Pfad (Sendesperre, Halt) nimmt."""

    def __init__(self, url: str, bearer: str):
        self._url, self._bearer = url.rstrip("/"), bearer
        self.risiko = None

    def __repr__(self):
        return "Sender(<ziel>, <bearer>)"

    def _anfrage(self, methode: str, url: str, daten: bytes | None):
        if self.risiko is not None:
            raise _sf(self.risiko)                   # nach 401/403/429 kein weiterer Netzaufruf
        req = urllib.request.Request(url, data=daten, method=methode)
        req.add_header("Authorization", f"Bearer {self._bearer}")
        if daten is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with _OPENER.open(req, timeout=ZEITLIMIT_S) as r:
                roh = r.read()
        except urllib.error.HTTPError as e:
            if int(e.code) in RISIKO_CODES:
                self.risiko = int(e.code)
            raise _sf(e.code) from None              # 401/403/429 -> Stoppregel im Aufrufer
        except (urllib.error.URLError, TimeoutError, http.client.HTTPException) as e:
            raise OSError(f"netz_{type(e).__name__}") from None     # Pruefer R0 P3-1: auch IncompleteRead u. a.
        try:
            if not roh.strip():
                raise ValueError("leer")              # Codex R0 P3: leere 2xx-Antwort ist kein JSON
            x = json.loads(roh.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            raise _sf(598) from None                 # 2xx ohne lesbares JSON: Serverfehler, Buendel bleibt liegen
        if not isinstance(x, dict):
            raise _sf(598)
        return x

    def senden(self, teil: dict) -> dict:
        return self._anfrage("POST", self._url, json.dumps(teil, ensure_ascii=False).encode("utf-8"))

    def health_senden(self, payload: dict) -> dict:
        return self._anfrage("POST", self._url, json.dumps(payload, ensure_ascii=False).encode("utf-8"))

    def watchlist(self) -> dict:
        return self._anfrage("GET", self._url + "/watchlist", None)


def _sf(code):
    S = sys.modules.get("euler_spool")
    if S is None:                                     # immer geladen, sobald lauf() laeuft; nur zur Sicherheit
        return OSError(f"http_{int(code)}")
    return S.SendeFehler(int(code))


def _kontingent_grenzen(p: Pfade):
    try:
        d = json.loads(p.kontingent.read_text(encoding="utf-8"))
    except (OSError, ValueError, UnicodeError):
        return None
    if not isinstance(d, dict) or d.get("v") != 1:
        return None
    h, t = d.get("raeume_je_stunde"), d.get("raeume_je_tag")
    if not (type(h) is int and type(t) is int and 1 <= h <= KONTINGENT_MAX_STUNDE and 1 <= t <= KONTINGENT_MAX_TAG):
        return None
    return h, t


def _buch(p: Pfade):
    try:
        if not p.kontingent_buch.exists():
            return []
        x = json.loads(p.kontingent_buch.read_text(encoding="utf-8"))
    except (OSError, ValueError, UnicodeError):
        return None
    if not isinstance(x, list):
        return None
    result = []
    for v in x:
        if type(v) is int and v >= 0:
            result.append((v, None))  # alter Dienst ohne monotone Zeit
        elif isinstance(v, list) and len(v) == 2 and all(type(t) is int and t >= 0 for t in v):
            result.append(tuple(v))
        else:
            return None
    return result


def _laufzeit_ms():
    # Windows/Python 3.12: monoton und prozessuebergreifend, unabhaengig von UTC.
    return time.monotonic_ns() // 1_000_000


def _restbuch(p: Pfade, jetzt: int, anzahl: int, mono: int):
    """Ein alter Eintrag verfaellt nur, wenn BEIDE Uhren die Frist belegen.
    Nach Neustart zaehlt hoechstens die neue Laufzeit. Alte Einzelwerte beim
    ersten Schreiben konservativ ab jetzt messen. Kein Loeschen bei Uhrsprung."""
    g, b = _kontingent_grenzen(p), _buch(p)
    if g is None or b is None or type(anzahl) is not int or not 1 <= anzahl <= MAX_RAEUME:
        return None
    stunde, tag = 0, []
    for utc, start in b:
        if utc > jetzt:
            return None
        if start is None:
            start = mono
        if start > mono:
            start = 0
        alter = min(jetzt - utc, mono - start)
        if alter < 3_600_000:
            stunde += 1
        if alter < 86_400_000:
            tag.append((utc, start))
    return tag if stunde + anzahl <= g[0] and len(tag) + anzahl <= g[1] else None


def kontingent_frei(p: Pfade, jetzt: int, anzahl: int = 1) -> bool:
    return _restbuch(p, jetzt, anzahl, _laufzeit_ms()) is not None


def kontingent_buchen(p: Pfade, jetzt: int) -> bool:
    """Genau True nur mit freiem Platz UND dauerhaft gebuchtem Versuch (atomar, lokaler Ordner)."""
    mono = _laufzeit_ms()
    b = _restbuch(p, jetzt, 1, mono)
    if b is None:
        return False
    b.append((jetzt, mono))
    return _buch_schreiben(p, b)


def _buch_schreiben(p, b):
    tmp = p.kontingent_buch.with_name(f".{p.kontingent_buch.name}.{os.getpid()}.tmp")
    try:
        with open(tmp, "w", encoding="ascii") as fh:
            fh.write(json.dumps(b))
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, p.kontingent_buch)
    except OSError:
        try:
            tmp.unlink()
        except OSError:
            pass
        return False
    return True


def kontingent_uhr_fehler(p: Pfade, jetzt: int) -> bool:
    b = _buch(p)
    return bool(b) and any(v > jetzt for v, _ in b)


_SPERRE = []                                          # Handle der Dienstsperre bleibt bis Prozessende offen


def dienst_sperre(p: Pfade) -> bool:
    """Codex R1 P2: Betriebssystem-Sperre <kontroll>\\dienst.lock fuer die ganze Lebenszeit des Prozesses, damit
    Vorpruefung (verbrauchte Zuteilung, Kontingent) und lauf() nie zwischen zwei Dienstprozessen verschraenkt laufen
    (zusaetzlich zu IgnoreNew der Aufgabe und aufrufer.lock in lauf()). Frei wird sie beim Prozessende."""
    try:
        if not p.kontroll.is_dir():
            return False
        fh = open(p.kontroll / "dienst.lock", "a+b")
        try:
            import msvcrt
            fh.seek(0)
            msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
        except ImportError:                           # nicht Windows (nur Tests anderswo)
            import fcntl
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        _SPERRE.append(fh)
        return True
    except OSError:
        try:
            fh.close()
        except Exception:                             # noqa: BLE001
            pass
        return False


def raum_freigabe(p: Pfade):
    return lambda base, handle: genau_an(p.freigabe_raum) is True


def versand_freigabe(p: Pfade):
    return lambda: genau_an(p.freigabe_versand) is True


def _letzter_alarm(p: Pfade) -> str | None:
    try:
        with open(p.alarme, "rb") as fh:
            fh.seek(0, os.SEEK_END)
            fh.seek(max(0, fh.tell() - 400))
            zeilen = fh.read().decode("ascii", "replace").strip().splitlines()
        return json.loads(zeilen[-1]).get("grund") if zeilen else None
    except (OSError, ValueError, IndexError, AttributeError):
        return None


def alarm_fn(p: Pfade, einmalig: bool = False):
    """einmalig=True: derselbe Grund direkt hintereinander nur einmal (Pruefer-1 R2 P3-3, Wiederholung je Takt)."""
    def alarm(grund):
        g = "unbekannt"
        if einmalig and isinstance(grund, str) and _letzter_alarm(p) == grund:
            return
        try:
            g = grund if isinstance(grund, str) and grund.isascii() and len(grund) <= 80 else "unbekannt"
            if p.kontroll.is_dir():                   # Pruefer R0 P3-8: zuerst die Datei, dann stderr
                with open(p.alarme, "a", encoding="ascii") as fh:
                    fh.write(json.dumps({"zeit": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                                         "grund": g}) + "\n")
        except Exception:                             # noqa: BLE001 - lauf() ruft alarm_fn ungeschuetzt auf
            pass
        try:
            print(f"euler_dienst: ALARM {g}", file=sys.stderr)
        except Exception:                             # noqa: BLE001
            pass
    return alarm


def pause_fn(sched, fehler: list | None = None):
    """Streng wie einladbar_pruefdienst.zeitfenster_ok: ausserhalb des Scout-Fensters (Pruefer R0 P3-7, wie der
    Raster) -> Pause; fehlt PAUSE.txt -> keine Pause; leer, unlesbar, unparsbar, 'indefinite' oder aktiver Bereich ->
    Pause; jeder Fehler und fehlendes Modul -> Pause. Runde 4: ein Fehler wird zusaetzlich in 'fehler' vermerkt
    (Klassenname), damit die Pause nicht still bleibt (lauf_einmal alarmiert 'pause_fehler')."""
    def pause() -> bool:
        try:
            if sched is None:
                return True
            if sched.is_in_scout_window(datetime.now(timezone.utc).astimezone(_berlin())) is not True:
                return True
            if not sched.PAUSE_FILE.exists():
                return False
            txt = sched.PAUSE_FILE.read_text(encoding="utf-8").strip()
            if not txt:
                if fehler is not None:
                    fehler.append("pause_leer")      # Runde 4b: der Raster wertet das als keine Pause
                return True
            if any(w in txt.lower() for w in ("indefinite", "unbegrenzt", "forever")):
                return True
            rng = sched._parse_pause_range(txt)
            if rng is None:
                if fehler is not None:
                    fehler.append("pause_unparsbar") # Runde 4b: nicht still pausieren
                return True
            start, ende = rng
            jetzt_t = datetime.now(timezone.utc).astimezone(_berlin()).time()
            return (start <= jetzt_t < ende) if start <= ende else (jetzt_t >= start or jetzt_t < ende)
        except Exception as e:                        # noqa: BLE001
            if fehler is not None:
                fehler.append(type(e).__name__)
            return True
    return pause


def _berlin():
    from zoneinfo import ZoneInfo
    return ZoneInfo("Europe/Berlin")


def module_laden(ordner: Path = HIER):
    """zoe_euler, euler_spool, euler_aufrufer aus EINEM Ordner (unter -I fehlt er in sys.path)."""
    if str(ordner) not in sys.path:
        sys.path.insert(0, str(ordner))
    import euler_spool as S
    import zoe_euler as E
    import euler_aufrufer as A
    for m in (S, E, A):
        if Path(m.__file__).resolve().parent != Path(ordner).resolve():
            raise ImportError("modul_ort")
    return E, A, S


def sched_laden(pfad: Path | None = None):
    # 00-Befund 25.12. (P2-1 b): Pfad erst zur Laufzeit auswerten, damit Tests SCHEDULE_PFAD umbiegen koennen.
    pfad = SCHEDULE_PFAD if pfad is None else pfad
    try:
        spec = _ilu.spec_from_file_location("zoe_schedule_euler", pfad)
        m = _ilu.module_from_spec(spec)
        spec.loader.exec_module(m)
        return m
    except Exception:                                 # noqa: BLE001 - dann gilt Pause (fail-closed)
        return None


def zuteilung_verbraucht(p: Pfade, A, jetzt: int, raeume=None) -> bool:
    """Pruefer R0 P2-2: steht ein Raum der aktuellen Zuteilung schon im Versuchsbuch (eine Zuteilung ein zweites Mal
    gelesen, z. B. Raster-Takt ausgefallen), endet der Dienst VOR lauf() - ohne Kontingentbuchung, ohne Halt. Ist
    Zuteilung oder Buch nicht lesbar, entscheidet lauf() selbst (dort mit Alarm/Halt)."""
    try:
        if raeume is None:
            raeume = A.zuteilung_lesen(p.zuteilung, jetzt, max_raeume=None)
        d = json.loads((p.kontroll / "versuche.json").read_text(encoding="utf-8"))
        gebucht = set(d["rooms"]) if isinstance(d, dict) and isinstance(d.get("rooms"), list) else None
    except Exception:                                 # noqa: BLE001
        return False
    # Pruefer-2 R2 P2: room_id ueber alle Maerkte (ein Raum unter anderem Markt ist derselbe Raum)
    raum_ids = {x.split(":", 1)[1] for x in gebucht if isinstance(x, str) and ":" in x} if gebucht is not None else set()
    return gebucht is not None and any(r["room_id"] in raum_ids for r in raeume)


def zuteilung_alt(p: Pfade, jetzt: int) -> bool:
    """Pruefer-2 R2 P3-1: eine Zuteilung aelter als ZUTEILUNG_MAX_ALTER_S wird nicht mehr gelesen (Raster-Takt
    ausgefallen, Raum womoeglich zu Ende). Fehlt die Datei, endet main() schon vorher (STUFE0-P2, keine_zuteilung)."""
    try:
        d = json.loads(p.zuteilung.read_text(encoding="ascii"))
        e = d.get("erzeugt_ms") if isinstance(d, dict) else None
    except FileNotFoundError:
        return False
    except (OSError, ValueError, UnicodeError):
        return False                                  # unlesbar: lauf() meldet zuteilung_unlesbar mit Alarm
    return not (type(e) is int and jetzt - e <= ZUTEILUNG_MAX_ALTER_S * 1000)


def risiko_festhalten(p: Pfade, A, sender) -> None:
    """Codex R1 P3 / Pruefer R1 P3-4: hat der Sender ein 401/403/429 gesehen (z. B. Watchlist), aber lauf() danach
    keinen Versand mehr versucht (etwa ohne Versandfreigabe), wird die Sendesperre trotzdem dauerhaft gelegt."""
    try:
        code = getattr(sender, "risiko", None)
        if code is not None:
            A._sendesperre_setzen(p.kontroll, f"http_{int(code)}")
            alarm_fn(p)(f"risiko_http_{int(code)}")
    except Exception:                                 # noqa: BLE001 - der Dauerhalt des Adapters sperrt ohnehin
        pass


def lauf_einmal(p: Pfade, *, ze, A, S, senden, health_senden, watchlist, api_key: str, sched,
                jetzt_ms_fn=jetzt_ms, spool_min_frei=None, sender=None, erwartete_raeume=None) -> dict:
    """Ein Lauf von euler_aufrufer.lauf() mit der Verdrahtung oben. Ergebnis ohne Schluessel."""
    spool = S.Spool(p.spool) if spool_min_frei is None else S.Spool(p.spool, min_frei=spool_min_frei)
    pause_fehler = []
    try:
        return _lauf(p, ze=ze, A=A, spool=spool, senden=senden, health_senden=health_senden, watchlist=watchlist,
                     api_key=api_key, sched=sched, jetzt_ms_fn=jetzt_ms_fn, pause_fehler=pause_fehler,
                     erwartete_raeume=erwartete_raeume)
    finally:
        risiko_festhalten(p, A, sender)
        if pause_fehler:
            alarm_fn(p, einmalig=True)("pause_fehler")   # Runde 4: keine stille Pause


_UNGUELTIG = object()


def vorrang_lesen(p: Pfade):
    """Markt, der zuletzt nicht versucht wurde (DE/FR). None: keine Datei (regulaer, kein Vorrang).
    _UNGUELTIG: Datei unlesbar, kaputt oder fremd (out73 MITTEL 2: wird gemeldet, nie still)."""
    ziel = p.kontroll / VORRANG_DATEI
    try:
        if not os.path.lexists(ziel):
            return None
        d = json.loads(ziel.read_text(encoding="ascii"))
    except (OSError, ValueError, UnicodeError):
        return _UNGUELTIG
    m = d.get("markt") if isinstance(d, dict) and d.get("v") == 1 and set(d) == {"v", "markt"} else None
    return m if m in ("DE", "FR") else _UNGUELTIG


def vorrang_schreiben(p: Pfade, markt) -> bool:
    """Atomar im lokalen Kontrollordner; markt=None entfernt den Vorrang. Rueckgabe False bei Fehler (wird gemeldet)."""
    ziel = p.kontroll / VORRANG_DATEI
    tmp = ziel.with_name(f".{ziel.name}.{os.getpid()}.tmp")
    try:
        if markt is None:
            if os.path.lexists(ziel):
                os.unlink(ziel)
            return True
        with open(tmp, "w", encoding="ascii") as fh:
            fh.write(json.dumps({"v": 1, "markt": markt}))
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, ziel)
        return True
    except OSError:
        try:
            tmp.unlink()
        except OSError:
            pass
        return False


def _gebuchte_schluessel(p: Pfade):
    """Raumschluessel 'MARKT:room_id' aus dem Versuchsbuch in Buchungsreihenfolge, None wenn unlesbar."""
    try:
        d = json.loads((p.kontroll / "versuche.json").read_text(encoding="utf-8"))
    except (OSError, ValueError, UnicodeError):
        return None
    r = d.get("rooms") if isinstance(d, dict) else None
    return [x for x in r if isinstance(x, str)] if isinstance(r, list) else None


def _rueckfall_vorrang(p: Pfade):
    """out73 MITTEL 2: Rueckfall ohne Vorrangdatei. Der Markt, der im Versuchsbuch NICHT zuletzt versucht wurde, kommt
    zuerst. So wechseln die Maerkte auch ohne Datei ab; kein Markt wird dauerhaft benachteiligt."""
    buch = _gebuchte_schluessel(p) or []
    for x in reversed(buch):
        m = x.split(":", 1)[0]
        if m in ("DE", "FR"):
            return "FR" if m == "DE" else "DE"
    return None


def _vorrang_nachtragen(p: Pfade, erwartete_raeume, vorher, melden) -> None:
    """out73 MITTEL 1: Vorrang erst NACH dem Lauf aus den tatsaechlich versuchten Maerkten. Versucht heisst: der Raum
    steht nach dem Lauf im Versuchsbuch (reserve_once vor jeder Verbindung, auch bei unklarem Ausgang; derselbe Raum
    wird nie wiederholt). Beide versucht: Vorrang loeschen. Einer versucht: der andere wird Vorrang. Keiner
    versucht (Pause, Halt, zuteilung_geaendert, Fehler): bisheriger Vorrang bleibt unveraendert."""
    buch = _gebuchte_schluessel(p)
    if buch is None:
        melden("vorrang_ungueltig")
        return
    gebucht = set(buch)
    versucht = {r["market"] for r in erwartete_raeume if f"{r['market']}:{r['room_id']}" in gebucht}
    if versucht == {"DE", "FR"}:
        ziel = None
    elif len(versucht) == 1:
        ziel = "FR" if versucht == {"DE"} else "DE"
    else:
        return                                         # nichts versucht: Vorrang bleibt wie er war
    if ziel != vorher and not vorrang_schreiben(p, ziel):
        melden("vorrang_ungueltig")                    # kein Halt, keine Sperre: nur Reihenfolge betroffen


def _lauf(p, *, ze, A, spool, senden, health_senden, watchlist, api_key, sched, jetzt_ms_fn, pause_fehler=None, erwartete_raeume=None):
    # Nur die vollstaendig vorgepruefte, gemischte Zuteilung erhaelt einen zweiten Platz.
    # Einzeln buchen bleibt Pflicht. Bei knapper Restmenge nicht den zweiten Raum starten.
    gemischt = (erwartete_raeume is not None and len(erwartete_raeume) == 2
                and {r.get("market") for r in erwartete_raeume} == {"DE", "FR"})
    paar = gemischt and kontingent_frei(p, jetzt_ms_fn(), 2)
    # KONTINGENTPUFFER-1215 / out73: der zuletzt nicht versuchte Markt kommt zuerst (bei einem Platz allein, beim Paar
    # zuerst). Gesetzt wird der Vorrang erst nach dem Lauf (_vorrang_nachtragen). Kaputte oder nicht schreibbare
    # Vorrangdatei: einmaliger Alarm, kein Halt, Rueckfall ueber das Versuchsbuch.
    melden = alarm_fn(p, einmalig=True)
    vorrang = vorher = None
    if gemischt:
        vorher = vorrang_lesen(p)
        if vorher is _UNGUELTIG:
            melden("vorrang_ungueltig")
            vorher = "ungueltig"                       # erzwingt das Neuschreiben nach dem Lauf
            vorrang = _rueckfall_vorrang(p)
        else:
            vorrang = vorher if vorher is not None else _rueckfall_vorrang(p)
    try:
        return A.lauf(**({"vorrang_markt": vorrang} if vorrang else {}), aktiv=True, ze=ze, spool=spool,
                      kontroll_ordner=p.kontroll, halt_ordner=p.halt,
                      zuteilung_pfad=p.zuteilung, senden=senden, health_senden=health_senden,
                      api_key_fn=lambda: api_key, approved=raum_freigabe(p), watchlist=watchlist,
                      kontingent=lambda *_: kontingent_buchen(p, jetzt_ms_fn()),
                      pause_fn=pause_fn(sched, pause_fehler),
                      alarm_fn=alarm_fn(p), versand_freigabe=versand_freigabe(p), jetzt_ms_fn=jetzt_ms_fn,
                      max_raeume=MAX_RAEUME if paar else 1, frist_s=FRIST_S,
                      erwartete_raeume=erwartete_raeume, max_alter_ms=ZUTEILUNG_MAX_ALTER_S * 1000)
    finally:
        if gemischt:
            try:
                _vorrang_nachtragen(p, erwartete_raeume, vorher, melden)
            except Exception:                          # noqa: BLE001 - nur Reihenfolge, nie den Lauf stoeren
                melden("vorrang_ungueltig")


def erfolg(erg) -> bool:
    """Erfolg eines Laufs: lauf() meldet 'gelaufen' ohne Halt und ohne Risiko (Health kann trotzdem degraded sein)."""
    return (isinstance(erg, dict) and erg.get("zustand") == "gelaufen" and erg.get("halt") is False
            and erg.get("risiko") is False)


# VERTRAG-0100 (Oberchat 24.12., App-Vertragstest 00 auf 0818f18): Ablehnung und unklarer Ausgang beim Versand nie
# still. Bisher gab der Dienst bei Quarantaene (400, *_rejected, unbekannter Raum) und bei 500 nach dem Import 0 zurueck.
# Jetzt: fester Alarmgrund ohne Rohdaten und Rueckgabe 3. Was haelt und was nur meldet:
#   * 401/403/429 (auth, rate): Risiko-Riegel, Sendesperre und Halt wie bisher (lauf() meldet risiko/halt).
#   * Quarantaene (400/413/422, *_rejected, Zaehler ungleich, unbekannter Raum): nur Meldung, kein neuer Halt; das
#     Buendel liegt in der Quarantaene und wird nicht wiederholt, ein Mensch prueft.
#   * 5xx, Netzfehler, unbelegte Antwort: Ausgang UNKLAR (der Server kann schon importiert haben). Nur Meldung, kein
#     Halt; das Buendel bleibt offen und wird im naechsten Lauf idempotent wiederholt (die App zaehlt Duplikate mit 0).
#     Jeder Lauf mit offenem Buendel meldet erneut (nicht einmalig), die Wiederholung laeuft also nie still.
#   * Jeder andere Versandfehler (Ablage, Sendersperre belegt, Zusammenfuehrung zurueckgestellt), auch ohne offenes
#     Buendel: nur Meldung, kein neuer Halt (R2, Pruefer/Codex P2).
#   * Liegen Buendel aus frueheren Laeufen offen oder in der Quarantaene, waehrend dieser Lauf nicht sendet (keine oder
#     verbrauchte Zuteilung, Kontingent voll): lesende Pruefung des Spools, Meldung in jedem Lauf (R2, Codex P2). Ohne
#     neue Zuteilung sendet der Dienst nicht selbst; die Wiederholung kommt mit dem naechsten regulaeren Lauf.
#   * Bestaetigter Erfolg nur ohne jeden dieser Befunde.
_VERSAND_KLASSEN = ("server", "netz", "antwort", "ablage", "sperre", "auth", "rate")
_BUENDEL_RE = re.compile(r"^\d{20}_[0-9a-f]{32}\.json$")    # = euler_spool.NAME_RE


def versand_befund(erg) -> str | None:
    """Fester Alarmgrund aus erg['versand'] (Zaehler von euler_spool.sende_offene), None = nichts zu melden."""
    v = erg.get("versand") if isinstance(erg, dict) else None
    if not isinstance(v, dict):
        return None

    def n(k):
        x = v.get(k)
        return x if type(x) is int and x > 0 else 0
    if n("quarantaene") or n("abgleich_fehler"):
        return "versand_quarantaene"
    if v.get("gesperrt") is True:
        return "versand_gesperrt"                     # Sendersperre belegt: nichts gesendet
    if n("fehlgeschlagen"):
        k = v.get("fehler")
        if k == "server":
            return "versand_unklar_server"            # 5xx: Import unklar, Buendel offen, idempotente Wiederholung
        return "versand_offen_" + (k if k in _VERSAND_KLASSEN else "unbekannt")
    if n("zf_zurueckgestellt"):
        return "versand_zurueckgestellt"
    q = v.get("quarantaene_bestand")
    if type(q) is int and (q > 0 or q == -1):         # -1 = Bestand unbekannt (euler_spool)
        return "versand_quarantaene_bestand"
    return None


# EULERBELEG-1006 (Buero 24.12., ueber Oberchat): Auswertung der Teilabgleiche, nur Zaehler, ohne Rohdaten.
#   * Health room_euler "ok" bleibt Quellenstatus (Quelle verbunden, Watchlist vollstaendig, Zuschauerwert des
#     zugeteilten Raums importiert). Es ist KEIN Nachweis fuer Besuche oder Geschenke: ein ok entsteht auch ganz
#     ohne Ereignis (Buero-Test: written.metrics 1, written.events 0).
#   * versand.abgleiche wird je Teil-Art (events, metrics) und Status gezaehlt. Nur "vollstaendig" bestaetigt alle
#     Zeilen des jeweiligen Teils. "fehlbetrag": welche Zeilen fehlen, ist unbekannt, also keine Einzelzuordnung aus
#     Summen. "wiederholt": 0 neue Zeilen, kein neuer Schreibzeitpunkt und kein neuer Raumbeleg.
#   * Abgleiche tragen keine Laufkennung: Teile aelterer Buendel (Wiederholung offener Buendel) zaehlen hier mit, sind
#     aber kein neuer Raumbeleg. Den Raumbeleg im Health bildet weiter nur bestaetigt_meta mit eigener Laufkennung.
#   * Nachweis je Ereignisart (Besuch, Geschenk) nur ueber Zuordnung und Historie der App, nie aus diesen Zaehlern.
#   * EULERNULL-1035 (Buero 24.12.): Fehlt der Raum in live_rooms, antwortet die App auch auf einen einzelnen Besuch
#     zweimal mit 200, ok=true, written.events=0, ohne gespeicherte Zeile. Ging die Erstantwort verloren, wertet der
#     Spool die Folgeantwort als "wiederholt". Ein vollstaendig verlorenes Ereignis sieht dann aus wie eine
#     Wiederholung. Darum gilt "wiederholt" bei events immer als UNBESTAETIGT (auch bei nur einer Zeile) und wird
#     separat gezaehlt; abschluss() gibt dazu den Hinweis "events_wiederholt_unbestaetigt" aus. Sicher unterscheiden
#     liesse sich das nur mit einem Speicherbeleg je Ereignis, ein Zaehler reicht nicht. Kein Neuversand, keine
#     ID-Aenderung.
# Rueckgabewerte, Alarme und Health bleiben unveraendert; die Auswertung steht nur zusaetzlich in der Ausgabe.
ABGLEICH_ARTEN = ("events", "metrics")
ABGLEICH_STATI = ("vollstaendig", "wiederholt", "fehlbetrag", "verworfen", "unbelegt")
HINWEIS_EVENTS_WIEDERHOLT = "events_wiederholt_unbestaetigt"


def versand_auswertung(erg) -> dict | None:
    """Zaehler je Art und Status aus erg['versand']['abgleiche']; None = kein Versand in diesem Lauf.
    Unbekannte Art oder unbekannter Status -> 'unbekannt'. Fehlt die Liste: {'abgleiche': None} (unbekannt).
    Nur Zaehler > 0 erscheinen. 'unbestaetigt': {'events': Zahl der events-Teile mit Status wiederholt}
    (EULERNULL-1035, auch bei nur einer Zeile). Wirft nie."""
    try:
        v = erg.get("versand") if isinstance(erg, dict) else None
        if not isinstance(v, dict):
            return None
        liste = v.get("abgleiche")
        if not isinstance(liste, list):
            return {"abgleiche": None}
        z: dict = {}
        for a in liste:
            art = a.get("art") if isinstance(a, dict) else None
            st = a.get("status") if isinstance(a, dict) else None
            art = art if type(art) is str and art in ABGLEICH_ARTEN else "unbekannt"   # Pruefer-P3: nur echte str
            st = st if type(st) is str and st in ABGLEICH_STATI else "unbekannt"
            z.setdefault(art, {})
            z[art][st] = z[art].get(st, 0) + 1
        return {"abgleiche": {art: dict(sorted(s.items())) for art, s in sorted(z.items())},
                "unbestaetigt": {"events": z.get("events", {}).get("wiederholt", 0)}}
    except Exception:                                 # noqa: BLE001 - Auswertung darf den Abschluss nie stoeren
        return {"abgleiche": None}


def versand_hinweis(auswertung) -> str | None:
    """EULERNULL-1035: separater Hinweis fuer die Ueberwachung, wenn events-Teile als wiederholt (unbestaetigt) kamen.
    Kein Alarm, keine Aenderung von Rueckgabe oder Health. Wirft nie."""
    try:
        n = auswertung["unbestaetigt"]["events"] if isinstance(auswertung, dict) else 0
        return HINWEIS_EVENTS_WIEDERHOLT if type(n) is int and n > 0 else None
    except Exception:                                 # noqa: BLE001
        return None


def bestand_befund(p: Pfade) -> str | None:
    """Nur lesen: offene oder quarantaenierte Buendel im Spool (Dateinamen zaehlen, nichts oeffnen, nichts aendern)."""
    try:
        for ordner, grund in ((p.spool / "quarantaene", "versand_quarantaene_bestand"),
                              (p.spool / "offen", "versand_offen_wartet")):
            if ordner.is_dir() and any(_BUENDEL_RE.match(x.name) for x in ordner.iterdir()):
                return grund
    except OSError:
        return "versand_bestand_unbekannt"
    return None


def warte_ende(p: Pfade, sched=None) -> int:
    """Frueher Ausstieg ohne Versand (Kontingent voll, Zuteilung alt/verbraucht): wartet etwas im Spool -> melden.
    R3 (Oberchat 24.12.): waehrend einer Pause (PAUSE.txt, ausserhalb des Scout-Fensters, Zeitplan unlesbar oder
    Pruefung fehlgeschlagen -> fail-closed Pause, wie pause_fn) keine Bestandsmeldung, Rueckgabe 0 wie abschluss mit
    Zustand 'pause'. Ein Fehler der Pausepruefung meldet einmalig 'pause_fehler' bzw. 'zeitplan_unlesbar'.
    Nach dem Ende der Pause meldet der naechste fruehe Ausstieg ein wartendes Buendel wieder."""
    if sched is None:
        sched = sched_laden()
        if sched is None:
            alarm_fn(p, einmalig=True)("zeitplan_unlesbar")
    fehler: list = []
    pausiert = pause_fn(sched, fehler)()
    if fehler:
        alarm_fn(p, einmalig=True)("pause_fehler")
    if pausiert:
        return 0
    befund = bestand_befund(p)
    if befund:
        alarm_fn(p)(befund)
        return 3
    return 0


def abschluss(p: Pfade, erg) -> int:
    """Rueckgabecode und Ausgabe eines Laufs; Versandbefund -> Alarm (jeder Lauf) und Rueckgabe 3."""
    zustand = erg.get("zustand") if isinstance(erg, dict) else None
    befund = versand_befund(erg)
    if befund is None and not (isinstance(erg, dict) and isinstance(erg.get("versand"), dict)) \
            and zustand != "pause":
        befund = bestand_befund(p)                    # dieser Lauf hat nicht gesendet: wartet etwas?
    if befund:
        alarm_fn(p)(befund)
    auswertung = versand_auswertung(erg)              # EULERBELEG: nur Zaehler
    grund = erg.get("grund") if isinstance(erg, dict) else None
    grund = grund if isinstance(grund, str) and re.fullmatch(r"[a-z0-9_]{1,40}", grund) else None
    print(json.dumps({"euler_dienst": zustand, "halt": bool(erg.get("halt")) if isinstance(erg, dict) else None,
                      "versand": befund, "abgleich": auswertung,
                      "hinweis": versand_hinweis(auswertung),                    # EULERNULL: kein Alarm
                      "grund": grund}))                                          # RAUMLISTE: fester Kurzcode
    if befund:
        return 3
    return 0 if erfolg(erg) or zustand in ("pause", "keine_zuteilung") else 3


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="ENTWURF Euler-Dienst (Standard AUS)")
    ap.add_argument("--aktiv", action="store_true", help="nur nach Freigabe durch Nesip")
    a = ap.parse_args(argv)
    if not a.aktiv:
        print("euler_dienst: aus (Standard)")
        return 0
    basis = os.environ.get("LOCALAPPDATA")
    if not basis:
        print("euler_dienst: konfig_fehler (LOCALAPPDATA)")
        return 2
    p = Pfade(basis)
    if not genau_an(p.schalter):
        print("euler_dienst: aus (Schalterdatei)")
        return 0
    url = os.environ.get("LIVE_SYNC_URL", "")
    bearer = os.environ.get("LIVE_SYNC_BEARER") or os.environ.get("BACKSTAGE_SYNC_BEARER") or ""
    schluessel = os.environ.get("EULERSTREAM_API_KEY") or ""
    if pruefe_url(url) or not bearer or not schluessel:
        alarm_fn(p, einmalig=True)("konfig_fehler")   # Pruefer-2 R2 P3-2: nicht still
        print("euler_dienst: konfig_fehler (Ziel, Bearer oder Schluessel)")
        return 2
    if not p.kontroll.is_dir():
        print("euler_dienst: nicht_eingerichtet (Kontrollordner fehlt)")
        return 0
    if not dienst_sperre(p):
        print("euler_dienst: doppelstart (Dienstsperre belegt)")
        return 0
    jetzt = jetzt_ms()                                # Codex R2 P3: ein Zeitwert fuer beide Pruefungen
    # Unter der Dienstsperre auch ein volles Altbuch genau einmal verankern.
    alt = _buch(p)
    if alt and any(m is None for _, m in alt) and all(t <= jetzt for t, _ in alt):
        mono = _laufzeit_ms()
        if not _buch_schreiben(p, [(t, mono if m is None else m) for t, m in alt]):
            alarm_fn(p, einmalig=True)("kontingent_ungueltig")
            return 2
    if not kontingent_frei(p, jetzt):
        if kontingent_uhr_fehler(p, jetzt):
            alarm_fn(p, einmalig=True)("kontingent_uhr")
            print("euler_dienst: kein_kontingent (Uhr zurueckgestellt)")
        elif _kontingent_grenzen(p) is None or _buch(p) is None:
            alarm_fn(p, einmalig=True)("kontingent_ungueltig")
            print("euler_dienst: kein_kontingent (KONTINGENT.json fehlt/ungueltig oder Buch unlesbar)")
        else:
            print("euler_dienst: kein_kontingent (voll)")
            return warte_ende(p)                      # R2: wartet etwas im Spool, nicht still
        return 0
    E, A, S = module_laden()
    try:
        _berlin()                                     # Runde 4: ohne tzdata/ZoneInfo keine stille Dauerpause
    except Exception:                                 # noqa: BLE001
        alarm_fn(p, einmalig=True)("zeitzone_fehlt")
        print("euler_dienst: pause (Zeitzone Europe/Berlin nicht ladbar, tzdata pruefen)")
        return 0
    sched = sched_laden()
    if sched is None:
        alarm_fn(p)("zeitplan_unlesbar")              # Pruefer R0 P3-10: keine stille Dauerpause
        print("euler_dienst: pause (Zeitplan nicht lesbar)")
        return 0
    # STUFE0-P2 (00, 25.12.): ohne zuteilung.json liefert zuteilung_lesen [] und lauf() liefe mit 0 Raeumen weiter,
    # sende_offene verschickte dann offene Buendel aus frueheren Laeufen. Deshalb hier Ende OHNE Lauf und OHNE
    # Versand; offene Buendel werden nur lesend gemeldet (warte_ende). zuteilung_lesen bleibt unveraendert.
    if not os.path.lexists(p.zuteilung):
        print(json.dumps({"euler_dienst": "keine_zuteilung", "grund": "datei_fehlt"}))
        return warte_ende(p, sched)
    if zuteilung_alt(p, jetzt_ms()):
        print("euler_dienst: zuteilung_alt (aelter als 3 Min., kein Lauf)")
        return warte_ende(p)
    # Dieselbe vollstaendige Auswahl fuer Versuchsbuch und Abgleich unter Laufsperre.
    try:
        vorab = A.zuteilung_lesen(p.zuteilung, jetzt_ms(), max_raeume=None)
    except Exception:  # Defekte Datei wie bisher im Aufrufer mit Alarm behandeln, nie Ersatzraeume zulassen.
        vorab = None
    if vorab == []:
        # STUFE0-P2b: kein Versand ohne aktuellen Lauf; ein Wiederholungsweg kaeme nur als eigener Schalter
        print(json.dumps({"euler_dienst": "keine_raeume", "grund": "zuteilung_leer"}))
        return warte_ende(p, sched)
    if vorab and zuteilung_verbraucht(p, A, jetzt_ms(), vorab):
        print("euler_dienst: zuteilung_verbraucht (Raum schon versucht, kein Lauf)")
        return warte_ende(p)
    sender = Sender(url, bearer)
    erg = lauf_einmal(p, ze=E, A=A, S=S, senden=sender.senden, health_senden=sender.health_senden,
                      watchlist=sender.watchlist, api_key=schluessel, sched=sched, sender=sender,
                      erwartete_raeume=vorab or [])
    return abschluss(p, erg)


if __name__ == "__main__":
    sys.exit(main())
