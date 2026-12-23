# ENTWURF roomInfo-Feldtypen (QUELLEN-1648 Punkt 3) · 23.12.2026 · 02

Basis ist `prep/euler-anschluss` @ 12f7f07 (v37 von 00), exportiert nach `tools/`. Das Repo bleibt unverändert, 00 integriert. Es gibt keinen Start, keine Zusatzverbindung, keine Werte und keine Rohdaten.

## Ziel

Kommt bei einer regulär freigegebenen Euler-Verbindung eine roomInfo-Nachricht an, werden nur Feldnamen aus einer festen Liste festgehalten: ob das Feld vorhanden ist und welchen Datentyp es hat. Damit soll sich später belegen lassen, ob numerische Host-ID, sec_uid, Raum-ID und Sitzungsbeginn in roomInfo stehen und ob sie verlustfrei vorliegen (str oder int).

## Umsetzung (patch_roominfo.py)

**Adapter `zoe_euler.py`:**
- **Feste Pfadliste `ROOMINFO_PFADE`:** 560 Pfade. Sie entstehen aus den Präfixen "", data., roomInfo., room_info., room., data.room_info., data.roomInfo., liveRoom., data.liveRoom. und data.room., kombiniert mit Raumfeldern (id, roomId, owner_user_id, create_time, start_time, status, is_live und Varianten) und Personenfeldern unter owner, user und anchor (id, id_str, numeric_uid, sec_uid, unique_id, display_id, roomId, room_id und Varianten).
- **`roominfo_typen(data)`** liefert `{pfad: typ}` nur für vorhandene Pfade.
  - Typen: null, bool, int, float, str, list, dict.
  - Dazu `_form`: objekt, json_text (SDK customEvent mit json-Zeichenkette), kein_objekt, zu_gross (über 200.000 UTF-8-Bytes, geprüft vor dem Parsen), unlesbar oder fehler.
  - Die Funktion wirft nie und gibt nie Werte aus.
- **`Room._read`:** Für roomInfo wird `stats["roominfo"]` gezählt und nur die **erste** Nachricht je Raum ausgewertet. Danach läuft alles weiter wie bisher: ignoriert, kein Raumbeleg, kein Ereignis, kein Stopp bei fremder roomId, so wie in v37.
- Das Ergebnis von `probe`/`euler_einmal` trägt zusätzlich `roominfo_typen`, aber nur wenn vorhanden (sonst fehlt der Schlüssel). Endet die Verbindung mit einer Ausnahme (z. B. Code 4006 oder fremde roomId), fehlt das Feld.

**Aufrufer `euler_aufrufer.py`:**
- `roominfo_festhalten` zählt je Markt in `<Euler-Kontrollordner>/roominfo_typen.json`: Nachrichten, Formen und `pfad=typ`-Paare.
- Abgelegt wird nur, was zur festen Pfadliste des Adapters und zu den festen Typ- und Formnamen passt. Raum, Handle und Werte werden nie gespeichert.
- Geschrieben wird atomar und ohne Umleitung. Ein Fehler wird verschluckt und hat keine Wirkung auf Zustand, Versand und Health.

## Tests

- `tools/test_euler_roominfo.py`: 19 eigene Tests grün. Gegen 12f7f07 rot, die Funktionen fehlen dort.
- Gesamtsuite `tools/` (54 Testdateien, 1256 Tests) grün.
  - `test_euler_*` laufen mit `python -I -B`.
  - `test_zoe_*` laufen mit `python -B`, weil `-I` das Skriptverzeichnis nicht in den Suchpfad nimmt.
  - `test_zoe_start_de` läuft über `-m unittest`.

## Grenzen

- Ob roomInfo überhaupt kommt und welche Struktur es hat, zeigt erst eine regulär freigegebene Verbindung. Dieser Entwurf startet keine.
- Die Pfadliste ist geraten aus REST-SDK 0.9.2, TikTokLive room_info und Euler-FAQ. Felder außerhalb der Liste bleiben unsichtbar, ohne Werte und ohne Namen. Das ist so gewollt.
- Der Typ allein belegt nicht, dass ein Wert verlustfrei ist (int über 2^53 in JSON). Das prüft Python json exakt. Andere Leser können runden, das gehört zur späteren Bewertung.

## Runde 2 (23.12.2026)

- Codex R1 P2: beide Märkte werden beim Fortschreiben streng aus dem erlaubten Schema neu aufgebaut (Altdaten, fremde Märkte, Marker fallen weg). Codex R1 P3: Grenze in UTF-8-Bytes vor dem Parsen.
- Prüfer R1 P2: `euler_einmal` reicht `roominfo_typen` weiter. P3: Aufruf von `roominfo_festhalten` erst nach Halt-Entscheidung und entferntem Vorbehalt; zusätzliche Präfixe/Personenfelder; schlanke Testbasis.
- Bekannte Grenze: Eine kaputte Bestandsdatei `roominfo_typen.json` bleibt bytegleich, die Diagnose schreibt dann still nichts mehr (keine Wirkung auf Halt, Versand, Health; kein Zähler). Ein Mensch löscht die Datei.
- Rest-P3 (nicht geändert): kein roter Test für die Reihenfolge des Aufrufs (nur Endzustand geprüft); bei Abbruch der Verbindung fehlt die Diagnose; `v` in der Bestandsdatei wird nur locker geprüft (folgenlos, wird mit v=1 neu geschrieben).
