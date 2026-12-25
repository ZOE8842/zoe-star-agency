"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const ALLOWED = ["submitted", "seen", "resolved"] as const;

export async function adminUpdateAbsenceStatus(
  id: string,
  status: (typeof ALLOWED)[number],
  expected: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!ALLOWED.includes(expected as (typeof ALLOWED)[number]) || !ALLOWED.includes(status)) return { ok: false, error: "Status ungueltig." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Nicht eingeloggt." };
  const { data: caller } = await supabase
    .from("profiles").select("role").eq("id", user.id).single();
  if (!caller || caller.role !== "admin") return { ok: false, error: "Nur Admin." };

  const { data: saved, error } = await supabase
    .from("live_absences")
    .update({ status })
    .eq("id", id)
    .eq("status", expected)
    .select("id, status")
    .maybeSingle();
  if (error) return { ok: false, error: "Speichern nicht bestätigt. Bitte neu laden." };
  if (!saved || saved.id !== id || saved.status !== status) {
    return { ok: false, error: "Anfrage geändert oder nicht mehr verfügbar. Bitte neu laden." };
  }
  revalidatePath("/portal");
  revalidatePath("/portal/services/live-absence");
  revalidatePath("/portal/admin/services/live-absences");
  return { ok: true };
}
