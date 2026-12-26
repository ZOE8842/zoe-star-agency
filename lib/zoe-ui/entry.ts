// GELB 1 · Einstieg in den Adminbereich (19.12.2026).
//
// Standardseite fuer den freigegebenen Admin (portal_is_allowed_admin) ist
// "Heute" der ZOE-Oberflaeche. Alle anderen Admins und Manager landen wie
// bisher auf /portal/admin. Die klassische Adminuebersicht bleibt fuer den
// freigegebenen Admin ueber ?ansicht=klassisch erreichbar.

export const ZOE_START = "/portal/admin/zoe/heute";
export const ZOE_EVENTS = "/portal/admin/events?ansicht=zoe";
export const ZOE_CLASSIC_ADMIN = "/portal/admin?ansicht=klassisch";

export type ZoeArea = "admin" | "today" | "live" | "scout" | "planung" | "akademie" | "finanzen" | "legacy" | "events" | "ranking";

export const ZOE_AREAS: readonly { id: Exclude<ZoeArea, "admin">; href: string; label: string }[] = [
  { id: "today", href: ZOE_START, label: "Dashboard" },
  { id: "live", href: "/portal/admin/zoe", label: "Meine Creator" },
  { id: "scout", href: "/portal/admin/zoe/scouting", label: "LIVE-Scouting" },
  // Planung 1.0 (lokaler Einbau 19.12.2026): Push-Zeiten, Creator, Akademie
  { id: "planung", href: "/portal/admin/planung", label: "Push-Planung" },
  // Integration 1.4: Akademie + Z-Fold (07), Z-Fold nur Simulation
  { id: "akademie", href: "/portal/admin/akademie", label: "Akademie" },
  // Integration 1.4: Finanzen 1.6 (10), nur lesend ueber Admin-Sitzung
  { id: "finanzen", href: "/portal/admin/finanzen", label: "Finanzen" },
  { id: "events", href: ZOE_EVENTS, label: "Events" },
  { id: "ranking", href: "/portal/admin/ranking", label: "LIVE-Analyse" },
];

// Bereich zum Pfad (ohne Query). Unbekannte Adminpfade zaehlen als "admin".
export function zoeAreaOf(pathname: string): ZoeArea {
  const p = pathname.replace(/\/+$/, "");
  if (p === "/portal/admin/zoe/heute") return "today";
  if (p === "/portal/admin/zoe") return "live";
  // ZOE 1.6: Ziel der Weiterleitung der alten Scouting-Seiten
  if (p === "/portal/admin/zoe/scouting") return "scout";
  if (p === "/portal/admin/scout") return "legacy";
  if (p === "/portal/admin/events") return "events";
  if (p === "/portal/admin/ranking") return "ranking";
  if (p === "/portal/admin/planung") return "planung";
  if (p === "/portal/admin/akademie") return "akademie";
  if (p === "/portal/admin/finanzen") return "finanzen";
  return "admin";
}

// Ziel fuer einen Admin nach Login bzw. beim Aufruf von /portal oder /portal/admin.
// allowed = Ergebnis von portal_is_allowed_admin(); klassisch = ?ansicht=klassisch
export function adminLanding(allowed: boolean, klassisch = false): string | null {
  return allowed && !klassisch ? ZOE_START : null;
}
