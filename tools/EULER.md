# An Aura, 00, 02 und 04 · EulerStream für ZOE · 23.12.2026

Nesip möchte alle im vorhandenen Zugang sinnvoll nutzbaren Euler-Funktionen für LIVE-Scouting, Supporter und Creator-Profile ausschöpfen. Kein Tarifwechsel, kein Umzug, keine Freigabe zur Umgehung der Quellensperre. Der separate Patch ZOE-Euler-2312.patch liegt im Übergabeordner. Basis hotfix/u719 bei 1f63dc3. Nur neue Dateien, keine Migration, keine Änderungen am laufenden Portal.

## Was jetzt am Haupt-PC geprüft werden kann

- 02 bitte im vorhandenen autorisierten Dienstkontext die Kontingente abrufen. tools/zoe_euler.py liest bei Direktaufruf nur EULER_API_KEY aus der Prozessumgebung und ruft accounts/me sowie accounts/me/rate_limits auf. Alternativ limits mit dem bereits im Dienst geladenen Schlüssel aufrufen. Keine Schlüssel kopieren, kein Logging von URLs oder Rohantworten. Nur die aggregierten Grenzwerte und den im Dashboard bestätigten Tarif zurückmelden. Die anonyme Auskunft ist kein Kontonachweis.
- Die Kontingente für parallele Räume, verschiedene Räume pro Tag und Webhooks separat prüfen. Falls freigegeben, LIVE-Startmeldungen für priorisierte Team-Profile prüfen. Sie sind nur ein Anlass zur aktuellen Raumprüfung. Keine Agenturfreiheit aus Startmeldungen, Rankings oder Agenturverzeichnissen ableiten. Masterliste, Prüfdienst und Backstage bleiben eigenständig.
- 04 bitte gespeicherte, zur internen Auswertung erlaubte v3-Bundles gegen Room.convert prüfen, sofern vorhanden. Keine echten Ereignisse oder personenbezogenen Daten weiterreichen. Die benötigten Felder sind im SDK typisiert. Die tatsächliche Lieferung ist offen. Rückmeldung bitte auch zu Bild, Laufzeit, Zuschauerwerten, Geschenkwert und Empfänger bei Gast-LIVEs.

## Schnittstelle und Prüfgrenzen

Python 3.11+ für Verarbeitung und Kontingentprüfung. Für die isolierte Probe und deren Mock-Test zusätzlich websockets mit synchronem Client, lokal getestet mit 17.4. Keine automatische Installation.

- Room(market, room_id, creator_id, started_at) mit belegter sec_uid und ISO-Zeit aus einer bestehenden, eindeutig zugeordneten Sitzung. Kein automatischer Wechsel vom Signaturweg. Keine Verbindung bei bestehender Sperre.
- Room.convert(bundle, snapshot, now_ms) erwartet Euler-JSON v3 mit messages und eine vollständige aktive ZOE-Watchlist mit generated_at, count und items. Watchlist spätestens nach fünf Minuten erneuern. Bei fehlender Aktivierung, unklarer Zuordnung oder unbekannter ID keine Host-Zurechnung. Nachlauf ist standardmäßig nicht in Echtzeit. Keine Katalog-Hochrechnung. Nur echte Eintrittsnachrichten. Den Wert von RoomUserSeq.total vor produktiver Nutzung mit einer echten zeitgleichen Zuschaueranzeige vergleichen.
- batches erzeugt Teilpakete für die bestehende autorisierte Sync-Warteschlange. Im Patch selbst kein POST. Vor Integration sicherstellen, dass der Raum vorhanden ist. Nur einen Leser pro Sitzung betreiben und Ereignis-ID sowie Serienende mit supporter_gifts.py abgleichen. Keine Doppelerfassung über zwei Quellen. Keine unkontrollierte Erzeugung von Prüfaufträgen oder Alarmen.
- probe ist eine getrennte, nicht automatisch gestartete Diagnose mit ausschließlich aggregierter Ausgabe. Erst nach Freigabe durch den zuständigen Betreiber und Klärung der abgelehnten Verbindung für einen isolierten eigenen Testraum. Der Hauptdienst muss den echten Sperrordner, seine Freigabeprüfung, das persistente Versuchsbudget, den apiKey aus der Dienstumgebung (Gratisplan, kein jwtKey; nur nach Ende der TikTok-Sperre) und die Watchlist liefern. Jeder Fehler geht an die bestehende Stoppregel. Ein Versuch, bis zu 60 Sekunden, keine Wiederholung. Keine produktiven Datenbankzugriffe.
- Die CSV- oder JSON-Rohdaten von Zuschauern gehören weder in Drive noch ins Portal. Nur markierte Ereignisse und aggregierte Kennzahlen ausgeben.

## Lokale Prüfung

11 Python-Tests und ein Schnittstellentest mit den Zod-Schemata des Portals und der echten Zuordnungsfunktion für DE und FR bestanden. Ausschließlich isolierte Testfälle. Keine Bestätigung eines realen Empfangs.

    python -B -m unittest discover -s tools -p test_zoe_euler.py
    node --test tests/euler-contract.test.cjs

