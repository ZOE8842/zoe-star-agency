// Scout-Bereich: Zugangspruefung auf dem Server (SCOUTRECHTE-0538, Vorgaben 1, 2, 9).
// Reihenfolge (fail-closed):
//   1. vorhandene Anmeldung + Portalpause (getAuthedProfile leitet waehrend der Pause um)
//   2. zweiter Faktor: Sitzung muss aal2 sein (Supabase MFA), sonst Umleitung zur Sicherheitsseite
//   3. freigegebener, nicht widerrufener Scout (portal_is_scout aus 0089, prueft auch die Pause)
// Admin-Rechte werden hier NIE verwendet; Admins nutzen ihre eigene Ansicht.
import { redirect } from "next/navigation";
import { getAuthedProfile } from "@/lib/supabase/auth-helpers";

export const SCOUT_MFA_PATH = "/portal/profile/security/zweiter-faktor?zweiter_faktor=scout";

export async function requireScout() {
  const auth = await getAuthedProfile();
  const { data: aal, error: aalError } = await auth.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError || aal?.currentLevel !== "aal2") redirect(SCOUT_MFA_PATH);
  const { data: ok, error } = await auth.supabase.rpc("portal_is_scout");
  if (error || ok !== true) redirect("/portal");
  return { supabase: auth.supabase, user: auth.user };
}
