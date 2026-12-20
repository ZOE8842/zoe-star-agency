// GELB 1 · Layout fuer alle Adminseiten (19.12.2026).
//
// Rendert die Leiste Admin · Heute · LIVE · Scout nur fuer den freigegebenen
// Admin (angemeldet UND portal_is_allowed_admin). Fuer alle anderen bleibt die
// Ausgabe unveraendert. Keine Weiterleitung hier: Zugriff und Portalpause
// pruefen die Seiten selbst (requireAdmin bzw. eigene Rollenpruefung).

import type { ReactNode } from "react";
import { liveAccessForRequest } from "@/lib/live/access-cache";
import { ZoeSwitch } from "@/components/zoe-ui/ZoeSwitch";
import { RefreshButton } from "@/components/zoe-ui/RefreshButton";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  // ZOE 1.5 (Tempo): gleiche Pruefung wie die Seite, einmal je Anfrage (React cache),
  // fail-closed bei Fehlern
  const show = await liveAccessForRequest();
  return (
    <>
      {show && <ZoeSwitch />}
      {/* Update 2: Knopf "Aktualisieren" auf jeder Adminseite, nur fuer den freigegebenen Admin */}
      {show && <RefreshButton />}
      {children}
    </>
  );
}
