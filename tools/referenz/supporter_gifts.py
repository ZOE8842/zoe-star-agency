# -*- coding: utf-8 -*-
"""
supporter_gifts.py — Geschenk-Erfassung markierter Supporter fuer live_raster_sync.py
Supporter 1.4 · 20.12.2026 · Aura (Agent 04)

STANDARD AUS. Nur mit --supporter-gifts erzeugt der Dienst Einzelereignisse.
Ohne Schalter oder mit leerer Watchlist werden nur Summen gezaehlt (wie bisher).

Regeln (abgestimmt mit Migration 0068/0069 und lib/supporter/events.ts):
  * Markiert ist nur, wer AKTIV in public.recruit_watchlist steht. Abgleich
    ausschliesslich ueber die sec_uid des Absenders, nie ueber den Handle.
  * supporter_ref = "wl:<watchlist-id>". Kein Klarname, kein Handle, kein Label.
  * Nur Ereignisse ab activated_at des Watchlist-Eintrags.
  * Nur abgeschlossene Serien (streakable + streaking = laeuft noch -> verworfen).
  * Empfaenger nur mit klarer ID: recipient_role "host" NUR, wenn die
    Empfaenger-ID (to_user.id) gleich der Host-ID des Raums ist UND die sec_uid
    des Hosts (room_info) zur sec_uid des Raums aus dem Feed passt.
  * Entscheidung Nesip 22.12.2026 (Weg A): Leerer Empfaenger oder nicht pruefbarer
    Host -> Ereignis mit recipient_role "unknown" (kein Host, keine Zuordnung).
    Anzeige: "hat im Raum von @Y geschenkt, Empfaenger nicht belegt".
    Erkennbar anderer Empfaenger (Gast): weiterhin kein Ereignis, nur gezaehlt.
  * Stabile Ereignis-ID aus group_id bzw. message_id; ohne sie kein Ereignis.
    Jede Ereignis-ID nur einmal pro Lauf.
  * Anwesenheit (JoinEvent) ist ein eigenes Ereignis kind="visit", einmal je
    Supporter und Raum, Empfaenger immer "unknown" (kein Geschenk).

Die Funktionen lesen nur Attribute der TikTokLive-Ereignisse. So lassen sie sich
mit aufgezeichneten bzw. synthetischen Ereignissen testen (test_supporter_gifts.py),
ohne Raumverbindung.
"""
from __future__ import annotations

import json
import re
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

# gleiche Regel wie recruit_watchlist.supporter_id (0069)
SEC_UID_RE = re.compile(r"^[A-Za-z0-9_-]{20,128}\Z")
# gleiche Regel wie live_rooms.creator_id (0068)
CREATOR_ID_RE = re.compile(r"^[A-Za-z0-9_.-]{1,128}\Z")
# \Z statt $ (alle drei Muster): $ laesst ein abschliessendes Zeilenende durch (Befund Pruefer 23.12.)
GIFT_NAME_RE = re.compile(r"^[\w '.\-]{1,64}\Z", re.UNICODE)
WATCHLIST_PATH = "/api/sync/live-rooms/watchlist"
MAX_WATCH = 5000


@dataclass(frozen=True)
class Watch:
    ref: str  # "wl:<id>"
    since: datetime  # activated_at (UTC)


@dataclass
class Tally:
    """Nur Zahlen fuer die Ausgabe des Laufs, keine IDs."""
    gifts: int = 0
    visits: int = 0
    open_series: int = 0
    guest: int = 0
    unknown_recipient: int = 0
    host_unclear: int = 0
    before_activation: int = 0
    no_event_id: int = 0
    gifts_unknown: int = 0  # Weg A: gespeichert mit Empfaenger "unknown"
    no_source_time: int = 0
    duplicate: int = 0
    seen_ids: set = field(default_factory=set)


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _parse_time(v) -> datetime | None:
    if not isinstance(v, str) or not v:
        return None
    try:
        t = datetime.fromisoformat(v.replace("Z", "+00:00"))
    except ValueError:
        return None
    return t if t.tzinfo else None


# ── Watchlist ───────────────────────────────────────────────────────────────

