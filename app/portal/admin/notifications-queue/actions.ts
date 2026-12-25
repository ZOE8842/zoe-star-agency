"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/supabase/auth-helpers";

type Result = { ok: boolean; error?: string };

async function change(id: string, expected: string, retry: boolean): Promise<Result> {
  const { supabase } = await requireAdmin();
  if (expected !== "failed" && expected !== (retry ? "skipped" : "queued")) {
    return { ok: false, error: "Diese Aktion ist für den angezeigten Status nicht möglich." };
  }

  // Der Worker kann den Eintrag zwischen Anzeige und Klick übernommen haben.
  const next = retry ? "queued" : "skipped";
  const { data, error } = await supabase
    .from("platform_notifications")
    .update(retry
      ? { status: next, attempts: 0, error_message: null, last_attempt_at: null }
      : { status: next, error_message: "manual cancel" })
    .eq("id", id)
    .eq("status", expected)
    .is("sent_at", null)
    .select("id, status")
    .maybeSingle();
  if (error) return { ok: false, error: "Änderung nicht bestätigt. Bitte den aktuellen Stand prüfen." };
  if (!data || data.id !== id || data.status !== next) {
    return { ok: false, error: "Eintrag nicht mehr aktuell. Bitte die Liste neu laden." };
  }
  revalidatePath("/portal/admin/notifications-queue");
  return { ok: true };
}

export async function retryPlatformNotification(id: string, expected: string): Promise<Result> {
  return change(id, expected, true);
}

export async function cancelPlatformNotification(id: string, expected: string): Promise<Result> {
  return change(id, expected, false);
}
