"""Euler JSON v3 -> ZOE live-rooms. No connection or writes at import time."""
from collections import Counter
from datetime import datetime, timezone
from decimal import Decimal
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


# wie supporter_gifts.SEC_UID_RE/watch_from_items: Format und mindestens ein Grossbuchstabe
SEC_UID_RE = re.compile(r"^[A-Za-z0-9_-]{20,128}\Z")
WATCH_MAX_AGE_MS = 300000
# Toleranz fuer eine leicht NACHGEHENDE lokale Uhr (Oberchat 23.12.2026, Entwurf 02): generated_at setzt der App-Server
# mit seiner Uhr, jetzt - generated_at = Antwortlaufzeit + Abweichung der lokalen Uhr. Der Windows-Zeitdienst gleicht
# nur etwa alle 9 Std. ab; schon wenige Zehntelsekunden Nachgehen machten den Wert negativ und endeten mit
# empty_watchlist und Halt. Bis 30 s "Zukunft" gilt der Stand als frisch (vgl. Zuteilung: -60 s in euler_aufrufer);
# weiter in der Zukunft bleibt er abgelehnt. Die Obergrenze (5 Min.) bleibt unveraendert. Das Alter wird nirgends
# weitergereicht; die Aktivierungsregel (activated_at <= generated_at, Ereignis erst ab Aktivierung und nie vor der
# lokalen Uhr, Room._read) bleibt unveraendert und damit konservativ.
WATCH_CLOCK_SKEW_MS = 30000
# gleiche Regel wie EventSchema.event_id in app/api/sync/live-rooms/route.ts
EVENT_ID_RE = re.compile(r"[A-Za-z0-9:_.-]{3,200}")
# BESUCH-0850 / REAKTIVIERUNG-0720 (Buero 24.12.): Uebergangsschalter fuer die Besuchskennung. None = AUS, Verhalten
# unveraendert (v:{raum}:wl_{ref}). Nur ein Mensch setzt einen einmalig festgelegten UTC-Millisekundenwert, gleich auf
# SAEMTLICHEN Sendern, und erst nach belegtem Ausschluss des alten Lesers als Besuchssender und Pruefung ausstehender
# Sendungen (MISCHBETRIEB-0904). Massgeblich ist die Aktivierung (activated_at der Watchlist), nicht die Startzeit:
# activated > Stichtag -> Suffix ":a{activated}", am Stichtag und davor die alte Kennung. Gespeicherte Sendungen behalten
# ihre Kennungen; kein Zurueckwechseln, keine parallelen Versionen. Geschenke unveraendert.
VISIT_CUTOVER_MS = None


def watch_index(snapshot, now):
    """EULER-ONLY-0540 Punkt 10: Watchlist -> ({sec_uid: (ref, activated_ms)}, vollstaendig).

    * Gesamtantwort unvollstaendig (Zaehler passt nicht, kein Stand, aelter als 5 Min. oder mehr als 30 s in der
      Zukunft der lokalen Uhr, WATCH_CLOCK_SKEW_MS): keine Markierung.
    * Einzelne ungueltige Zeilen fallen weg und machen den Stand "unvollstaendig".
    * Widerspruechliche Identitaeten (eine sec_uid mit zwei IDs, eine ID mit zwei sec_uid): beide raus.
    Wirft nie fuer einzelne Zeilen, damit Raumwerte (Zuschauer, Likes) weiter verarbeitet werden."""
    try:
        items, count = snapshot["items"], snapshot["count"]
        generated = timestamp(snapshot["generated_at"])
    except (TypeError, KeyError, ValueError, AttributeError):
        return {}, False
    if (not isinstance(items, list) or type(count) is not int or len(items) != count
            or not -WATCH_CLOCK_SKEW_MS <= now - generated <= WATCH_MAX_AGE_MS):
        return {}, False
    complete = True
    by_sec, by_ref = {}, {}
    ids_sec, sec_ids = {}, {}  # Pruefer-P2: Identitaeten AUCH aus sonst ungueltigen Zeilen (Widerspruch erkennen)
    for item in items:
        key = item.get("supporter_id") if isinstance(item, dict) else None
        wid = item.get("id") if isinstance(item, dict) else None
        ref = str(wid) if type(wid) is int else wid
        if isinstance(key, str) and key and isinstance(ref, str) and ref:
            ids_sec.setdefault(ref, set()).add(key)
            sec_ids.setdefault(key, set()).add(ref)
        try:
            active = timestamp(item["activated_at"])
        except (TypeError, KeyError, ValueError, AttributeError):
            complete = False
            continue
        if (not isinstance(key, str) or not SEC_UID_RE.match(key) or not re.search(r"[A-Z]", key)
                or not digits(ref, 18) or item.get("active", True) is not True or active > generated):
            complete = False
            continue
        if key in by_sec:
            complete = False  # doppelte Zeile fuer dieselbe sec_uid: Stand ist auffaellig
        by_sec.setdefault(key, set()).add((ref, active))
        by_ref.setdefault(ref, set()).add(key)
    refs = {}
    for key, entries in by_sec.items():
        if len({r for r, _ in entries}) != 1 or len(sec_ids.get(key, ())) != 1:
            complete = False  # eine sec_uid mit zwei IDs (auch wenn eine Zeile sonst ungueltig ist)
            continue
        # gleiche ID mehrfach: die SPAETESTE Aktivierung gilt (strenger, nichts vor einer Aktivierung)
        ref, active = max(entries, key=lambda e: e[1])
        if len(by_ref[ref]) != 1 or len(ids_sec.get(ref, ())) != 1:
            complete = False  # eine ID mit zwei sec_uid (auch wenn eine Zeile sonst ungueltig ist)
            continue
        refs[key] = (ref, active)
    return refs, complete


def source_ms(value):
    """EULER-ONLY-0540 Punkt 8, wie supporter_gifts.source_time: int(x or 0); > 10**12 ms, > 10**9 s,
    sonst kein Zeitbeleg (None). Keine Ersatzzeit."""
    try:
        ct = int(value or 0)
    except (TypeError, ValueError):
        return None
    if ct > 10**12:
        return ct
    if ct > 10**9:
        return ct * 1000
    return None


def as_count(value):
    """EULER-ONLY-0540 Punkt 6 (bewusste Abweichung von supporter_gifts, dort 0 -> 1): Menge nur, wenn
    sie belegt ist. Fehlend, leer, 0, negativ, bool, Kommazahl oder nicht wandelbar -> None (Menge unbelegt).
    Codex-P2: nur echte Ganzzahl oder reiner Ziffern-String, kein int(1.9) -> 1."""
    if type(value) is int:
        n = value
    elif isinstance(value, str) and re.fullmatch(r"\s*[0-9]{1,16}\s*", value):
        n = int(value)
    else:
        return None
    return n if n > 0 else None


def as_int(value):
    """Ganzzahl GENAU wie supporter_gifts: int(x or 0). Gleiche Annahmen und Fehler wie dort
    (Codex-P2: keine eigene Laengengrenze, Leerraum und fuehrende Nullen wie int()). Nicht wandelbare
    Werte loesen ValueError/TypeError aus und zaehlen in convert() als "invalid"."""
    return int(value or 0)


def series_id(value):
    """SERIENID-1420 (Buero 24.12.): Serienkennung (groupId bzw. msgId) nur aus str oder int, sonst ValueError
    (zaehlt in convert() als "invalid"). Vertrag: supporter_gifts nimmt group_id/message_id als Ganzzahl aus den
    TikTokLive-Protobuf-Objekten. Dass Euler sie als Zeichenkette liefert, ist bisher nur aus den Testdaten bekannt
    (ein Euler-Schema dazu fehlt, EULER.md). bool (True -> 1) und float (1.0, 1.9 -> 1) sind nie gueltige Kennungen
    und duerfen die gueltige Serie 1 nicht belegen.
    SERIENTEST-1615: eine nicht leere Zeichenkette muss nach strip() eine ASCII-Dezimalzahl sein (optional "-"); "+1",
    "1_0" oder Vollbreiten-/andere Unicode-Ziffern, die int() annimmt, kollidierten sonst mit Serie 1 bzw. 10.
    Gueltige Werte, Leerraum aussen, fuehrende Nullen, negative Werte (-> kein Ereignis), "0", leer und fehlend
    unveraendert wie as_int (int(x or 0))."""
    if value is not None and type(value) not in (str, int):
        raise ValueError("invalid_series_id")
    if type(value) is str and value and not re.fullmatch(r"-?[0-9]+", value.strip()):
        raise ValueError("invalid_series_id")
    return as_int(value)


def gift_name(value):
    if (isinstance(value, str) and 0 < len(value) <= 64
            and all(c in " '._-" or unicodedata.category(c)[0] in "LN" for c in value)):
        return value
    return None


# ROOMINFO-DIAGNOSE (Entwurf 02, QUELLEN-1648): nur diese Feldpfade werden betrachtet; festgehalten werden
# ausschliesslich Pfad und Datentyp (nie Werte). Unbekannte Felder werden nicht aufgelistet.
ROOMINFO_BLAETTER = ("id", "id_str", "idStr", "roomId", "room_id", "owner_user_id", "ownerUserId", "create_time",
                     "createTime", "start_time", "startTime", "status", "is_live", "isLive")
ROOMINFO_PERSON = ("id", "id_str", "idStr", "numeric_uid", "numericUid", "sec_uid", "secUid", "unique_id",
                   "uniqueId", "display_id", "displayId", "roomId", "room_id")
ROOMINFO_PFADE = tuple(
    pre + name
    for pre in ("", "data.", "roomInfo.", "room_info.", "room.", "data.room_info.", "data.roomInfo.", "liveRoom.",
                "data.liveRoom.", "data.room.")
    for name in ROOMINFO_BLAETTER + tuple(o + "." + f for o in ("owner", "user", "anchor") for f in ROOMINFO_PERSON)
    + ("owner", "user", "anchor"))
ROOMINFO_MAX_BYTES = 200_000   # Bytes (UTF-8) der json-Zeichenkette


def roominfo_typen(data):
    """{pfad: typ} nur fuer vorhandene Pfade aus ROOMINFO_PFADE, plus "_form" fuer das Gesamtobjekt.
    Typen: null, bool, int, float, str, list, dict. Nie ein Wert. Wirft nie."""
    try:
        if isinstance(data, str):                       # SDK: customEvent mit json-Zeichenkette
            if len(data) > ROOMINFO_MAX_BYTES or len(data.encode("utf-8", "surrogatepass")) > ROOMINFO_MAX_BYTES:
                return {"_form": "zu_gross"}
            try:
                data = json.loads(data)
            except (ValueError, RecursionError):
                return {"_form": "unlesbar"}
            form = "json_text"
        else:
            form = "objekt"
        if not isinstance(data, dict):
            return {"_form": form + "_kein_objekt"}
        out = {"_form": form}
        for pfad in ROOMINFO_PFADE:
            knoten, da = data, True
            for teil in pfad.split("."):
                if isinstance(knoten, dict) and teil in knoten:
                    knoten = knoten[teil]
                else:
                    da = False
                    break
            if da:
                out[pfad] = ("null" if knoten is None else "bool" if isinstance(knoten, bool)
                             else "int" if isinstance(knoten, int) else "float" if isinstance(knoten, float)
                             else "str" if isinstance(knoten, str) else "list" if isinstance(knoten, list)
                             else "dict" if isinstance(knoten, dict) else "anders")
        return out
    except Exception:                                   # noqa: BLE001 - Diagnose darf nie stoeren
        return {"_form": "fehler"}


def _raumabweichung(soll, ist):
    """Nur Fehlerklasse, niemals Raumbeleg. Rundungsbild ist kein Identitaetsnachweis."""
    if ist is None:
        return "null"
    if ist == "0":
        return "text_null"
    if type(ist) is int and ist == 0:
        return "zahl_null"
    if type(ist) is int:
        if ist == int(soll):
            return "zahl_exakt"
        art = "zahl"
    elif type(ist) is str and digits(ist):
        art = "text"
    else:
        return "format"
    if int(soll) > 2**53 and int(ist) == int(Decimal(repr(float(soll)))):
        return art + "_rundungsbild"
    return art + "_anders"


def _null_raum(wert):
    """NULLRAUM-0540 (Bauleitung 26.12.): "0" bzw. 0 ist eine fehlende Raumangabe, nie Beleg, nie Abweichung.
    Wahrheitswerte zaehlen nicht als Null (False == 0 in Python)."""
    return wert == "0" or (type(wert) is int and wert == 0)


def _nachrichtengruppe(kind):
    if kind == "room.status":
        return "status"
    for name in ("Gift", "Member", "RoomUserSeq", "Like", "Chat"):
        if kind == "Webcast" + name + "Message":
            return name
    for teil in ("Battle", "Link", "MultiGuest"):
        if teil in kind:
            return teil
    return "sonstige"


