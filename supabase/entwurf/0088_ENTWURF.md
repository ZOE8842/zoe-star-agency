# 0088 ENTWURF v6.7 · „Bestätigen“ als gebundener Klick-Auftrag (einheitlicher Weg)

**v6.7 (Codex P3, Prüfer A P3 zu 4333a0d):**
- **Nachholweg:** Das Sichtungsalter (unter 6 Minuten) wird gegen die Uhrzeit geprüft. So altert die Sichtung auch während einer Sperrwartezeit.
- **Doku:** Im Ablauf steht jetzt die 21-Minuten-Grenze für tote fremde Anforderungen.
- **Eigene Anforderung mit verbrauchter Wiederholung (Prüfer B P3-1):** Bis 21 Minuten hängt sich der Klick an, wie finish sie behandelt, denn die Antwort kann noch per Sync kommen. Der Raster erneuert sie ohnehin nie mehr. Danach kommt `pruefung_gesperrt`.
- **Neue Antwort aus der Sperrwartezeit beim Klick (Prüfer B P3-2):** Der Klick hängt sich an, statt `gerade_geprueft` mit rund 10 Minuten Wartezeit zu melden. finish prüft die Antwort in der nächsten Transaktion.
- Bleibender Altbefund (Prüfer A P3-3 zu 53a3179, kein Umbau): finish liest die Raumzeile vor der Marktsperre. Wechselt der Status in der Sperrwartezeit auf beendet, kann der Nachholweg noch einmal anfordern. Das kostet höchstens einen Budgetversuch, der nächste Abruf beendet den Auftrag. Für die Reservierung besteht kein Risiko.
- Prüfstand v6.7 (53a3179/de6db66): Codex PASS (ohne Befund), Prüfer A PASS (3 × P3: Doku, Test Folge-finish, Altbefund), Prüfer B PASS (ohne Befund, Fuzz 1500 Fälle, 38 % mit Sperrwartezeit). Doku und Test nachgezogen, SQL unverändert.
- Prüfstand v6.6 (4333a0d/96f0a66): Codex FAIL (nur 2 × P3), Prüfer A PASS (2 × P3), Prüfer B PASS (3 × P3, Fuzz 1560 Fälle, 39 % mit Sperrwartezeit).

**v6.6 (Codex P2/P3, Prüfer A P2/P3 zu 9685996):**
- **Antwort aus der Sperrwartezeit:** Ein Befund, der nach Transaktionsbeginn, aber vor der Uhrzeit eintrifft, gilt für die Schutzregel und für die Prüfung auf tote Anforderungen als Antwort. Die Anforderung wird dann weder erneuert noch als tot beendet. Die Belegprüfung für die Reservierung bleibt bei der strengeren Grenze `now()` wie `live_decide`.
- **Nachholweg:** Er fordert nicht an, wenn die Sichtung in der Zukunft liegt oder genau 6 Minuten alt ist (Raster: Alter unter 360000 ms). Der Wartegrund heißt jetzt `wartet_sichtung_fuer_anforderung`, weil noch nicht geprüft wurde.
- **Sichtung aus der Zukunft (Oberchat SICHTUNG-1549):** Weder der Nachholweg noch die Schutzregel werten eine Sichtung nach der Uhrzeit (die Import-API toleriert bis zu 2 Minuten). Klick und Belegprüfung lehnten sie schon vorher ab.
- **Tote Anforderung erst nach 21 Minuten (Prüfer B P2-2):** Der Prüfdienst holt eine Anforderung bis 15 Minuten nach ihrem Setzen, die Antwort kann bis zu 5 Minuten später per Sync eintreffen, mit einer Prüfzeit vor der 15-Minuten-Grenze. Deshalb gilt eine fremde unbeantwortete Anforderung (Klick: `pruefung_nicht_moeglich`) und eine angehängte tote Anforderung (finish) erst nach 21 Minuten als tot (`live_take_tot_ab`: 15 + 5 + 1 Minute Kulanz). Vorher wartet der Auftrag.
- **Doku zur toten Anforderung:** „Niemand darf erneuern“ heißt genauer: weder der Raster noch dieser Klick. Das klassische Bestätigen (`live_request_check`) kann eine fremde Anforderung nach 5 Minuten neu setzen. Dann gilt beim nächsten finish die neue Anforderung, mit Grund `anforderung_erneuert` (fail-closed).
- Prüfstand v6.5 (9685996): Codex FAIL (P2, P3), Prüfer A FAIL (3 × P2 mit gleicher Ursache, P3), Prüfer B FAIL (P2-1 gleiche Ursache, P2-2 tote Anforderung zu früh, P3). Behoben in v6.6.

