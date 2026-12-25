"use server";

import { getAuthedProfile } from "@/lib/supabase/auth-helpers";
import { createClient as createSrvClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";

const failed = { error: "Bestätigung nicht gespeichert oder nicht überprüfbar. Bitte neu laden." };
type Auth = Awaited<ReturnType<typeof getAuthedProfile>>;

async function confirm({ supabase, profile }: Auth, messageId: string, conversationId?: string) {
  // Bereits erfasste Lese- und Bestätigungszeiten auch bei parallelen Klicks erhalten.
  const key = { message_id: messageId, reader_id: profile.id };
  const now = new Date().toISOString();
  const inserted = await supabase.from("message_reads")
    .upsert({ ...key, read_at: now, acknowledged_at: now },
      { onConflict: "message_id,reader_id", ignoreDuplicates: true });
  if (inserted.error) return failed;
  const changed = await supabase.from("message_reads").update({ acknowledged_at: now })
    .match(key).is("acknowledged_at", null);
  if (changed.error) return failed;
  const saved = await supabase.from("message_reads").select("acknowledged_at").match(key).maybeSingle();
  if (saved.error || !saved.data?.acknowledged_at) return failed;

  try {
    revalidatePath(conversationId ? `/portal/inbox/group/${conversationId}` : `/portal/inbox/${messageId}`);
    revalidatePath("/portal/inbox");
  } catch {
    // Die gespeicherte Bestätigung ist schon geprüft.
  }
  return { success: true };
}

export async function acknowledgeMessage(messageId: string) {
  const auth = await getAuthedProfile();
  const { supabase, profile } = auth;
  const result = await supabase.from("messages").select("id,recipient_id,recipient_group,sender_id,requires_ack")
    .eq("id", messageId).is("conversation_id", null).maybeSingle();
  const msg = result.data;
  if (result.error || !msg?.requires_ack || msg.sender_id === profile.id ||
      (msg.recipient_id !== profile.id && msg.recipient_group !== "all_creators")) return failed;
  return confirm(auth, messageId);
}

export async function acknowledgeGroupMessage(messageId: string, conversationId: string) {
  const auth = await getAuthedProfile();
  const { profile } = auth;
  const admin = createSrvClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  if (profile.role !== "admin" && profile.role !== "manager") {
    const member = await admin.from("conversation_members").select("id")
      .eq("conversation_id", conversationId).eq("profile_id", profile.id).maybeSingle();
    if (member.error || !member.data) return failed;
  }
  const msg = await admin.from("messages").select("id,sender_id,requires_ack")
    .eq("id", messageId).eq("conversation_id", conversationId).maybeSingle();
  if (msg.error || !msg.data?.requires_ack || msg.data.sender_id === profile.id) return failed;
  return confirm(auth, messageId, conversationId);
}
