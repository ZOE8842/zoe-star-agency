# Konzept: länger laufende Euler-Verbindungen mit laufendem Import (nur Papier, kein Umbau)

Stand 23.12.2026, Chat 02. Auftrag Oberchat: nur Konzept, kein Dienststart, kein Tarifwechsel. Die Abschnitte 0–7 enthalten keine höheren Grenzen, die Stoppregeln bleiben unverändert. Abschnitt 8 ist eine Entscheidungsvorlage (Auftrag Oberchat 23.12. abends) und nicht freigegeben.

## 0. Verbindliche Grenzen (gelten, bis Nesip/00 ausdrücklich anders freigibt)

Alle Werte sind EIGENE LOKALE Grenzen, keine Tarifgrenzen von Euler:
- Verbindungsdauer: höchstens 60 s je Versuch (`FRIST_S` wie heute).
- Gleichzeitige Verbindungen: `MAX_PARALLEL = 1`, global über alle Märkte.
- Räume je Lauf: höchstens EIN Raumversuch je Lauf (`MAX_RAEUME = 1` wie heute). Eine Mehrraum-Schleife im selben Lauf gibt es nicht.
- Versuche: höchstens 20 je Stunde und 500 je Tag (`KONTINGENT_MAX_STUNDE/TAG` wie heute). Daraus folgen höchstens 20 Raumminuten je Stunde.
- Ein Versuch je room_id, solange keine Quelle für den Sitzungsbeginn belegt ist (siehe 1).
- Laufzeit je Lauf: der Prozess endet selbst spätestens nach 3 Min. (unter dem Aufgaben-Zeitlimit PT4M), Aufbau, Verarbeitung, Versand und Abbau eingeschlossen.
- `KONTINGENT.json` nie über 100 Räume je Tag. Das ist eine eigene Grenze; der Tarif setzt laut Kontoabfrage 05:31 keine Raumgrenze (siehe Ausgangslage). Höher nur nach Entscheidung von Nesip (siehe 8).

Dieses Konzept beschreibt nur, WIE ein längerer Betrieb sicher aufgebaut wäre. Die Abschnitte 1–7 schlagen keine höheren Werte vor. Empfehlungen für eine Erhöhung stehen getrennt in Abschnitt 8 und gelten erst nach Nesips Entscheidung und den dort genannten Code-Änderungen.

## Ausgangslage

- Heute gilt „ein Versuch je Raum, höchstens 60 s“. Das ergibt im Idealmodell 1–2 % der LIVE-Zeit (kq_euler_abdeckung.py) und höchstens 20 Raumminuten je Stunde. **Die 20 Raumminuten sind unsere EIGENE lokale Grenze** (MAX_RAEUME, FRIST_S, 20/Std. in euler_dienst.py), keine Tarifgrenze.
- Für 9 parallele DE-Räume über die ganze Stunde wären etwa 540 Raumminuten je Stunde nötig. Das ist eine Rechnung, keine Empfehlung.
- **Tarif (berichtigt 23.12.2026 abends, Chat 02):** Business 50K aktiv (Sichtnachweis Codex im angemeldeten Euler-Konto, 23.12.2026 05:33, AN_CLAUDE_DIREKT_AURA_ZOEPC_EULER_ABO_BESTAETIGT_2312_0533.md); Zusatzpakete Premium Webcast Routes und TikTok Dataset Catalog Routes gebucht. Kontingent laut rate_limits 23.12. 05:29: 50.000 je Tag, 10.000 je Stunde, 500 je Minute. Kontoabfrage 23.12. 05:31: max_websockets 250, max_daily_rooms leer (laut Doku unbegrenzt), expires_at 2027-01-24. Quelle der Werte: 04_Supporter\BEFUND_EULER_WS_2026-12-23.md, Abschnitt 6. Die frühere Angabe „nur Community-Plan“ war falsch (sie stammte aus einem Kommentar im Raster vom 22.12. und galt vor der Buchung).
- **Unbelegt bleibt:** wie viele der 50.000 Anfragen je Tag eine WebSocket-Verbindung verbraucht (je Aufbau, je Minute oder gar nicht), ob es eine Höchstdauer je Verbindung gibt und ob ein verwalteter WebSocket nach der Gerätesperre vom 23.12. (DEVICE_BLOCKED) wieder zu Ablehnungen durch TikTok führt. limits() oder rate_limits nur mit Freigabe.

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
- **Dienst:** Kontingent zusätzlich in Verbindungsminuten, nur strenger: die harten Obergrenzen 20 je Stunde und 500 je Tag bleiben unverändert. Alarm und Halt bei jeder vorhandenen Lease. Volle Prüfung vor jedem Versand; Health nach den heutigen Regeln (`health_erlaubt()`). Für Stufe 1 (siehe 8): Verbrauchsmessung vor und nach jedem Lauf mit eigener Freigabedatei, fail-closed, keine Läufe, deren Nachlesung nicht vor :50 abgeschlossen ist.
- **Aufgabe (Zeitplan):** Heute Zeitlimit PT4M, Lauf um :x2:30/:x7:30. Maßgeblich ist die Gesamtlaufzeit eines Laufs (Aufbau, Verarbeitung, Versand, Abbau), nicht nur die Verbindungsdauer. Bleibt sie unter PT4M minus Puffer (siehe 0: Selbstende nach 3 Min.), passt der heutige Zeitplan. Eine Gesamtlaufzeit darüber bräuchte ein größeres Zeitlimit und einen neu abgestimmten Takt mit IgnoreNew; das ist eine Systemänderung, nur mit Freigabe. Ohne sie würde ein solcher Lauf vom Zeitlimit beendet (Abbruch, Halt).
- **Raster:** unverändert. Die Zuteilung wie heute, nur öfter gelesen.

