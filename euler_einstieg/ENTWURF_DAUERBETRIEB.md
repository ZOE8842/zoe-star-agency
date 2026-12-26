# Entwurf: Euler-Dauerbetrieb für die LIVE-Räume der eigenen Creator

> **Version:** v0.1 (Entwurf, nicht gebaut)
> **Letztes Update:** 2026-12-26 13:40
> **Von:** ZOE 04 · an 00 (Aura) · Basis 635e02d · Grundlage: KONZEPT_DAUERVERBINDUNG.md, Bauauftrag AN_BAULEITUNG_2612_1310

**Entscheidung Nesip, 26.12. 13:08, wörtlich:** „Ja, Euler-Dauerbetrieb für die LIVE-Räume der eigenen Creator einschalten.“
Dieser Entwurf setzt das um. Er ersetzt die Abschnitte 0 und 8 des Konzepts nur für die **eigenen Creator**. Für alle anderen Räume (Masterliste) bleibt der bisherige 5-Minuten-Takt unverändert. Die Stoppregeln aus Konzept Abschnitt 5 gelten unverändert und vollständig.

## 1. Ablauf

1. **Start erkennen** über zwei Quellen.
   - **A Webhook:** Euler sendet für jeden eigenen Creator einen LIVE-Alert an eine Adresse der Web-App (siehe 6). Die Web-App prüft die Signatur und legt den Start ab. Der Dienst holt neue Starts alle 15 s über eine lesende Route der App ab. Eine öffentliche Adresse braucht er dafür nicht, der PC bleibt hinter dem Router.
   - **B Abgleich mit dem Feed:** Alle 5 Min. liest der Dienst die Raster-Zuteilung bzw. die Feed-Sichtungen. Ist ein eigener Creator frisch LIVE gesehen (≤ 3 Min.) und hat noch keine Sitzung, startet der Dienst die Verbindung trotzdem. Zusätzlich meldet er eine Lücke `webhook_verpasst` mit dem Zeitraum von der ersten Sichtung bis zum Verbindungsbeginn.
2. **Sitzung anlegen:** Schlüssel ist `room_id`, gültig über alle Märkte (wie 0ff751c). Ist der Raum schon in einer Sitzung, wird kein zweiter Start ausgelöst. Webhook und Feed zusammen ergeben also nie zwei Verbindungen.
3. **Verbinden:** genau eine von Euler gehostete WebSocket-Verbindung je Sitzung, über den bestehenden Adapter `zoe_euler.probe`. Neu ist nur, dass die Frist bis zum LIVE-Ende reicht und nicht mehr 60 s beträgt. Die Obergrenze ist 7 h 50 Min., damit der Dienst vor dem Euler-Schließcode 4555 selbst geordnet neu verbindet (siehe 3). Jeder Frame wird wie heute vor der Verarbeitung auf die `room_id` geprüft. Eine fremde `roomId` stoppt die Sitzung mit Halt.
4. **Ablegen:** Der Leser legt Ereignisse fortlaufend in einen **eigenen Spool** `spool_dauer` (alles oder nichts, wie heute). Kein Leser sendet selbst.
5. **Senden:** genau ein Sender-Thread im Prozess. Er sendet alle 60 s, aber erst nach dem ersten Raumbeleg der jeweiligen Sitzung. **Entscheidungspunkt E1:** Das ist der „Sender-Takt während des Lesens“ aus Konzept Abschnitt 2. Bündel, die vor einem späteren Halt gesendet wurden, bleiben gesendet. Ab dem Halt wird nichts mehr gesendet. Ohne diesen Takt läge bei einer LIVE-Sitzung von mehreren Stunden alles bis zum Ende lokal. Ich empfehle, das hinzunehmen, weil jedes gesendete Bündel einen Raumbeleg hat.
6. **Doppelte Ereignisse:** Je Sitzung führt der Dienst eine Menge der gesehenen Ereignisschlüssel, nämlich `msgId` des Webcast-Ereignisses, ersatzweise ein Hash aus Typ, Zeit und Nutzer. Sie liegt nur lokal, gekappt und rollierend auf 20.000 Schlüssel. Nach einem Neuverbinden werden Ereignisse mit bekanntem Schlüssel verworfen und gezählt, aber nicht gesendet. Zusätzlich zählt die App-Seite Duplikate mit 0 (EULERNULL-1035). Es entstehen keine künstlichen Ereignisse: Eine Lücke wird nur gemeldet und nie aufgefüllt.
7. **Ende:** 4005 STREAM_END, 4404 NOT_LIVE oder 1000 mit Raumbeleg beenden die Sitzung geordnet. Danach folgen der Abschlussversand und die Health-Meldung wie heute.

