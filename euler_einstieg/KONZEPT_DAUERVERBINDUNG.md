# Konzept: länger laufende Euler-Verbindungen mit laufendem Import (nur Papier, kein Umbau)

Stand 23.12.2026, Chat 02. Auftrag Oberchat: nur Konzept, keine höheren Grenzen, kein Dienststart, kein Tarifwechsel. Die Stoppregeln bleiben unverändert.

## 0. Verbindliche Grenzen (gelten, bis Nesip/00 ausdrücklich anders freigibt)

Alle Werte sind EIGENE LOKALE Grenzen, keine Tarifgrenzen von Euler:
- Verbindungsdauer: höchstens 60 s je Versuch (`FRIST_S` wie heute).
- Gleichzeitige Verbindungen: `MAX_PARALLEL = 1`, global über alle Märkte.
- Räume je Lauf: höchstens EIN Raumversuch je Lauf (`MAX_RAEUME = 1` wie heute). Eine Mehrraum-Schleife im selben Lauf gibt es nicht.
- Versuche: höchstens 20 je Stunde und 500 je Tag (`KONTINGENT_MAX_STUNDE/TAG` wie heute). Daraus folgen höchstens 20 Raumminuten je Stunde.
- Ein Versuch je room_id, solange keine Quelle für den Sitzungsbeginn belegt ist (siehe 1).
- Laufzeit je Lauf: der Prozess endet selbst spätestens nach 3 Min. (unter dem Aufgaben-Zeitlimit PT4M), Aufbau, Verarbeitung, Versand und Abbau eingeschlossen.
- `KONTINGENT.json` nie über 100 Räume je Tag, bis geklärt ist, ob die belegte Grenze von 100 Räumen/Tag auch für WebSocket-Verbindungen gilt.

Dieses Konzept beschreibt nur, WIE ein längerer Betrieb sicher aufgebaut wäre. Es schlägt keine höheren Werte vor. Jede Erhöhung von Dauer oder Parallelität braucht zuerst einen belegten Tarif und dann eine eigene Freigabe.

## Ausgangslage

- Heute gilt „ein Versuch je Raum, höchstens 60 s“. Das ergibt im Idealmodell 1–2 % der LIVE-Zeit (kq_euler_abdeckung.py) und lokal höchstens 20 Raumminuten je Stunde.
- Für 9 parallele DE-Räume über die ganze Stunde wären etwa 540 Raumminuten je Stunde nötig. Das ist eine Rechnung, keine Empfehlung.
- Ein Tarif für gleichzeitige WebSocket-Verbindungen oder für die Verbindungsdauer ist nicht belegt. Belegt ist nur der Community-Plan für Signatur-Anfragen (60/Min., 500/Std., 1.500/Tag, 100 Räume/Tag). Vor jeder Erhöhung muss ein Mensch den Tarif klären (limits() nur mit Freigabe).

## 1. Zuteilung

- Quelle bleibt die Raster-Zuteilung: eigene Creator und Masterliste, frisch gesehen, room_id über alle Märkte eindeutig.
- Später denkbar wäre eine Sitzungsliste je Raum statt „ein Versuch je Raum für immer“, mit Schlüssel room_id plus Sitzungsbeginn. Eine LIVE-Sitzung bekäme höchstens EINE Verbindung.
- **Offene Voraussetzung:** Eine belegte Quelle für den Sitzungsbeginn gibt es heute nicht. Die Sichtungszeit im Feed ist KEIN Sitzungsbeginn. Bis eine Quelle belegt ist, gilt wie heute „ein Versuch je room_id, dauerhaft“; die Sitzungsliste wird erst danach gebaut.
- Reihenfolge wie heute: eigene Creator zuerst, offene Prüfungen, Zuschauer. Im nächsten Lauf kommt die nächste unversuchte room_id dran (ein Raum je Lauf, siehe 0).

## 2. Verbindung und laufender Import