class _Lesezeit:
    """Zeit zwischen erfolgreichem Aufbau und Ende der Leseschleife, ohne Verbindungsabbau."""
    def __init__(self, room):
        self.room = room
        self.info_id = None

    def rauminfo(self, data):
        # Nur die beobachtete Struktur roomInfo.id als Text, nie ein Raumbeleg.
        info = data.get("roomInfo") if isinstance(data, dict) else None
        wert = info.get("id") if isinstance(info, dict) else None
        self.info_id = wert if digits(wert) else None

    def abweichung(self, quelle, kind, wert):
        soll = self.room.base["room_id"]
        info = self.info_id
        laenge = (len(wert) if type(wert) is str else
                  len(str(wert)) if type(wert) is int and 0 <= wert < 10**32 else 0)
        self.werte.update(abweichung_quelle=quelle, abweichung_art=_raumabweichung(soll, wert),
                          gruppe=_nachrichtengruppe(kind), stellen=min(laenge, 33),
                          info_soll=None if info is None else info == soll,
                          info_ist=None if info is None else info == wert)

    def statusfehler(self, diagnose):
        # ANBIETERFEHLER-0445: nur feste Klasse, Gruppe, Feldname, Ebene, Werttyp, Laenge, Nutzdaten ja/nein
        self.werte.update({"status_" + k: v for k, v in diagnose.items()})

    def __enter__(self):
        self.room.lesestatistik = None
        self.room.lesezeit = None
        self.room.lesezeit_fehlt = True
        try:
            self.start = time.monotonic_ns()
            self.werte = dict(erstbeleg_ms=None, letzter_beleg_ms=None, belege=0, mitglied=0, geschenk=0)
            self.room.lesezeit = self
        except Exception:
            pass  # Auch ohne Uhr normal lesen.

    def beleg(self, kind):
        ms = (time.monotonic_ns() - self.start) // 1_000_000
        if self.werte["erstbeleg_ms"] is None:
            self.werte["erstbeleg_ms"] = ms
        self.werte["letzter_beleg_ms"] = ms
        self.werte["belege"] += 1
        if kind == "WebcastMemberMessage":
            self.werte["mitglied"] += 1
        elif kind == "WebcastGiftMessage":
            self.werte["geschenk"] += 1

    def __exit__(self, *_):
        try:
            if self.room.lesezeit is self:
                self.room.lesestatistik = dict(self.werte, start_utc_ms=self.room.connected,
                                               lesen_ms=(time.monotonic_ns() - self.start) // 1_000_000)
                self.room.lesezeit_fehlt = False
        except Exception:
            self.room.lesestatistik = None
        finally:
            self.info_id = None
            self.room.lesezeit = None
        return False  # Die ursprüngliche Ausnahme unverändert weiterreichen.


class Room:
    """One existing room from the trusted raster. No eligibility decisions here."""
    def __init__(self, market, room_id, creator_id, started_at, host_id=None, host_sec_uid=None, seen=None,
                 connected_at=None):
        # host_id: numerische User-ID des Hosts aus derselben, eindeutig zugeordneten Sitzung (Raster).
        # host_sec_uid: sec_uid des Hosts aus room_info. "host" nur, wenn beides vorliegt und
        # host_sec_uid == creator_id (wie supporter_gifts.host_is_clear, Abgleich 23.12. Punkt 1).
        # seen: gemeinsame Menge (market, event_id) fuer den ganzen Lauf, wie Tally.seen_ids
        # (Punkt 3). Ohne Angabe gilt eine eigene Menge je Instanz. Der Laufrahmen EulerLauf gibt
        # allen Room-Instanzen eines Laufs DIESELBE Menge.
        # connected_at: Beginn der Euler-Verbindung (ISO), Grundlage fuer Echtzeit (Punkt 9).
        if market not in ("DE", "FR") or not digits(room_id) or not uid(creator_id):
            raise ValueError("invalid_room")
        # Punkt 11: fehlende numerische Host-ID (None, "", "0") bei sonst zulaessigem Raum -> nur unknown
        if host_id in (None, "", "0", 0):
            host_id = None
        elif not digits(host_id, 20):
            raise ValueError("invalid_room")
        self.base = dict(market=market, room_id=room_id)
        self.creator = creator_id
        self.host_id = host_id
        self.host_sec = host_sec_uid if isinstance(host_sec_uid, str) else None
        self.start = timestamp(started_at)
        self.connected = timestamp(connected_at) if connected_at else None
        self.stats = Counter()
        self.seen = seen if isinstance(seen, set) else set()  # Schluessel (market, event_id) wie Tally.seen_ids
        self.watch_complete = None
        self.roominfo_typen = None   # ROOMINFO-DIAGNOSE: nur die ERSTE roomInfo-Nachricht dieses Raums
        self.lesezeit = self.lesestatistik = None
        self.lesezeit_fehlt = False

    def convert(self, bundle, snapshot, now, *, realtime=False, enqueue=None, enqueue_frist_s=None, enqueue_bis=None):
        watch, complete = watch_index(snapshot, now)
        self.watch_complete = complete
        # Pruefer-B P3: fuer den Importabgleich zaehlt der GANZE Lauf (einmal unvollstaendig -> bleibt False)
        self.watch_complete_lauf = complete and getattr(self, "watch_complete_lauf", True)
        if not complete:
            self.stats["watch_incomplete"] += 1  # Punkt 10: als unvollstaendig melden
        messages = bundle["messages"]
        if not isinstance(messages, list):
            raise ValueError("invalid_bundle")
        metrics, events = {}, {}
        for message in messages:
            try:
                self._read(message, now, watch, realtime, metrics, events)
            except (TypeError, AttributeError, KeyError, ValueError, OverflowError):
                self.stats["invalid"] += 1
        # EULER-QUEUE-0916 (Codex-Patch, von 00 geprueft): Uebergabe NUR an eine lokale, atomare, dauerhafte
        # Ablage des Aufrufers (02). Kein Netz, kein neuer Raum, keine Rohframes. enqueue muss genau True liefern,
        # nachdem ALLE Teilpakete des Buendels dauerhaft uebernommen sind; sonst Stopp, bevor IDs als gesehen gelten.
        # True belegt nur die lokale Annahme, NICHT den Import beim Server (dafuer import_abgleich).
        rows = {"events": list(events.values()), "metrics": list(metrics.values()), "watch_complete": complete}
        if enqueue is not None and (events or metrics):
            accepted = _enqueue_mit_frist(enqueue, tuple(batches(rows)), enqueue_frist_s, enqueue_bis)
            if not accepted:
                self.stats["queue_failed"] += 1
                raise EulerUngeprueft("queue_failed")
        # erst nach vollstaendigem Buendel als gesehen merken (Abbruch -> nichts verloren markiert)
        self.seen.update((self.base["market"], k) for k in events)
        # Pruefer-P2: derselbe Raum unter anderem Markt im selben Lauf -> kein zweites Ereignis
        self.seen.update(("*", k) for k in events)
        return rows

    def _falscher_raum(self, quelle, kind, wert, realtime):
        if realtime and self.lesezeit is not None:
            try:
                self.lesezeit.abweichung(quelle, kind, wert)
            except Exception:
                pass  # Auch bei defekter Diagnose gilt derselbe Abbruch.
        raise RuntimeError("wrong_room")

    def _read(self, message, now, watch, realtime, metrics, events):
        kind = message["type"]
        # ROOMINFO-1848 (TESTHYPOTHESE aus SDK-Typ TikTokJsonEvent, nicht belegt, dass Euler roomInfo so schickt):
        # fehlt "data", gilt bei roomInfo eine Zeichenkette in "json" als Nutzlast. "data" gewinnt immer; alle
        # anderen Typen und json ohne Zeichenkette wie bisher (KeyError -> ungueltig). Kein Wert, kein Raumbeleg.
        if kind == "roomInfo" and "data" not in message and isinstance(message.get("json"), str):
            data = message["json"]
        else:
            data = message["data"]
        if kind == "workerInfo" and (not isinstance(data, dict) or data.get("schemaVersion") != "v3"):
            raise RuntimeError("wrong_schema")
        if kind == "room.status":
            if not isinstance(data, dict):
                raise RuntimeError("invalid_status")
            if not _null_raum(data.get("roomId")) and data.get("roomId") not in (None, self.base["room_id"]):
                self._falscher_raum("status", kind, data["roomId"], realtime)
            if data.get("state") not in ("connecting", "connected"):
                raise RuntimeError("room_stopped")
        if kind in ("tiktok.disconnect", "decodeError"):
            raise RuntimeError("source_stopped")
        # EULER-RAUMGRENZE-0657: JEDE Webcast-Nachricht (auch nicht ausgewertete wie Chat) muss zum Raum passen,
        # sonst Stopp. Raumbeleg zaehlt weiter nur aus den unterstuetzten Typen.
        if isinstance(kind, str) and kind.startswith("Webcast") and isinstance(data, dict):
            header = data.get("common")
            if (isinstance(header, dict) and not _null_raum(header.get("roomId"))
                    and header.get("roomId") not in (None, self.base["room_id"])):
                self._falscher_raum("webcast", kind, header["roomId"], realtime)
        if kind == "roomInfo":
            if realtime and self.lesezeit is not None:
                try:
                    self.lesezeit.rauminfo(data)
                except Exception:
                    self.lesezeit.info_id = None
            # ROOMINFO-DIAGNOSE: nur Pfad + Typ der ersten Nachricht; bleibt kein Raumbeleg, kein Ereignis
            self.stats["roominfo"] += 1
            if self.roominfo_typen is None:
                self.roominfo_typen = roominfo_typen(data)
        if kind not in ("WebcastGiftMessage", "WebcastMemberMessage",
                        "WebcastRoomUserSeqMessage", "WebcastLikeMessage"):
            self.stats["ignored"] += 1
            return
        common = data["common"]
        if _null_raum(common["roomId"]):
            # NULLRAUM-0540: fehlende Raumangabe -> kein Beleg, kein Ereignis, kein Hostbeleg, keine Abweichung
            self.stats["raum_null"] += 1
            return
        if common["roomId"] != self.base["room_id"]:
            self._falscher_raum("beleg", kind, common["roomId"], realtime)
        # EULER-STATUS-TEST-0641: Raumbeleg = Webcast-Nachricht mit passender common.roomId. room.status,
        # roomInfo oder workerInfo zaehlen nicht (in der Euler-Doku nicht belegt).
        self.stats["raumbeleg"] += 1
        if self.lesezeit is not None and realtime:
            try:
                self.lesezeit.beleg(kind)  # Vor Watchlist- und Serienfilter, keine Personen oder Inhalte.
            except Exception:
                self.lesezeit = None  # Nur die Messung dieses Fensters verwerfen.
        at = source_ms(common.get("createTime"))
        if at is None:
            self.stats["no_source_time"] += 1  # Punkt 8: ohne Zeitbeleg kein Ereignis, keine Ersatzzeit
            return
        if at < self.start:
            self.stats["outside_session"] += 1  # vor Sitzungsbeginn verwerfen
            return
        when = iso(min(at, now))  # wie Raster: occurred_at = min(Quellzeit, Ankunft)
        if kind in ("WebcastRoomUserSeqMessage", "WebcastLikeMessage"):
            # Never substitute totalUser (cumulative) for current viewers.
            n = str(data["total"])
            if not re.fullmatch("[0-9]{1,16}", n) or int(n) > 9007199254740991:
                raise ValueError("invalid_metric")
            key = "likes_total" if kind == "WebcastLikeMessage" else "viewers_now"
            metrics.setdefault(when, dict(self.base, source="room_ws", measured_at=when))[key] = int(n)
            return
        sender = data["user"]["secUid"]
        if sender not in watch or at < watch[sender][1] or now < watch[sender][1]:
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
            activated = watch[sender][1]
            if VISIT_CUTOVER_MS is not None and activated > VISIT_CUTOVER_MS:
                event_id += f":a{activated}"   # BESUCH-0850: eigene Kennung je Aktivierung nach dem Stichtag
            # EULER-0553: fertige ID vor dem Merken pruefen wie die Import-API (^[A-Za-z0-9:_.-]{3,200}$);
            # zu lang -> auslassen, weder kuerzen noch auf msgId ausweichen
            if not EVENT_ID_RE.fullmatch(event_id):
                self.stats["event_id_invalid"] += 1
                return
        else:
            category = "gift"
            gift = data.get("gift")
            if not isinstance(gift, dict):
                self.stats["no_gift"] += 1  # Pruefer-P3: ohne Geschenkobjekt keine Serienpruefung -> nichts
                return
            # Punkt 5: offen ist eine Serie NUR, wenn das Geschenk serienfaehig ist und noch laeuft
            # (supporter_gifts: gift.streakable and ev.streaking). Alles andere gilt als abgeschlossen.
            # Euler v3 wie TikTokLive: serienfaehig = gift.type == 1 (kein combo-Zusatz, Codex-Review),
            # laeuft = repeatEnd nicht 1. Noch nicht an echten v3-Aufzeichnungen belegt.
            streakable = gift.get("type") in (1, "1")
            end = data.get("repeatEnd")
            if streakable and not (end in (1, "1") or end is True):
                self.stats["open_series"] += 1
                return
            # Empfaenger wie supporter_gifts.gift_event (Weg A, P1 Pruefer 02):
            # keine ID -> unknown; erkennbar anderer Empfaenger (Gast) -> verwerfen; Host unklar -> unknown
            to_user = data.get("toUser") or {}
            to_id = str(to_user.get("id") or "")
            to_sec = to_user.get("secUid")
            role = "host"
            if not to_id or to_id == "0":
                self.stats["unknown_recipient"] += 1
                role = "unknown"
            elif self.host_id and not digits(to_id, 20):
                # Uebernahme v37 (00, Hinweis 02): kaputte Empfaenger-ID ("abc", fuehrende Null, Leerzeichen,
                # zu lang) ist kein Beleg fuer einen Gast -> unknown statt verwerfen
                self.stats["recipient_form"] += 1
                role = "unknown"
            elif self.host_id and to_id != self.host_id:
                self.stats["guest"] += 1
                return
            elif not (self.host_id and self.host_sec == self.creator):
                # Punkt 1: wie host_is_clear, zusaetzlich sec_uid des Hosts == creator_id
                self.stats["host_unclear"] += 1
                role = "unknown"
            elif uid(to_sec) and to_sec != self.creator:
                # EULER-ONLY-0540 P1: ID passt zum Host, die gueltige sec_uid des Empfaengers widerspricht.
                # Keine Host-Zuordnung (damit auch kein Host-Alarm).
                self.stats["recipient_conflict"] += 1
                role = "unknown"
            # Punkt 2: Serie wie supporter_gifts: int(group_id) or int(message_id), <= 0 -> kein Ereignis
            # SERIENID-1420/SERIENTEST-1615: nur int oder ASCII-Dezimal-str als Kennung, sonst invalid
            series = series_id(data.get("groupId")) or series_id(common.get("msgId"))
            if series <= 0:
                self.stats["no_event_id"] += 1
                return
            event_id = f"g:{self.base['room_id']}:{series}:wl_{ref}"
            # EULER-0553: fertige ID vor dem Merken pruefen wie die Import-API (^[A-Za-z0-9:_.-]{3,200}$);
            # zu lang -> auslassen, weder kuerzen noch auf msgId ausweichen
            if not EVENT_ID_RE.fullmatch(event_id):
                self.stats["event_id_invalid"] += 1
                return
            if ("*", event_id) in self.seen or (self.base["market"], event_id) in self.seen or event_id in events:
                self.stats["duplicate"] += 1  # erstes Ereignis gilt (wie Tally.seen_ids)
                return
            # Punkt 6 neu (EULER-ONLY-0540): Menge nur, wenn belegt, sonst None (nicht als 1 gezaehlt).
            # Punkt 7: Grenzen 1..1.000.000 und Anzahl x Katalogpreis 0..100.000.000, nur bei belegter Menge.
            count = as_count(data.get("repeatCount"))
            per = as_int(gift.get("diamondCount")) or 0  # Pruefer-P3: immer pruefen (ungueltig -> invalid)
            if per < 0:
                self.stats["limit"] += 1
                return
            if count is None:
                # EULER-0608: ohne belegte Menge KEIN Datensatz und die ID NICHT als gesehen merken, damit
                # eine spaetere gueltige Meldung derselben Serie genau einmal zaehlt (keine kuenstliche 1)
                self.stats["count_unbelegt"] += 1
                return
            if not 1 <= count <= 1000000 or not 0 <= count * per <= 100000000:
                self.stats["limit"] += 1
                return
            name = gift_name(gift.get("name"))
        if ("*", event_id) in self.seen or (self.base["market"], event_id) in self.seen or event_id in events:
            self.stats["duplicate"] += 1  # erstes Ereignis gilt (wie Tally.seen_ids)
            return
        events[event_id] = dict(self.base, event_id=event_id, occurred_at=when, kind=category,
                                supporter_ref="wl:" + ref, supporter_marked=True, recipient_role=role,
                                gift_count=count, gift_name=name, diamonds=None, final=True,
                                realtime=(realtime is True and self.connected is not None
                                          and at >= self.connected - 5000 and 0 <= now - at <= 60000))


ENQUEUE_FRIST_S = 5  # Pruefer-B P2: haengende Ablage stoppt nach 5 s (queue_failed), statt Frist/Sperren zu umgehen


# Pruefer A/B, Codex P2 (1e54064): Reserve = VOLLE Ablagefrist + 1 s Verarbeitung. Ein Frame kurz vor Lese-Ende hat
# damit dieselbe Ablagezeit wie mitten im Lauf (kein falscher Dauer-Halt am Laufende).
ENQUEUE_RESERVE_S = ENQUEUE_FRIST_S + 1.0
MIN_FRIST_MIT_ABLAGE_S = ENQUEUE_RESERVE_S + 12  # Aufbau (bis 8 s) + mindestens 2 s Lesen + Abbau (2 s)


def _enqueue_mit_frist(enqueue, teile, frist_s=None, bis=None):
    """enqueue in eigenem Thread mit fester Frist. Nur genau True gilt; Ausnahmetexte werden nie weitergegeben.
    Laeuft die Ablage ueber die Frist weiter, gilt queue_failed; der Aufrufer (02) muss Teile idempotent ablegen
    (Server dedupliziert ueber event_id)."""
    import threading
    box = {}

    def run():
        try:
            box["ok"] = enqueue(teile) is True
        except BaseException:  # nichts nach aussen, auch kein Abbruchtext
            box["ok"] = False
    t = threading.Thread(target=run, name="zoe-euler-enqueue", daemon=True)
    t.start()
    # Codex-P2 (d65b94d): absolute Frist (bis, monotonic) erst JETZT in eine Restzeit umrechnen
    rest = ENQUEUE_FRIST_S
    if frist_s is not None:
        rest = min(rest, frist_s)
    if bis is not None:
        rest = min(rest, bis - time.monotonic())
    t.join(max(0.0, rest))
    return (not t.is_alive()) and box.get("ok") is True


class EulerLauf:
    """EULER-ONLY-0540 Punkt 4: Laufrahmen nur fuer Euler, isoliert vorbereitet (keine Verbindung hier).

    * EINE Menge seen (market, event_id) fuer alle Room-Instanzen des Laufs (Duplikatschutz je Lauf).
    * Je Markt und Raum hoechstens EIN Leser; ein zweiter Leser fuer denselben Raum wird abgewiesen.
    * Nur Quelle "euler". Ein anderer Leser (z. B. TikTokLive) wird abgewiesen, es gibt keinen Rueckfall.
    * Der Lauf trifft keine Scouting-Entscheidung: Ein Raum braucht nur eine eindeutige Zuordnung aus dem
      vertrauenswuerdigen Raster (Markt, Raum, creator_id, Start), keine Einladbarkeit/Freigabe.
    Die globale Sperre (GESPERRT.txt, DEVICE_BLOCKED) prueft weiter der Aufrufer bzw. probe().guard()."""

    SOURCE = "euler"

    def __init__(self):
        self.seen = set()
        self.rooms = {}
        self.room_market = {}
        self.versuche = set()
        self.stats = Counter()

    def open_room(self, market, room_id, creator_id, started_at, *, host_id=None, host_sec_uid=None,
                  connected_at=None, source="euler"):
        if source != self.SOURCE:
            self.stats["fremde_quelle"] += 1
            raise PermissionError("only_euler")
        key = (market, room_id)
        # Codex-P2: Raum-ID laufweit eindeutig, auch ueber Maerkte (sonst zwei Leser fuer denselben Raum)
        if any(r == room_id for _, r in self.rooms):
            self.stats["paralleler_leser"] += 1
            raise PermissionError("room_already_open")
        # Pruefer-P2: ein Raum gehoert im ganzen Lauf zu EINEM Markt (kein Marktwechsel nach close_room)
        if self.room_market.get(room_id, market) != market:
            self.stats["marktwechsel"] += 1
            raise PermissionError("room_market_changed")
        room = Room(market, room_id, creator_id, started_at, host_id=host_id, host_sec_uid=host_sec_uid,
                    seen=self.seen, connected_at=connected_at)
        self.rooms[key] = room
        self.room_market[room_id] = market
        return room

    def versuch(self, market, room_id):
        """Genau EIN Euler-Versuch je Raum und Lauf. Fuer probe als reserve_once ueber einen Wrapper
        (base, handle) -> versuch(base["market"], base["room_id"]); dauerhaft zusaetzlich VersuchsBuch nutzen.
        Nach Fehler oder Ablehnung kein zweiter Versuch und kein anderer Leser."""
        key = (market, room_id)
        if key not in self.rooms or key in self.versuche:
            self.stats["zweiter_versuch"] += 1
            return False
        self.versuche.add(key)
        return True

    def close_room(self, market, room_id):
        room = self.rooms.pop((market, room_id), None)
        if room is not None:
            self.stats.update(room.stats)
        return room is not None

    def convert(self, market, room_id, bundle, snapshot, now, *, realtime=False, enqueue=None, enqueue_frist_s=None,
                enqueue_bis=None):
        room = self.rooms.get((market, room_id))
        if room is None:
            raise PermissionError("room_not_open")
        return room.convert(bundle, snapshot, now, realtime=realtime, enqueue=enqueue, enqueue_frist_s=enqueue_frist_s,
                            enqueue_bis=enqueue_bis)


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


# NUR-EULER-0637: vier getrennte Zustaende. Die lokale Sperre ist nie ein Euler-Fehler.
ZUSTAENDE = ("lokale_startsperre", "euler_ungeprueft", "euler_abgelehnt", "verbunden")
ZUSTAND_TEXT = {
    "lokale_startsperre": "Lokale Startsperre (GESPERRT.txt oder keine Freigabe), Euler nicht kontaktiert",
    "euler_ungeprueft": "Euler ungeprüft (nicht kontaktiert oder ohne belegte Antwort)",
    "euler_abgelehnt": "Euler hat die Verbindung selbst abgelehnt",
    "verbunden": "Mit Euler verbunden",
}


def _zahl(v):
    """nur echte, nicht-negative Ganzzahlen; alles andere ist ungueltig (None)."""
    return v if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else None


def import_abgleich(teile, antworten, *, watch_complete):
    """EULER-QUEUE-0916 Punkt 2 (streng nach Pruefer-B P1 zu 759afdf): Abgleich der gesendeten Teilpakete mit den
    Server-Antworten von /api/sync/live-rooms, JE TEIL GENAU EINE ANTWORT IN DERSELBEN REIHENFOLGE.
    ok (Voraussetzung fuer health_row importiert=True) nur, wenn
      * die Watchlist im ganzen Lauf vollstaendig war (watch_complete is True),
      * jede Antwort ein dict mit "written" ist, ohne "error" und ohne irgendein "*_rejected"-Feld,
      * jeder Zaehler eine echte Ganzzahl >= 0 ist (sonst ungueltig -> nicht ok),
      * fuer jeden Teil angenommen == gesendet gilt (live_ingest verwirft Zeilen ohne Raum still; ein erneut
        gesendetes Duplikat zaehlt 0 und ist damit ebenfalls nicht ok -> degraded, keine falsche Erfassung).
    Liefert zusaetzlich die Raeume (market, room_id) der Teile fuer die Abdeckung. Nur Zaehler, keine Inhalte."""
    teile = list(teile) if isinstance(teile, (list, tuple)) else []
    antworten = list(antworten) if isinstance(antworten, (list, tuple)) else []
    gesendet = {"events": 0, "metrics": 0}
    angenommen = {"events": 0, "metrics": 0}
    raeume = set()
    fehler = []
    if not teile or len(antworten) != len(teile):
        fehler.append("antworten_anzahl")
    for i, teil in enumerate(teile):
        if not isinstance(teil, dict):
            fehler.append("teil_ungueltig")
            continue
        for k in ("events", "metrics"):
            for row in teil.get(k, ()) or ():
                if isinstance(row, dict):
                    raeume.add((row.get("market"), row.get("room_id")))
        n_teil = {k: len(teil.get(k, ()) or ()) for k in ("events", "metrics")}
        for k in n_teil:
            gesendet[k] += n_teil[k]
        a = antworten[i] if i < len(antworten) else None
        if not isinstance(a, dict) or not isinstance(a.get("written"), dict) or "error" in a \
                or any(str(key).endswith("_rejected") for key in a):
            fehler.append("antwort_ungueltig")
            continue
        for k in n_teil:
            w = a["written"].get(k, 0)
            if _zahl(w) is None:
                fehler.append("zaehler_ungueltig")
                continue
            angenommen[k] += w
            if w != n_teil[k]:
                fehler.append("teilimport")
    ok = watch_complete is True and not fehler and sum(gesendet.values()) >= 1
    return {"ok": ok, "gesendet": gesendet, "angenommen": angenommen, "fehler": sorted(set(fehler)),
            "raeume": sorted(r for r in raeume if all(isinstance(x, str) for x in r))}


def sperrgrund(control_dir):
    """Art der Euler-Sperre im eigenen Kontrollordner, nur lesend, FAIL-CLOSED (Pruefer A/B, Codex zu c848774):
    * "euler_halt": jeder automatische Halt, also eine GESPERRT.txt, die euler_sperren() geschrieben hat (Kopfzeile
      "Euler <Zeit>: <Grund>", jeder feste Grund oder Zustand), ein Halt im Versuchsbuch (versuche.json.halt oder
      pruefung_noetig) oder ein Lesefehler.
    * "lokal": nur eine von Hand angelegte GESPERRT.txt ohne automatischen Halt.
    * None: keine Sperre.
    Keine Inhalte nach aussen."""
    from pathlib import Path
    try:
        ordner = Path(control_dir)
        buch = VersuchsBuch(ordner / "versuche.json")
        if buch.halt.exists():
            return "euler_halt"
        if not buch.path.exists():
            return "euler_halt"  # Codex/Pruefer-B P2/P3 (d65b94d): fehlendes Buch = kein Versuch moeglich -> Sperre
        try:
            if buch._lesen()["pruefung_noetig"]:
                return "euler_halt"
        except Exception:
            return "euler_halt"  # unlesbares Buch: fail-closed
        for f in ordner.iterdir():
            if f.name.casefold() == "gesperrt.txt":
                if not f.is_file():
                    return "euler_halt"
                text = f.read_text(encoding="utf-8", errors="strict")
                kopf = text.splitlines()[:1]
                # Pruefer-B P3: leere Datei (z. B. Schreibfenster von euler_sperren) gilt als automatischer Halt
                if not text.strip() or (kopf and re.match(r"^Euler \S+: [a-z0-9_]{1,40}$", kopf[0])):
                    return "euler_halt"
                return "lokal"
    except (OSError, ValueError):
        return "euler_halt"  # Lesefehler (Scanner, Sync, Rechte): nie Rueckweg
    return None


def health_row(market, zustand, now_ms, *, importiert=False, abdeckung=None, grund=None, last_success_ms=None,
               sperre=None):
    """ENTWURF (EULER-WERT-0901 Punkt 4): eigene Zustandsmeldung fuer /api/sync/live-rooms (health[]),
    service "room_euler". Abbildung: verbunden UND Import angenommen (importiert=True) -> ok;
    verbunden ohne angenommenen Import -> degraded "kein_import" (Pruefer-2 P1: Verbindung ist noch keine Erfassung);
    euler_abgelehnt -> blocked; euler_ungeprueft -> degraded; lokale_startsperre -> degraded "lokale_startsperre"
    (kein Euler-Fehler, aber die Erfassung laeuft nicht; Pruefer-2 P3). Keine Personendaten, nur feste Gruende."""
    if market not in ("DE", "FR") or zustand not in ZUSTAENDE:
        raise ValueError("invalid_health")
    # Pruefer-B P2 (7b31b43): ok fuer den MARKT nur, wenn alle zugeteilten Raeume einen angenommenen Import haben.
    # abdeckung = (raeume_mit_import, raeume_zugeteilt); ohne Angabe nie ok.
    voll = (isinstance(abdeckung, tuple) and len(abdeckung) == 2
            and all(isinstance(x, int) and not isinstance(x, bool) for x in abdeckung)
            and 1 <= abdeckung[1] == abdeckung[0])
    erfasst = zustand == "verbunden" and importiert is True and voll
    if erfasst:
        state, kind = "ok", None
    elif zustand == "verbunden" and importiert is True:
        state, kind = "degraded", "teilabdeckung"
    elif zustand == "verbunden":
        state, kind = "degraded", "kein_import"
    elif zustand == "euler_abgelehnt":
        state = "blocked"
        kind = grund if isinstance(grund, str) and re.fullmatch("[a-z0-9_]{1,40}", grund) else zustand
        if kind == "lokale_startsperre":  # Pruefer-B P3: ein blocked darf nie wie die lokale Sperre aussehen
            kind = "euler_abgelehnt"
    elif zustand == "lokale_startsperre" and sperre == "euler_halt":
        # Pruefer-B P2: Halt NACH einer Euler-Ablehnung bleibt eine Sperre (sonst ueberschreibt der naechste Lauf
        # die blocked-Zeile und die Anzeige faellt auf room_ws zurueck)
        state, kind = "blocked", "euler_halt"
    elif zustand == "lokale_startsperre" and sperre == "lokal":
        # Codex/Pruefer-A P2: fester Grund, unabhaengig vom durchgereichten grund (Rueckweg in der Anzeige)
        state, kind = "degraded", "lokale_startsperre"
    elif zustand == "lokale_startsperre":
        # d65b94d-Befunde: Sperrart unbekannt (nicht mitgegeben) -> nie Rueckweg
        state, kind = "blocked", "sperre_unbekannt"
    else:
        state = "degraded"
        kind = grund if isinstance(grund, str) and re.fullmatch("[a-z0-9_]{1,40}", grund) else zustand
    success = now_ms if erfasst else last_success_ms
    return dict(service="room_euler", market=market, state=state,
                last_success_at=iso(success) if success else None,
                last_error_at=None if erfasst else iso(now_ms), last_error_kind=kind, reported_at=iso(now_ms))


# Schliesscodes ohne Ablehnung (Abgleich Agent 04, BEFUND_EULER_WS_2026-12-23.md 6.8)
NORMALES_ENDE = frozenset({1000, 4005, 4404})


class LokaleStartsperre(PermissionError):
    zustand = "lokale_startsperre"


class EulerNichtVersucht(PermissionError):
    """Lokale Vorbedingung fehlt (leere Watchlist, kein Versuch frei): Euler wurde nicht kontaktiert."""
    zustand = "euler_ungeprueft"


class EulerUngeprueft(RuntimeError):
    """Verbindung kam nicht zustande, ohne dass Euler selbst eine Ablehnung belegt hat."""
    zustand = "euler_ungeprueft"


# ANBIETERFEHLER-0445 (Bauleitung 26.12.): feste Regelklassen der Statuspruefung. Nur Klasse, Gruppe, Feldname aus
# fester Liste, Ebene, Werttyp und Laenge werden lokal festgehalten, nie Werte, IDs oder Rohtext.
STATUS_KLASSEN = ("status_state_unbekannt", "status_code_unbekannt", "fehlertyp", "disconnect_ohne_ende",
                  "feld_error", "feld_5xx", "text_serverfehler", "steuer_data", "wartung_state", "wartung_data",
                  "wartung_fehlertext", "steuer_fehlertext")
STATUS_GRUPPEN = ("status", "disconnect", "fehlertyp", "heartbeat", "workerInfo", "webcast", "rahmen", "sonstige")
STATUS_FELDER = ("code", "status", "status_code", "statusCode", "httpStatus", "errorCode", "error", "errorMessage",
                 "state", "reason", "message", "data", "statusText", "detail", "listeneintrag", "typ", "sonstiges")
# NUR DIAGNOSE (status_voruebergehend): eindeutig intern sind Meldungen, mit denen der Anbieter einen Serverfehler nennt.
# Ueber den Halt entscheidet seit der Regel der Bauleitung 26.12. UNKLAR_OHNE_ABLEHNUNG (weiter unten).
# Eindeutig intern und voruebergehend sind nur Meldungen, mit denen der Anbieter selbst einen Serverfehler nennt:
# ein 5xx-Status (Serverseite, laut HTTP-Semantik kein Fehler der Anfrage) bzw. der Text internal/system/server
# error in einem Status- oder Steuerfeld. Alle anderen Klassen (unbekannter Zustand oder Code, Fehlertyp ohne
# belegte Ursache, Abriss ohne Ende, Fehlerfeld) sind nicht eindeutig und halten wie bisher.
VORUEBERGEHEND = frozenset({"feld_5xx", "text_serverfehler"})
_SERVERTEXT = r"(?i)(?:internal|system|server)[ _-]?error"
_STATUSARTIG = frozenset({"code", "status", "status_code", "statusCode", "httpStatus", "errorCode", "state",
                          "statusText", "listeneintrag"})
_TEXTARTIG = _STATUSARTIG | {"error", "errorMessage", "reason", "message", "detail"}


def _statusgruppe(typ):
    if typ == "room.status":
        return "status"
    if typ == "tiktok.disconnect":
        return "disconnect"
    if typ in ("error", "room.error", "decodeError"):
        return "fehlertyp"
    if typ in ("heartbeat", "workerInfo"):
        return typ
    if isinstance(typ, str) and (typ.startswith("Webcast") or typ == "roomInfo"):
        return "webcast"
    return "rahmen" if typ is None else "sonstige"


def _merk(diag, bedingung, klasse, typ, feld, ebene, wert):
    """Setzt nichts selbst: liefert die Bedingung und merkt sich nur die ERSTE ausloesende Regel."""
    if not bedingung or diag is None:
        return bool(bedingung)
    text = str(wert) if type(wert) in (str, int) else ""
    # Umdeutung nur in Status- bzw. Fehlerfeldern (nie z. B. in heartbeat-data oder freien Feldern)
    if feld in _STATUSARTIG and re.fullmatch(r"5\d\d", text.strip()):
        klasse = "feld_5xx"                    # der 5xx macht den Code unbekannt: gleiche, eindeutige Klasse
    elif (feld in _TEXTARTIG and klasse not in ("fehlertyp", "disconnect_ohne_ende")
          and re.search(_SERVERTEXT, text)):
        klasse = "text_serverfehler"
    diag["klassen"].add(klasse)
    if "klasse" not in diag:
        diag.update(klasse=klasse, gruppe=_statusgruppe(typ), feld=feld if feld in STATUS_FELDER else "sonstiges",
                    ebene=max(0, min(int(ebene), 11)),
                    werttyp="text" if type(wert) is str else "zahl" if type(wert) is int else
                    "struktur" if isinstance(wert, (dict, list)) else "keiner",
                    laenge=min(len(text), 64))
    return True


class EulerAnbieterFehler(EulerUngeprueft):
    """anbieter_fehler mit fester Regelklasse (nur lokal). Nach aussen bleibt der Grund anbieter_fehler."""
    def __init__(self, diag):
        super().__init__("anbieter_fehler")
        klassen = frozenset(diag.get("klassen") or ())
        self.diagnose = {k: diag[k] for k in ("klasse", "gruppe", "feld", "ebene", "werttyp", "laenge", "nutzdaten")
                         if k in diag}
        self.voruebergehend = bool(klassen) and klassen <= VORUEBERGEHEND
        self.diagnose["voruebergehend"] = self.voruebergehend


class EulerAbgelehnt(RuntimeError):
    """Euler hat mit eigenem HTTP-Status oder Schliesscode abgelehnt."""
    zustand = "euler_abgelehnt"


def zustand(exc_or_result):
    """Zustand aus Ergebnis oder Ausnahme von probe(); unbekannte Fehler gelten als ungeprueft."""
    if isinstance(exc_or_result, dict):
        return exc_or_result.get("zustand", "euler_ungeprueft")
    return getattr(exc_or_result, "zustand", "euler_ungeprueft")


# TEXTREGEL-B (Entscheidung Oberchat 26.12., gestuetzt auf Nesips Regel; Bauleitung ohne Einwand, ueber 00):
# Dauerhalt (ablehnungshinweis) NUR bei
#   (a) festen Codes in Status- oder Codefeldern bzw. als Schliesscode: ABLEHNUNGS_CODES;
#   (b) einer festen, kurzen Satzliste eindeutiger Ablehnungen (ganze Wendungen, keine Wortnaehe).
# Jeder andere Fehlertext in Steuerdaten ist unklar: Versuch endet, Alarm, kein Dauerhalt, Raum nie wieder.
ABLEHNUNGS_CODES = frozenset({401, 403, 429, 4401, 4403, 4429, 4030004})
_ABLEHNUNG_SAETZE = re.compile(
    r"(?i)\b(?:unauthori[sz]ed|forbidden|access[ _-]?denied"
    r"|invalid[ _-]?credentials|invalid[ _-]?api[ _-]?key|invalid[ _-]?token|token[ _-]?expired"
    r"|authentication[ _-]?(?:failed|required)|device[ _-]?blocked|rate[ _-]?limit[ _-]?exceeded"
    r"|too[ _-]?many[ _-]?requests)\b")
# Captcha, Verifikation und Logout stehen nicht mehr hier, sondern in _risikosignal (eigene Wendungen, out64)
# Sonstiger Fehlertext in Steuer-Textfeldern (state/reason/message): UNKLAR, nie Dauerhalt (TEXTREGEL-B).
# Auch ein reiner Zahlentext gehoert dazu (ein Code zaehlt nur in einem Status-/Codefeld).
# out63 Punkt 6: allgemeine Fehlerwoerter (rejected, throttled, restricted, suspended ...) ebenfalls unklar
_STEUER_FEHLERTEXT = re.compile(r"(?i)error|fail|exception|denied|refused|invalid|expired|blocked|banned"
                                r"|unauthori|verif|required|revoked|\bbad\b|rejected|throttled|restricted"
                                r"|suspended|\A\s*\d+\s*\Z")
_KEIN_FEHLER = re.compile(r"(?i)\b(?:no|0)\s+(?:errors?|failures?|exceptions?)\b"
                          r"|\b(?:errors?|failures?|exceptions?)\s*[:=]\s*0\b")


def _sonstiger_fehlertext(wert) -> bool:
    """Unklar-Merkmal (nie Halt): Fehlertext ausserhalb der Satzliste; verneinte Formen ("no errors") zaehlen nicht."""
    return bool(_STEUER_FEHLERTEXT.search(_KEIN_FEHLER.sub("", str(wert))))


# out63 Punkt 1 / out64 / Bauleitung BEFUND_905981A_0802: Nesips Betreiberregel "Captcha, 4030004, Verifikation,
# Logout = sofort Stopp". Gewertet werden ganze, eindeutige Wendungen, keine Teiltreffer ("mycaptchaWorker" nicht,
# "captcha required"/"captchaRequired" schon). Der Text wird zweifach normalisiert (mit und ohne camelCase-Trennung,
# klein, jedes Nicht-Buchstaben-/Nicht-Ziffern-Zeichen als Leerzeichen), damit auch cAPTCHARequired erkannt wird.
# Aufgehoben wird ein Treffer durch eine Verneinung direkt davor (no, not, kein ...) oder ein positives Ergebnis
# bzw. false direkt danach ("captcha passed", "logout=false"). 4030004 hat als Code immer Vorrang.
_RISIKO_CODE = re.compile(r"(?<!\d)4030004(?!\d)")   # ohne Ziffernnachbarn: keine Teilfolge einer langen Raumnummer
_RISIKO_WORT = r"required|needed|failed|pending|expired|requested"
_RISIKO_CAPTCHA = re.compile(r"(?<![a-z0-9])(?:re ?)?captchas?(?: ?(?:" + _RISIKO_WORT +
                             r"|challenge|error|invalid|detected|triggered|blocked))?(?![a-z0-9])")
_RISIKO_VERIF = re.compile(r"(?<![a-z0-9])(?:verification|verify)(?: ?(?:" + _RISIKO_WORT + r"))?(?![a-z0-9])")
_RISIKO_VERIF_WORT = re.compile(r"(?<![a-z0-9])(?:" + _RISIKO_WORT + r")(?![a-z0-9])")
_RISIKO_LOGGED_OUT = re.compile(r"(?<![a-z0-9])logged ?out(?![a-z0-9])")
# "logout" allein nur als Zustand: am Feldende oder mit einem Zustandswort danach ("logout button enabled" nicht)
_RISIKO_LOGOUT = re.compile(r"(?<![a-z0-9])log ?out(?=\Z| (?:required|forced|detected|triggered|occurred)"
                            r"(?![a-z0-9]))")
_VERNEINUNG = frozenset({"no", "not", "kein", "keine", "keinen", "nicht", "never"})
_POSITIV = frozenset({"passed", "solved", "success", "successful", "ok", "valid", "cleared", "completed",
                      "false", "0"})


def _aufgehoben(s, anfang, ende) -> bool:
    davor = s[:anfang].split()
    danach = s[ende:].split()
    return bool(davor and davor[-1] in _VERNEINUNG) or bool(danach and danach[0] in _POSITIV)


def _risiko_in(s) -> bool:
    for muster in (_RISIKO_CAPTCHA, _RISIKO_LOGGED_OUT, _RISIKO_LOGOUT):
        for m in muster.finditer(s):
            if not _aufgehoben(s, m.start(), m.end()):
                return True
    # Verifikation: zusammen mit einem Risikowort im selben TEILSATZ (out65 Punkt 3; s ist bereits ein Teilsatz),
    # Abstand egal. Eine Verneinung irgendwo im Teilsatz hebt den Treffer auf ("verification not required").
    if _RISIKO_VERIF.search(s) and _RISIKO_VERIF_WORT.search(s) and not (_VERNEINUNG & set(s.split())):
        for m in _RISIKO_VERIF.finditer(s):
            if _aufgehoben(s, m.start(), m.end()):
                continue
            if any(x in m.group() for x in _RISIKO_WORT.split("|")):
                return True                            # Risikowort direkt angehaengt (verification required)
            for w in _RISIKO_VERIF_WORT.finditer(s):
                if not _aufgehoben(s, w.start(), w.end()):
                    return True
    return False


_TEILSATZ = re.compile(r"[.;,!?\r\n]+")


def _normalformen(text):
    """Je Teilsatz zwei Formen: mit camelCase-Trennung und ohne (nur klein), Nicht-Alphanumerisches als Leerzeichen."""
    for teil in _TEILSATZ.split(text):
        getrennt = re.sub(r"[^a-z0-9]+", " ", re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", teil).casefold()).strip()
        roh = re.sub(r"[^a-z0-9]+", " ", teil.casefold()).strip()
        yield getrennt
        yield roh


def _risikosignal(text) -> bool:
    if type(text) is not str:
        return False
    if _RISIKO_CODE.search(text):
        return True
    return any(_risiko_in(form) for form in _normalformen(text))


def _risikoflag(name) -> bool:
    """out65 Punkt 2: Feldname eines Flags, doppelt normalisiert wie Texte. Bei Flags genuegt der Name allein
    (verification, verify, captcha, logout), sofern nicht verneint oder positiv ergaenzt (verificationPassed)."""
    if type(name) is not str or not name:
        return False
    if _risikosignal(name):
        return True
    for form in _normalformen(name):
        for m in _RISIKO_VERIF.finditer(form):
            if not _aufgehoben(form, m.start(), m.end()):
                return True
    return False


def _wahr(wert) -> bool:
    """out64 Punkt 2: Flagwert gesetzt (true, 1, "true", "yes", "1"); false/0/leer nicht."""
    if wert is True:
        return True
    if type(wert) is int:
        return wert == 1
    return type(wert) is str and wert.strip().casefold() in ("true", "yes", "1")


_RETRY_NAMEN = frozenset({"retry-after", "retry_after", "retryafter"})


def _wartezeit(wert) -> bool:
    """Bauleitung: eine Wartezeit (retry-after) ist eine echte Ablehnung, Vorrang vor positivem Text.
    out65 Punkt 1: nur eine echte, endliche Zahl > 0 (auch als Zahltext) oder ein HTTP-Datum in der Zukunft.
    "0.0", "00", "-1", "abc", nan/inf sind keine Wartezeit."""
    import math
    if isinstance(wert, bool):
        return False
    if type(wert) in (int, float):
        return math.isfinite(wert) and wert > 0
    if type(wert) is not str or not wert.strip() or len(wert) > 64:
        return False
    text = wert.strip()
    try:
        zahl = float(text)
    except ValueError:
        zahl = None
    if zahl is not None:
        return math.isfinite(zahl) and zahl > 0
    try:
        from email.utils import parsedate_to_datetime
        datum = parsedate_to_datetime(text)
    except (TypeError, ValueError, IndexError, OverflowError):
        return False
    if datum is None or datum.tzinfo is None:
        return False
    return datum > datetime.now(timezone.utc)


# out63 Punkt 5: ein Satz der Liste zaehlt nicht, wenn er verneint ist ("no ..."/"not ...") oder direkt danach
# ": false" bzw. "=false" folgt. Gilt NUR fuer die Satzliste, nie fuer die vier Risiko-Signale.
_VERNEINT_DAVOR = re.compile(r"(?i)\b(?:no|not)\s+\Z")
_FALSCH_DANACH = re.compile(r"(?i)\s*[:=]\s*false\b")


def _ablehnungstext(text):
    """Risiko-Signale (immer) und feste Satzliste (b, ohne Verneinung), in jedem Text; Codes gehoeren zu
    _ablehnungscode (nur in Status-/Codefeldern)."""
    if type(text) is not str:
        return False
    ohne_url = re.sub(r"""(?i)(?:wss?|https?)://[^\s"',}]+""", "", text)
    if _risikosignal(ohne_url):
        return True
    for m in _ABLEHNUNG_SAETZE.finditer(ohne_url):
        if (_VERNEINT_DAVOR.search(ohne_url[:m.start()]) or _FALSCH_DANACH.match(ohne_url, m.end())
                or _aufgehoben(re.sub(r"[^a-z0-9]+", " ", ohne_url[m.end():].casefold()), 0, 0)):
            continue
        return True
    return False


def _ablehnungscode(wert):
    """(a): fester Code als Zahl oder reiner Ziffern-Text; nur fuer Status-/Codefelder bzw. Schliesscodes."""
    if type(wert) is int and not isinstance(wert, bool):
        return wert in ABLEHNUNGS_CODES
    return type(wert) is str and wert.strip().isdigit() and len(wert.strip()) <= 9 and int(wert) in ABLEHNUNGS_CODES


def _empfangsframe(raw):
    """Ein Decoderfehler darf seinen Originaltext nicht in der Ausnahmekette behalten."""
    try:
        return json.loads(raw)
    except (ValueError, TypeError, RecursionError):
        pass
    del raw
    raise EulerUngeprueft("invalid_status")


def _wartungsstatus(obj, typ, statusfelder, fehlerfelder, textfelder, diag=None):
    """Heartbeat und Worker-Metadaten. Nur Steuerfelder prüfen, keine Messwerte."""
    # Der Socket begrenzt das Frame auf 1 MB. Iterativ in nur einem Durchgang
    # verarbeiten, unabhängig von der Anzahl erfolgreicher Worker.
    offen = [(obj, 0, "data", False)]
    felder = set((*statusfelder, *fehlerfelder, *textfelder, "data", "statusText", "detail"))
    metadaten = {"metrics", "timestamps", "samples", "values", "viewercount", "counters", "measurements",
                 "statistics", "stats", "regions", "versions", "workerids", "tags"}
    fehler = False
    while offen:
        wert, tiefe, name, struktur = offen.pop()
        if isinstance(wert, (dict, list)):
            if name in fehlerfelder + ("errorCode",):
                fehler |= _merk(diag, True, "feld_error", typ, name, tiefe, wert)
            if isinstance(wert, list):
                for teil in wert:
                    if isinstance(teil, (dict, list)) or struktur or name == "data":
                        offen.append((teil, tiefe + 1, name, struktur))
                continue
            for feld, teil in wert.items():
                if tiefe == 0 and feld == "messages":
                    continue  # Einzelmeldungen prüft _kontrollstatus ihrem Typ entsprechend.
                if feld in felder:
                    # "data" ist transparent, auch innerhalb eines Statusobjekts.
                    offen.append((teil, tiefe + 1, feld, struktur or feld != "data"))
                elif isinstance(teil, (dict, list)):
                    # Struktur unabhängig vom Namen lesen. Nur explizite Messlisten
                    # verlieren den Statuskontext für ihre skalaren Einträge.
                    pruefen = feld.casefold() not in metadaten and (
                        struktur or feld.casefold() in ("connection", "transport", "response", "cause"))
                    offen.append((teil, tiefe + 1, "listeneintrag", pruefen))
            continue
        if wert is None or wert is False or wert == "":
            continue
        if tiefe > 11:
            raise EulerUngeprueft("invalid_status")
        if wert is True and name == "listeneintrag":
            continue  # Verbindungsindikator, niemals ein Raum- oder Erfolgsbeleg.
        if type(wert) not in (str, int):
            raise EulerUngeprueft("invalid_status")
        # out57 Punkt 2: heartbeat/workerInfo mit derselben (engen) Zugangsregel wie die Steuerdaten
        # out63 Punkt 4: Zahlen nur direkt unter Statusschluesseln (nie als listeneintrag, z. B. connection: [403])
        if _ablehnungstext(wert) or (name in statusfelder + ("errorCode",) and _ablehnungscode(wert)):
            raise EulerUngeprueft("ablehnungshinweis")
        text = str(wert).strip().lower()
        if name in fehlerfelder + ("errorCode",):
            fehler |= _merk(diag, text != "0", "feld_error", typ, name, tiefe, wert)
        elif name in statusfelder + ("state", "statusText", "listeneintrag"):
            fehler |= _merk(diag, text not in ("0", "200", "ok", "success", "ready", "healthy", "active", "online",
                                                 "running", "connecting", "connected", "ping", "pong"),
                            "wartung_state", typ, name, tiefe, wert)
        elif name == "data":
            fehler |= _merk(diag, typ != "heartbeat" or not re.fullmatch(r"[0-9]{10,16}|ping|pong", text),
                            "wartung_data", typ, name, tiefe, wert)
        elif re.search(r"(?:error|fail(?:ed|ure)?|exception|unknown[ _-]?status)",
                       re.sub(r"\b(?:no|0)\s+(?:errors?|failures?|exceptions?)\b"
                              r"|\b(?:errors?|failures?|exceptions?)\s*[:=]\s*0\b", "", text)) or (
                name in textfelder and _sonstiger_fehlertext(text)):
            # TEXTREGEL-B: sonstiger Fehlertext (z. B. "auth expired") ist unklar, nie Dauerhalt
            fehler |= _merk(diag, True, "wartung_fehlertext", typ, name, tiefe, wert)
    return fehler


def _kontrollstatus(frame):
    """Vor der Ereignisverarbeitung alle Steuerdaten sichten. Keine Nutzdaten protokollieren.
    out56 Punkt 1: ein Formfehler (invalid_status) verdeckt nie eine Ablehnung. Erst wenn die GANZE Struktur kein
    Ablehnungsmerkmal traegt, gilt der Formfehler."""
    try:
        _kontrollstatus_innen(frame)
    except EulerUngeprueft as fehler:
        if str(fehler) == "invalid_status" and _ablehnung_rahmen(frame):
            raise EulerUngeprueft("ablehnungshinweis") from None
        raise


_STEUERTYPEN = ("room.status", "error", "room.error", "tiktok.disconnect", "decodeError")


def _ablehnung_rahmen(frame) -> bool:
    """Ganze Struktur: Rahmen ohne 'messages', jede Meldung (Nutzdaten nur Huelle, nie Raum- oder Chattexte).
    Steuerdaten und Rahmen auch mit dem Zugangsmuster (out56 Punkt 2). Zu gross: keine Ablehnung (unklar)."""
    try:
        if not isinstance(frame, dict):
            return _ablehnung_tief(frame, zugang=True, bei_grenze=False)
        if _ablehnung_tief({k: v for k, v in frame.items() if k != "messages"}, zugang=True, bei_grenze=False):
            return True
        meldungen = frame.get("messages")
        for m in (meldungen if isinstance(meldungen, list) else [meldungen]):
            if not isinstance(m, dict):
                if _ablehnung_tief(m, zugang=True, bei_grenze=False):
                    return True
                continue
            typ = m.get("type")
            nutz = isinstance(typ, str) and (typ.startswith("Webcast") or typ == "roomInfo")
            teil = {k: v for k, v in m.items() if not (nutz and k == "data")}
            if _ablehnung_tief(teil, zugang=typ in _STEUERTYPEN + ("heartbeat", "workerInfo"), bei_grenze=False,
                               nur_felder=nutz):
                return True
    except Exception:                                  # noqa: BLE001 - Suche darf nie selbst scheitern
        return False
    return False


def _kontrollstatus_innen(frame):
    if not isinstance(frame, dict):
        raise EulerUngeprueft("invalid_status")
    messages = frame.get("messages", [])
    if not isinstance(messages, list) or not all(isinstance(msg, dict) for msg in messages):
        raise EulerUngeprueft("invalid_status")
    fehler = False
    # ANBIETERFEHLER-0445: erste ausloesende Regel und alle Klassen dieses Rahmens (nur lokal, ohne Werte)
    diag = {"klassen": set(), "nutzdaten": any(isinstance(m.get("type"), str) and (
        m["type"].startswith("Webcast") or m["type"] == "roomInfo") for m in [frame, *messages])}
    enden = ("ended", "disconnected", "offline", "closed", "stopped", "not_live")
    statusfelder = ("code", "status", "status_code", "statusCode", "httpStatus", "errorCode")
    fehlerfelder = ("error", "errorMessage")
    textfelder = ("state", "reason", "message")
    for msg in [frame, *messages]:
        typ = msg.get("type")
        # out51 Punkt 1: zuerst die ganze Steuerstruktur auf Ablehnung pruefen (auch Listen und Statuslisten),
        # erst danach invalid_status/anbieter_fehler. Nutzdaten (Webcast, roomInfo) nur auf der Huelle, nie Raumtexte;
        # out63 Punkt 3: heartbeat/workerInfo laufen durch denselben Vorlauf (Satzliste und Risiko-Signale in jedem
        # Text, Codes nur unter Statusschluesseln; Messreihen ausgenommen). Eine zu grosse Wartungsmeldung ist hier
        # kein Formfehler (bei_grenze=False); ihre Felder prueft danach _wartungsstatus wie bisher.
        wartung = typ in ("heartbeat", "workerInfo")
        nutz = isinstance(typ, str) and (typ.startswith("Webcast") or typ == "roomInfo")
        if _ablehnung_tief({k: v for k, v in msg.items() if k != "messages" and not (nutz and k == "data")},
                           nur_felder=nutz, bei_grenze=False if wartung else None):
            raise EulerUngeprueft("ablehnungshinweis")
        if typ is not None and not isinstance(typ, str):
            raise EulerUngeprueft("invalid_status")
        if typ in ("heartbeat", "workerInfo"):
            fehler |= _wartungsstatus(msg, typ, statusfelder, fehlerfelder, textfelder, diag)
            continue
        steuerung = typ in ("room.status", "error", "room.error", "tiktok.disconnect", "decodeError")
        nutzdaten = isinstance(typ, str) and (typ.startswith("Webcast") or typ == "roomInfo")
        disconnect = typ == "tiktok.disconnect"
        ende_belegt = False
        data = msg.get("data")
        if typ in ("error", "room.error", "decodeError"):
            fehler |= _merk(diag, True, "fehlertyp", typ, "typ", 0, None)
        if typ == "room.status" and (not isinstance(data, dict) or data.get("state") not in
                ("connecting", "connected", *enden)):
            fehler |= _merk(diag, True, "status_state_unbekannt", typ, "state", 1,
                            data.get("state") if isinstance(data, dict) else data)
        # Nur die Huelle und Steuerdaten lesen, niemals Chat- oder Raumtexte als Fehler deuten.
        obj = msg
        felder = statusfelder + fehlerfelder + (textfelder if steuerung else ())
        # Ebene 0 ist die Huelle, danach hoechstens zehn data-Objekte.
        for tiefe in range(11):
            for name in felder:
                value = obj.get(name)
                if value is None or value is False or value == "":
                    continue
                if type(value) not in (str, int):
                    if nutzdaten:
                        # Strukturierte Nutzfelder sind kein Fehlercode. Explizite Codes
                        # auf der Huelle behalten dennoch Vorrang vor den Ereignissen.
                        if isinstance(value, list) and any(
                                _ablehnungstext(v) or (name in statusfelder and _ablehnungscode(v)) for v in value):
                            raise EulerUngeprueft("ablehnungshinweis")
                        continue
                    raise EulerUngeprueft("invalid_status")
                if _ablehnungstext(value) or (name in statusfelder and _ablehnungscode(value)):
                    raise EulerUngeprueft("ablehnungshinweis")
                if steuerung and name in textfelder and _sonstiger_fehlertext(value):
                    fehler |= _merk(diag, True, "steuer_fehlertext", typ, name, tiefe, value)
                if name in ("error", "errorMessage", "errorCode") and value not in (0, "0"):
                    fehler |= _merk(diag, True, "feld_error", typ, name, tiefe, value)
                if typ == "room.status" and name in statusfelder:
                    # Nur ein nachgewiesenes Ende darf einen raumbezogenen 404 tragen.
                    beendet = isinstance(data, dict) and data.get("state") in enden
                    if (str(value) not in ("0", "200", "ok", "connecting", "connected", *enden)
                            and not (beendet and str(value) in ("404", "1000", "4005", "4404"))):
                        fehler |= _merk(diag, True, "status_code_unbekannt", typ, name, tiefe, value)
                if disconnect and name in textfelder + statusfelder:
                    if value in enden:
                        ende_belegt = True
                    elif name in statusfelder and str(value) in ("1000", "4005", "4404"):
                        ende_belegt = True
                    elif name in ("message", "reason") and re.fullmatch(
                            r"normal[ _-]clos(?:ure|e)", str(value).strip(), re.I):
                        # Begleittext allein ist kein Endebeleg.
                        pass
                    elif name in textfelder or value not in (0, "0", 200, "200"):
                        fehler |= _merk(diag, True, "disconnect_ohne_ende", typ, name, tiefe, value)
                if name in statusfelder and re.fullmatch(r"5\d\d", str(value)):
                    fehler |= _merk(diag, True, "feld_5xx", typ, name, tiefe, value)
                if (steuerung or name in statusfelder) and re.search(
                        r"(?i)(?:internal|system|server)[ _-]?error", str(value)):
                    fehler |= _merk(diag, True, "text_serverfehler", typ, name, tiefe, value)
            if not steuerung and (tiefe or nutzdaten):
                break
            obj = obj.get("data")
            if not isinstance(obj, dict):
                if steuerung and obj is not None:
                    if _ablehnungstext(obj):
                        raise EulerUngeprueft("ablehnungshinweis")
                    if obj not in enden:
                        fehler |= _merk(diag, True, "steuer_data", typ, "data", tiefe + 1, obj)
                    elif disconnect:
                        ende_belegt = True
                break
        else:
            raise EulerUngeprueft("invalid_status")
        if disconnect and not ende_belegt:
            fehler |= _merk(diag, True, "disconnect_ohne_ende", typ, "typ", 0, None)
    if fehler:
        raise EulerAnbieterFehler(diag)
    if "messages" not in frame and frame.get("type") not in ("heartbeat", "workerInfo"):
        raise EulerUngeprueft("invalid_status")


_MESSREIHEN = frozenset({"metrics", "timestamps", "samples", "values", "viewercount", "counters", "measurements",
                         "statistics", "stats", "regions", "versions", "workerids", "tags"})


def _ablehnung_tief(wert, grenze=20000, *, zugang=False, bei_grenze=None, nur_felder=False):
    """out51: Ablehnungsmerkmal irgendwo in einer Steuerstruktur (Dict/Liste, beliebig verschachtelt). Messreihen
    (gleiche Namen wie in _wartungsstatus) zaehlen nicht. zugang=True: zusaetzlich das Zugangsmuster (out56 P2).
    out56 Punkt 5: zu grosse Struktur ist KEINE Ablehnung, sondern ein unklarer Ausgang (invalid_status, nur der
    Versuch endet); bei_grenze=False liefert stattdessen False (fuer die Suche nach einem Formfehler)."""
    # out58 Punkt 2: zuerst ohne Grenze nur die benannten Status-, Code- und Fehlerfelder im ganzen Baum
    if _ablehnung_felder(wert, zugang, bei_grenze):
        return True
    if nur_felder:
        # out59 Punkt 2: Huelle von Nutzdaten (Webcast, roomInfo) nur ueber benannte Schluessel, nie beliebige
        # Schluessel wie id oder payload
        return False
    # out57 Punkt 3: Breitensuche mit Vorrang. In jedem Objekt zuerst alle Skalare pruefen, erst danach in Listen und
    # Unterobjekte absteigen (FIFO). So verdeckt eine lange Liste nie eine Statusangabe derselben oder hoeheren Ebene.
    from collections import deque
    offen, n, gesehen = deque([wert]), 0, set()      # out59: Zyklen/geteilte Teilbaeume nur einmal

    def treffer(w):
        return _ablehnungstext(w)                     # TEXTREGEL-B: allgemein nur die Satzliste
    while offen:
        w = offen.popleft()
        n += 1
        if n > grenze:
            if bei_grenze is False:
                return False
            raise EulerUngeprueft("invalid_status")
        if isinstance(w, (dict, list)):
            if id(w) in gesehen:
                continue
            gesehen.add(id(w))
        if isinstance(w, dict):
            teile = [v for k, v in w.items() if not (isinstance(k, str) and k.casefold() in _MESSREIHEN)]
        elif isinstance(w, list):
            teile = w
        else:
            if treffer(w):
                return True
            continue
        for v in teile:                                # Skalare dieses Objekts zuerst
            if not isinstance(v, (dict, list)):
                n += 1
                if treffer(v):
                    return True
                if n > grenze:
                    if bei_grenze is False:
                        return False
                    raise EulerUngeprueft("invalid_status")
        offen.extend(v for v in teile if isinstance(v, (dict, list)))
    return False


# out59 Punkt 2: Zahlen zaehlen nur unter Status-/Codeschluesseln, Texte unter Status-/Code- und Textschluesseln
_ZAHL_NAMEN = frozenset(n.casefold() for n in ("code", "status", "status_code", "statusCode", "httpStatus", "errorCode"))
_TEXT_NAMEN = frozenset(n.casefold() for n in ("error", "errorMessage", "state", "reason", "message", "detail",
                                                "statusText"))
_STATUS_NAMEN = _ZAHL_NAMEN | _TEXT_NAMEN
VORLAUF_BUDGET = 200_000


def _ablehnung_felder(wert, zugang=False, bei_grenze=None) -> bool:
    """out58 Punkt 2 / out59: Vorlauf ueber den ganzen Baum, nur benannte Schluessel. Eine Zahl zaehlt nur direkt unter
    einem Status-/Codeschluessel (auch als Listenelement), ein Text unter Status-/Code- oder Textschluesseln. Unter-
    objekte setzen den Schluessel neu (z. B. message.payload.id zaehlt nie). Skalare in Listen ohne solchen Schluessel
    werden uebersprungen. Zyklen und geteilte Teilbaeume nur einmal (id()); Budget VORLAUF_BUDGET Knoten, darueber
    unklar (invalid_status) bzw. False bei bei_grenze=False, nie eine Ablehnung."""
    def treffer(w, name):
        # TEXTREGEL-B: Codes nur unter Status-/Codeschluesseln, die Satzliste unter Status-/Code- und Textschluesseln
        if name in _ZAHL_NAMEN and _ablehnungscode(w):
            return True
        return name in _STATUS_NAMEN and _ablehnungstext(w)
    if not isinstance(wert, (dict, list)):
        return False                                   # ein einzelner Skalar hat keinen benannten Schluessel
    gesehen, n = set(), 0
    offen = [(wert, "")]
    while offen:
        w, name = offen.pop()
        # out60 Punkt 2: Besuchsschluessel ist (Objekt, geerbter Schluessel); dieselbe Liste unter status und unter
        # reason wird je Schluessel einmal ausgewertet
        marke = (id(w), name)
        if marke in gesehen:
            continue
        gesehen.add(marke)
        paare = (((k.casefold() if isinstance(k, str) else ""), v, k) for k, v in w.items()) \
            if isinstance(w, dict) else ((name, x, None) for x in w)   # Listenelemente erben den Schluessel
        for schluessel, v, original in paare:            # out61: einzeln, Pruefung je Element
            if schluessel in _MESSREIHEN:
                continue
            # out64 Punkt 2 / out65 Punkt 2: strukturiertes Risikoflag am ORIGINALNAMEN (userLoggedOut,
            # isCaptchaRequired, verification) mit wahrem Wert
            if isinstance(w, dict) and _risikoflag(original) and _wahr(v):
                return True
            if isinstance(w, dict) and schluessel in _RETRY_NAMEN and _wartezeit(v):
                return True                              # Bauleitung: Wartezeit = echte Ablehnung
            if not (isinstance(v, (dict, list)) or schluessel in _STATUS_NAMEN):
                continue                                 # out61: Skalare ohne benannten Schluessel weder zaehlen
                                                         # noch vormerken (gueltige Frames bis 1 MB laufen durch)
            # out60/out61: gezaehlt wird jedes AUSGEWERTETE Element sofort, Abbruch sofort an der Grenze
            n += 1
            if n > VORLAUF_BUDGET:
                if bei_grenze is False:
                    return False
                raise EulerUngeprueft("invalid_status")
            if isinstance(v, (dict, list)):
                offen.append((v, schluessel))
            elif treffer(v, schluessel):
                return True
    return False


# TEXTREGEL-B: die fruehere Wortnaehe-Regel (Zugangswort plus negatives Wort) ist entfernt.


def _ablehnung_in_kette(exc):
    """Kein Klartext nach aussen. Auch verpackte Sperrsignale vor normalem Ende erkennen."""
    offen, gesehen = [exc], set()
    while offen:
        e = offen.pop()
        if e is None or id(e) in gesehen:
            continue
        gesehen.add(id(e))
        if len(gesehen) > 24:
            return False                               # TEXTREGEL-B: zu lange Kette ist unklar, keine Ablehnung
        for obj in (e, getattr(e, "rcvd", None), getattr(e, "sent", None), getattr(e, "response", None)):
            if obj is None:
                continue
            if _retry_after_im_kopf(getattr(obj, "headers", None)):
                return True                            # out65 Punkt 4: Wartezeit im Handshake (z. B. 503 + 30)
            for name in ("code", "status_code", "status"):
                code = getattr(obj, name, None)
                if isinstance(code, (int, str)) and not isinstance(code, bool) and _ablehnungscode(
                        code if isinstance(code, int) else str(code)):
                    return True                        # TEXTREGEL-B (a): nur feste Codes
            if _ablehnungstext(str(getattr(obj, "reason", "") or "")):
                return True
        if _ablehnungstext(str(e)):
            return True
        offen.extend((e.__cause__, e.__context__))
    return False


def _retry_after_im_kopf(headers) -> bool:
    """Retry-After (Gross/Klein egal) in einem Header-Objekt (dict, websockets Headers); nie selbst scheitern."""
    if headers is None:
        return False
    try:
        paare = list(headers.raw_items()) if hasattr(headers, "raw_items") and not isinstance(headers, dict) \
            else list(headers.items())
    except Exception:                                  # noqa: BLE001 - fremdes Objekt: keine Aussage
        return False
    for paar in paare[:200]:
        if (isinstance(paar, tuple) and len(paar) == 2 and isinstance(paar[0], str)
                and paar[0].strip().casefold() == "retry-after" and _wartezeit(paar[1])):
            return True
    return False


class EulerTransportFehler(EulerUngeprueft):
    """Einzelverbindung ohne HTTP- oder WS-Ablehnung. Kein Wiederholen dieses Raums."""


def einzelraum_fehler(erg):
    return (isinstance(erg, dict) and erg.get("zustand") == "euler_ungeprueft"
            and erg.get("ende") in (None, "normal_1000", "normal_4005", "normal_4404")
            and erg.get("grund") in ("transport_ohne_code", "kein_raumbeleg", "raum_gewechselt",
                                    "raum_beendet", "raum_getrennt", "antwort_unlesbar")
            and erg.get("raumbeleg") is False) or anbieter_voruebergehend(erg)


# Unklare Ausgaenge eines Raumversuchs ohne jede Ablehnung (Regel der Bauleitung 26.12.): nur der Versuch endet
# wrong_schema gehoert bewusst NICHT dazu: eine andere Schemaversion ist kein unklarer Einzelfall, sondern eine
# belegte Unvertraeglichkeit, die jeden weiteren Raum ebenso traefe (Halt wie bisher, test_zoe_euler_0700).
UNKLAR_OHNE_ABLEHNUNG = frozenset({"anbieter_fehler", "invalid_status", "source_stop_unknown", "verbindung_io"})


def anbieter_voruebergehend(erg):
    """Unklarer Ausgang ohne Ablehnung (UNKLAR_OHNE_ABLEHNUNG, Merkmal voruebergehend aus euler_einmal): beendet nur
    den laufenden Versuch, kein Dauerhalt. Das Versuchsbuch behaelt den Raum (kein zweiter Versuch desselben Raums)."""
    return (isinstance(erg, dict) and erg.get("zustand") == "euler_ungeprueft" and erg.get("ende") is None
            and erg.get("grund") in UNKLAR_OHNE_ABLEHNUNG and erg.get("voruebergehend") is True
            and erg.get("raumbeleg") in (True, False))


class VersuchsBuch:
    """Dauerhaftes Versuchsbudget ueber Laeufe hinweg (Abgleich 04 / Oberchat, 23.12.2026).

    * Je Markt und Raum hoechstens EIN Euler-Versuch, dauerhaft (lokale JSON-Datei, atomar geschrieben).
    * Lesen-Pruefen-Schreiben unter einer prozessuebergreifenden Sperrdatei (<datei>.lock, exklusiv
      angelegt). Ist sie schon vorhanden (anderer Prozess oder Rest eines Abbruchs): kein Versuch.
    * Bei Ablehnung, ungeklaertem Systemfehler oder unsicherer Ablage gilt Halt fuer alle
      Raeume, bis ein Mensch zuruecksetzt. Der Halt steht doppelt: in der Datei und als <datei>.halt.
    * Ist der Stand nicht lesbar oder nicht schreibbar: kein Versuch. Kann der Halt nicht gespeichert
      werden, meldet nach_ergebnis() das mit RuntimeError (der Aufrufer wendet die Stoppregel an).
    Ersetzt nicht GESPERRT.txt; die Sperrpruefung in probe() bleibt davor."""

    def __init__(self, path):
        from pathlib import Path
        self.path = Path(path)
        self.lock = self.path.with_name(self.path.name + ".lock")
        self.halt = self.path.with_name(self.path.name + ".halt")
        self._halt = False

    def anlegen(self):
        """Ausdruecklicher Init-Schritt (Mensch/Einrichtung): leeres Buch anlegen, nie ueberschreiben."""
        import os
        fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps({"rooms": [], "pruefung_noetig": False}, sort_keys=True))

    def _lesen(self):
        # Pruefer-P2-3: fehlende Datei ist "nicht lesbar" (kein frischer Stand) -> kein Versuch
        data = json.loads(self.path.read_text(encoding="utf-8"))
        if (not isinstance(data, dict) or not isinstance(data.get("rooms"), list)
                or type(data.get("pruefung_noetig")) is not bool):
            raise ValueError("versuchsbuch")
        return data

    def _schreiben(self, data):
        import os
        tmp = self.path.with_name(f"{self.path.name}.{os.getpid()}.{time.time_ns()}.tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=True, sort_keys=True), encoding="utf-8")
        os.replace(tmp, self.path)

    def _gesperrt(self, fn):
        """fn unter exklusiver Sperrdatei ausfuehren; ohne Sperre -> None (kein Versuch)."""
        import os
        try:
            fd = os.open(self.lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except OSError:
            return None
        try:
            os.close(fd)
            return fn()
        finally:
            try:
                os.unlink(self.lock)
            except OSError:
                pass  # bleibt die Sperre liegen, gibt es keinen weiteren Versuch (sicherer Zustand)

    def reserve_once(self, base, _handle=None):
        def tun():
            data = self._lesen()
            key = f"{base['market']}:{base['room_id']}"
            # out51 Punkt 3: ein Raum nie zweimal, auch nicht unter einem anderen Markt
            schon = any(isinstance(x, str) and x.split(":", 1)[-1] == str(base["room_id"]) for x in data["rooms"])
            if self._halt or self.halt.exists() or data["pruefung_noetig"] or schon:
                return False
            data["rooms"].append(key)
            self._schreiben(data)
            return True
        try:
            return self._gesperrt(tun) is True
        except Exception:
            return False  # Stand nicht lesbar/schreibbar -> kein Versuch

    def nach_ergebnis(self, exc_or_result):
        """Nur eindeutige Einzelraumfehler bleiben auf den laufenden Takt begrenzt."""
        z = zustand(exc_or_result)
        lokal = isinstance(exc_or_result, LokaleStartsperre)
        if z == "verbunden" or lokal or einzelraum_fehler(exc_or_result):
            return z
        self._halt = True
        gespeichert = 0
        try:
            self.halt.write_text(z, encoding="utf-8")
            gespeichert += 1
        except OSError:
            pass

        def tun():
            data = self._lesen()  # Pruefer-P3-2: unlesbare Datei NICHT ueberschreiben (Beweisstueck), .halt genuegt
            data["pruefung_noetig"] = True
            self._schreiben(data)
            return True
        try:
            if self._gesperrt(tun):
                gespeichert += 1
        except Exception:
            pass
        if not gespeichert:
            # Codex-P2: Halt nicht dauerhaft gespeichert -> laut melden statt verschlucken
            raise RuntimeError("versuchsbuch_halt_nicht_gespeichert")
        return z


def probe(room, handle, api_key, *, control_dir, approved, reserve_once, watchlist, frist_s=60, enqueue=None):
    """Isolated diagnostic only. No room switching, retry, database or raw event output.

    The host worker owns approval and its persistent, atomic single-attempt ledger.
    It must enforce the existing global stop rules on any failure.
    """
    from pathlib import Path
    import logging
    from websockets.sync.client import connect

    def guard():
        path = Path(control_dir)
        # Pruefer-B P2 (3b5f762): fehlender/unlesbarer Kontrollordner ist KEIN Rueckweg (kein "stopped"), sondern
        # Halt. Nur die eigene GESPERRT.txt und approved False sind eine bewusste lokale Sperre.
        try:
            if not path.is_absolute() or not path.is_dir():
                raise EulerUngeprueft("kontrollordner")
            gesperrt = any(f.name.casefold() == "gesperrt.txt" for f in path.iterdir())
        except OSError:
            raise EulerUngeprueft("kontrollordner") from None
        if gesperrt:
            raise LokaleStartsperre("locked_or_unauthorized")
        try:
            antwort = approved(room.base.copy(), handle)
        except Exception:
            # Pruefer-B P3 (3b5f762): Fehler der eigenen Freigabe ist keine Euler-Ablehnung (auch nicht mit
            # .response.status_code) -> fester Grund, Halt
            raise EulerUngeprueft("freigabe_ungueltig") from None
        if antwort is False:
            raise LokaleStartsperre("locked_or_unauthorized")  # bewusste Nicht-Freigabe
        if antwort is not True:
            # Codex/Pruefer P2 (9b39f5d): ungueltiger Freigabewert ist ein Fehler, kein bewusster Stopp -> Halt
            raise EulerUngeprueft("freigabe_ungueltig")

    if not re.fullmatch(r"[a-z0-9._]{1,64}", handle) or not api_key or not api_key.strip():
        raise ValueError("invalid_session")
    if not (isinstance(frist_s, (int, float)) and not isinstance(frist_s, bool) and 5 <= frist_s <= 60):
        raise ValueError("invalid_frist")  # hoechstens 60 s gesamt, mindestens Aufbau + Abbau
    if enqueue is not None and frist_s < MIN_FRIST_MIT_ABLAGE_S:
        raise ValueError("invalid_frist")  # mit Ablage: Reserve + Aufbau + Lesen + Abbau muessen in die Frist passen
    guard()
    now = lambda: time.time_ns() // 1000000
    snapshot = watchlist()
    if not watch_index(snapshot, now())[0]:
        raise EulerNichtVersucht("empty_watchlist")
    if reserve_once(room.base.copy(), handle) is not True:
        raise EulerNichtVersucht("no_attempt")
    guard()
    # Gratisplan: apiKey (jwtKey nur als Add-on ab Business, Preisseite 23.12.)
    query = urlencode({"uniqueId": handle, "apiKey": api_key, "schemaVersion": "v3",
                       "features.bundleEvents": "true", "features.rawMessages": "false",
                       "features.syntheticPresence": "false"})
    report, unique = Counter(), set()
    opened = False
    beleg_vorher = room.stats.get("raumbeleg", 0)  # Pruefer-P3-4: nur Belege DIESES Laufs zaehlen

    def ergebnis(**extra):
        # 0641: "verbunden" nur mit Raumbeleg; offener Socket, ignorierte Frames oder connecting reichen nicht.
        # Ereignismenge getrennt vom Beleg. Keine Rohframes, keine Personendaten.
        beleg = room.stats.get("raumbeleg", 0) > beleg_vorher
        return {"zustand": "verbunden" if beleg else "euler_ungeprueft", "raumbeleg": beleg,
                "ereignisse": sum(v for k, v in report.items() if k == "visit" or k.startswith("gift_")),
                "observed": dict(report), "diagnostics": dict(room.stats),
                "roominfo_typen": dict(room.roominfo_typen) if room.roominfo_typen else None, **extra}
    try:
        # Never pass the URL, headers, raw exception or raw frames to application logs.
        logger = logging.Logger("zoe.euler.private", level=logging.CRITICAL + 1)
        logger.propagate = False
        # frist_s ist die GESAMTFRIST ab Verbindungsaufbau inklusive Aufbau (open_timeout) und Abbau (close_timeout 2 s).
        # Sie haelt, solange guard/approved und die Verarbeitung nach dem letzten Empfang hoechstens 1 s brauchen
        # (Lese-Reserve ENQUEUE_RESERVE_S); eine haengende Freigabepruefung verlaengert den Lauf (EULER.md).
        until = time.monotonic() + frist_s - 2
        with connect("wss://ws.eulerstream.com?" + query, open_timeout=max(0.1, min(8, until - time.monotonic())),
                     close_timeout=2, max_size=1000000, proxy=None, logger=logger) as ws, _Lesezeit(room):
            opened = True
            # EULER-ECHTZEIT-0930 (Codex-Patch, von 00 geprueft): Beginn DIESER Verbindung, keine alte Zeit aus der
            # Raumzuteilung. self.connected wird nur in der Echtzeitpruefung (_read) gelesen.
            room.connected = now()
            lese_ende = until - (ENQUEUE_RESERVE_S if enqueue is not None else 0)
            while time.monotonic() < lese_ende:
                guard()
                # Codex-P2: Restzeit NACH guard(); Pruefer A/B P2 (d65b94d): Lesen endet eine Reserve vor der Frist,
                # damit ein spaet empfangener Frame noch abgelegt werden kann (kein falscher Dauer-Halt)
                rest = lese_ende - time.monotonic()
                if rest <= 0:
                    break
                try:
                    raw = ws.recv(timeout=min(1, rest))
                except TimeoutError as timeout:
                    if _ablehnung_in_kette(timeout):
                        raise EulerUngeprueft("ablehnungshinweis") from None
                    continue
                guard()
                # nur der direkte Empfangspfad ist Echtzeit; Nachlauf/Replay (convert direkt, EulerLauf) bleibt False
                # Codex-P2 (07ee60c): KEINE Kuerzung der Ablage am Laufende (sonst falscher Dauer-Halt durch
                # Verarbeitungszeit); die Ablage hat ueberall dieselbe Frist ENQUEUE_FRIST_S ab ihrem Start.
                try:
                    frame = _empfangsframe(raw)
                    _kontrollstatus(frame)
                    if "messages" not in frame:
                        if frame["type"] == "heartbeat":
                            continue
                        # workerInfo durch dieselbe Schemapruefung wie im Buendel fuehren.
                        if not isinstance(frame.get("data"), dict):
                            raise EulerUngeprueft("wrong_schema")
                        frame = {"messages": [frame]}
                    rows = room.convert(frame, snapshot, now(), realtime=True, enqueue=enqueue)
                except EulerAnbieterFehler as statusfehler:
                    if room.lesezeit is not None:
                        try:
                            room.lesezeit.statusfehler(statusfehler.diagnose)
                        except Exception:
                            pass  # Diagnose darf den Abbruch nie aendern
                    raise
                except EulerUngeprueft:
                    raise
                except RuntimeError as err:
                    grund = {"wrong_room": "raum_gewechselt", "room_stopped": "raum_beendet",
                             "source_stopped": "raum_getrennt"}.get(str(err))
                    if grund:
                        raise EulerTransportFehler(grund) from None
                    if str(err) in ("invalid_status", "wrong_schema"):
                        raise EulerUngeprueft(str(err)) from None
                    raise
                except (KeyError, ValueError, TypeError):
                    # Fehlerhafte Huelle hat keinen verlaesslich pruefbaren Status.
                    raise EulerUngeprueft("invalid_status") from None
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
    except EulerUngeprueft:
        raise  # queue_failed, freigabe_ungueltig, kontrollordner: fester Grund, kein Euler-Fehler, keine Rohdaten
    except LokaleStartsperre:
        # Sperre waehrend der Verbindung: lokaler Stopp, kein Euler-Fehler. Codex-P2: nur die eigene
        # Sperre, nicht jeder PermissionError (connect() kann selbst einen werfen -> ungeprueft).
        raise LokaleStartsperre("stopped") from None
    except Exception as exc:
        # NUR-EULER-0637: kein zweiter Versuch, kein anderer Leser, kein Rueckfall. Der Aufrufer
        # wendet die Stoppregel an. Abgelehnt nur mit belegtem Code von Euler, sonst ungeprueft.
        code = getattr(getattr(exc, "rcvd", None), "code", None)
        if code is None:
            code = getattr(getattr(exc, "response", None), "status_code", None)
        if type(code) is str and code.strip().isdigit() and len(code.strip()) <= 9:
            code = int(code)                           # out63 Punkt 2: Code als Text ("4403") wie eine Zahl
        if type(code) is int and code in ABLEHNUNGS_CODES:
            raise EulerAbgelehnt(f"source_stop_{code}") from None
        if _ablehnung_in_kette(exc):
            # out63 Punkt 2: die Kette (Satzliste, Risiko-Signale) IMMER pruefen, unabhaengig vom Code (z. B. 4006
            # mit Grund "captcha")
            raise EulerUngeprueft("ablehnungshinweis") from None
        if type(code) is int and opened and code in NORMALES_ENDE:
            # Abgleich 04 (BEFUND_EULER_WS 6.8): 1000 NORMAL, 4005 STREAM_END, 4404 NOT_LIVE sind keine
            # Ablehnung. Die Verbindung bestand und endete regulaer: Zustand "verbunden" mit Ende-Grund.
            # 0641: verbunden nur mit Raumbeleg, sonst ungeprueft (auch bei normalem Ende)
            return ergebnis(ende=f"normal_{code}")
        if type(code) is int:
            # TEXTREGEL-B: alle uebrigen Codes (auch 4006/4408/4555, 1011, HTTP 404/500) sind unklar: nur der Versuch
            # endet, Alarm, kein Dauerhalt (UNKLAR_OHNE_ABLEHNUNG)
            raise EulerUngeprueft("source_stop_unknown") from None
        from websockets.exceptions import ConnectionClosed
        from websockets.exceptions import InvalidMessage
        if code is None and isinstance(exc, (ConnectionClosed, ConnectionError, TimeoutError, InvalidMessage)):
            raise EulerTransportFehler("source_stop_unknown") from None
        if type(exc) is OSError:
            raise EulerUngeprueft("verbindung_io") from None
        raise EulerUngeprueft("source_stop_unknown") from None
    return ergebnis()


FESTE_GRUENDE = frozenset({"anbieter_fehler", "verbindung_io", "wrong_schema", "invalid_status", "ablehnungshinweis", "freigabe_ungueltig", "no_queue", "queue_failed", "locked_or_unauthorized", "stopped", "empty_watchlist", "no_attempt", "andere_instanz",
                           "kontrollordner", "source_stop_unknown", "invalid_session", "invalid_frist"})


def euler_sperren(control_dir, grund):
    """Eigene Euler-Sperre im Euler-Kontrollordner anlegen, nie ueberschreiben (Stoppregel)."""
    from pathlib import Path
    try:
        with open(Path(control_dir) / "GESPERRT.txt", "x", encoding="utf-8") as f:
            f.write(f"Euler {datetime.now(timezone.utc).isoformat(timespec='seconds')}: {grund}\n"
                    "Kein weiterer Euler-Versuch, bis ein Mensch entscheidet.\n")
    except FileExistsError:
        pass
    except OSError:
        return False  # Pruefer-P2: Sperre nicht anlegbar -> Aufrufer setzt trotzdem den Halt im Versuchsbuch
    return True


def euler_einmal(room, handle, api_key, *, control_dir, approved, watchlist, kontingent, frist_s=60, enqueue=None):
    """Produktiver Einzellauf NUR ueber Euler (Entscheidung Nesip 23.12.2026 06:45, ENTSCHEIDUNGEN_NESIP.md):

    * control_dir ist der EIGENE Euler-Kontrollordner (z. B. %LOCALAPPDATA%\\zoe_euler) mit eigener
      GESPERRT.txt und Versuchsbuch. Die GESPERRT.txt des alten Lesers (Raster) wird hier nie gelesen,
      geaendert oder geloescht; sie gilt unveraendert fuer den alten Leser.
    * Eine Instanz: exklusive Instanzsperre <control_dir>/instanz.lock; liegt sie, kein Versuch.
    * Kontingent (Pflicht): kontingent() muss genau True liefern (sonst kein Versuch + Halt); Fehler gilt als
      False. Abgerufen wird erst NACH den lokalen Pruefungen (Euler-Sperre, Freigabe, Halt im Versuchsbuch).
    * Ein Versuch je Raum dauerhaft (VersuchsBuch <control_dir>/versuche.json, muss angelegt sein).
    * Bei Ablehnung, ungeklärtem Systemfehler oder unsicherer Ablage sofortiger Halt
      (eigene Euler-GESPERRT.txt + Halt im Versuchsbuch). Kein zweiter Versuch, kein anderer Leser.
    Rueckgabe: nur Zustand und Summen, nie Schluessel, URL, Rohdaten oder Personen."""
    import os
    from pathlib import Path
    # Pruefer-A P2 (759afdf): ohne Ablage keine Verbindung (sonst gelten IDs als gesehen, Zeilen gehen verloren).
    # Konfigurationsfehler des Aufrufers: kein Euler-Kontakt, kein Versuch verbraucht, kein Halt.
    # Pruefer P3 (9b39f5d): falscher Typ fail-closed; UNC ueber den NORMALISIERTEN Pfad (auch /\server, \/server)
    if not isinstance(control_dir, (str, os.PathLike)):
        return {"zustand": "lokale_startsperre", "grund": "kontrollordner", "sperre": "euler_halt"}
    try:
        ordner = Path(control_dir)
    except TypeError:  # Pruefer-B P3 (3b5f762): __fspath__ liefert bytes o. ae.
        return {"zustand": "lokale_startsperre", "grund": "kontrollordner", "sperre": "euler_halt"}
    # nur lokale Platte (kein UNC-Pfad, O_EXCL dort nicht sicher atomar); gemappte Netzlaufwerke erkennt das NICHT
    if (ordner.drive.startswith(("\\\\", "//")) or str(ordner).startswith("\\\\")
            or not ordner.is_absolute() or not ordner.is_dir()):
        # Pruefer-A P2 (d65b94d): nicht lesbarer/fehlender Kontrollordner ist fail-closed eine Sperre (kein Rueckweg)
        return {"zustand": "lokale_startsperre", "grund": "kontrollordner", "sperre": "euler_halt"}
    if enqueue is None or not callable(enqueue):
        # Codex-P2 (d65b94d): ein bestehender Halt bleibt sichtbar, no_queue ueberdeckt ihn nicht
        if sperrgrund(ordner) == "euler_halt":
            return {"zustand": "lokale_startsperre", "grund": "no_queue", "sperre": "euler_halt"}
        return {"zustand": "euler_ungeprueft", "grund": "no_queue"}  # Pruefer-A P3: kein Rueckweg, kein Halt
    instanz = ordner / "instanz.lock"
    try:
        fd = os.open(instanz, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        # Pruefer-B P2 (07ee60c): liegt ein automatischer Halt, bleibt er sichtbar (auch bei verwaister instanz.lock)
        if sperrgrund(ordner) == "euler_halt":
            return {"zustand": "lokale_startsperre", "grund": "andere_instanz", "sperre": "euler_halt"}
        raise EulerNichtVersucht("andere_instanz") from None
    except OSError:
        # Codex-P2 (1e54064): Ordner nicht beschreibbar/lesbar -> fail-closed Sperre, kein Rueckweg
        return {"zustand": "lokale_startsperre", "grund": "kontrollordner", "sperre": "euler_halt"}
    os.close(fd)
    try:
        # vorhandene eigene Euler-Sperre zuerst: lokale Startsperre, kein Kontingentabruf, kein neuer Halt
        try:
            gesperrt = any(f.name.casefold() == "gesperrt.txt" for f in ordner.iterdir())
        except OSError:
            return {"zustand": "lokale_startsperre", "grund": "kontrollordner", "sperre": "euler_halt"}
        if gesperrt:
            return {"zustand": "lokale_startsperre", "grund": "locked_or_unauthorized", "sperre": sperrgrund(ordner) or "lokal"}
        buch = VersuchsBuch(ordner / "versuche.json")
        # Pruefer-P2: vor jedem Euler-Kontakt (auch Kontingentabruf) lokal pruefen: Freigabe und Halt im Buch
        try:
            antwort = approved(room.base.copy(), handle)
        except Exception:
            # Pruefer-B P2 (1e54064): Freigabe nicht pruefbar -> fail-closed Sperre
            return {"zustand": "lokale_startsperre", "grund": "locked_or_unauthorized", "sperre": "euler_halt"}
        if antwort is not True and antwort is not False:
            # Pruefer-B P3 (07ee60c): None, 1, "ja" usw. sind ein Konfigurationsfehler, keine bewusste Entscheidung
            return {"zustand": "lokale_startsperre", "grund": "locked_or_unauthorized", "sperre": "euler_halt"}
        if antwort is False:
            # bewusste Nicht-Freigabe durch Nesip (approved liefert False): Rueckweg wie eine Handsperre, ausser es
            # liegt ein automatischer Halt (dann bleibt die Sperre sichtbar)
            return {"zustand": "lokale_startsperre", "grund": "locked_or_unauthorized", "sperre": sperrgrund(ordner) or "lokal"}
        # Codex-P2: auch den Buchinhalt (pruefung_noetig) vor dem Kontingentabruf pruefen; Lesefehler sperrt
        try:
            buch_halt = buch._halt or buch.halt.exists() or buch._lesen()["pruefung_noetig"]
        except Exception:
            buch_halt = True
        if buch_halt:
            return {"zustand": "lokale_startsperre", "grund": "locked_or_unauthorized", "sperre": sperrgrund(ordner) or "lokal"}
        try:
            frei = kontingent() is True
        except Exception:
            frei = False
        if not frei:
            # Codex-P2: auch ein Kontingentfehler laeuft durch die gemeinsame Haltbehandlung
            erg = {"zustand": "euler_ungeprueft", "grund": "kontingent"}
        else:
            try:
                erg = probe(room, handle, api_key, control_dir=str(ordner), approved=approved,
                            reserve_once=buch.reserve_once, watchlist=watchlist, frist_s=frist_s, enqueue=enqueue)
                if (isinstance(erg, dict) and erg.get("zustand") == "euler_ungeprueft"
                        and erg.get("raumbeleg") is False and "grund" not in erg
                        and erg.get("ende") in (None, "normal_1000", "normal_4005", "normal_4404")):
                    erg = dict(erg, grund="kein_raumbeleg")
            except EulerTransportFehler as fehler:
                grund = str(fehler)
                if grund not in ("raum_gewechselt", "raum_beendet", "raum_getrennt", "antwort_unlesbar"):
                    grund = "transport_ohne_code"
                erg = dict(zustand="euler_ungeprueft", grund=grund, raumbeleg=False)
            except EulerUngeprueft as fehler:
                # Regel der Bauleitung (26.12., ueber 00): unklarer Ausgang OHNE Ablehnung beendet nur diesen Versuch
                # und wird gemeldet, kein Dauerhalt; der Raum bleibt im Versuchsbuch, der naechste Takt nimmt einen
                # anderen zulaessigen Raum. Ablehnungen (ablehnungshinweis, EulerAbgelehnt mit Code) halten weiter.
                if str(fehler) in UNKLAR_OHNE_ABLEHNUNG:
                    stats = getattr(room, "stats", None)
                    beleg = stats.get("raumbeleg", 0) > 0 if isinstance(stats, Counter) else False
                    erg = dict(zustand="euler_ungeprueft", grund=str(fehler), raumbeleg=beleg, voruebergehend=True)
                else:
                    erg = fehler
            except BaseException as exc:  # auch Abbruch per Strg+C endet mit Zustand und Halt
                erg = exc
        z = zustand(erg)
        try:
            if z != "verbunden" and not isinstance(erg, LokaleStartsperre) and not einzelraum_fehler(erg):
                euler_sperren(ordner, z)
        finally:
            # Pruefer-P2: der Halt im Versuchsbuch wird IMMER gesetzt, auch wenn die Sperrdatei scheitert
            try:
                buch.nach_ergebnis(erg)
            except RuntimeError:
                euler_sperren(ordner, "halt_nicht_gespeichert")
        if isinstance(erg, (KeyboardInterrupt, SystemExit)):
            raise erg  # Abbruch nach gesetztem Halt weitergeben
        if isinstance(erg, dict):
            aus = {k: erg[k] for k in ("zustand", "grund", "raumbeleg", "ereignisse", "observed", "diagnostics", "ende")
                   if k in erg}
            if erg.get("voruebergehend") is True:      # out48 Punkt 3: sonst setzt der Aufrufer Dauerhalt
                aus["voruebergehend"] = True
            if erg.get("roominfo_typen"):              # ROOMINFO-DIAGNOSE: nur Pfad/Typ, nur wenn vorhanden
                aus["roominfo_typen"] = erg["roominfo_typen"]
            return aus
        # Codex-P2: nur feste, eigene Fehlercodes zurueckgeben, nie beliebigen Ausnahmetext (koennte Geheimnis sein)
        text = str(erg)
        aus = {"zustand": z, "grund": text if text in FESTE_GRUENDE or re.fullmatch(r"source_stop_[0-9]{1,5}", text)
               else type(erg).__name__}
        if z == "lokale_startsperre":  # Codex/Pruefer-A P2/P3: auch beim Stopp waehrend des Laufs die Sperrart
            aus["sperre"] = sperrgrund(ordner) or "lokal"
        return aus
    finally:
        try:
            os.unlink(instanz)
        except OSError:
            pass


if __name__ == "__main__":
    # Account-only check. No command-line option can start a room.
    import os
    import sys
    try:
        print(json.dumps(limits(os.environ.get("EULER_API_KEY"))))
    except Exception:
        sys.exit("Euler-Kontingent nicht belegt. Schlüssel und Zugang am Dienst prüfen.")
