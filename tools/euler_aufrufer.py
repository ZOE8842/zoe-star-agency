#!/usr/bin/env python3
"""ENTWURF Euler-Aufrufer (02, 23.12.2026) - NICHT im Betrieb, Standard AUS, ohne Zugangsdaten.

Eigene Kopie ausserhalb des laufenden Rasters. Das Raster (live_raster_sync.py) und alle geplanten
Aufgaben bleiben unveraendert. Startet nichts, solange --aktiv fehlt; auch mit --aktiv verweigert
dieser Entwurf den Betrieb (Freigabe fehlt). Kein limits()-Abruf.

Ablageverlust (Runden 17-19): ein Verlust/Tausch im Lauf (nach einer kurzen Wiederholung) setzt _PROZESS_HALT
"ablage_weg" und - nur in Ordner ohne Umleitung - einen dauerhaften Halt (halt_setzen) und alarmiert. Danach wird
kein Vorbehalt entfernt, ausser der Dauerhalt liegt gesichert im Halt-Ordner (halt_gesichert); am Laufende (auch nach
dem letzten Teil und nach Health) wird die volle Ablage erneut geprueft, ohne gesicherten Dauerhalt bleiben Marker und
Vorbehalte liegen (Ergebnis "ablage_weg"). "ok" nur, wenn die Ablage NACH dem Versand noch stimmt; ein erst vor dem
Health-Senden erkannter Verlust baut die Zeilen als Nicht-ok neu. Health nach eigenem Halt (auch ablage_weg) ist gewollt
(nie ok; ein zuvor verbundener Markt wird lokale_startsperre -> blocked/"euler_halt", ein nicht gelesener Markt
degraded/euler_ungeprueft, eine Ablehnung blocked mit eigenem Grund); ein fremder Halt (HALT-Eintrag, der nicht mit
"Euler-Aufrufer: " beginnt) verbietet Health auch nach dem eigenen Halt; Hinweis fuer 00: laut zoe_euler.health_row faellt die App bei blocked/euler_halt
NICHT auf room_ws zurueck - die Begruendung im Vertrag bitte angleichen.
Umleitungen (Runden 13-17): Ablageorte und feste Dateinamen werden ohne Link-Verfolgung geprueft (Zeichenkette:
VERBOTENE_TEILE, nur druckbares ASCII, kein 8.3-Kurzname, keine Komponente mit Punkt/Leerzeichen am Ende; dann lstat
je Komponente, realpath unter der Basis, eintrag_ok fuer Dateien: normale Datei, kein Reparse-Punkt, genau ein Link).
Vor jedem Netzaufruf und vor jeder Spool-Dateioperation nach einem Netzaufruf wird erneut geprueft; ein Verlust/Tausch
im Lauf setzt _PROZESS_HALT ("ablage_weg") und alarmiert. Restrisiko (bewusst, dokumentiert): ein Wettlauf zwischen
Pruefung und Zugriff (Millisekunden) durch jemanden, der GLEICHZEITIG und absichtlich in %LOCALAPPDATA% Ordner gegen
Junctions tauscht, ist ohne handle-basierte Dateioperationen nicht ganz auszuschliessen. Der Adapter (guard() in
zoe_euler) listet den Kontrollordner selbst, waehrend der ganzen Verbindung (bis 60 s), und liegt ausserhalb
dieser Pruefungen. Nicht-ASCII-Benutzerpfade (z. B.
"Zoë") machen die Ablage laut unzulaessig (Alarm ablage_unzulaessig, einrichten() wirft) - in EULER.md vermerken.

Ablageorte (Vorbedingung Oberchat/00 zu v7): Kontrollordner, eigener Halt-Ordner (NICHT darin, z. B.
%LOCALAPPDATA%\\zoe_euler_halt, nie Drive/UNC/Temp/Repo) und Spool-Ordner. Sie entstehen nur durch die bewusste
Ersteinrichtung einrichten(); fehlt einer, ist er kein echter Ordner oder nicht auflistbar -> "nicht_eingerichtet",
nichts wird angelegt (auch der Spool nicht: spool.anlegen=False). Halt-Orte sind GENAU zwei (HALT_ORTE):
Kontrollordner und Halt-Ordner, nie der Spool. Dauerhafter Halt = Existenz von HALT_DATEI oder des Lauf-Vorbehalts
VORBEHALT_DATEI in einem der beiden Halt-Orte (Inhalt egal, Gross-/Kleinschreibung egal) -> "halt_dauerhaft".
Der Lauf-Vorbehalt wird vor JEDEM euler_einmal und vor dem ersten Netzaufruf der Versandphase (Buendel, Health)
dauerhaft geschrieben (ohne ihn kein Leser und kein Netzaufruf) und erst entfernt, wenn das Raum- bzw. Versandende
geklaert ist: Raum sauber/Handsperre "lokal"/Halt gespeichert, Versand sauber beendet oder kein Netzaufruf erfolgt
(Marker nicht schreibbar). Nach Risiko-Signal oder verlorenem Marker bleibt er bewusst liegen. Bleibt er nach Absturz
liegen, startet der naechste Prozess nicht und alarmiert ("versand_ungeklaert" mit Marker, sonst "lauf_ungeklaert").
Buendelversand zusaetzlich nur mit AUSDRUECKLICHER Versandfreigabe versand_freigabe() is True (vor jedem Teil
geprueft, auch ohne Raeume); ein waehrend des Laufs von aussen gesetzter Halt verbietet Versand und Health. Geschrieben mit O_CREAT|O_EXCL + fsync vor
jedem weiteren Schritt, sobald euler_einmal etwas anderes als "verbunden" (mit Raumbeleg) bzw. die Handsperre
"lokal" liefert, nach 401/403/429 und bei verlorenem Versandmarker. Scheitert das Schreiben im Halt-Ordner:
Prozess-Halt + Ergebnis "blocked" bzw. am Laufende "halt_nicht_gespeichert" (Marker und Vorbehalte bleiben liegen,
solange kein Dauerhalt gesichert ist); nach Verlust des Lauf-Vorbehalts (vorbehalt_weg) kein Health. Kein Zeitablauf hebt einen Halt auf (die 24 h STATUS_HALTE_S betreffen nur
Bestaetigungsnachweise im Spool); aufheben nur ein Mensch: erst Handsperre im Kontrollordner, dann HALT_DATEI und
ggf. VORBEHALT_DATEI in BEIDEN Halt-Orten (Kontrollordner und Halt-Ordner) loeschen. Vollstaendige Reihenfolge an
EINER Stelle: Konstante AUFHEBEN (auch Adapter-Halt, Sendesperre, Versandmarker, Reparaturvorbehalt).

Ablauf eines kuenftigen Laufs (nur nach Freigabe Nesip/00, Codex-PASS, Rueckweg dokumentiert):
  1. Schalter: aktiv muss genau True sein, sonst Ende "aus" ohne jeden Dateizugriff.
     Prozess-Halt (Vorbedingung 00 zu a18f7c7): jedes Ergebnis ausser "verbunden" (ausser der
     Handsperre "lokal") setzt _PROZESS_HALT; jeder weitere lauf() in diesem Prozess endet sofort mit
     "prozess_halt", auch wenn der verschwundene Kontrollordner wieder auftaucht (Mensch prueft).
  2. PAUSE (pause_fn) -> Ende "pause" (auch waehrend des Laufs: kein weiterer Netzaufruf). Liegt
     sende_gesperrt.txt -> "sendesperre"; liegt der Versandmarker versand_laeuft.txt noch (Ende eines
     Versands ungeklaert) -> "versand_ungeklaert" + Alarm; offene Abwertung watch_reparatur.txt wird
     zuerst nachgeholt, scheitert sie -> "reparatur_noetig" + Alarm. 401/403/429 setzen zusaetzlich den
     Prozess-Halt (haelt auch, wenn Sperrdatei und Marker mit dem Ordner verschwinden).
  3. Eigene Laufsperre aufrufer.lock im Euler-Kontrollordner (Betriebssystem-Sperre, wird beim
     Prozessende frei). Zweiter Start -> "doppelstart". Zusaetzlich instanz.lock des Adapters und
     sender.lock der Ablage; die Windows-Aufgabe waere "IgnoreNew".
  4. Raumzuteilung NUR aus der Datei des Rasters (zuteilung.json im Euler-Ordner, nie im Ordner des
     alten Lesers; liegt zuteilung_pfad nicht genau im Kontrollordner -> "keine_zuteilung"/"zuteilung_ort" + Alarm,
     ohne zu lesen): hoechstens 6 min alt, Markt DE/FR, eindeutige room_id ueber alle Maerkte, eigene
     Creator zuerst, hoechstens max_raeume (Standard 1, bis das Kontingent belegt ist).
     HOST-1619: host_id/host_sec_uid gehen NUR aus einem Raumbeleg host_beleg der Zeile an open_room (genau die
     Schluessel host_id, host_sec_uid, market, room_id, creator_id, started_at; Markt, Raum, Creator und
     Sitzungsbeginn woertlich wie die Zeile, host_sec_uid == creator_id, host_id nur ASCII-Ziffern ohne fuehrende
     Null, hoechstens 20 Stellen). Fehlt der Beleg oder widerspricht er -> beide None (Geschenk "unknown", kein Gast
     verworfen); ein Formfehler im Beleg verwirft weder den Raum noch die Zuteilung. Keine Herleitung aus Geschenk,
     Handle oder flachen Feldern. Vorgesehen ist, dass der Raster den Beleg aus room_info derselben Sitzung
     erzeugt. STAND v37: Im Betrieb fuellt NOCH KEINE Quelle den Beleg (der Raster liest room_info nur im
     Speicher des alten Lesers, Feed und Profile haben keine numerische Host-ID). Bis eine belegte Quelle
     angebunden ist, bleibt jedes Geschenk "unknown"; v37 ist nur der Durchreichweg, keine Behebung von HOST-1619.
  5. Je Raum genau ein Leser ueber zoe_euler.EulerLauf + euler_einmal(..., enqueue=Ablage).
     enqueue legt nur lokal ab (euler_spool.Spool), meta watch_complete = room.watch_complete_lauf.
     Euler-Halt oder Ablehnung -> keine weiteren Raeume in diesem Lauf. Kein Rueckfall auf den alten Leser.
     Jedes Ergebnis ausser "verbunden" (auch euler_ungeprueft/unbekannt) beendet die Raumschleife.
     Nach euler_einmal zaehlt die Watchlist am LAUFENDE (room.watch_complete_lauf); ist sie unvollstaendig,
     werden die Buendel dieses Raums dauerhaft herabgesetzt (Spool.meta_herabsetzen).
  6. Vor JEDEM Netzaufruf (Buendel und Health) wird der Versandmarker dauerhaft geschrieben; ohne ihn
     kein Versand. Versand der offenen Buendel ueber euler_spool.sende_offene(spool, senden,
     vor_netz=...) NUR ohne Euler-Sperre, Sendesperre und Prozess-Halt; vor_netz prueft das vor jedem
     Teil erneut (Sperre waehrend des Versands stoppt). Sonst bleiben die Buendel liegen. senden ist die
     bestehende, autorisierte Sync-Funktion des Rasters (eingespeist, hier keine URL/kein Bearer).
     401/403/429 (beim Buendel- oder Health-Versand) -> dauerhafte Sendesperre sende_gesperrt.txt im
     Kontrollordner + alarm_fn (Stoppregel), danach kein Versand mehr, bis ein Mensch sie entfernt.
  7. Zustandsmeldung je Markt NUR mit versand_freigabe() is True (Festlegung Oberchat 23.12.: ohne Freigabe geht
     nichts raus, auch kein Health; der Grund bleibt lokal; v37: ein einmal nicht erteiltes True gilt fuer den
     ganzen Lauf, auch fuer Pakete) mit zoe_euler.health_row(..., importiert, abdeckung,
     sperre) und Versand
     ueber health_senden im selben Sync (auch bei Euler-Sperre als lokale_startsperre, damit die App auf
     room_ws zurueckfaellt; nie bei Sendesperre). "ok" nur, wenn import_ok UND jeder zugeteilte Raum der
     vollstaendigen Raster-Zuteilung (Sollmenge, auch die ueber der Raumgrenze) in DIESEM Lauf ein
     vollstaendig bestaetigtes Buendel hat (meta market/room_id/lauf).
Rueckweg: --aktiv weglassen bzw. Aufgabe nicht anlegen/deaktivieren, oder GESPERRT.txt im Euler-
Kontrollordner. Die App faellt nach 60 min bzw. bei lokale_startsperre auf room_ws zurueck. Offene
Buendel bleiben lokal liegen (harmlos).

Dependencies: nur Standardbibliothek + euler_spool (+ zoe_euler, wird eingespeist).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import stat
import sys
import time
from pathlib import Path

import euler_spool as S

ZUTEILUNG_V = 1
ZUTEILUNG_MAX_ALTER_MS = 6 * 60_000
MAX_RAEUME_STANDARD = 1
MAX_RAEUME_HART = 4
MAX_ZUTEILUNG = 500                  # laengere Zuteilung = Formfehler (Sollmenge wird nie gekuerzt)
_PROZESS_HALT = None                 # Halt im laufenden Prozess (Kontrollordner kann verschwunden sein)
ROOM_RE = re.compile(r"^\d{1,32}$")
UID_RE = re.compile(r"^[A-Za-z0-9_.-]{1,128}$")
HANDLE_RE = re.compile(r"^[a-z0-9_.]{1,64}$")
HOST_ID_RE = re.compile(r"[1-9][0-9]{0,19}", re.ASCII)      # wie zoe_euler.digits(host_id, 20), ohne "0"
HOST_BELEG_SCHLUESSEL = frozenset(("host_id", "host_sec_uid", "market", "room_id", "creator_id", "started_at"))
SCHWERE = {"verbunden": 0, "euler_ungeprueft": 1, "lokale_startsperre": 2, "euler_abgelehnt": 3}


MESS_KENNUNG = ("market", "room_id", "source", "measured_at", "creator_id")   # Kennung, kein Messwert


def ohne_likes(teile):
    """OHNE-LIKES-1450 (Nesip: "Likes brauchen wir nicht"): likes_total aus allen Messzeilen entfernen; eine Zeile ohne
    verbleibenden Messwert (nur Kennung oder nur None) wird nicht abgelegt. viewers_now/viewers_total (auch 0) und
    Ereignisse (Supporter-Besuche, Geschenke) bleiben unveraendert. Liefert die Teile (gleicher Typ) oder None, wenn
    nichts abzulegen bleibt. Form und Grenzen prueft weiterhin der Spool (teile_pruefen)."""
    if not isinstance(teile, (tuple, list)):
        return teile                                  # Formfehler meldet der Spool wie bisher
    out = []
    for t in teile:
        if not (isinstance(t, dict) and len(t) == 1):
            out.append(t)
            continue
        (art, zeilen), = t.items()
        if art != "metrics" or not isinstance(zeilen, list):
            out.append(t)
            continue
        neu = []
        for z in zeilen:
            if not isinstance(z, dict):
                neu.append(z)
                continue
            rest = {k: v for k, v in z.items() if k != "likes_total"}
            if any(v is not None for k, v in rest.items() if k not in MESS_KENNUNG):
                neu.append(rest)                      # mindestens ein Messwert bleibt (0 zaehlt)
        if neu:
            out.append({art: neu})
    if not out:
        return None
    return tuple(out) if isinstance(teile, tuple) else out


def lieferung_wie_spool_gueltig(teile, meta) -> bool:
    """Dieselben reinen Pruefungen, mit denen Spool.enqueue die Lieferung in v32 ablehnte: Struktur und Grenzen
    (teile_pruefen), Metadaten, JSON ohne NaN/Inf (_kanonisch, allow_nan=False) und Buendelgroesse (Kopf mit einer
    19-stelligen Zeitmarke wie _ns_monoton). False -> die enqueue-Huelle lehnt verbindlich ab (nie ungefiltert ablegen)."""
    try:
        t, z = S.teile_pruefen(teile)
        m = S.meta_pruefen(meta)
        bid = S._hash(t)
        kopf = {"v": S.VERSION, "id": bid, "angelegt_ns": 10 ** 18, "meta": m, "zaehler": z, "teile": t}
        return len(S._kanonisch({**kopf, "pruefsumme": S._hash(kopf)})) <= S.MAX_BYTES_BUENDEL
    except Exception:                                 # noqa: BLE001 - jede Abweichung: wie bisher im Spool scheitern
        return False


def _spool_orte_da(spool) -> bool:
    """Pruefer v35 P3-2: nur die drei Spool-Orte (wie Spool.enqueue in v32, nie Kontroll- oder Halt-Ordner), ohne
    Umleitung; einmal nach 0,1 s wiederholt (Scanner), ohne Nebenwirkung."""
    def da() -> bool:
        return _sicher(lambda: all(os.path.isdir(o) for o in (spool.ordner, spool.offen, spool.quar))
                       and spool._ort_unveraendert() is None, False)
    if da():
        return True
    time.sleep(0.1)
    return da()


class ZuteilungFehler(ValueError):
    pass


ZUTEILUNG_NAME = "zuteilung.json"
ZUTEILUNG_MAX_BYTES = 1_000_000      # 500 Raeume passen weit hinein; groesser = Formfehler


def _lesen_ohne_umleitung(p: Path) -> bytes:
    """Datei lesen, ohne einem Symlink/Reparse-Punkt zu folgen (Windows: FILE_FLAG_OPEN_REPARSE_POINT, danach
    Attribute am Handle pruefen). Fehlt die Datei: FileNotFoundError. Umleitung/kein normales File: OSError."""
    if os.name != "nt":
        fd = os.open(p, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    else:
        import ctypes
        import msvcrt
        from ctypes import wintypes

        class _Info(ctypes.Structure):
            _fields_ = [("attr", wintypes.DWORD), ("c", wintypes.FILETIME), ("a", wintypes.FILETIME),
                        ("w", wintypes.FILETIME), ("vol", wintypes.DWORD), ("gh", wintypes.DWORD),
                        ("gl", wintypes.DWORD), ("links", wintypes.DWORD), ("ih", wintypes.DWORD),
                        ("il", wintypes.DWORD)]
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
                                    wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
        k32.CreateFileW.restype = wintypes.HANDLE
        k32.GetFileInformationByHandle.argtypes = [wintypes.HANDLE, ctypes.POINTER(_Info)]
        k32.GetFileInformationByHandle.restype = wintypes.BOOL
        k32.CloseHandle.argtypes = [wintypes.HANDLE]
        for versuch in range(4):
            h = k32.CreateFileW(str(p), 0x80000000, 0x7, None, 3, 0x00200000 | 0x80, None)   # GENERIC_READ
            if h is not None and h != wintypes.HANDLE(-1).value:
                break
            err = ctypes.get_last_error()
            if err in (2, 3):
                raise FileNotFoundError("zuteilung")
            if err not in (5, 32) or versuch == 3:           # Zugriff verweigert/Teilungskonflikt: kurz wiederholen
                raise OSError("zuteilung_oeffnen")
            time.sleep(0.05)
        try:
            info = _Info()
            if not k32.GetFileInformationByHandle(h, ctypes.byref(info)):
                raise OSError("zuteilung_info")
            if info.attr & (0x400 | 0x10) or info.links != 1:    # REPARSE_POINT, Ordner, Hardlink: nie lesen
                raise OSError("zuteilung_umleitung")
            fd = msvcrt.open_osfhandle(h, os.O_RDONLY)          # uebernimmt den Handle
        except BaseException:
            k32.CloseHandle(h)
            raise
    try:
        f = os.fdopen(fd, "rb")
    except BaseException:
        os.close(fd)
        raise
    with f:
        return f.read(ZUTEILUNG_MAX_BYTES + 1)


def _zuteilung_ort_ok(pfad, kontroll_ordner=None) -> bool:
    """Nur Datei zuteilung.json; Ordner erst per Zeichenkette (VERBOTENE_TEILE, Basis), dann ohne Junction.
    Mit kontroll_ordner: die Datei muss genau dort liegen. Kein Dateizugriff an einem unzulaessigen Ort."""
    try:
        p = Path(os.path.abspath(pfad))
        if p.name.casefold() != ZUTEILUNG_NAME:
            return False
        if kontroll_ordner is not None and \
                os.path.normcase(str(p.parent)) != os.path.normcase(os.path.abspath(kontroll_ordner)):
            return False
        o = S.Spool(p.parent)
        o._ordner_pruefen()
        o._keine_umleitung()
        try:
            st = os.lstat(p)                                  # Eintrag selbst, ohne Verfolgung
        except FileNotFoundError:
            return True
        return not (getattr(st, "st_file_attributes", 0) & 0x400 or stat.S_ISLNK(st.st_mode)
                    or not stat.S_ISREG(st.st_mode) or st.st_nlink != 1)
    except (OSError, S.SpoolFehler, ValueError, TypeError):
        return False


def zuteilung_schreiben(pfad: Path, raeume: list, jetzt_ms: int) -> None:
    """Fuer die spaetere Raster-Anbindung (Entwurf): atomar, ohne Handles im Log.
    Nur zuteilung.json an zugelassenem Ort (nie im Ordner des alten Lesers, nie ueber eine Junction)."""
    if not _zuteilung_ort_ok(pfad):
        raise ValueError("zuteilung_ort")
    daten = json.dumps({"v": ZUTEILUNG_V, "erzeugt_ms": int(jetzt_ms), "raeume": raeume},
                       ensure_ascii=True, sort_keys=True).encode("ascii")
    S._atomar_schreiben(Path(pfad), daten)


def host_aus_beleg(r: dict) -> tuple:
    """HOST-1619: (host_id, host_sec_uid) nur aus einem vollstaendigen, widerspruchsfreien Raumbeleg derselben
    Sitzung; sonst (None, None). Nie eine Ausnahme (ein kaputter Beleg legt die Zuteilung nicht still)."""
    try:
        b = r.get("host_beleg")
        if not (isinstance(b, dict) and set(b) == HOST_BELEG_SCHLUESSEL):
            return None, None
        hid, hsec = b["host_id"], b["host_sec_uid"]
        if not (type(hid) is str and HOST_ID_RE.fullmatch(hid)):
            return None, None
        if not all(type(b[k]) is str and b[k] == r[k] for k in ("market", "room_id", "creator_id", "started_at")):
            return None, None
        if not (type(hsec) is str and hsec == r["creator_id"]):
            return None, None
        return hid, hsec
    except Exception:                                  # noqa: BLE001 - jeder Fehler: keine Hostzuordnung
        return None, None


def _ohne_doppelte_schluessel(paare):
    """Uebernahme v37 (00, Hinweis 02/Oberchat): doppelte JSON-Schluessel (auch im host_beleg) sind mehrdeutig ->
    ValueError, damit gilt die ganze Zuteilung als unlesbar (fail-closed, kein Raum, kein Beleg)."""
    d = {}
    for k, v in paare:
        if k in d:
            raise ValueError("doppelter_schluessel")
        d[k] = v
    return d


def zuteilung_lesen(pfad: Path, jetzt_ms: int, *, max_raeume=MAX_RAEUME_STANDARD,
                    max_alter_ms=ZUTEILUNG_MAX_ALTER_MS) -> list[dict]:
    """Streng pruefen; jeder Formfehler -> ZuteilungFehler (kein Raum). Eigene zuerst, je room_id einmal.
    max_raeume=None: vollstaendige Liste (Sollmenge), sonst Leserauswahl (hoechstens MAX_RAEUME_HART)."""
    if max_raeume is not None:
        max_raeume = max(0, min(int(max_raeume), MAX_RAEUME_HART))
    try:
        roh = _lesen_ohne_umleitung(Path(pfad))
        if len(roh) > ZUTEILUNG_MAX_BYTES:
            raise ValueError("zuteilung_gross")
        x = json.loads(roh.decode("ascii"), object_pairs_hook=_ohne_doppelte_schluessel)
    except FileNotFoundError:
        return []
    except (OSError, ValueError, RecursionError):
        raise ZuteilungFehler("zuteilung_unlesbar") from None
    if not (isinstance(x, dict) and x.get("v") == ZUTEILUNG_V and S._ganz(x.get("erzeugt_ms"))
            and isinstance(x.get("raeume"), list) and len(x["raeume"]) <= MAX_ZUTEILUNG):
        raise ZuteilungFehler("zuteilung_form")
    alter = jetzt_ms - x["erzeugt_ms"]
    if alter < -60_000 or alter > min(max_alter_ms, ZUTEILUNG_MAX_ALTER_MS):
        raise ZuteilungFehler("zuteilung_alt")
    out, gesehen = [], set()
    for r in x["raeume"]:
        if not (isinstance(r, dict) and r.get("market") in ("DE", "FR")
                and isinstance(r.get("room_id"), str) and ROOM_RE.match(r["room_id"])
                and isinstance(r.get("creator_id"), str) and UID_RE.match(r["creator_id"])
                and isinstance(r.get("handle"), str) and HANDLE_RE.match(r["handle"])
                and isinstance(r.get("started_at"), str) and isinstance(r.get("eigen"), bool)):
            raise ZuteilungFehler("raum_form")
        if r["room_id"] in gesehen:
            continue                                  # hoechstens ein Leser je room_id, auch ueber Maerkte
        gesehen.add(r["room_id"])
        zeile = {k: r[k] for k in ("market", "room_id", "creator_id", "handle", "started_at", "eigen")}
        zeile["host_id"], zeile["host_sec_uid"] = host_aus_beleg(r)      # HOST-1619: nur belegt, sonst None
        out.append(zeile)
    out.sort(key=lambda r: (not r["eigen"],))         # stabil: eigene zuerst, sonst Raster-Reihenfolge
    return out if max_raeume is None else out[:max_raeume]


ROOMINFO_DATEI = "roominfo_typen.json"
ROOMINFO_TYPEN = frozenset(("null", "bool", "int", "float", "str", "list", "dict", "anders"))
ROOMINFO_FORMEN = frozenset(("objekt", "json_text", "objekt_kein_objekt", "json_text_kein_objekt", "zu_gross",
                             "unlesbar", "fehler"))


def roominfo_festhalten(kontroll_ordner, typen, markt, pfade) -> bool:
    """ROOMINFO-DIAGNOSE: zaehlt je Markt (pfad, typ)-Paare und Formen in kontroll_ordner/roominfo_typen.json.
    Nur Pfade aus der festen Liste des Adapters, nur feste Typnamen; nie Werte, nie Raum/Handle. Wirft nie."""
    try:
        if markt not in ("DE", "FR") or not isinstance(typen, dict):
            return False
        form = typen.get("_form")
        paare = [(k, v) for k, v in typen.items() if k != "_form"]
        if form not in ROOMINFO_FORMEN or any(k not in pfade or v not in ROOMINFO_TYPEN for k, v in paare):
            return False                               # Unerwartetes nie ablegen
        if not _kein_reparse(Path(kontroll_ordner)):
            return False
        ziel = Path(kontroll_ordner) / ROOMINFO_DATEI
        try:
            alt = json.loads(_lesen_ohne_umleitung(ziel).decode("ascii"))
        except FileNotFoundError:
            alt = {}
        if not (isinstance(alt, dict) and alt.get("v") in (None, 1)):
            return False
        roh = alt.get("maerkte") if isinstance(alt.get("maerkte"), dict) else {}

        def zahl(x):
            return x if type(x) is int and 0 <= x < 10 ** 9 else 0

        def bereinigt(mm):
            """nur erlaubtes Schema: feste Formen, feste pfad=typ-Paare, ganze Zaehler; alles andere faellt weg"""
            mm = mm if isinstance(mm, dict) else {}
            fo = mm.get("formen") if isinstance(mm.get("formen"), dict) else {}
            fe = mm.get("felder") if isinstance(mm.get("felder"), dict) else {}
            return {"nachrichten": zahl(mm.get("nachrichten")),
                    "formen": {k: zahl(v) for k, v in fo.items() if isinstance(k, str) and k in ROOMINFO_FORMEN},
                    "felder": {k: zahl(v) for k, v in fe.items() if isinstance(k, str)
                               and k.rpartition("=")[0] in pfade and k.rpartition("=")[2] in ROOMINFO_TYPEN}}
        maerkte = {k: bereinigt(roh.get(k)) for k in ("DE", "FR") if k in roh or k == markt}
        mk = maerkte[markt]
        mk["nachrichten"] += 1
        mk["formen"][form] = mk["formen"].get(form, 0) + 1
        for k, v in paare:
            mk["felder"][k + "=" + v] = mk["felder"].get(k + "=" + v, 0) + 1
        daten = json.dumps({"v": 1, "maerkte": maerkte}, ensure_ascii=True, sort_keys=True).encode("ascii")
        S._atomar_schreiben(ziel, daten)
        return True
    except Exception:                                  # noqa: BLE001 - Diagnose darf den Lauf nie stoeren
        return False


# ANBIETERFEHLER-0445: feste Listen fuer die lokale Statusdiagnose (gleich zoe_euler, hier unabhaengig vom Import)
STATUS_KLASSEN_LOKAL = ("status_state_unbekannt", "status_code_unbekannt", "fehlertyp", "disconnect_ohne_ende",
                        "feld_error", "feld_5xx", "text_serverfehler", "steuer_data", "wartung_state", "wartung_data",
                        "wartung_fehlertext", "steuer_fehlertext")
STATUS_GRUPPEN_LOKAL = ("status", "disconnect", "fehlertyp", "heartbeat", "workerInfo", "webcast", "rahmen", "sonstige")
STATUS_FELDER_LOKAL = ("code", "status", "status_code", "statusCode", "httpStatus", "errorCode", "error",
                       "errorMessage", "state", "reason", "message", "data", "statusText", "detail", "listeneintrag",
                       "typ", "sonstiges")


def _versandrest_archivieren(kontroll_ordner: Path, halt_ordner: Path) -> bool:
    """out56 Punkt 3: Versandmarker und Lauf-Vorbehalt nach einem Versandabsturz archivieren (nie loeschen).
    Nur aufrufen, wenn kein anderer Halt liegt. True, wenn danach weder Marker noch Vorbehalt liegen."""
    import stat as _st
    try:
        vorhanden = []
        for ordner in (kontroll_ordner, halt_ordner):
            for name in (VERSANDMARKER, VORBEHALT_DATEI):
                p = ordner / name
                if not os.path.lexists(p):
                    continue
                st = os.lstat(p)
                # nur eine gewoehnliche Datei; Umleitungen (Junction, Link, Ordner) nie anfassen -> wie bisher anhalten
                if not _st.S_ISREG(st.st_mode) or getattr(st, "st_file_attributes", 0) & 0x400:
                    return False
                vorhanden.append((ordner, name, p))
        if not vorhanden:
            return True
        # out57 Punkt 5: eindeutiger Ordner (Zeit plus Zufall), nie wiederverwenden, nie ein Ziel ueberschreiben
        ziel = kontroll_ordner / "archiv_versand" / (time.strftime("%Y%m%d_%H%M%S", time.gmtime())
                                                       + "_" + os.urandom(4).hex())
        ziel.mkdir(parents=True, exist_ok=False)
        for ordner, name, p in vorhanden:
            neu = ziel / f"{ordner.name}__{name}"
            if os.path.lexists(neu):
                return False
            os.replace(p, neu)
        return not any(os.path.lexists(o / n) for o in (kontroll_ordner, halt_ordner)
                       for n in (VERSANDMARKER, VORBEHALT_DATEI))
    except OSError:
        return False


def lesezeit_festhalten(kontroll_ordner, markt, messung, *, sperre=None):
    """Nur lokal unter der Laufsperre. Maximal 576 Messfenster, keine Rohdaten oder IDs."""
    if sperre is None:
        eigene = Laufsperre(Path(kontroll_ordner))
        if not eigene.nehmen():
            return False
        try:
            return lesezeit_festhalten(kontroll_ordner, markt, messung, sperre=eigene)
        finally:
            eigene.freigeben()
    if sperre.fd is None or sperre.spool_hilfe.ordner != Path(kontroll_ordner):
        return False
    ziel = Path(kontroll_ordner) / "lesezeit.json"
    if not _kein_reparse(ziel.parent) or not isinstance(messung, dict):
        return False

    def zeile(m, werte):
        if m not in ("DE", "FR"):
            raise ValueError("markt")
        daten = {"markt": m}
        for feld in ("start_utc_ms", "lesen_ms", "erstbeleg_ms", "letzter_beleg_ms", "belege", "mitglied", "geschenk"):
            wert = werte[feld]
            if wert is None and feld in ("erstbeleg_ms", "letzter_beleg_ms"):
                daten[feld] = None
            elif type(wert) is int and 0 <= wert <= (10**13 if feld == "start_utc_ms" else 10**8):
                daten[feld] = wert
            else:
                raise ValueError("messwert")
        quelle, art = werte.get("abweichung_quelle"), werte.get("abweichung_art")
        if (type(quelle) is str and quelle in ("status", "webcast", "beleg") and type(art) is str
                and art in ("zahl_exakt", "text_anders", "zahl_anders", "text_rundungsbild", "zahl_null", "text_null",
                            "zahl_rundungsbild", "null", "format")):
            daten.update(abweichung_quelle=quelle, abweichung_art=art)
            gruppe, stellen = werte.get("gruppe"), werte.get("stellen")
            if type(gruppe) is str and gruppe in ("status", "Gift", "Member", "RoomUserSeq", "Like",
                                                "Chat", "Battle", "Link", "MultiGuest", "sonstige"):
                daten["gruppe"] = gruppe
            if type(stellen) is int and 0 <= stellen <= 33:
                daten["stellen"] = stellen
            for name in ("info_soll", "info_ist"):
                if name in werte and (werte[name] is None or type(werte[name]) is bool):
                    daten[name] = werte[name]
        # ANBIETERFEHLER-0445: Statusdiagnose nur aus festen Listen, ohne Werte
        klasse = werte.get("status_klasse")
        if type(klasse) is str and klasse in STATUS_KLASSEN_LOKAL:
            daten["status_klasse"] = klasse
            for feld, erlaubt in (("status_gruppe", STATUS_GRUPPEN_LOKAL), ("status_feld", STATUS_FELDER_LOKAL),
                                  ("status_werttyp", ("text", "zahl", "struktur", "keiner"))):
                if type(werte.get(feld)) is str and werte[feld] in erlaubt:
                    daten[feld] = werte[feld]
            for feld, oben in (("status_ebene", 11), ("status_laenge", 64)):
                if type(werte.get(feld)) is int and 0 <= werte[feld] <= oben:
                    daten[feld] = werte[feld]
            for feld in ("status_nutzdaten", "status_voruebergehend"):
                if type(werte.get(feld)) is bool:
                    daten[feld] = werte[feld]
        return daten

    try:
        alt = json.loads(_lesen_ohne_umleitung(ziel).decode("ascii"))
    except FileNotFoundError:
        alt = []
    if not isinstance(alt, list) or len(alt) > 576:
        return False
    neu = [zeile(x["markt"], x) for x in alt[-575:]]
    neu.append(zeile(markt, messung))
    S._atomar_schreiben(ziel, json.dumps(neu, separators=(",", ":")).encode("ascii"))
    return True


class Laufsperre:
    def __init__(self, ordner: Path):
        self.spool_hilfe = S.Spool(ordner)            # gleiche Sperrmechanik und Ortspruefung
        self.fd = None
        self.fehler = False                            # True: Eintrag unzulaessig oder nicht oeffenbar (kein Doppelstart)

    def nehmen(self) -> bool:
        """Nur in einem BESTEHENDEN Kontrollordner (kein stilles Neuanlegen im Betrieb)."""
        try:
            self.spool_hilfe._ordner_pruefen()
            if not os.path.isdir(self.spool_hilfe.ordner):
                return False
            if not S.eintrag_ok(self.spool_hilfe.ordner / "aufrufer.lock"):
                self.fehler = True
                return False
            self.fd = self.spool_hilfe._sperre("aufrufer.lock", 0)
        except (OSError, S.SpoolFehler):
            self.fd = None
            self.fehler = True
        return self.fd is not None

    def freigeben(self) -> None:
        S.Spool._freigeben(self.fd)
        self.fd = None


SENDESPERRE = "sende_gesperrt.txt"     # 401/403/429: dauerhaft, nur ein Mensch entfernt sie nach Pruefung
VERSANDMARKER = "versand_laeuft.txt"   # VOR jedem Netzaufruf geschrieben, nach sauberem Ende entfernt;
                                       # liegt er beim Start noch: Ende ungeklaert -> kein Versand (Mensch)
REPARATUR = "watch_reparatur.txt"      # Reparaturvorbehalt je gelesenem Raum (lauf room_id je Zeile)
HALT_DATEI = "EULER_AUFRUFER_HALT"     # dauerhafter Halt: allein die EXISTENZ zaehlt, Inhalt egal;
                                       # liegt in Kontrollordner UND eigenem Halt-Ordner; nur ein Mensch loescht


VORBEHALT_DATEI = "EULER_LAUF_VORBEHALT"  # vor jedem euler_einmal; nur nach sauberem Raumende entfernt.
                                        # Liegt er beim Start noch (Absturz, Halt nicht speicherbar) -> Halt.
HALT_ORTE = ("kontroll_ordner", "halt_ordner")  # Halt und Vorbehalt liegen NUR hier (nie im Spool)
_GRUND_RE = re.compile(r"^[a-z0-9_]{1,40}$")


def _grund(x) -> str:
    x = str(x or "")
    return x if _GRUND_RE.match(x) else "unbekannt"


def _getrennt(kontroll_ordner, halt_ordner, spool_ordner) -> bool:
    k, h, s = (Path(os.path.abspath(x)) for x in (kontroll_ordner, halt_ordner, spool_ordner))
    for a, b in ((h, k), (k, h), (h, s), (s, h)):
        if a == b or b in a.parents:
            return False
    return True


def _kein_reparse(o) -> bool:
    """Ordner selbst und alle bestehenden Eltern ohne Junction/Symlink (wie Spool._keine_umleitung)."""
    try:
        S.Spool(o)._keine_umleitung()
        st = os.lstat(o)
        return not (getattr(st, "st_file_attributes", 0) & 0x400 or os.path.islink(o))
    except (OSError, S.SpoolFehler):
        return False


AUFHEBEN = r"""Halt aufheben (nur ein Mensch, nach Pruefung der Ursache), in dieser Reihenfolge:
  1. Handsperre setzen: GESPERRT.txt mit eigenem Text im Euler-Kontrollordner anlegen, vorgesehen
     %LOCALAPPDATA%\zoe_euler\GESPERRT.txt; eine dort vorhandene automatische GESPERRT.txt (Kopf
     "Euler <Zeit>: <Grund>") durch eigenen Text ersetzen. Die GESPERRT.txt des alten Lesers in
     %LOCALAPPDATA%\zoe_live_raster\GESPERRT.txt bleibt unberuehrt: weder ersetzen noch loeschen noch verschieben
     (der Code kann diesen Ordner nie als Ablage verwenden, euler_spool.VERBOTENE_TEILE).
  2. Adapter-Halt loesen: versuche.json.halt entfernen UND pruefung_noetig im Versuchsbuch zuruecksetzen;
     liegengebliebene instanz.lock und versuche.json.lock nur entfernen, wenn kein Prozess laeuft (EULER.md).
  3. EULER_AUFRUFER_HALT und EULER_LAUF_VORBEHALT in BEIDEN Halt-Orten loeschen (Kontrollordner und Halt-Ordner).
  4. sende_gesperrt.txt (nach 401/403/429) und versand_laeuft.txt (ungeklaertes Versandende) nach Pruefung loeschen.
  5. watch_reparatur.txt: nur loeschen, wenn die genannten Buendel geprueft/abgewertet sind (sonst reparatur_noetig).
  6. Den bisherigen Prozess beenden (der Prozess-Halt _PROZESS_HALT gilt bis zum Prozessende) und erst danach
     neu starten.
  7. Zuletzt die in Schritt 1 gesetzte Handsperre entfernen (vorgesehen %LOCALAPPDATA%\zoe_euler\GESPERRT.txt,
     sonst die GESPERRT.txt im eingestellten Euler-Kontrollordner; nie die des alten Lesers). Der naechste Lauf in
     einem NEUEN Prozess startet dann normal.
