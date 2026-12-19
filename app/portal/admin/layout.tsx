// GELB 1 · Layout fuer alle Adminseiten (19.12.2026).
//
// Rendert die Leiste Admin · Heute · LIVE · Scout nur fuer den freigegebenen
// Admin (angemeldet UND portal_is_allowed_admin). Fuer alle anderen bleibt die
// Ausgabe unveraendert. Keine Weiterleitung hier: Zugriff und Portalpause
// pruefen die Seiten selbst (requireAdmin bzw. eigene Rollenpruefung).

import type { ReactNode } from "react";
import { createClient } from "@/lib/supabase/server";
import { hasLiveAccess } from "@/lib/live/data";
import { ZoeSwitch } from "@/components/zoe-ui/ZoeSwitch";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  let show = false;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    show = !!data.user && (await hasLiveAccess(supabase));
  } catch {
    // Fehler beim Pruefen: keine Leiste (fail-closed), Seite selbst entscheidet
    show = false;
  }
  return (
    <>
      {show && <ZoeSwitch />}
      {children}
    </>
  );
}
