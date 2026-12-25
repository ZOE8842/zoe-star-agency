import type { SupabaseClient } from "@supabase/supabase-js";

export async function unreadMessages(db: SupabaseClient, userId: string) {
  const { count, error } = await db.from("messages")
    .select("id, message_reads()", { count: "exact", head: true })
    .or(`recipient_id.eq.${userId},recipient_group.eq.all_creators`)
    .or(`sender_id.neq.${userId},sender_id.is.null`)
    .eq("message_reads.reader_id", userId)
    .is("message_reads", null);
  return error ? null : count;
}

export async function unreadSystem(db: SupabaseClient, userId: string) {
  const { count, error } = await db.from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId).eq("status", "unread");
  return error ? null : count;
}
