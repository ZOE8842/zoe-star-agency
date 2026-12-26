#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ENTWURF Euler-Feed (NUR EULER, 26.12.2026, Auftrag 02 über 00). NICHT AKTIV, kein Aufgabeneintrag.
Nur Standardbibliothek (Python 3.9+, zoneinfo wie live_raster_sync.py).

Ersetzt den direkten TikTok-Abruf webcast.tiktok.com/webcast/feed/ (scout_fetch.py) für die Feed-Mitschrift durch
GET https://api.eulerstream.com/tiktok/live/feed?region=<R> mit Kopf x-api-key (im Business-Tarif enthalten).
Kein Rückfall auf TikTok, keine TikTok-Konten, kein Blättern (die Route kennt kein max_time und kein channel_id).

Ablauf je Markt: mehrere Stichproben (je ein Abruf), Hülle auspacken, Räume nach room_id entdoppeln, je Raum eine
Zeile an die Tagesdatei des Rasters anhängen:
  DE  <ordner>/feed_live_seen_JJJJ-MM-TT.jsonl      FR  <ordner>/feed_live_seen_fr_JJJJ-MM-TT.jsonl   (Berliner Tag)
Eine Zeile = ein JSON-Objekt, UTF-8, mit "\n" abgeschlossen, in EINEM Schreibaufruf (Anhängen). Der Raster liest
read_feed: unvollständige letzte Zeile wird ignoriert, alle Felder werden unverändert übernommen.

Felder je Zeile (HOST-1619, euler_zuteilung._host_beleg prüft sie):
  source="euler", market "DE"/"FR", room_id als Text, sec_uid und username DESSELBEN owner, seen_at (Berliner
  Ortszeit ohne Zone, Sekunden, wie scout_fetch), seen_at_utc (ISO mit Z, hat beim Raster Vorrang),
  zuschauer (falls ganzzahlig vorhanden), host_id nur bei eindeutigem, verlustfreiem Dezimaltext.
room_id und host_id: nur aus gültigem id_str (room.id_str bzw. owner.id_str). Das numerische id ist im Euler-Feed schon
  als JavaScript-Zahl gerundet (Befund Bauleitung 26.12. 01:40: room.id 40/40, owner.id 39/40 ungleich id_str) und dient
  nur der Gegenprobe: gleich, oder bei id_str > 2**53 exakt int(Decimal(repr(float(id_str)))). Sonst Widerspruch.
  Raum mit Widerspruch: keine Zeile. Host mit Widerspruch, oder dieselbe room_id sieht im selben Lauf einen anderen
  owner: host_id weglassen und "host_widerspruch": true setzen (wird heute nicht gelesen). Nie eine ID erfinden,
  nie einer großen Zahl ohne id_str vertrauen.
Transport: http.client.HTTPSConnection wie tools/zoe_euler.py, Kopf nur X-Api-Key (über urllib kam live 403, siehe
  abrufen). Weiterleitungen werden nie verfolgt (der Schlüssel bliebe sonst im Kopf), keine Proxy-Variablen.

Abbruch: HTTP 401/403/429 beendet den GANZEN Lauf sofort (keine weiteren Abrufe, auch nicht für den anderen Markt).
Andere Fehler beenden die Stichproben dieses Markts; Gesehenes wird geschrieben. Der Schlüssel erscheint nie in
Ausgaben, Fehlertexten oder Dateien.

Belegt durch echte Abrufe der Bauleitung (26.12. 01:40, je zwei GET für region=DE und FR, je 20 Räume): HTTP und
code 200, response.data.status_code 0, owner.display_id, owner.sec_uid, owner.id_str und user_count vorhanden.
Der innere status_code 200 aus dem Doku-Beispiel wird weiter angenommen.
OFFEN: Form der Einträge in data[] im Einzelnen (hier {"data": raum} oder direkt raum), Abdeckung je Abruf,
sinnvolle Stichprobenzahl.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import stat
import sys
import time
import urllib.parse
from datetime import datetime, timezone
from http.client import HTTPException, HTTPSConnection
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

