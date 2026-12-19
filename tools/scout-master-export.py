# ZOE Scout 1.1 · Masterliste NUR LESEN und als kleine JSON-Datei fuer den lokalen
# Snapshot-Builder (tools/scout-snapshot-local.mjs) ablegen.
#
# Aufruf (Windows, isoliert):
#   python -I -B tools/scout-master-export.py <Ausgabe.json>
#
# Regeln:
#   * openpyxl read_only, data_only. Die Arbeitsmappe wird NIE gespeichert.
#   * Ausgabe nur direkt in C:\Projects\_zoe_scout_local (ausserhalb von Google Drive
#     und Repo), weil sie echte Handles enthaelt. Pruefung ueber aufgeloeste Pfade.
#   * Exportiert werden nur die Spalten, die der Abgleich braucht.
#   * Kopfzeilen tragen teils ein Suffix ("Name\n(123)" oder "Name (123)"),
#     deshalb wird nur der Name vor dem Suffix verglichen.

import json
import os
import re
import sys
from datetime import datetime, timezone

import openpyxl

MASTER = r"G:\Meine Ablage\TikTok Agency\Master Scout.xlsx"
SHEET = "Feed_WS_Daten"
NEEDED = ["Username", "Sprache", "Scoring_Active", "Outreach_Status"]
# einziger erlaubter Ausgabeordner (lokal, ausserhalb von Drive und Repo)
ALLOWED_DIR = r"C:\Projects\_zoe_scout_local"


def header_name(h):
    # "Username\n(113343)" → "Username"; "Username (12)" → "Username"
    if h is None:
        return None
    name = str(h).split("\n")[0].strip()
    return re.sub(r"\s*\(\d+\)$", "", name)


def as_bool(v):
    # Excel liefert True/False; Text-Varianten nur bei eindeutigem Wert
    if v is True or v is False:
        return v
    if isinstance(v, str) and v.strip().lower() in ("true", "wahr", "1", "ja", "yes"):
        return True
    return False


def as_text(v):
    if v is None:
        return ""
    return str(v).strip()


def main():
    if len(sys.argv) != 2:
        print("Aufruf: python -I -B tools/scout-master-export.py <Ausgabe.json>")
        return 2
    # Schutz (Codex-Befund 19.12.): Ausgabe NUR direkt in den lokalen Arbeitsordner,
    # Pruefung ueber aufgeloeste Pfade (Junctions, \\?\-Praefix, andere Drive-Laufwerke)
    out = os.path.realpath(sys.argv[1])
    allowed = os.path.realpath(ALLOWED_DIR)
    if os.path.normcase(os.path.dirname(out)) != os.path.normcase(allowed) or not out.lower().endswith(".json"):
        print("Ausgabe nur als .json direkt in", ALLOWED_DIR)
        return 2

    wb = openpyxl.load_workbook(MASTER, read_only=True, data_only=True)
    try:
        ws = wb[SHEET]
        rows = ws.iter_rows(values_only=True)
        names = [header_name(h) for h in next(rows)]
        missing = [n for n in NEEDED if n not in names]
        if missing:
            print("Spalten fehlen:", ", ".join(missing))
            return 3
        ix = [names.index(n) for n in NEEDED]
        data = []
        for row in rows:
            if row is None or all(v is None for v in row):
                continue
            get = lambda i: row[i] if i < len(row) else None
            data.append([as_text(get(ix[0])), as_text(get(ix[1])).lower(), as_bool(get(ix[2])), as_text(get(ix[3]))])
    finally:
        wb.close()  # nur schliessen, nie speichern

    payload = {
        "source": "Master Scout.xlsx",
        "sheet": SHEET,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "master_mtime": datetime.fromtimestamp(os.path.getmtime(MASTER), timezone.utc).isoformat(),
        "columns": ["username", "sprache", "scoring_active", "outreach_status"],
        "rows": data,
    }
    tmp = out + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)
    os.replace(tmp, out)
    print("Zeilen:", len(data))
    return 0


if __name__ == "__main__":
    sys.exit(main())