## 2. Vorrang eigener Räume bei Überlast

- Lokale Obergrenze `MAX_PARALLEL_DAUER = 30` gleichzeitige Verbindungen. Begründung: Die Momentaufnahme vom 23.12. zeigte 13 eigene Creator LIVE. Die Tagesspitze ist unbelegt, deshalb kommt etwa ein Puffer von Faktor 2 dazu. 30 sind 12 % von 250.
- Im Dauerbetrieb laufen **nur eigene Creator**, Masterliste-Räume bleiben im Takt-Dienst. Ist die Grenze erreicht, bekommt ein weiterer eigener Raum keinen Platz. Er wird als Lücke `ueberlast` gemeldet und erhält den nächsten frei werdenden Platz. Die Reihenfolge richtet sich nach dem frühesten LIVE-Beginn.
- Den Takt-Dienst trifft eine Überlast nie, er hat sein eigenes Kontingent (26/578). Er überspringt aber jeden Raum, der eine Dauer-Lease hat (siehe 4). Damit bleibt es bei einer Verbindung je Raum.

## 3. Neuverbinden (kontrolliert) und Schließcodes

| Ende | Folge |
| --- | --- |
| 4555 MAX_LIFETIME (8 h) bzw. eigene Obergrenze 7 h 50 Min. | Geordnet neu verbinden, wenn LIVE belegt ist. Höchstens 1 Mal je 7 h 50 Min. Die Lücke vom letzten Beleg der alten bis zum ersten Beleg der neuen Verbindung wird gemeldet, die Doppel-Erkennung aus 1.6 verhindert Doppelzählung. |
| 4006 NO_MESSAGES_TIMEOUT | Sauberes Ende. Neu verbunden wird nur, wenn LIVE belegt ist: Feed-Sichtung ≤ 3 Min. oder ein Webhook-Start ohne Ende. Höchstens 3 Mal je Sitzung, mit mindestens 120 s Abstand. Die Lücke wird gemeldet. |
| 4005, 4404, 1000 mit Raumbeleg | Sauberes Ende ohne Neuverbinden. Ein neuer LIVE-Start kommt mit neuer `room_id` als neue Sitzung. |
| Ende ohne Raumbeleg | wie heute (Konzept 3): Halt |
| **4429** (zu viele Verbindungen ODER zu schnell) | **Stopp des ganzen Dienstes ohne Neuverbinden**, Halt und Sendesperre wie heute. Gilt auch, wenn der Grund „zu schnell“ ist. |
| 4401, 4403, 401, 403, 429, 4030004, Captcha, Verifikation, Logout | Stopp des ganzen Dienstes, kein zweiter Versuch, Halt und Sendesperre (unverändert) |
| 4400 und alle übrigen Codes | Sitzung endet, Alarm, kein Neuverbinden. Halt nach der Regel des installierten Stands. |
| Abriss ohne Code (transport_ohne_code) | **Entscheidungspunkt E2.** Empfehlung: Lücke melden, einmal neu verbinden nach ≥ 120 s, nur wenn LIVE belegt ist. Ein zweiter Abriss derselben Sitzung beendet sie mit Alarm. Ohne Freigabe von E2 gilt: Sitzung endet, Alarm, kein Neuverbinden. |

„LIVE belegt“ heißt nie, dass nur der Neuverbindungswunsch besteht. Belegt ist es ausschließlich durch eine frische Feed-Sichtung oder einen offenen Webhook-Start.

## 4. Grenzen (neu, mit Rechnung)

Gerechnet ist vorsichtig mit **1 Anfrage je Verbindungsaufbau**, weil unbelegt ist, wie Euler einen WebSocket gegen die Anfragen zählt.