Halt von Hand: EULER_AUFRUFER_HALT mit eigenem Text (oder GESPERRT.txt) anlegen, nie eine automatische Halt-Datei
("Euler-Aufrufer: ...") kopieren.
Nie ueber Zeitablauf: Halt, Vorbehalt, Sendesperre und Versandmarker hebt kein Code selbst auf. Nur
watch_reparatur.txt raeumt der naechste Start selbst ab, nachdem er die Abwertung nachgeholt hat."""


def einrichten(kontroll_ordner, halt_ordner, spool_ordner) -> None:
    """Bewusste Ersteinrichtung (eigener Schritt, nie im Lauf): legt die drei Ablageorte an.
    Der Halt-Ordner darf weder im Kontrollordner noch im Spool liegen (und umgekehrt).
    Das Versuchsbuch des Adapters (versuche.json im Kontrollordner) legt dieser Schritt NICHT an; ohne es meldet der
    Adapter lokale_startsperre/euler_halt (fail-closed). Es gehoert zur Einrichtung durch 00 (VersuchsBuch)."""
    if not _getrennt(kontroll_ordner, halt_ordner, spool_ordner):
        raise ValueError("halt_ordner_getrennt_halten")
    for x in (kontroll_ordner, halt_ordner, spool_ordner):
        S.Spool(x)._ordner_pruefen()                  # nur lokale, zugelassene Platte
        if not _kein_reparse(Path(x).parent if not os.path.lexists(x) else x):
            raise ValueError("ordner_unzulaessig")
        Path(x).mkdir(parents=True, exist_ok=True)
    for u in ("offen", "quarantaene"):
        (Path(spool_ordner) / u).mkdir(exist_ok=True)


def _ablage_ok(kontroll_ordner, halt_ordner, spool_ordner) -> bool:
    """Alle drei Orte: getrennt, zugelassen, bestehend, echter Ordner ohne Junction, auflistbar. Sonst kein Start."""
    try:
        if not _getrennt(kontroll_ordner, halt_ordner, spool_ordner):
            return False
        for o in (kontroll_ordner, halt_ordner, spool_ordner, Path(spool_ordner) / "offen",
                  Path(spool_ordner) / "quarantaene"):
            S.Spool(o)._ordner_pruefen()
            if not _kein_reparse(o) or not os.path.isdir(o):
                return False
            os.listdir(o)
        return True
    except (OSError, S.SpoolFehler):
        return False


def _nicht_eingerichtet_alarm(kontroll_ordner, halt_ordner, spool_ordner):
    """Alarmgrund oder None (nie eingerichtet: kein Ort vorhanden). Unzulaessiger Ort: Alarm ohne Dateizugriff.
    Liegt einer der drei Orte noch vor, war die Ablage eingerichtet: Ort verschwunden/unlesbar -> Alarm."""
    orte = (kontroll_ordner, halt_ordner, spool_ordner)
    try:
        for o in orte:
            S.Spool(o)._ordner_pruefen()                     # nur Zeichenketten
        if not _getrennt(*orte):
            return "ablage_unzulaessig"
    except (S.SpoolFehler, OSError, ValueError, TypeError):
        return "ablage_unzulaessig"
    if any(_sicher(lambda o=o: os.path.lexists(o), True) for o in orte):   # lstat: folgt keiner Junction
        return "nicht_eingerichtet"
    return None


def _halt_liegt(*ordner, mit_vorbehalt: bool = True) -> bool:
    """Halt, wenn in irgendeinem Halt-Ort ein Eintrag HALT_DATEI (beim Start auch VORBEHALT_DATEI) liegt (Gross-/
    Kleinschreibung egal, Datei/Ordner/unlesbar egal). Fehler beim Auflisten gelten als Halt (fail-closed).
    Innerhalb des eigenen Laufs (unter aufrufer.lock) zaehlt der EIGENE Vorbehalt nicht: mit_vorbehalt=False."""
    namen = {HALT_DATEI.casefold()} | ({VORBEHALT_DATEI.casefold()} if mit_vorbehalt else set())
    if not all(_kein_reparse(o) for o in ordner):
        return True                                   # Junction/Umleitung: nicht auflisten, gilt als Halt
    try:
        return any(n.casefold() in namen for o in ordner for n in os.listdir(o))
    except OSError:
        return True


def _halt_datei_anlegen(pfad: Path, grund: str) -> None:
    fd = os.open(pfad, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o600)
    try:
        os.write(fd, ("Euler-Aufrufer: " + _grund(grund) + "\n").encode("ascii"))
        os.fsync(fd)
    finally:
        os.close(fd)


def _dauerhaft_schreiben(kontroll_ordner: Path, halt_ordner: Path, name: str, grund: str) -> bool:
    """Datei im Halt-Ordner (Pflicht) und, falls vorhanden, im Kontrollordner. Ordner werden nie angelegt.
    True nur, wenn sie im Halt-Ordner dauerhaft liegt (auch wenn sie dort schon lag)."""
    ok = False
    for o, pflicht in ((halt_ordner, True), (kontroll_ordner, False)):
        try:
            if not _kein_reparse(o) or not os.path.isdir(o):
                continue                              # nie durch eine Umleitung schreiben
            _halt_datei_anlegen(Path(o) / name, grund)
            ok = ok or pflicht
        except FileExistsError:
            ok = ok or pflicht
        except OSError:
            continue
    return ok


def _halt_dauerhaft(kontroll_ordner: Path, halt_ordner: Path, grund: str) -> bool:
    return _dauerhaft_schreiben(kontroll_ordner, halt_ordner, HALT_DATEI, grund)


def _vorbehalt_setzen(kontroll_ordner: Path, halt_ordner: Path) -> bool:
    return _dauerhaft_schreiben(kontroll_ordner, halt_ordner, VORBEHALT_DATEI, "lauf")


def _vorbehalt_entfernen(kontroll_ordner: Path, halt_ordner: Path) -> bool:
    """Nur nach sauberem Raumende. Scheitert das Entfernen, bleibt der Vorbehalt = naechster Start haelt.
    Fehlt der Halt-Ordner (oder ist er umgeleitet), wird nichts entfernt: False."""
    if not (_kein_reparse(halt_ordner) and os.path.isdir(halt_ordner)):
        return False
    ok = True
    for o in (halt_ordner, kontroll_ordner):
        p = Path(o) / VORBEHALT_DATEI
        if os.path.lexists(o) and not _kein_reparse(o):
            ok = False                                # nie durch eine Umleitung loeschen
            continue
        for versuch in range(3):
            try:
                p.unlink()
                break
            except FileNotFoundError:
                break
            except PermissionError:
                if versuch == 2:
                    ok = False
                time.sleep(0.05)
            except OSError:
                ok = False
                break
    return ok


def _sendesperre_setzen(ordner: Path, grund: str) -> None:
    pfad = Path(ordner) / SENDESPERRE
    try:
        if _kein_reparse(ordner) and os.path.isdir(ordner) and not os.path.lexists(pfad):
            S._atomar_schreiben(pfad, ("Euler-Versand gesperrt: " + str(grund) + "\n").encode("ascii", "replace"))
    except OSError:
        pass                                     # der dauerhafte Halt im Halt-Ordner sperrt trotzdem


def _marker_entfernen(pfad: Path) -> bool:
    if not _kein_reparse(Path(pfad).parent) or not S.eintrag_ok(pfad):
        return False                                   # nie durch eine Umleitung loeschen; Eintrag bleibt
    for versuch in range(3):
        try:
            pfad.unlink()
            return True
        except FileNotFoundError:
            return True
        except PermissionError:                  # Scanner/Indexer: kurz wiederholen
            if versuch == 2:
                return False
            time.sleep(0.05)
        except OSError:
            return False
    return False


def _reparatur_zeilen(ordner: Path) -> list:
    pfad = ordner / REPARATUR
    if not os.path.lexists(pfad):
        return []
    if not S.eintrag_ok(pfad):
        raise OSError("reparatur_eintrag")             # Umleitung/Hardlink: nicht lesen, Reparatur noetig
    return [z for z in pfad.read_text(encoding="ascii").splitlines() if z.strip()]


def _reparatur_merken(ordner: Path, lauf_id: str, room_id: str) -> bool:
    try:
        zeilen = _reparatur_zeilen(ordner) + [f"{lauf_id} {room_id}"]
        S._atomar_schreiben(ordner / REPARATUR, ("\n".join(zeilen) + "\n").encode("ascii"))
        return True
    except (OSError, ValueError):
        return False


def _reparatur_entfernen(ordner: Path, lauf_id: str, room_id: str) -> bool:
    try:
        zeilen = [z for z in _reparatur_zeilen(ordner) if z != f"{lauf_id} {room_id}"]
        if zeilen:
            S._atomar_schreiben(ordner / REPARATUR, ("\n".join(zeilen) + "\n").encode("ascii"))
            return True
        return _marker_entfernen(ordner / REPARATUR)
    except (OSError, ValueError):
        return False


def _reparatur_ausfuehren(ordner: Path, spool: S.Spool) -> bool:
    """Ausstehende Vorbehalte/Abwertungen nachholen (konservativ: herabsetzen). True = nichts mehr offen."""
    try:
        for z in _reparatur_zeilen(ordner):
            teile = z.split()
            if len(teile) != 2:
                return False
            spool.meta_herabsetzen(teile[0], teile[1])
        return _marker_entfernen(ordner / REPARATUR)
    except (OSError, ValueError, S.SpoolFehler):
        return False


def _sicher(fn, standard):
    """Waechter-/Pruefaufrufe: jede Ausnahme gilt als der sichere Standard."""
    try:
        return fn()
    except Exception:                            # noqa: BLE001
        return standard


def lauf(*, aktiv, ze, spool: S.Spool, kontroll_ordner, halt_ordner, zuteilung_pfad, senden, health_senden,
         api_key_fn, approved, watchlist, kontingent, pause_fn, alarm_fn, versand_freigabe,
         jetzt_ms_fn=lambda: int(time.time() * 1000), max_raeume: int = MAX_RAEUME_STANDARD,
         frist_s: int = 60, erwartete_raeume=None, max_alter_ms=ZUTEILUNG_MAX_ALTER_MS,
         nur_versand: bool = False) -> dict:
    """Ein Lauf. Alle externen Wirkungen sind eingespeist (ze, senden, health_senden, api_key_fn, alarm_fn).
    nur_versand=True (VERSANDREST-0450): keine Zuteilung, kein Raum, kein euler_einmal, keine Watchlist, keine
    Kontingentbuchung und kein Health. Nur offene Buendel ueber den vorhandenen Versandpfad (grundfrei: Freigabe,
    Pause, Sendesperre, Reparatur, Halt; zusaetzlich keine Quarantaene). Start-Pruefungen (Halt, ungeklaerter
    Versand, Reparatur) gelten unveraendert."""
    global _PROZESS_HALT
    if aktiv is not True:
        return {"zustand": "aus"}
    if _PROZESS_HALT is not None:
        return {"zustand": "prozess_halt", "grund": _PROZESS_HALT}   # erst nach menschlicher Pruefung neu starten
    pausiert = lambda: _sicher(pause_fn, True)                       # noqa: E731 - Ausnahme = PAUSE
    if pausiert():
        return {"zustand": "pause"}
    kontroll_ordner, halt_ordner = Path(kontroll_ordner), Path(halt_ordner)
    if not _ablage_ok(kontroll_ordner, halt_ordner, spool.ordner):
        grund = _nicht_eingerichtet_alarm(kontroll_ordner, halt_ordner, spool.ordner)
        if grund:
            alarm_fn(grund)                                          # nie still, ausser nie eingerichtet
        return {"zustand": "nicht_eingerichtet"}                     # nichts anlegen, nichts starten
    spool.anlegen = False                                            # im Betrieb nie still neu anlegen
    marker = kontroll_ordner / VERSANDMARKER
    sperre = Laufsperre(kontroll_ordner)
    if not sperre.nehmen():
        if sperre.fehler:
            alarm_fn("laufsperre_fehler")                            # nie still dauerhaft blockiert
            return {"zustand": "laufsperre_fehler"}
        return {"zustand": "doppelstart"}
    if _halt_liegt(kontroll_ordner, halt_ordner):
        sperre.freigeben()
        nur_vorbehalt = not _halt_liegt(kontroll_ordner, halt_ordner, mit_vorbehalt=False)
        if nur_vorbehalt and _sicher(lambda: os.path.lexists(kontroll_ordner / VERSANDMARKER), False):
            # out56 Punkt 3 (Bauleitung: je Buendel, keine globale Sperre): Der Sender schreibt "unterwegs" in die
            # Quittung VOR jedem Netzaufruf, die betroffenen Teile sind also je Buendel gesichert und werden nie
            # wiederholt. Marker und Versandvorbehalt werden archiviert (nie geloescht), gemeldet, der Lauf geht
            # weiter; die uebrigen Buendel laufen ueber die Einzelpruefung.
            alarm_fn("versand_ungeklaert")
            if not sperre.nehmen():                                  # erst wieder unter Laufsperre archivieren
                return {"zustand": "doppelstart"}
            if (_halt_liegt(kontroll_ordner, halt_ordner, mit_vorbehalt=False)
                    or not _versandrest_archivieren(kontroll_ordner, halt_ordner)):
                sperre.freigeben()
                return {"zustand": "versand_ungeklaert"}             # Halt dazugekommen/Archiv nicht moeglich
            nur_vorbehalt = None                                     # erledigt
        if nur_vorbehalt is None:
            pass
        elif nur_vorbehalt:
            alarm_fn("lauf_ungeklaert")                              # Absturz im Raumlesen: nicht still bleiben
        if nur_vorbehalt is not None:
            if not nur_vorbehalt:
                alarm_fn("halt_dauerhaft")                           # nie still: Mensch muss pruefen
            return {"zustand": "halt_dauerhaft"}                     # nur ein Mensch hebt ihn auf

    eigener_halt = [False]
    externer_halt = [False]          # Halt eines Menschen/anderen Wegs im Lauf: nie Health, nie Versand
    freigabe_weg = [False]           # P3-B: einmal nicht genau True -> fuer den Rest des Laufs keine Freigabe

    def freigabe_jetzt() -> bool:
        if not freigabe_weg[0] and _sicher(lambda: versand_freigabe() is True, False) is not True:
            freigabe_weg[0] = True
        return not freigabe_weg[0]

    def extern_pruefen() -> bool:
        if not eigener_halt[0] and _halt_liegt(kontroll_ordner, halt_ordner, mit_vorbehalt=False):
            externer_halt[0] = True
        return externer_halt[0]

    ablage_weg = [False]
    pausen = [0]                     # Zahl der Wiederholungspausen (nach einer Pause wird alles erneut geprueft)

    def fremder_halt(jeder: bool = False) -> bool:
        def f():
            for o in (kontroll_ordner, halt_ordner):
                if not (_kein_reparse(o) and os.path.isdir(o)):
                    continue
                for n in os.listdir(o):
                    if n.casefold() != HALT_DATEI.casefold():
                        continue
                    if jeder:
                        return True                      # vor dem eigenen Halt: jeder Halt ist fremd
                    pfad = Path(o) / n
                    if not S.eintrag_ok(pfad):
                        return True                      # Ordner/Link/Hardlink statt eigener Datei: fremd
                    try:
                        with open(pfad, "rb") as fh:
                            kopf = fh.read(64)
                    except OSError:
                        return True                      # unlesbar: fail-closed als fremd
                    if not kopf.startswith(b"Euler-Aufrufer: "):
                        return True
            return False
        return _sicher(f, True)

    def fremder_halt_merken() -> bool:
        if fremder_halt(jeder=not eigener_halt[0]):
            externer_halt[0] = True                      # steht im Ergebnis (halt_extern)
        return externer_halt[0]

    def ablage_pruefen() -> bool:
        """Ablage (inkl. Junction-Pruefung) im Lauf erneut pruefen, VOR dem Auflisten der Halt-Orte.
        Verlust/Umleitung: sofort Prozess-Halt (auch wenn der Ordner spaeter leer zurueckkommt) + einmal Alarm."""
        global _PROZESS_HALT
        if _sicher(lambda: _ablage_ok(kontroll_ordner, halt_ordner, spool.ordner), False):
            return True
        if not ablage_weg[0]:
            pausen[0] += 1
            time.sleep(0.1)                              # ein voruebergehender Fehler (Scanner) ist kein Verlust
            if _sicher(lambda: _ablage_ok(kontroll_ordner, halt_ordner, spool.ordner), False):
                return True
            ablage_weg[0] = True
            vorher = _PROZESS_HALT
            fremder_halt_merken()                        # fremder Halt lag schon: bleibt Versand-/Health-Verbot
            eigener_halt[0] = True                       # eigener Verlust: nicht als fremden Halt werten
            halt_setzen("ablage_weg")                    # Prozess-Halt + dauerhafter Halt (nur ohne Umleitung)
            if vorher is not None:
                _PROZESS_HALT = vorher                   # spezifischerer Grund (z. B. risiko_*) bleibt
            _sicher(lambda: alarm_fn("ablage_weg"), None)
        if _PROZESS_HALT is None:
            _PROZESS_HALT = "ablage_weg"
        return False

    def halt_gesichert() -> bool:
        """Dauerhafter Halt liegt im (nicht umgeleiteten) Halt-Ordner: ein neuer Prozess startet sicher nicht."""
        return _sicher(lambda: _kein_reparse(halt_ordner) and os.path.isdir(halt_ordner)
                       and any(n.casefold() == HALT_DATEI.casefold() for n in os.listdir(halt_ordner)), False)

    vorbehalt_weg = [False]
    halt_ungesichert = [False]       # ein Halt dieses Laufs liess sich nicht dauerhaft speichern

    def vorbehalt_pruefen() -> bool:
        """Der dauerhafte Lauf-Vorbehalt muss im Halt-Ordner liegen (nie still neu anlegen). Verlust (nach einer kurzen
        Wiederholung): Prozess-Halt, dauerhafter Halt (best effort) und einmal Alarm; danach kein Netzaufruf."""
        def liegt() -> bool:
            return _sicher(lambda: _kein_reparse(halt_ordner) and os.path.lexists(halt_ordner / VORBEHALT_DATEI), False)
        if not vorbehalt_weg[0] and liegt():
            return True
        if not vorbehalt_weg[0]:
            pausen[0] += 1
            time.sleep(0.1)                              # ein voruebergehender Fehler ist kein Verlust
            if liegt():
                return True
        if not vorbehalt_weg[0]:
            vorbehalt_weg[0] = True
            halt_setzen("vorbehalt_weg")
            _sicher(lambda: alarm_fn("vorbehalt_weg"), None)
        return False

    def vorbehalt_entfernen() -> bool:
        """Nach einem Ablageverlust ohne gesicherten Dauerhalt bleibt jeder Vorbehalt liegen (Mensch prueft)."""
        if (ablage_weg[0] or halt_ungesichert[0]) and not halt_gesichert():
            return True
        return _vorbehalt_entfernen(kontroll_ordner, halt_ordner)

    def freigabe(base, handle):
        """Freigabe fuer den Adapter: vor dem Kontingent und in jedem guard() erneut PAUSE, Prozess-Halt,
        Ablage, fremder Halt, Vorbehalt und Sendesperre; nur ein Durchgang OHNE Wiederholungspause zaehlt,
        dann die urspruengliche Freigabe (genau True)."""
        for _runde in range(3):
            n_pausen = pausen[0]
            if _PROZESS_HALT is not None or pausiert():
                return False                             # bewusster Stopp: keine Verbindung
            if not ablage_pruefen() or extern_pruefen() or not vorbehalt_pruefen() \
                    or _sicher(lambda: os.path.lexists(kontroll_ordner / SENDESPERRE), True):
                return False                             # auch eine im Lauf neu gesetzte Sendesperre
            if pausen[0] == n_pausen:
                return approved(base, handle)
        return False                                     # Pruefungen kamen nicht ohne Pause durch

    def halt_setzen(grund: str) -> bool:
        """Prozess-Halt + dauerhafter Halt (auch ausserhalb des Kontrollordners). False = nicht gespeichert."""
        global _PROZESS_HALT
        extern_pruefen()                 # VOR dem eigenen Schreiben: lag schon ein fremder Halt?
        eigener_halt[0] = True
        neu = _PROZESS_HALT is None and not str(grund).startswith("risiko_")
        _PROZESS_HALT = _grund(grund)    # erst setzen und dauerhaft schreiben, dann alarmieren (Alarm kann werfen)
        ok = _halt_dauerhaft(kontroll_ordner, halt_ordner, _PROZESS_HALT)
        if neu:
            _sicher(lambda: alarm_fn("halt_gesetzt"), None)   # nie still: Dauerprozess meldet sonst nur prozess_halt
        if not ok:
            halt_ungesichert[0] = True   # dann bleiben Vorbehalt/Marker liegen (naechster Start haelt)
            _sicher(lambda: alarm_fn("halt_nicht_gespeichert"), None)
        return ok

    try:
        if _sicher(lambda: os.path.lexists(kontroll_ordner / SENDESPERRE), True):
            alarm_fn("sendesperre")                                  # nie still: Mensch prueft (AUFHEBEN 4)
            return {"zustand": "sendesperre"}
        if _sicher(lambda: os.path.lexists(marker), True):
            # out56 Punkt 3: Marker ohne Vorbehalt ebenso je Buendel behandeln (Quittungen sichern die Teile)
            alarm_fn("versand_ungeklaert")
            if not _versandrest_archivieren(kontroll_ordner, halt_ordner):
                return {"zustand": "versand_ungeklaert"}
        if not _zuteilung_ort_ok(zuteilung_pfad, kontroll_ordner):
            alarm_fn("zuteilung_ort")                                # Fehleinstellung: nicht lesen
            return {"zustand": "keine_zuteilung", "grund": "zuteilung_ort"}
        if not _reparatur_ausfuehren(kontroll_ordner, spool):
            alarm_fn("watch_reparatur")
            return {"zustand": "reparatur_noetig"}
        jetzt = jetzt_ms_fn()
        lauf_id = os.urandom(8).hex()
        if nur_versand is True:
            soll = []                                  # VERSANDREST-0450: kein Raum in diesem Lauf
        else:
            try:
                soll = zuteilung_lesen(Path(zuteilung_pfad), jetzt, max_raeume=None, max_alter_ms=max_alter_ms)
            except ZuteilungFehler as e:
                if str(e) != "zuteilung_alt":
                    alarm_fn(str(e))
                return {"zustand": "keine_zuteilung", "grund": str(e)}
            # Der Dienst hat genau diese Zuteilung vorgeprueft. Ausschliesslich den unter
            # Laufsperre gelesenen Stand verwenden, auch wenn zwischenzeitlich das Raster schrieb.
            if erwartete_raeume is not None and (not soll or soll != erwartete_raeume):
                return {"zustand": "keine_zuteilung", "grund": "zuteilung_geaendert"}
        raeume = soll[:max(0, min(int(max_raeume), MAX_RAEUME_HART))]
        markt = {m: {"soll": sum(1 for r in soll if r["market"] == m), "zustand": None, "sperre": None}
                 for m in ("DE", "FR")}
        watch_ok = {}                                  # (market, room_id) -> Watchlist am LAUFENDE vollstaendig
        euler_lauf = ze.EulerLauf()
        halt = False
        lauf_gesperrt = False                          # Startsperre/Reparatur/PAUSE: kein Buendelversand
        lauf_sperre = None                             # Sperrart des ausloesenden Ergebnisses (Anzeige)
        ende = "gelaufen"
        for r in raeume:
            m = r["market"]
            if _PROZESS_HALT is not None or pausiert() or not ablage_pruefen() or extern_pruefen() \
                    or _sicher(lambda: os.path.lexists(kontroll_ordner / SENDESPERRE), True):
                halt = lauf_gesperrt = True            # vor JEDEM euler_einmal erneut pruefen
                break
            if not _reparatur_merken(kontroll_ordner, lauf_id, r["room_id"]):
                alarm_fn("reparatur_nicht_speicherbar")
                halt = lauf_gesperrt = True            # ohne Vorbehalt kein Leser
                ende = "reparatur_nicht_speicherbar"
                break
            if not _vorbehalt_setzen(kontroll_ordner, halt_ordner):
                alarm_fn("vorbehalt_nicht_speicherbar")
                vorbehalt_entfernen()   # keine Teilkopie liegen lassen
                halt = lauf_gesperrt = True            # ohne dauerhaften Lauf-Vorbehalt kein Leser
                ende = "vorbehalt_nicht_speicherbar"
                break
            room = None
            try:
                room = euler_lauf.open_room(m, r["room_id"], r["creator_id"], r["started_at"],
                                            host_id=r["host_id"], host_sec_uid=r["host_sec_uid"])

                def enqueue(teile, _room=room, _m=m, _rid=r["room_id"]):
                    meta = {"market": _m, "room_id": _rid, "lauf": lauf_id,
                            "watch_complete": getattr(_room, "watch_complete_lauf", None) is True}
                    # Codex v33-v35 P2: ORIGINAL-Lieferung wie in v32 pruefen (Struktur, JSON, Groesse); fehlerhaft ->
                    # verbindlich False mit festem Grund, das Original wird nie ungefiltert abgelegt
                    if not lieferung_wie_spool_gueltig(teile, meta):
                        spool.letzter_fehler = "lieferung_ungueltig"   # fester Grund, keine Inhalte
                        return False
                    gefiltert = ohne_likes(teile)      # OHNE-LIKES-1450: keine Likes ablegen
                    if gefiltert is None:
                        # gueltig, nur Likes: nichts abzulegen. Im Adapter-Thread nur die Spool-Orte pruefen, ohne
                        # Halt/Alarm; einen Verlust haelt danach der Hauptlauf fest (ablage_pruefen)
                        return _spool_orte_da(spool)
                    return spool.enqueue(gefiltert, meta=meta)
                erg = ze.euler_einmal(room, r["handle"], api_key_fn(), control_dir=str(kontroll_ordner),
                                      approved=freigabe, watchlist=watchlist, kontingent=kontingent,
                                      frist_s=frist_s, enqueue=enqueue)
            except Exception:                      # noqa: BLE001 - Adapterfehler (andere_instanz, Raumform): Halt
                erg = {"zustand": "euler_ungeprueft", "grund": "aufrufer_ausnahme"}
            except BaseException:                  # Abbruch (Strg+C, SystemExit): Halt schreiben, Vorbehalt bleibt
                halt_setzen("abbruch")
                raise
            finally:
                _sicher(lambda: euler_lauf.close_room(m, r["room_id"]), None)
            if ablage_weg[0]:
                halt = lauf_gesperrt = True            # Alarm + Prozess-Halt schon in ablage_pruefen
            if not isinstance(erg, dict):
                erg = {"zustand": "euler_ungeprueft", "grund": "ergebnis_form"}
            z = erg.get("zustand")
            if z not in SCHWERE:
                z = "euler_ungeprueft"
            if z == "verbunden" and erg.get("raumbeleg") is not True:
                z = "euler_ungeprueft"                 # "verbunden" nur mit Raumbeleg (Hinweis 00)
            info = markt[m]
            if info["zustand"] is None or SCHWERE[z] > SCHWERE[info["zustand"]]:
                info["zustand"] = z
                info["sperre"] = erg.get("sperre")
            # 1) Halt-Entscheidung aus dem Ergebnis VOR allem anderen dauerhaft festhalten
            handsperre = z == "lokale_startsperre" and erg.get("sperre") == "lokal"
            if z == "lokale_startsperre":
                lauf_gesperrt = True
                lauf_sperre = erg.get("sperre") or "euler_halt"
            einzelraum = ((z == "euler_ungeprueft" and erg.get("zustand") == z
                           and erg.get("ende") in (None, "normal_1000", "normal_4005", "normal_4404")
                           and erg.get("grund") in ("transport_ohne_code", "kein_raumbeleg", "raum_gewechselt",
                                                   "raum_beendet", "raum_getrennt", "antwort_unlesbar")
                           and erg.get("raumbeleg") is False)
                          # ANBIETERFEHLER-0445: eindeutig intern und voruebergehend -> nur dieser Lauf endet
                          or (z == "euler_ungeprueft" and _sicher(lambda: ze.anbieter_voruebergehend(erg), False)))
            if z != "verbunden" and not handsperre and not einzelraum:
                halt = True
                if not halt_setzen(erg.get("grund") or z):
                    # Lauf-Vorbehalt bleibt liegen und haelt den naechsten Prozess an
                    return {"zustand": "blocked", "grund": "halt_nicht_gespeichert", "halt": True,
                            "versand": None, "risiko": False, "health": []}
            if ablage_weg[0] or not ablage_pruefen():
                halt = lauf_gesperrt = True            # Ablage weg/umgeleitet: Vorbehalte bleiben liegen (Mensch)
                break
            # Raumende geklaert (sauber oder Halt dauerhaft gespeichert): Lauf-Vorbehalt entfernen
            if not vorbehalt_entfernen():
                alarm_fn("vorbehalt_nicht_entfernt")   # bleibt liegen; watch_reparatur.txt und Vorbehalt halten
                halt = lauf_gesperrt = True            # den Versand dieses Laufs an (konservativ)
                break
            # ROOMINFO-DIAGNOSE (nach Halt-Entscheidung und Vorbehalt): nur lokal, nur Pfad/Typ, ohne Wirkung
            if getattr(room, "lesezeit_fehlt", False):
                _sicher(lambda: alarm_fn("lesezeit_fehlt"), None)
            elif getattr(room, "lesestatistik", None) is not None:
                if not _sicher(lambda: lesezeit_festhalten(kontroll_ordner, m, room.lesestatistik, sperre=sperre), False):
                    _sicher(lambda: alarm_fn("lesezeit_fehlt"), None)
            if isinstance(erg, dict) and erg.get("roominfo_typen"):
                _sicher(lambda: roominfo_festhalten(kontroll_ordner, erg["roominfo_typen"], m,
                                                    frozenset(getattr(ze, "ROOMINFO_PFADE", ()))), False)
            # 2) Watchlist am Laufende; sonst Buendel dauerhaft herabsetzen
            wc = room is not None and getattr(room, "watch_complete_lauf", None) is True
            watch_ok[(m, r["room_id"])] = wc
            abgewertet = True
            if not wc and room is not None:
                try:
                    if not ablage_pruefen():
                        raise S.SpoolFehler("nicht_eingerichtet")
                    spool.meta_herabsetzen(lauf_id, r["room_id"])
                except Exception:                  # noqa: BLE001 - jeder Fehler: Vorbehalt bleibt liegen
                    abgewertet = False
            if not abgewertet:
                # Vorbehalt bleibt in watch_reparatur.txt (vor dem Lesen geschrieben) und blockiert den Versand,
                # bis der naechste Lauf die Abwertung nachholt. Nur der Prozess haelt; kein Dauerhalt noetig.
                _PROZESS_HALT = "watch_reparatur"
                alarm_fn("watch_reparatur")
                halt = lauf_gesperrt = True
                break
            if not _reparatur_entfernen(kontroll_ordner, lauf_id, r["room_id"]):
                alarm_fn("reparatur_nicht_entfernt")   # bleibt konservativ liegen -> naechster Lauf wertet ab
            if z != "verbunden":
                # Buchungen bleiben bestehen. Nur bei eindeutig raumlokalen
                # Ergebnissen darf der andere bereits zugeteilte Markt folgen.
                halt = not einzelraum
                if einzelraum:
                    ende = erg["grund"]
                    _sicher(lambda: alarm_fn(ende), None)
                    if ende in ("raum_gewechselt", "raum_beendet") and not lauf_gesperrt:
                        continue
                break
        for info in markt.values():
            if info["soll"] and info["zustand"] is None:
                info["zustand"] = "euler_ungeprueft"                  # zugeteilt, aber nicht gelesen

        marker_gesetzt = [False]
        marker_verloren = [False]
        marker_halt_ok = [False]
        versand_vorbehalt = [False]    # Lauf-Vorbehalt fuer den Versand (Halt-Ordner Pflicht)

        def vorbehalt_fuer_versand() -> bool:
            if versand_vorbehalt[0]:
                return vorbehalt_pruefen()             # einmal gesetzt: muss noch liegen
            if not _vorbehalt_setzen(kontroll_ordner, halt_ordner):
                alarm_fn("vorbehalt_nicht_speicherbar")
                vorbehalt_entfernen()   # kein Netzaufruf: keine Teilkopie
                return False
            versand_vorbehalt[0] = True
            return True

        def marker_weg_ende() -> dict:
            alarm_fn("marker_weg")
            # Vorbehalt bleibt liegen (haelt auch, wenn der Halt nicht speicherbar war)
            return {"zustand": "marker_weg" if marker_halt_ok[0] else "blocked", "versand": versand,
                    "risiko": False, "health": [], "halt": True}

        def grundfrei() -> bool:
            # Buendelversand nur mit AUSDRUECKLICHER Versandfreigabe (genau True), unabhaengig von der Raumschleife
            return _sicher(lambda: (freigabe_jetzt() and not externer_halt[0]
                                    and _PROZESS_HALT is None and not lauf_gesperrt and not pausiert()
                                    and ablage_pruefen()
                                    and not extern_pruefen()
                                    and not os.path.lexists(kontroll_ordner / SENDESPERRE)
                                    and not os.path.lexists(kontroll_ordner / REPARATUR)
                                    and ze.sperrgrund(str(kontroll_ordner)) is None
                                    # VERSANDREST-0450: Altbestand nur ohne jede Quarantaene-Unklarheit
                                    and (nur_versand is not True or spool._quar_bestand()[0] == 0)), False)

        def marker_pruefen() -> bool:
            """Ein einmal gesetzter Marker muss noch liegen; sonst Prozess-Halt, kein Netzaufruf mehr."""
            if marker_gesetzt[0] and not _sicher(lambda: _kein_reparse(kontroll_ordner) and os.path.lexists(marker)
                                                 and S.eintrag_ok(marker), False):
                if not marker_verloren[0]:
                    marker_verloren[0] = True
                    marker_halt_ok[0] = halt_setzen("marker_weg")
                return False
            return True

        def vor_netz() -> bool:
            for _runde in range(3):                      # nur ein Durchgang OHNE Wiederholungspause zaehlt
                n_pausen = pausen[0]
                if not (marker_pruefen() and grundfrei() and vorbehalt_pruefen()):
                    return False
                if pausen[0] == n_pausen:
                    return True
            return False

        def marker_setzen() -> bool:
            if marker_gesetzt[0] and not marker_pruefen():
                return False                           # im Lauf verschwunden: Halt, nie still neu anlegen
            try:
                if not _kein_reparse(kontroll_ordner):
                    return False                       # nie durch eine Umleitung schreiben
                # schon gesetzt (Auffrischen): ein Versuch ohne Pause, sonst koennte ein verlorener Marker in der
                # Wiederholungspause still neu entstehen; scheitert er -> kein Health (marker_nicht_speicherbar)
                S._atomar_schreiben(marker, b"versand\n", versuche=1 if marker_gesetzt[0] else 3)
                marker_gesetzt[0] = True
                return True
            except OSError:
                if marker_gesetzt[0]:
                    marker_pruefen()                   # gleichzeitig verschwunden? -> Halt (marker_weg)
                return False

        def risiko(art: str) -> bool:
            ok = halt_setzen("risiko_" + art)          # haelt auch, wenn der Kontrollordner verschwindet
            _sendesperre_setzen(kontroll_ordner, art)
            alarm_fn(art)
            return ok

        versand = None
        if grundfrei():
            if not vorbehalt_fuer_versand():
                return {"zustand": "versand_nicht_moeglich", "versand": None, "risiko": False, "halt": True,
                        "health": []}                 # ohne Vorbehalt kein einziger Netzaufruf
            if not marker_setzen():
                alarm_fn("marker_nicht_speicherbar")   # kein Netzaufruf erfolgt: Vorbehalt wieder entfernen
                if not vorbehalt_entfernen():
                    alarm_fn("vorbehalt_nicht_entfernt")
                return {"zustand": "versand_nicht_moeglich", "versand": None, "risiko": False, "halt": True,
                        "health": []}                 # ohne Marker kein einziger Netzaufruf
            # out65 NIEDRIG: der fruehere Schalter nur_sicher wurde im Spool nie ausgewertet und ist entfernt
            versand = S.sende_offene(spool, senden, vor_netz=vor_netz)
            if versand.get("ungeklaert"):
                alarm_fn("versand_ungeklaert")         # out51 P2: ungeklaerte Buendel liegen, die uebrigen gingen
            if versand.get("zurueckgehalten"):
                alarm_fn("versand_zurueckgehalten")    # out51 P2: unvollstaendige Pruefung, nicht gesendet
            if versand.get("zf_zurueckgestellt"):
                alarm_fn("zusammenfuehrung_zurueckgestellt")   # Komponente nicht schreibbar: Mensch prueft
                for g in versand.get("zf_gruende", []):
                    alarm_fn("zusammenfuehrung_" + g)          # fester Grund (platte_voll, ersetzt_voll, ...)
            if versand.get("gesperrt"):
                alarm_fn("sender_sperre")              # unter aufrufer.lock gibt es keinen zweiten Sender
            if versand["risiko"]:
                gespeichert = risiko(versand["fehler"] or "risiko")
                return {"zustand": "risiko" if gespeichert else "blocked", "versand": versand, "risiko": True,
                        "health": [], "halt": True}
            marker_pruefen()
        if marker_verloren[0]:
            return marker_weg_ende()
        sperrart = _sicher(lambda: ze.sperrgrund(str(kontroll_ordner)) if _kein_reparse(kontroll_ordner)
                           else "euler_halt", "euler_halt")
        ablage_pruefen()                               # nach der Versandphase immer: Verlust -> Halt vor jeder Bereinigung

        def health_bauen() -> list:
            """Zeilen je Markt; nach erkanntem Ablageverlust (Prozess-Halt) nie ok."""
            ok = (versand is not None and S.import_ok(versand) and versand.get("fehler") is None
                  and ablage_pruefen())                # Verlust nach dem Versand: nie ok
            belegt = set()
            if ok:
                for meta in versand.get("bestaetigt_meta", []):
                    if meta.get("lauf") == lauf_id and "room_id" in meta and meta.get("watch_complete") is True:
                        belegt.add((meta.get("market"), meta["room_id"]))
            health = []
            for m, info in markt.items():
                if info["soll"] == 0:
                    continue
                gedeckt = sum(1 for r in soll if r["market"] == m and (m, r["room_id"]) in belegt
                              and watch_ok.get((m, r["room_id"])) is True)
                zustand = info["zustand"]
                if (sperrart is not None or _PROZESS_HALT is not None or lauf_gesperrt) and zustand == "verbunden":
                    zustand = "lokale_startsperre"
                    info["sperre"] = sperrart or lauf_sperre or "euler_halt"
                kw = {"importiert": ok and gedeckt == info["soll"], "abdeckung": (gedeckt, info["soll"])}
                if zustand == "lokale_startsperre":
                    kw["sperre"] = ("euler_halt" if sperrart == "euler_halt"
                                    else info["sperre"] or sperrart or lauf_sperre or "euler_halt")
                    if ablage_weg[0] or _PROZESS_HALT is not None:
                        kw["sperre"] = "euler_halt"        # automatischer Halt, keine bewusste Handsperre
                health.append(ze.health_row(m, zustand, jetzt_ms_fn(), **kw))
            return health

        health = health_bauen()
        health_fehler = None
        # Health meldet den (nicht ok) Zustand auch nach einem Halt, damit die App zurueckfaellt;
        # nie nach Risiko-Signal, verlorenem Marker, Sendesperre oder PAUSE.
        def health_erlaubt() -> bool:
            return (freigabe_jetzt()                    # ohne Freigabe auch kein Health (fuer den ganzen Lauf)
                    and not pausiert()
                    and not str(_PROZESS_HALT or "").startswith(("risiko_", "marker_weg"))
                    and _sicher(lambda: all(_kein_reparse(o) and os.path.isdir(o)     # ohne Junction-Folgen
                                            for o in (kontroll_ordner, halt_ordner)), False)
                    and not _sicher(lambda: os.path.lexists(kontroll_ordner / SENDESPERRE), True)
                    and not fremder_halt_merken()          # auch NACH dem eigenen Halt: Mensch geht vor
                    and (eigener_halt[0] or not extern_pruefen())
                    and marker_pruefen())

        fremder_halt_merken()                          # P3-2: auch ohne Freigabe im Ergebnis (halt_extern)
        darf_health = bool(health) and not vorbehalt_weg[0] and health_erlaubt()   # nach Verlust nichts neu anlegen
        if marker_verloren[0]:
            return marker_weg_ende()
        if darf_health and not vorbehalt_fuer_versand():
            return {"zustand": ("ablage_weg" if ablage_weg[0] else
                                "halt_nicht_gespeichert" if halt_ungesichert[0] else "versand_nicht_moeglich"),
                    "versand": versand, "risiko": False, "halt": True, "health": []}
        if darf_health and not marker_setzen():
            if marker_verloren[0]:
                return marker_weg_ende()               # Marker im Lauf verschwunden: Halt, Vorbehalt bleibt
            alarm_fn("marker_nicht_speicherbar")       # kein Health-Netzaufruf erfolgt
            ablage_pruefen()                           # vor jeder Bereinigung: Verlust -> Halt, nichts entfernen
            if versand is None and versand_vorbehalt[0] and not vorbehalt_entfernen():
                alarm_fn("vorbehalt_nicht_entfernt")
            elif (versand is not None and marker_gesetzt[0]
                  and not ((ablage_weg[0] or halt_ungesichert[0]) and not halt_gesichert())
                  and not _marker_entfernen(marker)):
                alarm_fn("marker_nicht_entfernt")
            elif versand is not None and versand_vorbehalt[0] and not vorbehalt_entfernen():
                alarm_fn("vorbehalt_nicht_entfernt")
            return {"zustand": ("ablage_weg" if ablage_weg[0] else
                                "halt_nicht_gespeichert" if halt_ungesichert[0] else "versand_nicht_moeglich"),
                    "versand": versand, "risiko": False,
                    "halt": halt or externer_halt[0] or _PROZESS_HALT is not None,
                    "health": []}
        if darf_health:                                # Marker liegt (gerade geschrieben)
            def vorbehalt_da() -> bool:
                return _sicher(lambda: _kein_reparse(halt_ordner)
                               and os.path.lexists(halt_ordner / VORBEHALT_DATEI), False)

            def ok_zeile() -> bool:
                return any(z.get("state") == "ok" for z in health)
            erlaubt = False
            for _runde in range(3):                    # nach jeder Wiederholungspause ALLE Schritte erneut
                n_pausen = pausen[0]
                # 1) Pruefungen mit kurzer Wiederholung (setzen bei Verlust Halt + Alarm)
                if ok_zeile() and not ablage_pruefen():
                    health = health_bauen()            # Verlust erkannt: Zeilen als Nicht-ok neu
                vb = vorbehalt_pruefen()
                # 2) Euler-Sperrart frisch (neue Sperre: Zeilen mit Sperre neu)
                frisch = _sicher(lambda: ze.sperrgrund(str(kontroll_ordner)) if _kein_reparse(kontroll_ordner)
                                 else "euler_halt", "euler_halt")
                if frisch is not None and frisch != sperrart:
                    sperrart = frisch
                    health = health_bauen()
                # 3) letzter Durchgang OHNE Pause: alle Health-Bedingungen + Vorbehalt; ok verlangt die VOLLE Ablage
                erlaubt = vb and health_erlaubt() and vorbehalt_da()
                if erlaubt and ok_zeile() and not _sicher(
                        lambda: _ablage_ok(kontroll_ordner, halt_ordner, spool.ordner), False):
                    ablage_pruefen()                   # Halt + Alarm festhalten
                    health = health_bauen()            # Zeilen als Nicht-ok neu
                    erlaubt = False
                    continue                           # alle Schritte erneut
                if pausen[0] == n_pausen:
                    break                              # Durchgang ohne Pause: gilt
                erlaubt = False                        # Pause im Durchgang: noch einmal von vorn
            if not erlaubt:
                vorbehalt_pruefen()                    # Ursache festhalten (Halt + Alarm), Health entfaellt
            if not erlaubt:
                if marker_verloren[0]:
                    return marker_weg_ende()
                health, darf_health = [], False         # kein Health; Laufende entscheidet ueber Marker/Vorbehalt
        if darf_health:
            try:
                health_senden({"health": health})
            except S.Abgelehnt:
                health_fehler = "abgelehnt"            # 400: Ende geklaert, naechster Lauf meldet neu
            except S.SendeFehler as e:
                if e.status in (401, 403, 429):
                    art = "auth" if e.status in (401, 403) else "rate"
                    if not marker_pruefen():
                        alarm_fn("marker_weg")
                    gespeichert = risiko(art)
                    return {"zustand": "risiko" if gespeichert else "blocked", "versand": versand, "risiko": True,
                            "health": health, "halt": True}
                health_fehler = "abgelehnt" if e.status in S.ABGELEHNT_CODES else "server"
            except (OSError, TimeoutError):
                health_fehler = "netz"
            except Exception:                          # noqa: BLE001
                health_fehler = "_unbekannt"
            if health_fehler == "_unbekannt":
                # ausserhalb des except: weder __cause__ noch __context__ tragen den Originaltext
                weg = not marker_pruefen()             # Marker weg: Halt ist gesetzt (marker_pruefen)
                if _PROZESS_HALT is None:
                    _PROZESS_HALT = "health_ungeklaert"  # erst Halt: auch dieser Prozess startet nicht erneut
                if weg:
                    _sicher(lambda: alarm_fn("marker_weg"), None)
                _sicher(lambda: alarm_fn("health_ungeklaert"), None)   # Marker/Vorbehalt bleiben (Mensch prueft)
                raise RuntimeError("health_ungeklaert")
        else:
            health = []
        if not marker_pruefen():                       # auch nach dem Health-Aufruf (und seinen Fehlerpfaden)
            return marker_weg_ende()
        if ablage_weg[0] or not ablage_pruefen():
            # Ablage im Lauf verloren/umgeleitet (auch beim letzten Netzaufruf): Prozess-Halt + Alarm sind gesetzt.
            halt, ende = True, "ablage_weg"
            if not halt_gesichert():
                # ohne gesicherten Dauerhalt bleiben Marker und Vorbehalte liegen: auch ein neuer Prozess startet
                # erst nach menschlicher Pruefung (versand_ungeklaert / halt_dauerhaft)
                return {"zustand": "ablage_weg", "raeume": len(raeume), "halt": True,
                        "halt_extern": externer_halt[0], "versand": versand, "risiko": False, "health": health,
                        "health_fehler": health_fehler, "versand_gesperrt": versand is None}
        if halt_ungesichert[0] and not halt_gesichert():
            # ein Halt dieses Laufs ist nicht dauerhaft gespeichert: Marker und Vorbehalte bleiben liegen
            return {"zustand": "halt_nicht_gespeichert", "raeume": len(raeume), "halt": True,
                    "halt_extern": externer_halt[0], "versand": versand, "risiko": False, "health": health,
                    "health_fehler": health_fehler, "versand_gesperrt": versand is None}
        if marker_gesetzt[0] and not _marker_entfernen(marker):
            alarm_fn("marker_nicht_entfernt")          # Marker bleibt -> naechster Start "versand_ungeklaert"
        elif versand_vorbehalt[0] and not vorbehalt_entfernen():
            alarm_fn("vorbehalt_nicht_entfernt")       # bleibt liegen -> naechster Start haelt (konservativ)
        if nur_versand is True:
            ende = "nur_versand"                       # ungeklaert/zurueckgehalten stehen je Buendel im Versandbefund
        return {"zustand": ende, "raeume": len(raeume), "halt": halt or externer_halt[0] or _PROZESS_HALT is not None,
                "halt_extern": externer_halt[0], "versand": versand,
                "risiko": False, "health": health, "health_fehler": health_fehler,
                "versand_gesperrt": versand is None}
    finally:
        sperre.freigeben()


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="ENTWURF Euler-Aufrufer (Standard AUS)")
    ap.add_argument("--aktiv", action="store_true", help="nur nach Freigabe; in diesem Entwurf verweigert")
    a = ap.parse_args(argv)
    if not a.aktiv:
        print("euler_aufrufer: aus (Standard)")
        return 0
    print("euler_aufrufer: ENTWURF, Betrieb nicht freigegeben", file=sys.stderr)
    return 3


if __name__ == "__main__":
    sys.exit(main())
