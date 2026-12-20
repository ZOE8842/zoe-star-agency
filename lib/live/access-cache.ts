// ZOE 1.5 (Tempo): Freigabepruefung einmal je Server-Anfrage.
//
// Layout (app/portal/admin/layout.tsx) und Seite (ZoeAdminPage) brauchen beide
// "angemeldet + portal_is_allowed_admin". React cache() teilt das Ergebnis
// innerhalb EINER Server-Anfrage (kein Teilen zwischen Nutzern oder Anfragen).
// Die Server-Aktionen pruefen weiterhin selbst (eigene Anfrage).

import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { hasLiveAccess } from "@/lib/live/access-once";

export const liveAccessForRequest = cache(async (): Promise<boolean> => {
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return false;
    return await hasLiveAccess(supabase);
  } catch {
    // Fehler beim Pruefen: fail-closed
    return false;
  }
});