- Ein Leser (EulerLauf) für die eine Verbindung des Laufs. Er legt Ereignisse fortlaufend in den bestehenden Spool (enqueue, alles oder nichts). **Kein Leser sendet selbst.**
- **Genau ein Sender je Prozess**, mit Spool-Sperre.
- **Kein Versand während des Lesens, solange Abschnitt 0 gilt.** Versand läuft wie heute erst nach geklärtem Raumende und nur, wenn kein Halt gesetzt ist; Health ebenfalls erst danach, nach den heutigen Regeln (`health_erlaubt()`, meldet auch nach einem Halt den Zustand, damit die App zurückfällt). So hält ein Halt, der erst gegen Ende der Verbindung eintritt, wie heute ALLE Bündel dieses Laufs zurück (Ablehnung, 4401/4403/4429, Raumgrenzen-Verletzung, fremde roomId, Abriss ohne Code, Fristende ohne Beleg). Ohne Raumbeleg bleiben sämtliche Bündel lokal (heute setzt der Aufrufer dann den Halt vor der Versandphase).
- **Sender-Takt während des Lesens (nur Vorschlag für später):** Ein Takt (zum Beispiel alle 30 s) über `sende_offene` würde die Reichweite eines späteren Halts verkleinern, weil Bündel vor dem Halt schon draußen wären. Er kommt deshalb nur mit eigener Freigabe durch Nesip/00 und mit der ausdrücklichen Entscheidung, ob vor einem späteren Halt gesendete Bündel hingenommen werden. Auch dann nur nach Raumbeleg, nur über den einen Sender (kein Doppelversand mit dem Abschlussversand) und nur für dieselben Bündel wie heute am Laufende: `sende_offene` sendet alle offenen Bündel im Spool, auch liegengebliebene aus früheren Läufen, unter denselben Vorbehalten.
- **Vor jedem Versand** gilt die volle Prüfung (Vorschlag, strenger als heute: heute prüft `grundfrei()` Schalter und Raumfreigabe nicht erneut): Schalter AN, Raumfreigabe (`FREIGABE_RAUM.txt` genau „an“), Versandfreigabe (`FREIGABE_VERSAND.txt` genau „an“), keine PAUSE, Scout-Fenster offen, keine eigene GESPERRT.txt, keine Sendesperre, kein Halt, kein ungeklärter Altmarker aus einem früheren Lauf, Risiko-Riegel nicht gesetzt. Der eigene Versandmarker dieses Versands wird wie heute vor dem Netzaufruf gesetzt und geprüft (`marker_setzen()`/`vor_netz()`); nur ein vorgefundener, ungeklärter Marker sperrt. Verschwindet der eigene Marker im Lauf: Halt wie heute (`marker_weg`), nie still neu anlegen. Während des Lesens bleiben die Prüfungen von heute unverändert: `probe()` prüft vor JEDEM Empfang (Empfangswartezeit höchstens 1 s) und erneut vor der Verarbeitung. Die Herzschlagprüfung (30 s) kommt nur zusätzlich dazu. Fehlt die Raumfreigabe, greift PAUSE oder das Scout-Fenster ist zu, endet die Verbindung schon heute sofort: `guard()` ruft die Aufrufer-Freigabe `freigabe()`, die PAUSE (`pausiert()`), Prozess-Halt, Ablage, fremden Halt, Vorbehalt und Sendesperre prüft. Neu wäre nur die laufende Prüfung des Schalters. Scheitert die Prüfung selbst, bleiben die heutigen Folgen unverändert: in der Vorprüfung (`euler_einmal()`) liefern Kontrollordner- oder Freigabefehler `lokale_startsperre` mit `sperre="euler_halt"`, der Aufrufer setzt seinen Dauerhalt (eine unlesbare Freigabedatei selbst liefert im Dienst über `genau_an` wie heute False, also lokale Sperre bzw. kein Versand); innerhalb von `probe()` sind sie `EulerUngeprueft` mit eigener GESPERRT.txt UND Versuchsbuch-Halt. Nur die PAUSE- und Scout-Fenster-Prüfung (Datei unlesbar, Uhr oder Zeitzone unklar) zählt bei einem Fehler als Pause (fail-closed wie Runde 4), ohne Versand.
- **Entzug gilt für den ganzen Lauf:** Wie heute bei `freigabe_jetzt()` wird jeder festgestellte Entzug oder Prüffehler der Versandfreigabe für den Rest des Prozesses gemerkt. Einmal entzogen oder nicht prüfbar heißt bis Prozessende kein Bündelversand und keine Health-Meldung; eine erneute Freigabe wirkt frühestens im nächsten Lauf.
- Health je Lauf und Markt wie heute (`room_euler`, Regeln aus `health_erlaubt()` unverändert: kein Health bei PAUSE, ohne Versandfreigabe, nach Risiko-Signal, verlorenem Marker oder Sendesperre). „ok“ nur bei bestätigtem Import des zugeteilten Raums.
- Likes bleiben draußen, Metriken wie heute.

