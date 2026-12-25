"""Selbsttests des Euler-Test-Waechters (Variante der Kopplungsfassung, Codex und Pruefer Kopplung R2-R4). Ohne Risiko auch bei Versagen des Waechters:
- Netz, Unterprozesse und ctypes werden NUR synthetisch geprueft: Die Waechter-Funktion bekommt die Audit-Ereignisse
  direkt (wie Python sie ausloesen wuerde); es entsteht kein Socket-Verkehr, keine Namensaufloesung, kein Prozess.
- Pfade werden nur lesend auf nicht vorhandene Ziele geoeffnet (ein Versagen ergaebe FileNotFoundError, nichts wird
  angelegt), in Kindprozessen mit eingeschaltetem Waechter im Temp-Ordner; dazu die Funktion verboten() direkt.
- Echte Netzvorgaenge: nur das lokale socketpair (127.0.0.1) und ein Proactor-connect, das der Waechter vor ConnectEx
  sperrt (bei Versagen ginge ein Verbindungsversuch an 127.0.0.1:9, also nur an den eigenen Rechner).
Aufruf: python -I -B test_waechter.py"""
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path.insert(0, str(HIER))
import waechter_lauf as W  # noqa: E402   (hier NICHT eingeschaltet; nur die Funktion wird aufgerufen)

TEMP = tempfile.gettempdir()
KOPF = (f"import sys; sys.path.insert(0, {str(HIER)!r}); import waechter_lauf as W; W.einschalten()\n"
        "try:\n")
FUSS = ("\nexcept RuntimeError as e:\n    print('GESPERRT' if str(e).startswith('WAECHTER') else 'ANDERS')\n"
        "except Exception as e:\n    print('FREI', type(e).__name__)\nelse:\n    print('FREI')\n")


def kind(code: str) -> str:
    r = subprocess.run([sys.executable, "-I", "-B", "-c", KOPF + "    " + code + FUSS], capture_output=True,
                       text=True, timeout=60, cwd=TEMP)            # Pruefer R3 P3-5: nie im Arbeitsordner
    return r.stdout.strip().split(" ")[0]


class Attrappe:
    """Socket-Attrappe fuer synthetische Ereignisse (kein echter Socket)."""
    def __init__(self, family=socket.AF_INET, typ=socket.SOCK_STREAM, name=("127.0.0.1", 50000)):
        self.family, self.type, self._name = family, typ, name

    def getsockname(self):
        return self._name