## 7. Offene Entscheidungen (Nesip/00)

- Gleichzeitige Verbindungen: Der Tarif erlaubt 250 (Kontoabfrage 05:31). Lokal gilt `MAX_PARALLEL = 1`, bis Nesip nach Abschnitt 8 entscheidet.
- Dauer je Verbindung: Eine Tarifgrenze ist nicht belegt. Lokal gilt höchstens 60 s, bis Nesip nach Abschnitt 8 entscheidet.
- Quelle für den Sitzungsbeginn (Voraussetzung für die Sitzungsliste; Feed-Sichtungszeit reicht nicht).
- Zeitplan der Aufgabe (Zeitlimit, Takt), erst nach der Entscheidung zu Abschnitt 8.
- Watchlist bei längeren Verbindungen: Zeitpunkt des rechtzeitigen Abrufs (Vorschlag ab 240 s) und wie oft er laufen darf (eigene App-Route `<ziel>/watchlist`, kein Euler-Kontingent; nur Last und Abrufgrenze der App).
- HOST-1619 bleibt davon unberührt: Geschenke bleiben `unknown`, bis eine Hostquelle belegt ist.

## 8. Entscheidungsvorlage für Nesip (Empfehlung Chat 02, nicht freigegeben)

Alle Stoppregeln und Grenzen aus den Abschnitten 0–7 gelten in jeder Stufe weiter und zusätzlich zu diesem Abschnitt. Eine Stufe über 1 setzt voraus, dass Nesip die betroffenen Grenzen aus Abschnitt 0 ausdrücklich ändert.

**Grundlage:** Business 50K (50.000 je Tag, 10.000 je Stunde, 500 je Minute, 250 WebSockets, Räume je Tag unbegrenzt; Belege siehe Ausgangslage). Gleichzeitig LIVE waren in der Stichprobe vom 23.12. (00:00–18:15, `C:\Projects\_zoe_klickquote\ergebnis_euler_abdeckung.txt` aus `kq_euler_abdeckung.py`) bei den DE-Räumen mit Raster-Prüfanforderung im Mittel 9, P95 18, höchstens 22; dabei gab es 499 neue Räume in 18,2 Std. (etwa 27 je Stunde). Alle DE-Räume im Feed: Mittel 163, höchstens 270. FR-Suche: Mittel 14, höchstens 37. **Unbelegt** ist, wie Euler eine WebSocket-Verbindung gegen die 50.000 zählt. Die Verbrauchszahlen unten rechnen deshalb mit der Annahme „1 Anfrage je Verbindungsaufbau“ und sind ausdrücklich eine Schätzung. Die Watchlist kommt von der eigenen App und zählt nicht bei Euler.

