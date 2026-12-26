"use server";

import { defaultRecipient } from "./default-recipient";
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

interface AdminNotice {
  target: "single" | "all_creators";
  email: string;
  category: string;
  requiresAck: boolean;
  confirmed: boolean;
  subject: string;
  body: string;
}

export async function sendAdminNotice(input: AdminNotice) {
  const { supabase, profile, user } = await getAuthedProfile();
  const denied = { error: "Versand nicht möglich. Bitte Ziel und Eingaben prüfen." };
  if (profile.role !== "admin" || profile.status !== "active" || profile.id !== user.id ||
      !input || typeof input.subject !== "string" || !input.subject.trim() ||
      input.subject.length > 200 || typeof input.body !== "string" ||
      typeof input.email !== "string" || typeof input.requiresAck !== "boolean" ||
      !["event", "traffic", "contract", "payout", "rule", "support", "general"].includes(input.category)) {
    return denied;
  }
  const { subject, body, category, requiresAck } = input;
  const notice = { category, requiresAck };
  if (input.target === "all_creators") {
    if (input.confirmed !== true || input.email !== "") return denied;
    return deliver({ subject, body, recipientGroup: "all_creators" }, notice);
  }
  if (input.target !== "single" || input.confirmed !== false) return denied;
  const email = input.email.trim();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) return denied;
  // Exakte, eindeutige Adresse in der Sitzung auflösen. Das gemeinsame
  // Versandverfahren prüft das gefundene Profil erneut unmittelbar vor dem Schreiben.
  let recipientId: string;
  try {
    const result = await supabase.from("profiles").select("id")
      .eq("email", email).in("role", ["creator", "manager", "admin"]).eq("status", "active").maybeSingle();
    if (result.error || !result.data?.id) return denied;
    recipientId = result.data.id;
    // A9-Nachtrag (04, 26.12.): profiles.email kann das Konto selbst aendern. Ein Treffer gilt nur, wenn die Adresse
    // auch die bestaetigte Anmeldeadresse genau dieses Kontos ist (Auth, nur serverseitig lesbar). Sonst koennte ein
    // Konto eine fremde Adresse eintragen und eine Admin-Nachricht auf sich umleiten.
    if (!(await loginEmailMatches(recipientId, email))) return denied;
  } catch {
    return denied;
  }
  return deliver({ subject, body, recipientId }, notice);
}

async function loginEmailMatches(id: string, email: string): Promise<boolean> {
  const admin = createSrvClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const { data, error } = await admin.auth.admin.getUserById(id);
  const login = data?.user;
  return !error && login?.id === id && typeof login.email === "string" && !!login.email_confirmed_at &&
    login.email.trim().toLowerCase() === email.toLowerCase();
}

export async function sendMessage(args: SendArgs) {
  return deliver(args);
}

async function deliver({ recipientId, recipientGroup, subject, body, attachments }: SendArgs,
                       notice?: Pick<AdminNotice, "category" | "requiresAck">) {
  // Gleiche Portalpause und Anmeldung wie in der Inbox. Die Action kann auch
  // ausserhalb der Seite aufgerufen werden, daher keine Onboarding-Ausnahmen.
  const { supabase, user, profile } = await getAuthedProfile();
  const denied = { error: "Versand an diese Auswahl nicht möglich. Bitte Postfach neu laden." };
  const staff = profile.role === "admin" || profile.role === "manager";
  if (profile.id !== user.id || profile.status !== "active" || (notice && profile.role !== "admin") ||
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
        // BETRIEB-0040: Adminformular erreicht aktive Teamkonten wie live (Absender nur aktiver Admin).
        let allowed = notice !== undefined || (!staff && profile.manager_id === recipientId);
        if (!staff && profile.manager_id === null && target.data.role === "admin") {
          allowed = (await defaultRecipient(null, admin))?.id === recipientId;
        }
        // Antworten auf Direkt- und Rundnachrichten anderer Teammitglieder
        // nur mit belegtem Eingang im eigenen Postfach, nie aus Gruppenchats.
        if (!allowed) {
          const received = await supabase.from("messages").select("id")
            .eq("sender_id", recipientId).is("conversation_id", null)
            .or(`recipient_id.eq.${user.id},recipient_group.eq.all_creators`).limit(1).maybeSingle();
          if (received.error) return denied;
          if (!received.data?.id) {
            // Nach einem Betreuungswechsel: bestehender Verlauf, den das Konto selbst begonnen hat
            const sent = await supabase.from("messages").select("id")
              .eq("sender_id", user.id).eq("recipient_id", recipientId).is("conversation_id", null)
              .limit(1).maybeSingle();
            if (sent.error || !sent.data?.id) return denied;
          }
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
    category: notice?.category ?? "general",
    ...(notice && { requires_ack: notice.requiresAck }),
    sent_at: new Date().toISOString(),
  };
  if (recipientGroup === "all_creators") {
    insertPayload.recipient_group = "all_creators";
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
    if (notice) revalidatePath("/portal/admin/messages");
    revalidatePath("/portal/inbox");
    revalidatePath(`/portal/inbox/${inserted.id}`);
  } catch {
    // Die gespeicherte Nachricht bleibt bestätigt. Die Formulare laden die Ansicht neu.
  }

  // Push + Notification-Center an Empfaenger (Best-Effort, fail-silent).
  // Bei Broadcast: alle aktiven Creator. Sonst: single recipient.
  // Wie bisher erzeugt das Adminformular nur den Postfacheintrag.
  if (!notice) void fireInboxNotifications(admin, inserted.id, effectiveSubject, recipientGroup, recipientId);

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
