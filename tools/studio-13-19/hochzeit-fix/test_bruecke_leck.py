"""Test: Verbindungs-Leck der Hochzeits-LIVE-Bruecke (Aura 13-19, 25.12.2026). Rein lokal, ohne Netz.
Aufruf: python test_bruecke_leck.py [pfad-zu-bruecke.py]   (Standard: die korrigierte Kopie neben diesem Test)
Der Test ersetzt TikTokLive durch einen Nachbau, zaehlt erzeugte und geschlossene Clients, Wartezeiten, Logeintraege und Abbruchverhalten.
Gegen das Original erwartet rot (Leck), gegen die korrigierte Kopie gruen.
Nachbau-Grundlage (Quelltext gelesen): TikTokLive 6.6.5 und 7.0.1 haben beide disconnect(close_client=False), das die HTTP-Sitzung nicht schliesst,
und close() -> web.close() -> httpx.aclose() als einzigen Weg, sie zu schliessen. Der Test beweist nicht, dass keine weitere Undichtigkeit existiert.
Gegen die ECHTE Bibliothek: test_echte_bibliothek.py (eigene Umgebung mit TikTokLive 7.0.1)."""
import asyncio
import importlib.util
import sys
import types
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
PFAD = Path(sys.argv[1]) if len(sys.argv) > 1 and not sys.argv[1].startswith('-') else HIER / 'bruecke.py'
sys.argv = sys.argv[:1]
sys.path.insert(0, str(HIER))  # ereignis.py liegt in der Uebergabekopie im selben Ordner
sys.path.insert(0, str(HIER.parent / 'live-quelle'))  # ereignis.py (eigene Kopie)


class UserOfflineError(Exception):
    pass


class Verhalten:
    """Steuert die Nachbau-Clients. start: 'offline' | 'fehler' | 'ok'. disconnect: 'ok' | 'fehler' | 'abbruch'. close: 'ok' | 'fehlt'."""

    def __init__(self, start='offline', disconnect='ok', close='ok', langsames_web_close=False, haengendes_web_close=False):
        self.start, self.disconnect, self.close = start, disconnect, close
        self.langsames_web_close = langsames_web_close
        self.haengendes_web_close = haengendes_web_close
        self.beim_schliessen = None
        self.haengende_beendet = None
        self.beim_disconnect = None


def nachbau(v):
    erzeugt, geschlossen = [], []

    class Client:
        def __init__(self, unique_id=None):
            self.id = len(erzeugt)
            erzeugt.append(self)

        def add_listener(self, *_):
            pass

        async def start(self, **_):
            if v.start == 'offline':
                raise UserOfflineError('offline')
            if v.start == 'fehler':
                raise RuntimeError('anderer Fehler')
            fut = asyncio.get_running_loop().create_future()
            fut.set_result(None)
            return fut  # "task": sofort fertig

        async def disconnect(self, close_client=False):
            if v.disconnect == 'fehler':
                raise RuntimeError('disconnect geht nicht')
            if v.disconnect == 'abbruch':
                raise asyncio.CancelledError()
            if v.disconnect == 'langsam':
                v.beim_disconnect.set()
                await asyncio.sleep(0.2)
            if close_client:
                geschlossen.append(self.id)

    if v.close == 'ok':
        # wie TikTokLive 7.0.1: web.close() schliesst die HTTP-Sitzung; client.close() schliesst sie auch, wirft aber danach in einer laufenden Schleife
        class Web:
            def __init__(self, client_id):
                self.client_id = client_id

            async def close(self):
                geschlossen.append(self.client_id)

        Client.web = property(lambda self: Web(self.id))

        async def close(self):
            geschlossen.append(self.id)
            raise RuntimeError('This event loop is already running')
        Client.close = close
        if v.langsames_web_close:
            async def langsam(self):
                v.beim_schliessen.set()
                await asyncio.sleep(0.2)
                geschlossen.append(self.client_id)
            Web.close = langsam
        if v.haengendes_web_close:
            async def haengt(self):
                v.beim_schliessen.set()
                try:
                    await asyncio.Event().wait()
                except asyncio.CancelledError:
                    v.haengende_beendet.set()  # das haengende Schliessen wurde nach dem Zeitlimit abgebrochen
                    raise
            Web.close = haengt

    tl = types.ModuleType('TikTokLive')
    tl.TikTokLiveClient = Client
    ev = types.ModuleType('TikTokLive.events')
    for n in ['CommentEvent', 'ConnectEvent', 'DisconnectEvent', 'FollowEvent', 'GiftEvent', 'JoinEvent', 'LikeEvent', 'LiveEndEvent', 'ShareEvent']:
        setattr(ev, n, type(n, (), {}))
    sys.modules['TikTokLive'] = tl
    sys.modules['TikTokLive.events'] = ev
    return erzeugt, geschlossen


class Ende(Exception):
    pass


