import type { SupabaseClient } from "@supabase/supabase-js";

export async function openMatches(db: SupabaseClient, id: string) {
  const { count, error } = await db.from("match_requests")
    .select("id", { head: true, count: "exact" })
    .eq("profile_id", id)
    .in("status", ["requested", "in_review", "partner_found"]);
  return error ? null : count;
}
