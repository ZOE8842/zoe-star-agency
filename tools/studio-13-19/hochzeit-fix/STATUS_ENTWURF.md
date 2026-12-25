# Lokaler Status des Spielservers

Dieser Entwurf für Studio-Punkt 4 bezieht sich auf Hochzeits-LIVE/03_Skripte/server/server.py mit SHA-256 `3c6ec4470764922b876f643a9059408931445749bf566a93601cd64a78df5494`. Der Patch liegt getrennt vom Server und wird nicht automatisch angewendet. Der Server bleibt aus.

## Bedeutung

`GET /status.json` verwendet den bestehenden lokalen HTTP-Port auf 127.0.0.1. Die Antwort ist JSON mit Cache-Control no-store. Ohne Statusobjekt erscheint HTTP 503 mit Status unknown. HTTP 200 liefert diese Felder.

- `status` ist zunächst unknown. Erst das Verbindungssignal der TikTok-Brücke ergibt live. Ein Verbindungsverlust ergibt unknown, ein Fehler error. Eine ausdrückliche Endmeldung oder Offline-Status 4 ergibt ended. Ein anschließendes Trennsignal erhält ended oder error. Simulator und Szenario bleiben unknown.
- `measured_at` ist der UTC-Zeitpunkt des letzten verwerteten Brückensignals oder eines Ereignisses bei bestehender Live-Verbindung. Vor der ersten Messung ist er null. Die Brücke fasst wiederholte Offline-Meldungen zusammen. Ohne neue Messung altert auch der Offline-Befund.
- `server_zeit` ist die UTC-Abrufzeit. Ein Abruf erneuert keine Messung.
- `quelle` bezeichnet den eingestellten Modus tiktok, simulator oder szenario. `run_id` kennzeichnet den Prozesslauf.

Verlässliche Sitzungszähler und strukturierte Ablehnungsgründe fehlen an der Schnittstelle. Diese optionalen Felder entfallen. Freitext, Konten und Ereignisinhalte gelangen nicht in die Antwort. Die Anzeige muss Zeit und Verfügbarkeit gesondert bewerten. Der Entwurf enthält keinen Datenweg in die Web-App.

## Gezielte Prüfung

Im Verzeichnis dieser Datei mit Python 3 und Git ausführen.

```
python -B test_server_status.py "<Pfad zur unveränderten server.py>"
```

Der Test prüft die Ausgangsfassung, wendet den Patch nur auf eine temporäre Kopie mit LF-Zeilenenden an, kompiliert sie und prüft die relevanten Klassen und den Quellenadapter mit simulierten Anfragen und Brückensignalen. Er öffnet keinen Port und startet keinen Dienst.
