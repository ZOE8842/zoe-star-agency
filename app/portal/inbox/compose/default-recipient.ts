import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Profiles-RLS blendet die Betreuung im Creator-Konto aus. Nur die serverseitig
// geladene Zuordnung verwenden und ausschließlich ID und Anzeigenamen lesen.
export async function defaultRecipient(managerId: string | null, client?: SupabaseClient) {
  const db = client ?? createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const active = db.from("profiles").select("id, display_name").eq("status", "active");
  const result = managerId === null
    ? await active.eq("role", "admin")
        .order("joined_at", { ascending: true }).order("id", { ascending: true })
        .limit(1).maybeSingle()
    : await active.eq("id", managerId).in("role", ["manager", "admin"]).maybeSingle();
  if (result.error) throw new Error("Betreuung nicht abrufbar.");
  return result.data;
}
