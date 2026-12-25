import "server-only";
import { getAuthedProfile } from "@/lib/supabase/auth-helpers";

// Interner Aufruf beim Rendern. Die Seite liefert nur tatsächlich angezeigte
// eingegangene Nachrichten. Die Leser-ID kommt immer aus der Sitzung.
export async function markDisplayedRead(ids: string[]) {
  if (!ids.length) return true;
  const { profile, supabase } = await getAuthedProfile();
  const unique = [...new Set(ids)];
  const now = new Date().toISOString();
  try {
    for (let i = 0; i < unique.length; i += 100) {
      const rows = unique.slice(i, i + 100).map(message_id => ({
        message_id, reader_id: profile.id, read_at: now,
      }));
      const result = await supabase.from("message_reads").upsert(rows,
        { onConflict: "message_id,reader_id", ignoreDuplicates: true });
      if (result.error) return false;
    }
    return true;
  } catch {
    return false;
  }
}
