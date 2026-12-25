"use server";

// Agentursuche (Weg b) · Serveraktion "Suche anfragen" (ENTWURF 25.12.2026, 0090 NICHT eingespielt).
//
// * Nur der freigegebene Admin: requireAdmin() (Sitzung, Rolle, Portalpause) UND portal_is_allowed_admin()
//   bei JEDEM Aufruf. Die Marktberechtigung prueft die RPC selbst aus der Sitzung (auth.uid()).
// * Ruft nur euler_agentursuche_anfragen(p_query, p_bereich) mit dem Sitzungs-Client auf. Kein Service-Key,
//   kein Euler-Abruf: die Abfrage macht allein der Haupt-PC ueber den Sync.
// * Ergebnis immer als Weiterleitung auf feste Ziele (?id=<uuid> oder ?meldung=<fester Code>).
//   Kein Suchtext und kein Fehlertext in der Adresse oder im Protokoll.

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/access-once";
import { deuteAntwort, fehltFunktion, istBereich, pruefeSuchtext, type Meldung } from "@/lib/euler/agentursuche-admin";

const PFAD = "/portal/admin/agentursuche";
function meldung(m: Meldung): never {
  return redirect(`${PFAD}?meldung=${m}`);
}

export async function anfragenAction(fd: FormData): Promise<void> {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) meldung("kein_zugriff");
  const query = pruefeSuchtext(fd.get("query"));
  const bereich = fd.get("bereich");
  if (query === null || !istBereich(bereich)) meldung("parameter_ungueltig");

  let ziel: string;
  try {
    const { data, error } = await supabase.rpc("euler_agentursuche_anfragen", { p_query: query, p_bereich: bereich });
    if (error) ziel = `${PFAD}?meldung=${fehltFunktion(error) ? "nicht_eingerichtet" : "fehler"}`;
    else {
      const e = deuteAntwort(data);
      const wv = !!data && typeof data === "object" && (data as Record<string, unknown>).wiederverwendet === true;
      ziel = e.art === "ok" ? `${PFAD}?id=${e.auftrag.id}${wv ? "&wv=1" : ""}`
        : e.art === "abgelehnt" ? `${PFAD}?meldung=${e.meldung}` : `${PFAD}?meldung=fehler`;
    }
  } catch {
    // Netz- oder Laufzeitfehler: kein Rohtext, nur fester Code
    ziel = `${PFAD}?meldung=fehler`;
  }
  // redirect() wirft absichtlich und steht deshalb ausserhalb von try/catch
  redirect(ziel);
}
