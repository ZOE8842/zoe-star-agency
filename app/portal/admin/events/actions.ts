"use server";

import { profileIds, saveEventEdit, validateNewProfiles, type PreviousAudience } from "./save-event";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireManagerOrAdmin } from "@/lib/supabase/auth-helpers";
import { createClient as createSrClient } from "@supabase/supabase-js";
import { writeAudit } from "@/lib/audit/log";

const CATEGORIES = ["live", "battle", "ranking", "special", "announcement"] as const;
// event_status-Enum in DB: draft / open / closed / archived
// "completed" wurde frueher hier irrtuemlich verwendet → Insert-Failure
const STATUSES = ["draft", "open", "closed", "archived"] as const;
const SOURCES = ["agency", "tiktok"] as const;

type EventInput = {
  title: string;
  description?: string | null;
  category: string;
  source: string;
  start_at: string; // ISO
  end_at?: string | null;
  max_participants?: number | null;
  prize_description?: string | null;
  registration_url?: string | null;
  rules?: string | null;
  cover_image_url?: string | null;
  status: string;
  visibility_mode?: "all" | "selected";
  allowed_profile_ids?: string[];
  requires_registration?: boolean | string;
  target_categories?: string[];
  target_languages?: string[];
};

// Defensive Boolean-Normalisierung. RSC-Server-Action-Boundary kann
// boolean false in seltenen Faellen als string "false" oder undefined
// durchreichen. Wir nehmen explizit nur EINEN Code-Pfad fuer false.
function normalizeRequiresRegistration(v: boolean | string | undefined): boolean {
  if (v === false || v === "false" || v === "off" || v === "no" || v === "0") return false;
  return true; // default true (Anmeldung erforderlich)
}

// Trim string-Array, leere Strings raus, undefined/null → null (keine Filter).
function normalizeStringArray(v: string[] | undefined | null): string[] | null {
  if (!Array.isArray(v)) return null;
  const cleaned = v.map((s) => (typeof s === "string" ? s.trim() : "")).filter((s) => s.length > 0);
  return cleaned.length === 0 ? null : cleaned;
}