**v6.5 (Codex P2/P3, Prüfer B P2-1/P3, Prüfer A P3 zu 200cd31):**
- **Tote Anforderung:** Ein angehängter Auftrag endet mit `pruefung_nicht_moeglich`, sobald seine unbeantwortete Anforderung älter als 15 Minuten ist (seit v6.6: 21 Minuten) und niemand sie erneuern darf. Das gilt für eine fremde Anforderung unter 60 Minuten und für eine eigene mit verbrauchter Wiederholung. Bisher wartete der Auftrag bis zur Frist. Eine eigene Anforderung ohne verbrauchte Wiederholung darf der Raster einmal erneuern, deshalb wartet der Auftrag dort weiter.
- **Zählung:** Fremde Anforderungen werden ohne Obergrenze gezählt, auch solche aus der Sperrwartezeit. Das ist konservativ.
- **Zukunftsbefund:** Er wird gegen die Uhrzeit geprüft. Ein Befund aus der Sperrwartezeit gilt damit nicht mehr als Zukunftsbefund.
- **Nachholweg:** Er fordert nur bei LIVE und einer Sichtung von höchstens 6 Minuten an (Raster `BOARD_ROOM_TTL_MS`).
- **Wartezeit:** `retry_in_s` wird gegen `now()` gerechnet und beträgt mindestens 1 Sekunde.
- **Doku:** Im Ablauf ist klargestellt, dass beim Anhängen an eine geschützte unbeantwortete Anforderung ein Auftrag entsteht.

**v6.4 (Codex P2/P3, Prüfer B P3-1, Prüfer A P3 zu 4f8fde1):**
- Hängt sich ein wartender Auftrag in finish an eine geänderte Anforderung, beachtet er die Schutzregel. Bei einer toten fremden Anforderung oder einem Zukunftsbefund endet er mit Grund.
- Ein Zukunftsbefund wird auch ohne Anforderung erkannt.
- Schutzregel und Budgetzählung laufen gegen `now()` wie `live_check_attempt`. Eine Sperrwartezeit verschiebt damit keine Fenster mehr.
- Für das Blockfenster gibt es einen Grenztest.
- Bleibende, sehr kleine Eigenschaft der eingespielten `live_check_attempt`: Ein Versuch fällt um die Sperrwartezeit früher aus dem Stundenfenster, das sind Millisekunden.
- Prüfstand v6.3 (4f8fde1): Prüfer A PASS, Prüfer B PASS (Fuzz ohne Gegenbeispiel), Codex FAIL mit P2/P3. Behoben in v6.4.

