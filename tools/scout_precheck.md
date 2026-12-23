# Scout-Vorcheck V2 (nach V1)

Offline-Test auf Linux oder Windows mit Python, av 19.0.2, numpy 2.2.3 und faster-whisper 1.2.1 samt lokalem mehrsprachigem CTranslate2-Modell. Kein Webserver. Ein Prozess pro autorisierter Probe. Im Testsystem ohne Netz mit begrenztem RAM und Zeitlimit ausführen.

    python -B tools/test_scout_precheck.py
    timeout 60s python -B tools/scout_precheck.py --format mp4 --model /models/whisper-small < freigegebene-probe.mp4

Die Quelle muss einen vollständigen Clip von 15 bis 16 Sekunden liefern (maximal 16 MiB, MP4, FLV oder MPEG-TS). Nur Bytes per stdin. Keine URLs, keine Feed-Cover und keine Zugangsdaten. Ausgabe ist eine einzelne JSON-Zeile. Bei Exitcode ungleich null, Timeout oder fehlender Zuordnung zum aktuellen Raum das Ergebnis verwerfen. Ein fehlender Ton ergibt unknown. Das Programm speichert keine Medien oder Transkripte.

## Anbindung nach Quellenprüfung durch 02 und Review durch 00

Die aufrufende Instanz hält Markt, Raum, Creator, Sitzung und Beobachtungszeit zusammen. Sie darf nur labels aus einem erfolgreichen Ergebnis an dieselbe aktuelle scout_feed-Zeile anhängen. Vorhandene Labels einschließlich neu bewahren, deduplizieren, nie mehr als zehn liefern. Bei einer neuen Beobachtung die alten Vorcheck-Hinweise verwerfen. Dafür muss die aufrufende Instanz `merge_labels(vorhandene, neue)` aus scout_precheck.py nutzen: neu/backstage/fr_suche bleiben, nur die eigenen Hinweise (OWN) werden ersetzt, V1-Signale anderer Quellen bleiben, höchstens zehn. Das Tool selbst ruft die Funktion nicht auf. Kein Eingriff in Agenturstatus, Auftragswarteschlange oder Supporter-Erfassung.

--verified-gaming-category ausschließlich bei belegter Gaming-Kategorie der aktuellen Sitzung verwenden. Ein Spiel im Titel oder Nutzername reicht nicht. Keine automatische Bildklassifikation von Spielen. Bei fehlender Medienquelle die belegte Gaming-Kategorie separat über V1 liefern.

60 Bildstichproben in 15 Sekunden können auf ein gleichbleibendes Bild, Dunkelheit oder eine kurze Wiederholung hinweisen. Kein Beleg für einen leeren Raum. Drei Sprachfenster von je fünf Sekunden müssen jeweils mindestens zwei Sekunden Sprachaktivität enthalten und dieselbe Sprache mit mindestens 0,90 melden. Auch dann bleibt eine arabische Tonprobe nur ein Hinweis. Unsicherheit, Mehrsprachigkeit und Hinweise ändern die Reihenfolge nicht. Nur bestätigte V1-Gründe stellen eine Zeile zurück.
