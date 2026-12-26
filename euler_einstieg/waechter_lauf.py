"""Test-Waechter fuer die Euler-Testsaetze (00-Befund 25.12. zu c70a346, P2-1 c). Uebernommen aus der geprueften
Fassung C:\\Projects\\_zoe_kopplung2\\waechter_lauf.py (Kopplung Runde 4: Codex und Pruefer PASS) mit drei bewussten
Unterschieden fuer Euler: (1) der Arbeitsordner (Elternordner des Testordners) ist nur LESEND erlaubt, Schreibrecht
gibt es nur fuer den Testordner, %TEMP% und ausdruecklich mit --erlaube genannte Ordner; ein Testordner direkt unter
einer Laufwerkswurzel (oder die Wurzel selbst) wird abgewiesen; (2) ctypes darf nur kernel32 laden (der Euler-Code
prueft Dateien ueber kernel32): mit vollem Systempfad %SystemRoot%\\System32\\kernel32.dll oder als bloßer Name ohne
Verzeichnis, Letzteres nur, wenn beim Start nachgewiesen ist, dass er auf genau diese Datei aufloest;
(3) die Python-Installation ist nur lesend erlaubt, dazu einige R4-P3 (weitere Pfadstellen, Prozess- und
Registry-Eingriffe gesperrt).

Bricht verbotene Zugriffe ab, bevor sie geschehen. POSITIVLISTE: Erlaubt ist nur, was ausdruecklich erlaubt ist.
- Dateien: Audit-Ereignisse aus open, os.*, shutil.*, _winapi.* (u. a. CopyFile2, ueber das shutil.copy2 unter Windows
  kopiert, CreateJunction), tempfile.*, sqlite3.*, glob.*, pathlib.* nur, wenn JEDES Pfadargument unter einem erlaubten
  Ordner liegt: %TEMP%, Testordner, --erlaube-Ordner; Arbeitsordner und Python-Installation (sys.base_prefix,
  sys.prefix), --lesend-Ordner und der Ordner des Waechters nur zum Lesen (open nur mit Modus aus r/b/t, os.open nur
  mit O_RDONLY/O_BINARY/O_TEXT/O_NOINHERIT/O_SEQUENTIAL/O_RANDOM, listdir, scandir; jedes andere Flag, etwa
  O_TEMPORARY = Loeschen beim Schliessen, gilt als Schreiben). Sonst gesperrt, also auch Laufwerk G: (Drive,
  _schedule.py, PAUSE.txt), C:\\ZOE_RUNTIME, %LOCALAPPDATA%\\zoe_*, ~\\.claude, UNC-, Volume-, GLOBALROOT-Pfade und
  file:-URIs. Erlaubt ist das Geraet NUL. abspath und realpath muessen beide erlaubt sein; realpath erst nach
  erlaubtem abspath.
- ctypes: nur dlopen von kernel32 (siehe oben, und Symbolsuche darin); jede andere Bibliothek, jede kernel32.dll
  ausserhalb von System32, cdata und call_function gesperrt.
- Netz: Namensaufloesung, sendto/sendmsg gesperrt; bind nur auf Loopback; connect nur zu einem eigenen TCP-Socket mit
  genau derselben Loopback-Adresse, Familie und Port (internes asyncio-Socketpaar). IocpProactor.connect/sendto
  (ConnectEx/WSASendTo ohne eigenes Audit-Ereignis) werden im Laeufer umhuellt.
- Unterprozesse und Eingriffe: subprocess, os.system, os.startfile, os.spawn*, os.exec*, os.posix_spawn,
  _winapi.CreateProcess, os.kill, os.killpg, _winapi.OpenProcess, _winapi.TerminateProcess, Registry-Schreiben.
Rekursionsschutz je Thread. Der Waechter ist ein sys.addaudithook, wird vor dem Laden der Testmodule gesetzt und bleibt
bis Prozessende aktiv.
Grenzen (00, 25.12.): Junctions, Symlinks und SUBST-Laufwerke als Start-Ordner oder TEMP, die in die Sperrliste
zeigen, erkennt die Startpruefung nicht (sie loest nichts auf); spaetere Zugriffe faengt realpath ab, os.chdir in den
Testordner laeuft aber davor. Namen mit ~Ziffer gelten als 8.3-Kurzname und werden abgewiesen. Er sieht nur
Audit-Ereignisse. Metadatenabfragen wie os.stat, os.lstat, os.access,
os.path.exists/isfile/isdir und Path.exists() loesen keines aus und werden NICHT erfasst; "0 Sperren" belegt nur, dass
kein erfasster Zugriff verboten war. kernel32 ist, einmal geladen, fuer JEDEN Code offen (z. B. CreateFileW,
DeleteFileW, MoveFileExW, CreateProcessW, LoadLibraryW); solche Aufrufe prueft er nicht.
Aufruf: python -I -B waechter_lauf.py [--erlaube <ordner>] [--lesend <ordner>] ... <testordner> <unittest-argumente>
--erlaube gibt Schreibrecht, --lesend nur Leserecht (frischer Checkout: --lesend <repo> genuegt).
Rueckgabe: 0 alles gruen und keine Sperre, 1 sonst, 2 vor jedem Zugriff, wenn Testordner, --erlaube-, --lesend-Ordner
oder %TEMP% in der festen Sperrliste liegen (G:\\ in allen Tiefen, C:\\ZOE_RUNTIME, %LOCALAPPDATA%\\zoe_*) oder an bzw.
direkt unter einer Laufwerkswurzel (nur Start-Ordner); ebenso, wenn ein Start-Ordner oder TEMP als 8.3-Kurzname
(~Ziffer) oder mit NTFS-Alias (weiteres ':') angegeben ist (ordner_unklar). TEMP wird ohne Dateizugriff aus
tempfile.tempdir bzw. TMPDIR/TEMP/TMP geprueft und danach fest gesetzt; gettempdir() wird nie zum Suchen aufgerufen.
Rueckgabe 2 auch, wenn die erste Temp-Angabe fehlt, relativ ist, keinen Laufwerksbuchstaben hat, eine Laufwerkswurzel
ist oder kein vorhandener Ordner ist (temp_unklar; geprueft nur per isdir).
FESTE SPERRLISTE (00, 25.12.): wird VOR der Positivliste und vor jeder anderen Regel geprueft; was dort liegt, ist nie
erlaubt, auch wenn es ueber --erlaube, --lesend, den Testordner oder %TEMP% freigegeben waere."""
import os
import re
import socket
import sys
import tempfile
import threading
import unittest
import weakref