- **Gleichzeitig:** höchstens 30 Dauer-Verbindungen und 1 Takt-Verbindung, also 31 von 250 (12,4 %).
- **Aufbauten:** höchstens 1 Aufbau je 15 s im ganzen Dienst (4 je Minute), also unter 1 % der 500 je Minute. Das schützt auch vor 4429 wegen „zu schnell“. Harte Grenze: 120 Aufbauten je gleitender Stunde und 1.000 je gleitenden 24 h.
  - Rechnung: Bei 30 Sitzungen mit je 1 Start und bis zu 3 Neuverbindungen sind das 120 in einer schlechten Stunde. 1.000 je Tag sind 2 % von 50.000. Zusammen mit dem Takt (578) sind es 1.578 je Tag, also 3,2 %.
- **Zusatzanfragen:** Der Webhook selbst kostet bei Euler nichts, was über die Alerts hinausgeht (250 im Tarif). Das einmalige Einrichten der Alerts kostet etwa 2 Anfragen je Creator (Alert und Ziel). Das ist ein eigener, freigabepflichtiger Einrichtungsschritt (siehe 7).
- **Watchlist:** Wie in Konzept 2a läuft ein gemeinsamer Abruf ab einem Alter von 240 s über die eigene App, nicht über Euler. Läuft die Liste ab, wird die Lücke als unvollständig ausgewiesen.
- **Verbrauchsmessung:** Vor der ersten Stunde im Dauerbetrieb und danach stündlich liest der Dienst rate_limits genau einmal, nur mit eigener Freigabedatei. Ist die Lesung unvergleichbar oder liegt der Verbrauch über 3 Anfragen je Aufbau, schaltet der Dienst zurück auf AUS. **Entscheidungspunkt E3:** Soll der Dienst das selbst tun, oder liest ein Mensch?

## 5. Zustand und Dateien

