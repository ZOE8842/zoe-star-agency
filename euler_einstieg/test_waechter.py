"""Selbsttests des Euler-Test-Waechters (Variante der Kopplungsfassung, Codex und Pruefer Kopplung R2-R4). Ohne Risiko auch bei Versagen des Waechters:
- Netz, Unterprozesse und ctypes werden NUR synthetisch geprueft: Die Waechter-Funktion bekommt die Audit-Ereignisse
  direkt (wie Python sie ausloesen wuerde); es entsteht kein Socket-Verkehr, keine Namensaufloesung, kein Prozess.
- Pfade werden nur lesend auf nicht vorhandene Ziele geoeffnet (ein Versagen ergaebe FileNotFoundError, nichts wird
  angelegt), in Kindprozessen mit eingeschaltetem Waechter im Temp-Ordner; dazu die Funktion verboten() direkt.
- Echte Netzvorgaenge: nur das lokale socketpair (127.0.0.1) und ein Proactor-connect, das der Waechter vor ConnectEx
  sperrt (bei Versagen ginge ein Verbindungsversuch an 127.0.0.1:9, also nur an den eigenen Rechner).
Aufruf: python -I -B test_waechter.py"""
import ntpath
import os
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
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
        W._kernel32_kurz[0] = False                       # Pruefer R2 P3-1: Schalter je Test zuruecksetzen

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
        W._kernel32_kurz[0] = True
        self.frei("ctypes.dlopen", "kernel32")
        self.frei("ctypes.dlopen", "KERNEL32.DLL")
        for name in ("user32", "advapi32", r"C:\Windows\System32\shell32.dll", "waechtertest.dll", None):
            with self.subTest(name=name):
                self.gesperrt("ctypes.dlopen", name)

    def test_dlopen_nur_systempfad_nicht_dateiname(self):
        r"""00 Rest-P3: kernel32 nur aus %SystemRoot%\System32; jede andere kernel32.dll ist gesperrt. Der bloße Name
        gilt nur, wenn einschalten() nachgewiesen hat, dass er genau dorthin aufloest."""
        W._kernel32_kurz[0] = True
        self.frei("ctypes.dlopen", W.SYSTEM_KERNEL32)
        self.frei("ctypes.dlopen", W.SYSTEM_KERNEL32.upper())
        for name in (r"G:\x\kernel32.dll", TEMP + r"\kernel32.dll", r".\kernel32.dll", "./kernel32.dll",
                     r"kernel32\..\kernel32.dll", r"C:kernel32.dll", r"\\localhost\C$\Windows\System32\kernel32.dll"):
            with self.subTest(name=name):
                self.gesperrt("ctypes.dlopen", name)
        W._kernel32_kurz[0] = False                       # ohne Nachweis: bloßer Name gesperrt
        self.gesperrt("ctypes.dlopen", "kernel32")
        self.frei("ctypes.dlopen", W.SYSTEM_KERNEL32)
        self.assertTrue(W._kernel32_pruefen())            # auf diesem Rechner loest der Name nach System32 auf

    def test_os_open_flags_richtige_stelle(self):
        """00 Rest-P3: os.open meldet ("open", (pfad, None, flags)); lesend in der Python-Installation frei."""
        os_py = str(Path(sys.base_prefix) / "Lib" / "os.py")
        self.frei("open", os_py, None, os.O_RDONLY)
        self.frei("open", os_py, None, os.O_RDONLY | getattr(os, "O_BINARY", 0))
        for flags in (os.O_WRONLY, os.O_RDWR, os.O_WRONLY | os.O_CREAT, os.O_APPEND, os.O_TRUNC):
            with self.subTest(flags=flags):
                self.gesperrt("open", os_py, None, flags)
        self.frei("open", TEMP + r"\x.txt", None, os.O_WRONLY | os.O_CREAT)   # Temp darf schreiben

    def test_lesend_nur_positivliste(self):
        """Codex/Pruefer R2 P2: O_TEMPORARY (Loeschen beim Schliessen), O_EXCL, O_SHORT_LIVED und unbekannte Modi
        gelten als Schreiben, in der Python-Installation und im nur lesend erlaubten Elternordner."""
        eltern = r"C:\Projects\_waechtertest\arb"
        W.lesend_erlauben(eltern)
        for pfad in (str(Path(sys.base_prefix) / "Lib" / "os.py"), eltern + r"\opfer.txt"):
            for flags in (os.O_RDONLY | getattr(os, "O_TEMPORARY", 0x40), os.O_RDONLY | os.O_EXCL,
                          os.O_RDONLY | getattr(os, "O_SHORT_LIVED", 0x1000), 0x400):
                with self.subTest(pfad=pfad, flags=flags):
                    self.gesperrt("open", pfad, None, flags)
            for modus in ("rU", "x", "r+", "", "rb+"):
                with self.subTest(pfad=pfad, modus=modus):
                    self.gesperrt("open", pfad, modus)
            self.frei("open", pfad, "rb")
            self.frei("open", pfad, None, os.O_RDONLY | getattr(os, "O_NOINHERIT", 0))

    def test_laufwerkswurzel_abgewiesen(self):
        """00 Rest-P3: Testordner (oder --erlaube-Ordner) an oder direkt unter einer Laufwerkswurzel."""
        for o in ("C:\\", r"C:\neu", "D:\\x", r"G:\Meine Ablage"):
            with self.subTest(ordner=o):
                self.assertEqual(W.ordner_pruefen(o), "ordner_unter_laufwerkswurzel")
        for o in (r"C:\Projects\_zoe_euler_stufe0\neu", TEMP + r"\a\b"):
            with self.subTest(ordner=o):
                self.assertIsNone(W.ordner_pruefen(o))

    def test_elternordner_nur_lesend(self):
        """00 Rest-P3: Schreibrecht fuer den Elternordner nur, wenn er per --erlaube genannt ist."""
        ordner, eltern = r"C:\Projects\_waechtertest\arb\neu", r"C:\Projects\_waechtertest\arb"
        schreibend, lesend = W.rechte(ordner)
        self.assertEqual((schreibend, lesend), ([ordner], [eltern]))
        W._erlaubt.clear()
        W.erlauben(*schreibend)
        W.lesend_erlauben(*lesend)
        self.frei("open", eltern + r"\basis\x.py", "rb")
        self.gesperrt("open", eltern + r"\basis\x.py", "w")
        self.gesperrt("os.mkdir", eltern + r"\neu_ordner")
        self.frei("open", ordner + r"\x.txt", "w")
        schreibend, _ = W.rechte(ordner, [eltern])
        self.assertEqual(schreibend, [ordner, eltern])
        W.erlauben(*schreibend)
        self.frei("open", eltern + r"\basis\x.py", "w")

    def test_feste_sperrliste_vor_allem(self):
        """00, 25.12.: G:\\ (alle Tiefen), C:\\ZOE_RUNTIME und %LOCALAPPDATA%\\zoe_* sind nie erlaubt, auch wenn sie
        ausdruecklich freigegeben wurden (Schreiben und Lesen)."""
        lokal = W._LOKAL_APPDATA[0]                                   # %LOCALAPPDATA% wie beim Start
        # Pruefer R2 P2-1: realpath ist im ganzen Test eine Attrappe OHNE Dateizugriff. Faellt eine Sperre weg
        # (Mutation), wird so nie ein echter Pfad unter G:, C:\ZOE_RUNTIME oder %LOCALAPPDATA%\zoe_* gelesen.
        aufrufe = []

        def attrappe(p, *a, **k):
            aufrufe.append(p)
            return ntpath.abspath(p)
        attrappe_an = patch.object(W.os.path, "realpath", attrappe)
        attrappe_an.start()
        self.addCleanup(attrappe_an.stop)
        gesperrt = ("G:\\", r"G:\Meine Ablage", r"G:\Meine Ablage\x\y\z.txt", "g:/meine ablage/x", r"\\?\G:\x",
                    r"\\.\G:\x", r"C:\ZOE_RUNTIME", r"c:\zoe_runtime\jetztlive\x.lock", lokal + r"\zoe_live_raster",
                    lokal + r"\ZOE_backstage\BACKSTAGE_GESPERRT.txt", lokal + r"\zoe_euler\versuche.json",
                    "/\\?\\G:\\x", r"\??\G:\x", r"\\?\C:\ZOE_RUNTIME\x",       # Pruefer Delta P3-1
                    r"C:\ZOE_RUNTIME::$INDEX_ALLOCATION\x", r"C:\ZOE_RUNTIME:strom", r"G::$DATA",  # P3-2
                    lokal + r"\zoe_x::$INDEX_ALLOCATION\y",
                    r"\\localhost\C$\ZOE_RUNTIME\x", r"\\?\UNC\localhost\C$\x", r"\\server\freigabe\x",  # R2 P3-2
                    r"\\?\Volume{00000000-0000-0000-0000-000000000000}\ZOE_RUNTIME", r"\\.\GLOBALROOT\Device\x")
        frei = (r"C:\ZOE_RUNTIME_tests\a", lokal + r"\Temp\a", lokal + r"\Programs\x", r"C:\Projects\a", TEMP,
                "nul", r"\\.\nul", r"C:\Projects\a~b\c")
        for p in gesperrt:
            with self.subTest(gesperrt=p):
                self.assertTrue(W.hart_gesperrt(p))
        for p in frei:
            with self.subTest(frei=p):
                self.assertFalse(W.hart_gesperrt(p))
        W.erlauben(r"G:\Meine Ablage\waechtertest", lokal + r"\zoe_waechtertest", r"C:\ZOE_RUNTIME\waechtertest")
        W.lesend_erlauben(r"G:\Meine Ablage\waechtertest_lesen")
        for p in (r"G:\Meine Ablage\waechtertest\x.txt", lokal + r"\zoe_waechtertest\x.txt",
                  r"C:\ZOE_RUNTIME\waechtertest\x.txt", r"G:\Meine Ablage\waechtertest_lesen\x.txt"):
            for modus in ("w", "rb"):
                with self.subTest(pfad=p, modus=modus):
                    self.gesperrt("open", p, modus)
            with self.subTest(pfad=p, ereignis="os.listdir"):
                self.gesperrt("os.listdir", p)
        # %LOCALAPPDATA% gilt so, wie er beim Laden des Waechters war: Setzt ein Test LOCALAPPDATA auf seinen
        # Temp-Ordner (Dienst-Tests legen dort zoe_euler an), bleibt dieser frei, der echte Ordner gesperrt.
        test_lokal = TEMP + r"\waechtertest_lokal"
        with patch.dict(os.environ, {"LOCALAPPDATA": test_lokal}, clear=True):
            self.assertFalse(W.hart_gesperrt(test_lokal + r"\zoe_euler\versuche.json"))
            self.assertTrue(W.hart_gesperrt(lokal + r"\zoe_euler\versuche.json"))
        # Die Sperrliste greift VOR der Positivliste: realpath (das den Pfad im Dateisystem aufloest) wird fuer
        # gesperrte Pfade nie aufgerufen, auch wenn sie freigegeben wurden.
        aufrufe.clear()
        for p in (r"G:\Meine Ablage\waechtertest\x.txt", r"C:\ZOE_RUNTIME\waechtertest\x.txt",
                  lokal + r"\zoe_waechtertest\x.txt"):
            self.assertFalse(W._zugriff(p, schreibend=False))
        self.assertEqual(aufrufe, [])
        # Zweite Pruefung nach realpath (Pruefer Delta P3-3): loest ein erlaubter Pfad in die Sperrliste auf
        # (Verknuepfung, Kurzname), bleibt er gesperrt.
        # Das Ziel ist zusaetzlich freigegeben, damit nur die Sperrliste (nicht die Positivliste) es abfangen kann.
        W.erlauben(r"G:\Meine Ablage")
        with patch.object(W.os.path, "realpath", lambda p, *a, **k: r"\\?\G:\Meine Ablage\x.txt"):
            self.assertFalse(W._zugriff(TEMP + r"\verknuepfung.txt", schreibend=False))
            self.assertFalse(W._zugriff(TEMP + r"\verknuepfung.txt", schreibend=True))

    def test_startpruefung_sperrliste_zuerst(self):
        """00, 25.12.: Testordner, --erlaube, --lesend oder TEMP in der Sperrliste ergeben 'ordner_gesperrt',
        vor jeder anderen Regel (auch vor der Laufwerkswurzel-Pruefung)."""
        lokal = W._LOKAL_APPDATA[0]
        gut = r"C:\Projects\_waechtertest\arb\neu"
        self.assertIsNone(W.startpruefung(gut, temp=TEMP))
        for kw in ({"extra": [r"G:\Meine Ablage\x"]}, {"nur_lesen": [r"G:\Meine Ablage\x\y"]},
                   {"temp": r"G:\Meine Ablage\Temp"}, {"temp": lokal + r"\zoe_tmp"},
                   {"extra": [r"C:\ZOE_RUNTIME\x\y"]}):
            with self.subTest(**{k: str(v) for k, v in kw.items()}):
                self.assertEqual(W.startpruefung(gut, **{"temp": TEMP, **kw}), "ordner_gesperrt")
        self.assertEqual(W.startpruefung(lokal + r"\zoe_live_raster\a\neu", temp=TEMP), "ordner_gesperrt")
        self.assertEqual(W.startpruefung(r"C:\neu", temp=r"G:\x\y"), "ordner_gesperrt")   # Sperrliste zuerst
        self.assertEqual(W.startpruefung(r"C:\neu", temp=TEMP), "ordner_unter_laufwerkswurzel")
        # Pruefer Delta P3-2: Kurznamen und NTFS-Aliasse als Start-Ordner werden nicht aufgeloest, sondern abgewiesen
        for kw in ({"ordner": r"C:\ZOE_RU~1\x\neu"}, {"extra": [r"C:\Projects\a:strom\b"]},
                   {"nur_lesen": [r"C:\PROGRA~1\x"]}, {"temp": r"C:\Users\NESIPV~1\AppData\Local\Temp"}):
            with self.subTest(**{k: str(v) for k, v in kw.items()}):
                self.assertEqual(W.startpruefung(**{"ordner": gut, "temp": TEMP, **kw}), "ordner_unklar")
        # Pruefer R2 P3-5: eine Tilde ohne folgende Ziffer ist ein gewoehnlicher Name
        self.assertIsNone(W.startpruefung(r"C:\Projects\projekt~archiv\neu", temp=TEMP))
        # Pruefer R2 P3-2: UNC- und Volume-Formen als Start-Ordner oder TEMP
        for kw in ({"ordner": r"\\localhost\C$\Projects\x\neu"}, {"temp": r"\\?\Volume{0}\Temp"},
                   {"extra": [r"\\?\UNC\localhost\C$\x\y"]}):
            with self.subTest(**{k: str(v) for k, v in kw.items()}):
                self.assertEqual(W.startpruefung(**{"ordner": gut, "temp": TEMP, **kw}), "ordner_gesperrt")

    def test_temp_festlegen_ohne_probedatei(self):
        """Codex R2 P2 / Pruefer R2 P3-1: Der Laeufer setzt die erste gepruefte Temp-Angabe fest; gettempdir()
        probiert dann nichts (keine Ausweichordner, kein aktueller Ordner). Nur isdir, nie Schreiben."""
        import tempfile as tf
        with tempfile.TemporaryDirectory() as ordner:
            with patch.dict(os.environ, {"TMPDIR": "", "TEMP": ordner, "TMP": r"C:\nicht_genutzt"}), \
                    patch.object(tf, "tempdir", None), \
                    patch.object(tf, "gettempdir", side_effect=AssertionError("gettempdir darf nie probieren")):
                os.environ.pop("TMPDIR")
                self.assertIsNone(W.temp_festlegen())
                self.assertEqual(tf.tempdir, os.path.abspath(ordner))
            with patch.dict(os.environ, {"TEMP": ordner + r"\gibt_es_nicht"}), patch.object(tf, "tempdir", None):
                os.environ.pop("TMPDIR", None)
                self.assertEqual(W.temp_festlegen(), "temp_unklar")
            with patch.dict(os.environ, {}, clear=True), patch.object(tf, "tempdir", None):
                self.assertEqual(W.temp_festlegen(), "temp_unklar")
        # 00 / Pruefer R3 P3-1: Laufwerkswurzel und relative Angaben (oder ohne Laufwerksbuchstaben) als TEMP werden
        # abgewiesen und nie als tempfile.tempdir gesetzt; isdir wird dafuer gar nicht erst gefragt.
        for wert in ("C:\\", "C:/", "c:", ".", "tmp", r"tmp\x", r"\tmp", "/tmp", r"..\Temp"):
            with self.subTest(temp=wert), patch.dict(os.environ, {"TEMP": wert}), patch.object(tf, "tempdir", None), \
                    patch.object(W.os.path, "isdir", side_effect=AssertionError("isdir nicht noetig")):
                os.environ.pop("TMPDIR", None)
                self.assertEqual(W.temp_festlegen(), "temp_unklar")
                self.assertIsNone(tf.tempdir)

    def test_temp_vor_gettempdir_geprueft(self):
        """Codex Delta-P2: Zeigen TMPDIR/TEMP/TMP oder tempfile.tempdir in die Sperrliste, endet die Startpruefung,
        BEVOR tempfile.gettempdir() eine Probedatei anlegt (gettempdir ist hier ein Spion, der nie laufen darf)."""
        import tempfile as tf
        gut = r"C:\Projects\_waechtertest\arb\neu"
        lokal = W._LOKAL_APPDATA[0]
        for name, wert in (("TEMP", r"G:\Meine Ablage\waechtertest\t"), ("TMP", r"C:\ZOE_RUNTIME\waechtertest"),
                           ("TMPDIR", lokal + r"\zoe_waechtertest")):
            with self.subTest(variable=name), patch.dict(os.environ, {name: wert}), \
                    patch.object(tf, "tempdir", None), \
                    patch.object(tf, "gettempdir", side_effect=AssertionError("gettempdir vor der Sperrliste")):
                self.assertEqual(W.startpruefung(gut), "ordner_gesperrt")
        with patch.object(tf, "tempdir", r"G:\Meine Ablage\waechtertest\t"), \
                patch.object(tf, "gettempdir", side_effect=AssertionError("gettempdir vor der Sperrliste")):
            self.assertEqual(W.startpruefung(gut), "ordner_gesperrt")

    def test_python_installation_nur_lesend(self):
        os_py = str(Path(sys.base_prefix) / "Lib" / "os.py")
        self.frei("open", os_py, "rb", 0)
        self.frei("os.listdir", str(Path(sys.base_prefix) / "Lib"))
        for e, args in (("open", (os_py, "w")), ("open", (os_py, "ab")), ("open", (os_py, "r+")),
                        ("open", (os_py, None, os.O_WRONLY | os.O_CREAT)),     # os.open: (pfad, None, flags)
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
        # Kurzname: gesperrt, ob es den Ordner gibt oder nicht (Positivliste; ohne exists() auf C:\ZOE_RUNTIME)
        self.assertEqual(kind(r"open(r'C:\ZOE_RU~1\waechtertest_gibt_es_nicht', 'rb')"), "GESPERRT")

    def test_temp_und_socketpaar_erlaubt(self):
        with tempfile.TemporaryDirectory() as t:
            ziel = str(Path(t) / "x.txt")
            self.assertEqual(kind(f"open({ziel!r}, 'w').write('x')"), "FREI")
        self.assertEqual(kind("a, b = __import__('socket').socketpair(); a.close(); b.close()"), "FREI")

    def test_laufwerkswurzel_beendet_vor_zugriff(self):
        ziel = r"C:\waechtertest_gibt_es_nicht"
        r = subprocess.run([sys.executable, "-I", "-B", str(HIER / "waechter_lauf.py"), ziel, "x"],
                           capture_output=True, text=True, timeout=60, cwd=TEMP)
        self.assertEqual((r.returncode, r.stdout.strip()), (2, "WAECHTER: ordner_unter_laufwerkswurzel"))
        self.assertFalse(Path(ziel).exists())

    def test_gesperrtes_temp_beendet_vor_zugriff(self):
        """Codex Delta-P2, als Kindprozess: TEMP/TMP in %LOCALAPPDATA%\\zoe_* ergeben Rueckgabe 2 ohne Probedatei.
        Pruefer R2 P3-4: LOCALAPPDATA und USERPROFILE des Kindes zeigen auf Ordner unter Temp, das echte
        %LOCALAPPDATA% wird nie beruehrt; das gesperrte TEMP-Ziel existiert vorher nachweislich nicht."""
        with tempfile.TemporaryDirectory() as t:
            lokal = Path(t) / "Local"
            neu = Path(t) / "arb" / "neu"
            neu.mkdir(parents=True)
            lokal.mkdir()
            ziel = lokal / "zoe_waechtertest"
            self.assertFalse(ziel.exists())
            umgebung = {**os.environ, "LOCALAPPDATA": str(lokal), "USERPROFILE": str(Path(t) / "Profil"),
                        "TEMP": str(ziel), "TMP": str(ziel)}
            umgebung.pop("TMPDIR", None)
            r = subprocess.run([sys.executable, "-I", "-B", str(HIER / "waechter_lauf.py"), str(neu), "x"],
                               capture_output=True, text=True, timeout=60, cwd=t, env=umgebung)
            self.assertEqual((r.returncode, r.stdout.strip()), (2, "WAECHTER: ordner_gesperrt"))
            self.assertFalse(ziel.exists())
            self.assertEqual(sorted(x.name for x in lokal.iterdir()), [])

    def test_sperrliste_beendet_vor_zugriff(self):
        """00, 25.12.: --erlaube/--lesend auf G: in Tiefe 2 und mehr enden mit Rueckgabe 2, bevor etwas geschieht.
        Der Testordner selbst ist ein erlaubter Temp-Ordner; G: wird dabei nicht beruehrt."""
        with tempfile.TemporaryDirectory() as t:
            neu = Path(t) / "arb" / "neu"
            neu.mkdir(parents=True)
            for opt, ziel in (("--erlaube", r"G:\Meine Ablage\waechtertest\x"),
                              ("--lesend", r"G:\Meine Ablage\waechtertest\y\z"),
                              ("--erlaube", r"C:\ZOE_RUNTIME\waechtertest\x")):
                with self.subTest(opt=opt, ziel=ziel):
                    r = subprocess.run([sys.executable, "-I", "-B", str(HIER / "waechter_lauf.py"), opt, ziel,
                                        str(neu), "x"], capture_output=True, text=True, timeout=60, cwd=TEMP)
                    self.assertEqual((r.returncode, r.stdout.strip()), (2, "WAECHTER: ordner_gesperrt"))

    def test_einschalten_nachweis_fuer_blossen_namen(self):
        """Pruefer R2 P3-1: Der bloße Name wird nur frei, wenn einschalten() den Nachweis erbracht hat."""
        self.assertEqual(kind("__import__('ctypes').WinDLL('kernel32')"), "FREI")
        r = subprocess.run([sys.executable, "-I", "-B", "-c",
                            f"import sys; sys.path.insert(0, {str(HIER)!r}); import waechter_lauf as W\n"
                            "W._kernel32_pruefen = lambda: False; W.einschalten()\n"
                            "try:\n    __import__('ctypes').WinDLL('kernel32')\n"
                            "except RuntimeError as e:\n    print('GESPERRT' if str(e).startswith('WAECHTER') else 'ANDERS')\n"
                            "else:\n    print('FREI')\n"], capture_output=True, text=True, timeout=60, cwd=TEMP)
        self.assertEqual(r.stdout.strip(), "GESPERRT")

    def test_systempfad_aus_getsystemdirectory(self):
        """Pruefer R2 P3-2: Der Systempfad kommt aus GetSystemDirectoryW, nicht aus der Umgebung. Der vorlaeufige
        Modulwert wird auf einen falschen G:-Pfad gesetzt (wie aus einer falschen Umgebung); einschalten() ersetzt ihn.
        (Eine echt falsche Umgebungsvariable SystemRoot laesst Winsock beim Import von asyncio scheitern.)"""
        code = ("W.SYSTEM_KERNEL32 = r'G:\\falsch\\System32\\kernel32.dll'; "
                "W.einschalten(); print('PFAD', W.SYSTEM_KERNEL32)")
        r = subprocess.run([sys.executable, "-I", "-B", "-c", f"import sys; sys.path.insert(0, {str(HIER)!r}); "
                            f"import waechter_lauf as W; {code}"], capture_output=True, text=True, timeout=60, cwd=TEMP)
        pfad = r.stdout.strip().split("PFAD ", 1)[-1]
        self.assertTrue(pfad.lower().endswith(r"\system32\kernel32.dll"), pfad)
        self.assertFalse(pfad.lower().startswith("g:"), pfad)

    def test_proactor_connect_umhuellt(self):
        """Pruefer R3 P3-2: IocpProactor.connect loest socket.connect aus; gesperrt vor ConnectEx."""
        code = ("import asyncio.windows_events as we; p = we.IocpProactor(); "
                "s = __import__('socket').socket(); s.bind(('127.0.0.1', 0)); p.connect(s, ('127.0.0.1', 9))")
        self.assertEqual(kind(code), "GESPERRT")


if __name__ == "__main__":
    unittest.main()
