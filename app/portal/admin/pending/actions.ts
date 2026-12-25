"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { pushActivityFeed } from "@/lib/notifications/inbox";
import { adminInbox } from "@/lib/notifications/admin-inbox";

type Result = { ok: boolean; error?: string; warning?: string };

// Nur der erfolgreiche Übergang darf die bestehenden Folgeaktionen auslösen.
async function decide(profileId: string, status: "active" | "inactive"): Promise<Result> {
  const { supabase, profile } = await requireAdmin();
  const { data: updated, error } = await supabase
    .from("profiles")
    .update({ status })
    .eq("id", profileId)
    .eq("role", "creator")
    .eq("status", "pending")
    .eq("onboarding_completed", true)
    .select("id, role, status, display_name, tiktok_username")
    .maybeSingle();
  if (error) return { ok: false, error: "Entscheidung nicht bestätigt. Bitte die Liste neu laden." };
  if (!updated || updated.id !== profileId || updated.role !== "creator" || updated.status !== status) {
    return { ok: false, error: "Diese Anfrage ist nicht mehr offen oder noch nicht vollständig. Bitte neu laden." };
  }
  const missing: string[] = [];
  if (status === "active") {
    // Inbox-Notification fuer Creator
    const inbox = await adminInbox(profile)({
      user_id: updated.id,
      type: "badge",
      title: "Du bist drin · Aufnahme bestaetigt",
      body: "Dein Profil ist von ZOE freigegeben. Ab jetzt voller Zugang.",
      link: "/portal",
    }).catch(() => ({ ok: false }));
    if (!inbox.ok) missing.push("Posteingang");

    // Activity-Feed-Eintrag (public · all_creators)
    const feed = await pushActivityFeed(supabase, {
      type: "creator_joined",
      actor_id: profileId,
      headline: `Neuer Creator: ${updated.display_name || updated.tiktok_username}`,
    }).catch(() => ({ ok: false }));
    if (!feed.ok) missing.push("Aktivitätsfeed");
  }

  revalidatePath("/portal/admin/pending");
  revalidatePath("/portal/admin");
  revalidatePath("/portal/admin/users");
  revalidatePath(`/portal/admin/users/${profileId}`);
  if (missing.length) {
    return { ok: true, warning: `Aufnahme bestätigt. Für ${missing.join(" und ")} fehlt die Bestätigung. Bitte die Aufnahme nicht wiederholen.` };
  }
  return { ok: true };
}

export async function approvePendingCreator(profileId: string): Promise<Result> {
  return decide(profileId, "active");
}

export async function rejectPendingCreator(profileId: string): Promise<Result> {
  return decide(profileId, "inactive");
}