def watch_from_items(items) -> dict[str, Watch]:
    """Zeilen aus recruit_watchlist (id, supporter_id, activated_at) -> {sec_uid: Watch}.

    Ungueltige Zeilen fallen weg. Kommt eine sec_uid mit zwei verschiedenen IDs,
    faellt sie ganz weg (keine geratene Zuordnung).
    """
    out: dict[str, Watch] = {}
    bad: set[str] = set()
    if not isinstance(items, list):
        return {}
    for e in items[: MAX_WATCH + 1]:
        if not isinstance(e, dict) or e.get("active", True) is not True:
            continue  # nur aktive Eintraege (der Endpunkt liefert ohnehin nur aktive)
        sid = e.get("supporter_id")
        wid = e.get("id")
        since = _parse_time(e.get("activated_at"))
        if (not isinstance(sid, str) or not SEC_UID_RE.match(sid) or not re.search(r"[A-Z]", sid)
                or isinstance(wid, bool) or not isinstance(wid, int) or wid <= 0 or wid >= 10**18
                or since is None):
            continue
        w = Watch(ref=f"wl:{wid}", since=since)
        prev = out.get(sid)
        if prev is not None and prev.ref != w.ref:
            bad.add(sid)
        out[sid] = w
    if len(items) > MAX_WATCH:
        return {}  # abgeschnitten: lieber keine Markierung als eine unvollstaendige
    for sid in bad:
        out.pop(sid, None)
    return out


def load_watch_file(path: str) -> dict[str, Watch]:
    """Exportdatei (nur Test/Notfall): JSON {"items": [...]} oder Liste."""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return watch_from_items(data.get("items") if isinstance(data, dict) else data)


def watchlist_url(sync_url: str) -> str:
    """Aus .../api/sync/live-rooms wird .../api/sync/live-rooms/watchlist (gleicher Host)."""
    u = urllib.parse.urlsplit(sync_url)
    return urllib.parse.urlunsplit((u.scheme, u.netloc, WATCHLIST_PATH, "", ""))


# Diagnose je Lauf (nur Zahlen). Einmal pro Lauf auslesen, NICHT je Raum summieren.
WATCH_DIAG = {"watch_count_mismatch": 0}


def watch_diagnose() -> dict:
    return dict(WATCH_DIAG)


def fetch_watch(sync_url: str, bearer: str, opener) -> dict[str, Watch]:
    """Aktive Watchlist ueber die Web-App holen. sync_url ist bereits mit
    check_url() geprueft; opener muss Weiterleitungen blockieren (_NoRedirect)."""
    req = urllib.request.Request(watchlist_url(sync_url), method="GET",
                                 headers={"Authorization": "Bearer " + bearer})
    with opener.open(req, timeout=20) as resp:
        if not 200 <= resp.status < 300:
            raise urllib.error.HTTPError(req.full_url, resp.status, "unexpected status", resp.headers, None)
        data = json.loads(resp.read().decode("utf-8") or "{}")
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        return {}
    cnt = data.get("count")
    if isinstance(cnt, bool) or not isinstance(cnt, int) or cnt != len(data["items"]):
        WATCH_DIAG["watch_count_mismatch"] += 1  # P3 Pruefer 02: Fehler sichtbar machen
        return {}  # unvollstaendige oder widerspruechliche Liste: lieber keine Markierung
    return watch_from_items(data["items"])


# ── Ereignisse ──────────────────────────────────────────────────────────────

def source_time(ev) -> datetime | None:
    """Belegte Quellzeit des Ereignisses (base_message.create_time) oder None.
    Codex P2: ohne Quellzeit kein Einzelereignis, sonst koennte ein Nachlauf von
    vor activated_at mit der Empfangszeit durchrutschen."""
    base = getattr(ev, "base_message", None)
    try:
        ct = int(getattr(base, "create_time", 0) or 0) if base is not None else 0
    except (TypeError, ValueError):
        return None
    if ct > 10**12:
        return datetime.fromtimestamp(ct / 1000, timezone.utc)
    if ct > 10**9:
        return datetime.fromtimestamp(ct, timezone.utc)
    return None


def sender_sec_uid(user) -> str:
    sid = str(getattr(user, "sec_uid", "") or "") if user is not None else ""
    return sid if SEC_UID_RE.match(sid) else ""


def host_is_clear(room: dict, host_id: str, host_sec_uid: str) -> bool:
    """Host eindeutig: Host-ID aus room_info bekannt, Raum hat eine stabile
    creator_id, und die sec_uid des Hosts aus room_info ist dieselbe."""
    cid = room.get("creator_id") or ""
    return bool(host_id) and host_id != "0" and bool(CREATOR_ID_RE.match(cid)) and host_sec_uid == cid