## 2a. Watchlist während einer längeren Verbindung (nur Konzept, Befund WATCHLIST-2220)

- **Heute:** `probe()` holt die Watchlist genau einmal vor dem Lesen. `watch_index` wertet sie je Frame mit der fortlaufenden lokalen Uhr aus und lässt sie höchstens 300 000 ms nach `generated_at` gelten (`WATCH_MAX_AGE_MS`). Offline belegt (Codex WATCHLIST-2220, DE und FR gleich): bei 300 000 ms werden Eintritt und Geschenk markiert, bei 300 001 ms verworfen, und `watch_complete_lauf` wird falsch. Maßgeblich ist die Restgültigkeit = 300 000 ms − (lokale Zeit − `generated_at`). `probe()` prüft beim Start nur, dass die Liste gültig ist, nicht ihre Restgültigkeit: eine beim Abruf schon gealterte Liste (z. B. 250 s alt durch Zwischenspeicher oder verzögerte Antwort) läuft auch in einem regulären 60-s-Versuch ab, ebenso bei einer lokalen Uhr, die um mehr als etwa 240 s vorgeht.
- **Gültigkeit:** Die Obergrenze 300 000 ms wird NICHT verlängert, auch nicht für eine laufende Verbindung.
- **Rechtzeitiger gemeinsamer Abruf (nur für längere Verbindungen, nach Freigabe):** EIN Watchlist-Abruf für alle aktiven Räume des Laufs (heute genau einer), rechtzeitig vor Ablauf, z. B. ab Alter 240 s. Er läuft über den einen Dienst-Sender wie heute (gleiche Freigaben, Sendesperre und Risiko-Riegel; 401/403/429 heißt Halt wie in 5). Keine zusätzliche Raumverbindung, kein Abruf je Raum, kein Wiederholen in einer Schleife. Der Abruf läuft außerhalb der Empfangsschleife oder ist so begrenzt, dass `guard()` weiter mindestens jede Sekunde läuft (der Dienst-Sender hat 30 s Zeitlimit). Ein Zeitlimit oder Netzfehler führt zu keinem Wechsel und nach Ablauf der alten Liste zur Lücke; jede verworfene neue Liste wird gezählt und gemeldet.
- **Wechsel nur atomar und nur auf eine geprüfte Liste:** Die neue Liste ersetzt die alte erst, wenn sie vollständig geprüft ist (`watch_index` vollständig, `generated_at` neuer als bei der alten Liste, Alter innerhalb der Grenzen des jeweils freigegebenen Codes: heute Untergrenze 0 und Obergrenze 300 000 ms; eine Toleranz wie −30 s nur, wenn prep/euler-uhr-toleranz eigens geprüft und freigegeben ist). Für alle Räume gilt sie im selben Schritt. Eine unvollständige oder ungültige neue Liste ersetzt nichts; die alte gilt dann nur bis zu ihrem eigenen Ablauf.
- **Aktivierungszeiten:** Die Regeln bleiben unverändert: `activated_at <= generated_at` je Zeile, ein Ereignis wird nur markiert, wenn Quellzeit und lokale Uhr nicht vor der Aktivierung liegen. Eine neue Liste markiert nie rückwirkend Ereignisse, die vor ihrem Wechsel ankamen.
- **Lücke ausweisen:** Läuft die Liste ab, bevor eine neue geprüfte Liste da ist, bleiben die Ereignisse dieser Zeit unmarkiert. Die Lücke wird ausdrücklich als unvollständig ausgewiesen (`watch_complete_lauf` falsch, dazu Zähler und Zeitraum der Lücke ohne Personendaten). Ein späterer Listenwechsel macht den Lauf NICHT nachträglich vollständig; wie heute gilt: einmal unvollständig, bleibt unvollständig. Der Importabgleich meldet damit nie „ok“ für diesen Lauf.

