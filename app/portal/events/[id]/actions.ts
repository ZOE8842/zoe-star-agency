"use server";

import { revalidatePath } from "next/cache";
import { getAuthedProfile } from "@/lib/supabase/auth-helpers";
import { matchesAudience } from "@/lib/event-audience";
import { createClient as createSrClient } from "@supabase/supabase-js";

function admin() {
  return createSrClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

function refresh(eventId: string) {
  revalidatePath(`/portal/events/${eventId}`);
  revalidatePath("/portal/events");
  revalidatePath(`/portal/admin/events/${eventId}`);
}

export async function signupForEvent(eventId: string): Promise<{ ok: boolean; error?: string }> {
  const { supabase, profile } = await getAuthedProfile();
  const unavailable = { ok: false, error: "Dieses Event ist für die Anmeldung nicht verfügbar." };
  const failed = { ok: false, error: "Anmeldung nicht bestätigt. Bitte den aktuellen Stand prüfen." };
  try {
    const { data: event, error } = await supabase.from("events")
      .select("id, status, end_at, source, max_participants, requires_registration, visibility_mode, target_categories, target_languages")
      .eq("id", eventId).maybeSingle();
    if (error || !event || event.status !== "open" || event.source === "tiktok" ||
        event.requires_registration !== true || (event.end_at && !(Date.parse(event.end_at) >= Date.now()))) return unavailable;
    if (profile.role !== "admin" && profile.role !== "manager") {
      if (!matchesAudience(event, profile)) return unavailable;
      if (event.visibility_mode === "selected") {
        const allowed = await supabase.from("event_allowed_profiles").select("event_id")
          .eq("event_id", eventId).eq("profile_id", profile.id).maybeSingle();
        if (allowed.error || !allowed.data) return unavailable;
      } else if ((event.visibility_mode ?? "all") !== "all") return unavailable;
    }

    // Existierende Bestätigungen, Ablehnungen und Anwesenheitsvermerke niemals überschreiben.
    const existing = await supabase.from("event_signups").select("status")
      .eq("event_id", eventId).eq("creator_id", profile.id).maybeSingle();
    if (existing.error) return failed;
    if (existing.data) {
      return ["signed", "confirmed"].includes(existing.data.status) ? { ok: true } : unavailable;
    }

    if (event.max_participants != null) {
      // Nur die Gesamtzahl erfordert die vorhandene serverseitige Übersicht.
      const capacity = await admin().from("event_signups")
        .select("id", { count: "exact", head: true })
        .eq("event_id", eventId).in("status", ["signed", "confirmed"]);
      if (capacity.error || capacity.count == null) return failed;
      if (capacity.count >= event.max_participants) return { ok: false, error: "Event ist voll." };
    }
    const result = await supabase.from("event_signups")
      .insert({ event_id: eventId, creator_id: profile.id, status: "signed" })
      .select("id").single();
    // Ein anderer Creator kann nach der Vorabzählung den letzten Platz belegen.
    if (result.error?.code === "ZEC01") return { ok: false, error: "Event ist voll." };
    if (result.error || !result.data?.id) return failed;
    refresh(eventId);
    return { ok: true };
  } catch {
    return failed;
  }
}

export async function cancelEventSignup(eventId: string): Promise<{ ok: boolean; error?: string }> {
  const { supabase, profile } = await getAuthedProfile();
  const failed = { ok: false, error: "Stornierung nicht bestätigt. Bitte den aktuellen Stand prüfen." };
  try {
    const result = await supabase.from("event_signups")
      .delete().eq("event_id", eventId).eq("creator_id", profile.id)
      .in("status", ["signed", "confirmed"]).select("id").maybeSingle();
    if (result.error || !result.data?.id) return failed;
    refresh(eventId);
    return { ok: true };
  } catch {
    return failed;
  }
}
