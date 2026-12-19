"use client";

// ZOE Scout 1.1 · Panel (aus der Uebergabe ZOE-Scout-1.1/ScoutPanel.tsx, Logik unveraendert).
// queryAction ist eine Server Action (app/portal/admin/scout/actions.ts). Ohne
// decisionAction bleibt die Oberflaeche im lesenden Modus (keine Schreibknoepfe).
// makeClient aktualisiert den sichtbaren Tab alle 15 s und bei Rueckkehr; die
// Quelle wird dadurch nicht oefter aus TikTok abgerufen.

import { useMemo } from "react";
import { makeClient } from "@/lib/scout/client.mjs";
import { ZoeOverlay, type ZoeAdapter } from "./ZoeOverlay";

export function ScoutPanel({
  queryAction,
  decisionAction,
  market = "DE",
}: {
  queryAction: ZoeAdapter["query"];
  decisionAction?: ZoeAdapter["decide"];
  market?: "DE" | "FR";
}) {
  const adapter = useMemo(() => makeClient(queryAction, decisionAction), [queryAction, decisionAction]);
  return <ZoeOverlay adapter={adapter} start="live" market={market} />;
}
