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
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import euler_aufrufer as A
import zoe_euler as E

# out51 Punkt 5: nur der EXAKTE automatische Inhalt gilt als automatisch, alles andere ist eine Handsperre (bleibt)
AUTOMATISCH_GESPERRT = re.compile(r"Euler \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00: [A-Za-z0-9_.:-]{1,80}\n"
                                  r"Kein weiterer Euler-Versuch, bis ein Mensch entscheidet\.\n\Z")  # euler_sperren
AUTOMATISCH_HALT = re.compile(r"Euler-Aufrufer: [a-z0-9_]{1,60}\n?\Z")          # _halt_datei_anlegen
NUR_MELDEN = ("sende_gesperrt.txt", "versand_laeuft.txt", "watch_reparatur.txt")
LOCKS = ("instanz.lock", "versuche.json.lock")


def _inhalt(pfad: Path, n: int = 512) -> str:
    try:
        daten = pfad.read_bytes()
    except OSError:
        return ""
    return "" if len(daten) > n else daten.decode("utf-8", errors="replace").replace("\r\n", "\n")


def _kandidaten(kontroll: Path, halt_ordner: Path) -> tuple[list, list]:
    """(zu archivieren, nur melden) als Pfade. Von Hand angelegte Sperren gehoeren zu 'nur melden'."""
    archiv, melden = [], []
    for ordner in (kontroll, halt_ordner):
        g = ordner / "GESPERRT.txt"
        if g.is_file():
            (archiv if AUTOMATISCH_GESPERRT.match(_inhalt(g)) else melden).append(g)
        h = ordner / A.HALT_DATEI
        if h.is_file():
            (archiv if AUTOMATISCH_HALT.match(_inhalt(h)) else melden).append(h)
        v = ordner / A.VORBEHALT_DATEI
        if v.is_file():
            archiv.append(v)
    p = kontroll / "versuche.json.halt"       # wird unter der Buchsperre archiviert (_buch_zuruecksetzen)
    if p.is_file():
        archiv.append(p)
    for name in NUR_MELDEN:
        p = kontroll / name
        if p.exists():
            melden.append(p)
    return archiv, melden


