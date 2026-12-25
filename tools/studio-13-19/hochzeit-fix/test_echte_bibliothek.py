"""Test gegen die ECHTE TikTokLive-Bibliothek (Aura 13-19, 25.12.2026), nur lokal, KEINE Verbindung zu TikTok.
Aufruf in einer eigenen Umgebung mit TikTokLive 7.0.1:  python test_echte_bibliothek.py [pfad-zu-bruecke.py]
Absicherung: jede Verbindung ausser nach 127.0.0.1 und jede Namensaufloesung wird im Test blockiert (Fehler).
Ablauf: Der echte TikTokLiveClient, seine echte httpx-Sitzung und die echten Methoden disconnect()/close() werden benutzt. Nur start() wird ersetzt:
es holt eine Seite von einem winzigen Testserver auf 127.0.0.1 (haelt dabei eine Keep-Alive-Verbindung offen) und meldet dann den echten UserOfflineError.
Der Testserver zaehlt, wie viele Verbindungen offen sind. Gegen das Original erwartet rot (Verbindungen bleiben offen), gegen die Korrektur gruen."""
import asyncio
import importlib.util
import socket
import sys
import types
import unittest
from pathlib import Path

HIER = Path(__file__).resolve().parent
PFAD = Path(sys.argv[1]) if len(sys.argv) > 1 and not sys.argv[1].startswith('-') else HIER / 'bruecke.py'
sys.argv = sys.argv[:1]
sys.path.insert(0, str(HIER))  # ereignis.py liegt in der Uebergabekopie im selben Ordner
sys.path.insert(0, str(HIER.parent / 'live-quelle'))

import TikTokLive  # echte Bibliothek
from TikTokLive import TikTokLiveClient
from TikTokLive.client.errors import UserOfflineError

# --- Netzsperre: nur Loopback erlaubt ---
_connect = socket.socket.connect
_connect_ex = socket.socket.connect_ex
_getaddrinfo = socket.getaddrinfo


def _erlaubt(adresse):
    return isinstance(adresse, tuple) and str(adresse[0]) in ('127.0.0.1', '::1', 'localhost')


def _connect_sicher(self, adresse):
    if not _erlaubt(adresse):
        raise OSError('Test: Verbindung ausserhalb von 127.0.0.1 blockiert')
    return _connect(self, adresse)


def _connect_ex_sicher(self, adresse):
    if not _erlaubt(adresse):
        return 1
    return _connect_ex(self, adresse)


def _getaddrinfo_sicher(host, *a, **k):
    if str(host) not in ('127.0.0.1', '::1', 'localhost'):
        raise socket.gaierror('Test: Namensaufloesung blockiert')
    return _getaddrinfo(host, *a, **k)


# Unter Windows nutzt die Standard-Schleife (Proactor) ConnectEx am Python-Socket vorbei: Selector-Schleife erzwingen, damit die Sperre greift
if sys.platform == 'win32':
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
socket.socket.connect = _connect_sicher
socket.socket.connect_ex = _connect_ex_sicher
socket.getaddrinfo = _getaddrinfo_sicher


class Ende(Exception):
    pass


class Server:
    """Winziger HTTP-Testserver auf 127.0.0.1, zaehlt offene Verbindungen."""

    def __init__(self):
        self.offen = set()
        self.gesamt = 0

    async def behandle(self, leser, schreiber):
        self.gesamt += 1
        marke = object()
        self.offen.add(marke)
        try:
            while True:
                kopf = await leser.readuntil(b'\r\n\r\n')
                if not kopf:
                    break
                schreiber.write(b'HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: keep-alive\r\n\r\nok')
                await schreiber.drain()
        except (asyncio.IncompleteReadError, ConnectionError):
            pass
        finally:
            self.offen.discard(marke)
            schreiber.close()


def lade():
    spec = importlib.util.spec_from_file_location('bruecke_echt', PFAD)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