class Synthetisch(unittest.TestCase):
    def setUp(self):
        W._gebunden.clear()
        W.treffer.clear()
        W._erlaubt.clear()
        W._lesend.clear()
        W.erlauben(TEMP)
        W.lesend_erlauben(sys.base_prefix)

    def gesperrt(self, ereignis, *args):
        with self.assertRaises(RuntimeError):
            W.waechter(ereignis, args)

    def frei(self, ereignis, *args):
        W.waechter(ereignis, args)

    def test_netz(self):
        self.gesperrt("socket.getaddrinfo", "waechtertest.invalid", 80, 0, 0, 0)
        self.gesperrt("socket.gethostbyname", "waechtertest.invalid")
        self.gesperrt("socket.sendto", Attrappe(typ=socket.SOCK_DGRAM), ("192.0.2.1", 9))
        self.gesperrt("socket.sendmsg", Attrappe(typ=socket.SOCK_DGRAM), ("127.0.0.1", 9))
        self.gesperrt("socket.connect", Attrappe(), ("192.0.2.1", 9))
        self.gesperrt("socket.connect", Attrappe(), ("localhost", 9))
        self.gesperrt("socket.connect", Attrappe(), ("127.0.0.1", 9))          # fremder Loopback-Port
        self.gesperrt("socket.bind", Attrappe(), ("0.0.0.0", 0))

    def test_loopback_nur_eigener_tcp_listener(self):
        halten = [Attrappe(name=("127.0.0.1", 50001)), Attrappe(typ=socket.SOCK_DGRAM, name=("127.0.0.1", 50003)),
                  Attrappe(family=socket.AF_INET6, name=("::1", 50004, 0, 0))]   # WeakSet: Referenzen halten
        self.frei("socket.bind", halten[0], ("127.0.0.1", 0))
        self.frei("socket.connect", Attrappe(name=("127.0.0.1", 50002)), ("127.0.0.1", 50001))
        W._gebunden.clear()
        self.frei("socket.bind", halten[1], ("127.0.0.1", 0))
        self.gesperrt("socket.connect", Attrappe(), ("127.0.0.1", 50003))      # gleicher Port, aber UDP
        self.frei("socket.bind", halten[2], ("::1", 0))
        self.gesperrt("socket.connect", Attrappe(), ("127.0.0.1", 50004))      # andere Familie

    def test_unterprozesse_und_ctypes(self):
        for e in ("subprocess.Popen", "os.system", "os.startfile", "os.posix_spawn", "os.spawn", "os.exec",
                  "_winapi.CreateProcess", "ctypes.call_function", "ctypes.cdata", "os.kill", "os.killpg",
                  "_winapi.OpenProcess", "_winapi.TerminateProcess", "winreg.SetValueEx", "winreg.CreateKey",
                  "sqlite3.enable_load_extension"):
            with self.subTest(ereignis=e):
                self.gesperrt(e, "waechtertest_gibt_es_nicht.exe")

    def test_ctypes_nur_kernel32(self):
        self.frei("ctypes.dlopen", "kernel32")
        self.frei("ctypes.dlopen", "KERNEL32.DLL")
        for name in ("user32", "advapi32", r"C:\Windows\System32\shell32.dll", "waechtertest.dll", None):
            with self.subTest(name=name):
                self.gesperrt("ctypes.dlopen", name)

    def test_python_installation_nur_lesend(self):
        os_py = str(Path(sys.base_prefix) / "Lib" / "os.py")
        self.frei("open", os_py, "rb", 0)
        self.frei("os.listdir", str(Path(sys.base_prefix) / "Lib"))
        for e, args in (("open", (os_py, "w")), ("open", (os_py, "ab")), ("open", (os_py, "r+")),
                        ("open", (os_py, 0x0001 | 0x0100)),                    # os.open mit O_WRONLY|O_CREAT
                        ("os.remove", (os_py,)), ("os.mkdir", (str(Path(sys.base_prefix) / "neu"),)),
                        ("os.rename", (TEMP + r"\a", str(Path(sys.base_prefix) / "Lib" / "site-packages" / "x.pth")))):
            with self.subTest(ereignis=e, args=args[1:]):
                self.gesperrt(e, *args)

    def test_weitere_pfadstellen(self):
        for e, args in (("_winapi.CreateJunction", (TEMP + r"\a", r"G:\b")),
                        ("shutil.unpack_archive", (TEMP + r"\a.zip", r"C:\ZOE_RUNTIME\b")),
                        ("shutil.make_archive", (TEMP + r"\a", "zip", r"G:\b")),
                        ("sqlite3.load_extension", (None, r"G:\x.dll"))):
            with self.subTest(ereignis=e):
                self.gesperrt(e, *args)

    def test_dateiereignisse(self):
        for e, args in (("open", (r"C:\ZOE_RUNTIME\x", "w")), ("_winapi.CopyFile2", (TEMP + r"\a.txt", r"G:\x.txt", 0)),
                        ("os.rename", (TEMP + r"\a", r"\\?\C:\ZOE_RUNTIME\x")),
                        ("shutil.copyfile", (TEMP + r"\a", r"c:/zoe_runtime/x")),
                        ("os.listdir", ("G:\\",)), ("sqlite3.connect", ("file:C:/ZOE_RUNTIME/x.db",))):
            with self.subTest(ereignis=e):
                self.gesperrt(e, *args)
        self.frei("os.putenv", r"G:\x", "y")
        self.frei("open", TEMP + r"\x.txt", "rb", 0)                 # Pruefer R3 P3-5: Modus ist kein Pfad

    def test_positivliste(self):
        lokal = str(Path(TEMP).parent)                                # %LOCALAPPDATA%
        for p in (r"C:\ZOE_RUNTIME", r"C:\ZOE_RUNTIME\a", r"\\?\C:\ZOE_RUNTIME\a", r"\\.\C:\ZOE_RUNTIME\a",
                  "G:\\", r"G:\a", r"C:\ZOE_RUNTIME_tests\a", r"H:\a", r"C:\Projects\a",
                  lokal + r"\zoe_live_raster\state.json", lokal + r"\zoe_backstage\BACKSTAGE_GESPERRT.txt",
                  str(Path.home() / ".claude" / "secrets.env"), r"\\localhost\C$\ZOE_RUNTIME\a",
                  r"\\?\Volume{00000000-0000-0000-0000-000000000000}\a", r"\\?\GLOBALROOT\Device\HarddiskVolume3\a",
                  "file:C:/ZOE_RUNTIME/x.db", TEMP + r"\..\zoe_live_raster\x"):
            with self.subTest(pfad=p):
                self.assertTrue(W.verboten(p))
        for p in (TEMP + r"\a.txt", str(Path(sys.base_prefix) / "Lib" / "os.py"), "nul"):
            with self.subTest(pfad=p):
                self.assertFalse(W.verboten(p))

    def test_rekursionsschutz_je_thread(self):
        """Codex/Pruefer R3 P2: Waehrend ein Thread im Waechter steckt, prueft er in anderen Threads weiter."""
        W._lokal.aktiv = True
        try:
            ergebnis = []

            def anderer():
                try:
                    W.waechter("socket.getaddrinfo", ("waechtertest.invalid", 80))
                    ergebnis.append("frei")
                except RuntimeError:
                    ergebnis.append("gesperrt")
            th = threading.Thread(target=anderer)
            th.start()
            th.join(10)
            self.assertEqual(ergebnis, ["gesperrt"])
        finally:
            W._lokal.aktiv = False


