"""Test-Waechter fuer die Euler-Testsaetze (00-Befund 25.12. zu c70a346, P2-1 c). Uebernommen aus der geprueften
Fassung C:\\Projects\\_zoe_kopplung2\\waechter_lauf.py (Kopplung Runde 4: Codex und Pruefer PASS) mit drei bewussten
Unterschieden fuer Euler: (1) erlaubt sind zusaetzlich der Arbeitsordner (Elternordner des Testordners) und mit
--erlaube genannte Ordner; (2) ctypes darf nur kernel32 laden (der Euler-Code prueft Dateien ueber kernel32);
(3) die Python-Installation ist nur lesend erlaubt, dazu einige R4-P3 (weitere Pfadstellen, Prozess- und
Registry-Eingriffe gesperrt).

Bricht verbotene Zugriffe ab, bevor sie geschehen. POSITIVLISTE: Erlaubt ist nur, was ausdruecklich erlaubt ist.
- Dateien: Audit-Ereignisse aus open, os.*, shutil.*, _winapi.* (u. a. CopyFile2, ueber das shutil.copy2 unter Windows
  kopiert, CreateJunction), tempfile.*, sqlite3.*, glob.*, pathlib.* nur, wenn JEDES Pfadargument unter einem erlaubten
  Ordner liegt: %TEMP%, Testordner, Arbeitsordner, --erlaube-Ordner; die Python-Installation (sys.base_prefix,
  sys.prefix) nur zum Lesen (open im Lesemodus, listdir, scandir). Sonst gesperrt, also auch Laufwerk G: (Drive,
  _schedule.py, PAUSE.txt), C:\\ZOE_RUNTIME, %LOCALAPPDATA%\\zoe_*, ~\\.claude, UNC-, Volume-, GLOBALROOT-Pfade und
  file:-URIs. Erlaubt ist das Geraet NUL. abspath und realpath muessen beide erlaubt sein; realpath erst nach
  erlaubtem abspath.
- ctypes: nur dlopen von kernel32 (und Symbolsuche darin); jede andere Bibliothek, cdata und call_function gesperrt.
- Netz: Namensaufloesung, sendto/sendmsg gesperrt; bind nur auf Loopback; connect nur zu einem eigenen TCP-Socket mit
  genau derselben Loopback-Adresse, Familie und Port (internes asyncio-Socketpaar). IocpProactor.connect/sendto
  (ConnectEx/WSASendTo ohne eigenes Audit-Ereignis) werden im Laeufer umhuellt.
- Unterprozesse und Eingriffe: subprocess, os.system, os.startfile, os.spawn*, os.exec*, os.posix_spawn,
  _winapi.CreateProcess, os.kill, os.killpg, _winapi.OpenProcess, _winapi.TerminateProcess, Registry-Schreiben.
Rekursionsschutz je Thread. Der Waechter ist ein sys.addaudithook, wird vor dem Laden der Testmodule gesetzt und bleibt
bis Prozessende aktiv.
Grenzen: Aufrufe nativer Bibliotheken ohne Audit-Ereignis erkennt er nicht. Dazu gehoeren die kernel32-Aufrufe des
Euler-Codes selbst (z. B. CreateFileW): Pfade, die der Code dort uebergibt, prueft der Waechter nicht.
Aufruf: python -I -B waechter_lauf.py [--erlaube <ordner>] ... <testordner> <unittest-argumente ...>"""
import os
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
NAMEN = {"socket.getaddrinfo", "socket.gethostbyname", "socket.gethostbyname_ex", "socket.gethostbyaddr",
         "socket.getnameinfo"}
PROZESS = {"subprocess.Popen", "os.system", "os.startfile", "os.posix_spawn", "os.fork", "os.forkpty",
           "_winapi.CreateProcess", "os.kill", "os.killpg", "_winapi.OpenProcess", "_winapi.TerminateProcess",
           "ctypes.cdata", "ctypes.call_function", "sqlite3.enable_load_extension",
           "winreg.CreateKey", "winreg.DeleteKey", "winreg.DeleteValue", "winreg.SetValue", "winreg.SetValueEx",
           "winreg.SaveKey", "winreg.LoadKey"}
CTYPES_ERLAUBT = ("kernel32", "kernel32.dll")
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


def _zugriff(pfad, schreibend: bool) -> bool:
    """True = erlaubt. Unklare Pfade: nicht erlaubt."""
    try:
        roh = os.fsdecode(pfad)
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
    if isinstance(modus, str):
        return any(z in modus for z in "wax+")
    if isinstance(modus, int):                            # os.open: Flags
        return bool(modus & (os.O_WRONLY | os.O_RDWR | os.O_APPEND | os.O_CREAT | os.O_TRUNC))
    return True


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
            name = os.path.basename(os.fsdecode(args[0])).lower() if args and args[0] is not None else ""
            if name not in CTYPES_ERLAUBT:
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


def einschalten(*ordner):
    erlauben(tempfile.gettempdir(), *ordner)
    lesend_erlauben(sys.base_prefix, sys.prefix, os.path.dirname(os.path.abspath(__file__)))  # eigene Quelle (Traceback)
    _proactor_umhuellen()
    sys.addaudithook(waechter)


if __name__ == "__main__":
    argv, extra = sys.argv[1:], []
    while len(argv) >= 2 and argv[0] == "--erlaube":
        extra.append(os.path.abspath(argv[1]))
        argv = argv[2:]
    ordner = os.path.abspath(argv[0])
    os.chdir(ordner)
    sys.path.insert(0, ordner)
    sys.dont_write_bytecode = True
    for strom in (sys.stdout, sys.stderr):
        try:
            strom.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    einschalten(ordner, os.path.dirname(ordner), *extra)
    prog = unittest.main(module=None, argv=["waechter"] + argv[1:], exit=False)
    print(f"WAECHTER: {len(treffer)} gesperrte Zugriffe")
    sys.exit(0 if prog.result.wasSuccessful() and not treffer else 1)
