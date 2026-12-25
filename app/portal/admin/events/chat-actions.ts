"use server";

// Nur auf manuellen Admin-Aufruf. Die Gruppe bleibt auch nach Event-Ende bestehen.
// Anlage, Event-Link und Mitgliedschaften sind eine Transaktion, siehe event_chat_atomar.
import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { writeAudit } from "@/lib/audit/log";

type Result = { ok: boolean; conversationId?: string; added?: number; error?: string };
const uncertain: Result = {
  ok: false,
  error: "Keine vollständige Bestätigung. Bitte zuerst den Stand des Event-Chats neu laden.",
};
const conflict: Result = { ok: false, error: "Der Event-Chat hat sich geändert. Bitte neu laden." };
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function refresh(eventId: string, chatId: string) {
  revalidatePath(`/portal/admin/events/${eventId}`);
  revalidatePath(`/portal/events/${eventId}`);
  revalidatePath(`/portal/admin/inbox/groups/${chatId}`);
  revalidatePath(`/portal/inbox/group/${chatId}`);
  revalidatePath("/portal/admin/inbox/groups");
  revalidatePath("/portal/inbox");
}

async function changeChat(eventId: string, expected: string | null): Promise<Result> {
  const { profile } = await requireAdmin();
  if (typeof eventId !== "string" || !idPattern.test(eventId) ||
      (expected !== null && (typeof expected !== "string" || !idPattern.test(expected)))) return conflict;
  const create = expected === null;
  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await db.rpc("event_chat_atomar", {
      p_event: eventId, p_admin: profile.id, p_erwarteter_chat: expected,
    });
    if (error) return uncertain;
    if (data?.status === "conflict") return conflict;
    if (data?.status !== "ok" || data.event_id !== eventId.toLowerCase() ||
        data.created !== create || typeof data.conversation_id !== "string" ||
        !idPattern.test(data.conversation_id) || (!create && data.conversation_id !== expected.toLowerCase()) ||
        !Number.isSafeInteger(data.added) || data.added < (create ? 1 : 0)) return uncertain;

    const chatId: string = data.conversation_id;
    if (data.added > 0) {
      await writeAudit({
        actorId: profile.id,
        actorRole: profile.role,
        action: create ? "event.chat.create" : "event.chat.sync",
        targetTable: "events",
        targetId: eventId,
        payload: create ? { conversation_id: chatId, member_count: data.added }
          : { conversation_id: chatId, added: data.added },
      });
    }
    refresh(eventId, chatId);
    return { ok: true, conversationId: chatId, added: data.added };
  } catch {
    // Bei unklarer Antwort keinen zweiten Schreibweg und keine Löschung starten.
    return uncertain;
  }
}

export async function createEventChat(eventId: string): Promise<Result> {
  return changeChat(eventId, null);
}

export async function syncEventChatMembers(eventId: string, expectedChatId: string): Promise<Result> {
  if (!expectedChatId) return conflict;
  return changeChat(eventId, expectedChatId);
}
