import type { SupabaseClient } from "@supabase/supabase-js";

// Dieselbe laufende Challenge auf der Startseite und am Sprungziel.
export function currentChallenge(db: SupabaseClient, nowIso: string) {
  return db.from("academy_challenges")
    .select("id, title, description, reward_label, starts_at, ends_at")
    .eq("is_active", true)
    .lte("starts_at", nowIso)
    .or(`ends_at.gt.${nowIso},ends_at.is.null`)
    .order("starts_at", { ascending: false }).order("id")
    .limit(1).maybeSingle();
}
