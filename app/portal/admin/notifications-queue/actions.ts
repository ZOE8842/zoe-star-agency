"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/supabase/auth-helpers";

type Result = { ok: boolean; error?: string };

async function change(id: string, expected: string, action: "retry" | "cancel" | "showcase", profileId?: string): Promise<Result> {
  const { supabase } = await requireAdmin();
  const retry = action === "retry";
  const skipLive = action === "showcase";
  if (expected !== "failed" && expected !== (retry ? "skipped" : "queued")) {
    return { ok: false, error: "Diese Aktion ist für den angezeigten Status nicht möglich." };
  }

  const stale = { ok: false, error: "Eintrag nicht mehr aktuell. Bitte die Liste neu laden." };
  const failed = { ok: false, error: "Änderung nicht bestätigt. Bitte den aktuellen Stand prüfen." };
  // Keine Entscheidung anhand eines alten Kartenstatus. Bei erneuter Einreihung
  // den Typ selbst ermitteln, auch wenn der Client keinen Showcase angibt.
  const current = await supabase.from("platform_notifications")
    .select("id, profile_id, type, status, sent_at").eq("id", id).maybeSingle();
  if (current.error) return failed;
  const row = current.data;
  if (!row || row.id !== id || !row.type || !row.profile_id || row.status !== expected ||
      row.sent_at !== null || (skipLive && (row.type !== "showcase_approved" || row.profile_id !== profileId))) return stale;

  if (skipLive || (retry && row.type === "showcase_approved")) {
    const result = await supabase.from("showcase_creators")
      .select("profile_id, is_approved, is_featured").eq("profile_id", row.profile_id).maybeSingle();
    const entry = result.data;
    if (result.error || !entry || entry.profile_id !== row.profile_id ||
        typeof entry.is_approved !== "boolean" || typeof entry.is_featured !== "boolean") {
      return { ok: false, error: "Showcase-Status unklar. Keine Änderung vorgenommen." };
    }
    const live = entry.is_approved && entry.is_featured;
    if (skipLive && !live) return stale;
    if (retry && live) return { ok: false, error: "Showcase bereits live. Die DM wurde nicht erneut eingereiht." };
  }

  // Der Worker kann die Nachricht auch nach der letzten Prüfung übernehmen.
  const next = retry ? "queued" : "skipped";
  const { data, error } = await supabase
    .from("platform_notifications")
    .update(retry
      ? { status: next, attempts: 0, error_message: null, last_attempt_at: null }
      : { status: next, error_message: skipLive ? "Manuell übersprungen · Showcase bereits live" : "manual cancel" })
    .eq("id", id)
    .eq("profile_id", row.profile_id)
    .eq("type", row.type)
    .eq("status", expected)
    .is("sent_at", null)
    .select("id, status")
    .maybeSingle();
  if (error) return failed;
  if (!data || data.id !== id || data.status !== next) return stale;
  try {
    revalidatePath("/portal/admin/notifications-queue");
  } catch {
    // Der Übergang wurde bestätigt. Die Zeile fordert die Ansicht zusätzlich neu an.
  }
  return { ok: true };
}

export async function retryPlatformNotification(id: string, expected: string): Promise<Result> {
  return change(id, expected, "retry");
}

export async function cancelPlatformNotification(id: string, expected: string): Promise<Result> {
  return change(id, expected, "cancel");
}

export async function skipLiveShowcase(id: string, profileId: string): Promise<Result> {
  return change(id, "queued", "showcase", profileId);
}