Alles liegt in `%LOCALAPPDATA%\zoe_euler_dauer\`, getrennt vom Takt-Dienst. Die Halt-Orte des Takt-Dienstes werden mitgeprüft, ein Halt dort stoppt auch den Dauerbetrieb.

- `DAUER_AN.txt`: Schalter, genau „an“. Auf jede Änderung reagiert der Dienst sofort, ohne Neustart.
- `dauer.lock`: Betriebssystem-Sperre, damit nur ein Prozess läuft.
- `sitzungen.json`: je `room_id` Markt, Beginn, Quelle (webhook/feed), Zahl der Aufbauten, letzter Beleg (monoton), Ende und Grund. Keine Handles, keine Ereignisse.
- `lease_<room_id>.json`: die Raum-Lease. Der Takt-Dienst überspringt Räume mit Lease (kleine Änderung in `zuteilung_verbraucht`). Bei einer verwaisten Lease folgt nach dem Neustart ein Halt, eine Übernahme gibt es nicht (Konzept 4).
- `gesehen_<room_id>.json`: Ereignisschlüssel der Sitzung (gekappt), gelöscht beim Sitzungsende.
- `aufbau_buch.json`: Zeitpunkte der Aufbauten für 15 s, 120 je Stunde und 1.000 je Tag (beide Uhren, wie `_restbuch`).
- `luecken.jsonl`: je Lücke Markt, Beginn, Ende, Grund (webhook_verpasst, neuverbunden, ueberlast, abriss, watchlist) und Sitzungsnummer. Keine `room_id`, keine Personendaten.
- `spool_dauer/`: eigener Spool mit eigener Sperre. Der Takt-Spool bleibt unberührt.
- `GESPERRT.txt` und `alarme.jsonl`: wie beim Takt-Dienst. `einmalig` bleibt gültig, die Alarm-Scharfschaltung wird nicht zurückgesetzt.

## 6. Web-Endpunkte (eigenes Web-Paket über 00)

1. `POST /api/euler/live-alert`: Ziel des Euler-Webhooks.
   - Prüft `x-webhook-signature` als HMAC-SHA256 über den unveränderten Rumpf, mit dem `webhook_secret` aus dem Euler-Dashboard. Das Secret liegt nur in der App-Umgebung.
   - Speichert nur `unique_id`, `room_id` (falls vorhanden), Zeitpunkt und Markt.
   - Ohne gültige Signatur antwortet die Route mit 401 und speichert nichts. Ein doppelter Alert für dieselbe `room_id` ist idempotent.
2. `GET /api/euler/live-starts?seit=<ms>`: lesend, mit Bearer des Dienstes. Liefert offene Starts eigener Creator.
3. Bestehend und unverändert: `/api/sync/live-rooms` (events, health), `<ziel>/watchlist`.
4. **Neu im Health-Paket:** das Feld `luecken` (Zahl und Zeiträume je Markt). Die App zeigt „Lücke“ sichtbar an, das ist die sichtbare Lückenmeldung aus dem Auftrag. Dafür muss die App das Feld annehmen und anzeigen.

## 7. Stoppregeln und Freigaben

- **Unverändert:** 401, 403, 429, 4401, 4403, 4429, 4030004, Captcha, Verifikation und Logout stoppen den ganzen Dienst sofort, ohne zweiten Versuch, mit Halt und Sendesperre. Ebenso eine fremde `roomId`, ein Versuchsbuch-Halt oder eine eigene GESPERRT.txt. Über eine Fortsetzung entscheidet ein Mensch.
- Eine Ablehnung beim Watchlist- oder Versandaufruf (401/403/429) legt die Sendesperre wie heute.
- PAUSE, Scout-Fenster zu, Schalter AUS oder Entzug der Raum- oder Versandfreigabe beenden alle Verbindungen sofort. Danach gibt es keinen Abschlussversand.
- Einmalige Einrichtung (getrennter Schritt, freigabepflichtig): Alerts für die eigenen Creator anlegen (Euler `PUT create alert` und `create alert target`). Die Zahl der Creator muss höchstens 250 sein.
- Kein Rückfall auf den Altleser, kein zweiter Leser je Raum. Der Takt bleibt in Betrieb, bis der Dauerbetrieb nachweislich läuft. Danach wird erst genannt, was wegfällt, und dann abgestellt.

## 8. Möglichkeit, nicht gebaut: Spiral-Verbindungen

Euler dokumentiert „Spiral connections“, also mehrere Räume je Verbindung (`GET list/retrieve spiral connection`). Das könnte die Zahl der Verbindungen senken. Es ist unbelegt und wird nicht gebaut. Prüfen ließe es sich erst nach dem Dauerbetrieb.

## 9. Bauumfang und Tests (Schritt 2)

- `neu/euler_dauer.py` (Dienst): Sitzungsverwaltung, Aufbaubuch, Neuverbinden, Lücken und Sender-Thread.
- Kleine Erweiterung in `tools/zoe_euler.py`: Frist über 60 s nur für den Dauerpfad (eigener Parameter, Obergrenze 7 h 50 Min.), dazu die Rückgabe der Ereignisschlüssel für die Doppel-Erkennung. Der Takt-Pfad bleibt bei 60 s.
- Kleine Erweiterung in `neu/euler_dienst.py`: Räume mit Dauer-Lease überspringen.
- Tests ohne Live-Abrufe (Netz gesperrt, nachgebildete Verbindung). Jede Stoppregel bekommt einen Rotbeweis: 4429 ohne Neuverbinden, 4555 mit Neuverbinden ohne Doppelzählung, 4006 nur bei belegtem LIVE, fremde roomId, Captcha, Verifikation und Logout, Ende ohne Beleg, Überlast mit Vorrang, Webhook verpasst und Feed-Abgleich, Lease-Ausschluss im Takt, 15-s-Abstand und Grenzen 120/1.000.

## 10. Offene Entscheidungen (gebündelt, an Aura)

- **E1** Sender-Takt alle 60 s während des Lesens. Bündel vor einem späteren Halt bleiben gesendet. Empfehlung: ja.
- **E2** Einmal neu verbinden nach einem Abriss ohne Code. Empfehlung: ja, einmal nach ≥ 120 s bei belegtem LIVE.
- **E3** Verbrauchsmessung stündlich durch den Dienst (rate_limits, eigene Freigabedatei) oder durch einen Menschen.
- **Einrichtung** der Alerts für die eigenen Creator (etwa 2 Euler-Anfragen je Creator, einmalig).