DATEI_PRAEFIXE = ("os.", "shutil.", "_winapi.", "tempfile.", "sqlite3.", "glob.", "pathlib.")
DATEI_AUSNAHMEN = {"os.putenv", "os.unsetenv"}
PFADSTELLEN = {"open": (0,), "os.rename": (0, 1), "os.replace": (0, 1), "os.link": (0, 1), "os.symlink": (0, 1),
               "shutil.copyfile": (0, 1), "shutil.copymode": (0, 1), "shutil.copystat": (0, 1),
               "shutil.copytree": (0, 1), "shutil.move": (0, 1), "_winapi.CopyFile2": (0, 1),
               "_winapi.CreateJunction": (0, 1), "shutil.unpack_archive": (0, 1), "shutil.make_archive": (0, 2),
               "tempfile.mkstemp": (0,), "tempfile.mkdtemp": (0,), "sqlite3.connect": (0,),
               "sqlite3.load_extension": (1,)}
NUR_LESEND_ERLAUBT = {"open", "os.listdir", "os.scandir", "os.add_dll_directory"}
LESE_FLAGS = (os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_TEXT", 0) | getattr(os, "O_NOINHERIT", 0)
              | getattr(os, "O_SEQUENTIAL", 0) | getattr(os, "O_RANDOM", 0))
NAMEN = {"socket.getaddrinfo", "socket.gethostbyname", "socket.gethostbyname_ex", "socket.gethostbyaddr",
         "socket.getnameinfo"}
PROZESS = {"subprocess.Popen", "os.system", "os.startfile", "os.posix_spawn", "os.fork", "os.forkpty",
           "_winapi.CreateProcess", "os.kill", "os.killpg", "_winapi.OpenProcess", "_winapi.TerminateProcess",
           "ctypes.cdata", "ctypes.call_function", "sqlite3.enable_load_extension",
           "winreg.CreateKey", "winreg.DeleteKey", "winreg.DeleteValue", "winreg.SetValue", "winreg.SetValueEx",
           "winreg.SaveKey", "winreg.LoadKey"}