HOST = "api.eulerstream.com"
FEED_PFAD = "/tiktok/live/feed"
FEED_URL = "https://" + HOST + FEED_PFAD
MAX_ANTWORT = 8 * 1024 * 1024                        # Obergrenze je Antwort (Bytes)
SCHLUESSEL_ENV = "EULERSTREAM_API_KEY"               # wie euler_dienst.py und der Raster
FEED_DIR = Path(r"G:\Meine Ablage\TikTok Agency\04_Assets\feed_live_seen")   # nur im Betrieb (main)
DATEI = {"DE": "feed_live_seen_{:%Y-%m-%d}.jsonl", "FR": "feed_live_seen_fr_{:%Y-%m-%d}.jsonl"}
# Belegt durch echte Abrufe der Bauleitung am 26.12. (region=DE und region=FR liefern je 20 Räume)
REGION = {"DE": "DE", "FR": "FR"}
STICHPROBEN = 3
PAUSE_S = 1.0
TIMEOUT_S = 15
ABBRUCH_HTTP = (401, 403, 429)
BERLIN = ZoneInfo("Europe/Berlin")
DEZIMAL_RE = re.compile(r"[1-9][0-9]{0,19}", re.ASCII)      # = euler_zuteilung.HOST_ID_RE
RAUM_RE = re.compile(r"[1-9][0-9]{0,31}", re.ASCII)         # = euler_zuteilung.ROOM_RE


class Abbruch(Exception):
    """401/403/429: Lauf beenden. Trägt nur den Statuscode, nie Anfrage oder Kopf."""

    def __init__(self, status: int):
        super().__init__(f"HTTP {status}")
        self.status = status


class FeedFehler(Exception):
    """Abruf oder Antwort unbrauchbar (Netz, Format, Hülle). Text ohne Schlüssel."""


def pfad(region: str) -> str:
    return FEED_PFAD + "?" + urllib.parse.urlencode({"region": region})


