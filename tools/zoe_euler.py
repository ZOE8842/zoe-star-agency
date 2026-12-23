"""Euler JSON v3 -> ZOE live-rooms. No connection or writes at import time."""
from collections import Counter
from datetime import datetime, timezone
from http.client import HTTPSConnection
import json
import re
import time
import unicodedata
from urllib.parse import urlencode


def limits(api_key):
    """Read the account's numeric webcast limits, never return credentials."""
    if not api_key or not api_key.strip():
        raise ValueError("missing_key")
    conn = HTTPSConnection("api.eulerstream.com", timeout=8)
    try:
        headers = {"X-Api-Key": api_key}
        # The limits endpoint also answers anonymous requests. Verify auth first.
        conn.request("GET", "/accounts/me", headers=headers)
        auth = conn.getresponse()
        if auth.status != 200:
            raise RuntimeError(f"account_http_{auth.status}")
        if not json.loads(auth.read(65536)).get("account"):
            raise PermissionError("account_not_verified")
        conn.request("GET", "/accounts/me/rate_limits", headers=headers)
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError(f"quota_http_{response.status}")
        data = json.loads(response.read(65536))
        result = {}
        for period in ("day", "hour", "minute"):
            pair = {k: data[period][k] for k in ("max", "remaining")}
            if any(type(n) is not int or n < 0 for n in pair.values()):
                raise ValueError("invalid_limits")
            result[period] = pair
        return result
    finally:
        conn.close()


def timestamp(value):
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("timezone_required")
    return int(dt.timestamp() * 1000)


