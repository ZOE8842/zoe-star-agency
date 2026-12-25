import type { SupabaseClient } from "@supabase/supabase-js";

export async function openReviews(db: SupabaseClient, owner: string) {
  const { count, error } = await db.from("content_reviews")
    .select("id", { count: "exact", head: true })
    .eq("profile_id", owner)
    .in("status", ["submitted", "queued", "processing", "in_review"]);
  return error ? null : count;
}