def lade():
    spec = importlib.util.spec_from_file_location('bruecke_test', PFAD)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


async def lauf(m, versuche, raum_folge=None, zeit=None):
    """Fuehrt datenstrom aus, bis 'versuche' Wartezeiten angefallen sind. Rueckgabe: (Pausen, Logeintraege)."""
    pausen, logs = [], []
    echte_sleep = asyncio.sleep

    async def sleep(s):
        pausen.append(s)
        if len(pausen) >= versuche:
            raise Ende()
        await echte_sleep(0)
    m.asyncio = types.SimpleNamespace(**{k: getattr(asyncio, k) for k in dir(asyncio) if not k.startswith('_')})
    m.asyncio.sleep = sleep
    folge = list(raum_folge or [])
    m.raum_info = lambda konto: (folge.pop(0) if folge else (None, None))  # Standard: Seite nicht lesbar, es wird verbunden
    if zeit:
        m.time = types.SimpleNamespace(time=zeit)
    try:
        await m.datenstrom('testkonto', lambda ev: None, lambda *a, **k: logs.append((a, k)))
    except Ende:
        pass
    return pausen, logs


class Leck(unittest.TestCase):
    def fahre(self, v, versuche=7, **kw):
        erzeugt, geschlossen = nachbau(v)
        pausen, logs = asyncio.run(lauf(lade(), versuche, **kw))
        return erzeugt, geschlossen, pausen, logs

    def test_jeder_client_wird_geschlossen(self):
        erzeugt, geschlossen, _, _ = self.fahre(Verhalten())
        self.assertGreaterEqual(len(erzeugt), 5)
        self.assertEqual(sorted(set(geschlossen)), sorted(c.id for c in erzeugt), 'nicht alle HTTP-Sitzungen geschlossen (Leck)')

    def test_schliessen_auch_wenn_disconnect_fehlschlaegt(self):
        erzeugt, geschlossen, _, _ = self.fahre(Verhalten(disconnect='fehler'))
        self.assertEqual(sorted(set(geschlossen)), sorted(c.id for c in erzeugt), 'Leck bei fehlgeschlagenem disconnect')

    def test_offline_pausen_bis_120(self):
        _, _, pausen, _ = self.fahre(Verhalten('offline'), versuche=8)
        self.assertEqual(pausen[:3], [60, 120, 120])
        self.assertLessEqual(max(pausen), 120)

    def test_andere_fehler_bis_600(self):
        _, _, pausen, _ = self.fahre(Verhalten('fehler'), versuche=9)
        self.assertEqual(pausen[:5], [60, 120, 240, 480, 600])
        self.assertLessEqual(max(pausen), 600)

    def test_versuche_je_stunde_sinken(self):
        _, _, p_fehler, _ = self.fahre(Verhalten('fehler'), versuche=9)
        self.assertLess(3600 / (sum(p_fehler[-3:]) / 3), 10, 'bei anderen Fehlern weiter mehr als 10 Versuche pro Stunde')
        _, _, p_offline, _ = self.fahre(Verhalten('offline'), versuche=9)
        self.assertLess(3600 / (sum(p_offline[-3:]) / 3), 40, 'bei offline weiter mehr als 40 Versuche pro Stunde')

    def test_pause_wird_nach_lesbarer_offline_seite_zurueckgesetzt(self):
        # drei Fehlversuche (Seite nicht lesbar), dann Offline-Phase (30 s), dann wieder Fehler: Pause startet wieder bei 60
        folge = [(None, None)] * 3 + [(5, 4)] * 2 + [(None, None)]
        _, _, pausen, _ = self.fahre(Verhalten('fehler'), versuche=7, raum_folge=folge)
        self.assertEqual(pausen, [60, 120, 240, 30, 30, 60, 120])

    def test_nach_stabiler_verbindung_15_sekunden(self):
        t = iter(range(1000, 20000, 200))  # jede Abfrage 200 s spaeter: "stabil" (ueber 60 s)
        _, _, pausen, _ = self.fahre(Verhalten('ok'), versuche=3, zeit=lambda: next(t))
        self.assertEqual(pausen, [15, 15, 15])

    def test_abbruch_im_aufraeumen_geht_nicht_verloren(self):
        v = Verhalten('offline', disconnect='abbruch')
        erzeugt, geschlossen = nachbau(v)
        with self.assertRaises(asyncio.CancelledError):
            asyncio.run(lauf(lade(), 5))
        self.assertEqual(sorted(set(geschlossen)), [erzeugt[0].id], 'close() muss trotz Abbruch laufen')

    def test_close_fehler_des_clients_wird_vermieden(self):
        # 7.0.1: client.close() wirft nach dem Schliessen. Die Korrektur nimmt web.close() und loggt keinen Aufraeumfehler.
        _, _, _, logs = self.fahre(Verhalten('offline'), versuche=3)
        self.assertFalse(any(a and a[0] == 'tiktok_aufraeumen_fehler' for a, _ in logs), 'unnoetiger Aufraeumfehler im Log')

    def test_abbruch_waehrend_web_close_unterbricht_das_schliessen_nicht(self):
        async def ablauf():
            v = Verhalten('offline', langsames_web_close=True)
            v.beim_schliessen = asyncio.Event()
            erzeugt, geschlossen = nachbau(v)
            aufgabe = asyncio.create_task(lauf(lade(), 5))
            await asyncio.wait_for(v.beim_schliessen.wait(), 5)  # close() laeuft gerade
            aufgabe.cancel()  # Abbruch von aussen MITTEN im Schliessen
            with self.assertRaises(asyncio.CancelledError):
                await aufgabe
            await asyncio.sleep(0.5)  # das Schliessen darf trotzdem fertig werden
            return erzeugt, geschlossen
        erzeugt, geschlossen = asyncio.run(ablauf())
        self.assertIn(erzeugt[0].id, geschlossen, 'Schliessen wurde durch den Abbruch unterbrochen')

    def test_haengendes_schliessen_wird_auch_nach_abbruch_von_aussen_beendet(self):
        async def ablauf():
            v = Verhalten('offline', haengendes_web_close=True)
            v.beim_schliessen, v.haengende_beendet = asyncio.Event(), asyncio.Event()
            nachbau(v)
            m = lade()
            m.AUFRAEUM_LIMIT = 0.3  # Zeitlimit fuer den Test verkuerzen
            aufgabe = asyncio.create_task(lauf(m, 5))
            await asyncio.wait_for(v.beim_schliessen.wait(), 5)
            aufgabe.cancel()  # Abbruch von aussen, waehrend close() haengt
            with self.assertRaises(asyncio.CancelledError):
                await aufgabe
            await asyncio.wait_for(v.haengende_beendet.wait(), 3)  # darf nicht endlos weiterlaufen
        asyncio.run(ablauf())

    def test_zeitlimit_ohne_abbruch_von_aussen_beendet_den_datenstrom_nicht(self):
        # Hängendes close(), niemand bricht von aussen ab: nach dem Zeitlimit geht es mit der Pause weiter (kein CancelledError, kein Ende)
        async def ablauf():
            v = Verhalten('offline', haengendes_web_close=True)
            v.beim_schliessen, v.haengende_beendet = asyncio.Event(), asyncio.Event()
            nachbau(v)
            m = lade()
            m.AUFRAEUM_LIMIT = 0.3
            pausen, logs = await lauf(m, 2)  # zwei Wartezeiten = mindestens zwei vollstaendige Versuche
            return pausen, logs
        pausen, logs = asyncio.run(ablauf())
        self.assertEqual(len(pausen), 2, 'Datenstrom wurde durch das Zeitlimit beendet')
        self.assertTrue(any(a and a[0] == 'tiktok_aufraeumen_fehler' and k.get('fehler') in ('Zeitlimit', 'TimeoutError') for a, k in logs), 'Zeitlimit nicht im Log')

    def test_wecker_bindung_je_aufraeumschritt(self):
        # Abbruch von aussen WAEHREND disconnect (laeuft 0,2 s weiter), danach zweiter Abbruch WAEHREND close (haengt).
        # Wuerde der Wecker von disconnect (beim Fertigwerden) den Wecker von close loeschen, bliebe close ewig haengen.
        async def ablauf():
            v = Verhalten('offline', disconnect='langsam', haengendes_web_close=True)
            v.beim_schliessen, v.haengende_beendet, v.beim_disconnect = asyncio.Event(), asyncio.Event(), asyncio.Event()
            nachbau(v)
            m = lade()
            m.AUFRAEUM_LIMIT = 0.5
            aufgabe = asyncio.create_task(lauf(m, 5))
            await asyncio.wait_for(v.beim_disconnect.wait(), 5)
            aufgabe.cancel()  # erster Abbruch, disconnect laeuft noch
            await asyncio.wait_for(v.beim_schliessen.wait(), 5)  # close hat begonnen
            aufgabe.cancel()  # zweiter Abbruch, close haengt, disconnect wird erst jetzt fertig
            with self.assertRaises(asyncio.CancelledError):
                await aufgabe
            await asyncio.wait_for(v.haengende_beendet.wait(), 4)  # der Wecker von close muss das Haengende beenden
        asyncio.run(ablauf())

    def test_fehlendes_close_ist_im_log_sichtbar(self):
        _, _, _, logs = self.fahre(Verhalten('offline', close='fehlt'), versuche=3)
        self.assertTrue(any(a and a[0] == 'tiktok_aufraeumen_fehler' for a, _ in logs), 'verbleibendes Leck nicht im Log sichtbar')


if __name__ == '__main__':
    unittest.main(verbosity=2)
