import "server-only";
import { createClient } from "@supabase/supabase-js";
import { queueInboxNotification } from "./inbox";

type Notice = { user_id: string; title: string; body: string } & (
  | { type: "badge"; link: "/portal" | "/portal/profile/showcase"; bundle_key?: never }
  | { type: "academy"; link: "/portal/academy"; bundle_key?: "academy" }
  | { type: "match"; link: "/portal/services/big-match"; bundle_key: "match" }
);

// Interner Aufruf nach der Rollenprüfung und bestätigter Änderung.
// Keine exportierte Server Action und kein erhöhter Client für die fachlichen Änderungen.
export function adminInbox(actor: { role: string }) {
  let writer: ReturnType<typeof createClient> | undefined;
  return async (notice: Notice) => {
    if (actor.role !== "admin" || !notice.user_id) return { ok: false };
    try {
      writer ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { user_id, type, title, body, link, bundle_key } = notice;
      return await queueInboxNotification(writer, {
        user_id, type, title, body, link, bundle_key, channel: ["in_app"],
      });
    } catch {
      return { ok: false };
    }
  };
}

export const inboxWarning = "Gespeichert. Nicht alle Postfachhinweise sind bestätigt. Bitte die Aktion nicht wiederholen.";