## 3. Sauberes Ende

Eine Verbindung endet geordnet, wenn eines davon eintritt:
- der Raum endet: 1000, 4005 oder 4404 gelten NUR mit Raumbeleg als normales Ende (wie `NORMALES_ENDE` heute); ohne Raumbeleg gilt das als Ablehnung bzw. „ungeprüft“ mit Halt wie heute (siehe 5);
- PAUSE, Scout-Fenster zu, Schalter AUS oder eine entzogene Freigabe;
- die Höchstdauer ist erreicht (heute 60 s, siehe 0). Ein Fristende ohne Raumbeleg ist wie heute `euler_ungeprueft`: eigene GESPERRT.txt und Versuchsbuch-Halt SOFORT, vor Versand und Health;
- das lokale Kontingent ist erschöpft.

Allgemein gilt: Jedes Ende ohne Raumbeleg setzt eigene GESPERRT.txt und Versuchsbuch-Halt, bevor Versand oder Health stattfinden. Nur ein Ende MIT Raumbeleg darf ohne Halt abschließen. Ausgenommen ist nur ein bewusster lokaler Stopp ohne automatischen Halt: Handsperre, Entzug der Raumfreigabe, PAUSE und geschlossenes Scout-Fenster beenden schon heute auch eine laufende Verbindung als `lokale_startsperre` mit `sperre="lokal"` (über `freigabe()` in jedem `guard()`): Ende ohne neuen Halt und ohne Versand. Den Schalter liest heute nur der Dienst beim Start; dass Schalter AUS eine laufende Verbindung genauso beendet, wäre neu. Bestehende Halte (z. B. `sperre="euler_halt"`, automatische Euler-Sperre) bleiben unverändert. Health bleibt wie heute (`health_erlaubt()`); dieses Konzept ändert daran nichts.

Abriss ohne Schließcode (Netz, Zeitüberschreitung): kein Neuaufbau. Wie heute bei `EulerUngeprueft` werden SOFORT, vor jedem möglichen Restversand, die eigene GESPERRT.txt und der Versuchsbuch-Halt gesetzt; der Raum gilt als versucht, Alarm. Das Restbündel bleibt damit lokal. Fortsetzung nur nach menschlicher Prüfung und neuer Freigabe.

Beim Ende werden die letzten Bündel immer lokal im Spool abgelegt. Versand folgt nur über den einen Sender und nur, wenn die volle Prüfung aus 2 unmittelbar davor bestanden ist; Health nach den heutigen Regeln (`health_erlaubt()`). Sonst bleibt das Restbündel lokal liegen und wird frühestens in einem späteren Lauf nach neuer Freigabe gesendet (siehe 2, Entzug gilt für den ganzen Lauf). Bei PAUSE, Schalter AUS oder entzogener Freigabe gibt es also KEINEN Abschlussversand. Danach wird die Raumsperre (Lease, siehe 4) freigegeben.