**Umfang, Tarif und eigene Grenzen getrennt (Ergänzung ENDSTAND-2335, nur vorhandene Daten):**

| Umfang | Messzeitpunkt und Quelle | gleichzeitig LIVE (Mittel / P95 / höchstens) | neue Räume im Fenster |
| --- | --- | --- | --- |
| DE, eigene Creator | 23.12. 20:58, Gesamtzahl im Kasten „Jetzt LIVE“; Anzeige 8/13, Lesung gestört (AN_CODEX_DIREKT_AURA_TEAM_ANTWORT_2312_1512.md Z. 566; vollständiger Team-Stand erst ab 21:07) | 13 als Momentaufnahme, keine Tagesspitze | unbelegt |
| DE, Räume mit Raster-Prüfanforderung (Export; eigene Creator in der Quelle nicht gekennzeichnet, Überschneidung mit der Zeile darüber unbekannt) | 23.12. 00:00–18:15, `C:\Projects\_zoe_klickquote\ergebnis_euler_abdeckung.txt` | 9,3 / 18 / 22 | 499 in 18,2 Std. |
| DE, alle Räume im Feed (obere Grenze; enthält die Export-Räume; ob alle eigenen Creator enthalten sind, ist unbelegt) | 23.12. 00:00–18:15, ebenda | 163,5 / 230 / 270 | 10.368 in 18,2 Std. |
| FR, eigene Creator | kein Messwert vorhanden | **unbelegt** | **unbelegt** |
| FR, Suche (eigene Creator in der Quelle nicht gekennzeichnet) | 23.12. 00:07–18:07, ebenda (Takt 15 Min.) | 13,6 / 27 / 37 | 670 in 18,0 Std. |

Hinweis: Ältere Belege nennen die Tarifgrenze für WebSockets noch „unbekannt“ (ergebnis_euler_abdeckung.txt Z. 35; AN_CODEX_DIREKT_AURA_TEAM_ANTWORT_2312_1512.md Z. 564). Sie sind vor der Berichtigung entstanden; maßgeblich ist die Kontoabfrage 05:31.

- **Grundlage der 250:** Kontoabfrage 23.12. 05:31, Feld `max_websockets` 250 (BEFUND_EULER_WS 6.1). Ob die 250 für den verwalteten WebSocket je Konto gleichzeitig gelten, steht so nur im Feld; einen Lasttest gibt es nicht.
- **Tagesabrufe und Stundenkontingent:** 50.000 je Tag, 10.000 je Stunde, 500 je Minute (rate_limits 05:29). Unter der unbelegten Annahme „1 Anfrage je Aufbau“ ergäbe die volle Erfassung aller DE-Feed-Räume und der FR-Suche im Fenster 10.368 + 670 = 11.038 Aufbauten in rund 18 Std., im Mittel etwa 610 je Stunde (6 % von 10.000) und 22 % von 50.000 im Fenster. Eine Hochrechnung auf 24 Std. ist nicht belegt.
- **Unsere eigenen lokalen Startgrenzen (Abschnitt 0, unverändert):** 1 Raum je Lauf, `MAX_PARALLEL` 1, 60 s je Versuch, 20 je Stunde und 500 je Tag als harte Grenze im Code, `KONTINGENT.json` höchstens 100 Räume je Tag, Selbstende nach 3 Min.
- **Tarif und Stufen auseinanderhalten:** Die 250 sind nur die Tarifkapazität. Die hier vorgeschlagenen Stufen nutzen davon höchstens 9 (Stufe 3, `MAX_PARALLEL` 9). Maßgeblich ist immer der lokale Wert der jeweiligen Stufe (1, 1, 3 oder 9), nie die 250.
- **Was Stufe 3 abdeckt:** Mit 9 Plätzen etwa das Mittel (9,3) der DE-Räume mit Prüfanforderung, nicht deren Spitze (22) und nicht zusätzlich die eigenen Creator. Rein rechnerisch würde der Tarif auch 22 + 13 = 35 tragen (illustrative Summe aus zwei verschiedenen Messzeitpunkten, Überschneidung unbekannt); das wäre aber eine eigene Stufe über 3, die hier nicht vorgeschlagen wird. In der gemessenen Spitze decken die 9 Plätze höchstens 9 von 22 gleichzeitig LIVE-Räumen dieser Teilgruppe ab, also höchstens 41 %, ohne die eigenen Creator. Eine Vollabdeckung lässt sich aus Stufe 3 nicht ableiten (MESSUNG-2349).
- **Alle Räume:** Für alle DE-Feed-Räume reichen 250 nicht, die Spitze lag allein bei 270; mit der FR-Suche (Spitze 37) erst recht nicht. Eine Vollabdeckung aller Räume ist damit nicht möglich und wird nicht empfohlen.
- **Empfohlene Rangfolge für die lokalen Plätze der jeweiligen Stufe** (Vorschlag, teils abweichend von heute): 1. eigene Creator DE und FR; 2. Räume mit offener Raster-Prüfanforderung DE; 3. Räume der FR-Suche mit offener Prüfung; 4. übrige Räume nach Zuschauern. Die Ordnung „DE vor FR“ bei den Prüfungen ist neu (die heutige Zuteilung ordnet nicht nach Markt, Abschnitt 1); ihre Umsetzung in `neu\euler_zuteilung.py` ist freigabepflichtig.

