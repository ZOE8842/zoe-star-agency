"use server";

import { getAuthedProfile } from "@/lib/supabase/auth-helpers";
import { createClient as createSrvClient, type SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { createNotification } from "@/lib/notifications/center";
import { attachmentOwner } from "@/lib/inbox/attachment-path";

interface SendArgs {
  recipientId?: string;
  recipientGroup?: "all_creators";
  subject: string;
  body: string;
  attachments?: string[];
}

export async function sendMessage({ recipientId, recipientGroup, subject, body, attachments }: SendArgs) {
  // Gleiche Portalpause und Anmeldung wie in der Inbox. Die Action kann auch
  // ausserhalb der Seite aufgerufen werden, daher keine Onboarding-Ausnahmen.
  const { supabase, user, profile } = await getAuthedProfile();
  const denied = { error: "Versand an diese Auswahl nicht möglich. Bitte Postfach neu laden." };
  const staff = profile.role === "admin" || profile.role === "manager";
  if (profile.id !== user.id || profile.status !== "active" ||
      (!staff && (profile.role !== "creator" || profile.onboarding_completed !== true))) {
    return denied;
  }
  if (recipientGroup !== undefined) {
    if (!staff || recipientGroup !== "all_creators" || recipientId !== undefined) return denied;
  } else if (typeof recipientId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(recipientId) ||
             recipientId === user.id) {
    return denied;
  }
  if (attachments !== undefined && (!Array.isArray(attachments) ||
      attachments.some(path => attachmentOwner(path) !== user.id))) {
    return { error: "Anhang ungültig. Bitte erneut hochladen." };
  }

  // Subject ist optional — wenn leer, nehmen wir die ersten ~40 Zeichen
  // aus dem Body als Preview-Subject. Body bleibt Pflicht.
  if (body.trim().length < 2) {
    return { error: "Nachricht zu kurz." };
  }
  if (body.length > 5000) {
    return { error: "Nachricht zu lang." };
  }
  let effectiveSubject = subject.trim();
  if (!effectiveSubject) {
    const cleaned = body.trim().replace(/\s+/g, " ");
    effectiveSubject = cleaned.length > 40
      ? `${cleaned.slice(0, 37)}...`
      : cleaned;
  }
  if (effectiveSubject.length > 200) effectiveSubject = effectiveSubject.slice(0, 200);

  const admin = createSrvClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  if (recipientId !== undefined) {
    try {
      // Creator dürfen andere Profile nicht direkt lesen. Nur die für die
      // Entscheidung nötigen Felder prüfen und keine Profildaten zurückgeben.
      const target = await admin.from("profiles").select("id, role, status")
        .eq("id", recipientId).maybeSingle();
      if (target.error || target.data?.id !== recipientId || target.data.status !== "active") return denied;
      if (target.data.role === "creator") {
        if (!staff) return denied;
      } else {
        if (target.data.role !== "manager" && target.data.role !== "admin") return denied;
        let allowed = !staff && profile.manager_id === recipientId;
        if (!staff && !profile.manager_id && target.data.role === "admin") {
          const fallback = await admin.from("profiles").select("id").eq("role", "admin")
            .eq("status", "active").order("joined_at", { ascending: true }).limit(1).maybeSingle();
          if (fallback.error) return denied;
          allowed = fallback.data?.id === recipientId;
        }
        // Antworten auf Direkt- und Rundnachrichten anderer Teammitglieder
        // nur mit belegtem Eingang im eigenen Postfach, nie aus Gruppenchats.
        if (!allowed) {
          const received = await supabase.from("messages").select("id")
            .eq("sender_id", recipientId).is("conversation_id", null)
            .or(`recipient_id.eq.${user.id},recipient_group.eq.all_creators`).limit(1).maybeSingle();
          if (received.error || !received.data?.id) return denied;
        }
      }
    } catch {
      return denied;
    }
  }

  const insertPayload: Record<string, unknown> = {
    sender_id: user.id,
    subject: effectiveSubject,
    body: body.trim(),
    // Enum-Wert "general" — Direct-Messages werden ueber recipient_group=null
    // + recipient_id!=null identifiziert, nicht ueber category.
    category: "general",
    sent_at: new Date().toISOString(),
  };
  if (recipientGroup === "all_creators") {
    insertPayload.recipient_group = "all_creators";
    insertPayload.category = "general";
  } else {
    insertPayload.recipient_id = recipientId;
  }
  if (attachments && attachments.length > 0) {
    insertPayload.attachments = attachments;
  }

  const { data: inserted, error } = await admin
    .from("messages")
    .insert(insertPayload)
    .select("id")
    .single();

  // Ein zweiter Insert ohne Anlagen würde den Inhalt der Nachricht verändern.
  if (error || !inserted?.id) {
    return { error: "Versand nicht bestätigt. Bitte vor einem neuen Versuch den Verlauf prüfen." };
  }

  try {
    revalidatePath("/portal/inbox");
    revalidatePath(`/portal/inbox/${inserted.id}`);
  } catch {
    // Die gespeicherte Nachricht bleibt bestätigt. Die Formulare laden die Ansicht neu.
  }

  // Push + Notification-Center an Empfaenger (Best-Effort, fail-silent).
  // Bei Broadcast: alle aktiven Creator. Sonst: single recipient.
  void fireInboxNotifications(admin, inserted.id, effectiveSubject, recipientGroup, recipientId);

  return { success: true, id: inserted.id };
}

async function fireInboxNotifications(
  admin: SupabaseClient,
  messageId: string,
  subject: string,
  recipientGroup?: string,
  recipientId?: string,
): Promise<void> {
  try {
    const targetUrl = `/portal/inbox/${messageId}`;
    const titleShort = "Neue Nachricht";
    const bodyShort = subject.length > 120 ? `${subject.slice(0, 117)}…` : subject;

    if (recipientGroup === "all_creators") {
      const { data: creators } = await admin
        .from("profiles")
        .select("id")
        .eq("role", "creator")
        .eq("status", "active");
      if (creators) {
        await Promise.all(creators.map(c => createNotification({
          user_id: c.id,
          type: "inbox_message",
          title: titleShort,
          body: bodyShort,
          target_url: targetUrl,
          metadata: { message_id: messageId, broadcast: true },
        })));
      }
    } else if (recipientId) {
      await createNotification({
        user_id: recipientId,
        type: "inbox_message",
        title: titleShort,
        body: bodyShort,
        target_url: targetUrl,
        metadata: { message_id: messageId },
      });
    }
  } catch (e) {
    console.warn("[inbox notify] failed", e instanceof Error ? e.message : e);
  }
}