def iso(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat(timespec="milliseconds")


def uid(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{20,128}", value)


def digits(value, size=32):
    return isinstance(value, str) and len(value) <= size and re.fullmatch("[1-9][0-9]*", value)


def watch_index(snapshot, now):
    items = snapshot["items"]
    generated = timestamp(snapshot["generated_at"])
    if (not isinstance(items, list) or type(snapshot["count"]) is not int
            or len(items) != snapshot["count"] or not 0 <= now - generated <= 300000):
        raise ValueError("invalid_watchlist")
    refs, seen = {}, set()
    for item in items:
        key, ref = item["supporter_id"], str(item["id"])
        active = timestamp(item["activated_at"])
        if (not uid(key) or not digits(ref, 18) or ref in seen or key in refs
                or item.get("active", True) is not True or active > generated):
            raise ValueError("invalid_watchlist")
        refs[key] = (ref, active)
        seen.add(ref)
    return refs


def as_int(value):
    """Ganzzahl wie supporter_gifts (int(x or 0)): None/""/0 -> 0, Dezimalstring auch mit fuehrenden
    Nullen. Euler liefert IDs als String; nur [+-]?[0-9]+ ist zulaessig, sonst ValueError."""
    if value is None or value == "" or value == 0:
        return 0
    if isinstance(value, bool):
        raise ValueError("invalid_number")
    if isinstance(value, int):
        return value
    if isinstance(value, str) and re.fullmatch(r"[+-]?[0-9]{1,64}", value):
        return int(value)
    raise ValueError("invalid_number")


def gift_name(value):
    if (isinstance(value, str) and 0 < len(value) <= 64
            and all(c in " '._-" or unicodedata.category(c)[0] in "LN" for c in value)):
        return value
    return None


class Room:
    """One existing room from the trusted raster. No eligibility decisions here."""
    def __init__(self, market, room_id, creator_id, started_at, host_id=None, host_sec_uid=None, seen=None):
        # host_id: numerische User-ID des Hosts aus derselben, eindeutig zugeordneten Sitzung (Raster).
        # host_sec_uid: sec_uid des Hosts aus room_info. "host" nur, wenn beides vorliegt und
        # host_sec_uid == creator_id (wie supporter_gifts.host_is_clear, Abgleich 23.12. Punkt 1).
        # seen: gemeinsame Menge (market, event_id) fuer den ganzen Lauf, wie Tally.seen_ids
        # (Punkt 3). Ohne Angabe gilt eine eigene Menge je Instanz.
        if market not in ("DE", "FR") or not digits(room_id) or not uid(creator_id):
            raise ValueError("invalid_room")
        if host_id is not None and not digits(host_id, 20):
            raise ValueError("invalid_room")
        self.base = dict(market=market, room_id=room_id)
        self.creator = creator_id
        self.host_id = host_id
        self.host_sec = host_sec_uid if isinstance(host_sec_uid, str) else None
        self.start = timestamp(started_at)
        self.stats = Counter()
        self.seen = seen if isinstance(seen, set) else set()  # Schluessel (market, event_id) wie Tally.seen_ids

    def convert(self, bundle, snapshot, now, *, realtime=False):
        watch = watch_index(snapshot, now)
        messages = bundle["messages"]
        if not isinstance(messages, list):
            raise ValueError("invalid_bundle")
        metrics, events = {}, {}
        for message in messages:
            try:
                self._read(message, now, watch, realtime, metrics, events)
            except (TypeError, AttributeError, KeyError, ValueError, OverflowError):
                self.stats["invalid"] += 1
        # erst nach vollstaendigem Buendel als gesehen merken (Abbruch -> nichts verloren markiert)
        self.seen.update((self.base["market"], k) for k in events)
        return {"events": list(events.values()), "metrics": list(metrics.values())}

    def _read(self, message, now, watch, realtime, metrics, events):
        kind, data = message["type"], message["data"]
        if kind == "workerInfo" and (not isinstance(data, dict) or data.get("schemaVersion") != "v3"):
            raise RuntimeError("wrong_schema")
        if kind == "room.status":
            if not isinstance(data, dict):
                raise RuntimeError("invalid_status")
            if data.get("roomId") not in (None, self.base["room_id"]):
                raise RuntimeError("wrong_room")
            if data.get("state") not in ("connecting", "connected"):
                raise RuntimeError("room_stopped")
        if kind in ("tiktok.disconnect", "decodeError"):
            raise RuntimeError("source_stopped")
        if kind not in ("WebcastGiftMessage", "WebcastMemberMessage",
                        "WebcastRoomUserSeqMessage", "WebcastLikeMessage"):
            self.stats["ignored"] += 1
            return
        common = data["common"]
        if common["roomId"] != self.base["room_id"]:
            raise RuntimeError("wrong_room")
        raw = str(common["createTime"])
        if not digits(raw) or len(raw) not in (10, 13):
            raise ValueError("invalid_time")
        at = int(raw) * (1000 if len(raw) == 10 else 1)
        if not self.start <= at <= now:
            self.stats["outside_session"] += 1
            return
        when = iso(at)
        if kind in ("WebcastRoomUserSeqMessage", "WebcastLikeMessage"):
            # Never substitute totalUser (cumulative) for current viewers.
            n = str(data["total"])
            if not re.fullmatch("[0-9]{1,16}", n) or int(n) > 9007199254740991:
                raise ValueError("invalid_metric")
            key = "likes_total" if kind == "WebcastLikeMessage" else "viewers_now"
            metrics.setdefault(when, dict(self.base, source="room_ws", measured_at=when))[key] = int(n)
            return
        sender = data["user"]["secUid"]
        if sender not in watch or at < watch[sender][1]:
            self.stats["unmarked"] += 1
            return
        ref = watch[sender][0]
        role, name, count = "unknown", None, None
        if kind == "WebcastMemberMessage":
            if data.get("action") not in (1, "MEMBER_MESSAGE_ACTION_ENTER") or isinstance(data.get("action"), bool):
                return
            category = "visit"
            # wie supporter_gifts.visit_event: ein Besuch je Raum und Supporter
            event_id = f"v:{self.base['room_id']}:wl_{ref}"
        else:
            category = "gift"
            gift = data.get("gift") or {}
            # Punkt 5: offen ist eine Serie NUR, wenn das Geschenk serienfaehig ist und noch laeuft
            # (supporter_gifts: gift.streakable and ev.streaking). Alles andere gilt als abgeschlossen.
            # Euler v3: serienfaehig = type 1 bzw. combo true; laeuft = repeatEnd nicht 1.
            streakable = gift.get("type") == 1 or gift.get("combo") is True
            end = data.get("repeatEnd")
            if streakable and not (end == 1 or end is True):
                self.stats["open_series"] += 1
                return
            # Empfaenger wie supporter_gifts.gift_event (Weg A, P1 Pruefer 02):
            # keine ID -> unknown; erkennbar anderer Empfaenger (Gast) -> verwerfen; Host unklar -> unknown
            to_id = str((data.get("toUser") or {}).get("id") or "")
            role = "host"
            if not to_id or to_id == "0":
                self.stats["unknown_recipient"] += 1
                role = "unknown"
            elif self.host_id and self.host_id != "0" and to_id != self.host_id:
                self.stats["guest"] += 1
                return
            elif not (self.host_id and self.host_id != "0" and self.host_sec == self.creator):
                # Punkt 1: wie host_is_clear, zusaetzlich sec_uid des Hosts == creator_id
                self.stats["host_unclear"] += 1
                role = "unknown"
            # Punkt 2: Serie wie supporter_gifts: int(group_id) or int(message_id), <= 0 -> kein Ereignis
            series = as_int(data.get("groupId")) or as_int(common.get("msgId"))
            if series <= 0:
                self.stats["no_event_id"] += 1
                return
            event_id = f"g:{self.base['room_id']}:{series}:wl_{ref}"
            if (self.base["market"], event_id) in self.seen or event_id in events:
                self.stats["duplicate"] += 1  # erstes Ereignis gilt (wie Tally.seen_ids)
                return
            # Punkt 6/7: Anzahl 0 -> 1; Grenzen 1..1.000.000 und Anzahl x Katalogpreis 0..100.000.000
            count = as_int(data.get("repeatCount")) or 1
            per = as_int(gift.get("diamondCount")) or 0
            if not 1 <= count <= 1000000 or not 0 <= count * per <= 100000000:
                self.stats["limit"] += 1
                return
            name = gift_name(gift.get("name"))
        if (self.base["market"], event_id) in self.seen or event_id in events:
            self.stats["duplicate"] += 1  # erstes Ereignis gilt (wie Tally.seen_ids)
            return
        events[event_id] = dict(self.base, event_id=event_id, occurred_at=when, kind=category,
                                supporter_ref="wl:" + ref, supporter_marked=True, recipient_role=role,
                                gift_count=count, gift_name=name, diamonds=None, final=True,
                                realtime=realtime is True and now - at <= 60000)


def batches(rows):
    """For the existing authenticated sync queue only. No raw messages or empty POST."""
    for kind in ("events", "metrics"):
        group, size = [], 64
        for row in rows[kind]:
            length = len(json.dumps(row, ensure_ascii=True).encode()) + 2
            if len(group) >= 2000 or size + length > 950000:
                yield {kind: group}
                group, size = [], 64
            group.append(row)
            size += length
        if group:
            yield {kind: group}


def probe(room, handle, api_key, *, control_dir, approved, reserve_once, watchlist):
    """Isolated diagnostic only. No room switching, retry, database or raw event output.

    The host worker owns approval and its persistent, atomic single-attempt ledger.
    It must enforce the existing global stop rules on any failure.
    """
    from pathlib import Path
    import logging
    from websockets.sync.client import connect

    def guard():
        path = Path(control_dir)
        if (not path.is_absolute() or not path.is_dir()
                or any(f.name.casefold() == "gesperrt.txt" for f in path.iterdir())
                or approved(room.base.copy(), handle) is not True):
            raise PermissionError("locked_or_unauthorized")

    if not re.fullmatch(r"[a-z0-9._]{1,64}", handle) or not api_key or not api_key.strip():
        raise ValueError("invalid_session")
    guard()
    now = lambda: time.time_ns() // 1000000
    snapshot = watchlist()
    if not watch_index(snapshot, now()):
        raise PermissionError("empty_watchlist")
    if reserve_once(room.base.copy(), handle) is not True:
        raise PermissionError("no_attempt")
    guard()
    # Gratisplan: apiKey (jwtKey nur als Add-on ab Business, Preisseite 23.12.)
    query = urlencode({"uniqueId": handle, "apiKey": api_key, "schemaVersion": "v3",
                       "features.bundleEvents": "true", "features.rawMessages": "false",
                       "features.syntheticPresence": "false"})
    report, unique = Counter(), set()
    try:
        # Never pass the URL, headers, raw exception or raw frames to application logs.
        logger = logging.Logger("zoe.euler.private", level=logging.CRITICAL + 1)
        logger.propagate = False
        with connect("wss://ws.eulerstream.com?" + query, open_timeout=8,
                     close_timeout=2, max_size=1000000, proxy=None, logger=logger) as ws:
            until = time.monotonic() + 60
            while time.monotonic() < until:
                guard()
                try:
                    raw = ws.recv(timeout=1)
                except TimeoutError:
                    continue
                guard()
                rows = room.convert(json.loads(raw), snapshot, now())
                for event in rows["events"]:
                    if event["event_id"] in unique:
                        continue
                    unique.add(event["event_id"])
                    key = "visit" if event["kind"] == "visit" else "gift_" + event["recipient_role"]
                    report[key] += 1
                for metric in rows["metrics"]:
                    for field in ("viewers_now", "likes_total"):
                        if field in metric:
                            report[field] += 1
    except PermissionError:
        raise PermissionError("stopped") from None
    except Exception as exc:
        code = getattr(getattr(exc, "rcvd", None), "code", None)
        if code is None:
            code = getattr(getattr(exc, "response", None), "status_code", None)
        raise RuntimeError(f"source_stop_{code if type(code) is int else 'unknown'}") from None
    return {"observed": dict(report), "diagnostics": dict(room.stats)}


if __name__ == "__main__":
    # Account-only check. No command-line option can start a room.
    import os
    import sys
    try:
        print(json.dumps(limits(os.environ.get("EULER_API_KEY"))))
    except Exception:
        sys.exit("Euler-Kontingent nicht belegt. Schlüssel und Zugang am Dienst prüfen.")