Quellen sind die [Euler-Kontenschnittstelle](https://www.eulerstream.com/docs/api/accounts), die [WebSocket-Referenz](https://www.eulerstream.com/docs/api/tiktok-web-socket-api), das [SDK](https://github.com/EulerStream/Euler-WebSocket-SDK/tree/2dc025f727ed895892cd162787f388d7ef223992) mit tiktok-live-proto-full-types 0.2.0 und die [Tarifübersicht](https://www.eulerstream.com/pricing).

## Nachtrag 04 · 23.12.2026

Angeglichen an supporter_gifts.py: Empfaenger ueber toUser.id gegen host_id (ohne ID unknown, Gast verworfen, Host unklar unknown), event_id g:<raum>:<groupId|msgId>:wl_<ref> bzw. v:<raum>:wl_<ref>, erstes Ereignis gilt, Abgleich ueber alle Buendel. probe() nutzt apiKey. Waehrend einer bestehenden TikTok-Sperre (GESPERRT.txt) keine Verbindung, auch nicht ueber EulerStream. (Ueberholt durch Entscheidung Nesip 23.12. ~06:45: die Sperre des alten Lesers gilt nicht fuer Euler; Euler hat einen eigenen Kontrollordner mit eigener GESPERRT.txt, siehe Abschnitt Produktive Einbindung.)

## Angleichung an supporter_gifts (23.12.2026, Agent 00, nur Vorbereitung)

Maßstab: laufendes `supporter_gifts.py` (SHA 5883100b…). Angeglichen sind die Punkte 1 bis 7 aus dem Abgleich:
Host nur mit `host_is_clear` (Host-ID, `host_sec_uid == creator_id`), Serie `int(groupId) or int(msgId)`
(<= 0: kein Ereignis; bewusst strenger als supporter_gifts, SERIENID-1420/SERIENTEST-1615: Kennung nur als `int` oder
als Zeichenkette mit ASCII-Dezimalzahl, optional `-`, Leerraum außen erlaubt; `bool`, `float`, `"+1"`, `"1_0"` und
Vollbreiten-/Unicode-Ziffern zählen als invalid und belegen keine Serie; Zeichenketten bei Euler sind bisher nur aus
Testdaten bekannt), Duplikatschutz je Lauf über `(market, event_id)`, keine msgId-Pflicht,
offen nur bei `gift.type == 1` und `repeatEnd != 1`, unbelegte Anzahl → kein Datensatz, ID nicht gemerkt (EULER-0608, bewusst anders als supporter_gifts), `Anzahl × diamondCount` 0 bis 100.000.000.
Zahlen werden genau wie dort mit `int(x or 0)` gewandelt (für die Serienkennung nach der obigen Typprüfung).

Pflicht bei einer späteren Integration: Der Laufrahmen übergibt allen `Room`-Instanzen eines Laufs
dieselbe Menge `seen`. Die Abbildung von `streakable`/`streaking` auf Euler v3 ist noch nicht an echten
v3-Aufzeichnungen belegt. Nicht geändert (zur Entscheidung bei Codex): Zeitfenster, occurred_at,
realtime, Watchlist-Validierung, Raumzulassung (Punkte 8 bis 11).

Gleichheitstests: `tools/test_zoe_euler_angleich.py` lädt `supporter_gifts.py` nur lesend
(`SUPPORTER_GIFTS_PY`, sonst Drive-Pfad). Fehlt die Datei, werden nur diese Vergleiche übersprungen.

### EULER-ONLY-0540 (Codex-Entscheidung, umgesetzt isoliert)

- P1: Empfänger-ID passt zum Host, gültige Empfänger-secUid widerspricht → unknown (kein Host, kein Host-Alarm).
- 8: Quellzeit wie `source_time` (s/ms), ohne Zeitbeleg kein Ereignis, vor Sitzungsbeginn oder Watchlist-Aktivierung verwerfen, `occurred_at = min(Quellzeit, Ankunft)`.
- 9: Echtzeit nur ab Verbindungsbeginn − 5 s und höchstens 60 s alt.
- 10: Watchlist zeilenweise; ungültige Zeilen fallen weg (`watch_complete = False`), widersprüchliche Identitäten (auch über ungültige Zeilen) fallen ganz weg, unvollständige Gesamtantwort, älter als 5 Min. oder mehr als 30 s in der Zukunft der lokalen Uhr (`WATCH_CLOCK_SKEW_MS`, Entwurf Uhr-Toleranz) → keine Markierung. Die Liste wird je Raumversuch (`probe`) einmal geholt und nicht verlängert; läuft sie während des Lesens ab, bleiben Ereignisse unmarkiert und `watch_complete_lauf` bleibt falsch. Eine spätere neue Liste (direkter `convert`-Aufruf) markiert nur neue Ereignisse und heilt den Lauf nicht.
- 11: fehlende Host-ID → unknown; Raumzulassung bleibt streng.
- Laufrahmen `EulerLauf`: eine `seen`-Menge, je Raum-ID höchstens ein Leser, Raum bleibt im Lauf einem Markt zugeordnet, nur Quelle `euler`, kein Rückfall. Er fordert keine Scouting-Freigabe; Raumfreigabe/eindeutige Sitzung und die Sperre prüft der Aufrufer (probe.guard).
- EULER-0608: Ohne belegte Menge (fehlend, 0, ungültig, Kommazahl) wird kein Datensatz ausgegeben und die ID nicht gemerkt (`count_unbelegt`). Die erste gültige Meldung derselben Serie zählt genau einmal. Keine künstliche 1.

### NUR-EULER-0637 (vorbereitet, nicht integriert)

- Euler ist im Adapter der einzige Verbindungsweg (`wss://ws.eulerstream.com`). Kein TikTokLive-Import, kein Rückfall, kein zweiter Versuch: `EulerLauf.versuch()` erlaubt genau einen Versuch je Raum und Lauf, auch nach Neuöffnen.
- Vier Zustände (`ZUSTAENDE`): `lokale_startsperre` (GESPERRT.txt oder keine Freigabe, Euler nicht kontaktiert), `euler_ungeprueft` (kein Versuch oder kein belegter Euler-Code), `euler_abgelehnt` (HTTP-Status beim Handshake oder Schließcode von Euler, auch unbekannte Codes), `verbunden` (mit `ende=normal_<code>` bei 1000/4005/4404). Die lokale Sperre erscheint nie als Euler-Fehler.
- Die Prüfung der GESPERRT.txt vor dem Handshake ist unverändert (kein Ausnahmeweg, kein Ablauf).
- Die Zuordnung des lokalen Altleserstatus nur zum Direktleser ist NICHT umgesetzt (Geltungsbereich nicht belegt, Prüfung bei 02/04).

### EULER-STATUS-TEST-0641 und Versuchsbuch (vorbereitet, nicht integriert)

- "verbunden" nur mit Raumbeleg: mindestens eine Webcast-Nachricht mit passender `common.roomId` (Feld typisiert in v3.d.ts, echter Mitschnitt fehlt). Offener Socket, ignorierte Frames, `room.status` (connected/connecting), `roomInfo` oder `workerInfo` sind kein Beleg; ohne Beleg bleibt der Zustand `euler_ungeprueft`, auch bei 1000/4005/4404. Widerspruch (falsche roomId) stoppt. Ergebnis zählt `ereignisse` getrennt vom Beleg. Keine Rohframes, keine Personendaten.
- Nur die eigene Sperre (`LokaleStartsperre`) gilt als lokaler Stopp; ein anderer PermissionError aus connect() ist `euler_ungeprueft`.
- `VersuchsBuch(path)`: muss einmalig ausdrücklich angelegt werden (`anlegen()`, nie überschreiben); fehlt die Datei oder ist sie unlesbar -> kein Versuch. Dauerhaft je Markt und Raum ein Versuch über Läufe hinweg, Lesen–Prüfen–Schreiben unter exklusiver Sperrdatei `<datei>.lock` (liegt sie, kein Versuch). Nach jedem Ergebnis außer `verbunden` (mit Raumbeleg) oder eigener lokaler Sperre: Halt in der Datei UND als `<datei>.halt`; ein Mensch setzt beides zurück. Kann der Halt nicht gespeichert werden, wirft `nach_ergebnis()` RuntimeError. Nutzung: `reserve_once=buch.reserve_once`, danach `buch.nach_ergebnis(ergebnis_oder_ausnahme)`.
- Betrieb Versuchsbuch: nur auf lokaler Platte und nur von einem Rechner (Sperrdatei ist nicht rechnerübergreifend, nicht auf Drive-Sync). Zurücksetzen durch einen Menschen: `<datei>.halt` löschen, `pruefung_noetig` auf false setzen und eine liegengebliebene `<datei>.lock` entfernen. Ein Ergebnis, das kurz vor dem Halt begonnen hat, lässt sich nicht nachträglich verhindern; Folgeversuche sind blockiert.

### Produktive Einbindung (vorbereitet, nicht integriert, Auftrag 23.12. 06:58)

- Entscheidung Nesip (ENTSCHEIDUNGEN_NESIP.md, 23.12. ~06:45): Die lokale Startsperre des alten Lesers gilt nicht für Euler. Euler hat einen EIGENEN Kontrollordner (z. B. `%LOCALAPPDATA%\zoe_euler`) mit eigener `GESPERRT.txt`, `versuche.json` und `instanz.lock`. Die `GESPERRT.txt` des alten Lesers wird vom Euler-Weg nie gelesen, geändert oder gelöscht und gilt unverändert für TikTokLive.
- `euler_einmal(room, handle, api_key, control_dir=<Euler-Ordner>, approved, watchlist, kontingent, frist_s=60)`: eine Instanz, Kontingentprüfung als Pflicht (nur `True` erlaubt den Versuch, sonst Halt; abgefragt erst nach Euler-Sperre, Freigabe und Buch-Halt), ein Versuch je Raum dauerhaft, Gesamtfrist höchstens 60 s inklusive Aufbau und Abbau. Jedes Ergebnis außer `verbunden` (mit Raumbeleg) oder eigener lokaler Sperre: eigene Euler-`GESPERRT.txt` und Halt im Versuchsbuch, kein zweiter Versuch, kein anderer Leser.
- EULER-RAUMGRENZE-0657: jede Webcast-Nachricht (auch Chat) mit fremder `common.roomId` stoppt; Beleg nur aus ausgewerteten Typen.
- Rückweg: Euler-Weg abschalten = Aufrufer startet `euler_einmal` nicht mehr bzw. `GESPERRT.txt` im Euler-Ordner anlegen; der alte Leser bleibt durch seine eigene Sperre unverändert gesperrt. Kein Datenbankeingriff nötig (Ereignisse wie bisher über die Import-API).
- Verwaiste Sperrdateien (`instanz.lock`, `versuche.json.lock`) nach hartem Abbruch blockieren dauerhaft (sicherer Zustand); ein Mensch löscht sie nach Prüfung. Kontrollordner nur auf lokaler Platte, nicht auf Drive, und nie der Ordner des alten Lesers. `kontingent` ist Pflicht und muss genau `True` liefern (ein direkt übergebenes `limits` liefert ein dict und ergibt daher nie einen Versuch).

## EULER-WERT-0901 (23.12.2026, Agent 00)

**Diamantwert:** `diamonds` bleibt `None`, als Vertrag getestet (`tools/test_zoe_euler_0901.py`). Den Patch von Codex (`count × diamondCount`) habe ich nicht übernommen.
- Eulers eigene Doku bzw. sein Schema belegen nicht, ob `gift.diamondCount` Einzelpreis oder Summe ist und wie Combo-Serien zählen. Es gibt nur Drittquellen (tik.tools Events-Referenz, TikTokLive-Doku: „diamondCount × repeatCount“) und keinen echten v3-Mitschnitt.
- Das laufende `supporter_gifts.py` setzt per Auftrag 23.12. ebenfalls `diamonds=None` („kein Hochrechnen“).
- Folge: Der Wert bleibt unbestätigt und wird nicht angezeigt, ohne Schätzung und ohne Gutschrift.
- Belegt werden kann er erst an einem echten Euler-Ereignis mit bekanntem Geschenk. Das ist nur im freigegebenen Betrieb möglich, nicht im Test.

**Eigene Zustandsmeldung (Entwurf):**
- `health_row(market, zustand, now_ms, importiert=…, grund=…)` erzeugt eine `health[]`-Zeile mit `service="room_euler"`. Abbildung:
  - `verbunden`, Import angenommen (`importiert=True`) und alle zugeteilten Räume mit Import (`abdeckung=(n, n)`) → `ok`
  - `verbunden` mit Import, aber nicht alle Räume → `degraded`/`teilabdeckung` (ein Raum ist kein Markt-ok)
  - `verbunden` ohne angenommenen Import → `degraded`/`kein_import` (Verbindung ist noch keine Erfassung)
  - `euler_abgelehnt` → `blocked`
  - `euler_ungeprueft` → `degraded`
  - `lokale_startsperre` → `degraded`/`lokale_startsperre` (kein Euler-Fehler, aber Erfassung aus)
- Die App (`lib/live/view.ts captureState`, eingebaut in `lib/live/data.ts`) nimmt für die Supporter-Erfassung die Euler-Zeile, solange Euler höchstens 60 Minuten alt gemeldet hat, und **immer**, solange eine Euler-Zeile `blocked` ist. Ohne Euler-Zeile und bei älteren Zeilen ohne Sperre gilt unverändert `room_ws`.
- Meldet Euler zuletzt `lokale_startsperre` mit `sperre=lokal` (Handsperre), ist Euler bewusst aus, und es gilt wieder `room_ws` (Rückweg über `GESPERRT.txt` im Euler-Ordner). Nach einem automatischen Halt meldet der Aufrufer `blocked`/`euler_halt`. Dann gibt es **keinen** Rückfall auf `room_ws` (siehe `sperrgrund` unten, Hinweis von 02 zu v32).
- Eine Euler-Zeile mit Markt ALL zählt nur als Sperre, nie als `ok` für alle Märkte.
- Eine Sperre des alten Lesers bleibt sichtbar, wenn sie frisch ist (`last_error_at` höchstens 30 Minuten alt) oder nach dem letzten Euler-Erfolg liegt. Maßgeblich ist der Sperrzeitpunkt, nicht `reported_at`, weil der Raster die alte Sperre von 04:56 bei jedem Lauf erneut meldet.
- Damit überlagert die alte Sperre des alten Lesers (`room_ws`/ALL, 04:56) keinen neuen Euler-Stand. Echte Euler-Sperren, Fehler und veraltete Meldungen bleiben sichtbar (`tests/euler-anzeige.test.mjs`).

**Anschluss an den Sender, Stand: nicht betriebsbereit.** Konkrete Blocker:
1. **Kein Sammelweg:** `probe()`/`euler_einmal()` zählen die umgewandelten Zeilen nur (`observed`, `ereignisse`) und verwerfen sie.
   - Kein Ereignis und keine Kennzahl erreicht heute die Importwarteschlange.
   - Nötig ist ein Sammellauf, der `Room.convert(...)` je Bündel sammelt und über `batches()` an die bestehende, autorisierte Sync-Warteschlange von 02 übergibt (`live_raster_sync.py` → `POST /api/sync/live-rooms`), samt `health_row(...)`.
   - Der Vertrag bis zur Datenbank ist mit Testdaten belegt (`tests/euler-import-nachweis.test.mjs`, deployte `live_ingest`).
2. **Kein Aufrufer:** Im Raster von 02 gibt es noch keinen Aufruf von `euler_einmal` oder einem Sammellauf.
   - Er braucht Raumzuteilung (ein Leser je Raum, eine `seen`-Menge je Lauf über `EulerLauf`), Watchlist-Abruf, `kontingent()` und Euler-Kontrollordner sowie Versuchsbuch (`anlegen()`).
   - Mindestens beim ersten Mal muss ein Mensch freigeben.
3. **Schlüssel und Kontingent:** Der Euler-API-Schlüssel liegt nicht im Repo und wird nicht von 00 gesetzt.
   - Kontingent und Tarif von Euler sind nicht belegt. Ohne `kontingent() is True` gibt es keinen Versuch.
4. **Reale Belege fehlen:** Raumbeleg, Abbildung von Serie, Combo und Preis sowie markierte Besuche und Geschenke bis in die Historie über zwei Läufe sind nur mit echtem Betrieb belegbar.
   - Im Test sind keine Raumverbindung und kein Start erlaubt.

Rückweg unverändert:
- Den Euler-Weg nicht starten bzw. eine `GESPERRT.txt` im Euler-Ordner anlegen.
- Die App-Anzeige fällt auf `room_ws` zurück, sobald Euler 60 Minuten nichts mehr meldet, aber **nicht** über eine Euler-Sperre hinweg. Die Zeilen in `live_source_health` werden nie gelöscht, deshalb wird der Rückfall über das Alter gesteuert und nicht darüber, ob eine Zeile vorhanden ist.

Grenzen der Zustandsmeldung (Prüfer 76922ec, P3):
- Gründe ohne Euler-Kontakt (`kontingent`, `empty_watchlist`, `no_attempt`) erscheinen als `degraded` („nicht erreichbar“). Gemeint ist „nicht versucht“, nicht „Euler-Fehler“.
- „ok“ für einen Markt verlangt seit 759afdf `abdeckung=(n, n)`: Alle zugeteilten Räume haben einen vollständig bestätigten Import (`import_abgleich` ok). Ein Raum allein ergibt `teilabdeckung`.
- Anzeige (EULER-ABDECKUNG-1000): `live_ingest` behält bei gleicher Zeit den alten Erfolg (`last_success_at` = `last_error_at`). Deshalb zeigt `captureState` „ok“ nur, wenn jede eigene Euler-Zeile des Markts `ok` meldet. Teilabdeckung, kein Import oder ungeprüft ergeben „nicht erreichbar“. Euler-ALL zählt weiter nur als Sperre. Der 60-Minuten-Rückweg auf `room_ws` und die Anzeige ohne Euler-Zeile bleiben unverändert.
- Kontrollordner verschwindet oder ist im Lauf nicht lesbar: `euler_ungeprueft`/`kontrollordner` mit Halt (kein Rückweg). Ist der Ordner selbst weg, kann der Halt dort nicht gespeichert werden; er besteht dann nur im Rückgabewert. Der Aufrufer muss ihn selbst festhalten (kein weiterer Lauf in diesem Prozess) und melden (`health_row` → nicht ok). Ohne Ordner verweigert der nächste Start (`kontrollordner`). Wird der Ordner wiederhergestellt (Papierkorb, Sicherung, Drive-Resync), kann ein altes `versuche.json` ohne Halt zurückkommen: Vor einem neuen Lauf prüft ein Mensch den Ordner und legt bei Zweifel eine Handsperre an.
- Eine Euler-Sperre bleibt sichtbar, bis Euler eine neue Zeile meldet (seit 1e54064 auch über 60 Minuten hinaus).
- `health_row` erzeugt nur DE/FR. Eine Euler-Zeile mit ALL (nur von einem anderen Schreiber) würde als Sperre für jeden Markt gelten (fail-closed).

## Präzisierung Blocker 3 und Bauvorschlag Sammelweg/Aufrufer (23.12.2026, Agent 00, nur Entwurf, kein Start)

**Blocker 3 präzisiert (Oberchat 23.12.):**
- Der freigegebene Einzeltest vom 23.12. um 06:57 war `verbunden` (46,4 s, keine Supporter-Ereignisse). Der Zugang hat zu diesem Zeitpunkt also funktioniert.
- Offen sind nicht der Schlüssel an sich, sondern zwei Punkte:
  - das Kontingent bzw. der Tarif für den Dauerbetrieb (Verbindungen je Stunde und Tag, gleichzeitige Räume)
  - die Frage, ob der Zugang im Dauerbetrieb trägt
- Der Einzeltest ist verbraucht (Versuchsbuch). Es gibt keinen neuen Raumversuch ohne neue Freigabe.

**Bauvorschlag Sammelweg (Blocker 1), Teil 00 im Adapter:**
- Neue Funktion `euler_sammeln(room, handle, api_key, *, control_dir, approved, watchlist, kontingent, frist_s, ausgabe)` neben `euler_einmal`.
  - Gleiche Schutzkette: eigene `GESPERRT.txt`, `instanz.lock`, Freigabe, Halt im Versuchsbuch, Kontingent nur bei `True`, Raumgrenze.
  - Umgesetzt als `enqueue` (Codex-Patch 0916): `enqueue(teile)` erhält je geprüftem Bündel das Tupel aller `batches()`-Teile, ohne Rohframes. Vertrag „alles oder nichts“: Genau `True` gilt nur, wenn ALLE Teile dauerhaft abgelegt sind, sonst `queue_failed`, keine IDs gesehen, Halt. Bereits abgelegte Teile eines gescheiterten Bündels darf der Sender senden, der Server dedupliziert über `event_id`. Frist 5 s (`ENQUEUE_FRIST_S`). Im produktiven Einzellauf ist `enqueue` Pflicht (sonst `no_queue`, ohne Euler-Kontakt).
- Die Zustandsmeldung entsteht erst nach dem Import: `import_abgleich(teile, antworten, watch_complete=room.watch_complete_lauf)` muss ok sein. Das heißt: je Teil genau eine Antwort in derselben Reihenfolge, angenommen == gesendet, kein `error`, kein `*_rejected`, nur gültige Zähler, Watchlist im ganzen Lauf vollständig. Erst dann folgt `health_row(..., importiert=True, abdeckung=(n, n))`. Sonst `degraded`. Ein erneut gesendetes Duplikat zählt 0 und ergibt deshalb ehrlich `degraded`.
- Tests offline: Bündel → `ausgabe` → Import-Vertrag (wie `tests/euler-import-nachweis.test.mjs`), Sperren, Doppelstart, Rückgabe ohne Schlüssel.

**Bauvorschlag Aufrufer (Blocker 2), Teil 02 im Raster (`live_raster_sync.py`):**
- Raumwahl: nur Räume aus der bestehenden, autorisierten Raumliste mit eindeutiger Sitzung. Höchstens ein Leser je `room_id` (über `EulerLauf`, eine `seen`-Menge je Lauf). Feste Obergrenze gleichzeitiger Räume nach Kontingent.
- Übergabe: `ausgabe(teil)` legt die Teile in die bestehende Sync-Warteschlange. Der normale Sync sendet sie mit derselben Authentifizierung (kein eigener POST im Adapter). Die Antwort „angenommen“ geht an `health_row`.
- Zustandsmeldung je Markt im selben Sync (`health[]`, service `room_euler`).

**Schutz vor Doppelstart:**
- Der Adapter hat seine `instanz.lock` im Euler-Kontrollordner (lokale Platte, nicht Drive).
- Der Raster prüft zusätzlich die eigene Laufsperre und startet nicht, wenn ein Euler-Lauf aktiv ist.
- Die Windows-Aufgabe läuft mit „IgnoreNew“ (keine zweite Instanz).
- Der alte Leser bleibt durch seine eigene `GESPERRT.txt` gesperrt. Es gibt keinen Rückfall auf ihn.

**Rückweg:**
- `GESPERRT.txt` im Euler-Kontrollordner anlegen oder den Aufruf im Raster abschalten.
- Ohne Euler-Meldung und ohne Euler-Sperre fällt die Anzeige nach 60 Minuten auf `room_ws` zurück. Eine bestehende Euler-Sperre hebt der Ablauf „Sperre aufheben“ unten auf. Kein Datenbankeingriff, außer bei einer fremden ALL-Zeile.
- Bereits importierte Ereignisse bleiben normale Ereignisse, wie bisher.

**Belege für den Diamantwert (Voraussetzung für einen späteren Wert):**
- Dokumentation oder Schema von Euler (v3) zu `gift.diamondCount` (Einzelpreis oder Summe) und zur Combo-Serie (`repeatCount`, `repeatEnd`, `groupId`), oder
- mindestens zwei echte Euler-Mitschnitte bekannter Geschenke (Einzelgeschenk und Combo) im freigegebenen Betrieb, deren Wert mit dem Backstage-Wert desselben Raums übereinstimmt.
- Bis dahin bleibt `diamonds=None`.

**Nachtrag 759afdf-Befunde:**
- `sperrgrund(control_dir)` arbeitet fail-closed. `euler_halt` steht für jeden automatischen Halt: eine von `euler_sperren` geschriebene `GESPERRT.txt` mit beliebigem festem Grund oder Zustand, `versuche.json.halt`, `pruefung_noetig` im Buch oder einen Lesefehler. Das wird als `blocked`/`euler_halt` gemeldet. `lokal` steht nur für eine von Hand angelegte `GESPERRT.txt` und wird als `degraded`/`lokale_startsperre` gemeldet. Nur das ist der Rückweg auf `room_ws`, und nur, wenn keine Euler-Zeile (auch ALL) `blocked` ist.
- `euler_einmal` liefert bei `lokale_startsperre` die Sperrart als `sperre` mit. Der Aufrufer (02) MUSS sie an `health_row(..., sperre=...)` weitergeben.
- `no_queue` (Aufrufer ohne Ablage) meldet `euler_ungeprueft`/`degraded`, keinen Rückweg, keinen Halt, keinen Euler-Kontakt.
- Die Ablage-Frist ist auf die Restzeit des Laufs begrenzt (`enqueue_frist_s`), damit die Gesamtfrist hält.
- Eine Euler-Zeile mit ALL zählt ausschließlich als Sperre.

## EULER-ECHTZEIT-0930 (23.12.2026, Agent 00)

- **Befund bestätigt (zuerst rot):** `probe` hat `convert` nie mit `realtime=True` aufgerufen. Dadurch galt jedes Geschenk als nachträglich, und `lib/zoe-ui/supporter.ts:72` (`e.realtime !== true`) schloss es von den Echtzeit-Hinweisen aus. Die Historie war nicht betroffen.
  - Codex' Test `tools/test_zoe_euler_rt.py` war auf c848774/2dac716 rot und ist nach dem Patch grün (DE/FR; 0, −5000, −5001, +1000 ms).
- **Patch übernommen:** `room.connected = now()` wird beim Öffnen jeder Verbindung gesetzt. `realtime=True` gilt nur im direkten Empfangspfad von `probe`. `Room.convert` und `EulerLauf.convert` behalten `realtime=False` als Standard (Nachlauf/Replay), abgesichert per Test.
- **Neusetzen von `room.connected`:** `self.connected` wird nur in der Echtzeitprüfung von `_read` gelesen (Init in `Room.__init__`, Übergabe aus `EulerLauf.open`). Andere Nutzer gibt es nicht.
  - Ein `Room` wird je Lauf und Raum nur einmal verbunden (`EulerLauf.versuch`). Ein zweites Öffnen würde die Zeit nur nach vorn setzen, die Echtzeit wird damit strenger.
- **Nachlieferung beim Verbinden:** Ob Euler beim Verbinden ältere Ereignisse nachliefert, ist in Eulers Doku nicht belegt, und ein Mitschnitt fehlt. Die Regel lässt nur Ereignisse ab 5 s vor Verbindungsbeginn als Echtzeit zu, und höchstens 60 s alt.
  - Liefert Euler doch nach, gelten ältere Ereignisse korrekt als nachträglich.
  - Höchstens Ereignisse aus den letzten 5 s vor dem Verbinden können als Echtzeit erscheinen. Das ist vertretbar, weil sie zur laufenden Sitzung gehören und sehr frisch sind.
- **Uhrabweichung (nicht geändert, zur Entscheidung):** Echtzeit verlangt `0 ≤ jetzt − Quellzeit`. Ein Ereignis mit Quellzeit in der Zukunft gilt als nachträglich, im Test schon bei +1 s.
  - Geht die PC-Uhr gegenüber TikTok nach, fallen echte Live-Geschenke aus den Echtzeit-Hinweisen. In der Historie bleiben sie, `occurred_at = min(Quellzeit, Ankunft)`.
  - Vorschlag: eine benannte Toleranz für Zukunftszeiten von z. B. 2 s, vergleichbar mit der 2-Minuten-Grenze der Import-API, nur nach Entscheidung. Vorher die PC-Uhr per NTP prüfen.
- Der Diamantwert bleibt `None`.

**Nachtrag d65b94d-Befunde (Codex, Prüfer A/B):**
- **Frist am Laufende:** Das Lesen endet `ENQUEUE_RESERVE_S` (1 s) vor der Gesamtfrist. Die Ablage bekommt die absolute Frist (`enqueue_bis`) und rechnet die Restzeit erst unmittelbar vor dem Warten aus. Ein spät empfangener Frame führt damit nicht mehr zu einem falschen Dauer-Halt.
- **Fail-closed:**
  - Ein fehlender oder nicht lesbarer Kontrollordner, ein fehlendes Versuchsbuch und eine leere `GESPERRT.txt` gelten als Sperre (`euler_halt`).
  - `health_row(lokale_startsperre)` ohne mitgegebene Sperrart meldet `blocked`/`sperre_unbekannt`.
  - `no_queue` überdeckt keinen bestehenden Halt.
  - Ein Stopp während des Laufs liefert ebenfalls `sperre`.
- **Eine Euler-Sperre verschwindet nicht durch Alter.** Der 60-Minuten-Rückweg gilt nur ohne Sperre. Aufheben: Ein Mensch setzt den Halt zurück, legt bei Bedarf eine eigene Handsperre an, und Euler meldet dann `lokale_startsperre`/`lokal`.
- **Handsperren:** Eine von Hand angelegte `GESPERRT.txt` muss Text in UTF-8 enthalten (z. B. `gesperrt von Nesip`). Leer, in UTF-16 (PowerShell 5.1 `>`) oder ANSI mit Umlaut gilt sie als automatischer Halt und damit als Sperre. Das ist fail-closed.
- **Uhrabweichung, Ergänzung:** Die Grenze liegt schon bei +1 ms (`0 ≤ jetzt − Quellzeit`).
  - Geht die PC-Uhr um X > 5 s vor, gelten Ereignisse der ersten X − 5 s nach dem Verbinden als nachträglich. Bei X > 60 s gelten alle als nachträglich.
  - Geht sie nach, gelten Live-Geschenke mit Quellzeit nach PC-Zeit als nachträglich.
  - Eine Toleranz bleibt eine Entscheidung. Vorher die NTP-Synchronisierung des PCs prüfen.

**Nachtrag 1e54064-Befunde:**
- **Ablage am Laufende:** Das Lesen endet `ENQUEUE_RESERVE_S` = Ablagefrist + 1 s (6 s) vor der Gesamtfrist. Ein Frame kurz vor dem Lese-Ende hat damit dieselben 5 s Ablagezeit wie mitten im Lauf. Mit Ablage gilt die Mindestfrist `MIN_FRIST_MIT_ABLAGE_S` (18 s), sonst kommt `invalid_frist`.
  - Seit dem Folgestand bekommt jede Ablage, auch die am Laufende, ihre volle eigene Frist von 5 s ab Start der Ablage, ohne Kürzung durch die Gesamtfrist. Damit gibt es keinen falschen Dauer-Halt durch Verarbeitungszeit vor der Ablage.
  - Restrisiko: Eine Ablage, die 5 s oder länger braucht, führt wie mitten im Lauf zu `queue_failed` und Halt. Das ist gewollt, weil dann die Ablage selbst gestört ist.
  - Gesamtfrist: Sie hält, solange `guard()`/`approved()` und die Verarbeitung (`json`, `convert`) nach dem letzten Empfang zusammen höchstens 1 s brauchen, denn die Reserve beträgt 6 s. Eine hängende Freigabeprüfung oder ein hängender Kontrollordner verlängert den Lauf um diese Zeit, ohne Obergrenze. Das war schon vorher so und ist offen benannt.
- **Fail-closed:** Ist der Kontrollordner nicht beschreibbar oder lesbar (Lock oder Verzeichnisliste), kommt `kontrollordner`/`euler_halt`. Eine Freigabeprüfung, die eine Ausnahme wirft, ergibt `euler_halt`.
- **Bewusste Nicht-Freigabe:** `approved()` liefert `False` (Nesip gibt nicht frei). Das ist neben der Handsperre der zweite bewusste Rückweg (`sperre=lokal`), außer ein automatischer Halt liegt vor.
- **Sperre aufheben (Mensch, nach Prüfung), Reihenfolge wichtig:**
  1. ZUERST die Handsperre setzen, damit zwischen den Schritten kein Versuch läuft: die bestehende automatische `GESPERRT.txt` ersetzen, in PowerShell mit `Set-Content -Path "$env:LOCALAPPDATA\zoe_euler\GESPERRT.txt" -Value "Handsperre Nesip" -Encoding UTF8`. Text in UTF-8, nicht leer, nicht mit „Euler …:“ beginnend (BOM unschädlich). Der Pfad muss zum Konto des geplanten Tasks passen.
  2. Danach den Halt im Buch lösen: `versuche.json.halt` löschen, in `versuche.json` `pruefung_noetig` auf `false` setzen. Eine liegengebliebene `versuche.json.lock` und eine verwaiste `instanz.lock` entfernen (nur wenn sicher kein Lauf aktiv ist).
  3. Den Aufrufer laufen lassen, und zwar für JEDEN betroffenen Markt (DE und FR haben je eine Zeile). Die Handsperre greift vor jedem Euler-Kontakt, der Lauf meldet `lokale_startsperre`/`lokal`. Danach prüfen, dass die Anzeige in beiden Märkten auf `room_ws` zurückgefallen ist.
  4. Für einen neuen Versuch die Handsperre löschen (eigene Freigabe). Ein Raum, der schon in `versuche.json` steht, ergibt `no_attempt` und damit sofort wieder einen Halt. Ein neuer Versuch geht nur mit einem neuen Raum (neue `room_id`). Eine leere Watchlist ergibt ebenfalls einen Halt.
- **Fremde ALL-Zeile:** Eine `room_euler`/ALL-Zeile mit `blocked` (von einem anderen Schreiber, `health_row` erzeugt nie ALL) bleibt stehen, bis sie in der Datenbank bereinigt wird. Das ist fail-closed.
- Eine Handsperre, deren erste Zeile wie „Euler <Wort>: <wort>“ aussieht, gilt als automatischer Halt (fail-closed, Randfall).
- `approved()`: Nur genau `False` gilt als bewusste Nicht-Freigabe (Rückweg), beim Start und im laufenden `guard()`. Andere Werte (`None`, `1`, `"ja"`) ergeben beim Start `euler_halt`, im Lauf `freigabe_ungueltig` mit Halt. Beim Start meldet ein ungültiger Wert oder eine Ausnahme `locked_or_unauthorized` mit `sperre: euler_halt`, ohne Euler-Kontakt und ohne gespeicherten Halt (kein Versuch verbraucht). Im Lauf ergibt eine Ausnahme seit dem Fix zu 3b5f762 `freigabe_ungueltig` mit gespeichertem Halt, nie eine Euler-Ablehnung (auch nicht bei einem `.response.status_code`).
- Kontrollordner: nur lokale Platte. UNC-Pfade werden auch in Mischschreibweisen über den normalisierten Pfad abgewiesen (`kontrollordner`/`euler_halt`), ebenso ein falscher Typ. Gemappte Netzlaufwerke (`Z:\`), `subst` und Junctions erkennt die Prüfung NICHT. Den Ordner deshalb auf `%LOCALAPPDATA%\zoe_euler` (lokale Platte) setzen. Auch lokale Pfade mit Präfix (`\\?\C:\x`, `\\.\C:\x`) werden abgewiesen (fail-closed). Ein Pfad, dessen `__fspath__` Bytes liefert, ergibt `kontrollordner`.
- Verwaiste `instanz.lock` bei bestehendem automatischem Halt: Der Halt bleibt sichtbar (`andere_instanz`/`euler_halt`).

**Stand der Fristaussagen (gilt, ersetzt ältere Abschnitte):**
- Überholt sind die Aussage „Gesamtfrist höchstens 60 s“ ohne Einschränkung, „Ablage auf Restzeit begrenzt“ und „Reserve 1 s“.
- Es gilt: Das Lesen endet 6 s vor `until` (`until` = Start + `frist_s` − 2 s Abbau). Jede Ablage hat volle 5 s ab ihrem Start.
- Die Gesamtfrist hält, solange `guard()`/`approved()` und die Verarbeitung nach dem letzten Empfang höchstens 1 s brauchen. Darüber hinaus verlängert sich der Lauf um diese Zeit.
- Nach dem Löschen der Handsperre (Schritt 4) führt auch `kontingent()` ≠ `True` zu einem Halt.


## Übernahme Sammelweg und Aufrufer v32 (23.12.2026, Agent 00, nur Entwurf, kein Start)

- **Herkunft:** 02, Endstand v32. Codex und unabhängiger Prüfer melden für diesen Stand kein P1 und kein P2. Den vollständigen Bericht hat Oberchat. Übernommen aus `C:\Projects\_zoe_euler_spool` nach `tools/`. Vorher geprüft: keine Zugangsdaten, keine Rohdaten, keine Personendaten, nur synthetische IDs.
- **Prüfsummen** (SHA-256, erste 12 Zeichen):
  - Bei 02: `euler_spool.py` 82a584f0fab1, `euler_aufrufer.py` fe8addd06030, Adapter `vendor/zoe_euler.py` f8b84ef9d019. Der Adapter ist inhaltsgleich mit `tools/zoe_euler.py` aus a18f7c7, deshalb wird die Kopie in `vendor` nicht übernommen.
  - Im Repo, Zeilenenden normalisiert: `euler_spool.py` fe8e382edf1e, `euler_aufrufer.py` ebd7777bcfe1. Einzige Änderung gegenüber 02 ist der Kopfkommentar in `euler_spool.py` („Adapter-Vertrag … a18f7c7“ statt 1e54064, P3 von 02, nur Text).
- **Tests:** 35 Dateien `tools/test_euler_*.py`, laufen nur in Temp-Ordnern und ohne Netz. Zusammen mit den Adaptertests: 1026 bestanden, 1 übersprungen.
- **Standard AUS:** `main()` verweigert `--aktiv`. Ein Start braucht eine eigene Freigabe. Am Raster ist nichts geändert. `einrichten()` legt nur die Ablageorte an (Kontroll-, Halt- und Spool-Ordner), als bewusster eigener Schritt. Das Versuchsbuch `versuche.json` legt es **nicht** an. Ohne Buch meldet der Adapter einen Halt. Das Buch richtet 00 beim ersten freigegebenen Lauf ein.
- **Offene Entscheidungen** (Nesip/00):
  - Entschieden (Oberchat, strengere Variante, umgesetzt in v36): `versand_freigabe` deckt auch die Zustandsmeldung (Health) ab. Ohne Freigabe geht nichts raus.
  - Die drei getrennten Schritte mit Rückweg und Freigabe bleiben unverändert: Kontingent über `limits()`, Raster-Schalter `--euler-spool` mit Standard AUS, erster Lauf mit einem Raum. (Überholt, 25.12.: Einen Schalter `--euler-spool` gibt es im Code nicht. Stattdessen schreibt allein der Raster-Haken `zuteilung.json`, und der Euler-Dienst läuft nur mit `--aktiv` und seiner Schalterdatei, siehe `euler_einstieg/EINSTIEG.md`.)
- **Halt aufheben:** siehe Abschnitt v36 unten (Konstante `AUFHEBEN`, Stand v36).


## Übernahme Sammelweg und Aufrufer v36 (23.12.2026, Agent 00, nur Entwurf, kein Start)

- **Herkunft:** 02, Endstand v36. Laut 02 melden Codex (read-only) und ein unabhängiger Prüfer für die Differenz v32 → v36 kein P1 und kein P2. Den Bericht hat Oberchat. Übernommen aus `C:\Projects\_zoe_euler_spool` nach `tools/`, ohne Änderung. Vorher geprüft: keine Zugangsdaten, keine Rohdaten, keine Personendaten.
- **Prüfsummen** (SHA-256, erste 12 Zeichen):
  - Bei 02 (Rohdatei, CRLF): `euler_spool.py` ee30f8b94e13, `euler_aufrufer.py` c13594debda2, Adapter `vendor/zoe_euler.py` f8b84ef9d019. Testmanifest (41 Dateien `test_*.py`, sha256sum sortiert) da575278b901.
  - Im Repo, Zeilenenden normalisiert: `euler_spool.py` 3c76b1f0c817, `euler_aufrufer.py` 3d3db1a63a69, `zoe_euler.py` f8b84ef9d019. Der Adapter ist inhaltsgleich mit `vendor/zoe_euler.py` bei 02, die Kopie in `vendor` wird nicht übernommen.
- **Änderungen v32 → v36:**
  - **Ohne Likes:** `likes_total` wird vor dem Ablegen entfernt. Zeilen ohne verbleibenden Messwert werden nicht gespeichert. Zuschauer (`viewers_now`, `viewers_total`, auch 0), Besuche und Geschenke bleiben. Vorher wird die Original-Lieferung mit denselben Prüfungen wie im Spool geprüft. Scheitert das, ist das Ergebnis `False`, und das Original wird nie ungefiltert gespeichert. Adapter und `import_abgleich` sind unverändert.
  - **Freigabe deckt Health ab:** Ohne `versand_freigabe() is True` geht nichts raus, auch keine Zustandsmeldung. Das wird in jedem Durchlauf vor dem Health erneut geprüft. Wird die Freigabe entzogen, fällt die App nach 60 Minuten zurück.
  - Text: Kopf „Adapter-Vertrag a18f7c7“, `AUFHEBEN` Schritt 7 nennt „die in Schritt 1 gesetzte Handsperre“. Schritt 7 entfernt nur die eigene Handsperre, nie die `GESPERRT.txt` des alten Lesers.
- **Tests:** 41 Dateien `tools/test_euler_*.py` (neu r33, r33b, r34, r35, r36, `sg_vergleich`, geändert r29b) zusammen mit den Adaptertests: 1082 bestanden, 1 übersprungen. Nur Temp-Ordner, kein Netz. `test_euler_sg_vergleich.py` vergleicht mit `supporter_gifts.py` im Drive und wird übersprungen, wenn die Datei fehlt.
- **Restpunkte P3** (von 02 dokumentiert, nicht geändert):
  - P3-1: Ein Raum, der in einem Lauf nur Likes liefert, ergibt kein Bündel und meldet `degraded`/`kein_import` statt ok. Das ist die sichere Richtung. Ob solche Räume als gedeckt gelten, entscheidet 00 vor dem ersten Lauf.
  - P3-2: Ohne Freigabe wird ein fremder HALT, der nach dem letzten Raum-Guard gesetzt wird, im Ergebnis nicht gemeldet (`halt`/`halt_extern` False). Die Datei bleibt liegen, der nächste Start meldet `halt_dauerhaft`, gesendet wird nichts.
  - Zwischen Freigabeprüfung und `health_senden` bleibt ein kurzes Prüfen-dann-Handeln-Fenster, wie bei allen anderen Bedingungen.
- **Hinweise:**
  - Altbündel aus der Zeit vor v36 (`offen/`, `quarantaene/`) tragen noch Likes und würden so gesendet. Der Filter sitzt in der Hülle des Aufrufers, nicht in `Spool.enqueue`. Vor dem ersten Lauf müssen die Spool-Ordner leer sein. Das prüft 00.
  - Der Adapter-Report zählt `likes_total` weiter, nur als lokale Statistik.
  - Benutzerpfade mit Nicht-ASCII-Zeichen beim Einrichten beachten.
- **Standard AUS:** `main()` verweigert weiter `--aktiv`. Kein Start, am Raster nichts geändert.
- **Halt aufheben** (Konstante `AUFHEBEN` in `euler_aufrufer.py`, Stand v36, wörtlich):

```
Halt aufheben (nur ein Mensch, nach Pruefung der Ursache), in dieser Reihenfolge:
  1. Handsperre setzen: GESPERRT.txt mit eigenem Text im Euler-Kontrollordner anlegen, vorgesehen
     %LOCALAPPDATA%\zoe_euler\GESPERRT.txt; eine dort vorhandene automatische GESPERRT.txt (Kopf
     "Euler <Zeit>: <Grund>") durch eigenen Text ersetzen. Die GESPERRT.txt des alten Lesers in
     %LOCALAPPDATA%\zoe_live_raster\GESPERRT.txt bleibt unberuehrt: weder ersetzen noch loeschen noch verschieben
     (der Code kann diesen Ordner nie als Ablage verwenden, euler_spool.VERBOTENE_TEILE).
  2. Adapter-Halt loesen: versuche.json.halt entfernen UND pruefung_noetig im Versuchsbuch zuruecksetzen;
     liegengebliebene instanz.lock und versuche.json.lock nur entfernen, wenn kein Prozess laeuft (EULER.md).
  3. EULER_AUFRUFER_HALT und EULER_LAUF_VORBEHALT in BEIDEN Halt-Orten loeschen (Kontrollordner und Halt-Ordner).
  4. sende_gesperrt.txt (nach 401/403/429) und versand_laeuft.txt (ungeklaertes Versandende) nach Pruefung loeschen.
  5. watch_reparatur.txt: nur loeschen, wenn die genannten Buendel geprueft/abgewertet sind (sonst reparatur_noetig).
  6. Den bisherigen Prozess beenden (der Prozess-Halt _PROZESS_HALT gilt bis zum Prozessende) und erst danach
     neu starten.
  7. Zuletzt die in Schritt 1 gesetzte Handsperre entfernen (vorgesehen %LOCALAPPDATA%\zoe_euler\GESPERRT.txt,
     sonst die GESPERRT.txt im eingestellten Euler-Kontrollordner; nie die des alten Lesers). Der naechste Lauf in
     einem NEUEN Prozess startet dann normal.
Halt von Hand: EULER_AUFRUFER_HALT mit eigenem Text (oder GESPERRT.txt) anlegen, nie eine automatische Halt-Datei
("Euler-Aufrufer: ...") kopieren.
Nie ueber Zeitablauf: Halt, Vorbehalt, Sendesperre und Versandmarker hebt kein Code selbst auf. Nur
watch_reparatur.txt raeumt der naechste Start selbst ab, nachdem er die Abwertung nachgeholt hat.
```


## Übernahme Aufrufer v37 (23.12.2026, Agent 00, nur Entwurf, kein Start)

- **Text von 02, wörtlich:** v37: Host-Kennungen nur über host_beleg der Zuteilung (Schema siehe euler_aufrufer.host_aus_beleg). Im Betrieb füllt noch keine Quelle den Beleg: room_info liegt nur im Speicher des alten Lesers, Feed und Master haben keine numerische Host-ID, die Felder von roomInfo im Euler-WebSocket sind nicht belegt. Bis eine belegte Quelle freigegeben und angebunden ist, bleibt jedes Geschenk unknown. HOST-1619 ist offen.
- **Herkunft:** 02, Endstand v37 (`C:\Projects\_zoe_euler_spool`, eingefroren). Laut 02: Codex PASS ohne P1/P2/P3, unabhängiger Prüfer ohne P1/P2. Übernommen sind `euler_aufrufer.py` und `test_euler_r37.py`. `euler_spool.py` und der Adapter sind bei 02 unverändert.
- **Feldschema `host_beleg`:** genau die Schlüssel `host_id`, `host_sec_uid`, `market`, `room_id`, `creator_id`, `started_at`, alle als Zeichenkette.
  - Die vier Raumfelder müssen wörtlich mit der Zeile übereinstimmen.
  - `host_sec_uid` muss gleich `creator_id` sein.
  - `host_id` muss auf `[1-9][0-9]{0,19}` passen.
  - Sonst gibt es keine Kennungen, das Geschenk wird `unknown`. Ein Gast wird nur bei belegtem Host verworfen.
- **Weitere Änderungen bei 02:** Die Versandfreigabe wird je Lauf festgehalten: Einmal nicht `True`, dann bleibt der ganze Lauf ohne Versand. Ein später fremder HALT steht auch ohne Freigabe im Ergebnis.
- **Ergänzungen durch 00 bei der Übernahme** (Hinweise von 02 und Oberchat):
  - **Adapter `zoe_euler.py`:** Mit belegtem Host wird eine Empfänger-ID nicht in Ziffernform (zum Beispiel „abc“, führende Null, Leerzeichen, mehr als 20 Ziffern) nicht mehr als Gast verworfen. Sie ergibt `unknown` und wird in `stats["recipient_form"]` gezählt.
  - **Doppelte JSON-Schlüssel:** `zuteilung_lesen` lehnt sie ab, auch im `host_beleg` (`object_pairs_hook`). Die ganze Zuteilung gilt dann als `zuteilung_unlesbar`, fail-closed.
  - **Übergroßer Beleg:** Die Zuteilung ist insgesamt auf `ZUTEILUNG_MAX_BYTES` (1 MB) begrenzt, darüber gilt `zuteilung_unlesbar`. Einen eigenen Grenzwert für den Beleg gibt es nicht. Ein Beleg mit übergroßen Werten kann aber nie gültig sein, weil die Raumfelder wörtlich mit der Zeile übereinstimmen müssen und `host_id` höchstens 20 Ziffern hat. Er ergibt keine Kennungen.
  - **P3-C:** Der Vergleichstest `test_euler_sg_vergleich.py` nutzt eine feste Referenzkopie `tools/referenz/supporter_gifts.py` (Stand 23.12.2026, ohne Geheimnisse, Import ohne Netz). Vor dem Ausführen prüft er SHA-256 (LF). Die Datei aus dem Drive wird nicht mehr ausgeführt.
  - **Testlücken geschlossen** (`test_euler_r37_00.py`): Freigabe wirft und liefert dann `True`; `True`, dann `False`, dann `True`; doppelte `room_id` mit Beleg nur in Zeile 2. Noch offen: eigener Halt ohne Freigabe.
- **Prüfsummen** (SHA-256, erste 12 Zeichen, LF):
  - Im Repo: `euler_aufrufer.py` 8ef558c74e4e, `euler_spool.py` 3c76b1f0c817, `zoe_euler.py` 75e3085ee4e3, `test_euler_r37.py` 72c80544c310, `referenz/supporter_gifts.py` 3046f0f95717.
  - Bei 02 (v37): `euler_aufrufer.py` 8619da13c527, `test_euler_r37.py` 72c80544c310, `euler_spool.py` 3c76b1f0c817, Adapter f8b84ef9d019. Die Abweichungen bei Aufrufer und Adapter sind die Ergänzungen oben.
- **Restpunkte:** P3-A (reine Like-Lieferung meldet True trotz Spool-Fehler) bleibt. Der Vergleich der eigenen Haltmeldung ohne Freigabe ist noch nicht getestet.
- **Standard AUS:** `main()` verweigert weiter `--aktiv` (Rückgabe 3). Kein Start, am Raster nichts geändert, keine REST-Abfrage `room_info`.
- **Halt aufheben** (Konstante `AUFHEBEN`, Stand v37, wörtlich):

```
Halt aufheben (nur ein Mensch, nach Pruefung der Ursache), in dieser Reihenfolge:
  1. Handsperre setzen: GESPERRT.txt mit eigenem Text im Euler-Kontrollordner anlegen, vorgesehen
     %LOCALAPPDATA%\zoe_euler\GESPERRT.txt; eine dort vorhandene automatische GESPERRT.txt (Kopf
     "Euler <Zeit>: <Grund>") durch eigenen Text ersetzen. Die GESPERRT.txt des alten Lesers in
     %LOCALAPPDATA%\zoe_live_raster\GESPERRT.txt bleibt unberuehrt: weder ersetzen noch loeschen noch verschieben
     (der Code kann diesen Ordner nie als Ablage verwenden, euler_spool.VERBOTENE_TEILE).
  2. Adapter-Halt loesen: versuche.json.halt entfernen UND pruefung_noetig im Versuchsbuch zuruecksetzen;
     liegengebliebene instanz.lock und versuche.json.lock nur entfernen, wenn kein Prozess laeuft (EULER.md).
  3. EULER_AUFRUFER_HALT und EULER_LAUF_VORBEHALT in BEIDEN Halt-Orten loeschen (Kontrollordner und Halt-Ordner).
  4. sende_gesperrt.txt (nach 401/403/429) und versand_laeuft.txt (ungeklaertes Versandende) nach Pruefung loeschen.
  5. watch_reparatur.txt: nur loeschen, wenn die genannten Buendel geprueft/abgewertet sind (sonst reparatur_noetig).
  6. Den bisherigen Prozess beenden (der Prozess-Halt _PROZESS_HALT gilt bis zum Prozessende) und erst danach
     neu starten.
  7. Zuletzt die in Schritt 1 gesetzte Handsperre entfernen (vorgesehen %LOCALAPPDATA%\zoe_euler\GESPERRT.txt,
     sonst die GESPERRT.txt im eingestellten Euler-Kontrollordner; nie die des alten Lesers). Der naechste Lauf in
     einem NEUEN Prozess startet dann normal.
Halt von Hand: EULER_AUFRUFER_HALT mit eigenem Text (oder GESPERRT.txt) anlegen, nie eine automatische Halt-Datei
("Euler-Aufrufer: ...") kopieren.
Nie ueber Zeitablauf: Halt, Vorbehalt, Sendesperre und Versandmarker hebt kein Code selbst auf. Nur
watch_reparatur.txt raeumt der naechste Start selbst ab, nachdem er die Abwertung nachgeholt hat.
```
