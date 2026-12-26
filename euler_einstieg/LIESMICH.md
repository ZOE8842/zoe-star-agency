# euler_einstieg – Entwurf, nicht aktiv (BETRIEB-1936)

Isolierter Entwurfszweig `prep/euler-einstieg-entwurf`, Basis `prep/euler-anschluss @ 12f7f07`. Kein Start, keine Aufgabe registriert, kein limits()-Abruf. Bauform, Aktivierung, Rückweg und offene Entscheidungen stehen in `EINSTIEG.md`.

## Inhalt

- `neu/euler_dienst.py`: produktiver Einstieg für `tools/euler_aufrufer.lauf()`. Standard AUS, doppelt gesichert (`--aktiv` und `%LOCALAPPDATA%\zoe_euler\EULER_DIENST_AN.txt`).
- `neu/euler_zuteilung.py`: Schreiber für `zuteilung.json`, aufgerufen vom Raster-Haken.
- `neu/test_euler_dienst.py` (70 Tests), `neu/test_euler_dienst_versand.py` (17) und `neu/test_euler_dienst_beleg.py` (9): zusammen 96 Tests, offline. Testläufe nur über den Wächter `euler_einstieg/waechter_lauf.py` (siehe EINSTIEG.md, Abschnitt Tests).
- `basis/_schedule.py`: **bereinigte Testkopie** der Produktionsdatei `03_Skripte\_schedule.py` (Produktion c2ae489f5afa). Geändert sind nur zwei Kommentarstellen (Personenzuschreibung entfernt); der Code ist gleich (AST ohne Modul-Docstring verglichen). Keine Zugangsdaten, keine Personendaten. Nur für die Tests; der Dienst lädt im Betrieb die Produktionsdatei (`euler_dienst.SCHEDULE_PFAD`). Ändert sich die Produktion, die Kopie auf dieselbe Weise neu bilden.
- `raster_haken.diff` und `patch_raster.py`: nur der Haken für `live_raster_sync.py`. Die Produktionsdatei selbst liegt nicht im Repo; sie ist der Stand 1e40397c7705 aus 03_Skripte.
- `entwurf/ZOE-Euler-Dienst.xml`: Entwurf der Aufgabe, deaktiviert. Lokale Kennungen sind durch Platzhalter ersetzt (`S-1-5-21-BENUTZER-SID-PLATZHALTER`, `PYTHON_EXE_PLATZHALTER`). Beim Einrichten trägt 00 die echten Werte ein.

## Tests ausführen

**Aus einem frischen Checkout:** aus dem Repo-Wurzelordner `python -I -B euler_einstieg/waechter_lauf.py --lesend . euler_einstieg/neu test_euler_dienst test_euler_dienst_versand test_euler_dienst_beleg` (Wächter-Pflicht, siehe EINSTIEG.md). `tools/` wird dann im Wurzelordner des Repos gefunden, `basis/_schedule.py` liegt im Repo. Es laufen 48 Tests; 48 werden mit Grund „Produktionskopie fehlt: …“ übersprungen (45 brauchen `basis/live_raster_sync.py` für `select_candidates`, 2 `kopie/live_raster_sync.py`, 1 `entwurf/_export_ZOE-Pruefdienst-DE.xml`). **Unter den übersprungenen sind alle Integrationstests**, auch die Nachstellung aus EULERNULL-1035 (`test_raum_fehlt_erstantwort_verloren_sieht_aus_wie_wiederholung`); im frischen Checkout laufen von den neuen Tests nur die Auswertungstests. Übersprungen wird nur bei diesen externen Kopien; fehlen Dateien aus dem Repo (`basis/_schedule.py`, `entwurf/ZOE-Euler-Dienst.xml`), scheitern die Tests. Bis 9b72bd7/f6e3fa6 scheiterten sie stattdessen beim Aufbau (fehlende `basis/_schedule.py`, `tools` nicht gefunden); das war keine Absicht, sondern eine Lücke im Testgerüst.

**Voller Lauf (alle 96):** zusätzlich `tools/` und die Produktionskopien neben `neu/` legen. Sobald `tools/` neben `neu/` liegt, gilt der Ordner als Arbeitsordner: Dann wird nichts mehr übersprungen, eine fehlende Kopie lässt die Tests scheitern (kein stilles Grün). Aufbau wie im Arbeitsordner (bei 02: `C:\Projects\_zoe_euler_einstieg`). Die Produktionskopien liegen bewusst nicht im Repo (große Produktionsdateien bzw. lokaler Export der Aufgabe):

```
<ordner>\tools\   = tools/ dieses Repos (aktueller Zweigstand)
<ordner>\basis\   = live_raster_sync.py 1e40397c7705 (aus 03_Skripte), _schedule.py (bereinigte Kopie aus dem Repo),
                    supporter_gifts.py 5883100b9c65 (Produktionskopien, nicht im Repo)
<ordner>\entwurf\ = _export_ZOE-Pruefdienst-DE.xml (lesender Export der Prüfdienst-Aufgabe, nicht im Repo)
<ordner>\kopie\   = python -I -B patch_raster.py (erzeugt die Raster-Kopie mit Haken)
<ordner>\neu\     = neu/ dieses Ordners
```

Danach im Arbeitsordner `python -I -B <repo>/euler_einstieg/waechter_lauf.py neu test_euler_dienst test_euler_dienst_versand test_euler_dienst_beleg` (Wächter-Pflicht). Das Netz ist gesperrt (socket.connect wirft), die Euler-Verbindung ist nachgebildet.

Für den Vertragstest der App sind die Sendeformen maßgeblich: `Sender.senden(teil)` schickt `{"events":[...]}` bzw. `{"metrics":[...]}` je Teil, `health_senden` schickt `{"health":[...]}` per POST an `/api/sync/live-rooms` mit Bearer. Die Watchlist kommt per GET von `/api/sync/live-rooms/watchlist`.
