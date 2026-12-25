"""Brücke zum echten TikTok-LIVE: liest Geschenke, Likes, Folgen, Kommentare und Beitritte des Spiel-Kontos
und macht daraus Events im einheitlichen Format (ereignis.mache_event) für das Spiel.

Grundlage wie der vorhandene Datenstrom (99_Telegram-Bot/live_aufnahme/live_geschenke.py): TikTokLive 6.6.x,
Geschenk-Serien zählen erst am Ende, doppeltes Serien-Ende innerhalb von 2 s wird verworfen.
Schenker-Level: Abzeichen mit badge_scene = 8 (USER_GRADE), Zahl in log_extra.level (geprüft an TikTokLive 6.6.5).
Bricht die Verbindung ab oder ist das LIVE aus, wird nach 15 s (bei Fehlern schrittweise bis 600 s) neu verbunden.
KORREKTUR 25.12.2026 (Aura 13-19): Jeder Versuch erzeugt einen neuen TikTokLiveClient. Vorher wurde nur client.disconnect() aufgerufen,
das die HTTP-Sitzungen (httpx) NICHT schliesst (Standard close_client=False), und bei einem Fehler im Aufraeumen wurde auch
das Schliessen uebersprungen. Folge: Verbindungen bleiben je Versuch offen (gemessen am 23.12.: 10.305 offene Verbindungen, +8 in 4 min;
dass dies allein aus diesem Muster entsteht, ist eine Herleitung, keine Messung).
Jetzt: Schliessen der HTTP-Sitzungen in einem eigenen Schritt, der immer laeuft (ein Abbruch waehrend des Aufraeumens bleibt erhalten),
Pausen nach Fehlern bis 600 s, bei "Account offline" nur bis 120 s, nach lesbarer Offline-Seite wieder 15 s.

Cloud-Kategorie / ENV / Logs: wie server.py (dieses Modul wird von server.py benutzt).
Abhängigkeiten: TikTokLive (pip install TikTokLive)
Review: Codex 08.11.2026 (3x MITTEL, 1x GERING) eingearbeitet.
"""
import asyncio
import re
import time
import urllib.request

from ereignis import mache_event

USER_GRADE = 8
MAX_PAUSE = 600  # Obergrenze der Wartezeit nach Fehlern in Sekunden
AUFRAEUM_LIMIT = 10  # Sekunden je Aufraeumschritt (disconnect, close)
MAX_PAUSE_OFFLINE = 120  # Obergrenze, wenn nur "Account ist offline" gemeldet wird (damit ein Start des LIVE schnell erkannt wird)
LIVE = 2  # Status im Nutzer-Objekt der LIVE-Seite: 2 = live, 4 = offline
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0 Safari/537.36"


def raum_aus_html(html: str, konto: str):
    """(Raum-Nummer, Status) aus der LIVE-Seite, beides aus dem Nutzer-Objekt des Kontos. (None, None), wenn nicht gefunden."""
    muster = r'"uniqueId":"' + re.escape(konto) + r'"[^{}]*?"roomId":"(\d*)"[^{}]*?"status":(\d+)'
    treffer = re.search(muster, html)
    if not treffer:
        return None, None
    return (int(treffer.group(1)) if treffer.group(1) else None), int(treffer.group(2))


def raum_info(konto: str):
    try:
        anfrage = urllib.request.Request(f"https://www.tiktok.com/@{konto}/live", headers={"User-Agent": UA})
        with urllib.request.urlopen(anfrage, timeout=20) as antwort:
            return raum_aus_html(antwort.read().decode("utf-8", "ignore"), konto)
    except Exception:
        return None, None


def nutzer_daten(user):
    """(user_id, Anzeigename, Profilbild-URL) aus einem TikTokLive-Nutzer."""
    uid = str(getattr(user, "unique_id", "") or getattr(user, "id", "") or "")
    name = str(getattr(user, "nickname", "") or uid)
    bild = ""
    thumb = getattr(user, "avatar_thumb", None)
    # TikTokLive 6.6.5 (ImageModel) nennt die Liste url_list, ältere Versionen m_urls (gemessen 08.11.: m_urls blieb leer)
    urls = (getattr(thumb, "url_list", None) or getattr(thumb, "m_urls", None)) if thumb is not None else None
    if urls:
        bild = str(urls[0])
    return uid, name, bild


def schenker_level(user) -> int:
    """Schenker-Level (das Level-Abzeichen beim Namen). 0, wenn keins da ist."""
    beste = 0
    for badge in getattr(user, "badge_list", None) or []:
        try:
            if int(getattr(badge, "badge_scene", 0) or 0) != USER_GRADE:
                continue
            beste = max(beste, int(str(getattr(getattr(badge, "log_extra", None), "level", "") or "0")))
        except (TypeError, ValueError):
            continue
    return beste


