// Auth-Helper für Server-Components
// Holt User + Profile in einem Call und redirected wenn nötig.
//
// V3 Member-Onboarding-Gate:
//   - Creator ohne onboarding_completed → /portal/onboarding
//   - Creator mit completed=true aber status='pending' → /portal/pending
//   - Admin/Manager NIE blockieren (Operative-Rollen)

import { adminWindow, PAUSE_PATH } from "../portal-window";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "./server";
import { cache } from "react";
import { hasLiveAccess } from "@/lib/live/access-once";

const ONBOARDING_PATH = "/portal/onboarding";
const PENDING_PATH = "/portal/pending";
const BEENDET_PATH = "/portal/beendet";
const GATE_WHITELIST = [
  ONBOARDING_PATH,
  PENDING_PATH,
  BEENDET_PATH,
  "/portal/logout",
  "/portal/profile/security",
];

async function currentPath(): Promise<string> {
  // Next.js 15: x-pathname-Header wird nicht standard gesetzt.
  // next/navigation hat kein server-side path-API. Workaround:
  // wir checken referer/x-invoke-path/x-matched-path die Next setzt.
  try {
    const h = await headers();
    return (
      h.get("x-pathname") ||
      h.get("x-invoke-path") ||
      h.get("x-matched-path") ||
      ""
    );
  } catch {
    return "";
  }
}

// Tempo (Hotfix start-1): Anmeldung + Profil einmal je Server-Anfrage (React cache),
// statt in Layout, Seite und Helfern jeweils neu. Nie zwischen Anfragen geteilt.
export const getAuthedProfile = cache(async function getAuthedProfile() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/portal/login");

  // Portalpause (zweite Sperre hinter der Middleware, greift auch in Server
  // Actions): nur der in der Datenbank freigegebene Admin kommt weiter.
  // Muss VOR dem Profil-Select stehen. Waehrend der Pause liefert die
  // Datenbank Creatorn kein Profil mehr, und der Zweig darunter wuerde sie
  // sonst als "Profil fehlt" abmelden.
  if (adminWindow(process.env.ZOE_ADMIN_ONLY)) {
    // gleiche Pruefung wie hasLiveAccess, innerhalb der Anfrage nur einmal ausgefuehrt
    if (!(await hasLiveAccess(supabase))) redirect(PAUSE_PATH);
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (error || !profile) {
    // Profile existiert nicht → korrupter State, ausloggen
    await supabase.auth.signOut();
    redirect("/portal/login?error=profile_missing");
  }

  // V3 Gate-Logic: nur fuer Creator (nicht admin/manager).
  // Admin/Manager wurden in Migration 0008 auf onboarding_completed=true
  // gesetzt → die Blocks hier sind Defense-in-Depth.
  const isCreatorRole = profile.role === "creator";
  const path = await currentPath();
  const onWhitelist = GATE_WHITELIST.some((p) => path.startsWith(p));

  if (isCreatorRole && !onWhitelist) {
    // 1. Onboarding zuerst
    if (profile.onboarding_completed === false) {
      redirect(ONBOARDING_PATH);
    }
    // 2. Pending-Approval danach
    if (profile.status === "pending") {
      redirect(PENDING_PATH);
    }
    // 3. Beendete Zusammenarbeit: Zugang gesperrt. Der Account bleibt
    //    bestehen (Daten, Verlauf), das Portal ist aber zu.
    if (profile.status === "inactive") {
      redirect(BEENDET_PATH);
    }
  }

  return { supabase, user, profile };
});

export async function requireAdmin() {
  const auth = await getAuthedProfile();
  if (auth.profile.role !== "admin") redirect("/portal");
  return auth;
}

// Manager + Admin duerfen auf Roster-/Akten-Bereiche zugreifen.
// Manager bekommt automatisch Scope auf eigene Creator (manager_id = self).
// Admin sieht alles.
export async function requireManagerOrAdmin() {
  const auth = await getAuthedProfile();
  if (!["manager", "admin"].includes(auth.profile.role)) {
    redirect("/portal");
  }
  return auth;
}
