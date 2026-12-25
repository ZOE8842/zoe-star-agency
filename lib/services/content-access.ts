import type { SupabaseClient } from "@supabase/supabase-js";
import { adminWindow } from "../portal-window";

// Dieselben Profilvoraussetzungen wie beim Öffnen des Content-Helfers.
// Route und Aktion prüfen die Sitzung selbst, auch bei einem alten Formular.
export async function contentAccess(db: SupabaseClient, userId: string): Promise<boolean> {
  try {
    const paused = adminWindow(process.env.ZOE_ADMIN_ONLY);
    const gate = await db.rpc(paused ? "portal_is_allowed_admin" : "portal_access_ok");
    if (gate.error || gate.data !== true) return false;
    const { data, error } = await db.from("profiles")
      .select("id,role,status,onboarding_completed").eq("id", userId).maybeSingle();
    if (error || !data || data.id !== userId) return false;
    if (data.role === "admin") return true;
    if (paused) return false;
    if (data.role === "manager") return true;
    return data.role === "creator" && data.status === "active" && data.onboarding_completed === true;
  } catch {
    return false;
  }
}
