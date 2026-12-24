#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
_schedule.py — zentrale Zeit-Logik für Scout-Pipeline

Scout-Fenster (Berlin), seit 23.12.2026: 24 Stunden, keine Nachtpause
  (vorher 22.12.: 08:00 – 02:00). Gilt für Scout-Feed, Raster-Sync, Prüfdienst DE/FR und
  Lead-Erste-Seite. PAUSE.txt, GESPERRT.txt und Stoppregel gelten weiter.

Backstage-Fenster (Multi, FR, Premium) unverändert: 07-12 / 14-16 / 18-00.

Außerhalb dieser Fenster: KEIN Feed, KEIN Backstage.
WS-Monitor läuft unabhängig (dauerhaft alle 10 min).

Pause-File:
  G:/Meine Ablage/99_Task-Queue/PAUSE.txt
  Format: "von HH:MM bis HH:MM"  ODER  "indefinite"

One-Time-Test-File:
  G:/Meine Ablage/99_Task-Queue/ONE_TIME_TEST.txt

Wenn ONE_TIME_TEST.txt existiert:
- scout / backstage dürfen einmalig auch außerhalb der Zeitfenster laufen
- nach erfolgreichem Testlauf soll das aufrufende Script die Datei löschen
- danach gilt wieder nur der normale Zeitplan
"""
from __future__ import annotations
from datetime import datetime, time as dt_time
from pathlib import Path
import re

PAUSE_FILE = Path(r"G:\Meine Ablage\99_Task-Queue\PAUSE.txt")
ONE_TIME_TEST_FILE = Path(r"G:\Meine Ablage\99_Task-Queue\ONE_TIME_TEST.txt")

# Scout-Fenster (von_h, bis_h). 24 = Mitternacht-Ende.
# 23.12.2026: 24-Stunden-Betrieb ohne Nachtpause, C8 entfaellt.
# Vorher (22.12.): (8, 24), (0, 2) = durchgehend ausser 02:00-08:00; davor
# (7, 12), (14, 16), (18, 24), (2, 3). PAUSE.txt, GESPERRT.txt und Stoppregel gelten weiter.
# Gleiche Liste in live_raster_sync.py und in der Web-App lib/live/view.ts.
SCOUT_WINDOWS: list[tuple[int, int]] = [
    (0, 24),
]

BACKSTAGE_WINDOWS: list[tuple[int, int]] = [
    # Standard nach Drain-Phase-Revert 2026-05-01.
    (7, 12), (14, 16), (18, 24),
]


def _now() -> datetime:
    return datetime.now()


def _in_window(h: int, windows: list[tuple[int, int]]) -> bool:
    for start, end in windows:
        if start <= h < end:
            return True
    return False


def is_in_scout_window(now: datetime | None = None) -> bool:
    now = now or _now()
    return _in_window(now.hour, SCOUT_WINDOWS)


def is_in_backstage_window(now: datetime | None = None) -> bool:
    now = now or _now()
    return _in_window(now.hour, BACKSTAGE_WINDOWS)


def _parse_pause_range(txt: str) -> tuple[dt_time, dt_time] | None:
    m = re.search(r"(?:von\s+)?(\d{1,2}:\d{2})\s+bis\s+(\d{1,2}:\d{2})", txt, re.IGNORECASE)
    if not m:
        return None
    try:
        h1, m1 = m.group(1).split(":")
        h2, m2 = m.group(2).split(":")
        return dt_time(int(h1), int(m1)), dt_time(int(h2), int(m2))
    except (ValueError, IndexError):
        return None


def is_paused(now: datetime | None = None) -> tuple[bool, str]:
    if not PAUSE_FILE.exists():
        return False, ""
    try:
        txt = PAUSE_FILE.read_text(encoding="utf-8").strip()
    except Exception as e:
        return False, f"read-error: {e}"
    if not txt:
        return False, ""
    lower = txt.lower()
    if "indefinite" in lower or "unbegrenzt" in lower or "forever" in lower:
        return True, f"Pause indefinite (File: {PAUSE_FILE.name})"
    rng = _parse_pause_range(txt)
    if not rng:
        return False, f"Pause-File vorhanden aber unparsbar: {txt[:80]}"
    start, end = rng
    now = now or _now()
    cur = now.time()
    if start <= end:
        active = start <= cur < end
    else:
        # Über-Nacht-Pause
        active = cur >= start or cur < end
    if active:
        return True, f"Pause aktiv {start.strftime('%H:%M')}-{end.strftime('%H:%M')}"
    return False, ""


def is_one_time_test_enabled() -> bool:
    return ONE_TIME_TEST_FILE.exists()


def clear_one_time_test() -> bool:
    """
    Kann vom aufrufenden Script verwendet werden,
    wenn der einmalige Test vollständig durch ist.
    """
    try:
        if ONE_TIME_TEST_FILE.exists():
            ONE_TIME_TEST_FILE.unlink()
            return True
    except Exception:
        pass
    return False


def is_active(task: str, now: datetime | None = None) -> tuple[bool, str]:
    """
    Ist gegebene Task gerade erlaubt?
    Return (bool, grund)
    """
    now = now or _now()

    paused, reason = is_paused(now)
    if paused:
        return False, reason

    task = task.lower()

    # One-time-Test erlaubt scout/backstage einmalig außerhalb des Fensters
    if task in ("scout", "feed"):
        if is_one_time_test_enabled():
            return True, "ONE_TIME_TEST aktiv"

        if not is_in_scout_window(now):
            hour = now.strftime("%H:%M")
            return False, f"außerhalb Scout-Fenster ({hour})"
        return True, "Scout-Fenster aktiv"

    if task == "backstage":
        if is_one_time_test_enabled():
            return True, "ONE_TIME_TEST aktiv"

        if not is_in_backstage_window(now):
            hour = now.strftime("%H:%M")
            return False, f"außerhalb Backstage-Fenster ({hour}, Fenster: 07-12 / 14-16 / 18-00)"
        return True, "Backstage-Fenster aktiv"

    if task in ("ws", "share"):
        return True, f"{task} erlaubt"

    return False, f"unbekannter Task '{task}' — blockiert (fail-closed)"


if __name__ == "__main__":
    now = _now()
    print(f"Jetzt: {now.strftime('%Y-%m-%d %H:%M %A')}")
    print(f"Scout-Fenster: {SCOUT_WINDOWS}")
    print(f"Pause-File: {PAUSE_FILE} ({'da' if PAUSE_FILE.exists() else 'fehlt'})")
    print(f"One-Time-Test: {ONE_TIME_TEST_FILE} ({'aktiv' if ONE_TIME_TEST_FILE.exists() else 'inaktiv'})")

    p, r = is_paused(now)
    print(f"Pause-Status: {'AKTIV' if p else 'inaktiv'}{' ('+r+')' if r else ''}")

    for t in ("scout", "backstage", "ws", "share"):
        a, r = is_active(t, now)
        flag = "OK " if a else "BLOCK"
        print(f"  {t:<10} {flag}  {r}")