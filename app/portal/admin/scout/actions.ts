"use server";

// ZOE Scout 1.1 · Server Action fuer ScoutPanel (lesender Modus, kein decisionAction).
// Jede Abfrage: requireNesip (requireAdmin + portal_is_allowed_admin) VOR jedem
// Datenzugriff, danach loadScoutSnapshot mit derselben Admin-Sitzung. Die Eingabe
// prueft scout.mjs (Markt, Ansicht, Filter, max. 24 Eintraege). Der Browser liefert
// nie einen Snapshot, keine Zeitstempel und keine IDs fuer Pruefungen.
// Kein commit: Entscheidungen sind gesperrt, bis live_decide angebunden und
// freigegeben ist.

import { createScout } from "@/lib/scout/scout.mjs";
import { loadScoutSnapshot, requireNesip } from "@/lib/scout/project-bindings";
import { SCOUT_TTL } from "@/lib/scout/config";
import type { Request, Response } from "@/lib/scout/types";
import { tiktokLiveUrl } from "@/lib/live/view";

const service = createScout({ requireAdmin: requireNesip, load: loadScoutSnapshot, ttl: SCOUT_TTL });

export async function queryAction(input: Request): Promise<Response> {
  const res = (await service.query(input)) as Response;
  // ZOE 1.7 (Abgleich Agent 04): EIN Linkweg wie in lib/zoe-ui/server.ts - der Server baut den
  // TikTok-LIVE-Link aus dem geprueften Handle, der Browser gleicht ihn nur noch ab (live-links.js).
  const items = (res as { items?: { live?: unknown; handle?: unknown; liveUrl?: string | null }[] }).items;
  if (Array.isArray(items)) {
    for (const p of items) p.liveUrl = p.live === true && typeof p.handle === "string" ? tiktokLiveUrl(p.handle) : null;
  }
  return res;
}
