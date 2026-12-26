#!/usr/bin/env python3
"""ENTWURF EULER-QUEUE-0916 v4 (02, 23.12.2026) - lokale, dauerhafte Ablage fuer Euler-Teilpakete.

Nur Entwurf. Startet nichts, kein Netz, keine Raumverbindung. Produktion unveraendert.
Adapter-Vertrag: prep/euler-n04 @ a18f7c7 (enqueue im Thread, Frist <= 5 s, danach kann der Thread
weiterlaufen -> Ablage ist je Buendel idempotent und serialisiert).

Ablage (enqueue, Callback, kein Netz):
  * EINE Datei je Buendel (alle Teile), Temp + fsync + MoveFileExW(REPLACE_EXISTING|WRITE_THROUGH).
    True nur, wenn das Buendel danach gueltig und vollstaendig auf der Platte liegt oder bereits
    gueltig liegt bzw. endgueltig erledigt ist (Statusbuch). Serialisiert ueber ablage.lock.
  * Nur zugelassene lokale Ablage: fester Datentraeger, unter %LOCALAPPDATA%, keine UNC-/Netzpfade,
    keine Sync-Ordner, keine Junctions, nie der Ordner des alten Lesers.
Sender (eigener Lauf unter sender.lock):
  * Je Teil: Merker "unterwegs" VOR dem Senden, Ergebnis (Status + Zaehler) dauerhaft NACH der Antwort.
    vor_netz() wird je Teil zweimal geprueft: vor und NACH dem Schreiben des Merkers (Verweigerung danach:
    vorigen Merker zurueckschreiben, Teil gilt als sicher nicht gesendet).
    Scheitert dieses Zurueckschreiben, bleibt "unterwegs" stehen: konservativ, der Teil gilt beim naechsten
    Lauf hoechstens als "wiederholt", nichts wird doppelt gezaehlt.
    Entscheidungen (Quarantaene, wiederholt, Fehlbetrag) werden aus den gespeicherten Ergebnissen
    aller Teile abgeleitet -> ueberleben jeden Abbruch.
  * 400/413/422 -> Teil abgelehnt (nie erneut), Rest des Buendels noch senden, danach Quarantaene.
  * Vor dem Versand (Runde 25): noch nie versuchte Buendel desselben Raums/Laufs, deren Messzeilen sich im
    Import-Schluessel (market, room_id, source, measured_at) ueberschneiden, werden zu EINEM Buendel zusammengefuehrt
    (None ueberschreibt nichts, letzter Wert zaehlt, Ereignisse unveraendert) und dauerhaft abgelegt; versuchte
    Buendel werden nie umgeschrieben (eine spaetere Zeile mit gleichem Schluessel geht beim Import verloren und
    bleibt ueber den Abgleich als Fehlbetrag sichtbar, nie ok). Absturzsicher ueber ZF_JOURNAL.
    Nicht schreibbare Komponenten (Platz, Zuordnung voll, Ersatzinhalt im Statusbuch nur "wiederholt" oder in
    Quarantaene) werden zurueckgestellt: nie einzeln gesendet, als offen gezaehlt (nie ok), der Aufrufer alarmiert.
    "wiederholt" verfaellt nach 24 h (Statusbuch filtert beim Laden; ein danach gesendeter Ersatz endet unter
    DO NOTHING als Fehlbetrag, sichtbar); bei Quarantaene entscheidet ein Mensch (Originale z. B. in die Quarantaene).
  * 401/403 (auth), 429 (rate) -> sofortiger Laufstopp, risiko=True (Stoppregel beim Aufrufer).
  * 5xx/408/Netz/unbelegte Antwort -> Buendel bleibt offen; genau EIN weiteres Buendel wird
    versucht. Gelingt es, gilt das erste als Gift-Kandidat (gift+1, dauerhaft); nach MAX_GIFT_LAEUFE
    -> Quarantaene "versuche_erschoepft". Scheitert auch das zweite -> globaler Ausfall, Stopp,
    keine Quarantaene.
  * Statusbuch quittungen.json: je Buendel-ID "bestaetigt" | "wiederholt" | "quarantaene" wird VOR
    dem Loeschen/Verschieben geschrieben = dauerhafter Nicht-wieder-senden-Nachweis.
  * Wachstum: offen/ begrenzt (Dateien, Bytes, freier Platz); Quarantaene wird NIE automatisch
    geloescht, ist sie voll, lehnt enqueue ab (fail-closed, Mensch raeumt nach Pruefung).
    Temp-Reste und verwaiste Nebendateien raeumt nur der Sender unter seiner Sperre (nach 15 min; beim
    Festlegen vor dem Versand unter sender.lock + ablage.lock gueltige Buendel-Temp-Reste sofort).
Zustand: import_ok nur bei belegtem Import ALLER Buendel des Laufs, nichts offen/wiederholt/
  fehlgeschlagen, keine Quarantaene (auch kein Altbestand), vollstaendige Watchlist (Aufrufer gibt
  room.watch_complete_lauf als meta), exakte Zaehler, kein error/*_rejected.

Dependencies: nur Standardbibliothek (ctypes/msvcrt unter Windows, fcntl unter POSIX).
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import stat
import threading
import time
from pathlib import Path

VERSION = 4
ARTEN = ("events", "metrics")
MAX_TEILE = 8
MAX_ZEILEN_TEIL = 2000
MAX_BYTES_BUENDEL = 8_000_000
MAX_DATEIEN = 5000
MAX_BYTES_GESAMT = 500_000_000
MAX_QUAR_DATEIEN = 500
MAX_QUAR_BYTES = 200_000_000
MIN_FREI_BYTES = 200_000_000
MAX_STATUS = 20_000              # bestaetigt/wiederholt (verfallen zusaetzlich nach STATUS_HALTE_S)
MAX_QUAR_STATUS = 100_000        # Quarantaene-Nachweise: nie verdraengt; voll -> fail-closed
STATUS_HALTE_S = 86400           # Nachweis "bestaetigt" 24 h; Temp-Reste werden nur juenger befoerdert
MAX_GIFT_LAEUFE = 3
_TEST_BASIS = None               # nur Tests: zugelassene Basis statt %LOCALAPPDATA% (ohne Temp)
TMP_ALTER_S = 900
ABLAGE_WARTE_S = 2.0
NAME_RE = re.compile(r"^(\d{20})_([0-9a-f]{32})\.json$")
ZF_JOURNAL = "zusammenfuehrung.json"     # Journal der Messzeilen-Zusammenfuehrung (absturzsicher, Runde 25)
ZF_ERSETZT = "ersetzt.json"              # Original-ID -> Ersatzbuendel (Idempotenz nach dem Zusammenfuehren, 24 h)
MAX_ERSETZT = 20_000
ZF_ZURUECK = ("platte_voll", "ersetzt_voll", "buendel_zu_gross", "zf_status_unklar")   # zurueckstellen, Rest sendet
MESS_SCHLUESSEL = ("market", "room_id", "source", "measured_at")   # = ON CONFLICT-Schluessel des Imports
TMP_RE = re.compile(r"^\.(.+)\.\d+\.\d+\.tmp$")
GRUND_RE = re.compile(r"^[a-z0-9_]{1,40}$")
ZUSTAENDE = ("bestaetigt", "wiederholt", "quarantaene")
TEIL_STATI = ("vollstaendig", "wiederholt", "fehlbetrag", "verworfen", "abgelehnt")
ABGELEHNT_CODES = (400, 413, 422)
VERBOTENE_TEILE = ("meine ablage", "my drive", "geteilte ablagen", "shared drives", "google drive",
                   "onedrive", "dropbox", "icloud drive", "zoe_live_raster")
_LETZTE_NS = [0]
_NS_LOCK = threading.Lock()


def eintrag_ok(p) -> bool:
    """Eintrag ohne Verfolgung (lstat): fehlt (True) oder normale Datei ohne Reparse-Punkt mit genau einem Link.
    Junction, Symlink, Ordner oder Hardlink (koennte eine fremde Datei sein) -> False."""
    try:
        st = os.lstat(p)
    except FileNotFoundError:
        return True
    except OSError:
        return False
    return (stat.S_ISREG(st.st_mode) and not stat.S_ISLNK(st.st_mode)
            and not getattr(st, "st_file_attributes", 0) & 0x400 and st.st_nlink == 1)


class UmleitungFehler(OSError):
    """Spool-Ordner seit der Pruefung umgeleitet/ersetzt: keine Dateioperation (lokaler Stopp)."""


def _eintrag_pruefen(p) -> bool:
    """Wie eintrag_ok, aber ein voruebergehender lstat-Fehler (nicht FileNotFound) ist IOFehler, nie 'defekt'."""
    try:
        st = os.lstat(p)
    except FileNotFoundError:
        return True
    except OSError:
        raise IOFehler("eintrag_lesen") from None
    return (stat.S_ISREG(st.st_mode) and not stat.S_ISLNK(st.st_mode)
            and not getattr(st, "st_file_attributes", 0) & 0x400 and st.st_nlink == 1)


class SpoolFehler(Exception):
    """Fester Grund (Kennung), nie Inhalte."""


class IOFehler(Exception):
    """Voruebergehender lokaler Lese-/Schreibfehler: Lauf beenden, nichts als defekt werten."""


class Abgelehnt(Exception):
    """Server hat den Teil abgelehnt (400/413/422). Wird nie erneut gesendet."""


class SendeFehler(Exception):
    """HTTP-Fehler des Senders mit Statuscode (senden() wirft ihn; keine Inhalte)."""
    def __init__(self, status: int):
        super().__init__(f"http_{int(status)}")
        self.status = int(status)


class _Unbelegt(Exception):
    pass


def _kanonisch(obj) -> bytes:
    return json.dumps(obj, ensure_ascii=True, sort_keys=True, separators=(",", ":"),
                      allow_nan=False).encode("ascii")


def _hash(obj) -> str:
    return hashlib.sha256(_kanonisch(obj)).hexdigest()[:32]


def _ns_monoton() -> int:
    with _NS_LOCK:                        # enqueue laeuft in Threads (Adapter): eindeutige Temp-Namen
        ns = max(time.time_ns(), _LETZTE_NS[0] + 1)
        _LETZTE_NS[0] = ns
        return ns


_MOVE: list = []


def _move_file_ex():
    """Eigene kernel32-Instanz mit use_last_error, argtypes nicht am geteilten windll."""
    if not _MOVE:
        import ctypes
        from ctypes import wintypes
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        f = k32.MoveFileExW
        f.argtypes = (wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD)
        f.restype = wintypes.BOOL
        _MOVE.append(f)
    return _MOVE[0]


def _umbenennen(src: Path, dst: Path) -> None:
    if os.name == "nt":
        if not _move_file_ex()(str(src), str(dst), 0x1 | 0x8):     # REPLACE_EXISTING | WRITE_THROUGH
            import ctypes
            raise ctypes.WinError(ctypes.get_last_error())         # 2/3 -> FileNotFound, 5/32 -> Permission
        return
    os.replace(src, dst)
    dfd = os.open(dst.parent, os.O_RDONLY)
    try:
        os.fsync(dfd)
    finally:
        os.close(dfd)


def _atomar_schreiben(ziel: Path, daten: bytes, versuche: int = 3) -> None:
    """Temp exklusiv, fsync, umbenennen; PermissionError (Windows-Sharing) kurz wiederholen."""
    for versuch in range(versuche):
        tmp = ziel.with_name(f".{ziel.name}.{os.getpid()}.{_ns_monoton()}.tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o600)
        try:
            try:
                geschrieben = 0
                while geschrieben < len(daten):
                    geschrieben += os.write(fd, daten[geschrieben:])
                os.fsync(fd)
            finally:
                os.close(fd)
            _umbenennen(tmp, ziel)
            return
        except PermissionError:
            _still_loeschen(tmp)
            if versuch == versuche - 1:
                raise
            time.sleep(0.05)
        except BaseException:
            _still_loeschen(tmp)
            raise


def _still_loeschen(p: Path) -> None:
    try:
        os.unlink(p)
    except OSError:
        pass


def _lesen_mit_retry(p: Path) -> bytes:
    for versuch in range(3):
        try:
            return p.read_bytes()
        except PermissionError:
            if versuch == 2:
                raise
            time.sleep(0.05)
    raise PermissionError(p)


def teile_pruefen(parts) -> tuple[list[dict], dict]:
    if not isinstance(parts, tuple) or not 1 <= len(parts) <= MAX_TEILE:
        raise SpoolFehler("teile_form")
    zaehler = {a: 0 for a in ARTEN}
    out = []
    for teil in parts:
        if not isinstance(teil, dict) or len(teil) != 1:
            raise SpoolFehler("teil_form")
        (art, zeilen), = teil.items()
        if art not in ARTEN or not isinstance(zeilen, list) or not 1 <= len(zeilen) <= MAX_ZEILEN_TEIL:
            raise SpoolFehler("teil_form")
        if not all(isinstance(z, dict) and z for z in zeilen):
            raise SpoolFehler("zeile_form")
        zaehler[art] += len(zeilen)
        out.append({art: zeilen})
    return out, zaehler


def meta_pruefen(meta) -> dict:
    if meta is None:
        return {}
    if not isinstance(meta, dict):
        raise SpoolFehler("meta_form")
    for k, v in meta.items():
        if not ((k == "market" and v in ("DE", "FR")) or (k == "watch_complete" and isinstance(v, bool))
                or (k == "room_id" and isinstance(v, str) and re.fullmatch(r"\d{1,32}", v))
                or (k == "lauf" and isinstance(v, str) and re.fullmatch(r"[0-9a-f]{16}", v))):
            raise SpoolFehler("meta_form")
    return dict(meta)


def _ganz(x, lo=0, hi=None) -> bool:
    return isinstance(x, int) and not isinstance(x, bool) and x >= lo and (hi is None or x <= hi)


def _mess_schluessel(z):
    """Schluessel einer Messzeile oder None (unvollstaendig: Zeile bleibt unveraendert und einzeln)."""
    k = tuple(z.get(f) for f in MESS_SCHLUESSEL)
    return k if all(isinstance(x, str) and x for x in k) else None


def _teilen(art: str, zeilen: list) -> list:
    """Wie zoe_euler.batches: hoechstens MAX_ZEILEN_TEIL Zeilen und ca. 950 KB je Teil, Reihenfolge stabil."""
    out, gruppe, groesse = [], [], 64
    for z in zeilen:
        laenge = len(_kanonisch(z)) + 2
        if len(gruppe) >= MAX_ZEILEN_TEIL or (gruppe and groesse + laenge > 950_000):
            out.append({art: gruppe})
            gruppe, groesse = [], 64
        gruppe.append(z)
        groesse += laenge
    if gruppe:
        out.append({art: gruppe})
    return out


def leere_quittung(bid: str) -> dict:
    return {"id": bid, "ergebnisse": {}, "versuche": 0, "unterwegs": None, "gift": 0}


class Spool:
    """Layout unter einem lokalen Ordner (siehe Modulkopf):
         offen/<ns>_<id>.json, offen/<ns>_<id>.quittung
         quarantaene/<ns>_<id>.json (+ .grund, .quittung)
         quittungen.json (Statusbuch), ablage.lock, sender.lock"""

    def __init__(self, ordner, *, min_frei: int = MIN_FREI_BYTES, max_dateien: int = MAX_DATEIEN,
                 max_bytes_gesamt: int = MAX_BYTES_GESAMT, max_quar_dateien: int = MAX_QUAR_DATEIEN,
                 max_quar_bytes: int = MAX_QUAR_BYTES):
        self.ordner = Path(ordner)
        self.anlegen = True              # Aufrufer im Betrieb: False (kein stilles Neuanlegen)
        self.offen = self.ordner / "offen"
        self.quar = self.ordner / "quarantaene"
        self.min_frei, self.max_dateien, self.max_bytes_gesamt = min_frei, max_dateien, max_bytes_gesamt
        self.max_quar_dateien, self.max_quar_bytes = max_quar_dateien, max_quar_bytes
        self.letzter_fehler: str | None = None
        self.defekt_im_lauf = 0
        self.io_fehler_im_lauf = 0
        self._sperre_fd = None
        self.zf_zurueckgestellt: set = set()   # Dateinamen zurueckgestellter Komponenten (dieser Lauf)
        self.zf_gruende: list = []             # Gruende dieser Zurueckstellungen (feste Kennungen)

    # ---------------------------------------------------------------- Ort
    @staticmethod
    def _basis() -> str:
        """Zugelassene Basis: %LOCALAPPDATA% ohne Temp (Storage Sense raeumt Temp). Tests setzen
        _TEST_BASIS auf ihren Temp-Ordner."""
        if _TEST_BASIS:
            return os.path.normcase(os.path.normpath(_TEST_BASIS))
        return os.path.normcase(os.path.normpath(os.environ.get("LOCALAPPDATA", "")))

    def _ordner_pruefen(self) -> None:
        """Nur Zeichenketten pruefen, bevor irgendein Dateizugriff passiert (kein Netz)."""
        s = str(self.ordner)
        if not all(32 <= ord(c) < 127 for c in s):
            raise SpoolFehler("ordner_unzulaessig")          # nur druckbares ASCII (keine Unicode-Faltung)
        klein = s.lower().replace("/", "\\")
        if any(t in klein for t in VERBOTENE_TEILE):
            raise SpoolFehler("ordner_unzulaessig")
        if re.search(r"~\d", klein):
            raise SpoolFehler("ordner_unzulaessig")          # 8.3-Kurzname: Ziel per Zeichenkette nicht pruefbar
        if any(t.endswith((".", " ")) for t in klein.split("\\")[1:] if t):
            raise SpoolFehler("ordner_unzulaessig")          # Windows-Alias ("Temp.", "x ") oder '.'/'..'

        if os.name != "nt":
            return
        if klein.startswith("\\\\") or not re.match(r"^[a-z]:\\", klein):
            raise SpoolFehler("ordner_unzulaessig")
        basis = self._basis()
        if not re.match(r"^[a-z]:\\", basis):
            raise SpoolFehler("ordner_unzulaessig")
        norm = os.path.normcase(os.path.normpath(s))
        if not norm.startswith(basis + os.sep):
            raise SpoolFehler("ordner_unzulaessig")
        if not _TEST_BASIS:
            temp = os.path.normcase(os.path.join(os.environ.get("LOCALAPPDATA", ""), "Temp"))
            if norm == temp or norm.startswith(temp + os.sep):
                raise SpoolFehler("ordner_unzulaessig")
        import ctypes
        if ctypes.windll.kernel32.GetDriveTypeW(norm[:3]) != 3:          # DRIVE_FIXED
            raise SpoolFehler("ordner_unzulaessig")

    def _keine_umleitung(self) -> None:
        """VOR dem Anlegen: jede schon bestehende Pfadkomponente (auch die Eltern) darf kein
        Reparse-Punkt/Symlink sein; der aufgeloeste Pfad bleibt unter der Basis."""
        teile = Path(os.path.normpath(str(self.ordner))).parts
        p = Path(teile[0])
        for t in teile[1:]:
            p = p / t
            try:
                st = os.lstat(p)
            except FileNotFoundError:
                break                                   # Rest wird erst angelegt
            if getattr(st, "st_file_attributes", 0) & 0x400 or os.path.islink(p):
                raise SpoolFehler("ordner_unzulaessig")
        if os.name == "nt":
            echt = os.path.normcase(os.path.realpath(self.ordner))
            if not echt.startswith(self._basis() + os.sep) or any(t in echt for t in VERBOTENE_TEILE):
                raise SpoolFehler("ordner_unzulaessig")
            if not _TEST_BASIS:
                temp = os.path.normcase(os.path.join(os.environ.get("LOCALAPPDATA", ""), "Temp"))
                if echt == temp or echt.startswith(temp + os.sep):
                    raise SpoolFehler("ordner_unzulaessig")

    def _vorbereiten(self) -> None:
        self._ordner_pruefen()
        self._keine_umleitung()
        if not self.anlegen:
            # Betrieb: Spool UND beide Unterordner muessen bestehen (einrichten); nie still neu anlegen
            if not all(os.path.isdir(x) for x in (self.ordner, self.offen, self.quar)):
                raise SpoolFehler("nicht_eingerichtet")
        else:
            self.offen.mkdir(parents=True, exist_ok=True)
            self.quar.mkdir(parents=True, exist_ok=True)
        for x in (self.offen, self.quar):              # nach dem Anlegen erneut (Wettlauf)
            st = os.lstat(x)
            if getattr(st, "st_file_attributes", 0) & 0x400 or os.path.islink(x):
                raise SpoolFehler("ordner_unzulaessig")

    # ---------------------------------------------------------------- Sperren
    def _sperre(self, name: str, warte_s: float):
        if not eintrag_ok(self.ordner / name):
            return None                                   # nie ueber Umleitung/Hardlink oeffnen (fail-closed)
        fd = os.open(self.ordner / name, os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0), 0o600)
        ende = time.monotonic() + warte_s
        while True:
            try:
                if os.name == "nt":
                    import msvcrt
                    msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return fd
            except OSError:
                if time.monotonic() >= ende:
                    os.close(fd)
                    return None
                time.sleep(0.02)

    @staticmethod
    def _freigeben(fd) -> None:
        if fd is None:
            return
        try:
            if os.name == "nt":
                import msvcrt
                os.lseek(fd, 0, 0)
                msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
        except OSError:
            pass
        finally:
            os.close(fd)

    def sender_sperren(self) -> bool:
        try:
            self._vorbereiten()
            fd = self._sperre("sender.lock", 0)
        except (OSError, SpoolFehler):
            return False
        if fd is None:
            return False
        self._sperre_fd = fd
        return True

    def sender_freigeben(self) -> None:
        self._freigeben(self._sperre_fd)
        self._sperre_fd = None

    # ---------------------------------------------------------------- Statusbuch
    def _status_laden(self) -> dict:
        p = self.ordner / "quittungen.json"
        if not _eintrag_pruefen(p):
            raise SpoolFehler("quittungen_defekt")          # Umleitung/Hardlink: nicht als Nachweis lesen
        try:
            roh = _lesen_mit_retry(p)
        except FileNotFoundError:
            return {}
        except OSError:
            raise IOFehler("status_lesen") from None
        try:
            x = json.loads(roh.decode("ascii"))
        except (ValueError, RecursionError):
            raise SpoolFehler("quittungen_defekt") from None
        if not (isinstance(x, dict) and x.get("v") == VERSION and isinstance(x.get("eintraege"), list)):
            raise SpoolFehler("quittungen_defekt")
        out = {}
        jetzt = int(time.time())
        for e in x["eintraege"]:
            if not (isinstance(e, list) and len(e) == 3 and isinstance(e[0], str)
                    and re.fullmatch(r"[0-9a-f]{32}", e[0]) and e[1] in ZUSTAENDE and _ganz(e[2])):
                raise SpoolFehler("quittungen_defekt")
            if e[1] != "quarantaene" and jetzt - e[2] > STATUS_HALTE_S:
                continue                                 # abgelaufen (wie beim Schreiben verdraengt), Quarantaene nie
            out[e[0]] = (e[1], e[2])
        return out

    def _status_setzen(self, bid: str, zustand: str) -> None:
        """Quarantaene-Nachweise werden nie verdraengt (voll -> SpoolFehler, fail-closed).
        bestaetigt/wiederholt verfallen nach STATUS_HALTE_S und sind auf MAX_STATUS begrenzt; spaete
        Duplikate entstehen nur binnen Sekunden (Threads), Temp-Reste werden nur juenger befoerdert."""
        st = self._status_laden()
        jetzt = int(time.time())
        st.pop(bid, None)
        st[bid] = (zustand, jetzt)
        quar = [[k, z, t] for k, (z, t) in st.items() if z == "quarantaene"]
        if len(quar) > MAX_QUAR_STATUS:
            raise SpoolFehler("statusbuch_voll")
        rest = [[k, z, t] for k, (z, t) in st.items() if z != "quarantaene" and jetzt - t <= STATUS_HALTE_S]
        if len(rest) > MAX_STATUS:
            raise SpoolFehler("statusbuch_voll")      # junge Nachweise nie verdraengen (fail-closed)
        eintraege = quar + rest
        _atomar_schreiben(self.ordner / "quittungen.json", _kanonisch({"v": VERSION, "eintraege": eintraege}))

    def status(self, bid: str) -> str | None:
        e = self._status_laden().get(bid)
        return e[0] if e else None

    # ---------------------------------------------------------------- Ablage (Callback)
    def enqueue(self, parts, meta: dict | None = None) -> bool:
        fd = None
        try:
            self._ordner_pruefen()
            teile, zaehler = teile_pruefen(parts)
            meta = meta_pruefen(meta)
            bid = _hash(teile)
            self._vorbereiten()
            fd = self._sperre("ablage.lock", ABLAGE_WARTE_S)
            if fd is None:
                raise SpoolFehler("ablage_belegt")
            self._zf_wiederherstellen()        # offene Zusammenfuehrung zuerst abschliessen (Runde 26)
            if bid in self._status_laden():
                self.letzter_fehler = None
                return True                    # endgueltig erledigt oder abgelehnt: nicht erneut
            if self._ersatz_fuer(bid, meta):
                self.letzter_fehler = None
                return True                    # schon zusammengefuehrt: Abwertung an das Ersatzbuendel
            if self._gueltig_vorhanden(bid, teile, meta):
                self.letzter_fehler = None
                return True                    # gleiches Buendel liegt schon gueltig (z. B. Thread nach Frist)
            ns = _ns_monoton()
            kopf = {"v": VERSION, "id": bid, "angelegt_ns": ns, "meta": meta, "zaehler": zaehler, "teile": teile}
            daten = _kanonisch({**kopf, "pruefsumme": _hash(kopf)})
            if len(daten) > MAX_BYTES_BUENDEL:
                raise SpoolFehler("buendel_zu_gross")
            self._platz_pruefen(len(daten))
            ziel = self.offen / f"{ns:020d}_{bid}.json"
            _atomar_schreiben(ziel, daten)
            if self._lesen(ziel) is None:      # Nachkontrolle: wirklich gueltig auf der Platte
                raise SpoolFehler("ablage_nicht_gueltig")
            self.letzter_fehler = None
            return True
        except SpoolFehler as e:
            self.letzter_fehler = str(e)
        except IOFehler:
            self.letzter_fehler = "ablage_fehler"
        except (OSError, ValueError, TypeError, OverflowError, RecursionError):
            self.letzter_fehler = "ablage_fehler"
        finally:
            self._freigeben(fd)
        return False

    def _gueltig_vorhanden(self, bid: str, teile: list, meta: dict) -> bool:
        """Gleiches Buendel liegt gueltig? Dann watch_complete konservativ zusammenfuehren
        (einmal unvollstaendig bleibt unvollstaendig), market muss gleich sein. Laeuft unter ablage.lock;
        der Sender liest meta vor dem Abschluss ebenfalls unter ablage.lock neu."""
        for p in self.offen.iterdir():
            m = NAME_RE.match(p.name)
            if m and m.group(2) == bid and p.is_file():
                b = self._lesen(p)
                if b is None or b["teile"] != teile:
                    continue
                alt = b["meta"]
                if "market" in meta and alt.get("market") not in (None, meta["market"]):
                    continue
                neu = dict(alt)
                if "market" in meta:
                    neu["market"] = meta["market"]
                for k in ("room_id", "lauf"):            # erste Zuordnung bleibt (gleiche Teile = gleicher Raum)
                    if k in meta and k not in neu:
                        neu[k] = meta[k]
                if "watch_complete" in meta or "watch_complete" in alt:
                    neu["watch_complete"] = bool(alt.get("watch_complete", False)) and bool(meta.get("watch_complete", False))
                if neu != alt:
                    kopf = {k: b[k] for k in ("v", "id", "angelegt_ns", "zaehler", "teile")}
                    kopf["meta"] = neu
                    _atomar_schreiben(p, _kanonisch({**kopf, "pruefsumme": _hash(kopf)}))
                    if self._lesen(p) is None:
                        raise SpoolFehler("ablage_nicht_gueltig")
                return True
        return False

    def meta_herabsetzen(self, lauf: str, room_id: str) -> int:
        """watch_complete aller offenen Buendel eines Raums in diesem Lauf dauerhaft auf False setzen
        (Watchlist wurde nach dem letzten enqueue unvollstaendig). Unter ablage.lock; Fehler -> SpoolFehler."""
        meta_pruefen({"lauf": lauf, "room_id": room_id})
        try:                                       # auch Vorbereitung/Sperre: jeder OSError -> SpoolFehler
            self._vorbereiten()
            fd = self._sperre("ablage.lock", ABLAGE_WARTE_S)
        except (OSError, IOFehler):
            raise SpoolFehler("ablage_fehler") from None
        if fd is None:
            raise SpoolFehler("ablage_belegt")
        n = 0
        try:
            try:
                self._zf_wiederherstellen()          # offene Zusammenfuehrung zuerst abschliessen (Runde 26)
            except (OSError, IOFehler):
                raise SpoolFehler("ablage_fehler") from None
            for p in self.offen.iterdir():
                if not NAME_RE.match(p.name):
                    continue
                try:
                    b = self._lesen(p)
                except IOFehler:
                    raise SpoolFehler("ablage_fehler") from None
                if b is None or b["meta"].get("lauf") != lauf or b["meta"].get("room_id") != room_id:
                    continue
                if b["meta"].get("watch_complete") is False:
                    continue
                kopf = {k: b[k] for k in ("v", "id", "angelegt_ns", "zaehler", "teile")}
                kopf["meta"] = dict(b["meta"], watch_complete=False)
                _atomar_schreiben(p, _kanonisch({**kopf, "pruefsumme": _hash(kopf)}))
                if self._lesen(p) is None:
                    raise SpoolFehler("ablage_nicht_gueltig")
                n += 1
        except OSError:
            raise SpoolFehler("ablage_fehler") from None
        finally:
            self._freigeben(fd)
        return n

    def _platz_pruefen(self, neu: int) -> None:
        n = groesse = 0
        for p in self.offen.iterdir():
            try:
                groesse += p.lstat().st_size
                n += 1
            except FileNotFoundError:
                continue
            except OSError:                        # z. B. delete-pending: konservativ voll zaehlen
                groesse += MAX_BYTES_BUENDEL
                n += 1
        if n >= self.max_dateien:
            raise SpoolFehler("ablage_voll_dateien")
        if groesse + neu > self.max_bytes_gesamt:
            raise SpoolFehler("ablage_voll_bytes")
        qn, qb = self._quar_bestand()
        if qn >= self.max_quar_dateien or qb >= self.max_quar_bytes:
            raise SpoolFehler("quarantaene_voll")
        if shutil.disk_usage(self.ordner).free - neu < self.min_frei:
            raise SpoolFehler("platte_voll")

    def _quar_bestand(self) -> tuple[int, int]:
        """Bestand der Quarantaene; nicht lesbare Eintraege zaehlen konservativ mit (nie unterschaetzen).
        Fehlt der Ordner im Betrieb (anlegen=False), ist der Bestand unbekannt: -1 (verhindert import_ok)."""
        if not self.anlegen and not os.path.isdir(self.quar):
            return -1, 0
        n = b = 0
        if os.path.isdir(self.quar):
            for p in self.quar.iterdir():
                passt = NAME_RE.match(p.name) is not None
                try:
                    b += p.lstat().st_size
                except FileNotFoundError:
                    continue
                except OSError:
                    b += MAX_BYTES_BUENDEL
                if passt:
                    n += 1
        return n, b

    # ---------------------------------------------------------------- Lesen/Pruefen
    def _lesen(self, p: Path, name: str | None = None) -> dict | None:
        """Gueltiges Buendel oder None (Inhalt defekt). Lokaler Lesefehler -> IOFehler."""
        if not _eintrag_pruefen(p):
            return None                                     # Umleitung/Hardlink: wie defekt (Quarantaene)
        try:
            roh = _lesen_mit_retry(p)
        except FileNotFoundError:
            return None
        except OSError:
            raise IOFehler("buendel_lesen") from None
        try:
            b = json.loads(roh.decode("ascii"))
            m = NAME_RE.match(name or p.name)
            teile, zaehler = teile_pruefen(tuple(b["teile"]))
            meta_pruefen(b.get("meta"))
            kopf = {k: b[k] for k in ("v", "id", "angelegt_ns", "meta", "zaehler", "teile")}
            if (b["v"] != VERSION or not m or b["id"] != m.group(2) or _hash(teile) != b["id"]
                    or b["zaehler"] != zaehler or b.get("pruefsumme") != _hash(kopf)):
                return None
            return b
        except (ValueError, KeyError, TypeError, SpoolFehler, RecursionError):
            return None

    def quittung_lesen(self, p: Path, b: dict) -> dict:
        q = p.with_suffix(".quittung")
        text = None
        if not _eintrag_pruefen(q):
            raise SpoolFehler("quittung_defekt")
        for versuch in range(3):
            try:
                text = q.read_text(encoding="ascii")
                break
            except FileNotFoundError:
                return leere_quittung(b["id"])
            except PermissionError:          # Windows-Sharing (Scanner/Indexer): kurz warten
                if versuch == 2:
                    raise IOFehler("quittung_lesen") from None
                time.sleep(0.05)
            except (UnicodeDecodeError, IsADirectoryError):
                raise SpoolFehler("quittung_defekt") from None
            except OSError:
                raise IOFehler("quittung_lesen") from None
        try:
            x = json.loads(text)
        except (ValueError, RecursionError):
            raise SpoolFehler("quittung_defekt") from None
        n_teile = len(b["teile"])
        if not (isinstance(x, dict) and set(x) == {"id", "ergebnisse", "versuche", "unterwegs", "gift"}
                and x["id"] == b["id"] and _ganz(x["versuche"]) and _ganz(x["gift"])
                and (x["unterwegs"] is None or _ganz(x["unterwegs"], 0, n_teile - 1))
                and isinstance(x["ergebnisse"], dict)):
            raise SpoolFehler("quittung_defekt")
        for k, e in x["ergebnisse"].items():
            # kanonischer Schluessel ("0", nie "00"), bekannter Status
            if not (re.fullmatch(r"0|[1-9]\d?", k) and int(k) < n_teile and isinstance(e, dict)
                    and e.get("status") in TEIL_STATI):
                raise SpoolFehler("quittung_defekt")
            st = e["status"]
            if st == "abgelehnt":
                if set(e) != {"status"}:
                    raise SpoolFehler("quittung_defekt")
                continue
            (_art, zeilen), = b["teile"][int(k)].items()
            n = len(zeilen)
            if not (set(e) == {"status", "gesendet", "angenommen"} and _ganz(e["gesendet"]) and e["gesendet"] == n
                    and _ganz(e["angenommen"], 0, n)):
                raise SpoolFehler("quittung_defekt")
            a = e["angenommen"]
            # statusabhaengige Invarianten (Codex v3 P2-2)
            if (st == "vollstaendig" and a != n) or (st == "wiederholt" and a != 0) \
                    or (st == "fehlbetrag" and a >= n):
                raise SpoolFehler("quittung_defekt")
        return x

    def _ort_unveraendert(self) -> None:
        """Vor jeder Dateioperation nach einem externen Aufruf: Spool, offen, quarantaene ohne Umleitung
        (lstat je Komponente, aufgeloester Pfad unter der Basis). Sonst UmleitungFehler (ein OSError)."""
        try:
            self._ordner_pruefen()
            for o in (self.ordner, self.offen, self.quar):
                if not os.path.lexists(o):
                    continue
                Spool(o)._keine_umleitung()
                st = os.lstat(o)
                if not stat.S_ISDIR(st.st_mode) or getattr(st, "st_file_attributes", 0) & 0x400:
                    raise SpoolFehler("ordner_unzulaessig")
        except (SpoolFehler, OSError):
            raise UmleitungFehler("ablage_umgeleitet") from None

    def quittung_schreiben(self, p: Path, q: dict) -> None:
        self._ort_unveraendert()
        _atomar_schreiben(p.with_suffix(".quittung"), _kanonisch(q))

    # ---------------------------------------------------------------- Sender-Bestand
    # ---------------------------------------------------------------- Messzeilen zusammenfuehren (Runden 25/26)
    def zusammenfuehren(self) -> int:
        """Vor dem Versand (unter sender.lock): NUR noch nie versuchte Buendel (keine .quittung, nicht im Statusbuch)
        desselben Raums und Laufs (market, room_id, lauf), die ueber gemeinsame Import-Schluessel ihrer Messzeilen
        zusammenhaengen (Komponente), werden ersetzt: Ereignisse unveraendert und in Reihenfolge, je Schluessel EINE
        Zeile (None ueberschreibt nichts, der zuletzt eingegangene Wert zaehlt), verteilt auf so viele Ersatzbuendel
        wie noetig (nach dem Zusammenfuehren ist jeder Schluessel eindeutig). Absturzsicher ueber ZF_JOURNAL;
        die Zuordnung Original -> Ersatz (ZF_ERSETZT) haelt Wiederholungen idempotent. Liefert die Zahl der
        Komponenten."""
        self._ort_unveraendert()
        fd = self._sperre("ablage.lock", ABLAGE_WARTE_S)
        if fd is None:
            raise SpoolFehler("ablage_belegt")
        try:
            self._zf_wiederherstellen()
            return self._zf_gruppen()
        finally:
            self._freigeben(fd)

    def festlegen(self) -> list:
        """Unter sender.lock: offenes Journal abschliessen, Temp-Reste befoerdern, zusammenfuehren und den
        Versandbestand festlegen - alles unter EINER durchgehenden ablage.lock (danach eintreffende Buendel
        bleiben fuer den naechsten Lauf liegen)."""
        self._ort_unveraendert()
        fd = self._sperre("ablage.lock", ABLAGE_WARTE_S)
        if fd is None:
            raise SpoolFehler("ablage_belegt")
        try:
            self._zf_wiederherstellen()
            if self._sperre_fd is not None:
                self._aufraeumen_gesperrt(self._status_laden(), ohne_alter=True)
            self._zf_gruppen()
            return [x for x in self.offene(gehalten=True) if x[0].name not in self.zf_zurueckgestellt]
        finally:
            self._freigeben(fd)

    # Zuordnung Original -> Ersatzbuendel ---------------------------------------------------------------
    def _ersetzt_laden(self) -> dict:
        j = self.ordner / ZF_ERSETZT
        if not os.path.lexists(j):
            return {}
        if not _eintrag_pruefen(j):
            raise SpoolFehler("ersetzt_defekt")
        try:
            x = json.loads(_lesen_mit_retry(j).decode("ascii"))
        except (ValueError, RecursionError):
            raise SpoolFehler("ersetzt_defekt") from None
        except OSError:
            raise IOFehler("ersetzt_lesen") from None
        if not (isinstance(x, dict) and x.get("v") == 1 and isinstance(x.get("eintraege"), list)):
            raise SpoolFehler("ersetzt_defekt")
        out = {}
        for e in x["eintraege"]:
            if not (isinstance(e, list) and len(e) == 3 and isinstance(e[0], str)
                    and re.fullmatch(r"[0-9a-f]{32}", e[0]) and isinstance(e[1], list) and e[1]
                    and all(isinstance(i, str) and re.fullmatch(r"[0-9a-f]{32}", i) for i in e[1]) and _ganz(e[2])):
                raise SpoolFehler("ersetzt_defekt")
            out[e[0]] = (list(e[1]), e[2])
        return out

    def _ersetzt_eintragen(self, alt_ids: list, neu_ids: list) -> None:
        d = self._ersetzt_laden()
        jetzt = int(time.time())
        d = {k: v for k, v in d.items() if jetzt - v[1] <= STATUS_HALTE_S}       # wie Statusbuch: 24 h
        alt_set = set(alt_ids)
        for k, (ziele, _ts) in list(d.items()):         # A -> M und jetzt M -> N: A zeigt danach auf N
            if alt_set & set(ziele):
                d[k] = (sorted((set(ziele) - alt_set) | set(neu_ids)), jetzt)
        for a in alt_ids:
            d[a] = (sorted(set(d.get(a, ([], 0))[0]) | set(neu_ids)), jetzt)
        if len(d) > MAX_ERSETZT:
            raise SpoolFehler("ersetzt_voll")                                   # fail-closed: kein Zusammenfuehren
        _atomar_schreiben(self.ordner / ZF_ERSETZT,
                          _kanonisch({"v": 1, "eintraege": [[k, v[0], v[1]] for k, v in sorted(d.items())]}))

    def _watch_abwerten(self, ids: set) -> None:
        """Konservative Metadaten (watch_complete False) auf liegende Buendel mit diesen IDs uebertragen."""
        for q in self.offen.iterdir():
            m = NAME_RE.match(q.name)
            if not m or m.group(2) not in ids:
                continue
            b = self._lesen(q)
            if b is None or b["meta"].get("watch_complete") is False:
                continue
            kopf = {k: b[k] for k in ("v", "id", "angelegt_ns", "zaehler", "teile")}
            kopf["meta"] = dict(b["meta"], watch_complete=False)
            _atomar_schreiben(q, _kanonisch({**kopf, "pruefsumme": _hash(kopf)}))
            if self._lesen(q) is None:
                raise SpoolFehler("ablage_nicht_gueltig")

    def _ersatz_fuer(self, bid: str, meta: dict) -> bool:
        """enqueue eines bereits ersetzten Originals: nicht erneut ablegen; eine Abwertung an die Ersatzbuendel."""
        ers = self._ersetzt_laden()
        e = ers.get(bid)
        if e is None:
            return False
        if meta.get("watch_complete") is not True:      # fehlt oder False: unvollstaendig (wie beim Versand)
            ziele, gesehen = set(e[0]), set()
            while ziele - gesehen:                      # transitiv (zusaetzlich zur Umstellung), mit Zyklenschutz
                x = (ziele - gesehen).pop()
                gesehen.add(x)
                if x in ers:
                    ziele |= set(ers[x][0])
            self._watch_abwerten(ziele)
        return True

    # Journal ------------------------------------------------------------------------------------------
    def _zf_wiederherstellen(self) -> None:
        """Unter ablage.lock: eine offene Zusammenfuehrung eindeutig abschliessen (auch der normale Abschluss).
        Alle Ersatzbuendel gueltig -> Abwertungen der Originale uebernehmen, Zuordnung speichern, Originale
        loeschen. Sonst Ersatzbuendel verwerfen, Originale bleiben."""
        j = self.ordner / ZF_JOURNAL
        if not os.path.lexists(j):
            return
        if not _eintrag_pruefen(j):
            raise SpoolFehler("zf_journal_defekt")
        try:
            x = json.loads(_lesen_mit_retry(j).decode("ascii"))
        except (ValueError, RecursionError):
            raise SpoolFehler("zf_journal_defekt") from None
        except OSError:
            raise IOFehler("zf_journal_lesen") from None
        if not (isinstance(x, dict) and set(x) == {"v", "alt", "neu", "fertig"} and x["v"] == 3
                and isinstance(x["alt"], list) and len(x["alt"]) >= 2 and isinstance(x["neu"], list)
                and isinstance(x["fertig"], list) and (x["neu"] or x["fertig"])
                and all(isinstance(n, str) and NAME_RE.match(n) for n in x["alt"] + x["neu"])
                and all(isinstance(i, str) and re.fullmatch(r"[0-9a-f]{32}", i) for i in x["fertig"])
                and not set(x["alt"]) & set(x["neu"])):
            raise SpoolFehler("zf_journal_defekt")
        neu = [self.offen / n for n in x["neu"]]
        for n in x["neu"]:                              # Temp-Reste der Ersatzbuendel nie spaeter befoerdern
            for t in self.offen.glob(f".{n}.*.tmp"):
                try:
                    t.unlink()
                except FileNotFoundError:
                    pass
        if all(os.path.lexists(q) and self._lesen(q) is not None for q in neu):
            alt = [self.offen / n for n in x["alt"]]
            if any(os.path.lexists(q) and (b := self._lesen(q)) is not None and b["meta"].get("watch_complete") is False
                   for q in alt):
                self._watch_abwerten({NAME_RE.match(q.name).group(2) for q in neu})   # Abwertung nie verlieren
            self._ersetzt_eintragen(sorted({NAME_RE.match(n).group(2) for n in x["alt"]}),
                                    [NAME_RE.match(n).group(2) for n in x["neu"]] + x["fertig"])
            for q in alt:
                try:
                    q.unlink()
                except FileNotFoundError:
                    pass
        else:
            for q in neu:                               # unvollstaendig: Ersatz verwerfen, Originale bleiben
                try:
                    q.unlink()
                except FileNotFoundError:
                    pass
        j.unlink()

    # Gruppen und Komponenten ---------------------------------------------------------------------------
    def _zf_gruppen(self) -> int:
        status = self._status_laden()
        self.zf_zurueckgestellt = set()
        self.zf_gruende = []
        je_id: dict = {}
        for q in sorted(self.offen.iterdir(), key=lambda x: x.name):
            mm = NAME_RE.match(q.name)
            if mm:
                je_id.setdefault(mm.group(2), []).append(q)
        gruppen: dict = {}
        for bid, dateien in je_id.items():
            if bid in status or any(os.path.lexists(q.with_suffix(".quittung")) for q in dateien):
                continue                                 # schon versucht (oder unklar): nie umschreiben
            alle = [(q, self._lesen(q)) for q in dateien]
            gelesen = [(q, b) for q, b in alle if b is not None]   # defekte Kopien: offene() -> Quarantaene
            if not gelesen:
                continue
            q0, b0 = gelesen[0]
            if len(gelesen) < len(alle) or (any("watch_complete" in b["meta"] for _q, b in gelesen)
                                            and any(b["meta"].get("watch_complete") is not True for _q, b in gelesen)):
                b0 = dict(b0, meta=dict(b0["meta"], watch_complete=False))   # Abwertung einer Kopie gilt
            m = b0["meta"]
            if not all(k in m for k in ("market", "room_id", "lauf")):
                continue
            b0 = dict(b0, _zusatz=[q for q, _b in gelesen[1:]])   # weitere Dateien derselben ID: mit ersetzen
            gruppen.setdefault((m["market"], m["room_id"], m["lauf"]), []).append((q0, b0))
        n = 0
        for gruppe in gruppen.values():
            for komp in self._zf_komponenten(gruppe):
                if len(komp) < 2:
                    continue
                try:
                    self._zf_eine_komponente(komp, status)
                    n += 1
                except SpoolFehler as e:
                    if str(e) not in ZF_ZURUECK:
                        raise
                    # nicht schreibbar (Platz/Zuordnung voll): Komponente in diesem Lauf zurueckstellen - nie die
                    # Originale einzeln senden, der Rest des Bestands geht trotzdem (keine Gesamtblockade)
                    self.zf_zurueckgestellt |= {x.name for q, b in komp for x in [q] + b.get("_zusatz", [])}
                    if str(e) not in self.zf_gruende:
                        self.zf_gruende.append(str(e))
        return n

    @staticmethod
    def _zf_komponenten(gruppe: list) -> list:
        """Zusammenhangskomponenten: Buendel haengen zusammen, wenn sie einen Messschluessel teilen."""
        eltern = list(range(len(gruppe)))

        def wurzel(i):
            while eltern[i] != i:
                eltern[i] = eltern[eltern[i]]
                i = eltern[i]
            return i
        erster: dict = {}
        for i, (_q, b) in enumerate(gruppe):
            for t in b["teile"]:
                for z in t.get("metrics", []):
                    k = _mess_schluessel(z)
                    if k is None:
                        continue
                    if k in erster:
                        eltern[wurzel(i)] = wurzel(erster[k])
                    else:
                        erster[k] = i
        komp: dict = {}
        for i in range(len(gruppe)):
            komp.setdefault(wurzel(i), []).append(gruppe[i])
        return [sorted(v, key=lambda x: x[0].name) for v in komp.values()]

    def _zf_eine_komponente(self, komp: list, status: dict) -> None:
        ev_teile, zusammen, reihe, ohne = [], {}, [], []
        for _q, b in komp:
            for t in b["teile"]:
                (art, zeilen), = t.items()
                if art == "events":
                    ev_teile.append(t)                   # Ereignisteile 1:1 aus den Originalen
                    continue
                for z in zeilen:
                    k = _mess_schluessel(z)
                    if k is None:
                        ohne.append(z)
                        continue
                    if k not in zusammen:
                        zusammen[k] = {}
                        reihe.append(k)
                    zusammen[k].update({f: v for f, v in z.items() if v is not None})
        alle_teile = ev_teile + _teilen("metrics", [zusammen[k] for k in reihe] + ohne)
        meta = {k: komp[0][1]["meta"][k] for k in ("market", "room_id", "lauf")}
        if any("watch_complete" in b["meta"] for _q, b in komp):
            meta["watch_complete"] = all(b["meta"].get("watch_complete") is True for _q, b in komp)
        neu, daten_je, fertig = [], [], []
        stuecke, akt, groesse = [], [], 0
        for t in alle_teile:                            # nach Teilezahl UND Bytes stueckeln (Schluessel eindeutig)
            g = len(_kanonisch(t)) + 64
            if akt and (len(akt) >= MAX_TEILE or groesse + g > MAX_BYTES_BUENDEL - 4096):
                stuecke.append(akt)
                akt, groesse = [], 0
            akt.append(t)
            groesse += g
        if akt:
            stuecke.append(akt)
        for stueck in stuecke:
            teile, zaehler = teile_pruefen(tuple(stueck))
            bid = _hash(teile)
            if bid in status:
                if status[bid][0] != "bestaetigt" or meta.get("watch_complete") is not True:
                    # gleicher Inhalt war "wiederholt" (ohne Nachweis) oder in Quarantaene, oder die Komponente ist
                    # unvollstaendig (watch_complete False ginge mit den Originalen verloren): nie als erledigt werten;
                    # Komponente zurueckstellen (nie ok, Alarm; wiederholt verfaellt nach 24 h, Quarantaene: Mensch)
                    raise SpoolFehler("zf_status_unklar")
                fertig.append(bid)                       # gleicher Inhalt schon bestaetigt: nicht erneut anlegen
                continue
            ns = _ns_monoton()
            kopf = {"v": VERSION, "id": bid, "angelegt_ns": ns, "meta": meta, "zaehler": zaehler, "teile": teile}
            daten = _kanonisch({**kopf, "pruefsumme": _hash(kopf)})
            if len(daten) > MAX_BYTES_BUENDEL:
                raise SpoolFehler("buendel_zu_gross")
            neu.append(self.offen / f"{ns:020d}_{bid}.json")
            daten_je.append(daten)
        alt = [x for q, b in komp for x in [q] + b.get("_zusatz", [])]
        # Vorpruefungen VOR dem Journal: Zuordnung hat Platz; Platte traegt die Ersatzbuendel neben den Originalen
        jetzt = int(time.time())
        aktiv = {k for k, v in self._ersetzt_laden().items() if jetzt - v[1] <= STATUS_HALTE_S}
        if len(aktiv | {NAME_RE.match(x.name).group(2) for x in alt}) > MAX_ERSETZT:
            raise SpoolFehler("ersetzt_voll")
        if shutil.disk_usage(self.ordner).free - sum(len(d) for d in daten_je) < self.min_frei:
            raise SpoolFehler("platte_voll")
        _atomar_schreiben(self.ordner / ZF_JOURNAL, _kanonisch(
            {"v": 3, "alt": [x.name for x in alt], "neu": [q.name for q in neu], "fertig": fertig}))
        for q, daten in zip(neu, daten_je):            # Paketstand dauerhaft VOR jedem Versand
            _atomar_schreiben(q, daten)
            if self._lesen(q) is None:
                raise SpoolFehler("ablage_nicht_gueltig")
        self._zf_wiederherstellen()                     # derselbe Abschluss wie nach einem Absturz

    def offene(self, gehalten: bool = False) -> list[tuple[Path, dict]]:
        """Offene, gueltige Buendel, aelteste zuerst, je ID genau einmal. Aufraeumen nur unter der
        Sendersperre. Defekte -> Quarantaene (defekt_im_lauf); Lesefehler -> io_fehler_im_lauf.
        gehalten=True: der Aufrufer haelt ablage.lock bereits (festlegen) und hat schon aufgeraeumt."""
        self.defekt_im_lauf = self.io_fehler_im_lauf = 0
        if not self.offen.is_dir():
            return []
        status = self._status_laden()
        if self._sperre_fd is not None and not gehalten:
            self._aufraeumen(status)
        gruppen: dict[str, list[Path]] = {}
        for p in sorted(x for x in self.offen.iterdir() if NAME_RE.match(x.name)):
            gruppen.setdefault(NAME_RE.match(p.name).group(2), []).append(p)
        out = []
        for bid, dateien in gruppen.items():
            gueltig = []
            if len(dateien) > 1 and self._sperre_fd is not None and any(
                    os.path.lexists(p.with_suffix(".quittung")) and self._lesen(p) is None for p in dateien):
                for p in dateien:                         # Fortschritt einer Kopie unlesbar: nie erneut senden
                    if not self.in_quarantaene(p, "quittung_unklar"):
                        raise IOFehler("quarantaene_fehlgeschlagen")
                self.defekt_im_lauf += 1
                continue
            for p in dateien:
                b = self._lesen(p)                 # IOFehler geht an den Aufrufer: Lauf stoppt vor dem Netz
                if b is None:
                    self.defekt_im_lauf += 1
                    if not self.in_quarantaene(p, "buendel_defekt"):
                        raise IOFehler("quarantaene_fehlgeschlagen")
                else:
                    gueltig.append((p, b))
            if not gueltig:
                continue
            if len(gueltig) > 1 and self._sperre_fd is not None:
                # Duplikate derselben ID: Datei mit dem meisten Fortschritt behalten, Ergebnisse,
                # unterwegs und gift der anderen uebernehmen, andere loeschen
                quitt = []
                for p2, b2 in gueltig:
                    try:
                        quitt.append(self.quittung_lesen(p2, b2))
                    except SpoolFehler:
                        quitt.append(None)
                if any(q is None for q in quitt):
                    # unklar, was schon gesendet wurde: alle Kopien in die Quarantaene, nie erneut
                    for p2, _b2 in gueltig:
                        if not self.in_quarantaene(p2, "quittung_defekt"):
                            raise IOFehler("quarantaene_fehlgeschlagen")
                    self.defekt_im_lauf += 1
                    continue
                reihen = sorted(range(len(gueltig)), key=lambda i: (-len(quitt[i]["ergebnisse"]), gueltig[i][0].name))
                q = quitt[reihen[0]]
                for i in reihen[1:]:
                    for k, e in quitt[i]["ergebnisse"].items():
                        q["ergebnisse"].setdefault(k, e)
                    q["gift"] = max(q["gift"], quitt[i]["gift"])
                    q["versuche"] = max(q["versuche"], quitt[i]["versuche"])
                    if q["unterwegs"] is None:
                        q["unterwegs"] = quitt[i]["unterwegs"]
                if q["unterwegs"] is not None and str(q["unterwegs"]) in q["ergebnisse"]:
                    q["unterwegs"] = None
                behalten = gueltig[reihen[0]]
                # meta konservativ zusammenfuehren (einmal unvollstaendig bleibt unvollstaendig)
                meta = dict(behalten[1]["meta"])
                if any(x[1]["meta"].get("watch_complete") is not True for x in gueltig) \
                        and any("watch_complete" in x[1]["meta"] for x in gueltig):
                    meta["watch_complete"] = False
                fd = None if gehalten else self._sperre("ablage.lock", ABLAGE_WARTE_S)
                if fd is None and not gehalten:
                    raise IOFehler("ablage_belegt")
                try:
                    if meta != behalten[1]["meta"]:
                        kopf = {k: behalten[1][k] for k in ("v", "id", "angelegt_ns", "zaehler", "teile")}
                        kopf["meta"] = meta
                        _atomar_schreiben(behalten[0], _kanonisch({**kopf, "pruefsumme": _hash(kopf)}))
                        neu = self._lesen(behalten[0])
                        if neu is None:
                            raise IOFehler("ablage_nicht_gueltig")
                        behalten = (behalten[0], neu)
                    unversucht = not any(os.path.lexists(x[0].with_suffix(".quittung")) for x in gueltig)
                    if not unversucht:
                        self.quittung_schreiben(behalten[0], q)   # Fortschritt der Kopien zusammenfuehren
                    for i in reihen[1:]:
                        for x in (gueltig[i][0], gueltig[i][0].with_suffix(".quittung")):
                            try:
                                x.unlink()
                            except FileNotFoundError:
                                pass
                except OSError:
                    raise IOFehler("duplikat_bereinigen") from None
                finally:
                    self._freigeben(fd)
            else:
                behalten = gueltig[0]
            out.append(behalten)
        return out

    def _aufraeumen(self, status: dict) -> None:
        """Unter sender.lock UND ablage.lock (keine Befoerderung parallel zu enqueue). Jeder Fehler ausser
        FileNotFoundError -> IOFehler (Lauf stoppt vor dem Netz). Quittungen von Buendeln, die laut
        Statusbuch in der Quarantaene sind, werden nachgezogen statt geloescht."""
        fd = self._sperre("ablage.lock", ABLAGE_WARTE_S)
        if fd is None:
            raise IOFehler("ablage_belegt")
        try:
            self._aufraeumen_gesperrt(status)
        finally:
            self._freigeben(fd)

    def _aufraeumen_gesperrt(self, status: dict, ohne_alter: bool = False) -> None:
        grenze = time.time() - TMP_ALTER_S
        ids_offen = {NAME_RE.match(p.name).group(2) for p in self.offen.iterdir() if NAME_RE.match(p.name)}
        ersetzt = self._ersetzt_laden()                  # ersetzte Originale nie als Temp-Rest wiederbeleben
        for ordner in (self.ordner, self.offen, self.quar):
            for p in list(ordner.iterdir()):
                try:
                    if ordner == self.offen and p.suffix == ".quittung" and not p.with_suffix(".json").exists():
                        m_q = NAME_RE.match(p.with_suffix(".json").name)
                        if m_q and (status.get(m_q.group(2), (None,))[0] == "quarantaene"
                                    or (self.quar / p.with_suffix(".json").name).exists()):
                            _umbenennen(p, self.quar / p.name)      # Teilergebnisse nie verlieren
                            continue
                    m = TMP_RE.match(p.name)
                    if p.lstat().st_mtime > grenze and not (
                            ohne_alter and m and ordner == self.offen and NAME_RE.match(m.group(1))):
                        continue                         # festlegen (beide Sperren): Buendel-Temp-Reste sofort
                    if m:
                        inner = NAME_RE.match(m.group(1))
                        ziel = self.offen / m.group(1)
                        if (ordner == self.offen and inner and inner.group(2) not in status
                                and inner.group(2) not in ersetzt
                                and p.lstat().st_mtime > time.time() - STATUS_HALTE_S
                                and inner.group(2) not in ids_offen and not ziel.exists()
                                and self._lesen(p, name=m.group(1)) is not None):
                            _umbenennen(p, ziel)
                            ids_offen.add(inner.group(2))
                        else:
                            p.unlink()
                        continue
                    if p.suffix == ".quittung" and not p.with_suffix(".json").exists():
                        p.unlink()
                    elif ordner == self.quar and p.name.endswith(".json.grund") \
                            and not (self.quar / p.name[:-len(".grund")]).exists():
                        p.unlink()
                except FileNotFoundError:
                    continue
                except OSError:
                    raise IOFehler("aufraeumen") from None

    # ---------------------------------------------------------------- Uebergaenge
    def erledigt(self, p: Path, bid: str, zustand: str = "bestaetigt") -> None:
        """Erst Statusbuch (Nachweis), dann loeschen."""
        self._ort_unveraendert()
        self._status_setzen(bid, zustand)
        for x in (p, p.with_suffix(".quittung")):
            try:
                x.unlink()
            except FileNotFoundError:
                pass

    def in_quarantaene(self, p: Path, grund: str) -> bool:
        """Statusbuch zuerst (nie wieder senden), dann .grund, Buendel, Quittung verschieben.
        False, wenn Nachweis oder Verschieben scheitert (Aufrufer stoppt den Lauf)."""
        grund = grund if GRUND_RE.match(grund or "") else "unbekannt"
        m = NAME_RE.match(p.name)
        try:
            self._ort_unveraendert()
        except UmleitungFehler:
            return False
        try:
            if not self.anlegen and not (os.path.isdir(self.ordner) and os.path.isdir(self.quar)):
                return False                        # Betrieb: verschwundene Ablage nie still neu anlegen
            if m and grund != "buendel_defekt":     # defekte Datei: Inhalt passt evtl. nicht zur ID
                self._status_setzen(m.group(2), "quarantaene")
            if self.anlegen:
                self.quar.mkdir(parents=True, exist_ok=True)
            if not (self.quar / (p.name + ".grund")).exists():    # urspruenglichen Grund nie ueberschreiben
                _atomar_schreiben(self.quar / (p.name + ".grund"), grund.encode("ascii"))
            _umbenennen(p, self.quar / p.name)
        except (OSError, SpoolFehler, IOFehler):
            return False
        q = p.with_suffix(".quittung")
        try:
            if q.exists():
                _umbenennen(q, self.quar / q.name)
        except OSError:
            # Uebergang unvollstaendig: Lauf stoppt; _aufraeumen zieht die Quittung beim naechsten Lauf
            # anhand des Statusbuchs nach (nie als verwaist loeschen)
            return False
        return True


# -------------------------------------------------------------------- Abgleich + Zustand
def abgleich(gesendet: dict, antwort, *, wiederholung: bool = False) -> dict:
    """Streng je Teil (wie zoe_euler.import_abgleich): Antwort-dict ohne error, ok nicht False,
    jedes *_rejected gueltig und 0, written als dict, eigene Art 0..n, andere Art 0/fehlend.
    angenommen == gesendet -> vollstaendig; 0 beim zuvor unterwegs gewesenen Teil -> wiederholt
    (kein ok, kein Fehlbetrag); sonst fehlbetrag. rejected > 0 -> verworfen."""
    ergebnis = {"ok": True, "arten": {}}
    for art in ARTEN:
        n = int(gesendet.get(art, 0))
        if n == 0:
            continue
        st, a = "unbelegt", None
        # Regeln wie zoe_euler.import_abgleich (1e54064 Z. 514-525): dict mit written, kein error, KEIN
        # *_rejected-Feld (auch nicht 0), jeder Artzaehler (fehlend = 0) echte Ganzzahl, andere Art == 0
        if isinstance(antwort, dict) and isinstance(antwort.get("written"), dict) and "error" not in antwort \
                and antwort.get("ok") is not False:
            rej = {k: v for k, v in antwort.items() if str(k).endswith("_rejected")}
            w = antwort["written"]
            zaehler = {x: w.get(x, 0) for x in ARTEN}
            if all(_ganz(v) for v in zaehler.values()) and all(zaehler[x] == 0 for x in ARTEN if x != art):
                a = zaehler[art]
                if rej:
                    st = "verworfen" if any(_ganz(v) and v > 0 for v in rej.values()) else "unbelegt"
                elif a > n:
                    st = "unbelegt"
                elif a == n:
                    st = "vollstaendig"
                elif wiederholung and a == 0:
                    st = "wiederholt"
                else:
                    st = "fehlbetrag"
        if st in ("verworfen", "unbelegt") and not _ganz(a, 0, n):
            a = None
        ergebnis["arten"][art] = {"gesendet": n, "angenommen": a if _ganz(a) else None, "status": st}
        if st != "vollstaendig":
            ergebnis["ok"] = False
    return ergebnis


def import_ok(lauf: dict) -> bool:
    return (lauf.get("bestaetigt", 0) > 0
            and all(lauf.get(k, 0) == 0 for k in ("offen", "fehlgeschlagen", "quarantaene", "watch_unvollstaendig",
                                                  "abgleich_fehler", "wiederholt", "quarantaene_bestand"))
            and not lauf.get("risiko"))


def _klasse(e: BaseException) -> str:
    if isinstance(e, SendeFehler):
        if e.status in (401, 403):
            return "auth"
        if e.status == 429:
            return "rate"
        return "server"
    if isinstance(e, _Unbelegt):
        return "antwort"
    if isinstance(e, (IOFehler, SpoolFehler)):
        return "ablage"
    return "netz"


def sende_offene(spool: Spool, senden, *, max_buendel: int = 50, vor_netz=None, nur_sicher: bool = False) -> dict:
    """ENTWURF Sender-Lauf. senden(teil) -> Antwort-dict; wirft Abgelehnt oder SendeFehler(status)
    oder eine beliebige Ausnahme (Netz). Kein Wiederholen in der Schleife."""
    erg = {"bestaetigt": 0, "offen": 0, "fehlgeschlagen": 0, "quarantaene": 0, "watch_unvollstaendig": 0,
           "abgleich_fehler": 0, "wiederholt": 0, "quarantaene_bestand": 0, "gesperrt": False,
           "fehler": None, "risiko": False, "abgleiche": [], "bestaetigt_meta": [], "zf_zurueckgestellt": 0,
           "zf_gruende": []}
    # out48/out51 Punkt 2 (Entscheidung Bauleitung 26.12.): in JEDEM Versandpfad, je Buendel, keine globale Sperre
    erg["zurueckgehalten"], erg["ungeklaert"] = 0, 0
    try:
        spool._ordner_pruefen()
    except SpoolFehler:
        erg["fehlgeschlagen"], erg["fehler"] = 1, "ablage"
        return erg
    if not spool.sender_sperren():
        erg["gesperrt"], erg["fehlgeschlagen"] = True, 1
        return erg
    try:
        _sende(spool, senden, max_buendel, erg, vor_netz, nur_sicher)
    finally:
        try:
            spool._ort_unveraendert()                  # nach Netzaufrufen: nie einen getauschten Ordner auflisten
            erg["quarantaene_bestand"] = spool._quar_bestand()[0]
        except OSError:
            erg["quarantaene_bestand"] = -1
        spool.sender_freigeben()
    return erg


def _lokal(fn, *a):
    try:
        return fn(*a)
    except (OSError, SpoolFehler) as e:
        raise IOFehler(type(e).__name__) from None


class _Stopp(Exception):
    """Lauf sofort beenden (lokaler Fehler), vor jedem weiteren Netzaufruf."""


_ABGELEHNT = object()      # eigener Marker: nur ein abgefangener 400/413/422 ist eine Ablehnung


class _Gesperrt(Exception):
    """vor_netz() verweigert: lokaler Stopp vor dem Netzaufruf, keine Gift-Wertung."""


def _sende(spool: Spool, senden, max_buendel: int, erg: dict, vor_netz=None, nur_sicher: bool = False) -> None:
    try:
        _sende_lauf(spool, senden, max_buendel, erg, vor_netz, nur_sicher)
    except _Stopp:
        erg["fehlgeschlagen"] += 1
        erg["fehler"] = erg["fehler"] or "ablage"
        if erg["offen"] <= erg.get("zf_zurueckgestellt", 0):
            erg["offen"] = erg.get("zf_zurueckgestellt", 0) + erg.get("_bestand", 0)   # alles bleibt offen
    finally:
        erg.pop("_bestand", None)


def _sende_lauf(spool: Spool, senden, max_buendel: int, erg: dict, vor_netz=None, nur_sicher: bool = False) -> None:
    try:
        buendel = spool.festlegen()                 # Journal, Temp-Reste, Zusammenfuehren, Bestand: eine Sperre
        status = spool._status_laden()
        erg["zf_zurueckgestellt"] = len(spool.zf_zurueckgestellt)
        erg["zf_gruende"] = list(spool.zf_gruende)
        erg["offen"] += len(spool.zf_zurueckgestellt)   # zurueckgestellt = offen: nie import_ok
    except (IOFehler, SpoolFehler, OSError, ValueError, TypeError):
        raise _Stopp() from None
    # Statusbuch-Kapazitaet VOR jedem Netzaufruf (Pruefer v5 P2): ohne Platz fuer den Nachweis kein Versand
    jetzt_s = int(time.time())
    junge = sum(1 for z, t in status.values() if z != "quarantaene" and jetzt_s - t <= STATUS_HALTE_S)
    platz = MAX_STATUS - junge
    erg["quarantaene"] += spool.defekt_im_lauf
    erg["_bestand"] = len(buendel)

    # 1) Erledigte IDs nur aufraeumen, Quittungen lesen, frische vor solchen mit Fehlvorgeschichte
    arbeit = []
    for p, b in buendel:
        zustand = status.get(b["id"], (None,))[0]
        if zustand in ("bestaetigt", "wiederholt"):
            # schon erledigt: nur Dateien entfernen, Nachweis NICHT verjuengen (Pruefer v6 P3-4)
            try:
                for x in (p, p.with_suffix(".quittung")):
                    try:
                        x.unlink()
                    except FileNotFoundError:
                        pass
            except OSError:
                raise _Stopp() from None
            continue
        if zustand == "quarantaene":
            if not spool.in_quarantaene(p, "nachtrag"):
                raise _Stopp()
            continue
        try:
            q = spool.quittung_lesen(p, b)
        except IOFehler:
            raise _Stopp() from None
        except SpoolFehler:
            if not spool.in_quarantaene(p, "quittung_defekt"):
                raise _Stopp() from None
            erg["quarantaene"] += 1
            continue
        if q["gift"] >= MAX_GIFT_LAEUFE:
            if not spool.in_quarantaene(p, "versuche_erschoepft"):
                raise _Stopp()
            erg["quarantaene"] += 1
            continue
        vorgeschichte = q["versuche"] > 0 or q["gift"] > 0
        arbeit.append((vorgeschichte, p.name, p, b, q))
    arbeit.sort(key=lambda x: (x[0], x[1]))
    # out48/out51 Punkt 2 (Entscheidung Bauleitung 26.12.): in JEDEM Versandpfad, direkt im Sender, VOR jedem Netz-
    # aufruf, je Buendel (keine globale Sperre, die uebrigen Buendel laufen weiter):
    # * ungeklaerter Teil (Merker "unterwegs" ohne Ergebnis): das Buendel wird nie erneut gesendet, auch bei Altbestand
    #   ohne watch_complete. Es bleibt mit seiner Quittung liegen (spaeterer Abgleich), gemeldet als versand_ungeklaert.
    # * watch_complete vorhanden und nicht True: bleibt liegen, gemeldet als zurueckgehalten. Altbestand ohne das
    #   Feld wie bisher (die Auswertung danach wertet ihn als unvollstaendig, kein ok).
    # Nichts wird geloescht oder in Quarantaene verschoben.
    sicher = []
    for x in arbeit:
        b, q = x[3], x[4]
        if q["unterwegs"] is not None and str(q["unterwegs"]) not in q["ergebnisse"]:
            erg["ungeklaert"] += 1
        elif "watch_complete" in b["meta"] and b["meta"]["watch_complete"] is not True:
            erg["zurueckgehalten"] += 1
        else:
            sicher.append(x)
    erg["offen"] += len(arbeit) - len(sicher)
    arbeit = sicher

    kandidat = None           # erstes Buendel mit Server-/Netz-/Antwortfehler (Quittung)
    zusatz_offen = False      # genau EIN weiteres, wirklich gesendetes Buendel nach einem Fehler
    erfolg = False
    for i, (_v, _n, p, b, q) in enumerate(arbeit):
        rest = len(arbeit) - i - 1
        if i >= max_buendel:
            erg["offen"] += rest + 1
            break
        if platz < 1:
            erg["offen"] += rest + 1
            erg["fehler"] = "ablage"
            raise _Stopp()                      # statusbuch_voll: vor dem Netz, nicht danach
        unterwegs_alt = q["unterwegs"]
        gesendet_etwas = False
        try:
            q["versuche"] += 1
            _lokal(spool.quittung_schreiben, p, q)
            for idx, teil in enumerate(b["teile"]):
                k = str(idx)
                if k in q["ergebnisse"]:
                    continue
                if vor_netz is not None:
                    try:
                        frei = vor_netz() is True
                    except Exception:           # noqa: BLE001 - Fehler im Waechter = lokaler Stopp, nie "netz"
                        frei = False
                    if not frei:
                        raise _Gesperrt()       # Sperre erscheint waehrend des Versands
                unterwegs_vorher = q["unterwegs"]
                q["unterwegs"] = idx
                _lokal(spool.quittung_schreiben, p, q)
                if vor_netz is not None:
                    try:
                        frei = vor_netz() is True       # erneut: zwischen Pruefung und Netz lag ein Schreibzugriff
                    except Exception:                   # noqa: BLE001
                        frei = False
                    if not frei:
                        q["unterwegs"] = unterwegs_vorher   # sicher nicht gesendet: kein falsches "wiederholt"
                        try:
                            spool.quittung_schreiben(p, q)
                        except (OSError, SpoolFehler):
                            pass                        # bleibt "unterwegs": konservativ (Wiederholung moeglich)
                        raise _Gesperrt()
                (art, zeilen), = teil.items()
                gesendet_etwas = True
                try:
                    antwort = senden(teil)
                except Abgelehnt:
                    antwort = _ABGELEHNT
                except SendeFehler as e:
                    if e.status not in ABGELEHNT_CODES:
                        raise
                    antwort = _ABGELEHNT
                if antwort is _ABGELEHNT:
                    q["ergebnisse"][k] = {"status": "abgelehnt"}
                else:
                    ab = abgleich({art: len(zeilen)}, antwort, wiederholung=(idx == unterwegs_alt))
                    a = ab["arten"][art]
                    erg["abgleiche"].append({"art": art, **a})
                    if a["status"] == "unbelegt":
                        raise _Unbelegt()
                    q["ergebnisse"][k] = {"status": a["status"], "gesendet": a["gesendet"], "angenommen": a["angenommen"]}
                q["unterwegs"] = None
                _lokal(spool.quittung_schreiben, p, q)
        except Exception as e:  # noqa: BLE001 - jeder Fehler endet sauber, Buendel bleibt offen
            klasse = "sperre" if isinstance(e, _Gesperrt) else _klasse(e)
            erg["fehlgeschlagen"] += 1
            erg["fehler"] = klasse
            erg["offen"] += rest + 1
            if klasse in ("ablage", "sperre"):
                break
            if klasse in ("auth", "rate"):
                # sicher nicht verarbeitet: kein "unterwegs" stehen lassen (sonst falsches "wiederholt")
                erg["risiko"] = True
                q["unterwegs"] = unterwegs_alt if q["unterwegs"] == unterwegs_alt else None
                try:
                    spool.quittung_schreiben(p, q)
                except OSError:
                    pass
                break
            # server / netz / antwort
            if erfolg:
                # ein anderes Buendel ging in diesem Lauf durch: dieses ist vermutlich selbst die Ursache
                q["gift"] += 1
                try:
                    spool.quittung_schreiben(p, q)
                except OSError:
                    pass
                break
            if kandidat is None and rest > 0:
                kandidat = (p, q)
                zusatz_offen = True
                erg["offen"] -= rest            # die restlichen werden noch betrachtet
                continue
            break                               # zweiter Fehler ohne Erfolg: globaler Ausfall
        # 2) Entscheidung aus den GESPEICHERTEN Ergebnissen aller Teile
        stati = [x["status"] for x in q["ergebnisse"].values()]
        n_fehl = sum(1 for s in stati if s in ("fehlbetrag", "verworfen"))
        n_wdh = sum(1 for s in stati if s == "wiederholt")
        ende_zusatz = zusatz_offen and gesendet_etwas
        if "abgelehnt" in stati or n_fehl:
            erg["abgleich_fehler"] += n_fehl
            if not spool.in_quarantaene(p, "server_400" if "abgelehnt" in stati else "abgleich_fehlbetrag"):
                erg["offen"] += rest + 1
                raise _Stopp()
            erg["quarantaene"] += 1
            if ende_zusatz:
                erg["offen"] += rest
                break                           # Zusatzversuch verbraucht, ohne Erfolg: kein Gift
            continue
        # meta unter ablage.lock neu lesen (enqueue kann watch_complete herabgesetzt haben), dann abschliessen
        try:
            fd = spool._sperre("ablage.lock", ABLAGE_WARTE_S)
        except OSError:
            fd = None
        if fd is None:
            erg["offen"] += rest + 1
            raise _Stopp()
        try:
            try:
                b2 = spool._lesen(p)
            except IOFehler:
                b2 = None
            if b2 is None or b2["id"] != b["id"]:
                erg["offen"] += rest + 1
                raise _Stopp()                  # kein Rueckgriff auf alte meta (Codex v4 P1)
            meta = b2["meta"]
            if meta.get("watch_complete") is not True:
                erg["watch_unvollstaendig"] += 1
            try:
                spool.erledigt(p, b["id"], "wiederholt" if n_wdh else "bestaetigt")
            except (OSError, SpoolFehler, IOFehler):
                erg["offen"] += rest + 1
                raise _Stopp() from None
        finally:
            spool._freigeben(fd)
        erg["bestaetigt"] += 1
        erg["wiederholt"] += n_wdh
        platz -= 1
        voll = gesendet_etwas and n_wdh == 0 and all(s == "vollstaendig" for s in stati)
        if n_wdh == 0 and all(s == "vollstaendig" for s in stati):
            erg["bestaetigt_meta"].append(dict(meta))
        erfolg = erfolg or voll                 # Gift-Entscheidungen nur nach echter Vollbestaetigung
        if ende_zusatz:
            if kandidat is not None and voll:
                kp, kq = kandidat
                kq["gift"] += 1
                try:
                    spool.quittung_schreiben(kp, kq)
                except OSError:
                    erg["fehlgeschlagen"] += 1
            erg["offen"] += rest
            break                               # nach einem Fehler hoechstens ein weiteres Buendel


