"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createClient as createSsr } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { processContentReview } from "@/lib/analyse/worker";
import { contentSource } from "@/lib/services/content-file";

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
  // A6: Quelle, die die Seite gesehen hat. Die Aenderung gilt nur, wenn die Zeile noch genau diese Quelle hat.
  kind?: string;
  owner?: string;
  path?: string | null;
  url?: string | null;
};

type Result = { ok: boolean; queued?: boolean; error?: string };
const conflict = { ok: false, error: "Stand geändert oder Quelle nicht mehr verfügbar. Bitte aktualisieren." };
const noSource = { ok: false, error: "Keine gültige Quelle (Datei entfernt oder Link ungültig). Aktion nicht möglich." };
const BUCKET = "creator-content";

// A6: Datei muss real im Speicher liegen (Suche im Ordner des Eigentuemers, exakter Name).
async function fileExists(db: Awaited<ReturnType<typeof createSsr>>, path: string): Promise<boolean> {
  const [folder, name] = path.split("/");
  try {
    const { data, error } = await db.storage.from(BUCKET).list(folder, { search: name, limit: 100 });
    return !error && Array.isArray(data) && data.some((f) => f.name === name);
  } catch {
    return false;
  }
}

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
    // A6: alles ausser dem Speichern eines Ergebnisses braucht eine reale Datei bzw. einen gueltigen Link
    let source: { path?: string; url?: string } | null = null;
    if (target !== "reviewed") {
      const s = previous.kind && previous.owner
        ? contentSource({ profile_id: previous.owner, kind: previous.kind, video_storage_path: previous.path ?? null,
          video_url: previous.url ?? null })
        : null;
      if (!s || !s.ok) return noSource;
      if (s.path && !(await fileExists(db, s.path))) return noSource;
      source = s;
    }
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
    if (source) {
      // an genau die gepruefte Quelle und den Eigentuemer binden (sonst Konflikt)
      query = query.eq("profile_id", previous.owner as string).eq("kind", previous.kind as string);
      query = source.path ? query.eq("video_storage_path", source.path) : query.eq("video_url", source.url as string);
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
