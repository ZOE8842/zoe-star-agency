"""Offline. Aufruf mit den Pfaden der Scout-Basis und des Euler-Feed-Moduls von 02."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
import types
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scout_umstellen import umstellen


def check(basis, adapter):
    source = umstellen(Path(basis).read_bytes())
    assert "webcast.tiktok.com" not in source and "fetch_feed(" not in source
    spec = importlib.util.spec_from_file_location("euler_feed", adapter)
    feed = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(feed)
    schedule = types.SimpleNamespace(is_active=lambda _: (True, ""))
    calls = []

    def antwort(region, key, **kw):
        assert key == "test"
        calls.append(region)
        i = 1 if region == "DE" else 2
        owner = dict(id_str="6900000000000000011", id=6900000000000000000,
                     display_id="test" + region, sec_uid=str(i)*24)
        room = dict(id_str="710000000000000000" + str(i), id=7100000000000000000,
                    user_count=42, owner=owner, title="Test")
        return dict(code=200, response=dict(data=dict(status_code=0, data=[dict(data=room)])))

    with tempfile.TemporaryDirectory() as tmp, patch.dict(sys.modules, {"_schedule": schedule, "euler_feed": feed}), \
            patch.dict(os.environ, {feed.SCHLUESSEL_ENV: "test"}), patch.object(feed, "abrufen", antwort):
        root = Path(tmp)
        fn = root / "scout_fetch.py"
        ns = dict(__file__=str(fn), __name__="test")
        exec(compile(source, str(fn), "exec"), ns)
        ns.update(FEED_LIVE_DIR=root, INBOX=root / "inbox", DONE=root / "done",
                  STATE_FILE=root / "state.json")
        args = types.SimpleNamespace(force=False, dry_run=True, no_de_filter=True, calls=1)
        ns["_lauf"](args)
        assert not list(root.iterdir())
        args.dry_run = False
        ns["_lauf"](args)
        assert calls == ["DE", "FR"] * 2
        lines = [json.loads(p.read_text(encoding="utf-8")) for p in root.glob("feed_live_seen_*.jsonl")]
        assert {x["market"] for x in lines} == {"DE", "FR"}
        assert all(x["host_id"] == "6900000000000000011" for x in lines)
        batch, = (root / "inbox").glob("*.json")
        data = json.loads(batch.read_text(encoding="utf-8"))
        assert {r["username"].lower() for r in data} == {"testde", "testfr"}
        assert all(r["_source"].startswith("Euler LIVE") and "owner" not in r for r in data)
        ns["STATE_FILE"].write_text('{"Bekannt":1}')
        ns["DONE"].mkdir()
        (ns["DONE"] / "batch-alt.json").write_text('[null,{"username":" @Alt "}]')
        (ns["DONE"] / "batch-defekt.json").write_text('[')
        (ns["DONE"] / "fremd.json").write_text('[{"username":"fremd"}]')
        assert ns["load_known_usernames"]() == {"bekannt", "alt", "testde", "testfr"}
        lesen = Path.read_text
        def defekt(datei, **kwargs):
            if datei.name == "batch-defekt.json":
                raise MemoryError("Test")
            return lesen(datei, **kwargs)
        with patch.object(Path, "read_text", defekt):
            assert ns["load_known_usernames"]() == {"bekannt", "alt", "testde", "testfr"}
        old = root / "feed_live_seen_fr_2020-01-01.jsonl"
        mix = root / "feed_live_seen_fr_2020-01-02.jsonl"
        old.write_text('{"source":"euler","market":"FR"}\n')
        mix.write_text('{"source":"euler","market":"FR"}\n{"source":"other"}\n')
        ns["alte_tage_bereinigen"]()
        assert not old.exists() and mix.exists() and len(list(root.glob("feed_live_seen_*.jsonl"))) == 3
        with patch.object(feed, "abrufen", side_effect=feed.Abbruch(403)):
            try:
                ns["_lauf"](args)
            except SystemExit as exc:
                assert exc.code == 3
            else:
                raise AssertionError("fehlender Abbruch")
            assert list((root / "inbox").glob("*.json")) == [batch]


if __name__ == "__main__":
    with patch.object(socket.socket, "connect", side_effect=AssertionError("Netz")), \
            contextlib.redirect_stdout(io.StringIO()):
        check(*sys.argv[1:])
    print("OK: Euler DE/FR, Kandidaten, Testlauf und HTTP-Abbruch")