SYSTEM_KERNEL32 = os.path.join(os.environ.get("SystemRoot") or r"C:\Windows", "System32", "kernel32.dll")
# Vorlaeufig; einschalten() ersetzt den Wert vor dem Haken durch GetSystemDirectoryW (nicht durch die Umgebung
# steuerbar, Pruefer R2 P3-2). Gelingt das nicht, bleibt der bloße Name gesperrt.
_kernel32_kurz = [False]                                  # bloßer Name erlaubt? (nur nach Nachweis in einschalten)
LOOPBACK = ("127.0.0.1", "::1")
GERAETE = ("nul", "\\\\.\\nul")
treffer = []
_lokal = threading.local()                                # Rekursionsschutz je Thread
_gebunden = weakref.WeakSet()                             # eigene Loopback-Sockets (bind)
_erlaubt = []                                             # Ordner mit Schreibrecht (klein, ohne Trenner am Ende)
_lesend = []                                              # Ordner nur zum Lesen (Python-Installation)


def _norm(o) -> str:
    return os.path.abspath(os.fsdecode(o)).rstrip("\\/").lower()


def erlauben(*ordner):
    for o in ordner:
        if o and _norm(o) not in _erlaubt:
            _erlaubt.append(_norm(o))


def lesend_erlauben(*ordner):
    for o in ordner:
        if o and _norm(o) not in _lesend:
            _lesend.append(_norm(o))


def _unter(k: str, liste) -> bool:
    return any(k == o or k.startswith(o + "\\") for o in liste)


def _lokal_appdata_bestimmen() -> list[str]:
    kandidaten = [os.environ.get("LOCALAPPDATA") or "", os.path.join(os.path.expanduser("~"), "AppData", "Local")]
    return sorted({os.path.abspath(k).rstrip("\\/").lower() for k in kandidaten if k})


# Einmal beim Laden des Waechters festhalten, bevor ein Test die Umgebung aendert: Die Dienst-Tests setzen
# LOCALAPPDATA auf ihren Temp-Ordner und legen dort zoe_euler an; das ist erlaubt und darf nicht gesperrt werden.
_LOKAL_APPDATA = _lokal_appdata_bestimmen()


def _lokal_appdata() -> list[str]:
    return _LOKAL_APPDATA


_LAUFWERK = re.compile(r"^[A-Za-z]:[\\/]")
_KURZNAME = re.compile(r"~\d")                               # 8.3-Kurzname, z. B. PROGRA~1 (Pruefer R2 P3-5)
_PRAEFIXE = ("\\\\?\\unc\\", "\\\\?\\", "\\\\.\\", "\\??\\", "//?/", "//./")


def _praefix_weg(s: str) -> str:
    """\\\\?\\, \\\\.\\, \\??\\ (auch mehrfach) entfernen; \\\\?\\UNC\\ wird zu \\\\."""
    weiter = True
    while weiter:
        weiter = False
        for pre in _PRAEFIXE:
            if s.lower().startswith(pre):
                s = ("\\\\" if "unc" in pre else "") + s[len(pre):]
                weiter = True
    return s


def hart_gesperrt(pfad) -> bool:
    """Feste Sperrliste (00, 25.12.): G:\\ in allen Tiefen, C:\\ZOE_RUNTIME, %LOCALAPPDATA%\\zoe_*. Unklar: gesperrt."""
    try:
        roh = os.fsdecode(pfad)
        if roh.lower() in GERAETE:
            return False                                  # NUL ist kein Ordner
        ohne = _praefix_weg(roh)
        # Pruefer R2 P3-2: UNC (\\server\freigabe, auch \\localhost\C$), Volume- und GLOBALROOT-Formen sind nicht
        # sicher einem Laufwerkspfad zuzuordnen -> wie gesperrt behandeln (unklar = gesperrt)
        if ohne.startswith(("\\\\", "//")) or (ohne != roh and not _LAUFWERK.match(ohne)):
            return True
        # Praefixe vor UND nach abspath abschneiden (Pruefer Delta P3-1: /\?\G:\x wird erst durch abspath zu \\?\G:\x)
        k = _praefix_weg(os.path.abspath(ohne)).lower()
        if k.startswith(("\\\\", "//")) or not _LAUFWERK.match(k + "\\"):
            return True
        # NTFS-Datenstroeme und -Aliasse (C:\ZOE_RUNTIME::$INDEX_ALLOCATION, ...:strom): jedes Pfadglied ab dem ersten
        # ':' abschneiden, das Laufwerk ausgenommen (Pruefer Delta P3-2)
        kopf, rest = (k[:2], k[2:]) if len(k) >= 2 and k[1] == ":" else ("", k)
        k = (kopf + "\\".join(t.split(":", 1)[0] for t in rest.split("\\"))).rstrip("\\/")
        if k == "g:" or k.startswith("g:\\"):
            return True
        if k == "c:\\zoe_runtime" or k.startswith("c:\\zoe_runtime\\"):
            return True
        for basis in _lokal_appdata():
            if k.startswith(basis + "\\") and k[len(basis) + 1:].split("\\", 1)[0].startswith("zoe_"):
                return True
        return False
    except Exception:                                     # noqa: BLE001
        return True


