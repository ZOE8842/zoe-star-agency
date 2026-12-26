#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ENTWURF Euler-Zuteilung (BETRIEB-1936, 23.12.2026), Runde 3 (Vorstaende _r0/_r1/_r2). NICHT AKTIV.
Nur Standardbibliothek.

Der Raster ruft schreiben() nach einem gespeicherten Sync auf, aber nur wenn %LOCALAPPDATA%\\zoe_euler\\EULER_DIENST_AN.txt
genau "an" enthaelt (Haken im Raster). Geschrieben wird zuteilung.json im Euler-Kontrollordner, im Format von
euler_aufrufer.zuteilung_schreiben (v=1, erzeugt_ms, raeume; ASCII, sortierte Schluessel, atomar).

Auswahl (Codex R0 P2-2): aus allen Feed-Raeumen des Rasters werden ZUERST die schon versuchten (Versuchsbuch: ein
Versuch je Raum) und die fuer zoe_euler.Room unzulaessigen entfernt, DANN waehlt die Raster-Funktion select_candidates
(eigene Creator / Masterliste, frisch LIVE gesehen) hoechstens MAX_RAEUME. So verdraengt ein versuchter Raum keinen
unversuchten. Das Funktionsattribut select_candidates.beide_gruppen des Rasters bleibt unveraendert.
Leere Zuteilung (Pruefer R0 P2-3, P3-2): hat der Raster in diesem Lauf selbst verbunden (Altleser), oder ist das
Versuchsbuch unlesbar, wird eine LEERE Zuteilung geschrieben - nie zwei Leser je Raum, keine alte Zuteilung bleibt.
Kein Schreiben in einen Ordner mit Umleitung (Symlink/Junction, Pruefer R0 P3-3).