**v6.3 (Prüfer B P1/P2/P3, Prüfer A P3, Codex P2/P3 zu 78d26f9):**
- **Gültige Belege bleiben:** Ist eine Anforderung beantwortet und reichen die Belege nach `live_decide`, hängt sich der Klick immer an. finish reserviert dann damit. Ein gültiger Beleg wird nie mehr durch eine Erneuerung zerstört.
- **Beantwortet, Belege reichen nicht:** Erneuert wird erst, wenn die Antwort älter als 10 Minuten ist (`ERNEUERN_AB_MS`) und danach eine neue Sichtung kam, so wie beim Raster-`zyklus`. Sonst kommt `gerade_geprueft` mit der Wartezeit.
- **Tote fremde Anforderung:** Eine fremde, unbeantwortete Anforderung über 15 Minuten holt der Prüfdienst nicht mehr (`PENDING_WINDOW_MS`). Der Klick hängt sich dann nicht an, sondern lehnt mit `pruefung_nicht_moeglich` und der Wartezeit bis 60 Minuten ab.
- **Befund in der Zukunft:** Der Klick lehnt mit `befund_zukunft` ab und fordert nichts an.
- **Blockfenster:** Die Grenze zählt mit `>=`, wie im Raster.
- **Zeitpunkt:** Die Zeit wird erst nach dem Lesen unter der Sperre genommen.
- **Weitere Budgetlücke, benannt:** `live_request_check` erneuert eine fremde Anforderung nach 5 Minuten. Die ältere fällt dann aus der Raumzählung. Das ist im Raster genauso und wird durch 0088 nicht verschärft.
- **Zeitbasis-Tests:** Sichtung und Befund haben jetzt je einen eigenen Test, Mutationen werden erkannt. Die Obergrenze der Anforderung ist für sich allein nicht beobachtbar, ihre Mutation ist gleichwertig.

**v6.2:** Codex und die Prüfer A und B haben 4bb6e13 jeweils mit FAIL bewertet. Die Befunde sind behoben:
- **Zeitbasis:** Obergrenzen werden wie in `live_decide` gegen `now()` geprüft, Frische gegen `clock_timestamp()`. finish ist damit in beide Richtungen mindestens so streng.
- **Schutzregel wie im Raster** (`live_take_halten`): Eine Anforderung wird nie erneuert, wenn sie frisch ist (höchstens 5 Minuten), eine eigene unbeantwortete höchstens 15 Minuten alt ist oder eine fremde, nicht protokollierte höchstens 60 Minuten alt ist. Stattdessen hängt sich der Auftrag an. Ist sie schon beantwortet und reichen die Belege nicht, kommt `gerade_geprueft` mit der Wartezeit bis zum Ende des Schutzes.
- **Anhängen:** Ein wartender Auftrag hängt sich an jede Anforderung, die von der beim Klick gesehenen (`click_req_at`) abweicht, auch wenn ihr Zeitstempel vor clicked_at liegt.
- **Blockbudget:** Fremde Anforderungen aus dem 9-Minuten-Fenster werden abgezogen.
- **Frist:** Sie wird nach der Sperrwartezeit und unmittelbar vor der Reservierung erneut geprüft.
- **Kleinere Punkte:**
  - Eine Anforderungszeit in der Zukunft wird einheitlich abgelehnt.
  - Ein Befund ohne Raum ergibt `beleg_ungueltig` statt `anderer_raum`.
  - Ein wiederverwendeter Klick nennt den Budget-Wartezustand.
- **Bekannt und benannt:**
  - Je Auftrag gibt es höchstens eine Anforderung. Ein Admin kann nach einem Abbruch erneut klicken, begrenzt durch das Budget und die Schutzregeln.
  - Nach mehr als 2 Tagen ohne Versuch sperrt die Übergangsstunde Klicks (fail-closed).

Stand 23.12.2026, 00 (Aura). Nur ein Entwurf. Nichts wird eingespielt ohne Codex-PASS und Nesips direktes „Ja“.

## Warum v6

Ein Codex-Review hat v5 (cd94d66) mit der in Produktion **eingespielten** `live_decide` verglichen (md5 63aee93e…, weicht von 0068 ab). Ergebnis FAIL: An drei Stellen war der Klick-Weg lockerer:
- Prüfanforderung ignoriert
- Befund vor Sitzungsbeginn akzeptiert
- neuerer positiver Befund für einen anderen Raum übergangen

Außerdem lagen die Belege in einer eigenen Tabelle, die `live_decide` nicht sieht. Der Abholweg umging das Prüfbudget.

Entscheidung Oberchat: **einheitlicher Weg**.
- `live_take_open`, `live_take_report` und `live_take_results` entfallen.
- Belegquelle ist allein `live_eligibility_checks`.
- Der Prüfdienst bleibt wie heute: Er arbeitet über `check_requested_at` und schreibt `live_eligibility_checks`.

## Grundsatz