def abrufen(region: str, schluessel: str, verbindung=HTTPSConnection, timeout: float = TIMEOUT_S) -> dict:
    """Ein Abruf. Rückgabe: geparste Antwort. 401/403/429 -> Abbruch, alles andere Unbrauchbare -> FeedFehler.
    Transport wie tools/zoe_euler.py (http.client.HTTPSConnection, Kopf nur X-Api-Key, kein eigener User-Agent).
    Grund (Live-Befund Bauleitung 26.12.): über urllib kam HTTP 403, über HTTPSConnection mit demselben Konto 200;
    urllib sendet zusätzlich "User-Agent: Python-urllib/…" und "Connection: close". http.client folgt keinen
    Weiterleitungen und liest keine Proxy-Variablen: Eine 3xx-Antwort endet als FeedFehler, der Schlüssel geht nie an
    ein anderes Ziel."""
    if not isinstance(schluessel, str) or not schluessel:
        raise FeedFehler("kein Schlüssel")
    conn = None
    try:
        conn = verbindung(HOST, timeout=timeout)
        conn.request("GET", pfad(region), headers={"X-Api-Key": schluessel})
        antwort = conn.getresponse()
        status = antwort.status
        # Codex R1 P2: Sperrstatus sofort auswerten, VOR dem Lesen des Inhalts. Scheitert das Lesen nach einem 403,
        # bliebe es sonst ein FeedFehler und der andere Markt würde noch abgerufen. finally schließt trotzdem.
        if status in ABBRUCH_HTTP:
            raise Abbruch(status)
        roh = antwort.read(MAX_ANTWORT + 1)
    except (HTTPException, OSError, ValueError) as e:
        raise FeedFehler(type(e).__name__) from None          # kein Text mit Anfrage oder Kopf
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
    if status != 200:
        raise FeedFehler(f"HTTP {status}")
    if len(roh) > MAX_ANTWORT:
        raise FeedFehler("Antwort zu groß")
    try:
        return json.loads(roh.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise FeedFehler("keine JSON-Antwort") from None


def auspacken(antwort) -> list:
    """Hülle {"code":200,"response":{"data":{"status_code":200,"extra":{},"data":[...]}}} -> Liste der Räume.
    Jede Abweichung -> FeedFehler (nie still eine leere Liste als Erfolg)."""
    # Sperrmeldung in der Hülle (HTTP 200, aber code 401/403/429): wie der Statuscode sofort stoppen
    if isinstance(antwort, dict) and antwort.get("code") in ABBRUCH_HTTP and not isinstance(antwort.get("code"), bool):
        raise Abbruch(antwort["code"])
    if not isinstance(antwort, dict) or antwort.get("code") != 200:
        raise FeedFehler("Hülle: code")
    innen = antwort.get("response")
    innen = innen.get("data") if isinstance(innen, dict) else None
    if not isinstance(innen, dict):
        raise FeedFehler("Hülle: response.data")
    # Codex R1 P2: Sperrcode auch im inneren status_code beendet den ganzen Lauf
    innen_code = innen.get("status_code")
    if innen_code in ABBRUCH_HTTP and not isinstance(innen_code, bool):
        raise Abbruch(innen_code)
    # Belegt 0 (echte Abrufe 26.12.), Doku-Beispiel 200. Beide gelten als Erfolg, jeder andere Wert nicht.
    if innen.get("status_code") not in (0, 200) or isinstance(innen.get("status_code"), bool):
        raise FeedFehler("Hülle: status_code")
    liste = innen.get("data")
    if not isinstance(liste, list):
        raise FeedFehler("Hülle: data")
    raeume = []
    for eintrag in liste:
        raum = eintrag.get("data") if isinstance(eintrag, dict) and isinstance(eintrag.get("data"), dict) else eintrag
        if isinstance(raum, dict):
            raeume.append(raum)
    return raeume


GRENZE_EXAKT = 2 ** 53          # bis hier stellt eine JavaScript-Zahl jede ganze Zahl exakt dar


def _gerundet(text: str) -> int:
    """Projektion wie beim Lieferanten (Befund Bauleitung 26.12. 01:40, 40/40 je Feld): der Dezimaltext als
    JavaScript-Zahl (IEEE-754 double) gerundet und wieder als ganze Zahl geschrieben."""
    return int(Decimal(repr(float(text))))


def _dezimal(id_str, id_zahl) -> tuple[str | None, bool]:
    """(Dezimaltext oder None, Widerspruch) für Raum- und Host-ID.
    Quelle ist NUR ein gültiger id_str (Dezimaltext ohne führende Null, ASCII, höchstens 20 Stellen). Das numerische
    id ist im Euler-Feed bereits als JavaScript-Zahl gerundet (Befund: room.id 40/40, owner.id 39/40 ungleich id_str)
    und dient nur der Gegenprobe:
      - fehlt id (None oder Feld fehlt): id_str gilt;
      - id ist eine ganze Zahl (kein bool) und gleich int(id_str): gilt;
      - id_str > 2**53 und id == int(Decimal(repr(float(id_str)))): belegte Rundung, gilt;
      - id als Text: nur bei exakter Gleichheit;
      - alles andere (andere Zahl, Gleitkommazahl, bool): echter Widerspruch -> keine ID.
    Ohne gültigen id_str wird nie eine ID gebildet, auch nicht aus einer großen Zahl in id."""
    if not (isinstance(id_str, str) and DEZIMAL_RE.fullmatch(id_str)):
        # Kein gültiger Dezimaltext: nichts ableiten. Ein vorhandener, aber unbrauchbarer id_str ist ein Widerspruch.
        return None, id_str not in (None, "")
    if id_zahl is None:
        return id_str, False
    if isinstance(id_zahl, bool) or isinstance(id_zahl, float):
        return None, True
    if isinstance(id_zahl, int):
        exakt = int(id_str)
        if id_zahl == exakt or (exakt > GRENZE_EXAKT and id_zahl == _gerundet(id_str)):
            return id_str, False
        return None, True
    if isinstance(id_zahl, str):
        return (id_str, False) if id_zahl == id_str else (None, True)
    return None, True


def _raum_id(raum: dict) -> str | None:
    rid, _ = _dezimal(raum.get("id_str"), raum.get("id"))
    return rid if rid and RAUM_RE.fullmatch(rid) else None


def zeile(raum: dict, market: str, jetzt: datetime) -> dict | None:
    """Eine Feed-Zeile aus einem Raum oder None (ohne room_id, sec_uid oder username keine Zeile, wie scout_fetch).
    jetzt: Zeitpunkt des Laufs mit Zeitzone."""
    if market not in DATEI or jetzt.tzinfo is None or not isinstance(raum, dict):
        return None
    rid = _raum_id(raum)
    o = raum.get("owner")
    if rid is None or not isinstance(o, dict):
        return None
    sec = o.get("sec_uid")
    name = o.get("display_id")
    if not isinstance(sec, str) or not sec.strip() or not isinstance(name, str) or not name.strip():
        return None
    host, widerspruch = _dezimal(o.get("id_str"), o.get("id"))
    utc = jetzt.astimezone(timezone.utc)
    z = {
        "source": "euler",
        "market": market,
        "room_id": rid,
        "sec_uid": sec.strip(),
        "username": name.strip().lower(),           # wie scout_fetch (klein, ohne Rand)
        "seen_at": utc.astimezone(BERLIN).replace(tzinfo=None).isoformat(timespec="seconds"),
        "seen_at_utc": utc.isoformat(timespec="seconds").replace("+00:00", "Z"),
    }
    zuschauer = raum.get("user_count")
    if isinstance(zuschauer, int) and not isinstance(zuschauer, bool) and zuschauer >= 0:
        z["zuschauer"] = zuschauer
    if host is not None:
        z["host_id"] = host
    if widerspruch:
        z["host_widerspruch"] = True
    return z


def entdoppeln(zeilen: list) -> list:
    """Je room_id eine Zeile (erste Sichtung). Sieht dieselbe room_id einen anderen owner (sec_uid, username oder
    host_id), wird host_id entfernt und host_widerspruch gesetzt: kein Host-Beleg aus widersprüchlichen Daten."""
    erste: dict[str, dict] = {}
    for z in zeilen:
        if not isinstance(z, dict):
            continue
        alt = erste.get(z["room_id"])
        if alt is None:
            erste[z["room_id"]] = dict(z)
            continue
        if (alt["sec_uid"], alt["username"], alt.get("host_id")) != (z["sec_uid"], z["username"], z.get("host_id")) \
                or z.get("host_widerspruch"):
            alt.pop("host_id", None)
            alt["host_widerspruch"] = True
    return list(erste.values())


def _umgeleitet(st) -> bool:
    return stat.S_ISLNK(st.st_mode) or bool(getattr(st, "st_file_attributes", 0) & 0x400)


def _ohne_umleitung(ordner: Path) -> bool:
    """Ordner und ALLE bestehenden Eltern ohne Symlink/Junction, der Ordner selbst existiert und ist ein Ordner
    (wie euler_zuteilung._ohne_umleitung; Prüfer R1 P3-4)."""
    try:
        p = Path(os.path.abspath(ordner))
        for i, teil in enumerate([p, *p.parents]):
            st = os.lstat(teil)
            if _umgeleitet(st) or (i == 0 and not stat.S_ISDIR(st.st_mode)):
                return False
        return True
    except OSError:
        return False


def _als_zeile(z: dict) -> bytes | None:
    """Eine JSON-Zeile in UTF-8 oder None (z. B. einzelnes Surrogat-Zeichen im Namen: Zeile auslassen)."""
    try:
        return (json.dumps(z, ensure_ascii=False) + "\n").encode("utf-8")     # wie scout_fetch
    except (UnicodeError, TypeError, ValueError):
        return None


def schreiben(ordner: Path, market: str, zeilen: list, jetzt: datetime) -> int:
    """Zeilen an die Tagesdatei des Markts anhängen; jede Zeile in EINEM os.write. Rückgabe: geschriebene Zeilen.
    Der Ordner muss existieren (kein Anlegen, kein Schreiben über Umleitungen, auch nicht über eine umgeleitete
    Tagesdatei). Nicht kodierbare Zeilen werden ausgelassen. OSError (z. B. Laufwerk weg) geht an den Aufrufer."""
    ordner = Path(ordner)
    if market not in DATEI or not zeilen or not _ohne_umleitung(ordner):
        return 0
    tag = jetzt.astimezone(BERLIN)
    pfad = ordner / DATEI[market].format(tag)
    try:
        if _umgeleitet(os.lstat(pfad)) or not stat.S_ISREG(os.lstat(pfad).st_mode):
            return 0
    except FileNotFoundError:
        pass
    daten = [d for d in (_als_zeile(z) for z in zeilen) if d is not None]
    if not daten:
        return 0
    fd = os.open(pfad, os.O_WRONLY | os.O_APPEND | os.O_CREAT | getattr(os, "O_BINARY", 0), 0o644)
    n = 0
    try:
        for d in daten:
            if os.write(fd, d) != len(d):
                break                                  # Teilzeile: Raster ignoriert sie als letzte Zeile
            n += 1
    finally:
        os.close(fd)
    return n


def _sicher_schreiben(ordner, market, zeilen, jetzt, ausgabe) -> int:
    """schreiben ohne harten Abbruch des Laufs (Prüfer R1 P3-3): Fehler nur mit Typ melden, 0 Zeilen."""
    try:
        return schreiben(ordner, market, zeilen, jetzt)
    except OSError as e:
        ausgabe(f"[euler-feed] {market}: nicht geschrieben ({type(e).__name__})")
        return 0


def lauf(ordner: Path, schluessel: str, maerkte=("DE", "FR"), stichproben: int = STICHPROBEN,
         verbindung=HTTPSConnection, schlafen=time.sleep, uhr=lambda: datetime.now(timezone.utc),
         ausgabe=print, on_rooms=None) -> int:
    """Ein Lauf über die Märkte. Rückgabe: 0 = ok, 3 = Abbruch durch 401/403/429, 4 = kein Markt lieferte Räume.
    Ausgaben enthalten nur Zahlen und Statuscodes.
    on_rooms (optional, Nesip 26.12.): on_rooms(market, raeume) je Stichprobe direkt nach erfolgreichem Auspacken,
    mit der ausgepackten Raumliste dieser Stichprobe, nur im Speicher (Kandidatenlisten/Backstage baut der Aufrufer).
    Hier entsteht dadurch keine zweite Datei und kein Rohdatenexport. Ein Fehler im Rückruf stoppt die Feed-Zeilen
    nicht; gemeldet wird nur der Fehlertyp."""
    geliefert = False
    for market in maerkte:
        if market not in DATEI:
            continue
        jetzt = uhr()
        gesammelt = []
        for i in range(max(1, int(stichproben))):
            if i:
                schlafen(PAUSE_S)
            try:
                raeume = auspacken(abrufen(REGION[market], schluessel, verbindung=verbindung))
            except Abbruch as e:
                # Bereits Gesehenes dieses Markts trotzdem festhalten, dann den ganzen Lauf beenden
                n = _sicher_schreiben(ordner, market, entdoppeln(gesammelt), jetzt, ausgabe)
                ausgabe(f"[euler-feed] {market}: HTTP {e.status}, Lauf beendet ({n} Zeilen geschrieben)")
                return 3
            except FeedFehler as e:
                ausgabe(f"[euler-feed] {market}: Stichprobe {i + 1} unbrauchbar ({e})")
                break
            # Prüfer R1 P3-2: Feed-Zeilen VOR dem Rückruf bilden, damit ein Rückruf, der Räume verändert,
            # room_id oder host_id nicht beeinflussen kann
            neu = [z for z in (zeile(r, market, jetzt) for r in raeume) if z]
            if on_rooms is not None:
                try:
                    on_rooms(market, raeume)
                except Exception as e:                       # Rückruf darf die Feed-Mitschrift nie verhindern
                    ausgabe(f"[euler-feed] {market}: on_rooms fehlgeschlagen ({type(e).__name__})")
            gesammelt.extend(neu)
        zeilen = entdoppeln(gesammelt)
        n = _sicher_schreiben(ordner, market, zeilen, jetzt, ausgabe)
        geliefert = geliefert or n > 0
        ausgabe(f"[euler-feed] {market}: {len(zeilen)} Räume, {n} Zeilen geschrieben")
    return 0 if geliefert else 4


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="ENTWURF Euler-Feed (nicht aktiv)")
    ap.add_argument("--aktiv", action="store_true", help="ohne diesen Schalter kein Abruf")
    ap.add_argument("--markt", choices=("DE", "FR"), action="append")
    ap.add_argument("--stichproben", type=int, default=STICHPROBEN)
    args = ap.parse_args(argv)
    if not args.aktiv:
        print("[euler-feed] Entwurf: ohne --aktiv kein Abruf")
        return 2
    schluessel = os.environ.get(SCHLUESSEL_ENV) or ""
    if not schluessel:
        print(f"[euler-feed] {SCHLUESSEL_ENV} fehlt")
        return 2
    return lauf(FEED_DIR, schluessel, tuple(args.markt or ("DE", "FR")), args.stichproben)


if __name__ == "__main__":
    sys.exit(main())
