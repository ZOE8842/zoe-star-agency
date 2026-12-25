"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const ALLOWED_STATUS = ["submitted", "reviewed", "selected", "not_selected", "cancelled"] as const;
type Status = (typeof ALLOWED_STATUS)[number];

export async function adminUpdatePushStatus(id: string, status: Status, expected: string, slots: unknown[]): Promise<{ ok: boolean; error?: string }> {
  if (!Array.isArray(slots) || !ALLOWED_STATUS.includes(expected as Status) || !ALLOWED_STATUS.includes(status)) return { ok: false, error: "Status ungueltig." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Nicht eingeloggt." };

  const { data: caller } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (!caller || caller.role !== "admin") return { ok: false, error: "Nur Admin." };

  const { data: saved, error } = await supabase
    .from("tiktok_push_requests")
    .update({
      status,
      reviewed_at: new Date().toISOString(),
      reviewed_by: user.id,
    })
    .eq("id", id)
    .eq("status", expected)
    .eq("requested_slots", JSON.stringify(slots))
    .select("id, status")
    .maybeSingle();

  if (error) return { ok: false, error: "Speichern nicht bestätigt. Bitte neu laden." };
  if (!saved || saved.id !== id || saved.status !== status) {
    return { ok: false, error: "Anfrage geändert oder nicht mehr verfügbar. Bitte neu laden." };
  }
  revalidatePath("/portal");
  revalidatePath("/portal/services/tiktok-push");
  revalidatePath("/portal/admin/services/tiktok-push");
  return { ok: true };
}
