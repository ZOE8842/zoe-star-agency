"use server";

// Phase D · Gruppen-Conversations.
// Direct-Messages bleiben unveraendert (subject-basiert via messages-Tabelle).
// Gruppen laufen via conversations + conversation_members + messages.conversation_id.

import { revalidatePath } from "next/cache";
import { createClient as createSsr } from "@/lib/supabase/server";
import { createClient as createSr } from "@supabase/supabase-js";
import { writeAudit } from "@/lib/audit/log";

// V1.7: Events sind ein eigenes System (events-Tabelle). Inbox-Conversations
// haben nur noch group + channel als Typen fuer neue Eintraege. Bestehende
// type='event'-Rows in conversations bleiben sichtbar (RLS unveraendert).
type ConvType = "group" | "channel";

function admin() {
  return createSr(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

async function requireAdminOrManager(conversationId?: string) {
  const supabase = await createSsr();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Nicht eingeloggt.");
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (!profile || (profile.role !== "admin" && profile.role !== "manager")) {
    throw new Error("Nur Admin/Manager.");
  }
  // Neue Gruppen erhalten den Ersteller automatisch als Mitglied. In bestehenden
  // Gruppen darf sich ein fremder Manager nicht selbst hinzufügen.
  if (profile.role === "manager" && conversationId !== undefined) {
    const membership = await supabase.from("conversation_members").select("id")
      .eq("conversation_id", conversationId).eq("profile_id", user.id).maybeSingle();
    if (membership.error || !membership.data) throw new Error("Kein Zugriff.");
  }
  return { user, role: profile.role as string };
}

async function requireConversationMember(conversationId: string) {
  const supabase = await createSsr();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Nicht eingeloggt.");
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  const profileRole = profile?.role ?? "creator";
  const { data: member, error } = await supabase
    .from("conversation_members")
    .select("id, role")
    .eq("conversation_id", conversationId)
    .eq("profile_id", user.id)
    .maybeSingle();
  if (profileRole !== "admin" && (error || !member)) throw new Error("Kein Zugriff.");
  return { user, profileRole };
}

const invalidSelection = { ok: false, error: "Mitgliederauswahl nicht mehr verfügbar. Bitte neu laden." };
const memberChangeFailed = { ok: false, error: "Änderung nicht bestätigt. Bitte die Mitgliederliste neu laden." };
const profileKey = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function activeProfiles(sb: ReturnType<typeof admin>, ids: string[]) {
  if (!ids.length || ids.some(id => typeof id !== "string" || !profileKey.test(id))) return false;
  for (let i = 0; i < ids.length; i += 60) {
    const group = ids.slice(i, i + 60);
    const result = await sb.from("profiles").select("id", { count: "exact", head: true })
      .in("role", ["creator", "manager", "admin"]).eq("status", "active").in("id", group);
    if (result.error || result.count !== group.length) return false;
  }
  return true;
}

async function isGroup(sb: ReturnType<typeof admin>, id: string) {
  const result = await sb.from("conversations").select("type").eq("id", id).maybeSingle();
  return !result.error && result.data && ["group", "channel", "event"].includes(result.data.type);
}

function refreshMembers(id: string) {
  revalidatePath(`/portal/admin/inbox/groups/${id}`);
  revalidatePath(`/portal/inbox/group/${id}`);
  revalidatePath("/portal/inbox");
}

export async function createGroupConversation(input: {
  title: string;
  type: ConvType;
  memberIds: string[];
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  const TAG = "[createGroupConversation]";
  try {
    const { user, role } = await requireAdminOrManager();

    if (!input.title || input.title.trim().length < 2) {
      return { ok: false, error: "Titel zu kurz." };
    }
    if (input.title.length > 120) return { ok: false, error: "Titel zu lang." };
    if (!["group", "channel"].includes(input.type)) {
      return { ok: false, error: "Ungueltiger Typ." };
    }
    const rawIds: string[] = Array.isArray(input.memberIds)
      ? input.memberIds
      : typeof input.memberIds === "string"
      ? [input.memberIds]
      : [];
    if (rawIds.some(id => typeof id !== "string" || !profileKey.test(id))) return invalidSelection;
    const memberIds = [...new Set([...rawIds.map(id => id.toLowerCase()), user.id])];

    if (memberIds.length < 2) {
      return { ok: false, error: `Mindestens ein weiteres Mitglied noetig (erhalten: ${rawIds.length} input ids).` };
    }

    const sb = admin();
    if (!await activeProfiles(sb, memberIds)) return invalidSelection;
    const { data: conv, error: cErr } = await sb
      .from("conversations")
      .insert({
        type: input.type,
        title: input.title.trim(),
        created_by: user.id,
      })
      .select("id")
      .single();
    if (cErr || !conv?.id) {
      console.error(TAG, "conversation insert failed:", cErr);
      return { ok: false, error: cErr?.message ?? "Insert fehlgeschlagen." };
    }

    const memberRows = memberIds.map((pid) => ({
      conversation_id: conv.id,
      profile_id: pid,
      role: pid === user.id ? "owner" : "member",
    }));

    const inserted = await sb.from("conversation_members").insert(memberRows, { count: "exact" });
    if (inserted.error || inserted.count !== memberRows.length) {
      // Bei einem Transportfehler kann die gesamte Anlage schon gespeichert sein.
      // Nur eine nachweislich leere neue Gruppe zurücknehmen.
      const current = await sb.from("conversation_members").select("id", { count: "exact", head: true })
        .eq("conversation_id", conv.id);
      if (!current.error && current.count === 0) {
        const removed = await sb.from("conversations").delete({ count: "exact" })
          .eq("id", conv.id).eq("created_by", user.id).is("last_message_at", null);
        if (!removed.error && removed.count === 1) {
          return { ok: false, error: "Mitglieder konnten nicht gespeichert werden. Anlage zurückgenommen." };
        }
      }
      revalidatePath("/portal/admin/inbox/groups");
      return { ok: false, error: "Anlage unbestätigt. Bitte vor einem neuen Versuch die Gruppenliste prüfen." };
    }

    revalidatePath("/portal/admin/inbox/groups");
    revalidatePath("/portal/inbox");
    await writeAudit({
      actorId: user.id,
      actorRole: role,
      action: "conversation.create",
      targetTable: "conversations",
      targetId: conv.id,
      payload: { type: input.type, title: input.title.trim(), memberCount: memberIds.length },
    });
    return { ok: true, id: conv.id };
  } catch (e) {
    console.error(TAG, "exception:", e);
    return { ok: false, error: e instanceof Error ? e.message : "Fehler" };
  }
}

export async function addConversationMember(
  conversationId: string,
  profileId: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { user, role } = await requireAdminOrManager(conversationId);
    const sb = admin();
    if (!await isGroup(sb, conversationId) || !await activeProfiles(sb, [profileId])) return invalidSelection;
    const result = await sb.from("conversation_members")
      .insert({ conversation_id: conversationId, profile_id: profileId, role: "member" }, { count: "exact" });
    if (result.error?.code === "23505") {
      return { ok: false, error: "Profil ist bereits Mitglied. Bitte die Liste neu laden." };
    }
    if (result.error || result.count !== 1) return memberChangeFailed;
    refreshMembers(conversationId);
    await writeAudit({
      actorId: user.id,
      actorRole: role,
      action: "conversation.member.add",
      targetTable: "conversation_members",
      targetId: `${conversationId}:${profileId}`,
      payload: { conversation_id: conversationId, profile_id: profileId },
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Fehler" };
  }
}

export async function removeConversationMember(
  conversationId: string,
  profileId: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { user, role } = await requireAdminOrManager(conversationId);
    const sb = admin();
    if (!await isGroup(sb, conversationId)) return memberChangeFailed;
    const result = await sb.from("conversation_members")
      .delete({ count: "exact" })
      .eq("conversation_id", conversationId)
      .eq("profile_id", profileId)
      .neq("role", "owner");
    if (result.error || result.count !== 1) return memberChangeFailed;
    refreshMembers(conversationId);
    await writeAudit({
      actorId: user.id,
      actorRole: role,
      action: "conversation.member.remove",
      targetTable: "conversation_members",
      targetId: `${conversationId}:${profileId}`,
      payload: { conversation_id: conversationId, profile_id: profileId },
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Fehler" };
  }
}

export async function sendToConversation(input: {
  conversationId: string;
  body: string;
  /** Channel-Posts mit requires_ack: Empfaenger sehen einen "Bestaetigen"-Button. */
  requires_ack?: boolean;
}): Promise<{ ok: boolean; id?: string; warning?: string; error?: string }> {
  try {
    const { user, profileRole } = await requireConversationMember(input.conversationId);
    const body = input.body.trim();
    if (body.length < 1) return { ok: false, error: "Nachricht zu kurz." };
    if (body.length > 5000) return { ok: false, error: "Nachricht zu lang." };

    const sb = admin();

    // Channel-Write-Permission: nur Admin/Manager duerfen in Channels schreiben.
    // Gruppen + Events: alle Mitglieder duerfen schreiben.
    const { data: convMeta } = await sb
      .from("conversations")
      .select("type")
      .eq("id", input.conversationId)
      .maybeSingle();
    if (!convMeta || !["group", "channel", "event"].includes(convMeta.type)) return { ok: false, error: "Conversation nicht gefunden." };
    if (convMeta.type === "channel" && profileRole !== "admin" && profileRole !== "manager") {
      return { ok: false, error: "In Channels schreiben nur Admin/Manager." };
    }
    const subject = body.length > 60 ? `${body.slice(0, 57)}...` : body;
    const nowIso = new Date().toISOString();
    // requires_ack nur fuer Channel-Posts und nur fuer Staff erlauben.
    const requiresAck =
      !!input.requires_ack
      && convMeta.type === "channel"
      && (profileRole === "admin" || profileRole === "manager");

    const { data: msg, error: mErr } = await sb
      .from("messages")
      .insert({
        sender_id: user.id,
        conversation_id: input.conversationId,
        subject,
        body,
        category: "general",
        sent_at: nowIso,
        requires_ack: requiresAck,
      })
      .select("id")
      .single();
    if (mErr || !msg?.id) {
      return { ok: false, error: "Versand nicht bestätigt. Bitte vor einem neuen Versuch den Verlauf prüfen." };
    }

    // Die Nachricht ist gespeichert. Nacharbeiten dürfen weder einen zweiten
    // Versand nahelegen noch bei überholten Antworten die Zeit zurücksetzen.
    const warning = "Nachricht gespeichert. Die Übersicht ist möglicherweise noch nicht aktuell.";
    let incomplete = false;
    try {
      const [group, member] = await Promise.all([
        sb.from("conversations").update({ last_message_at: nowIso })
          .eq("id", input.conversationId)
          .or(`last_message_at.is.null,last_message_at.lt.${nowIso}`),
        sb.from("conversation_members").update({ last_read_at: nowIso })
          .eq("conversation_id", input.conversationId).eq("profile_id", user.id)
          .or(`last_read_at.is.null,last_read_at.lt.${nowIso}`),
      ]);
      incomplete = !!(group.error || member.error);
    } catch {
      incomplete = true;
    }
    try {
      revalidatePath(`/portal/inbox/group/${input.conversationId}`);
      revalidatePath("/portal/inbox");
      revalidatePath("/portal/admin/inbox/groups");
      revalidatePath(`/portal/admin/inbox/groups/${input.conversationId}`);
    } catch {
      incomplete = true;
    }
    return incomplete ? { ok: true, id: msg.id, warning } : { ok: true, id: msg.id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Fehler" };
  }
}

export async function markConversationRead(
  conversationId: string,
  newestDisplayedAt: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const supabase = await createSsr();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: "Nicht eingeloggt." };
    // Keine nach der Abfrage eingetroffene Nachricht mitlesen. Auch eine
    // verspätete Antwort darf einen aktuelleren Lesestand nicht zurücksetzen.
    const ms = Date.parse(newestDisplayedAt);
    if (!Number.isFinite(ms) || ms > Date.now()) return { ok: false, error: "Ungültiger Lesestand." };
    const through = new Date(ms).toISOString();
    const sb = admin();
    const { error } = await sb
      .from("conversation_members")
      .update({ last_read_at: through })
      .eq("conversation_id", conversationId)
      .eq("profile_id", user.id)
      .or(`last_read_at.is.null,last_read_at.lt.${through}`);
    if (error) return { ok: false, error: "Lesestand nicht bestätigt." };
    // Inbox-Liste + Bell-Indicator revalidieren — Unread-Badge geht weg.
    // revalidatePath kann aus Server-Component-Render werfen → try/catch.
    try {
      revalidatePath("/portal/inbox");
      revalidatePath(`/portal/inbox/group/${conversationId}`);
    } catch {
      /* ignore */
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Fehler" };
  }
}