`live_take_*` reserviert in keinem Fall, in dem die eingespielte `live_decide('green')` bei denselben Daten ablehnt. Der DB-Test prüft das Fall für Fall gegen die Originalfunktion (Fixture `tests/fixtures/0088_eingespielt_2026-12-23.sql`, nur Code). `live_decide`, `live_request_check`, `live_check_attempt`, `live_eligibility_checks` und `live_rooms` bleiben unverändert.

## Ablauf

1. **Klick** `live_take_click(creator, markt, raum, sitzung_ms, version)`:
   - Bindung wie bisher: Nutzer, Creator, Markt, Raum, Sitzung, Version.
   - LIVE beim Klick höchstens `live_take_klick_frist()` alt, Standard 3 Minuten.
   - Nur der neueste Raum des Creators ist klickbar.
   - Die Frist beträgt 15 Minuten ab Klick. Ein Doppel-Tab bekommt denselben Auftrag, ohne neue Frist und ohne neue Anforderung.
   - Die Anforderung wird unter Creator-, Markt- und Zeilensperre bestimmt (Stand v6.4). Die Reihenfolge der Prüfungen:
     - **Zukunft:** Liegt die Anforderung in der Zukunft, kommt `anforderung_zukunft`. Liegt ein Befund in der Zukunft, kommt `befund_zukunft`, auch wenn es noch gar keine Anforderung gibt. In beiden Fällen entsteht kein Auftrag.
     - **Gültige Belege:** Ist die Anforderung beantwortet und reichen die Belege nach `live_decide`, hängt sich der Klick an. finish reserviert damit. Ein gültiger Beleg wird nie durch eine Erneuerung zerstört.
     - **Schutzregel wie im Raster** (`live_take_halten`, gegen `now()` wie `live_check_attempt`). Eine Anforderung wird nicht erneuert, wenn einer dieser Fälle vorliegt:
       - frisch, höchstens 5 Minuten alt (wie `live_request_check`)
       - eigene (protokollierte) Anforderung, unbeantwortet und höchstens 15 Minuten alt; mit verbrauchter Wiederholung (`retry_used`) höchstens 21 Minuten (`live_take_tot_ab`, Stand v6.7)
       - beantwortet, die Antwort ist höchstens 10 Minuten alt oder seither gab es keine neue Sichtung (Raster-`zyklus`)
       - fremd (nicht protokolliert) und höchstens 60 Minuten alt

       Ist sie unbeantwortet (und noch beim Prüfdienst), hängt sich der Klick an. **Dabei entsteht ein Auftrag.** Ist sie beantwortet und reichen die Belege nicht, kommt sofort `gerade_geprueft` mit `retry_in_s` bis zum Ende des Schutzes. Ausnahme (Stand v6.7): Liegt eine neue Antwort aus der Sperrwartezeit vor (nach Transaktionsbeginn, bis zur Uhrzeit), hängt sich der Klick an, und finish prüft sie in der nächsten Transaktion. Positiv wird reserviert, negativ endet der Auftrag mit `nicht_einladbar`. Ist sie fremd, unbeantwortet und älter als 21 Minuten (`live_take_tot_ab`: 15 Minuten Prüfdienst, 5 Minuten Sync, 1 Minute Kulanz, Stand v6.6), kommt keine Antwort mehr. Dann kommt `pruefung_nicht_moeglich` mit `retry_in_s` bis 60 Minuten. Zwischen 15 und 21 Minuten hängt sich der Klick an. In diesen beiden Ablehnungsfällen entsteht kein Auftrag.
     - **Sonst** wird über `live_check_attempt` budgetiert angefordert. Die Art ist `neu`, wenn es keine Anforderung gibt, `zyklus`, wenn die Anforderung beantwortet ist, und `unbeantwortet` sonst. Bei `unbeantwortet` greift `retry_used` der Datenbank, also einmal je Raum.
     - Raumzeile oder creator_id fehlt: `room_unknown`, kein Auftrag.
   - Ablehnungen von `live_check_attempt` außer Budget gelten auch für den Klick, mit eigenem Text:
     - `retry_used` → `pruefung_gesperrt`
     - `stale` → `anforderung_geaendert`
     - `bad_request`
   - **„Beantwortet“** ist so definiert wie im Raster (`lib/live/selection.ts` anforderbar): Ein Befund des Creators im Markt für denselben Raum oder ohne Raum hat checked_at ≥ Anforderung, gleich mit welchem Ergebnis.
