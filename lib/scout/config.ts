// ZOE Scout 1.1 · Zeitgrenzen fuer createScout (lib/scout/scout.mjs).
//
// liveMs, checkMs, feedMs: Paketwerte (Testwerte laut Uebergabe) bleiben, bis Nesip
//   einen gemessenen Wert freigibt. Messung 19.12.2026 (Feed-Mitschrift 18:00-19:45,
//   22 Laeufe): Laufabstand Median 300 s, min 295 s, max 304 s; alle Zeilen eines Laufs
//   tragen dieselbe Schreibzeit. Folgesichtung desselben Raums: Median 601 s, P90 1801 s;
//   nur 19 % der Raeume erscheinen im direkt folgenden Lauf wieder (Feed ist eine
//   Stichprobe). Mit 90 s gilt ein Raum nur in den ersten 90 s nach einem Lauf als LIVE,
//   danach bis zum naechsten Lauf als nicht LIVE.
//   Vorschlag: liveMs = ein Feed-Takt + 60 s Reserve = 360 s (PROPOSED_LIVE_MS).
// teamMs: Entscheidung Nesip 19.12.2026 (lib/live/view.ts TEAM_STALE_MS = 75 min,
//   stuendlicher Backstage-Lauf plus Laufzeit) statt 45 min aus dem Paket.

import { TEAM_STALE_MS } from "@/lib/live/view";

export const PROPOSED_LIVE_MS = 360_000; // Vorschlag, nicht freigegeben

export const SCOUT_TTL = { teamMs: TEAM_STALE_MS } as const;
