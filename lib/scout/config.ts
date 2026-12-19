// ZOE Scout 1.1 · Zeitgrenzen fuer createScout (lib/scout/scout.mjs).
//
// liveMs = 360 s: Entscheidung Nesip 19.12.2026 nach Messung (Feed-Mitschrift
//   18:00-19:45, 22 Laeufe): Laufabstand Median 300 s, min 295 s, max 304 s; alle
//   Zeilen eines Laufs tragen dieselbe Schreibzeit. Folgesichtung desselben Raums:
//   Median 601 s, P90 1801 s; nur 19 % der Raeume erscheinen im direkt folgenden Lauf
//   wieder (Feed ist eine Stichprobe). Ein Feed-Takt + 60 s Reserve. Der Paket-Testwert
//   90 s liess einen Raum nur in den ersten 90 s nach einem Lauf als LIVE gelten.
// checkMs, feedMs: Paketwerte (5 min Einladbarkeit, 6 min Feed-Gesundheit).
// teamMs: Entscheidung Nesip 19.12.2026 (lib/live/view.ts TEAM_STALE_MS = 75 min,
//   stuendlicher Backstage-Lauf plus Laufzeit) statt 45 min aus dem Paket.

import { TEAM_STALE_MS } from "@/lib/live/view";

export const LIVE_MS = 360_000;

export const SCOUT_TTL = { liveMs: LIVE_MS, teamMs: TEAM_STALE_MS } as const;