**Warum vorsichtig trotz großem Tarif (Einschätzung, keine belegte Ursache):** Die Gerätesperre vom 23.12. um 03:20 (DEVICE_BLOCKED) kam nach 13 Verbindungen in 37 Min., davon 4 in einer Minute, über den eigenen Verbindungsweg mit TikTokLive (04_Supporter\BEFUND_RAUMVERBINDUNG_SPERRE_2026-12-22.md Abschnitt 5; AN_CODEX_DIREKT_Supporter04_Sperrgrund_Euler_2026-12-23_0435.md). Der Tageszähler stand um 04:56 bei 19 Anfragen (BEFUND_EULER_WS 6.1). Das spricht dafür, dass nicht das Kontingent, sondern die Ablehnung durch TikTok das Risiko ist. Ob das beim verwalteten Euler-WebSocket genauso gilt, ist **unbelegt**.

| Stufe | Räume parallel | Dauer je Verbindung | Versuche je Std. / Tag | Raumminuten je Std. | Geschätzter Verbrauch | Voraussetzungen und Code-Änderungen |
| --- | --- | --- | --- | --- | --- | --- |
| 0 Verbrauchsprobe | 1 | 60 s | 1 / 4 | höchstens 1 | ≤ 4 je Tag (0,01 % von 50.000), 1 von 250 Verbindungen | keine Code-Änderung, nur KONTINGENT.json; **keine registrierte Aufgabe**: jeder Lauf wird einzeln von einem Menschen mit `--aktiv` gestartet, mit Lesung davor und danach (siehe „Verbrauch messen“); Voraussetzungen siehe unten |
| 1 Einzelbetrieb | 1 | 60 s | 10 / 100 (Takt 5 Min., ohne die Läufe in den letzten 10 Min. einer Stunde) | höchstens 10 | ≤ 100 je Tag (0,2 %), ≤ 10 je Std. (0,1 % von 10.000), 1 von 250 | Code-Änderung: automatische Verbrauchsmessung im Dienst (siehe „Verbrauch messen“), dann Aufgabe registrieren; Werte liegen unter den harten Grenzen 20/500 im Code und unter 100 Räumen je Tag aus 0 |
| 2 Länger, wenige | 3 | bis 10 Min. | 18 / 300 | höchstens 180 | ≤ 300 je Tag (0,6 %), ≤ 18 je Std. (0,18 %), 3 von 250 | Nesip ändert in 0: Räume je Lauf (`MAX_RAEUME`) und eine freigegebene Mehrraum-Schleife, `MAX_PARALLEL` 3, Dauer 10 Min. (`FRIST_S` im Dienst und die feste Obergrenze 5 ≤ frist_s ≤ 60 in `probe()`), Selbstende nach 3 Min. und Aufgaben-Zeitlimit PT4M, Tagesgrenze 100 → 300 Räume; dazu gebaut und geprüft: Abschnitte 2–4 und 2a (Lease, Versand nach Raumende, Watchlist-Erneuerung), Quelle für den Sitzungsbeginn |
| 3 Ziel DE | 9 | bis Raumende, höchstens 60 Min. | 30 / 600 | bis 540 | ≤ 600 je Tag (1,2 %), ≤ 30 je Std. (0,3 %), 9 von 250 (3,6 %) | wie Stufe 2, dazu `MAX_PARALLEL` 9, Dauer 60 Min., Tagesgrenze 600, harte Grenzen im Code über 20/500 (30 je Std.) |

