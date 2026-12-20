// Tempo (Hotfix start-1) · Freigabepruefung einmal je Server-Anfrage.
// Eigene Datei ohne Supabase-Server-Client, damit Tests die Aktionen ohne Next laden koennen.

import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasLiveAccess as checkOnce } from "@/lib/live/data";

// Tempo (Hotfix start-1): dieselbe Pruefung lief je Seitenaufruf 4- bis 10-mal (Layout, Seite,
// requireAdmin, Helfer). Innerhalb EINER Server-Anfrage (auch in Server-Aktionen) wird das
// Ergebnis jetzt geteilt. Ausserhalb eines React-Kontexts (Cron, Route) liefert cache() jedes
// Mal ein neues Fach, also keine Zwischenspeicherung. Nie zwischen Anfragen oder Nutzern geteilt.
const accessBox = cache((): { p: Promise<boolean> | null } => ({ p: null }));

export function hasLiveAccess(sb: SupabaseClient): Promise<boolean> {
  let box: { p: Promise<boolean> | null } | null = null;
  try {
    box = accessBox();
  } catch {
    box = null;
  }
  if (box?.p) return box.p;
  const p = checkOnce(sb);
  if (box) box.p = p;
  return p;
}
