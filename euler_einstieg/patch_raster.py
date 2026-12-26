"""ENTWURF Euler-Zuteilung im Raster (BETRIEB-1936), Runde 2 (Runde 1: patch_raster_r1.py, Runde 0: _r0): erzeugt kopie/live_raster_sync.py aus basis/ (= Produktion
1e40397c7705). Produktion bleibt unveraendert. Ohne Schalterdatei (Standard) verhaelt sich die Kopie wie die Basis."""
from pathlib import Path

HIER = Path(__file__).resolve().parent

HAKEN = r'''    # ENTWURF EULER-ZUTEILUNG (BETRIEB-1936, Standard AUS): nach gespeichertem Sync die Verbindungskandidaten als
    # zuteilung.json in den Euler-Kontrollordner schreiben (euler_zuteilung.py daneben). Auswahl wie select_candidates,
    # aber ohne schon versuchte Raeume; hat der Raster selbst verbunden (connect), eine LEERE Zuteilung. Nur bei
    # %LOCALAPPDATA%\zoe_euler\EULER_DIENST_AN.txt mit genau "an" (sonst nichts geladen, nichts ausgegeben), nie mit
    # Testoptionen. Nur lokale Dateien, kein Netz, kein Warten; jeder Fehler bleibt hier.
    if gespeichert and not (a.feed_dir or a.overview or a.allow_local or a.dry_run):
        try:
            _ez_basis = os.environ.get("LOCALAPPDATA") or ""
            _ez_ordner = Path(_ez_basis) / "zoe_euler"
            _ez_s = _ez_ordner / "EULER_DIENST_AN.txt"
            if (_ez_basis and _ez_s.is_file() and not _ez_s.is_symlink() and _ez_s.stat().st_size <= 16
                    and _ez_s.read_bytes() in (b"an", b"an\n", b"an\r\n")):
                _ez_spec = _ilu.spec_from_file_location("euler_zuteilung", Path(__file__).with_name("euler_zuteilung.py"))
                _EZ = _ilu.module_from_spec(_ez_spec)
                _ez_spec.loader.exec_module(_EZ)
                # pending ist hier die Liste offener Ereignisse (deliver); offene Pruefungen wie bei der Auswahl
                _ez_pending = {(p_.get("market"), p_.get("room_id")) for p_ in state.get("pending_checks", [])
                               if isinstance(p_, dict)}
                _ez_n = _EZ.schreiben(_ez_ordner, rooms, team_handles, _ez_pending, now, runde, select_candidates,
                                      rows, now_utc(), verbunden=bool(connect))
                print(f"# Euler-Zuteilung: {_ez_n}", file=sys.stderr)
        except Exception:                                  # noqa: BLE001
            pass
    # ENDE ENTWURF EULER-ZUTEILUNG
'''


def rep(s, a, b):
    assert s.count(a) == 1, (a[:70], s.count(a))
    return s.replace(a, b)


roh = (HIER / "basis" / "live_raster_sync.py").read_bytes().decode("utf-8")
assert roh.count("\n") == roh.count("\r\n")
s = roh.replace("\r\n", "\n")
# Die Zeitfilter des Rasters bleiben unveraendert. Fuer den Host-Nachweis
# muessen verworfene Widersprueche desselben Raums aber sichtbar bleiben.
s = rep(s, "def read_feed(feed_dir: Path, minutes: int, now: datetime)",
        "def read_feed(feed_dir: Path, minutes: int, now: datetime, *, unsicher=None)")
s = rep(s, "def read_fr_feed(feed_dir: Path, now: datetime)",
        "def read_fr_feed(feed_dir: Path, now: datetime, *, unsicher=None)")
s = rep(s, "def seen_to_utc(r: dict) -> datetime | None:", '''def seen_to_utc(r: dict) -> datetime | None:
    try:
        return _seen_to_utc(r)
    except (OverflowError, ValueError, OSError):
        return None


def _seen_to_utc(r: dict) -> datetime | None:''')
merk = '''            if unsicher is not None and r.get("room_id") and (at is None or at > now
                    or (at >= cutoff and (not isinstance(r.get("sec_uid"), str) or not r["sec_uid"].strip()))):
                unsicher.add(str(r["room_id"]).strip())
'''
s = rep(s, '''            at = seen_to_utc(r)
            if at is None:
                stats["bad_lines"] += 1''', '''            at = seen_to_utc(r)
''' + merk + '''            if at is None:
                stats["bad_lines"] += 1''')
s = rep(s, '''            if not isinstance(r, dict) or not r.get("room_id") or not r.get("sec_uid"):
                continue
            at = seen_to_utc(r)
            if at is None or not (cutoff <= at <= now + timedelta(minutes=2)):
''', '''            if not isinstance(r, dict) or not r.get("room_id"):
                continue
            at = seen_to_utc(r)
''' + merk + '''            if not r.get("sec_uid") or at is None or not (cutoff <= at <= now + timedelta(minutes=2)):
''')
s = rep(s, "    rows, stats = read_feed(feed_dir, max(1, min(a.minutes, 120)), now)",
        "    _ez_unsicher = set()\n    rows, stats = read_feed(feed_dir, max(1, min(a.minutes, 120)), now, unsicher=_ez_unsicher)")
s = rep(s, "    rows = rows + read_fr_feed(feed_dir, now)",
        '''    rows = rows + read_fr_feed(feed_dir, now, unsicher=_ez_unsicher)
    for _ez_row in rows:
        if str(_ez_row.get("room_id")).strip() in _ez_unsicher:
            _ez_row["host_widerspruch"] = True''')
s = rep(s, '''    try:
        save_state(state)
    except OSError as e:
        print(f"# FEHLER: lokaler Zustand nach dem Senden nicht gespeichert ({type(e).__name__})", file=sys.stderr)
''', '''    try:
        save_state(state)
        gespeichert = True
    except OSError as e:
        gespeichert = False
        print(f"# FEHLER: lokaler Zustand nach dem Senden nicht gespeichert ({type(e).__name__})", file=sys.stderr)
''' + HAKEN)
# Die getrennte FR-Suche schreibt ebenfalls in die Tagesdatei. Sie darf weder
# Scouting-Raeume beisteuern noch einen ausgefallenen Euler-Feed gesund melden.
at = "            at = seen_to_utc(r)"
assert s.count(at) == 3
s = s.replace(at, '''            if r.get("source") != "euler":
                continue
''' + at)
s = rep(s, "feed_markt_zustand(stats, fr_stand, now)",
        'feed_markt_zustand(dict(fr_stand, today_problem=fr_stand["problem"]), None, now)')
(HIER / "kopie").mkdir(exist_ok=True)
(HIER / "kopie" / "live_raster_sync.py").write_bytes(s.replace("\n", "\r\n").encode("utf-8"))
print("ok")