Empfohlen ist höchstens ein Verbindungsaufbau je Minute (Abstand ≥ 60 s zwischen zwei Aufbauten), auch in Stufe 3; das ist strenger als heute. Die Zuteilung wählt heute über DE und FR (room_id über alle Märkte). Soll FR erst später dazukommen, wäre eine Beschränkung auf DE eine eigene, freigabepflichtige Änderung in `neu\euler_zuteilung.py`; ohne diese Änderung laufen beide Märkte in jeder Stufe gemeinsam.

**Kennzahl für spätere reguläre Läufe (MESSUNG-2349):** Abdeckung = belegte Raumminuten ÷ benötigte Raumminuten im selben Zeitfenster, getrennt in fünf Gruppen: DE eigene Creator; DE übrige Räume mit Raster-Prüfanforderung; DE alle übrigen Feed-Räume; FR eigene Creator; FR übrige Räume. Die beiden DE-Gruppen für übrige Räume werden immer getrennt ausgewiesen (Mittel 9,3 gegenüber 163,5 gleichzeitig LIVE, siehe Tabelle oben).
- **Belegte Raumminuten:** Die heutigen Rückgaben reichen dafür **nicht** (Befund RAUMZEIT-0005, am Code bestätigt 24.12.): `probe()` liefert nur Zustand, ob es einen Raumbeleg gab (ja/nein), Ereignisanzahl und Zähler (`tools\zoe_euler.py` Z. 813); `lauf()` liefert Zustand, Zahl der Räume, Halt, Versand und Health (`tools\euler_aufrufer.py` Z. 1194); `euler_dienst.py` gibt am Ende nur Zustand, Halt, den Versandbefund, die Abgleichzähler je Art und Status (EULERBELEG-1006) und den Hinweis auf unbestätigte events-Wiederholungen (EULERNULL-1035) aus. Verbindungsbeginn, Ende und der Zeitpunkt des ersten Raumbelegs fehlen; `eigen` steht nur in der Zuteilung (`euler_aufrufer.py` Z. 343). Health-Zeiten betreffen Meldung und Import und zählen nicht als Verbindungsdauer. Nötig ist eine eigene, freigabepflichtige Erfassung.
- **Anforderungen an diese Erfassung:** monotone Zeit (`time.monotonic`) vom ersten gültigen Raumbeleg bis zum Ende der Verbindung, getrennt vom Importerfolg; Markt und Gruppe nur, wenn die Zuordnung belegt ist (sonst „unbelegt“); im Protokoll nur Dauer, Markt, Gruppe und Zustand, keine Rohdaten, keine room_id, Handles oder anderen IDs. Bau mit Tests, Codex, Prüfern und Freigabe.
- **Benötigte Raumminuten:** LIVE-Zeit der jeweiligen Gruppe im Fenster, wie in `kq_euler_abdeckung.py` als Band (untere und obere Grenze) aus den Feed-Sichtungen.
- **Eigene Creator:** Auf der belegten Seite kommt die Zuordnung aus `eigen` in der Zuteilung. `eigen=True` heißt „Handle in `team_handles` des Rasters“; `eigen=False` belegt nur „nicht in `team_handles`“, nicht „fremder Creator“, denn der Raster übernimmt auch unvollständige Teamlisten. Bei unvollständigem Team-Stand gilt die Zuordnung zu „übrige“ deshalb als **unbelegt**. Auf der benötigten Seite kennzeichnen Feed und Abdeckungsquelle eigene Creator nicht; die Trennung eigene/übrige ist dort **unbelegt** und wird so ausgewiesen; zuordnen lassen sie sich nur über den Team-Stand „Jetzt LIVE“, dessen Lesungen gestört sein können.
- **Gruppenstatus und Auswahlgrund sind zwei Dinge (SICHTUNG-0020, nicht gebaut):**
  - *Gruppenstatus* „mit offener Prüfanforderung“: Dafür genügt der belegte Prüfstatus des Raums beim Zuteilen. `pending_checks` aus `raster_haken.diff` liefert ihn als Menge (market, room_id). Heute wird er aber nicht mit der Zuteilung aufgezeichnet; ohne diese Aufzeichnung bleibt die Gruppe auf der belegten Seite **unbelegt**. Die Aufzeichnung gehört zur freigabepflichtigen Erfassung oben.
  - *Auswahlgrund* (warum `select_candidates` den Raum gewählt hat: eigener Creator, offene Prüfung, Zuschauer): `pending_checks` belegt ihn nicht. Den tatsächlichen Zweig müsste `select_candidates` selbst melden; das ist eine Änderung am Raster und freigabepflichtig. Für die Kennzahl ist der Auswahlgrund nicht nötig.
  - „DE alle Feed-Räume“ auf der belegten Seite: jeder zugeteilte DE-Raum, der nicht als eigen belegt ist; bei unvollständigem Team-Stand **unbelegt** (siehe oben).