class DoppelFilter:
    """TikTok schickt das Ende einer Geschenk-Serie manchmal doppelt (Test 23.10.2026).
    Schlüssel enthält die Serien-ID (group_id), darum zählen zwei echte, getrennte Serien beide.
    Gemerkt werden alle Schlüssel der letzten 2 Sekunden, nicht nur der letzte (Codex 08.11.)."""

    def __init__(self):
        self.gesehen = {}

    def doppelt(self, schluessel, jetzt: float) -> bool:
        self.gesehen = {k: t for k, t in self.gesehen.items() if jetzt - t < 2}
        if schluessel in self.gesehen:
            return True
        self.gesehen[schluessel] = jetzt
        return False


def _mit_nutzer(e, typ, **felder):
    user = getattr(e, "user", None)
    if user is None:
        return None
    uid, name, bild = nutzer_daten(user)
    if not uid:
        return None
    return mache_event(typ, uid, name, bild, **felder)


def geschenk_event(e, filter_: DoppelFilter, jetzt: float):
    if getattr(e, "streaking", False):  # Serie läuft noch, gezählt wird am Ende
        return None
    g = getattr(e, "gift", None)
    if g is None:
        return None
    anzahl = int(getattr(e, "repeat_count", 1) or 1)
    uid = nutzer_daten(e.user)[0] if getattr(e, "user", None) is not None else ""
    if filter_.doppelt((uid, getattr(g, "id", None), anzahl, getattr(e, "group_id", None)), jetzt):
        return None
    return _mit_nutzer(e, "geschenk", geschenk=str(getattr(g, "name", "") or "?"), geschenk_id=getattr(g, "id", None),
                       muenzen_einzeln=int(getattr(g, "diamond_count", 0) or 0), anzahl=anzahl)


def like_event(e):
    return _mit_nutzer(e, "like", like_anzahl=int(getattr(e, "count", 1) or 1))


def kommentar_event(e):
    return _mit_nutzer(e, "kommentar", text=str(getattr(e, "content", "") or getattr(e, "comment", "") or ""))


def follow_event(e):
    return _mit_nutzer(e, "follow")


def teilen_event(e):
    """LIVE geteilt (ZOE 09.11.2026: Teilen = Konfetti im Spiel)."""
    return _mit_nutzer(e, "teilen")


def beitritt_event(e):
    user = getattr(e, "user", None)
    return _mit_nutzer(e, "beitritt", schenker_level=schenker_level(user) if user is not None else 0)


