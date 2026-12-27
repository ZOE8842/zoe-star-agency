"""Nur lokale Prüffunktionen mit synthetischen Ergebnissen. Kein Dienststart."""
from __future__ import annotations

import ast
import hashlib
import json
import re
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path


# Ausschließlich die am 27.12. geprüften Quelldateien. Fremde Fassungen
# niemals ausführen. Nach Änderungen erst Funktionen und Aufruf neu prüfen.
KNOWN = {
    "de": "07cd5b38234fdf9fdf384b7de92d4abfaef77af76d0f32accea8694f6a10423c",
    "fr": "61af5841ca9c5aee52a4f2db0b990628d65a53bf64ff767cb10aacbf5ffd5d47",
}
FUNCTIONS = {"norm_handle", "iso_z", "parse_zeit", "letzte_pruefungen", "auswahl", "alter_grenze"}
CONSTANTS = {"FRISCHE_MIN", "MAX_ALTER_ANFRAGE_MIN", "HANDLE_RE", "ROOM_RE", "CREATOR_ID_RE"}


def logic(directory, market):
    source = (directory / f"einladbar_pruefdienst_{market}.py").read_bytes()
    if hashlib.sha256(source).hexdigest() != KNOWN[market]:
        raise ValueError("Ungeprüfte Prüfdienstfassung. Vor Ausführung Abgleich erneuern.")
    tree = ast.parse(source)
    parts = []
    constants = CONSTANTS | ({'MARKT'} if market == 'fr' else set())
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name in FUNCTIONS:
            parts.append(node)
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and getattr(node.targets[0], "id", None) in constants:
            parts.append(node)
    if len(parts) != len(FUNCTIONS) + len(constants):
        raise ValueError("Auswahlfunktionen unvollständig")
    # Kein Import des Dienstes, kein Dateizugriff seiner Funktionen. Die
    # Ergebnisdateien werden komplett im Speicher nachgebildet.
    env = dict(re=re, json=json, datetime=datetime, timedelta=timedelta, timezone=timezone)
    exec(compile(ast.Module(parts, type_ignores=[]), "<auswahl>", "exec"), env)
    return env


class File:
    def __init__(self, rows):
        self.rows = rows

    def read_text(self, encoding):
        return "\n".join(json.dumps(row) for row in self.rows)


class History:
    def __init__(self, now, rows):
        self.now, self.rows = now, rows

    def ergebnis_datei(self, at):
        day = (self.now.date() - at.date()).days
        return File(self.rows[day])


def verify(market, env):
    check = unittest.TestCase()
    now = datetime(2026, 12, 27, 0, 10, tzinfo=timezone.utc)
    def row(handle, ago):
        return dict(handle=handle, checked_at=(now - ago).isoformat())

    for delta in [-1, 0, 1]:
        age = timedelta(minutes=30, milliseconds=delta)
        history = History(now, [
            [row("KONTROLLE", timedelta(minutes=2)), row("kontrolle", timedelta(minutes=7))],
            [row(" Beispiel ", age), row("beispiel", timedelta(minutes=50)),
             row("kontrolle", timedelta(minutes=45)), row("andere", timedelta(minutes=60))],
        ])
        last = env["letzte_pruefungen"](history, now)
        check.assertEqual(last, {"beispiel": now - age, "kontrolle": now - timedelta(minutes=2),
                                 "andere": now - timedelta(minutes=60)})
        pending = [dict(handle=h, market=market.upper(), requested_at=now.isoformat(),
                        room_id=str(1100 + i), sec_uid=f"test{i}")
                   for i, h in enumerate(["@BEISPIEL", "kontrolle", "andere", "neu"])]
        for requested in [None, 0, 30, 31]:
            kwargs = {} if requested is None else {"frische_min": requested}
            selected, stats = env["auswahl"](pending, now, last, **kwargs)
            expected = {"andere", "neu"}
            if delta >= 0 and requested != 31:
                expected.add("beispiel")
            check.assertEqual({item["handle"] for item in selected}, expected)
            check.assertEqual(stats["frisch_geprueft"], 4 - len(expected))


if __name__ == "__main__":
    verify(sys.argv[2], logic(Path(sys.argv[1]), sys.argv[2]))