2. **Budget:**
   - Die Grenzen 180 pro Stunde und 30 pro Block stehen fest in der Datenbank (`live_take_stunden_budget`, `live_take_block_budget`). Ein Test prüft die Gleichheit mit `CHECK_HOUR_CAP` und `CHECK_BLOCK`.
   - Die Werte kommen nie aus dem Browser. Klicks bekommen keinen reservierten Anteil.
   - „Fremde“ Anforderungen der letzten Stunde, die nicht im Protokoll stehen (zum Beispiel klassisches Bestätigen), werden abgezogen, wie im Raster.
   - Ist das Protokoll jünger als eine Stunde (Raster: vollStunde), gilt das fail-closed als Budget ausgeschöpft.
   - Bei `budget`, `block` oder Übergang wartet der Auftrag. finish versucht es höchstens alle 30 Sekunden je Auftrag erneut. Nach 15 Minuten endet der Auftrag mit `kein_pruefbudget`.
   - **B1-RASTER-1301 (Codex):** Fordert inzwischen jemand anderes denselben Raum an (Raster über `live_check_attempt` oder klassisch über `live_request_check`), hängt sich der wartende Auftrag vor jedem eigenen Versuch an diese Anforderung, wie in Fall b. finish fordert dann nicht selbst an und überschreibt `check_requested_at` nie. Geprüft wird unter Marktsperre (der Raster wartet) und Zeilensperre (`live_request_check` wartet). Liegt die Anforderung in der Zukunft, wird abgelehnt (`anforderung_zukunft`), ohne zu überschreiben. Frist und Belegregeln bleiben unverändert.
   - Abgelehnte Versuche schreiben kein Protokoll und verbrauchen kein Budget, weil `live_check_attempt` vor dem INSERT zurückkehrt. Pro Aufruf bleiben das Aufräumen alter Zeilen und eine kurze Marktsperre.
   - **Lücke (nicht exakt):** Gezählt wird unter der Marktsperre von `live_check_attempt`. `live_request_check` nimmt diese Sperre aber nicht. Setzt es genau dazwischen eine Anforderung, wird sie erst beim nächsten Aufruf abgezogen. Das Budget kann deshalb höchstens um die Zahl der in diesem Moment gleichzeitig laufenden `live_request_check`-Aufrufe überschritten werden. Der Raster hat dieselbe Lücke schon heute. Der Paralleltest 7b zeigt, dass `live_request_check` die Marktsperre nicht abwartet.
3. **Abschluss** `live_take_finish(order_id)`, nur durch Browser-Polling:
   - Reserviert wird genau dann, wenn die Belege die Regeln von `live_decide('green')` gegen das **aktuelle** `check_requested_at` erfüllen:
     - Die Anforderung ist vorhanden und liegt nicht in der Zukunft.
     - Sichtung LIVE, status_at ≥ Anforderung, höchstens 3 Minuten alt.
     - Der neueste Befund des Creators im Markt ist eligible, gleicher Raum, checked_at ≥ Anforderung und ≥ Sitzungsbeginn, höchstens 3 Minuten alt.
     - Kein Widerspruch bei gleichem checked_at.
   - Dazu bleiben alle Stopps aus v5:
     - Ende des Raums
     - Sitzungswechsel
     - anderer Raum
     - Teamwechsel
     - Ausblendung
     - Fremdreservierung oder Versionswechsel
     - Negativbefund nach dem Klick
   - Beantwortet und nicht einladbar, unknown oder error: sofort Ende mit `nicht_einladbar`. Eine zweite Prüfung gibt es nicht.
   - Einladbar, aber der Beleg reicht nicht, zum Beispiel weil die Sichtung nach der Anforderung fehlt: warten (`wartet_sichtung_fehlt`), bis der Befund älter als 3 Minuten ist. Dann Ende mit `sichtung_fehlt`, `anderer_raum` oder `beleg_ungueltig`.
   - Erneuert jemand von außen die Anforderung, sind ältere Belege ungültig (`anforderung_erneuert`). Die Auftragsfrist verlängert sich dadurch nie, das Ende heißt dann `anforderung_erneuert`.
