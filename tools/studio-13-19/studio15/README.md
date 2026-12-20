# ZOE★ Studio · Aufnahme prüfen

Dieses Werkzeug läuft lokal auf dem Schnittrechner. Es prüft eine abgeschlossene Aufnahme vollständig und erstellt nur auf Wunsch einen kurzen Testschnitt. Es benötigt Python ab 3.9 und FFmpeg mit ffprobe, libx264 und AAC im PATH. Für Windows im Beispiel `python3` durch `py -3` ersetzen. Nur lokale Dateien auf einem vertrauenswürdigen Datenträger verwenden.

```sh
python3 studio_check.py "Live.mp4"
python3 studio_check.py "Live.mp4" --clip "Test.mp4" --seconds 10 --reserve-mib 2048
python3 -B -m unittest -v test_studio.py
```

- Erlaubte Eingänge sind MP4/MOV, Matroska/WebM, AVI, MPEG-TS und FLV. Die erste Videospur ohne Coverbild und die erste Tonspur werden vollständig decodiert. Mit `--track 1` die zweite Tonspur wählen.
- Mindestens zwei Bilder und eine Tonspitze über −60 dBFS sind erforderlich. Diese Schwelle erkennt Stille und sehr leise Spuren. Sie beurteilt weder Sprachverständlichkeit noch Bildinhalt, Synchronität oder einzelne Aussetzer. Die Prüfung langer Aufnahmen braucht Zeit. Pro Prozess gilt eine Grenze von zwei Stunden.
- Standardreserve 2.048 MiB auf dem Ziellaufwerk, ohne Clip auf dem Quelllaufwerk. Für die Vorschau zusätzlich 8 MiB plus 2 MiB pro Sekunde als Schätzung. Die Reserve ist kein festes Speicherlimit. Bei Bedarf für einen späteren Vollschnitt erhöhen.
- Der optionale Clip enthält die ersten 1 bis 30 Sekunden, maximal bis zum Aufnahmeende. Nach der Ausgabe prüft das Werkzeug den Clip erneut. Ist der Anfang stumm, erscheint keine Zieldatei. Das Ziel muss neu sein. Die Veröffentlichung per Hardlink benötigt z. B. NTFS oder ext4. Bei fehlender Unterstützung bleibt das Ziel gesperrt. Quelldateien bleiben erhalten.

## Anbindung am Haupt-PC

Im vorhandenen lokalen Auftragsdienst als separaten Prozess mit Argumentliste starten. Nur Dateien aus den freigegebenen Medienordnern zulassen. Je Lauf einen eindeutigen neuen Zieldateinamen wählen. Standardausgabe enthält bei gültigem Aufruf genau eine JSON-Zeile. Nur bei Exitcode 0 und `ok=true` weiterarbeiten, für die Vorschau zusätzlich `published=true` prüfen. Bei Exitcode 1 die Ursache zeigen. Exitcode 2, fehlende oder ungültige JSON-Antwort ebenfalls als gescheitert behandeln.

| Feld oder Fehler | Bedeutung |
| --- | --- |
| source, clip | Breite, Höhe, Bilderzahl, Tonspur und maximaler Pegel in dBFS |
| source_bytes, disk | Dateigröße und belegter, freier und benötigter Speicher in Bytes zum letzten Prüfzeitpunkt |
| stage | Prüfschritt, bei Erfolg done |
| no_audio, no_such_track | Tonspur fehlt oder Auswahl ungültig |
| silent_or_too_quiet, no_audio_measurement | Lautstärke oder Messung prüfen |
| no_video, no_video_frames, unreadable, decode_failed | Bild, Format oder Dateiintegrität prüfen |
| low_space | Zu wenig Speicher, Quelle behalten |
| source_changed | Aufnahme wurde verändert, später erneut prüfen |
| destination_exists | Neues Ziel wählen |
| filesystem_error | Zugriffsrechte, verfügbaren Speicher und Hardlinks prüfen |

Getestet unter Linux mit Python 3.12 und FFmpeg 7.1.6. Windows und der echte Studio-Rechner sind noch offen. Die Tests erzeugen temporäre eigene Clips. Der Aufruf startet keine Aufnahme und greift auf keine Geräte zu.
