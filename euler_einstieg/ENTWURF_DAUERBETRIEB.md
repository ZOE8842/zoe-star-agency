# Entwurf: Euler-Dauerbetrieb für die LIVE-Räume der eigenen Creator

> **Version:** v0.3 (Entwurf; Entscheidungen Aura eingetragen)
> **Letztes Update:** 2026-12-26 13:29
> **Von:** ZOE 04 · an 00 (Aura) · Basis 635e02d · Grundlage: KONZEPT_DAUERVERBINDUNG.md, Bauauftrag AN_BAULEITUNG_2612_1310

| Version | Datum | Änderung |
| --- | --- | --- |
| v0.1 | 26.12. 13:16 | erster Entwurf (0e304a7/420571f) |
| v0.2 | 26.12. 13:21 ff. | out76: Raumreservierung, Ergebnismatrix, Dauerpfad, Zustände, Fachkennungen und Journal, Sender, Web, neue Grenzen gekennzeichnet, Wiederanlauf |
| v0.3 | 26.12. 13:29 | Entscheidungen Aura: E1/E2/E3 ja, Taktung statt Abweisung (60/120/1.000/15 s), keine Lücke „ueberlast“, Masterliste-Pause: Nein |

**Entscheidung Nesip, 26.12. 13:08, wörtlich:** „Ja, Euler-Dauerbetrieb für die LIVE-Räume der eigenen Creator einschalten.“

**Geltung:** nur für die LIVE-Räume der **eigenen Creator**. Masterliste-Räume bleiben im bisherigen 5-Minuten-Takt. Die vorgeschriebenen Risiko-Stoppregeln gelten unverändert in beiden Diensten: 401, 403, 429, 4401, 4403, 4429, 4030004, Captcha, Verifikation, Logout, jeweils ohne zweiten Versuch. **Gegenüber dem Konzept neu** sind die Ausnahmen in Abschnitt 4: geordnetes Neuverbinden bei 4555, 4006 und Socket-Ende 1000, ggf. E2. Konzept-Abschnitt 5 verbietet Wiederverbindungen, diese Ausnahmen gelten nur im Dauerpfad und nur dort.

**Kennzeichnung:** **[TAKTUNG]** markiert die eigene Taktung gegenüber dem Anbieter (Schutz vor 4429), **kein Tariflimit und keine Abschaltbedingung** (Entscheidung Aura 26.12.). **[ENTSCHIEDEN]** markiert eine von Aura entschiedene Verhaltensfrage. **[VORSCHLAG]** wird nicht gebaut, bis Aura Ja sagt.

## 1. Ablauf

1. **Start erkennen** (Abschnitt 7 und 9):
   - **A Webhook:** Euler-Alert an die App, Abholung über einen Servercursor.
   - **B Abgleich:** Raster-Zuteilung und Feed-Sichtungen eigener Creator über einen dauerhaften Sichtungscursor (keine reine Altersschwelle).
   - Die App gleicht jeden Start mit ihrem Bestand eigener Creator ab und liefert `creator_id`, `handle`, `market` und `room_id`. **Ohne `room_id` entsteht keine Sitzung**, nur ein sichtbarer Eintrag „Start ohne Raum“.
2. **Raum reservieren** (Abschnitt 2), unmittelbar vor dem ersten Aufbau. Die Reservierung bleibt über Neuverbindungen bestehen.
3. **Lesen** über den eigenen **Dauerpfad** im Adapter (Abschnitt 5) mit strukturierten Endgründen. Die Raumprüfung je Frame übernimmt unverändert `zoe_euler.Room` (fremde roomId: Stopp; Null-Raum: fehlende Angabe).
4. **Ablegen:** Der Adapter legt fortlaufend in einen eigenen Spool ab (alles oder nichts). Danach führt der Dienst das Gesehen-Journal (Abschnitt 6).
5. **Senden:** ausschließlich über einen Sender (Abschnitt 8), auch der Abschluss.
6. **Ende** nach der Ergebnismatrix (Abschnitt 3) und den Sitzungszuständen (Abschnitt 4). Lücken werden laufend gemeldet (Abschnitt 10).

## 2. Raumreservierung (gemeinsam für Takt und Dauer) und Wiederanlauf