Keine Wiederverbindung zum selben Raum, solange „ein Versuch je room_id“ gilt. Ein normales Ende beendet die room_id dauerhaft (nach einer belegten Sitzungsliste: für diese Sitzung). Ein späterer Versuch käme nur über eine neue Zuteilung, einen neuen Kontingentplatz und die volle Vorprüfung, nie im selben Lauf.

## 4. Kein Doppelstart, Abbruch und Neustart

- **Prozess:** genau EINE gemeinsame Aufgabe für alle Märkte, ein `dienst.lock` (IgnoreNew, wie heute). Ein zweiter Prozess endet mit „doppelstart“. `MAX_PARALLEL` gilt damit global, Versuchsbuch, Kontingentbuch und Spool haben genau einen Schreiber.
- **Raum-Lease:** für die Verbindung (heute genau eine) eine Datei `lease_<room_id>.json` im Kontrollordner, exklusiv angelegt (os.link wie bei der Kopplung). Dieselbe Prüfung auf Symlink oder Junction wie beim Zuteilungsschreiber, auch für alle Elternordner.
  - Inhalt: Prozess-ID, Start, letzter Herzschlag.
  - Herzschlag alle 30 s.
- **Start mit vorhandener Lease:** Jede vorhandene Lease beim Start, frisch oder verwaist, führt zu Halt und Alarm. Es gibt keine Übernahme und keinen Neustart aus einem abgelaufenen Herzschlag.
- **Abbruch (Absturz, Zeitlimit der Aufgabe, PC aus):** Lease und Versandmarker bleiben liegen. Der nächste Start hält an („versand_ungeklaert“ bzw. Lease-Halt). Ein Mensch prüft, räumt auf und gibt neu frei.
- **Keine erzwungene Wiederholung:** Nach einer Euler-Ablehnung, einem Notstopp, einem Risiko-Signal (siehe 5), einer Raumgrenzen-Verletzung oder einer fremden roomId gibt es keinen neuen Versuch. Es folgt Halt bzw. Sendesperre wie heute.

## 5. Stoppregeln (unverändert, nicht verhandelbar)

- Eigene GESPERRT.txt und Halt-Orte des Aufrufers.
- Versuchsbuch-Halt (`pruefung_noetig`), Sendesperre, PAUSE.
- **Risiko-Signal** ist jedes 401/403/429. Heute legt ein solcher Code bei jedem Aufruf des Dienst-Senders (Versand, Watchlist, Health; `sender.risiko`) die Sendesperre; im WebSocket-Handshake und bei den Schließcodes 4401/4403/4429 endet er im Adapter als Ablehnung mit Halt. Vorschlag, strenger als heute: auch Handshake-401/403/429 und 4401/4403/4429 legen zusätzlich die Sendesperre. Folge immer ohne zweiten Versuch: Halt SOFORT, erst danach die Verbindung schließen. Die Sendesperre kommt heute bei jedem Aufruf des Dienst-Senders mit 401/403/429 (Versand, Watchlist, Health; `risiko_festhalten()` sichert sie nach dem Lauf auch ohne anschließenden Versand), nach dem Vorschlag zusätzlich bei Handshake-401/403/429 und 4401/4403/4429. Danach kein Versand mehr in diesem Lauf.
- Jede andere Euler-Ablehnung, jeder Schließcode außer 1000/4005/4404 mit Raumbeleg, ein Abriss ohne Code sowie Captcha, Verifikation, Logout oder ein ungültiger Schlüssel: sofort Ende ohne zweiten Versuch und Halt wie heute: eigene GESPERRT.txt UND Versuchsbuch-Halt; der Versuchsbuch-Halt auch dann, wenn die Sperrdatei nicht geschrieben werden kann. Captcha, Verifikation und Logout erkennt der Euler-Pfad heute nicht; diese Erkennung wäre erst zu bauen. Die Stoppregeln von heute werden nirgends gelockert.
- Nach jedem Abbruch entscheidet ein Mensch über die Fortsetzung. Es gibt keine automatische Übernahme.
- Kein Rückfall auf den Altleser. Dessen GESPERRT.txt bleibt unberührt.

