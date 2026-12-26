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
(HIER / "kopie").mkdir(exist_ok=True)
(HIER / "kopie" / "live_raster_sync.py").write_bytes(s.replace("\n", "\r\n").encode("utf-8"))
print("ok")
