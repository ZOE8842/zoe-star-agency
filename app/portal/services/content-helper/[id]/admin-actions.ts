"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createClient as createSsr } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { processContentReview } from "@/lib/analyse/worker";

async function requireAdmin() {
  const supabase = await createSsr();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Nicht eingeloggt.");
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (!profile || profile.role !== "admin") throw new Error("Nur Admin.");
  return supabase;
}

function admin() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

type Snapshot = {
  id: string;
  status: string;
  processingStartedAt: string | null;
  reviewedAt: string | null;
};

type Result = { ok: boolean; queued?: boolean; error?: string };
const conflict = { ok: false, error: "Stand geändert oder Quelle nicht mehr verfügbar. Bitte aktualisieren." };

async function transition(
  previous: Snapshot, target: "queued" | "submitted" | "in_review" | "reviewed", note?: string,
): Promise<Result> {
  try {
    const db = await requireAdmin();
    const { id, status, processingStartedAt, reviewedAt } = previous;
    if (!id || !["submitted", "in_review", "done", "reviewed", "failed"].includes(status)) return conflict;
    if (target === "submitted" && status !== "failed") return conflict;
    if (target === "reviewed" && status !== "in_review") return conflict;
    if (target === "in_review" && status === "in_review") return conflict;
    const worker = target === "queued" ? admin() : null;
    const now = new Date().toISOString();
    const fields = target === "reviewed"
      ? { summary: { text: note }, ai_provider: "manual", reviewed_at: now }
      : { processing_started_at: target === "in_review" ? now : null, reviewed_at: null };
    // Für den Statuswechsel gelten die Rechte der angemeldeten Sitzung.
    let query = db.from("content_reviews").update({ ...fields, status: target, error_message: null })
      .eq("id", id).eq("status", status);
    query = processingStartedAt === null ? query.is("processing_started_at", null)
      : query.eq("processing_started_at", processingStartedAt);
    query = reviewedAt === null ? query.is("reviewed_at", null) : query.eq("reviewed_at", reviewedAt);
    if (target === "queued") query = query.eq("kind", "image");
    if (target === "reviewed" || target === "in_review") {
      query = query.in("kind", ["video_file", "video_link", "profile"]);
    }
    if (target !== "reviewed") {
      query = query.or("video_storage_path.not.is.null,video_url.not.is.null");
    }
    const { data: saved, error } = await query.select("id, status").maybeSingle();
    if (error?.code === "ZCR01") {
      return { ok: false, error: "Für dieses Profil sind bereits fünf Anfragen offen." };
    }
    if (error || saved?.id !== id || saved.status !== target) return conflict;

    if (worker) {
      after(async () => {
        try {
          await processContentReview(worker, id);
        } catch {
          console.error("[content-helper] Hintergrundprüfung abgebrochen");
        }
      });
    }
    revalidatePath(`/portal/services/content-helper/${id}`);
    revalidatePath("/portal/services/content-helper");
    revalidatePath("/portal/admin/services/content-helper");
    revalidatePath("/portal");
    return { ok: true, queued: !!worker };
  } catch {
    return { ok: false, error: "Änderung nicht bestätigt. Bitte vor einem neuen Versuch aktualisieren." };
  }
}

export async function adminTriggerContentReview(previous: Snapshot) {
  return transition(previous, "queued");
}

export async function adminResetContentReview(previous: Snapshot) {
  return transition(previous, "submitted");
}

export async function adminSetInReview(previous: Snapshot) {
  return transition(previous, "in_review");
}

export async function adminMarkReviewed(previous: Snapshot, summaryText: string) {
  const note = typeof summaryText === "string" ? summaryText.trim() : "";
  if (!note || note.length > 4000) return { ok: false, error: "Bitte 1 bis 4000 Zeichen eingeben." };
  return transition(previous, "reviewed", note);
}