async def szenario(modus, versuche):
    """modus: 'offline' (start holt Seite und meldet UserOfflineError) | 'haengt' (start holt Seite und haengt, Abbruch von aussen)."""
    server = Server()
    srv = await asyncio.start_server(server.behandle, '127.0.0.1', 0)
    port = srv.sockets[0].getsockname()[1]
    url = f'http://127.0.0.1:{port}/'
    clients = []
    original_init = TikTokLiveClient.__init__
    original_start = TikTokLiveClient.start

    def init(self, *a, **k):
        original_init(self, *a, **k)
        clients.append(self)

    async def start(self, **kw):
        await self.web.httpx_client.get(url)  # echte httpx-Sitzung des echten Clients, Verbindung bleibt per Keep-Alive offen
        if modus == 'haengt':
            await asyncio.Event().wait()
        raise UserOfflineError('Test: offline')

    TikTokLiveClient.__init__ = init
    TikTokLiveClient.start = start
    m = lade()
    pausen = []
    echte_sleep = asyncio.sleep

    async def sleep(s):
        pausen.append(s)
        if len(pausen) >= versuche:
            raise Ende()
        await echte_sleep(0.05)  # dem Testserver Zeit geben, Schliessen zu bemerken
    m.asyncio = types.SimpleNamespace(**{k: getattr(asyncio, k) for k in dir(asyncio) if not k.startswith('_')})
    m.asyncio.sleep = sleep
    m.raum_info = lambda konto: (None, None)
    abgebrochen = False
    try:
        if modus == 'offline':
            try:
                await m.datenstrom('testkonto', lambda ev: None, lambda *a, **k: None)
            except Ende:
                pass
        else:
            aufgabe = asyncio.create_task(m.datenstrom('testkonto', lambda ev: None, lambda *a, **k: None))
            await echte_sleep(0.5)
            aufgabe.cancel()
            try:
                await aufgabe
            except asyncio.CancelledError:
                abgebrochen = True
        await echte_sleep(0.3)  # Schliessen beim Server ankommen lassen
        ergebnis = dict(erzeugt=len(clients), sitzungen_zu=sum(1 for c in clients if c.web.httpx_client.is_closed),
                        offen_am_server=len(server.offen), gesamt_am_server=server.gesamt, abgebrochen=abgebrochen)
    finally:
        TikTokLiveClient.__init__ = original_init
        TikTokLiveClient.start = original_start
        srv.close()
        for c in clients:
            try:
                await c.web.httpx_client.aclose()  # Aufraeumen NACH der Messung, damit der Test selbst nichts offen laesst
            except Exception:
                pass
    return ergebnis


class EchteBibliothek(unittest.TestCase):
    def test_netzsperre_blockiert_alles_ausser_loopback(self):
        # Selbsttest: eine Verbindung zu einer nicht routbaren Testadresse (RFC 5737) muss sofort mit Fehler enden
        async def versuch():
            await asyncio.wait_for(asyncio.open_connection('192.0.2.1', 80), 2)  # Zeitlimit: die Sperre muss sofort greifen
        with self.assertRaisesRegex(OSError, 'blockiert'):  # genau unsere Sperre, kein beliebiger Netzfehler
            asyncio.run(versuch())

    def test_version(self):
        print('TikTokLive', getattr(TikTokLive, '__version__', '?'), file=sys.stderr)

    def test_wiederholungen_alle_sitzungen_geschlossen_und_keine_offene_verbindung(self):
        r = asyncio.run(szenario('offline', 40))
        self.assertGreaterEqual(r['erzeugt'], 30)
        self.assertEqual(r['gesamt_am_server'], r['erzeugt'], f'Nicht jeder Versuch hat eine echte Verbindung aufgebaut (Test sonst wertlos): {r}')
        self.assertEqual(r['sitzungen_zu'], r['erzeugt'], f'HTTP-Sitzungen offen geblieben: {r}')
        self.assertEqual(r['offen_am_server'], 0, f'Verbindungen am Testserver noch offen: {r}')

    def test_abbruch_von_aussen_gibt_verbindungen_frei(self):
        r = asyncio.run(szenario('haengt', 1))
        self.assertTrue(r['abgebrochen'], r)
        self.assertEqual(r['erzeugt'], 1)
        self.assertEqual(r['gesamt_am_server'], 1, f'keine echte Verbindung aufgebaut: {r}')
        self.assertEqual(r['sitzungen_zu'], 1, f'HTTP-Sitzung nach Abbruch offen: {r}')
        self.assertEqual(r['offen_am_server'], 0, f'Verbindung nach Abbruch noch offen: {r}')


if __name__ == '__main__':
    unittest.main(verbosity=2)
