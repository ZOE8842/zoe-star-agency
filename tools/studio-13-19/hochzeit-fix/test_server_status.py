"""Nur isolierte Kopie in einem Temp-Verzeichnis. Keine Ports, externen Dienste oder Originalaenderungen."""
import ast
import asyncio
import collections
import hashlib
import http.server
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
from unittest.mock import Mock, patch as mock_patch
from types import SimpleNamespace

BASIS = "3c6ec4470764922b876f643a9059408931445749bf566a93601cd64a78df5494"


def definitionen(original):
    raw = original.read_bytes()
    if hashlib.sha256(raw).hexdigest() != BASIS:
        raise ValueError("andere Serverfassung, bitte zuerst abgleichen")
    patch = Path(__file__).with_name("server-status.patch").resolve()
    with tempfile.TemporaryDirectory(dir=Path.cwd().parent) as temp:
        ziel = Path(temp, "server.py")
        ziel.write_bytes(raw.replace(b"\r\n", b"\n"))
        subprocess.run(["git", "apply", "--no-index", str(patch)], cwd=temp, check=True)
        source = ziel.read_text(encoding="utf-8")
        compile(source, "server.py", "exec")
    # Nur Klassen und den Quellenadapter uebernehmen, keine Initialisierung des Servers.
    tree = ast.parse(source)
    tree.body = [n for n in tree.body if isinstance(n, (ast.ClassDef, ast.AsyncFunctionDef))
                 and n.name in {"StudioStatus", "SpielHandler", "Verteiler", "quelle_abspielen"}]
    env = dict(http=http, threading=threading, asyncio=asyncio, collections=collections, json=json,
               Path=Path, jetzt_ms=lambda: 123000, VERLAUF_MAX=20, FINALE={"id": None},
               RUN_ID="test-lauf", log=Mock(), broadcast=Mock(), MUSIK_ENDUNGEN=(".wav",))
    exec(compile(tree, "klassen", "exec"), env)
    return env


def abruf(env, status, pfad):
    class Anfrage:
        def makefile(self, *args, **kwargs):
            return io.BytesIO(("GET " + pfad + " HTTP/1.0\r\n\r\n").encode("ascii"))

        def sendall(self, daten):
            ausgabe.write(daten)

    ausgabe = io.BytesIO()
    with tempfile.TemporaryDirectory(dir=Path.cwd().parent) as temp:
        env["SpielHandler"](Anfrage(), ("127.0.0.1", 1), None, spiel_dir=temp, musik_dir=temp, status=status)
    kopf, body = ausgabe.getvalue().split(b"\r\n\r\n", 1)
    assert b"Cache-Control: no-store" in kopf
    assert b"Content-Type: application/json" in kopf
    return int(kopf.split()[1]), json.loads(body)


def pruefen(original):
    env = definitionen(original)
    pfad = "/status.json"
    assert abruf(env, None, pfad) == (503, {"status": "unknown"})
    for quelle in ("simulator", "szenario", "unbekannt"):
        st = env["StudioStatus"](quelle)
        st.signal("tiktok_verbunden")
        st.ereignis()
        assert abruf(env, st, pfad) == (200, {
            "status": "unknown", "measured_at": None, "quelle": quelle,
            "server_zeit": "1970-01-01T00:02:03.000+00:00", "run_id": "test-lauf",
        })
    st = env["StudioStatus"]("tiktok")
    assert abruf(env, st, pfad)[1]["measured_at"] is None
    v = env["Verteiler"](status=st)

    async def strom(konto, senden, log):
        log("tiktok_verbunden", konto=konto)
        env["jetzt_ms"] = lambda: 124000
        assert abruf(env, st, pfad + "?x=1") == (200, {
            "status": "live", "measured_at": "1970-01-01T00:02:03.000+00:00",
            "server_zeit": "1970-01-01T00:02:04.000+00:00", "run_id": "test-lauf", "quelle": "tiktok",
        })
        senden({"typ": "beitritt", "user_id": "nicht-ausgeben", "name": "intern"})
        assert st.lesen()["measured_at"] == "1970-01-01T00:02:04.000+00:00"
        log("tiktok_getrennt", konto=konto)
        assert st.lesen()["status"] == "unknown"
        log("tiktok_fehler", fehler="interne-meldung")
        log("tiktok_getrennt")
        assert st.lesen()["status"] == "error"
        assert "interne-meldung" not in str(abruf(env, st, pfad))
        log("tiktok_offline", status=4)
        assert st.lesen()["status"] == "ended"
        log("tiktok_live_erkannt", raum="intern")
        assert st.lesen()["status"] == "unknown"
        log("tiktok_verbunden")
        log("tiktok_live_ende")
        log("tiktok_getrennt")
        assert abruf(env, st, pfad)[1]["status"] == "ended"

    with mock_patch.dict(sys.modules, {"bruecke": SimpleNamespace(datenstrom=strom)}):
        asyncio.run(env["quelle_abspielen"](v, SimpleNamespace(quelle="tiktok", konto="intern")))
    assert abruf(env, st, "/musik_liste.json") == (200, [])
    assert hashlib.sha256(original.read_bytes()).hexdigest() == BASIS
    print("OK: GET /status.json, Messzeit, Quellenwechsel, kein Inhalt, Original unveraendert")


if __name__ == "__main__":
    pruefen(Path(sys.argv[1]))
