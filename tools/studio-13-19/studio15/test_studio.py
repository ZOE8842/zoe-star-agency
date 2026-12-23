import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class StudioTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.src = self.directory / "Eingang ä.mp4"
        self.dst = self.directory / "Test.mp4"

    def make(self, sound="sine", video=True):
        cmd = ["ffmpeg", "-nostdin", "-v", "error", "-n"]
        if video:
            cmd.extend(["-f", "lavfi", "-i", "testsrc2=s=160x90:r=10"])
        if sound:
            cmd.extend(["-f", "lavfi", "-i", sound])
        subprocess.run([*cmd, "-t", "2", "-c:v", "libx264", "-c:a", "aac", str(self.src)], check=True)

    def invoke(self, error=None, *options):
        old = self.src.read_bytes()
        r = subprocess.run([sys.executable, str(Path(__file__).with_name("studio_check.py")),
                            str(self.src), "--reserve-mib", "0", *options], capture_output=True)
        data = json.loads(r.stdout)
        self.assertEqual(self.src.read_bytes(), old)
        self.assertEqual(r.returncode, int(bool(error)), data)
        self.assertEqual(data.get("error"), error, data)
        self.assertEqual(data["ok"], not error)
        return data

    def test_check_only(self):
        self.make()
        data = self.invoke()
        self.assertGreater(data["source"]["peak_dbfs"], -60)
        self.assertEqual(data["source"]["frames"], 20)
        self.assertFalse(data["published"])
        self.assertEqual(list(self.directory.iterdir()), [self.src])

    def test_preview_verified_no_overwrite(self):
        self.make()
        data = self.invoke(None, "--clip", str(self.dst), "--seconds", "1")
        self.assertEqual(data["clip"]["frames"], 10)
        self.assertGreater(data["clip"]["peak_dbfs"], -60)
        self.assertTrue(data["published"])
        old = self.dst.read_bytes()
        self.invoke("destination_exists", "--clip", str(self.dst))
        self.assertEqual(old, self.dst.read_bytes())

    def test_silence(self):
        self.make("anullsrc")
        self.invoke("silent_or_too_quiet", "--clip", str(self.dst))
        self.assertFalse(self.dst.exists())

    def test_no_soundtrack(self):
        self.make(None)
        self.invoke("no_audio", "--clip", str(self.dst))
        self.assertFalse(self.dst.exists())

    def test_audio_only(self):
        self.make(video=False)
        self.invoke("no_video")

    def test_low_space(self):
        self.make()
        self.invoke("low_space", "--clip", str(self.dst), "--reserve-mib", str(2**50))
        self.assertFalse(self.dst.exists())

    def test_broken(self):
        self.src.write_bytes(b"clearly not an mp4")
        self.invoke("unreadable")

    def test_preview_must_contain_sound(self):
        self.make("sine,adelay=1500")
        data = self.invoke("silent_or_too_quiet", "--clip", str(self.dst), "--seconds", "1")
        self.assertEqual(data["stage"], "verify_clip")
        self.assertEqual(list(self.directory.iterdir()), [self.src])