4. **Seite geschlossen:** finish ruft nur der Browser auf.
   - Niemand reserviert, die Anforderung beantwortet der Prüfdienst trotzdem.
   - Der Auftrag läuft nach 15 Minuten ab. Beim nächsten Klick oder Abruf wird er als `abgelaufen` geschlossen. Er blockiert nichts, auch ohne Raster-Lauf.
   - Hinweistext in der App: „Seite bitte offen lassen, bis das Ergebnis da ist. Wird sie geschlossen, endet der Auftrag ohne Reservierung.“
5. **Abbrechen** `live_take_cancel(order_id)`.

**Sperrreihenfolge:** Creator (`live_lock_creator`) → Auftrag → Markt (wie `live_check_attempt`) → Raumzeile.
- `live_decide`: Creator → Entscheidung.
- Raster/`live_check_attempt`: Markt → Raumzeile.
- `live_request_check`: nur Raumzeile.
- `live_ingest`: Creator → Raumzeile.

Eine Gegenreihenfolge kommt nicht vor. Jeder RPC-Aufruf ist eine eigene Transaktion, die Marktsperre fällt am Ende des Aufrufs.

**Rechte:**
- Tabelle: `revoke all` für public, anon, authenticated und service_role, danach nur `select` für service_role. Die Sequenz ist gesperrt.
- Hilfsfunktionen: für niemanden außer den Eigentümer.
- `live_take_click`, `live_take_finish` und `live_take_cancel`: nur authenticated, dort mit Admin-Prüfung.

**Rückweg:** Zuerst die App zurückrollen, dann `0088_rueckweg_ENTWURF.sql`.
- Das Skript entfernt nur die neuen Objekte und ist idempotent. v5-Altobjekte werden mit entfernt, falls vorhanden.
- Reservierungen, Anforderungen und Protokollzeilen bleiben als normale Datensätze stehen.

## Offene Punkte

- **Durchkommen:** Wie viele Klicks auf diesem Weg durchkommen (3 bzw. 15 Minuten Sichtungsfrist beim Klick, Ausschöpfung des Budgets im Tagesverlauf), rechnet 02 nur lesend nach. Erst danach folgt das weitere Review (Vorgabe Oberchat).
- **Offene Lücke (Prüfer-P2, unverändert):** `live_decide('green')` und `live_request_check` bleiben für authenticated aufrufbar. Das ist der klassische Weg.
- **Raumende:** Ein Raumende ist weiter nicht erkennbar, nur der gesperrte Raumleser setzt „ended“. Das Ende wird über die 3-Minuten-Regeln abgefangen, wie bei `live_decide`.
- **in_master:** Neue Kandidaten und Backstage-Vorschläge bleiben gesperrt (not_candidate).
- **Sichtungsfrist beim Klick:** Bleibt im Standard bei 3 Minuten. Eine Lockerung auf 15 Minuten entscheidet Nesip. Die Belege beim Abschluss bleiben immer bei 3 Minuten.

## Tests