- Die Kennzahl wird nur aus regulären Läufen berechnet, nie aus erzwungenen Raumversuchen, und nicht aus Stufe 0.

**Voraussetzungen für Stufe 0:**
- Nesips direktes Ja zur Aktivierung laut EINSTIEG.
- Verbindungsweg nach der Gerätesperre: Laut BEFUND_EULER_WS 6.5 entscheidet Nesip den verwalteten Euler-WebSocket bewusst und schriftlich. ENTSCHEIDUNGEN_NESIP.md, 23.12. ca. 06:45, hält fest: „Wenn ich das mit Euler sage ist das so teste selber“; die Startsperre des alten Lesers gilt nicht für Euler. Ob das für den Dauerbetrieb reicht, bestätigt Nesip mit dem Ja ausdrücklich.
- Nesips Freigabe der Verbrauchsmessung unten (Methode und die einzelnen Lesungen).
- Die technische Nutzbarkeit im Betrieb ist **unbelegt**. Belegt ist nur ein Einzeltest am 23.12. 06:57 (ein eigener DE-Raum, 46,4 s, „verbunden“). Die Buchung allein ist laut Sichtnachweis 05:33 kein End-to-End-Nachweis.

**Stufenweiser Beginn:**
1. Stufe 0 erst nach den Voraussetzungen oben, nur als Einzelläufe von Hand ohne registrierte Aufgabe. **Zweck ist allein die Verbrauchsprobe** (Verbrauch je Verbindung nach „Verbrauch messen“). Was dabei an Import, Health und Rückfall der App zu sehen ist, ist nur eine Nebenbeobachtung und keine Abnahme (MESSUNG-2349). Die Abbruchkriterien unten gelten in Stufe 0 vollständig, auch die zum Import (echter Abgleichfehler).
2. Weiter nur mit Nesips Freigabe der nächsten Stufe und wenn die laufende Stufe ohne jeden Abbruchgrund lief:
   - von 0 nach 1: mindestens 4 Verbindungen (bei 4 je Tag also mindestens 1 Tag);
   - von 1 nach 2: mindestens 24 Std. und mindestens 50 Verbindungen;
   - von 2 nach 3: mindestens 48 Std. und mindestens 50 Verbindungen.
3. Zurückstufen geht immer, ohne Freigabe.
4. Vor Stufe 2 müssen die Änderungen aus der Tabelle mit Tests, Codex und Prüfern fertig sein.