def _buch_zuruecksetzen(kontroll: Path, ziel: Path, verschoben: list) -> str:
    """out51 Punkt 4: nur unter der eigenen Sperre des Versuchsbuchs (versuche.json.lock, exklusiv)."""
    buch = E.VersuchsBuch(kontroll / "versuche.json")

    def tun():
        try:
            alt = json.loads(buch.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return "versuchsbuch_unlesbar"
        if not (isinstance(alt, dict) and isinstance(alt.get("rooms"), list) and "pruefung_noetig" in alt):
            return "versuchsbuch_form"
        if buch.halt.is_file():
            name = f"{kontroll.name}__{buch.halt.name}"
            os.replace(buch.halt, ziel / name)            # archivieren, nie loeschen
            verschoben.append(name)
        if alt["pruefung_noetig"] is False:
            return "schon_frei"
        buch._schreiben(dict(alt, pruefung_noetig=False))
        kontrolle = json.loads(buch.path.read_text(encoding="utf-8"))
        if kontrolle.get("rooms") != alt["rooms"] or kontrolle.get("pruefung_noetig") is not False:
            return "versuchsbuch_abweichung"
        return "zurueckgesetzt"
    erg = buch._gesperrt(tun)
    return "buch_gesperrt" if erg is None else erg


def aufheben(kontroll, halt_ordner, *, ausfuehren: bool = False, jetzt=None) -> dict:
    """Ergebnis nur mit festen Kurzcodes und Dateinamen, nie Inhalten."""
    kontroll, halt_ordner = Path(kontroll), Path(halt_ordner)
    if "zoe_live_raster" in {kontroll.name, halt_ordner.name}:
        return {"ergebnis": "falscher_ordner"}            # der alte Leser wird nie beruehrt
    if not kontroll.is_dir():
        return {"ergebnis": "kontrollordner_fehlt"}
    jetzt = jetzt or datetime.now(timezone.utc)
    archiv, melden = _kandidaten(kontroll, halt_ordner)
    locks = sorted(n for n in LOCKS if os.path.lexists(kontroll / n))
    bericht = {"archivieren": sorted(f"{p.parent.name}/{p.name}" for p in archiv),
               "bleibt": sorted(f"{p.parent.name}/{p.name}" for p in melden), "locks": locks}
    if not ausfuehren:
        return {"ergebnis": "vorschau", **bericht}        # out51 Punkt 6: die Vorschau schreibt nichts
    if locks:
        # out51 Punkt 4: eine Sperrdatei des Adapters oder Buchs kann zu einem laufenden Prozess gehoeren. Sie wird
        # weder archiviert noch geloescht, und es wird nichts geaendert (ein Mensch prueft den Prozess).
        return {"ergebnis": "lock_vorhanden", **bericht}
    sperre = A.Laufsperre(kontroll)
    if not sperre.nehmen():
        return {"ergebnis": "lauf_aktiv"}                 # 1) nie waehrend eines Aufruferlaufs
    instanz = kontroll / "instanz.lock"
    try:
        fd = os.open(instanz, os.O_CREAT | os.O_EXCL | os.O_WRONLY)   # direkter Adapterlauf ausgeschlossen
    except OSError:
        sperre.freigeben()
        return {"ergebnis": "lauf_aktiv"}
    os.close(fd)
    try:
        # out57 Punkt 5: eindeutiger Archivordner (Zeit plus Zufall), nie einen vorhandenen wiederverwenden
        stempel = jetzt.strftime("%Y%m%d_%H%M%S") + "_" + os.urandom(4).hex()
        ziel = kontroll / "archiv_halt" / stempel
        ziel.mkdir(parents=True, exist_ok=False)
        verschoben = []
        # out56 Punkt 6: nach der Sperruebernahme jede Datei erneut lesen und einordnen; nur was JETZT noch exakt
        # automatisch ist, wird archiviert. Eine inzwischen gesetzte Handsperre bleibt liegen.
        archiv, melden = _kandidaten(kontroll, halt_ordner)
        bericht.update(archivieren=sorted(f"{p.parent.name}/{p.name}" for p in archiv),
                       bleibt=sorted(f"{p.parent.name}/{p.name}" for p in melden))
        for p in archiv:                                  # 2) archivieren, nie loeschen
            if p.name == "versuche.json.halt":
                continue                                  # unter der Buchsperre in Schritt 3
            name = f"{p.parent.name}__{p.name}"
            if os.path.lexists(ziel / name):
                bericht["bleibt"].append(f"{p.parent.name}/{p.name}")
                continue                                  # nie ein vorhandenes Archivstueck ueberschreiben
            os.replace(p, ziel / name)
            # out57 Punkt 4: erst verschieben, DANN den archivierten Inhalt pruefen (kein Zeitfenster mehr). Ist es
            # eine Handsperre, zurueck an den alten Ort, sofern dort inzwischen nichts liegt; sie bleibt wirksam.
            if p.name in ("GESPERRT.txt", A.HALT_DATEI) and not (
                    AUTOMATISCH_GESPERRT if p.name == "GESPERRT.txt" else AUTOMATISCH_HALT).match(_inhalt(ziel / name)):
                if not os.path.lexists(p):
                    os.replace(ziel / name, p)
                    bericht["bleibt"].append(f"{p.parent.name}/{p.name}")
                else:
                    bericht.setdefault("handsperre_im_archiv", []).append(name)   # neue Datei liegt dort schon
                continue
            verschoben.append(name)
        buch = _buch_zuruecksetzen(kontroll, ziel, verschoben)   # 3) unter Buchsperre, Raumliste bleibt
        rest_auto = E.sperrgrund(str(kontroll))
        ergebnis = {"ergebnis": "aufgehoben" if buch in ("zurueckgesetzt", "schon_frei") else buch,
                    "versuchsbuch": buch, "archiv": f"archiv_halt/{stempel}", **bericht,
                    "sperre_danach": rest_auto}
        with open(kontroll / "aufheben.jsonl", "a", encoding="utf-8") as f:   # 4) Protokoll
            f.write(json.dumps({"zeit": jetzt.isoformat(timespec="seconds"), **ergebnis}, ensure_ascii=True) + "\n")
        return ergebnis
    finally:
        try:
            os.unlink(instanz)                            # nur die eigene, eben angelegte Sperre
        except OSError:
            pass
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
