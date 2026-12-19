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

const service = createScout({ requireAdmin: requireNesip, load: loadScoutSnapshot, ttl: SCOUT_TTL });

export async function queryAction(input: Request): Promise<Response> {
  return (await service.query(input)) as Response;
}