function admin() {
  return createSrClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

function validate(input: EventInput): string | null {
  if (input.visibility_mode !== "all" && input.visibility_mode !== "selected") {
    return "Sichtbarkeit fehlt oder ist ungültig.";
  }
  if (!input.title || input.title.trim().length < 2) return "Titel zu kurz.";
  if (input.title.length > 200) return "Titel zu lang.";
  if (!(CATEGORIES as readonly string[]).includes(input.category)) return "Kategorie ungueltig.";
  if (!(SOURCES as readonly string[]).includes(input.source)) return "Source ungueltig.";
  if (!(STATUSES as readonly string[]).includes(input.status)) return "Status ungueltig.";
  if (!input.start_at) return "Start-Datum erforderlich.";
  const start = new Date(input.start_at);
  if (isNaN(start.getTime())) return "Start-Datum ungueltig.";
  if (input.end_at) {
    const end = new Date(input.end_at);
    if (isNaN(end.getTime())) return "End-Datum ungueltig.";
    if (end.getTime() <= start.getTime()) return "End-Datum muss nach Start liegen.";
  }
  if (input.registration_url && !/^https?:\/\//i.test(input.registration_url)) {
    return "Registration-URL muss mit http(s) beginnen.";
  }
  // registration_url ist auch für TikTok-Events optional (User-Feedback 22.05).
  if (input.cover_image_url && !/^https?:\/\//i.test(input.cover_image_url)) {
    return "Cover-URL muss mit http(s) beginnen.";
  }
  if (input.max_participants !== null && input.max_participants !== undefined) {
    if (!Number.isInteger(input.max_participants) || input.max_participants < 1 || input.max_participants > 10_000) {
      return "Max-Participants ausserhalb 1-10000.";
    }
  }
  return null;
}

export async function adminCreateEvent(
  input: EventInput,
): Promise<{ ok: boolean; id?: string; error?: string }> {
  try {
    const { profile } = await requireManagerOrAdmin();
    const err = validate(input);
    if (err) return { ok: false, error: err };

    const visibility = input.visibility_mode!;
    const allowedIds = visibility === "selected" ? profileIds(input.allowed_profile_ids) : [];
    if (!allowedIds || (visibility === "selected" && !allowedIds.length)) {
      return { ok: false, error: "Bitte mindestens ein gültiges Creator-Profil auswählen." };
    }

    const sb = admin();
    const invalid = await validateNewProfiles(sb, allowedIds);
    if (invalid) return { ok: false, error: invalid };
    const { data, error } = await sb
      .from("events")
      .insert({
        title: input.title.trim(),
        description: input.description?.trim() || null,
        category: input.category,
        source: input.source,
        start_at: input.start_at,
        end_at: input.end_at || null,
        max_participants: input.max_participants ?? null,
        prize_description: input.prize_description?.trim() || null,
        registration_url: input.registration_url?.trim() || null,
        rules: input.rules?.trim() || null,
        cover_image_url: input.cover_image_url?.trim() || null,
        status: input.status,
        visibility_mode: visibility,
        requires_registration: normalizeRequiresRegistration(input.requires_registration),
        target_categories: normalizeStringArray(input.target_categories),
        target_languages: normalizeStringArray(input.target_languages),
        created_by: profile.id,
      })
      .select("id")
      .single();

    if (error || !data?.id) return { ok: false, error: "Anlegen nicht bestätigt. Bitte Eventliste prüfen." };

    if (allowedIds.length) {
      const allowRows = allowedIds.map(profile_id => ({ event_id: data.id, profile_id }));
      const saved = await sb.from("event_allowed_profiles").insert(allowRows, { count: "exact" });
      if (saved.error || saved.count !== allowedIds.length) {
        const cleanup = await sb.from("events").delete().eq("id", data.id)
          .eq("created_by", profile.id).eq("visibility_mode", "selected").select("id").single();
        revalidatePath("/portal/admin/events");
        revalidatePath("/portal/events");
        return { ok: false, error: cleanup.error || cleanup.data?.id !== data.id
          ? "Auswahl und Rücknahme nicht bestätigt. Bitte vor einem neuen Versuch die Eventliste prüfen."
          : "Auswahl nicht gespeichert. Das Anlegen wurde zurückgenommen." };
      }
    }

    revalidatePath("/portal/admin/events");
    revalidatePath("/portal/events");
    await writeAudit({
      actorId: profile.id,
      actorRole: profile.role,
      action: "event.create",
      targetTable: "events",
      targetId: data.id,
      payload: { title: input.title, source: input.source, status: input.status, visibility },
    });
    return { ok: true, id: data.id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Fehler" };
  }
}

export async function adminUpdateEvent(
  id: string,
  input: EventInput,
  previous: PreviousAudience,
): Promise<{ ok: boolean; error?: string; verified_requires_registration?: boolean }> {
  try {
    const { profile } = await requireManagerOrAdmin();
    const err = validate(input);
    if (err) return { ok: false, error: err };

    const visibility = input.visibility_mode!;
    const allowedIds = visibility === "selected" ? profileIds(input.allowed_profile_ids) : [];
    if (!allowedIds || (visibility === "selected" && !allowedIds.length)) {
      return { ok: false, error: "Bitte mindestens ein gültiges Creator-Profil auswählen." };
    }

    const sb = admin();
    const updatePayload = {
      title: input.title.trim(),
      description: input.description?.trim() || null,
      category: input.category,
      source: input.source,
      start_at: input.start_at,
      end_at: input.end_at || null,
      max_participants: input.max_participants ?? null,
      prize_description: input.prize_description?.trim() || null,
      registration_url: input.registration_url?.trim() || null,
      rules: input.rules?.trim() || null,
      cover_image_url: input.cover_image_url?.trim() || null,
      status: input.status,
      visibility_mode: visibility,
      requires_registration: normalizeRequiresRegistration(input.requires_registration),
      target_categories: normalizeStringArray(input.target_categories),
      target_languages: normalizeStringArray(input.target_languages),
    };
    const failure = await saveEventEdit(sb, id, previous, allowedIds, updatePayload);
    revalidatePath("/portal/admin/events");
    revalidatePath(`/portal/admin/events/${id}`);
    revalidatePath("/portal/events");
    revalidatePath(`/portal/events/${id}`);
    if (failure) return { ok: false, error: failure };
    await writeAudit({
      actorId: profile.id,
      actorRole: profile.role,
      action: "event.update",
      targetTable: "events",
      targetId: id,
      payload: {
        title: input.title,
        status: input.status,
        visibility,
        requires_registration: updatePayload.requires_registration,
      },
    });
    return {
      ok: true,
      verified_requires_registration: updatePayload.requires_registration,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Fehler" };
  }
}

export async function adminSetEventStatus(
  id: string,
  status: string,
  previous: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { profile } = await requireManagerOrAdmin();
    if (!(STATUSES as readonly string[]).includes(status)) return { ok: false, error: "Status ungueltig." };
    const sb = admin();
    const { data, error } = await sb.from("events").update({ status }).eq("id", id)
      .eq("status", previous).select("id,status").single();
    if (error || data?.id !== id || data.status !== status) {
      return { ok: false, error: "Statusänderung nicht bestätigt. Bitte neu laden." };
    }
    revalidatePath("/portal/admin/events");
    revalidatePath(`/portal/admin/events/${id}`);
    revalidatePath("/portal/events");
    revalidatePath(`/portal/events/${id}`);
    await writeAudit({
      actorId: profile.id,
      actorRole: profile.role,
      action: "event.status",
      targetTable: "events",
      targetId: id,
      payload: { status },
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Fehler" };
  }
}

export async function adminCreateEventAndRedirect(input: EventInput): Promise<{ ok: boolean; error?: string }> {
  const r = await adminCreateEvent(input);
  if (!r.ok) return r;
  redirect("/portal/admin/events");
}

// Hard-Delete. event_signups + event_allowed_profiles cascaden via FK
// on delete cascade — manueller Cleanup nicht noetig. Storage-Cover bleibt
// erstmal liegen (Bucket-Pfade sind anonym, kein Stress).
export async function adminDeleteEvent(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { profile } = await requireAdmin();
    if (!id || typeof id !== "string") return { ok: false, error: "Ungueltige Event-ID." };
    const sb = admin();
    const { data, error } = await sb.from("events").delete().eq("id", id).select("id").single();
    if (error || data?.id !== id) return { ok: false, error: "Löschen nicht bestätigt. Bitte neu laden." };
    revalidatePath("/portal/admin/events");
    revalidatePath("/portal/admin/events/" + id);
    revalidatePath("/portal/events");
    revalidatePath("/portal/events/" + id);
    await writeAudit({
      actorId: profile.id,
      actorRole: profile.role,
      action: "event.delete",
      targetTable: "events",
      targetId: id,
      payload: {},
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Fehler" };
  }
}
