# ZOE Scout 1.1 · Masterliste NUR LESEN und als kleine JSON-Datei fuer den lokalen
# Snapshot-Builder (tools/scout-snapshot-local.mjs) ablegen.
#
# Aufruf (Windows, isoliert):
#   python -I -B tools/scout-master-export.py <Ausgabe.json> [<Kopie Master.xlsx>]
#   Ohne zweites Argument wird das Original gelesen (nur lesen). Mit zweitem Argument
#   eine lokale Kopie (z. B. C:\Projects\_zoe_bsmaster12\snap\master_snapshot_2045.xlsx).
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
# Backstage_Status/Creator_Type fuer die Einladbarkeit je Creator (Regel Nesip 19.12.),
# angehaengt als Spalte 5/6, damit aeltere Leser unveraendert funktionieren.
# First_Seen (Spalte 7) = Import in die Masterliste; eine datierte Ablehnung zaehlt nur
# als "nicht frei", wenn sie juenger ist (Entscheidung Nesip 19.12.)
NEEDED = ["Username", "Sprache", "Scoring_Active", "Outreach_Status", "Backstage_Status", "Creator_Type", "First_Seen"]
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


def as_time(v):
    # Excel-Zeit (Ortszeit Berlin, ohne Zone) als ISO-Text ohne Zone; sonst leer
    if isinstance(v, datetime):
        return v.replace(tzinfo=None).isoformat()
    return ""


def main():
    if len(sys.argv) not in (2, 3):
        print("Aufruf: python -I -B tools/scout-master-export.py <Ausgabe.json> [<Master.xlsx>]")
        return 2
    master = sys.argv[2] if len(sys.argv) == 3 else MASTER
    if not master.lower().endswith(".xlsx") or not os.path.isfile(master):
        print("Masterliste nicht gefunden (nur .xlsx)")
        return 2
    # Schutz (Codex-Befund 19.12.): Ausgabe NUR direkt in den lokalen Arbeitsordner,
    # Pruefung ueber aufgeloeste Pfade (Junctions, \\?\-Praefix, andere Drive-Laufwerke)
    out = os.path.realpath(sys.argv[1])
    allowed = os.path.realpath(ALLOWED_DIR)
    if os.path.normcase(os.path.dirname(out)) != os.path.normcase(allowed) or not out.lower().endswith(".json"):
        print("Ausgabe nur als .json direkt in", ALLOWED_DIR)
        return 2

    wb = openpyxl.load_workbook(master, read_only=True, data_only=True)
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
            data.append([as_text(get(ix[0])), as_text(get(ix[1])).lower(), as_bool(get(ix[2])), as_text(get(ix[3])),
                         as_bool(get(ix[4])), as_text(get(ix[5])), as_time(get(ix[6]))])
    finally:
        wb.close()  # nur schliessen, nie speichern

    payload = {
        "source": os.path.basename(master),
        "sheet": SHEET,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "master_mtime": datetime.fromtimestamp(os.path.getmtime(master), timezone.utc).isoformat(),
        "columns": ["username", "sprache", "scoring_active", "outreach_status", "backstage_status", "creator_type", "first_seen"],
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