async def datenstrom(konto: str, senden, log) -> None:
    """Läuft endlos: verbindet sich mit dem LIVE von @konto und gibt jedes Event an senden(ev)."""
    from TikTokLive import TikTokLiveClient
    from TikTokLive.events import CommentEvent, ConnectEvent, DisconnectEvent, FollowEvent, GiftEvent, JoinEvent, LikeEvent, LiveEndEvent, ShareEvent

    filter_ = DoppelFilter()
    pause = 15
    konto = konto.lstrip("@")
    offline_gemeldet = False
    while True:
        verbunden_seit = None
        fehler_name = None
        raum, status = await asyncio.to_thread(raum_info, konto)
        if status is not None and status != LIVE:
            if not offline_gemeldet:
                log("tiktok_offline", konto=konto, status=status)
                offline_gemeldet = True
            pause = 15  # Seite war lesbar: Fehlerfolge beendet, Wartezeit zuruecksetzen
            await asyncio.sleep(30)  # offline: ruhig warten, alle 30 s nachsehen
            continue
        if offline_gemeldet:
            log("tiktok_live_erkannt", konto=konto, raum=raum)
            offline_gemeldet = False
        client = TikTokLiveClient(unique_id=konto)

        def weiter(ev):
            if ev:
                senden(ev)

        client.add_listener(GiftEvent, lambda e: weiter(geschenk_event(e, filter_, time.time())))
        client.add_listener(LikeEvent, lambda e: weiter(like_event(e)))
        client.add_listener(CommentEvent, lambda e: weiter(kommentar_event(e)))
        client.add_listener(FollowEvent, lambda e: weiter(follow_event(e)))
        client.add_listener(JoinEvent, lambda e: weiter(beitritt_event(e)))
        client.add_listener(ShareEvent, lambda e: weiter(teilen_event(e)))
        client.add_listener(ConnectEvent, lambda e: log("tiktok_verbunden", konto=konto))
        client.add_listener(DisconnectEvent, lambda e: log("tiktok_getrennt", konto=konto))
        client.add_listener(LiveEndEvent, lambda e: log("tiktok_live_ende", konto=konto))
        try:
            start = client.start(room_id=raum) if raum else client.start()
            task = await asyncio.wait_for(start, 60)  # Verbindungsaufbau begrenzt, das LIVE selbst nicht
            verbunden_seit = time.time()
            await task
        except asyncio.CancelledError:
            raise
        except Exception as fehler:  # offline, Netz, TikTok-Fehler: warten und neu versuchen
            fehler_name = type(fehler).__name__
            log("tiktok_fehler", konto=konto, fehler=f"{type(fehler).__name__}: {str(fehler)[:200]}")
        finally:
            # Aufraeumen in zwei getrennten Schritten, beide laufen immer (Leck-Korrektur 25.12.): erst disconnect (WebSocket),
            # dann close (HTTP-Sitzungen). Ein Abbruch (CancelledError) waehrend des Aufraeumens wird nicht verschluckt, sondern am Ende erneut ausgeloest.
            # In TikTokLive 7.0.1 ruft client.close() NACH dem Schliessen der HTTP-Sitzung noch _clean_tasks() mit run_until_complete auf
            # und wirft in einer laufenden Schleife einen Fehler (belegt im Test mit der echten Bibliothek). Deshalb zuerst
            # client.web.close() (schliesst genau die HTTP-Sitzung), sonst client.close().
            web = getattr(client, "web", None) or getattr(client, "_web", None)
            schliessen = getattr(web, "close", None) or getattr(client, "close", None)
            abgebrochen = False
            for schritt, funktion in (("disconnect", client.disconnect), ("close", schliessen)):
                try:
                    if funktion is None:
                        raise AttributeError("kein close() im Client gefunden")
                    # shield: ein Abbruch von aussen waehrend des Schliessens unterbricht das Schliessen selbst nicht (es laeuft zu Ende)
                    aufgabe = asyncio.ensure_future(funktion())
                    aufgabe.add_done_callback(lambda f: f.cancelled() or f.exception())  # Ausnahme abholen, sonst Warnung "never retrieved"
                    # Zeitlimit auch bei Abbruch von aussen: die abgeschirmte Aufgabe wird nach AUFRAEUM_LIMIT in jedem Fall beendet
                    # eine Sekunde NACH dem wait_for-Limit, damit ein normales Zeitlimit immer ueber TimeoutError laeuft (nicht als Abbruch von aussen gilt)
                    zeitlimit_erreicht = []  # wird vom Wecker gefuellt: unterscheidet "Wecker hat beendet" von "Schritt hat sich selbst abgebrochen / Abbruch von aussen"
                    wecker = asyncio.get_running_loop().call_later(AUFRAEUM_LIMIT + 1, lambda a=aufgabe, z=zeitlimit_erreicht: (z.append(1), a.cancel()))
                    aufgabe.add_done_callback(lambda f, w=wecker: w.cancel())  # w=wecker bindet den Wecker DIESER Aufgabe (nicht den des naechsten Schritts)
                    try:
                        await asyncio.wait_for(asyncio.shield(aufgabe), AUFRAEUM_LIMIT)
                    except asyncio.TimeoutError:
                        aufgabe.cancel()  # haengendes Schliessen nach 10 s beenden, keine Aufgaben ansammeln
                        raise
                except asyncio.CancelledError:
                    # current_task().cancelling() zaehlt echte cancel()-Aufrufe auf DIESE Aufgabe (Python 3.11+): ein Abbruch von aussen wird so
                    # auch dann erkannt, wenn Zeitlimit und Abbruch zusammenfallen. Nur ohne solchen Abbruch zaehlt die Zeitlimit-Markierung.
                    if zeitlimit_erreicht and not asyncio.current_task().cancelling():
                        # Der Schritt selbst wurde vom Wecker beendet (Zeitlimit), das ist kein Abbruch von aussen: Datenstrom laeuft weiter
                        if schritt == "close":
                            log("tiktok_aufraeumen_fehler", konto=konto, schritt=schritt, fehler="Zeitlimit")
                    else:
                        abgebrochen = True
                except BaseException as fehler:
                    if schritt == "close":  # ein verbleibendes Leck soll im Log sichtbar sein
                        log("tiktok_aufraeumen_fehler", konto=konto, schritt=schritt, fehler=type(fehler).__name__)
            if abgebrochen:
                raise asyncio.CancelledError()
        # Wartezeit erst zurücksetzen, wenn die Verbindung mindestens 60 s stabil lief (Codex 08.11.)
        # Nach stabiler Verbindung 15 s. Sonst verdoppeln, mindestens 60 s: bei "Account offline" hoechstens 120 s, bei anderen Fehlern hoechstens 600 s.
        if verbunden_seit and time.time() - verbunden_seit > 60:
            pause = 15
        else:
            deckel = MAX_PAUSE_OFFLINE if fehler_name == "UserOfflineError" else MAX_PAUSE
            pause = min(deckel, max(60, pause * 2))
        await asyncio.sleep(pause)