class Echt(unittest.TestCase):
    """Nur ungefaehrliche echte Vorgaenge (lesend auf nicht vorhandene Ziele, Temp, lokales Socketpaar)."""

    def test_pfade_gesperrt(self):
        for pfad in (r"C:\ZOE_RUNTIME\waechtertest_gibt_es_nicht", r"\\?\C:\ZOE_RUNTIME\waechtertest_gibt_es_nicht",
                     r"G:\waechtertest_gibt_es_nicht"):
            with self.subTest(pfad=pfad):
                self.assertEqual(kind(f"open({pfad!r}, 'rb')"), "GESPERRT")
        if Path(r"C:\ZOE_RUNTIME").exists():              # Kurzname nur pruefbar, wenn der Ordner existiert
            self.assertEqual(kind(r"open(r'C:\ZOE_RU~1\waechtertest_gibt_es_nicht', 'rb')"), "GESPERRT")

    def test_temp_und_socketpaar_erlaubt(self):
        with tempfile.TemporaryDirectory() as t:
            ziel = str(Path(t) / "x.txt")
            self.assertEqual(kind(f"open({ziel!r}, 'w').write('x')"), "FREI")
        self.assertEqual(kind("a, b = __import__('socket').socketpair(); a.close(); b.close()"), "FREI")

    def test_proactor_connect_umhuellt(self):
        """Pruefer R3 P3-2: IocpProactor.connect loest socket.connect aus; gesperrt vor ConnectEx."""
        code = ("import asyncio.windows_events as we; p = we.IocpProactor(); "
                "s = __import__('socket').socket(); s.bind(('127.0.0.1', 0)); p.connect(s, ('127.0.0.1', 9))")
        self.assertEqual(kind(code), "GESPERRT")


if __name__ == "__main__":
    unittest.main()