def gift_event(ev, room: dict, host_id: str, host_sec_uid: str, watch: dict[str, Watch],
               t: datetime, realtime: bool, tally: Tally) -> dict | None:
    """Ein GiftEvent -> Ereigniszeile fuer live_room_events oder None.

    Die Summen (Diamanten, Schenkende) zaehlt der Aufrufer wie bisher getrennt."""
    if not watch:
        return None
    sid = sender_sec_uid(getattr(ev, "from_user", None))
    w = watch.get(sid) if sid else None
    if w is None:
        return None
    gift = getattr(ev, "gift", None)
    if gift is not None and bool(getattr(gift, "streakable", False)) and bool(getattr(ev, "streaking", False)):
        tally.open_series += 1
        return None
    st = source_time(ev)
    if st is None:
        tally.no_source_time += 1
        return None
    if st < w.since or t < w.since:
        tally.before_activation += 1
        return None
    to_id = str(getattr(getattr(ev, "to_user", None), "id", 0) or "")
    rolle = "host"
    if not to_id or to_id == "0":
        tally.unknown_recipient += 1
        rolle = "unknown"  # Weg A: speichern, aber ohne Empfaenger
    elif host_id and host_id != "0" and to_id != host_id:
        # P1 (Pruefer 02): erkennbar anderer Empfaenger (Gast) VOR der Host-Pruefung verwerfen
        tally.guest += 1
        return None
    elif not host_is_clear(room, host_id, host_sec_uid):
        tally.host_unclear += 1
        rolle = "unknown"  # Host nicht pruefbar: nie als Host werten
    base = getattr(ev, "base_message", None)
    series = int(getattr(ev, "group_id", 0) or 0) or int(getattr(base, "message_id", 0) or 0)
    if series <= 0:
        tally.no_event_id += 1
        return None
    event_id = f"g:{room['room_id']}:{series}:{w.ref.replace(':', '_')}"
    key = (room["market"], event_id)
    if key in tally.seen_ids:
        tally.duplicate += 1
        return None
    count = int(getattr(ev, "repeat_count", 0) or 0) or 1
    per = int(getattr(gift, "diamond_count", 0) or 0) if gift is not None else 0
    # Grenzen wie der Empfaenger; der Katalogpreis (per) dient nur der Pruefung, nicht dem Ereignis
    if not 1 <= count <= 1_000_000 or not 0 <= count * per <= 100_000_000:
        return None
    name = str(getattr(gift, "name", "") or "") if gift is not None else ""
    tally.seen_ids.add(key)
    if rolle == "host":
        tally.gifts += 1
    else:
        tally.gifts_unknown += 1
    return {
        "market": room["market"], "room_id": room["room_id"], "event_id": event_id,
        "kind": "gift", "occurred_at": _iso(t), "recipient_role": rolle,
        "gift_name": name if GIFT_NAME_RE.match(name) else None,
        # Auftrag 23.12.: kein Hochrechnen. TikTokLive liefert keinen belegten Gesamtwert je Geschenk,
        # deshalb None (Anzeige "kein belastbares Feld"). Die Raumsumme zaehlt der Aufrufer getrennt.
        "gift_count": count, "diamonds": None, "final": True, "realtime": bool(realtime),
        "supporter_ref": w.ref, "supporter_marked": True,
    }


def visit_event(ev, room: dict, watch: dict[str, Watch], t: datetime, realtime: bool,
                tally: Tally) -> dict | None:
    """JoinEvent eines markierten Supporters -> Anwesenheit (kein Geschenk), einmal je Raum."""
    if not watch:
        return None
    sid = sender_sec_uid(getattr(ev, "user", None))
    w = watch.get(sid) if sid else None
    st = source_time(ev)
    if w is None:
        return None
    if st is None:
        tally.no_source_time += 1
        return None
    if st < w.since or t < w.since:
        return None
    event_id = f"v:{room['room_id']}:{w.ref.replace(':', '_')}"
    key = (room["market"], event_id)
    if key in tally.seen_ids:
        return None
    tally.seen_ids.add(key)
    tally.visits += 1
    return {
        "market": room["market"], "room_id": room["room_id"], "event_id": event_id,
        "kind": "visit", "occurred_at": _iso(t), "recipient_role": "unknown",
        "final": True, "realtime": bool(realtime), "supporter_ref": w.ref, "supporter_marked": True,
    }


def split_events(events: list, max_bytes: int = 400_000) -> list[list]:
    """Codex P2: Ereignisse nach tatsaechlicher UTF-8-Groesse aufteilen, damit keine
    Lieferung die 1-MB-Grenze des Empfaengers reisst (sonst 413 fuer alles)."""
    chunks: list[list] = []
    cur: list = []
    size = 2
    for e in events:
        n = len(json.dumps(e, ensure_ascii=False).encode("utf-8")) + 2  # Trenner ", "
        if cur and size + n > max_bytes:
            chunks.append(cur)
            cur, size = [], 2
        cur.append(e)
        size += n
    if cur:
        chunks.append(cur)
    return chunks


def tally_summary(t: Tally) -> dict:
    """Nur Zahlen fuer Ausgabe/Health, keine IDs."""
    return {k: v for k, v in t.__dict__.items() if k != "seen_ids"}
