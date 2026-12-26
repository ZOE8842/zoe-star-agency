# -*- coding: utf-8 -*-
"""Aufhebe-Werkzeug fuer den automatischen Euler-Halt (AUFHEBEN-0510, Auftrag ueber 00/Oberchat, Agent 04).

Ersetzt den Handtext AUFHEBEN in euler_aufrufer.py fuer den automatischen Halt. Fester Ablauf:
  1. Nur, wenn kein Lauf aktiv ist: die Laufsperre aufrufer.lock des Aufrufers muss frei zu nehmen sein; sonst Ende
     ohne jede Aenderung (lauf_aktiv).
  2. Automatische Halt-Dateien werden ARCHIVIERT, nie geloescht, und zwar an beiden Halt-Orten
     (%LOCALAPPDATA%\\zoe_euler und %LOCALAPPDATA%\\zoe_euler_halt):
       GESPERRT.txt (nur die automatische mit Kopf "Euler <Zeit>: ..."), versuche.json.halt,
       EULER_AUFRUFER_HALT (nur automatisch, Text "Euler-Aufrufer: ..."), EULER_LAUF_VORBEHALT,
       liegengebliebene instanz.lock und versuche.json.lock.
  3. pruefung_noetig in versuche.json auf false; die Raumliste bleibt unveraendert (nach dem Schreiben geprueft).
  4. Ergebnis als Zeile in <kontroll>\\aufheben.jsonl (Zeit, archivierte Dateinamen, Ergebnis; keine Inhalte).
Bleibt unangetastet und wird nur gemeldet: eine von Hand angelegte GESPERRT.txt bzw. EULER_AUFRUFER_HALT (Sperre
eines Menschen, Regel Nesip 26.12.: Sperren nur auf seine Anweisung), sende_gesperrt.txt (nach 401/403/429),
versand_laeuft.txt (ungeklaerter Versand) und watch_reparatur.txt. Der alte Leser (zoe_live_raster) wird nie
beruehrt. Kein Netz, kein Raumstart. Standard: nur Vorschau; aendern nur mit --ausfuehren.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import euler_aufrufer as A
import zoe_euler as E

AUTOMATISCH_GESPERRT = "Euler "               # Kopf von zoe_euler.euler_sperren
AUTOMATISCH_HALT = "Euler-Aufrufer: "         # Kopf von euler_aufrufer._halt_datei_anlegen
NUR_MELDEN = ("sende_gesperrt.txt", "versand_laeuft.txt", "watch_reparatur.txt")


def _anfang(pfad: Path, n: int = 64) -> str:
    try:
        return pfad.read_bytes()[:n].decode("utf-8", errors="replace")
    except OSError:
        return ""


def _kandidaten(kontroll: Path, halt_ordner: Path) -> tuple[list, list]:
    """(zu archivieren, nur melden) als Pfade. Von Hand angelegte Sperren gehoeren zu 'nur melden'."""
    archiv, melden = [], []
    for ordner in (kontroll, halt_ordner):
        g = ordner / "GESPERRT.txt"
        if g.is_file():
            (archiv if _anfang(g).startswith(AUTOMATISCH_GESPERRT) else melden).append(g)
        h = ordner / A.HALT_DATEI
        if h.is_file():
            (archiv if _anfang(h).startswith(AUTOMATISCH_HALT) else melden).append(h)
        v = ordner / A.VORBEHALT_DATEI
        if v.is_file():
            archiv.append(v)
    for name in ("versuche.json.halt", "instanz.lock", "versuche.json.lock"):
        p = kontroll / name
        if p.is_file():
            archiv.append(p)
    for name in NUR_MELDEN:
        p = kontroll / name
        if p.exists():
            melden.append(p)
    return archiv, melden


def _buch_zuruecksetzen(kontroll: Path) -> str:
    pfad = kontroll / "versuche.json"
    try:
        alt = json.loads(pfad.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return "versuchsbuch_unlesbar"
    if not (isinstance(alt, dict) and isinstance(alt.get("rooms"), list) and "pruefung_noetig" in alt):
        return "versuchsbuch_form"
    if alt["pruefung_noetig"] is False:
        return "schon_frei"
    neu = dict(alt, pruefung_noetig=False)
    tmp = pfad.with_name(pfad.name + ".aufheben.tmp")
    tmp.write_text(json.dumps(neu), encoding="utf-8")
    os.replace(tmp, pfad)
    kontrolle = json.loads(pfad.read_text(encoding="utf-8"))
    if kontrolle.get("rooms") != alt["rooms"] or kontrolle.get("pruefung_noetig") is not False:
        return "versuchsbuch_abweichung"
    return "zurueckgesetzt"


def aufheben(kontroll, halt_ordner, *, ausfuehren: bool = False, jetzt=None) -> dict:
    """Ergebnis nur mit festen Kurzcodes und Dateinamen, nie Inhalten."""
    kontroll, halt_ordner = Path(kontroll), Path(halt_ordner)
    if "zoe_live_raster" in {kontroll.name, halt_ordner.name}:
        return {"ergebnis": "falscher_ordner"}            # der alte Leser wird nie beruehrt
    if not kontroll.is_dir():
        return {"ergebnis": "kontrollordner_fehlt"}
    jetzt = jetzt or datetime.now(timezone.utc)
    sperre = A.Laufsperre(kontroll)
    if not sperre.nehmen():
        return {"ergebnis": "lauf_aktiv"}                 # 1) nie waehrend eines Laufs
    try:
        archiv, melden = _kandidaten(kontroll, halt_ordner)
        bericht = {"archivieren": sorted(f"{p.parent.name}/{p.name}" for p in archiv),
                   "bleibt": sorted(f"{p.parent.name}/{p.name}" for p in melden)}
        if not ausfuehren:
            return {"ergebnis": "vorschau", **bericht}
        stempel = jetzt.strftime("%Y%m%d_%H%M%S")
        ziel = kontroll / "archiv_halt" / stempel
        ziel.mkdir(parents=True, exist_ok=False)
        verschoben = []
        for p in archiv:                                  # 2) archivieren, nie loeschen
            name = f"{p.parent.name}__{p.name}"
            os.replace(p, ziel / name)
            verschoben.append(name)
        buch = _buch_zuruecksetzen(kontroll)              # 3) pruefung_noetig, Raumliste bleibt
        rest_auto = E.sperrgrund(str(kontroll))
        ergebnis = {"ergebnis": "aufgehoben" if buch in ("zurueckgesetzt", "schon_frei") else buch,
                    "versuchsbuch": buch, "archiv": f"archiv_halt/{stempel}", **bericht,
                    "sperre_danach": rest_auto}
        with open(kontroll / "aufheben.jsonl", "a", encoding="utf-8") as f:   # 4) Protokoll
            f.write(json.dumps({"zeit": jetzt.isoformat(timespec="seconds"), **ergebnis}, ensure_ascii=True) + "\n")
        return ergebnis
    finally:
        sperre.freigeben()


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Automatischen Euler-Halt aufheben (Standard: nur Vorschau)")
    ap.add_argument("--ausfuehren", action="store_true", help="archivieren und zuruecksetzen")
    a = ap.parse_args(argv)
    basis = os.environ.get("LOCALAPPDATA")
    if not basis:
        print(json.dumps({"ergebnis": "konfig_fehler"}))
        return 2
    erg = aufheben(Path(basis) / "zoe_euler", Path(basis) / "zoe_euler_halt", ausfuehren=a.ausfuehren)
    print(json.dumps(erg, ensure_ascii=True))
    return 0 if erg["ergebnis"] in ("vorschau", "aufgehoben") else 3


if __name__ == "__main__":
    sys.exit(main())