def temp_kandidaten() -> list[str]:
    """Rohe Temp-Angaben OHNE Dateisystemzugriff, in der Reihenfolge von tempfile: ein schon gesetztes
    tempfile.tempdir, sonst TMPDIR, TEMP, TMP. (tempfile.gettempdir() legt sonst beim ersten Aufruf Probedateien an,
    notfalls in Ausweichordnern bis hin zum aktuellen Ordner, Codex Delta-P2/R2.)"""
    if tempfile.tempdir:
        return [os.fsdecode(tempfile.tempdir)]
    return [os.fsdecode(w) for w in (os.environ.get(n) for n in ("TMPDIR", "TEMP", "TMP")) if w]


def _unklar(o) -> bool:
    """8.3-Kurzname (~Ziffer) oder NTFS-Alias (weiteres ':'): ohne Zugriff nicht sicher aufzuloesen."""
    a = os.path.abspath(os.fsdecode(o))
    return bool(_KURZNAME.search(a)) or ":" in a[2:]


def temp_festlegen() -> str | None:
    """Nur im Laeufer, nach startpruefung: die erste (gepruefte) Temp-Angabe fest als tempfile.tempdir setzen, damit
    gettempdir() nie probiert. Fehlt sie, ist sie relativ oder ohne Laufwerksbuchstaben, ist sie eine Laufwerkswurzel
    (sonst waere z. B. ganz C: schreibbar, Pruefer R3 P3-1) oder kein Ordner (nur isdir, kein Schreiben): fester Grund."""
    kandidaten = temp_kandidaten()
    if not kandidaten or not _LAUFWERK.match(kandidaten[0]):
        return "temp_unklar"                              # relativ ('.', 'tmp\\x') oder ohne Laufwerk ('\\tmp')
    ziel = os.path.abspath(kandidaten[0])
    if os.path.dirname(ziel) == ziel or not os.path.isdir(ziel):
        return "temp_unklar"
    tempfile.tempdir = ziel
    return None


def startpruefung(ordner, extra=(), nur_lesen=(), temp=None) -> str | None:
    """Vor jedem Zugriff, ohne Dateisystemzugriff: Sperrliste zuerst (Start-Ordner und rohe Temp-Angaben), dann
    unklare Formen (8.3-Kurzname, NTFS-Alias), dann Laufwerkswurzel. Fester Grund oder None."""
    start = [ordner, *extra, *nur_lesen]
    temps = [temp] if temp is not None else temp_kandidaten()
    if any(hart_gesperrt(o) for o in start + temps):
        return "ordner_gesperrt"
    if any(_unklar(o) for o in start + temps):
        return "ordner_unklar"
    for o in start:
        grund = ordner_pruefen(o)
        if grund:
            return grund
    return None


def _zugriff(pfad, schreibend: bool) -> bool:
    """True = erlaubt. Unklare Pfade: nicht erlaubt. Die feste Sperrliste gilt vor allem anderen."""
    try:
        roh = os.fsdecode(pfad)
        if hart_gesperrt(roh):
            return False                                  # 00, 25.12.: vor Geraeten, Positivliste und realpath
        if roh.lower() in GERAETE:
            return True
        if roh.lower().startswith("file:") or roh.startswith(("\\\\", "//")):
            return False                                  # URI, UNC, \\?\, \\.\, Volume, GLOBALROOT
        liste = _erlaubt if schreibend else _erlaubt + _lesend
        if not _unter(os.path.abspath(roh).lower(), liste):
            return False                                  # ohne realpath auf nicht erlaubte Pfade
        r = os.path.realpath(roh).lower()
        if r.startswith("\\\\?\\") and not r.startswith("\\\\?\\unc\\"):
            r = r[4:]
        if hart_gesperrt(r):
            return False                                  # auch nach Aufloesung (Kurzname, Verknuepfung)
        return _unter(r, liste)
    except Exception:                                     # noqa: BLE001 - lieber sperren als raten
        return False