started_at: Der Feed hat keinen Sitzungsbeginn (Felder: channel, room_id, sec_uid, seen_at, username, zuschauer); im
Raster kommt er nur aus room_info des gesperrten Altlesers. Hier steht die frueheste gelesene Feed-Sichtung der room_id
(sonst status_at). Das ist NICHT der Sitzungsbeginn, sondern die Untergrenze fuer gezaehlte Ereignisse: der Adapter
zaehlt nur Ereignisse ab diesem Zeitpunkt (nie ein fremdes; wegfallen koennten nur nachgelieferte Ereignisse vor der
ersten Sichtung). HOST-1619: Nur ein eindeutiger Euler-Feed-Eintrag belegt den Host. Kein Netz, keine Werte im Log.
"""
from __future__ import annotations

import json
import os
import re
import stat
from datetime import datetime, timezone
from pathlib import Path

MAX_RAEUME = 2                    # ein Raum je Markt, nacheinander im selben Dienst
ROOM_RE = re.compile(r"[1-9][0-9]{0,31}", re.ASCII)                 # = zoe_euler.digits
CREATOR_RE = re.compile(r"[A-Za-z0-9_-]{20,128}", re.ASCII)         # = zoe_euler.uid (Room)
HANDLE_RE = re.compile(r"[a-z0-9_.]{1,64}", re.ASCII)               # = euler_aufrufer.HANDLE_RE
FRISCH_S = 300                    # Pruefer-2 R2 P3-1: nur Raeume mit letzter Sichtung <= 5 Min. (ein Feed-Takt)
HOST_ID_RE = re.compile(r"[1-9][0-9]{0,19}", re.ASCII)  # wie euler_aufrufer.host_aus_beleg


def norm_handle(raw) -> str:
    """Kopie von live_raster_sync.norm_handle (Abgleich mit 00, PAAR-0051): jeden Leerraum entfernen, klein schreiben,
    alle fuehrenden @ entfernen; kein Text -> "". Muss gleich bleiben (Test vergleicht mit der Raster-Basis)."""
    if not isinstance(raw, str):
        return ""
    return re.sub(r"\s+", "", raw).lower().lstrip("@")


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="milliseconds")


def _ohne_umleitung(p: Path) -> bool:
    """Ordner und ALLE bestehenden Eltern ohne Symlink/Junction (Codex R1 P3); der Ordner selbst muss existieren."""
    try:
        p = Path(os.path.abspath(p))
        for i, teil in enumerate([p, *p.parents]):
            st = os.lstat(teil)
            if stat.S_ISLNK(st.st_mode) or (getattr(st, "st_file_attributes", 0) & 0x400):
                return False
            if i == 0 and not stat.S_ISDIR(st.st_mode):
                return False
        return True
    except OSError:
        return False


def _versucht(kontroll: Path) -> set | None:
    """Schon versuchte room_id aus versuche.json ('MARKT:raum' -> raum, Pruefer-2 R2 P2: ein Raum ist ueber ALLE
    Maerkte genau einmal versucht); unlesbar/fehlend/Pruefung noetig -> None."""
    try:
        d = json.loads((kontroll / "versuche.json").read_text(encoding="utf-8"))
    except (OSError, ValueError, UnicodeError):
        return None
    if not isinstance(d, dict) or not isinstance(d.get("rooms"), list) or d.get("pruefung_noetig") is not False:
        return None
    return {x.split(":", 1)[1] for x in d["rooms"] if isinstance(x, str) and ":" in x}


def _host_beleg(z: dict, zeilen: list, *, in_master=False) -> dict | None:
    """Nur aus demselben Euler-Owner wie sec_uid und username. Keine Ableitung aus dem Geschenk.
    zeilen enthaelt nur die gewaehlte room_id mit gueltigen Zeiten. Die juengste Sichtung muss
    vollstaendig sein. Kein alter Host-Beleg bei einem Widerspruch innerhalb dieses Raums."""
    if not zeilen:
        return None
    letzte = max(x["_batch_at"] for x in zeilen)
    host = None
    for x in zeilen:
        if x["_batch_at"] != letzte:
            continue
        hid = x.get("host_id")
        # Der DE-Feed liefert auch franzoesische Hosts. Die Abfrageregion ist
        # kein Identitaetsmerkmal. Ausschliesslich der Raster darf diese Richtung
        # anhand der Masterliste bzw. der eigenen Teamliste zu FR zuordnen.
        aus_de = (z["market"] == "FR" and x.get("market") == "DE" and not x.get("_fr_suche")
                  and (in_master is True or z.get("eigen") is True))
        if (x.get("source") != "euler" or (x.get("market") != z["market"] and not aus_de)
                or not isinstance(x.get("room_id"), str) or x["room_id"].strip() != z["room_id"]
                or x.get("sec_uid") != z["creator_id"]
                or norm_handle(x.get("username")) != z["handle"]
                or not isinstance(hid, str) or not HOST_ID_RE.fullmatch(hid)):
            return None
        host = hid
    if any(x.get("sec_uid") not in (None, "", z["creator_id"])
           or (x.get("source") == "euler" and x.get("host_id") not in (None, "", host))
           for x in zeilen):
        return None
    return dict(market=z["market"], room_id=z["room_id"], creator_id=z["creator_id"],
                started_at=z["started_at"], host_id=host, host_sec_uid=z["creator_id"])


def _zeile(r: dict, rows, team_handles, jetzt: datetime) -> dict | None:
    try:
        market, room, creator, handle = r.get("market"), str(r.get("room_id") or ""), r.get("creator_id"), r.get("handle")
        if market not in ("DE", "FR") or not ROOM_RE.fullmatch(room):
            return None
        if not (isinstance(creator, str) and CREATOR_RE.fullmatch(creator)):
            return None
        if not (isinstance(handle, str) and HANDLE_RE.fullmatch(handle)):
            return None
        # SICHTUNG-0020/-0035 (Buero, 24.12.): eine Sichtung darf Frische und fruehesten Zeitpunkt nur liefern, wenn ihre
        # sec_uid exakt der (oben validierten) Creator-ID entspricht. Leere, verkuerzte oder falsch typisierte Werte
        # belegen nichts (scout_fetch schreibt bei fehlender ID ""). Nur bei ganz fehlendem Feld: Vergleich per room_id.
        def _zeit(x):
            s = x.get("_batch_at")
            return s if isinstance(s, datetime) and s.tzinfo is not None and s <= jetzt else None
        # Zeilen dieser room_id mit brauchbarer Zeit (Zukunft/ohne Zeitzone zaehlt wie bisher nicht, Mutation M24)
        alle = [x for x in rows or () if isinstance(x, dict) and str(x.get("room_id") or "").strip() == room]
        zeilen = [x for x in alle if _zeit(x) is not None]
        seen = [_zeit(x) for x in zeilen if "sec_uid" not in x or x["sec_uid"] == creator]
        status = datetime.fromisoformat(str(r.get("status_at")).replace("Z", "+00:00"))
        if status.tzinfo is None or status > jetzt:
            return None
        # R21 (Pruefer/Codex P2): der Raster uebernimmt status_at aus der neuesten Zeile, auch wenn deren sec_uid leer ist
        # (alte creator_id bleibt). Liegen fuer die room_id Feed-Zeilen mit brauchbarer Zeit vor, kommt die Frische
        # deshalb NUR aus den gefilterten Sichtungen; status_at ist nur Ersatz, wenn es keine solche Zeile gibt.
        hat_zeilen = bool(zeilen)
        if hat_zeilen and not seen:
            return None
        # PAAR-0051 (Buero, 24.12.): der Raster kann den Handle einer neueren Zeile ohne gueltige ID uebernehmen und die
        # alte ID behalten (gemischtes Paar). Verbunden wird per Handle. Deshalb muss der gewaehlte Handle zum JUENGSTEN
        # belegten Paar aus ID und Handle passen (Zeilen mit sec_uid == creator und vorhandenem username). Ein neuer Name
        # mit passender ID bleibt zulaessig; widersprechen sich Paare gleicher Zeit oder ist username kein Text: None.
        # Fehlt username ganz (aeltere Eingaben), gibt es keinen Paarvergleich.
        paare = [x for x in zeilen if x.get("sec_uid") == creator and "username" in x]
        if paare:
            letzter = max(_zeit(x) for x in paare)
            if any(norm_handle(x["username"]) != handle for x in paare if _zeit(x) == letzter):
                return None
        neueste = max(seen) if hat_zeilen else status
        if (jetzt - neueste).total_seconds() > FRISCH_S:
            return None                               # Sitzung womoeglich vorbei: nie fuer einen 4404-Halt zuteilen
        start = min(seen) if seen else status
        z = {"market": market, "room_id": room, "creator_id": creator, "handle": handle,
             "started_at": _iso(start), "eigen": handle in (team_handles or ())}
        # Auch eine noch nicht datierbare oder zukuenftige Sichtung kann dem Owner
        # widersprechen. Die Raumwahl bleibt erhalten, die Zuordnung dann offen.
        unklar = len(alle) != len(zeilen) or any(x.get("host_widerspruch") for x in alle)
        beleg = None if unklar else _host_beleg(z, zeilen, in_master=r.get("in_master"))
        if beleg is not None:
            z["host_beleg"] = beleg
        return z
    except (TypeError, ValueError, AttributeError):
        return None


def _schreiben(kontroll: Path, raeume: list, jetzt: datetime) -> bool:
    daten = {"v": 1, "erzeugt_ms": int(jetzt.timestamp() * 1000), "raeume": raeume}
    ziel = kontroll / "zuteilung.json"
    tmp = kontroll / f".zuteilung.{os.getpid()}.tmp"
    try:
        with open(tmp, "w", encoding="ascii") as fh:
            fh.write(json.dumps(daten, ensure_ascii=True, sort_keys=True))
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, ziel)
        return True
    except OSError:
        try:
            tmp.unlink()
        except OSError:
            pass
        return False


def schreiben(kontroll, rooms, team_handles, pending, now, runde, waehlen, rows, jetzt: datetime,
              verbunden: bool = False) -> int:
    """Zuteilung schreiben; Rueckgabe = Zahl der zugeteilten Raeume (0 = leere oder keine Zuteilung)."""
    kontroll = Path(kontroll)
    if not _ohne_umleitung(kontroll):
        return 0
    versucht = None if verbunden else _versucht(kontroll)
    if versucht is None:
        _schreiben(kontroll, [], jetzt)               # Altleser hat verbunden / Buch unlesbar: leer, nie zwei Leser
        return 0
    frei, zeilen = {}, {}
    for k, r in (rooms or {}).items():
        if not isinstance(r, dict):
            continue
        z = _zeile(r, rows, team_handles, jetzt)
        if z is None or z["room_id"] in versucht:
            continue
        frei[k] = r
        zeilen[(z["market"], z["room_id"])] = z
    hatte = hasattr(waehlen, "beide_gruppen")
    alt = getattr(waehlen, "beide_gruppen", None)
    try:
        # Bei --no-connect zaehlt der Raster seine eigene Rotation nicht hoch. Euler
        # wechselt deshalb pro 5-Minuten-Fenster sowohl Markt als auch Gruppe.
        # Je Markt haben belegte Hosts Vorrang. Ranking und Eignung bleiben beim Raster.
        takt = int(jetzt.timestamp()) // 300
        maerkte = ("DE", "FR") if takt % 2 == 0 else ("FR", "DE")
        auswahl, gewaehlt = [], set()
        for market in maerkte:
            gruppe = {k: r for k, r in frei.items() if r["market"] == market
                      and str(r["room_id"]) not in gewaehlt}
            belegt = {k: r for k, r in gruppe.items()
                      if "host_beleg" in zeilen[(market, str(r["room_id"]))]}
            # B3: Auch neue Feed-Raeume und Backstage-Vorschlaege einbeziehen.
            # Nur die lokale Auswahl ergaenzen, nie in_master oder Sichtbarkeit setzen.
            neue = [r for r in belegt.values()
                    if r.get("in_master") is False and r["handle"] not in (team_handles or ())
                    and r.get("source") == "scout_feed" and r.get("status") == "live"
                    and isinstance(r.get("labels"), list)
                    and ("neu" in r["labels"] or "backstage" in r["labels"])]
            def rang(r):
                n = r.get("viewers_now")
                return ((market, r["room_id"]) not in (pending or ()),
                        -(n if type(n) is int else 0), str(r["room_id"]))
            treffer = waehlen(belegt, team_handles, pending, now, 1, runde=takt) if belegt else []
            if neue and (not treffer or takt % 3 == 2):
                treffer = [min(neue, key=rang)]
            if not treffer and gruppe and len(belegt) < len(gruppe):
                treffer = waehlen(gruppe, team_handles, pending, now, 1, runde=takt)
            if treffer:
                auswahl.append(treffer[0])
                gewaehlt.add(str(treffer[0]["room_id"]))
    finally:
        if hatte:
            waehlen.beide_gruppen = alt
        elif hasattr(waehlen, "beide_gruppen"):
            delattr(waehlen, "beide_gruppen")
    raeume, gesehen = [], set()
    for r in auswahl or ():
        z = zeilen.get((r.get("market"), str(r.get("room_id") or ""))) if isinstance(r, dict) else None
        if z is None or z["room_id"] in gesehen:
            continue
        gesehen.add(z["room_id"])
        raeume.append(z)
        if len(raeume) >= MAX_RAEUME:
            break
    return len(raeume) if _schreiben(kontroll, raeume, jetzt) else 0
