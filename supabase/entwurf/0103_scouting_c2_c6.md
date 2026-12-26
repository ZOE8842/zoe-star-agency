# Scouting C2 und C6 · Entwurf 0103

Stand auf Paket 102. In der neuen App zählen Masterliste, neu und Backstage an der aktuellen Raumzeile für die Frei-Anzeige, die exklusive Bestätigung und interne Frei-Alarme. Die bisherigen Fristen, die Prüfung für Raum und Markt, Team- und Besitzregeln und Geschenkbedingungen gelten weiter. Die klassische Oberfläche bleibt unverändert. Die zwei Datenbankfunktionen und die Alarmberechnung sind gemeinsam genutzt.

## Abnahme durch 00

- Vorher Nummer im Register abgleichen, Ist-Funktionen gegen 0071 und 0068 prüfen. Der Entwurf prüft die bekannten Funktionsrümpfe, deren Sicherheitsmodus und je eine eindeutige Ersetzungsstelle. Beide Änderungen bilden eine Transaktion.
- Die getrennten Entwürfe 0089 und 0088 bauen auf einer anderen Kandidatenregel auf. Bei einer späteren Kombination müssen Entscheidung, Klickweg, Alarm und die zugehörigen Prüfwerte gemeinsam abgeglichen und getestet werden. Kein automatischer Wechsel der Rollen.
- Mit synthetischen Daten über `node --test tests/scouting-0103-db.test.mjs` prüfen. Optional lädt ZOE_0103_VERGLEICH=1 aus dem lokalen Git zusätzlich live_decide vom 23.12. aus 44b3a6e. PGlite serialisiert Transaktionen. Der Test belegt den Besitzkonflikt in dieser Reihenfolge, keinen Lasttest mit parallelen Verbindungen.
- Als gemeinsames Paket einplanen. Vor der App die DB-Fassung prüfen und koordiniert wechseln. Die Weboberfläche erhält die Verfügbarkeit serverseitig. Kein neues JS-Bundle für diese Änderung erforderlich.
- Beim Rückweg zuerst auf Paket 102 zurückgehen, dann den passenden SQL-Rückweg anwenden. Bei abweichendem Stand abbrechen und mit 00 abgleichen. Bereits erfasste Entscheidungen und Alarme bleiben erhalten.