def verboten(pfad) -> bool:
    """Wie in der Kopplungsfassung: True, wenn der Pfad nicht einmal zum Lesen erlaubt ist."""
    return not _zugriff(pfad, schreibend=False)


def _schreibt(ereignis, args) -> bool:
    if ereignis not in NUR_LESEND_ERLAUBT:
        return True
    if ereignis != "open":
        return False
    modus = args[1] if len(args) > 1 else "r"
    if modus is None and len(args) > 2:                   # os.open meldet ("open", (pfad, None, flags))
        modus = args[2]
    if isinstance(modus, str):                            # Positivliste: nur r, b, t gelten als lesend
        return not modus or not set(modus) <= set("rbt")
    if isinstance(modus, int):                            # os.open: nur ausdruecklich lesende Flags (Codex/Pruefer
        return bool(modus & ~LESE_FLAGS)                  # R2 P2: O_TEMPORARY loescht beim Schliessen)
    return True


def _gleich(a: str, b: str) -> bool:
    return os.path.normcase(os.path.abspath(a)) == os.path.normcase(os.path.abspath(b))


def _dlopen_erlaubt(name) -> bool:
    """Nur kernel32: voller Systempfad, oder der bloße Name ohne Verzeichnis, wenn er nachweislich dorthin aufloest."""
    try:
        if name is None:
            return False
        n = os.fsdecode(name)
        if ("\\" in n or "/" in n or ":" in n):
            return _gleich(n, SYSTEM_KERNEL32)
        return _kernel32_kurz[0] and n.lower() in ("kernel32", "kernel32.dll")
    except Exception:                                     # noqa: BLE001
        return False


def _systempfad_bestimmen() -> str | None:
    """System32\\kernel32.dll ueber GetSystemDirectoryW (vor dem Haken aufrufen)."""
    try:
        import ctypes
        puffer = ctypes.create_unicode_buffer(520)
        n = ctypes.WinDLL("kernel32").GetSystemDirectoryW(puffer, 520)
        return os.path.join(puffer.value, "kernel32.dll") if 0 < n < 520 else None
    except Exception:                                     # noqa: BLE001
        return None


def _kernel32_pruefen() -> bool:
    """Vor dem Einschalten: Loest der bloße Name kernel32 auf %SystemRoot%\\System32\\kernel32.dll auf?"""
    try:
        import _winapi
        import ctypes
        return _gleich(_winapi.GetModuleFileName(ctypes.WinDLL("kernel32")._handle), SYSTEM_KERNEL32)
    except Exception:                                     # noqa: BLE001 - dann bleibt der bloße Name gesperrt
        return False


def ordner_pruefen(ordner) -> str | None:
    """Fester Grund, wenn der Ordner eine Laufwerkswurzel ist oder direkt darunter liegt (sonst None)."""
    o = os.path.abspath(ordner)
    eltern = os.path.dirname(o)
    if os.path.dirname(o) == o or os.path.dirname(eltern) == eltern:
        return "ordner_unter_laufwerkswurzel"
    return None


def rechte(ordner, extra=()):
    """(schreibend, lesend): Schreiben nur Testordner und --erlaube-Ordner; der Elternordner nur lesend."""
    o = os.path.abspath(ordner)
    return [o, *[os.path.abspath(e) for e in extra]], [os.path.dirname(o)]


def _sperren(ereignis):
    treffer.append(ereignis)
    raise RuntimeError(f"WAECHTER: {ereignis} verboten")


def _eigener_listener(sock, ziel) -> bool:
    for s in list(_gebunden):
        try:
            if s is not sock and s.family == sock.family and s.type == sock.type == socket.SOCK_STREAM \
                    and tuple(s.getsockname()[:2]) == tuple(ziel[:2]):
                return True
        except (OSError, AttributeError):
            continue
    return False