**Verbrauch messen (Vorschlag zur Entscheidung; ohne Nesips Freigabe dieser Methode KEIN Betrieb, auch nicht Stufe 0):** Den Verbrauch zeigt nur rate_limits bzw. limits() bei Euler. Jede Lesung ist selbst ein Euler-Aufruf mit dem Schlüssel und braucht eine Freigabe; ein 401/403/429 dabei ist ein Risiko-Signal nach 5 (Halt und Sendesperre).
- **Messgröße:** Laut BEFUND_EULER_WS 6.1 zeigt rate_limits den freien Rest. Der Verbrauch ist die Differenz der freien Werte. Maßgeblich ist der Tageszähler; ob Euler den Stundenzähler fest je Uhrstunde oder gleitend führt, ist **unbelegt**, er wird nur ergänzend gelesen. Nur diese Felder ausgeben.
- **Messfenster:** je eine Lesung unmittelbar vor und unmittelbar nach einem Lauf, nicht in den letzten 10 Min. vor einer vollen Stunde. Im Messfenster keine anderen Euler-Aufrufe desselben Kontos (z. B. Kataloge von 04); sonst zählen sie mit (fail-closed). Wann Euler den Tageszähler zurücksetzt, ist **unbelegt**; die Lesung gilt als unvergleichbar, wenn der freie Rest nachher größer ist als vorher.
- **Schwelle:** Es gilt die niedrigere von zwei Grenzen: höchstens 50 Anfragen je Verbindung und höchstens das Doppelte der Tagesschätzung der Stufe (Stufe 0: 8, Stufe 1: 200). Darüber: Abbruch nach der Liste unten. Die 50 je Verbindung sind die äußere Grenze für den Fall, dass eine Verbindung viele Anfragen kostet; die Tagesgrenze greift bei vielen Verbindungen früher.
- **Stufe 0:** Ein Mensch liest vor und nach jedem einzelnen Lauf (höchstens 4 je Tag, also höchstens 8 Lesungen) und startet den nächsten Lauf nur bei einer gültigen Messung unter der Schwelle. Bei einem 401/403/429 in einer Lesung von Hand greift kein `sender.risiko`: Der Mensch legt sofort die Sendesperre `sende_gesperrt.txt` und die eigene GESPERRT.txt im Euler-Kontrollordner an; kein weiterer Lauf.
- **Ab Stufe 1 (Code-Änderung, vor der Aufgabe):** Der Dienst liest rate_limits selbst vor und nach jedem Lauf, nur mit eigener Freigabedatei. Jeder Fehler, jede fehlende oder unvergleichbare Lesung und jede Überschreitung legt fail-closed eine Sperre an (zurück auf AUS). Ein Lauf findet nur statt, wenn er einschließlich Nachlesung (Gesamtlaufzeit bis 3 Min.) vor :50 abgeschlossen ist; sonst entfällt dieser Termin. Die 10 Läufe je Stunde sind damit ein Höchstwert. Diese Änderung braucht Tests, Codex, Prüfer und Freigabe.
- **Fehlt eine Lesung oder ist sie unvergleichbar:** kein weiterer Lauf in dieser Stufe, zurück auf AUS, bis ein Mensch entscheidet.
- Unabhängig davon: Jedes 429 ist ein Risiko-Signal nach 5; die Zahl gleichzeitiger Verbindungen begrenzt lokal `MAX_PARALLEL` der Stufe (höchstens 9), die Zahl der Versuche die harten Grenzen im Code (20 je Stunde, 500 je Tag).

**Abbruchkriterien (sofort Ende, Halt, zurück auf AUS; ein Mensch entscheidet über den Neustart):**
- jedes Risiko-Signal nach 5 (401/403/429, Captcha, Verifikation, Logout, ungültiger Schlüssel), DEVICE_BLOCKED oder eine andere Ablehnung durch TikTok bzw. Euler;
- ein Halt aus dem Versuchsbuch oder eine eigene GESPERRT.txt;
- jedes Ende ohne Raumbeleg hält wie in 3 sofort (nur die dort genannten lokalen Ausnahmen gelten); zwei solche Enden in Folge, auch nach einer menschlichen Freigabe dazwischen, führen zusätzlich zurück auf AUS; ebenso ein Abriss ohne Schließcode;
- echter Abgleichfehler im Import bei zwei Läufen in Folge (Ablehnung, Teilimport, `*_rejected`, Zähler ungleich) oder eine unvollständige Watchlist ohne Erklärung; ein „kein_import“ ohne Fehler (nichts zu importieren, z. B. ein ruhiger Raum) zählt nicht;
- Verbrauch über der Schwelle aus „Verbrauch messen“, eine fehlende oder unvergleichbare Lesung;
- jeder fremde Raum, falsche Markt oder ein Ereignis, das keiner zugeteilten room_id gehört.
