"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ownContentFile } from "@/lib/services/content-file";
import { contentAccess } from "@/lib/services/content-access";
import { openReviews } from "./open";
import { assertSafeUrl } from "@/lib/security/safe-fetch";

interface SubmitInput {
  kind: "video_link" | "video_file" | "image" | "profile";
  source_url?: string;
  video_storage_path?: string;
  manual_note?: string;
}

const ALLOWED_KINDS = ["video_link", "video_file", "image", "profile"] as const;
const limitMessage = "Du hast bereits 5 offene Anfragen. Bitte warte, bis eine abgeschlossen ist.";

function trim(v: string | undefined, max: number): string | null {
  if (!v) return null;
  const t = v.trim();
  return t.length === 0 ? null : t.slice(0, max);
}

export async function submitContent(input: SubmitInput): Promise<{ ok: boolean; id?: string; error?: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Nicht eingeloggt." };
  if (!(await contentAccess(supabase, user.id))) {
    return { ok: false, error: "Kein Zugriff auf den Content-Helfer." };
  }

  if (!input || !ALLOWED_KINDS.includes(input.kind)) {
    return { ok: false, error: "Kind ungueltig." };
  }

  if ([input.source_url, input.video_storage_path, input.manual_note].some(v =>
      v != null && (typeof v !== "string" || v.trim().length > 500))) {
    return { ok: false, error: "Eingaben ungültig oder länger als 500 Zeichen." };
  }
  const source_url = trim(input.source_url, 500);
  const video_storage_path = trim(input.video_storage_path, 500);
  const manual_note = trim(input.manual_note, 500);

  const file = input.kind === "image" || input.kind === "video_file";
  if (file ? source_url || !ownContentFile(user.id, input.kind, video_storage_path) : !source_url || video_storage_path) {
    return { ok: false, error: "Bitte die passende Datei oder den passenden Link angeben." };
  }
  if (source_url) {
    // SSRF-Schutz: blockiert nicht-https, private-IPs, link-local,
    // metadata-Endpoints, .local/.internal.
    const safe = assertSafeUrl(source_url);
    if (!safe.ok) {
      return { ok: false, error: `Link ungueltig: ${safe.error}` };
    }
  }

  // Rate-Limit: max 5 offene Jobs pro Creator
  const openJobs = await openReviews(supabase, user.id);
  if (openJobs === null) return { ok: false, error: "Offene Anfragen konnten nicht geprüft werden." };
  if (openJobs >= 5) return { ok: false, error: limitMessage };

  const { data, error } = await supabase
    .from("content_reviews")
    .insert({
      profile_id: user.id,
      kind: input.kind,
      source_url,
      // Migration 0056 verlangt auch bei einer offenen Profilprüfung
      // eine Quelle im bisherigen URL- oder Dateifeld.
      video_url: source_url,
      video_storage_path,
      manual_note,
      status: "submitted",
    })
    .select("id")
    .single();

  if (error?.code === "ZCR01") return { ok: false, error: limitMessage };
  if (error || !data?.id) return { ok: false, error: "Speichern nicht bestätigt. Bitte zuerst den Verlauf prüfen." };

  revalidatePath("/portal/admin/services/content-helper");

  revalidatePath("/portal/services/content-helper");
  revalidatePath(`/portal/services/content-helper/${data.id}`);
  return { ok: true, id: data.id };
}
