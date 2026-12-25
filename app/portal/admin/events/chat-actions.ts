"use server";

// V2-6 Event-Chat Server-Actions.
//
// Spec (Nesip):
//   Q1 = b: Members = Admin + Manager + confirmed event_signups
//   Q2 = a: Manuell per Admin-Button (kein Auto-Create)
//   Q3 = a: Nach Event-Ende bleibt Chat offen
//   Q4 = a: Link auf Event-Detail (Admin + Creator-Sicht)

import { complete } from "./audience";
import { revalidatePath } from "next/cache";
import { createClient as createSrClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { writeAudit } from "@/lib/audit/log";

function admin() {
  return createSrClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

type Db = ReturnType<typeof admin>;
const unavailable = { ok: false, error: "Mitglieder konnten nicht vollständig geprüft werden. Bitte neu laden." };
const uncertain = { ok: false, error: "Chat oder Mitglieder nicht vollständig bestätigt. Bitte neu laden und den Abgleich prüfen." };

async function loadEventChatMembers(sb: Db, eventId: string) {
  const [staff, signups] = await Promise.all([
    complete((from, to) => sb.from("profiles").select("id", { count: "exact" })
      .in("role", ["admin", "manager"]).eq("status", "active")
      .order("id").range(from, to), row => row.id),
    complete((from, to) => sb.from("event_signups").select("creator_id", { count: "exact" })
      .eq("event_id", eventId).eq("status", "confirmed")
      .order("creator_id").range(from, to), row => row.creator_id),
  ]);
  if (!staff || !signups) return null;
  return new Set([...staff.map(p => p.id), ...signups.map(p => p.creator_id)]);
}

async function currentMembers(sb: Db, id: string) {
  const members = await complete((from, to) => sb.from("conversation_members")
    .select("profile_id", { count: "exact" }).eq("conversation_id", id)
    .order("profile_id").range(from, to), row => row.profile_id);
  return members && new Set(members.map(m => m.profile_id));
}

async function addMembers(sb: Db, id: string, owner: string | null, ids: string[], target: Set<string>) {
  const rows = ids.map(profile_id => ({
    conversation_id: id, profile_id, role: profile_id === owner ? "owner" : "member",
  }));
  const result = await sb.from("conversation_members").insert(rows, { count: "exact" });
  if (result.error || result.count !== ids.length) return false;
  const after = await currentMembers(sb, id);
  return !!after && [...target].every(pid => after.has(pid));
}

function refresh(eventId: string, chatId: string) {
  revalidatePath(`/portal/admin/events/${eventId}`);
  revalidatePath(`/portal/events/${eventId}`);
  revalidatePath(`/portal/admin/inbox/groups/${chatId}`);
  revalidatePath(`/portal/inbox/group/${chatId}`);
  revalidatePath("/portal/admin/inbox/groups");
  revalidatePath("/portal/inbox");
}

export async function createEventChat(
  eventId: string,
): Promise<{ ok: boolean; conversationId?: string; error?: string }> {
  try {
    const { profile } = await requireAdmin();
    if (!eventId) return { ok: false, error: "Event-ID fehlt." };

    const sb = admin();

    const { data: event, error: eventError } = await sb
      .from("events")
      .select("id, title, chat_conversation_id")
      .eq("id", eventId)
      .maybeSingle();
    if (eventError) return unavailable;
    if (!event) return { ok: false, error: "Event nicht gefunden." };
    if (event.chat_conversation_id) {
      return { ok: false, error: "Event hat bereits einen Chat.", conversationId: event.chat_conversation_id };
    }

    const memberIds = await loadEventChatMembers(sb, eventId);
    if (!memberIds?.has(profile.id)) return unavailable;

    // Conversation anlegen
    const title = `Event · ${event.title}`.slice(0, 120);
    const { data: conv, error: cErr } = await sb
      .from("conversations")
      .insert({ type: "group", title, created_by: profile.id })
      .select("id")
      .single();
    if (cErr || !conv?.id) return uncertain;

    // Nur ein Ersteller darf die leere Verknüpfung belegen. Vorher
    // erhält niemand über diese Aktion Zugriff auf eine zweite Gruppe.
    const link = await sb.from("events").update({ chat_conversation_id: conv.id })
      .eq("id", eventId).is("chat_conversation_id", null)
      .select("id,chat_conversation_id").maybeSingle();
    if (link.error) return uncertain;
    if (!link.data) {
      // Nur den eigenen, noch leeren und nachweislich nicht verknüpften Entwurf entfernen.
      const cleanup = await sb.from("conversations").delete({ count: "exact" })
        .eq("id", conv.id).eq("created_by", profile.id).is("last_message_at", null);
      if (cleanup.error || cleanup.count !== 1) return uncertain;
      return { ok: false, error: "Event wurde inzwischen geändert. Bitte neu laden." };
    }
    if (link.data.id !== eventId || link.data.chat_conversation_id !== conv.id) return uncertain;
    refresh(eventId, conv.id);
    // Bei Abbruch bleibt die eindeutige Verknüpfung bestehen. Ein manueller
    // Abgleich kann fehlende Mitglieder einschließlich des Besitzers ergänzen.
    if (!await addMembers(sb, conv.id, profile.id, [...memberIds], memberIds)) return uncertain;
    await writeAudit({
      actorId: profile.id,
      actorRole: profile.role,
      action: "event.chat.create",
      targetTable: "events",
      targetId: eventId,
      payload: { conversation_id: conv.id, member_count: memberIds.size },
    });
    return { ok: true, conversationId: conv.id };
  } catch {
    return uncertain;
  }
}

// Sync nach neuen confirmed-Signups: fehlende Member adden.
export async function syncEventChatMembers(
  eventId: string,
): Promise<{ ok: boolean; added?: number; error?: string }> {
  try {
    const { profile } = await requireAdmin();
    const sb = admin();

    const { data: event, error: eventError } = await sb
      .from("events")
      .select("id, chat_conversation_id")
      .eq("id", eventId)
      .maybeSingle();
    if (eventError) return unavailable;
    if (!event?.chat_conversation_id) {
      return { ok: false, error: "Event hat noch keinen Chat." };
    }

    const chatId = event.chat_conversation_id;
    const [target, current, group] = await Promise.all([
      loadEventChatMembers(sb, eventId),
      currentMembers(sb, chatId),
      sb.from("conversations").select("id,created_by").eq("id", chatId).eq("type", "group").maybeSingle(),
    ]);
    if (!target || !current || group.error || !group.data || group.data.id !== chatId) return unavailable;
    const missing = [...target].filter(id => !current.has(id));
    if (!missing.length) return { ok: true, added: 0 };
    const check = await sb.from("events").select("chat_conversation_id").eq("id", eventId).maybeSingle();
    if (check.error || check.data?.chat_conversation_id !== chatId) return unavailable;
    const saved = await addMembers(sb, chatId, group.data.created_by, missing, target);
    refresh(eventId, chatId);
    if (!saved) return uncertain;
    await writeAudit({
      actorId: profile.id,
      actorRole: profile.role,
      action: "event.chat.sync",
      targetTable: "events",
      targetId: eventId,
      payload: { added: missing.length, conversation_id: event.chat_conversation_id },
    });
    return { ok: true, added: missing.length };
  } catch {
    return uncertain;
  }
}
