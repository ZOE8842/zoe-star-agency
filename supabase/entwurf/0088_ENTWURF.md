# 0088 ENTWURF · „Bestätigen“ als gebundener Klick-Auftrag

Stand 23.12.2026, 00 (Aura). Das ist nur ein Entwurf. Nichts wird eingespielt ohne Codex-PASS und Nesips direktes „Ja“.

## Varianten

**A: gezielter frischer LIVE-Beleg je Raum.** Nicht umsetzbar. Laut 02 (23.12.) gibt es keine bestehende erlaubte Quelle, die genau einen Raum zielgenau als LIVE belegt:
- Der Feed lässt sich nicht auf einen Raum richten. Ein Raum taucht im Median nach 10,3 Minuten wieder auf.
- Die FR-Suche sucht nach Stichwort, nicht nach Handle, und hat ein Tageslimit.
- TikTokLive ist gesperrt.
- Backstage live_room_list zeigt nur eigene Agentur-Creator.

Der Einladbarkeitsprüfer liefert kein LIVE-Signal. Brauchbar bleibt aus A nur der Teil „manueller Auftrag mit ID“, und der steckt in B.

**B: LIVE zählt beim Klick** (Dateien `0088_live_take_orders_ENTWURF.sql`, `0088_rueckweg_ENTWURF.sql`). Die Anzeige lautet „bei Auswahl LIVE“, es gibt keine Aussage über das aktuelle LIVE. Das ist eine eigene Produktentscheidung von Nesip.

## Ablauf B

1. **Klick:** `live_take_click(creator, markt, raum, sitzung_ms, version)` legt einen Auftrag an.
   - Der Auftrag ist gebunden an Nutzer (auth.uid), Creator, Markt, Raum, Sitzung und Version.
   - LIVE muss beim Klick nach der geltenden 3-Minuten-Regel frisch sein.
   - Die Frist beträgt 15 Minuten ab Klick.
   - Ein gleicher Klick (Doppel-Tab) liefert denselben Auftrag, die Frist wird dabei nicht erneuert.
   - Ein Klick mit anderer Bindung bricht den alten Auftrag ab.
2. **Prüfdienst (02):**
   - `live_take_open(markt)` liefert die offenen Aufträge (order_id, creator_id, handle, room_id, clicked_at, expires_at).
   - Das Ergebnis meldet `live_take_report(order_id, result, checked_at, room_id, source, reason)` mit genau einer Zeile je Auftrag in live_eligibility_checks (take_order_id).
   - Automatische Prüfungen setzen nie eine take_order_id.
3. **Abschluss:** Die App fragt etwa alle 30 Sekunden `live_take_finish(order_id)` ab. Die Abfrage verlängert nichts. Reserviert wird nur, wenn alles erfüllt ist:
   - Das Ergebnis gehört zu genau diesem Auftrag, ist `eligible` und betrifft denselben Raum.
   - Das Ergebnis ist höchstens 3 Minuten alt.
   - Es gibt kein Ende, keinen Sitzungswechsel, keinen anderen Raum nach dem Klick, keinen Teamwechsel, keine Fremdreservierung und keinen Versionswechsel.
   - Es gibt keinen negativen Befund nach dem Klick, aus keiner Quelle.

   Sonst wird der Auftrag sichtbar geschlossen: abgelehnt mit Grund, abgelaufen oder abgebrochen.
4. **Abbrechen:** `live_take_cancel(order_id)`. Danach wird nichts mehr automatisch reserviert.

`live_decide`, `live_request_check` und `live_check_attempt` bleiben unverändert. Der Rückweg entfernt deshalb nur die neuen Objekte.

## Offene Lücken (ausdrücklich benannt)

- **(a) Raumende nicht erkennbar.** „ended“ setzt nur der gesperrte Raumleser, der Feed meldet nur „live“. Eine fehlende Sichtung nach dem Klick sperrt nicht, sonst bräuchte man wieder eine zweite Sichtung. Ein inzwischen beendetes LIVE kann deshalb reserviert werden.
- **(b) Klick bleibt offen.** Gelöst durch die eigene Tabelle: Automatische Anforderungen berühren den Auftrag nicht.
- **(c) Ausfall eines Prüflaufs.** Dann verfallen bei 15 Minuten Frist laut 02 rechnerisch 78 % (DE) bzw. 68 % (FR) der Klicks. Sie laufen sichtbar als „abgelaufen“ aus.
- **Ergebnis je Handle.** Backstage prüft je Block nach Handle. Ein Ergebnis kann zugleich für einen automatischen und einen manuellen Auftrag gelten. Die room_id kommt aus dem Auftrag, Backstage bestätigt sie nicht.
- **Budget.** Manuelle Prüfungen laufen nicht über `live_check_attempt`. Die Zählung im Stundenbudget ist mit 02 zu klären.
- **in_master.** Neue Kandidaten und Backstage-Vorschläge bleiben gesperrt (not_candidate) wie heute. Eine Freischaltung ist eine eigene Entscheidung.

## Schnittstelle für 02 (Vorschlag)

- In `pending_checks` je Objekt zusätzlich `auftrag_id` (Zahl) und `art: "manuell"`. Das Raster reicht die Objekte unverändert weiter.
- Der Prüfdienst sortiert `art=manuell` zuerst ein und umgeht FRISCHE_MIN höchstens einmal je auftrag_id.
- Das Ergebnis enthält `auftrag_id`. Das CheckSchema in `/api/sync/live-rooms` nimmt `auftrag_id` an. Der Import ruft dafür `live_take_report` auf (service_role), statt direkt einzufügen.
- Den Nutzer kennt der Prüfdienst nicht. Die Bindung liegt nur in der Datenbank.

## App (nicht gebaut, Folgeschritt nach Freigabe)

- zoeDecide (mine) ruft `live_take_click` statt `live_request_check` auf.
- Das Warten in ui.js fragt `live_take_finish` ab und zeigt Restfrist, Grund und „bei Auswahl LIVE“.
- Abbrechen ruft `live_take_cancel` auf.

## Tests (PGlite, `tests/b1-klick-0088-db.test.mjs`, 12/12)

Abgedeckt sind:
- Rechte
- Glücksfall und Replay
- Doppel-Tab ohne Fristverlängerung
- Automatische Prüfung erledigt den Auftrag nicht
- Negativer bzw. widersprechender Befund, manuell und automatisch
- Fristablauf
- Abbruch ohne spätere Reservierung
- Bindungen: falscher Markt, falscher Raum, andere Sitzung, alte Version, LIVE beim Klick nicht frisch, Ergebnis für anderen Raum
- Nach dem Klick: Ende, Sitzungswechsel, anderer Raum, Teamwechsel, Fremdreservierung
- Fehlende Sichtung sperrt nicht, altes Prüfergebnis aber schon
- Fremder Admin
- Neuer Klick ersetzt den alten Auftrag
- Rückweg

Offen ist der Test auf der echten Datenbank. Dieser Test ist erst nach Freigabe in einem Branch-Projekt erlaubt.