- **Ort:** gemeinsamer Ordner `%LOCALAPPDATA%\zoe_euler_raum\`, je Raum die Datei `r_<room_id>.json`. Sie gilt über alle Märkte, weil `room_id` marktübergreifend eindeutig ist.
- **Erwerb:** atomar mit `O_CREAT|O_EXCL`, **unmittelbar vor jedem Aufbau**, nicht in der Vorprüfung. Inhalt: Dienst (takt/dauer), PID, Prozess-Startzeit, Bootgeneration (Abschnitt 11), Sitzungsgeneration.
- **Takt:** In `euler_aufrufer.lauf` wird je Raum unmittelbar vor `euler_einmal` reserviert. Ist ein Raum belegt, wird **nur dieser Raum** übersprungen und mit Grund `raum_reserviert` gemeldet. Die übrigen Räume der Zuteilung laufen normal. Nach dem Versuch gibt der Takt die Reservierung frei. Die Vorprüfung `zuteilung_verbraucht` bleibt unverändert.
- **Dauer:** Die Reservierung gilt von der ersten bis zur letzten Verbindung der Sitzung. Beim Neuverbinden ist die alte Verbindung im selben Thread nachweislich geschlossen (Kontextende des WebSockets), bevor die neue aufgebaut wird.
- **Wiederanlauf nach Absturz oder PC-Neustart.** Es gibt keinen dienstweiten Halt wegen einer Restdatei.
  1. Der Dienst erwirbt seine Betriebssystem-Sperre `dauer.lock`.
  2. Für jede vorgefundene Reservierung prüft er den alten Besitz:
     - Andere Bootgeneration, PID nicht vorhanden oder andere Prozess-Startzeit: Der alte Prozess ist beendet, damit ist auch sein Socket zu. Die Reservierung wird mit neuer Generation übernommen, der Raum wiederhergestellt, sofern LIVE belegt ist (Abschnitt 4), und eine Lücke `neustart` vom letzten Beleg bis zum neuen Aufbau gemeldet.
     - Besitz ungeklärt (Datei unlesbar oder Prozessangaben nicht prüfbar): **nur dieser Raum** wird isoliert, Zustand `ungeklaert`, Alarm. Für diesen Raum gibt es keinen Aufbau, bis ein Mensch ihn klärt. Alle anderen Räume laufen weiter.
  3. Takt-Reservierungen eines abgestürzten Takt-Prozesses werden nach derselben Regel freigegeben.
- **Gegenüber Konzept 4 geändert:** Eine vorhandene Lease beim Start führte dort zu Halt und Alarm. Jetzt gilt die Isolierung je Raum. Das ist eine Lockerung nur für den nachweislich beendeten Besitz.

## 3. Ergebnismatrix (Reichweite)

Ebenen: **Raum** (nur dieser Raum bzw. diese Sitzung endet, der Raum nie wieder), **Sitzung** (geordnetes Neuverbinden möglich), **Prozess** (Dienstprozess endet, nächster Start normal), **dauerhaft** (Sperre, ein Mensch entscheidet).

| Ergebnis | Takt (heute, unverändert) | Dauer |
| --- | --- | --- |
| 401, 403, 429, 4401, 4403, 4429, 4030004 (Code, Schließcode, Handshake), Captcha, Verifikation, Logout, Satzliste | dauerhaft, **gemeinsamer Risiko-Riegel** | dauerhaft, **gemeinsamer Risiko-Riegel**. Kein Neuverbinden, auch nicht bei 4429 „zu schnell“. |
| fremde roomId (Raumgrenze) | dauerhaft (heute) | dauerhaft wie heute |
| Einzelraumfehler laut `einzelraum_fehler` (transport_ohne_code, kein_raumbeleg, raum_gewechselt, raum_beendet, raum_getrennt, antwort_unlesbar, jeweils ohne Raumbeleg) | Raum (heute, `nach_ergebnis`) | **Raum**, wie beim Takt. Kein neuer Dauerhalt. |
| 4005 STREAM_END, 4404 NOT_LIVE mit Raumbeleg | Raum (Ende) | Raum: Sitzung `beendet`, LIVE-Ende belegt |
| 1000 mit Raumbeleg | Raum (Ende) | **Sitzung:** nur Socket-Ende, kein LIVE-Beleg. Neuverbinden nur bei belegtem LIVE (Abschnitt 4), sonst `beendet`. |
| 4555 MAX_LIFETIME bzw. eigene Obergrenze 7 h 50 Min. [TAKTUNG] | – (Takt 60 s) | Sitzung: geordnet neu verbinden bei belegtem LIVE |
| 4006 NO_MESSAGES_TIMEOUT | heute Ablehnung, dauerhaft (`probe`, unverändert im Takt) | Sitzung: neu verbinden bei belegtem LIVE, höchstens 3 Mal [TAKTUNG], sonst Raum |
| Abriss ohne Code mit Raumbeleg | Raum (`einzelraum_fehler`) | **[ENTSCHIEDEN E2, Aura ja]** Sitzung: **einmal** neu verbinden, frühestens nach 120 s, nur bei belegtem LIVE, Wartezeiten des Anbieters einhalten. **Ausdrückliche Ausnahme nur für den Dauerbetrieb** von der Bauleitungsregel „unklarer Ausgang: denselben Raum nicht wiederholen“. Ein zweiter Abriss: Raum, Ende mit Alarm. Bei belegter Ablehnung nie. |
| übrige Codes (z. B. 4400, 1011) | dauerhaft (heute) | **wie Takt: dauerhaft**. Keine Lockerung ohne Anordnung. |
| unklare Steuerdaten (anbieter_fehler) | nach installiertem Stand | nach installiertem Stand, ohne eigene Abweichung |
| Hand-Sperre GESPERRT.txt (Mensch) in einem der beiden Kontrollordner | dauerhaft | dauerhaft für **beide** Dienste |
| automatischer Halt nur des Takts (z. B. Versuchsbuch-Halt) | dauerhaft (Takt) | betrifft den Dauerdienst nicht, außer es ist der Risiko-Riegel |

**Gemeinsamer Risiko-Riegel:** `%LOCALAPPDATA%\zoe_euler_raum\RISIKO.txt` wird atomar geschrieben, **bevor** eine Verbindung geschlossen oder ein weiterer Netzaufruf gemacht wird.
- Beide Dienste prüfen den Riegel vor jedem Aufbau und vor jedem Netzaufruf (Versand, Watchlist, Health, Abholung).
- Jeder Leser prüft ihn in jedem `guard()`, also mindestens einmal je Sekunde.
- Wirkung: Alle Leser beider Dienste enden, kein Versand mehr. Ein Sendevorgang, der beim Setzen schon unterwegs ist, wird zu Ende geführt und danach nicht wiederholt. So gilt es heute für den Versandmarker.
- Die bestehende Sendesperre `sende_gesperrt.txt` bleibt zusätzlich.

## 4. Sitzungszustände und LIVE-Nachweis

- **Zustände:**
  - `offen`: reserviert, noch kein Aufbau
  - `verbunden`
  - `wiederverbindung`: wartet auf den frühesten Zeitpunkt
  - `beendet`: endgültig, mit Grund
  - `ungeklaert`: isoliert, ein Mensch klärt
- **Übergänge:**
  - offen → verbunden: Aufbau gebucht
  - verbunden → wiederverbindung: Sitzungsergebnis aus Abschnitt 3, LIVE belegt
  - wiederverbindung → verbunden: neuer Aufbau
  - jeder Zustand → beendet oder ungeklaert
- **beendet ist dauerhaft:** Das Sitzungsbuch behält beendete `room_id` mindestens 30 Tage. Wiederholte Starts, Replays oder Feed-Sichtungen öffnen sie nie wieder.
- **LIVE belegt** gilt nur bei mindestens einem der folgenden:
  - Feed-Sichtung höchstens 3 Min. alt
  - Raumbeleg in der laufenden Sitzung höchstens 2 Min. alt
  - Webhook-Start höchstens 10 Min. alt, ohne spätere Endemeldung [TAKTUNG]
- Ein Neuverbindungswunsch allein ist kein Beleg.
- **LIVE-Ende belegt:** nur 4005, 4404 oder `room.status` ended mit Raumbeleg. Ein Socket-Ende (1000, 4006, 4555) ist kein LIVE-Ende.
- **Abschluss an die App:** Bei `beendet` meldet der Dienst `sitzung_beendet` mit Grund im Health-Paket. Die App schließt den offenen Start.

## 5. Dauerpfad im Adapter (neu, getrennt von probe und euler_einmal)

- Die neue Funktion `zoe_euler.dauer_lesen(...)` hat **kein** Versuchsbuch und **keine** Instanzsperre. Die Sitzung schützt die Raumreservierung aus Abschnitt 2.
- Rückgabe strukturiert: `code`, `raumbeleg`, `ablehnung`, `grund`, `erster_beleg_mono`, `letzter_beleg_mono`, `ereignisse`.
- 4006, 4555 und 1000 werden **nur in diesem Pfad** als Endgründe geliefert und nicht als Ablehnung gewertet. `probe()` und der Takt bleiben unverändert.
- Alle Risiko-Prüfungen gelten unverändert: `_kontrollstatus`, `_ablehnung_in_kette` und Schließcodes.
- **Watchlist:** `dauer_lesen` erhält `snapshot_fn()` und liest die aktuelle Liste je Frame.
  - Der Dienst hält eine gemeinsame Liste und erneuert sie ab einem Alter von 240 s mit einem Abruf über den Sender (Konzept 2a).
  - Gewechselt wird nur atomar und nur auf eine geprüfte Liste (vollständig, `generated_at` neuer). Eine ungültige Liste ersetzt nichts.
  - Läuft die Liste ab, öffnet sich eine Lücke `watchlist`. `watch_complete_lauf` bleibt dann falsch.
- Empfang und `guard()` laufen während des Abrufs weiter, denn der Abruf läuft im Sender-Thread und nicht im Leser.

## 6. Doppel-Erkennung, Spool und Journal

- **Fachkennungen:** Der Adapter bildet sie heute schon stabil, und so bleiben sie.
  - Besuche: `v:<room_id>:wl_<ref>[:a<aktiviert>]`
  - Geschenke: `g:<room_id>:<Serie>:wl_<ref>`, Serie aus `groupId`, ersatzweise `msgId`
- Es gibt **keinen Ersatzhash**. Fehlt die Kennung, zählt der Fall als `no_event_id`, wird gemeldet und nicht gesendet. Das ist heute schon so.
- **Nachrichtenduplikate** derselben Webcast-Nachricht nach einem Neuverbinden filtert der Dienst **nicht** gesondert. Die Serienlogik im Adapter (offene Serie, Serienende) bleibt maßgeblich. Eine spätere gültige Serienabschlussmeldung geht so nicht verloren. Doppelt wird nur bei identischer Fachkennung verworfen.
- **Endgültige Eindeutigkeit** liegt beim Server: Die App zählt eine bekannte `event_id` mit 0 (EULERNULL-1035). Die lokale Menge verhindert nur unnötigen Versand.
- **Reihenfolge und Absturzregel:**
  1. `Room.convert` legt das Bündel dauerhaft in den Spool. Erst nach der Annahme gelten die Kennungen als gesehen (heute so).
  2. Danach hängt der Dienst die Kennungen an das Journal `gesehen_<room_id>.jsonl` an (append, fsync).
  3. Neustart: gesehen = Journal ∪ Kennungen aller noch offenen Spool-Bündel der Sitzung.
- Absturz zwischen 1 und 2: Die Kennung steht im Spool und ist damit nach dem Neustart bekannt.
- Absturz vor 1: Nichts gilt als gesehen, das Ereignis wird neu abgelegt.
- In jedem Fall ist eine Doppelsendung höchstens serverseitig eine 0. Ein Verlust ist ausgeschlossen.
- **Aufbewahrung:** Das Journal wird nicht gekappt. Es wird gelöscht, frühestens 24 h nachdem die Sitzung `beendet` ist und kein offenes Bündel der Sitzung mehr im Spool liegt. Da eine beendete Sitzung nie wieder öffnet, gibt es danach keinen Wiederholungszeitraum mehr. Die bisherige Kappung auf 20.000 entfällt.

## 7. Web-Endpunkte (eigenes Web-Paket über 00)

1. **`POST /api/euler/live-alert`**, das Ziel des Euler-Webhooks:
   - Signatur `x-webhook-signature` = HMAC-SHA256 hex über den **unveränderten Rohrumpf** mit dem `webhook_secret`. Der Vergleich läuft konstantzeitlich, und ein ungültiges Hex gilt als ungültig. Das Secret liegt nur in der App-Umgebung.
   - Rohrumpf höchstens 64 KB, strenges Schema, unbekannte Felder werden verworfen.
   - **Replay-Schutz:** Je Alert wird der Wiederholungsschlüssel dauerhaft gespeichert, also die Alert- bzw. Ereigniskennung und der signierte Zeitstempel, soweit Euler sie liefert. Welche Felder Euler liefert, ist **unbelegt** und wird bei der Einrichtung am echten Testalert festgestellt. Ein bekannter Schlüssel führt zu 200 ohne Wirkung. Liefert Euler weder Kennung noch Zeit, dedupliziert die App über (`room_id`, `unique_id`). Eine beendete Sitzung öffnet ohnehin nie wieder (Abschnitt 4).
   - `unique_id` muss im **aktuellen Bestand eigener Creator** der App stehen. Sonst gibt die Route 200 zurück ohne Wirkung und zählt den Fall, ohne ihn zu speichern.
   - Ohne `room_id` wird keine Sitzung angelegt, nur ein sichtbarer Eintrag. Widersprechen sich Markt und Creator, entsteht keine Sitzung, nur ein Alarm.
2. **`GET /api/euler/live-starts?cursor=<opak>&limit=<≤100>`**: liefert Starts nach dem Servercursor in fortlaufender, eindeutiger Reihenfolge mit `next_cursor`.
   - Der Dienst speichert den Cursor erst nach der dauerhaften Verarbeitung der Seite. Erneutes Abholen ist idempotent, weil das Sitzungsbuch die `room_id` prüft.
   - Nur HTTPS zum festen Ziel mit Zertifikatsprüfung, **keine Weiterleitung**: Ein Redirect gilt als Fehler, und der Bearer wird nie weitergegeben.
   - Der Bearer hat nur Leserecht.
3. Bestehend: `/api/sync/live-rooms` (events, health), `<ziel>/watchlist`.
4. **Neu im Health-Paket:** `luecken` (offen und geschlossen, je Markt) und `sitzungen` (Zahl je Zustand). Die App zeigt die Lücken sichtbar an. Bleibt das Health-Paket länger als 5 Min. aus, erkennt die App das selbst und zeigt es an. So wird es auch bei einer Sendesperre sichtbar.

## 8. Versand

- Ein Sender-Thread erledigt **alle** Netzaufrufe des Dauerdienstes: Bündel, Abschluss, Health, Watchlist und Abholung. Er arbeitet sie nacheinander ab.
- Jedes Bündel trägt Sitzung und Verbindungsgeneration. Gesendet wird nur, wenn für diese Generation ein Raumbeleg verbucht ist.
- Offene Bündel einer Generation ohne Beleg bleiben lokal, mit Alarm `buendel_ohne_beleg`, und werden nie gesendet.
- **Vor jedem Netzaufruf** wird geprüft:
  - Schalter `DAUER_AN.txt`
  - `FREIGABE_RAUM`, `FREIGABE_VERSAND`
  - PAUSE, Scout-Fenster
  - Risiko-Riegel, Sendesperre
  - eigene und Hand-Sperren
  - Versandmarker (Setzen vor dem Netz, `marker_weg` = Halt wie heute)
- **[ENTSCHIEDEN E1, Aura ja]** Während eines LIVE wird alle 60 s gesendet, nur Bündel einer Generation mit Raumbeleg. Was vor einem späteren Halt gesendet wurde, bleibt gesendet. Ab dem Halt wird nichts mehr gesendet.

## 9. Erkennung verpasster Starts

- Der Dienst verfolgt eigene Creator lückenlos über einen **dauerhaften Sichtungscursor** auf die Feed-Zeilen (`euler_feed.schreiben`, je Markt fortlaufend), nicht über eine Altersschwelle.
- Jede neue Sichtung eines eigenen Creators ohne Sitzung startet eine Sitzung und meldet eine Lücke `webhook_verpasst` ab der ersten Sichtung.
- **Unbelegt:** Ob die Feed-Quelle alle eigenen LIVE-Räume enthält, ist offen (Konzept 8). Ein eigener Creator, der weder per Webhook noch im Feed erscheint, bleibt unentdeckt. Das wird als Grenze der Erkennung ausgewiesen. Ein LIVE-Beginn, der nicht bekannt ist, wird als `unbekannt` geführt.

## 10. Lückenmeldung

- Arten: `webhook_verpasst`, `neuverbunden`, `neustart`, `wartet_taktung` (verzögert verbunden, mit Wartezeit), `watchlist`, `abriss`, `ungeklaert`. Eine dauerhafte Lücke „ueberlast“ gibt es nicht.
- Eine Lücke wird **laufend** gemeldet: Beim Beginn steht sie mit offenem Ende in `luecken_offen.json`, im nächsten Health-Paket wird sie geschlossen, sobald der Beleg wieder da ist.
- Keine `room_id` und keine Personendaten in Lückeneinträgen. Es gibt nur Markt, Zeitraum, Art und eine laufende Sitzungsnummer.
- Bei einer Sendesperre bleibt die lokale Anzeige über `luecken_offen.json` bestehen. Die App erkennt das ausbleibende Health-Paket (Abschnitt 7.4).

## 11. Eigene Taktung, Ressourcenplan und Tarif

**Entscheidung Aura 26.12.:** Die lokalen Grenzen sind eine **eigene Taktung gegenüber dem Anbieter** (Schutz vor 4429), **kein Tariflimit und keine Abschaltbedingung**. Die Werte stehen in `DAUER_TAKTUNG.json` und im Protokoll als „eigene Taktung, kein Tariflimit“.

| Taktung | Wert | Begründung |
| --- | --- | --- |
| gleichzeitige Dauer-Verbindungen | 60 | Aura. 13 eigene Creator in der Momentaufnahme, Puffer. 60 + 1 Takt = 61 von 250 (24 %). |
| Abstand zwischen zwei Aufbauten | 15 s | Schutz vor 4429 „zu schnell“, keine Garantie. Ein 4429 bleibt Stopp. |
| Aufbauten je gleitender Stunde / 24 h | 120 / 1.000 | Aura |
| Neuverbindungen je Sitzung | 4006: 3 · Socket-Ende 1000: 3 · Abriss (E2): 1 · Abstand ≥ 120 s | begrenzt Schleifen |
| Lebensdauer | 7 h 50 Min. | vor Euler 4555 (8 h) |
| Webhook-Start als LIVE-Beleg | 10 Min. | danach nur mit Feed oder Raumbeleg |

- **Kein eigener LIVE-Raum wird abgewiesen.** Ist eine Taktung erreicht (gleichzeitig, Abstand, Stunde, Tag), wartet der Raum in einer Warteschlange. Die Reihenfolge richtet sich nach der frühesten Sichtung. Verbunden wird er, sobald die Taktung es zulässt. Die Wartezeit wird laufend als Lücke `wartet_taktung` mit offenem Beginn gemeldet und beim Verbinden geschlossen.
- **Masterliste läuft weiter** (Aura: Nein zur Masterliste-Pause). Der Takt bleibt unverändert, eigene Räume werden nur verzögert verbunden.
- **Tarifbilanz (unbelegte Schätzung, kein Nachweis):**
  - Annahme: 1 Anfrage je WebSocket-Aufbau. Ob und wie Euler Aufbauten oder laufende Verbindungen gegen 50.000 je Tag zählt, ist **nicht dokumentiert**.
  - Kontoweit pro Tag:
    - Takt ≤ 578
    - Dauer ≤ 1.000 (Taktung)
    - Messungen: `rate_limits` 1 GET je Messung (`zoe_euler.limits()` macht 2 Anfragen und wird dafür nicht benutzt)
    - Alert-Einrichtung einmalig etwa 2 je Creator
    - Kataloge und Agentursuche AUS
  - Summe ≤ etwa 1.600 je Tag. Das wären 3,2 % von 50.000 **unter der Annahme**.
  - Gleichzeitig ≤ 61 von 250. Laufende Verbindungen könnten zusätzlich zählen. Das wird erst durch Messung belegt.
- **Messmethode:**
  - Stündlich 1 × `rate_limits` (nur `day`/`hour`/`minute`), gegen die Zahl lokaler Aufbauten in der Stunde.
  - Gemeldet werden: Verbrauch, Aufbauten, laufende Verbindungsstunden.
  - Unvergleichbar ist eine Lesung bei Zählerrücksetzung (frei danach größer als vorher) oder bei fremder Kontonutzung, die sich nicht ausschließen lässt. Sie wird dann **nur gemeldet**.
- **[ENTSCHIEDEN E3, Aura ja]** Der Dienst misst stündlich, nur lesend und nur meldend. **Keine automatische Abschaltung**, auch nicht bei einer Messabweichung. Der Abruf läuft erst, wenn er in der ausführenden Umgebung erlaubt ist. Dort wird nichts umgangen.

## 12. Dienst, Aufgabe, Zeitmodell und Wiederanlauf

- **Aufgabe:** „ZOE Euler Dauer“, Start bei Anmeldung sowie alle 5 Min. als Neustart-Wächter mit IgnoreNew. Zeitlimit **unbegrenzt**, also anders als PT4M beim Takt. Die Einrichtung macht die Bauleitung.
- **Geordnetes Ende** bei Schalter AUS, PAUSE, Scout-Fenster zu, Abmeldung oder Risiko-Riegel. Alle Leser enden, und es gibt keinen Abschlussversand außer bei regulärem Sitzungsende mit allen Freigaben.
- **Zeitmodell:**
  - UTC in Millisekunden für Bücher und Meldungen.
  - Monotone Zeit nur innerhalb derselben **Bootgeneration**. Sie ergibt sich aus Startzeit minus Laufzeit seit dem Boot, auf 10 s gerundet, und wird mitgespeichert.
  - Über Bootgrenzen zählt nur UTC, konservativ: Eine Uhr in der Zukunft gilt als fail-closed.
- **Wiederanlauf:**
  1. `dauer.lock` erwerben.
  2. Reservierungen klären (Abschnitt 2).
  3. Sitzungen in `verbunden` bzw. `wiederverbindung` prüfen: bei belegtem LIVE neu verbinden mit Lücke `neustart`, sonst `beendet`.
  4. Journal und Spool zusammenführen (Abschnitt 6).
  5. Cursor fortsetzen.

## 13. Tests (Schritt 2, alle offline, Netz gesperrt)

Getestet werden mindestens diese Fälle, jeweils mit festgeschriebener erwarteter Verbindungszahl, Ereigniszahl und Halt-Reichweite:
- gleichzeitiger Webhook-, Feed- und Takt-Start für denselben Raum: genau 1 Verbindung
- Reservierungsrennen zwischen zwei Prozessen
- Takt überspringt nur den reservierten Raum
- PC-Neustart mit verwaister Reservierung: Übernahme bzw. Isolierung nur des Raums, kein Dienststopp
- Absturz zwischen Spool und Journal (beide Reihenfolgen)
- mehr als 20.000 Kennungen
- verspäteter Replay nach `beendet`
- Risiko-Signal während eines laufenden Versands und während Takt und Dauer gleichzeitig lesen
- Watchlist-Wechsel, ungültige neue Liste, Ablauf mit Lücke
- Cursor-Grenzfälle (gleiche Zeit, Seitenwechsel, Wiederholung)
- Zählerrücksetzung bei der Messung: nur Meldung
- jede Zeile der Ergebnismatrix, jeweils mit Rotbeweis
- 4429 ohne Neuverbinden
- 4555, 4006 und 1000 nur bei belegtem LIVE
- 15 s und die Grenzen aus Abschnitt 11

## 14. Möglichkeit, nicht gebaut: Spiral-Verbindungen

Euler dokumentiert „Spiral connections“, also mehrere Räume je Verbindung. Das ist unbelegt und wird nicht gebaut.

## 15. Entscheidungen und offene Punkte

**Entschieden (Aura, 26.12.):**
- **E1 ja:** Versand alle 60 s während des LIVE. Was vor einem späteren Halt gesendet wurde, bleibt gesendet.
- **E2 ja:** einmal neu verbinden nach einem Abriss ohne Code, frühestens nach 120 s, nur bei belegtem LIVE. Ausnahme nur für den Dauerbetrieb, siehe Abschnitt 3.
- **E3 ja:** stündliche Messung durch den Dienst, nur lesend und meldend, keine Abschaltung.
- **Taktung statt Abweisung:** 60, 120, 1.000 und 15 s, siehe Abschnitt 11.
- **Verwaiste Lease:** isoliert nur den Raum, siehe Abschnitt 2.
- **Gemeinsame Raumreservierung** für Takt und Dauer ist Pflicht vor jedem Erstlauf.
- **Webhook-Einrichtung:** eigener Schritt nach Codex-PASS. Das Secret legt Nesip an, kein Secret in Meldungen oder Dateien.

- **Masterliste-Pause:** Nein (Aura). Die Masterliste läuft weiter.
- **Aufbauten 120/1.000:** genügen. Bei 22 Räumen gleichzeitig (Spitze 23.12.) mit je 1 Start und höchstens 1 Lebensdauer-Neuverbindung je 7 h 50 Min. sind es ≤ 44 je Stunde. Nur im Ausnahmefall kommen Abrisse oder 4006 hinzu, und die Warteschlange fängt Spitzen ab.
