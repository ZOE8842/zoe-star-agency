import type { SupabaseClient } from "@supabase/supabase-js";
import { matchesAudience } from "@/lib/event-audience";
import { allRows } from "@/lib/inbox/rows";

type Viewer = {
  id: string;
  role?: string;
  creator_category?: string | null;
  language?: string | null;
};
type Preview = { id: string; title: string; category: string; start_at: string };
type Summary = { count: number; next: Preview | null; near: Preview | null };

// Zähler, Vorschau und persönliche Erinnerung aus derselben sichtbaren Menge.
// Die eingebetteten Relationen betreffen nur das angemeldete Profil.
export async function dashboardEvents(db: SupabaseClient, viewer: Viewer, now: Date): Promise<Summary | null> {
  const iso = now.toISOString();
  const events = await allRows((first, last) => db.from("events")
    .select("id,title,category,start_at,visibility_mode,target_categories,target_languages,event_allowed_profiles(profile_id),event_signups(creator_id,status)", { count: "exact" })
    .eq("status", "open").gte("start_at", iso)
    .or(`end_at.is.null,end_at.gte.${iso}`)
    .eq("event_allowed_profiles.profile_id", viewer.id)
    .eq("event_signups.creator_id", viewer.id)
    .order("start_at").order("id").range(first, last), e => e.id);
  if (!events) return null;
  const staff = viewer.role === "admin" || viewer.role === "manager";
  const result: Summary = { count: 0, next: null, near: null };
  for (const e of events) {
    if (!Array.isArray(e.event_allowed_profiles) || !Array.isArray(e.event_signups)) return null;
    if (!staff) {
      if (e.visibility_mode === "selected" && !e.event_allowed_profiles.some(p => p.profile_id === viewer.id)) continue;
      if (!matchesAudience(e, viewer)) continue;
    }
    const { id, title, category, start_at } = e;
    const event = { id, title, category, start_at };
    result.count++;
    result.next ??= event;
    const remaining = Date.parse(start_at) - now.getTime();
    if (remaining >= 0 && remaining <= 48 * 3600_000 &&
        e.event_signups.some(s => s.creator_id === viewer.id && ["signed", "confirmed"].includes(s.status))) {
      result.near ??= event;
    }
  }
  return result;
}