**DB-Test** `tests/b1-klick-0088-db.test.mjs` (PGlite): 64 von 64 bestanden (Stand v6.7 mit Nachtrag: Folge-finish nach Fall c. Vorher 63 von 63, vier neue Fälle, alle gegen v6.6 rot, darunter Codex NACHWEIS-1635 (359,90 s, 250 ms). v6.6: 59 von 59, zehn neue Fälle, neun davon zuerst rot, dazu ein Gegenfall: eigene Anforderung mit freier Wiederholung wartet. v6.5: 49 von 49, v6.4: 44 von 44, v6.3: 39 von 39. Mutationen v6.3 bei Zeitbasis Sichtung und Befund, P1 beide Teile, P2 und P3 Zukunftsbefund fallen alle auf. Davor v6.2: 33 von 33, darunter 11 neue Fälle zu den v6.2-Befunden, 8 davon zuerst rot). Mutationsproben v6.2: Befund vor der Anforderung, nur Zielraum, Widerspruch, Zeitbasis, fremde Anforderung überschreiben und Block ohne fremde fallen alle auf. „Anhängen nach clicked_at“ fängt zusätzlich die Schutzregel ab (doppelte Absicherung, Verhalten bleibt richtig). Stand v6.1: 22 von 22. Dazu gehören fünf Fälle zu B1-RASTER-1301: Raster beantwortet positiv (Codex-Test), Raster unbeantwortet, Raster negativ/unknown/error, Anforderung über `live_request_check`, Zukunftszeit. Vier davon liefen vor dem Fix rot.
- Grundlage sind die Originalfunktionen aus Produktion, die Tabellen mit den Constraints aus Produktion und die Rechte wie in Produktion.
- Gegen v5 (cd94d66) laufen 15 von 17 rot.
- Abgedeckt sind:
  - Rechte
  - Entfall der v5-Objekte
  - Budgetwerte gleich `selection.ts`
  - Fälle a, b, c und d, jeweils mit Grund
  - 5-Minuten-Grenze, auch für `live_request_check` selbst
  - Budget ausgeschöpft: nichts wird erzwungen, kein Protokoll, Abstand 30 Sekunden, Ende `kein_pruefbudget`
  - fremde Anforderungen, Übergang
  - Grundsatz-Fälle gegen die Originalfunktion `live_decide`: vor Sitzungsbeginn, anderer Raum, erneuert, Sichtung vor der Anforderung, Widerspruch, Befund alt. Je Fall ist der erwartete Grund festgeschrieben.
  - Bedingungen 4, 5 und 6
  - Ablauf ohne Raster
  - Doppelklick und zweiter Admin
  - Rückweg: Originalfunktionen bytegleich, idempotent
- Mutationsproben, nur lokal: Werden die Sitzungsprüfung, die Sichtung nach der Anforderung oder die Budgetsperre im Klick entfernt, schlagen Tests fehl.

**Paralleltest** `0088_paralleltest.mjs`: 15 von 15 bestanden (v6.2, Fall 11: Frist läuft während der Sperrwartezeit ab, kein Reservieren).
- Echte Sitzungen gegen eine lokale Wegwerf-Postgres (embedded-postgres 17.12.0-beta.19, nur 127.0.0.1:55432, Ordner `C:\Projects\_pgtest`).
- Codex hat das Skript vor dem Einsatz freigegeben. Es löscht nichts. Der Datenordner wurde nach dem Lauf von Hand gelöscht, nachdem `tasklist` keinen Postgres-Prozess mehr zeigte.
- Geprüft sind:
  - Doppelklick
  - Klick gegen Abschluss
  - Abbruch gegen Abschluss
  - zwei Nutzer
  - kein Deadlock bei zwei Creatorn
  - Klick gegen Raster mit gehaltener Marktsperre: Der 180. Platz wird belegt, nie mehr.
  - Budget voll
  - Klick gegen `live_request_check` auf denselben Raum: anhängen, keine zweite Anforderung
  - Lücke 7b: `live_request_check` wartet nicht auf die Marktsperre
  - `live_decide` gegen finish: genau eine Reservierung
  - 20 wartende Aufträge mal 3 Abrufe: Raster p95 55 ms, je Auftrag ein Versuch in 30 Sekunden, Protokoll unverändert
  - Fall 10: Ein wartender Auftrag trifft auf eine Raster-Anforderung, die in offener Transaktion unter Marktsperre gesetzt wird. finish wartet, hängt sich an und überschreibt nicht. Es bleibt bei einem Versuch.

Offen ist der Test auf der echten Supabase-Datenbank. Er ist erst nach Freigabe in einem Branch-Projekt erlaubt.