def waechter(ereignis, args):
    if getattr(_lokal, "aktiv", False):
        return                                            # realpath/getsockname loesen selbst Ereignisse aus
    _lokal.aktiv = True
    try:
        if ereignis in PROZESS or ereignis.startswith(("os.spawn", "os.exec")):
            _sperren(ereignis)
        if ereignis == "ctypes.dlopen":
            if not _dlopen_erlaubt(args[0] if args else None):
                _sperren(ereignis)
        if ereignis in NAMEN or ereignis in ("socket.sendto", "socket.sendmsg"):
            _sperren(ereignis)
        if ereignis == "socket.bind":
            ziel = args[1] if len(args) > 1 else None
            if not (isinstance(ziel, tuple) and ziel and ziel[0] in LOOPBACK):
                _sperren(ereignis)
            _gebunden.add(args[0])
        elif ereignis == "socket.connect":
            ziel = args[1] if len(args) > 1 else None
            if not (isinstance(ziel, tuple) and len(ziel) >= 2 and ziel[0] in LOOPBACK
                    and _eigener_listener(args[0], ziel)):
                _sperren(ereignis)
        elif (ereignis == "open" or ereignis.startswith(DATEI_PRAEFIXE)) and ereignis not in DATEI_AUSNAHMEN:
            schreibend = _schreibt(ereignis, args)
            for i in PFADSTELLEN.get(ereignis, (0,)):
                a = args[i] if i < len(args) else None
                if isinstance(a, (str, bytes, os.PathLike)) and not _zugriff(a, schreibend):
                    _sperren(ereignis)
    finally:
        _lokal.aktiv = False


def _proactor_umhuellen():
    """ConnectEx/WSASendTo des Windows-Proactors loesen kein Audit-Ereignis aus."""
    try:
        import asyncio.windows_events as we
    except ImportError:
        return
    alt_connect, alt_sendto = we.IocpProactor.connect, we.IocpProactor.sendto

    def connect(self, conn, address, *a, **k):
        sys.audit("socket.connect", conn, address)
        return alt_connect(self, conn, address, *a, **k)

    def sendto(self, conn, buf, flags=0, addr=None):
        sys.audit("socket.sendto", conn, addr)
        return alt_sendto(self, conn, buf, flags, addr)
    we.IocpProactor.connect, we.IocpProactor.sendto = connect, sendto


def einschalten(*ordner, lesend=()):
    erlauben(tempfile.tempdir or tempfile.gettempdir(), *ordner)   # im Laeufer fest gesetzt, keine Probe
    lesend_erlauben(sys.base_prefix, sys.prefix, os.path.dirname(os.path.abspath(__file__)), *lesend)  # + eigene Quelle
    global SYSTEM_KERNEL32
    pfad = _systempfad_bestimmen()                        # vor dem Haken: ctypes laedt hier noch ungeprueft
    if pfad:
        SYSTEM_KERNEL32 = pfad
    _kernel32_kurz[0] = bool(pfad) and _kernel32_pruefen()
    _proactor_umhuellen()
    sys.addaudithook(waechter)


if __name__ == "__main__":
    argv, extra, nur_lesen = sys.argv[1:], [], []
    while len(argv) >= 2 and argv[0] in ("--erlaube", "--lesend"):
        (extra if argv[0] == "--erlaube" else nur_lesen).append(os.path.abspath(argv[1]))
        argv = argv[2:]
    ordner = os.path.abspath(argv[0])
    grund = startpruefung(ordner, extra, nur_lesen) or temp_festlegen()
    if grund:                                             # vor jedem Zugriff abbrechen (00, 25.12.)
        print(f"WAECHTER: {grund}")
        sys.exit(2)
    os.chdir(ordner)
    sys.path.insert(0, ordner)
    sys.dont_write_bytecode = True
    for strom in (sys.stdout, sys.stderr):
        try:
            strom.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    schreibend, nur_lesend = rechte(ordner, extra)
    einschalten(*schreibend, lesend=[*nur_lesend, *nur_lesen])
    prog = unittest.main(module=None, argv=["waechter"] + argv[1:], exit=False)
    print(f"WAECHTER: {len(treffer)} gesperrte Zugriffe")
    sys.exit(0 if prog.result.wasSuccessful() and not treffer else 1)
