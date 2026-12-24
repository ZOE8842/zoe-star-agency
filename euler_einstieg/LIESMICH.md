# euler_einstieg – Entwurf, nicht aktiv (BETRIEB-1936)

Isolierter Entwurfszweig `prep/euler-einstieg-entwurf`, Basis `prep/euler-anschluss @ 12f7f07`. Kein Start, keine Aufgabe registriert, kein limits()-Abruf. Bauform, Aktivierung, Rückweg und offene Entscheidungen stehen in `EINSTIEG.md`.

## Inhalt

- `neu/euler_dienst.py`: produktiver Einstieg für `tools/euler_aufrufer.lauf()`. Standard AUS, doppelt gesichert (`--aktiv` und `%LOCALAPPDATA%\zoe_euler\EULER_DIENST_AN.txt`).
- `neu/euler_zuteilung.py`: Schreiber für `zuteilung.json`, aufgerufen vom Raster-Haken.
- `neu/test_euler_dienst.py` (68 Tests), `neu/test_euler_dienst_versand.py` (12) und `neu/test_euler_dienst_beleg.py` (7): zusammen 87 eindeutige Tests, offline (unittest meldet 92, weil 5 Versand-Tests über einen Klassenimport doppelt laufen).
- `raster_haken.diff` und `patch_raster.py`: nur der Haken für `live_raster_sync.py`. Die Produktionsdatei selbst liegt nicht im Repo; sie ist der Stand 1e40397c7705 aus 03_Skripte.
- `entwurf/ZOE-Euler-Dienst.xml`: Entwurf der Aufgabe, deaktiviert. Lokale Kennungen sind durch Platzhalter ersetzt (`S-1-5-21-BENUTZER-SID-PLATZHALTER`, `PYTHON_EXE_PLATZHALTER`). Beim Einrichten trägt 00 die echten Werte ein.

## Tests ausführen

Die Tests erwarten den Ordneraufbau des Arbeitsordners (bei 02: `C:\Projects\_zoe_euler_einstieg`):

```
<ordner>\tools\   = tools/ dieses Repos (12f7f07)
<ordner>\basis\   = live_raster_sync.py 1e40397c7705, _schedule.py c2ae489f5afa,
                    supporter_gifts.py 5883100b9c65 (Produktionskopien, nicht im Repo)
<ordner>\entwurf\ = _export_ZOE-Pruefdienst-DE.xml (lesender Export der Prüfdienst-Aufgabe, nicht im Repo)
<ordner>\kopie\   = python -I -B patch_raster.py (erzeugt die Raster-Kopie mit Haken)
<ordner>\neu\     = neu/ dieses Ordners
```

Danach `cd neu` und `python -B -m unittest test_euler_dienst test_euler_dienst_versand test_euler_dienst_beleg`. Das Netz ist gesperrt (socket.connect wirft), die Euler-Verbindung ist nachgebildet.

Für den Vertragstest der App sind die Sendeformen maßgeblich: `Sender.senden(teil)` schickt `{"events":[...]}` bzw. `{"metrics":[...]}` je Teil, `health_senden` schickt `{"health":[...]}` per POST an `/api/sync/live-rooms` mit Bearer. Die Watchlist kommt per GET von `/api/sync/live-rooms/watchlist`.
