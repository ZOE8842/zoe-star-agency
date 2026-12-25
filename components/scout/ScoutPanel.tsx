"use client";

// ZOE Scout 1.1 · Panel (aus der Uebergabe ZOE-Scout-1.1/ScoutPanel.tsx, Logik unveraendert).
// queryAction ist eine Server Action (app/portal/admin/scout/actions.ts). Ohne
// decisionAction bleibt die Oberflaeche im lesenden Modus (keine Schreibknoepfe).
// makeClient aktualisiert den sichtbaren Tab alle 15 s und bei Rueckkehr; die
// Quelle wird dadurch nicht oefter aus TikTok abgerufen.

import { useMemo } from "react";
import { makeClient } from "@/lib/scout/client.mjs";
import { regionCookie, rememberRegion } from "@/lib/zoe-ui/brand";
import { ZOE_CLASSIC_ADMIN, ZOE_START } from "@/lib/zoe-ui/entry";
import { ZoeOverlay, type ScoutLink, type ZoeAdapter } from "./ZoeOverlay";

// ZOE 1.1: Rueckwege in Seitenleiste und unter "Mehr" (keine zweite Leiste)
const LINKS: ScoutLink[] = [
  { href: "/portal/admin/akademie", label: "Akademie", sub: "Schulungen und Vorschau", icon: "Bookmark" },
  { href: ZOE_START, label: "ZOE Dashboard", sub: "Tageszahlen und LIVE-Scouting", icon: "LayoutDashboard" },
  { href: ZOE_CLASSIC_ADMIN, label: "Klassischer Admin", sub: "Bisherige Übersicht", icon: "ChevronLeft" },
];
function rememberMarket(m: "DE" | "FR") {
  try {
    document.cookie = regionCookie(m, window.location.protocol === "https:");
  } catch {
    // Nr. 37: gesperrter Cookie-Speicher (Sandbox, Richtlinie). Nur eine Merkhilfe, die Login-Seite
    // bekommt das Land trotzdem ueber rememberRegion.
  }
  // ZOE 1.4: auch fuer die Login-Seite merken (Land vor der Anmeldung)
  rememberRegion(m);
}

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
  return <ZoeOverlay adapter={adapter} start="live" market={market} links={LINKS} onMarket={rememberMarket} />;
}