## 6. Nötige Änderungen (später, je mit Tests, Codex, Prüfern und Freigabe)

- **Adapter (zoe_euler):** Die Höchstdauer gibt es schon (`frist_s=60` in `probe()` und `euler_einmal()`, mit Obergrenzenprüfung in `probe()`); sie bleibt. Neu wäre nur die Herzschlag-Prüfung. Die laufende Ablage gibt es schon (`probe()` übergibt empfangene Frames während der Verbindung an `enqueue`); ein Sender-Takt während des Lesens wäre eine eigene, freigabepflichtige Änderung der Halt-Wirkung (siehe 2), kein bloßer Zusatz. Das Versuchsbuch erst auf Sitzungen umstellen, wenn eine Quelle für den Sitzungsbeginn belegt ist.
- **Watchlist (Adapter und Aufrufer):** rechtzeitiger gemeinsamer Abruf vor Ablauf, atomarer Wechsel nur auf eine geprüfte Liste, Lücke als unvollständig ausweisen (siehe 2a). Tests je DE und FR für 300 000 / 300 001 ms und einen Listenwechsel danach. Nur für längere Verbindungen und nach Freigabe.
- **Aufrufer (euler_aufrufer):** weiter ein Raum je Lauf (`MAX_RAEUME = 1`); globales `MAX_PARALLEL`, genau ein Sender mit Spool-Sperre, Lease-Verwaltung, prozessweiter Risiko-Riegel. Eine Mehrraum-Schleife erst nach eigener Freigabe.
- **Dienst:** Kontingent zusätzlich in Verbindungsminuten, nur strenger: die harten Obergrenzen 20 je Stunde und 500 je Tag bleiben unverändert. Alarm und Halt bei jeder vorhandenen Lease. Volle Prüfung vor jedem Versand; Health nach den heutigen Regeln (`health_erlaubt()`).
- **Aufgabe (Zeitplan):** Heute Zeitlimit PT4M, Lauf um :x2:30/:x7:30. Maßgeblich ist die Gesamtlaufzeit eines Laufs (Aufbau, Verarbeitung, Versand, Abbau), nicht nur die Verbindungsdauer. Bleibt sie unter PT4M minus Puffer (siehe 0: Selbstende nach 3 Min.), passt der heutige Zeitplan. Eine Gesamtlaufzeit darüber bräuchte ein größeres Zeitlimit und einen neu abgestimmten Takt mit IgnoreNew; das ist eine Systemänderung, nur mit Freigabe. Ohne sie würde ein solcher Lauf vom Zeitlimit beendet (Abbruch, Halt).
- **Raster:** unverändert. Die Zuteilung wie heute, nur öfter gelesen.

## 7. Offene Entscheidungen (Nesip/00)

- Tarif für gleichzeitige Verbindungen: zuerst klären, mit limits() und Freigabe. Bis dahin `MAX_PARALLEL = 1` (lokal, kein Tarifanspruch).
- Tarif für die Verbindungsdauer: ebenso zuerst klären. Bis dahin Höchstdauer 60 s (lokal).
- Quelle für den Sitzungsbeginn (Voraussetzung für die Sitzungsliste; Feed-Sichtungszeit reicht nicht).
- Zeitplan der Aufgabe (Zeitlimit, Takt), erst nach den beiden Tarifpunkten.
- Watchlist bei längeren Verbindungen: Zeitpunkt des rechtzeitigen Abrufs (Vorschlag ab 240 s) und wie oft er laufen darf (eigene App-Route `<ziel>/watchlist`, kein Euler-Kontingent; nur Last und Abrufgrenze der App).
- HOST-1619 bleibt davon unberührt: Geschenke bleiben `unknown`, bis eine Hostquelle belegt ist.
