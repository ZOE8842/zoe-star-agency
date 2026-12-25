import type { requireManagerOrAdmin } from "@/lib/supabase/auth-helpers";

type Client = Awaited<ReturnType<typeof requireManagerOrAdmin>>["supabase"];
type Audience = { target_categories?: string[] | null; target_languages?: string[] | null };

// Ein unvollständiges Ergebnis darf beim Bearbeiten keine gespeicherten Empfänger entfernen.
export async function complete<T>(
  read: (from: number, to: number) => PromiseLike<{ data: T[] | null; count: number | null; error: unknown }>,
  key: (item: T) => string,
): Promise<T[] | null> {
  const size = 500;
  const items = new Map<string, T>();
  let total: number | undefined;
  do {
    const start = items.size;
    const { data, count, error } = await read(start, start + size - 1);
    if (error || !data || count == null || !Number.isSafeInteger(count) || count < 0 ||
        (total !== undefined && count !== total) || data.length !== Math.min(size, count - start)) return null;
    total = count;
    for (const item of data) {
      const id = key(item);
      if (!id || items.has(id)) return null;
      items.set(id, item);
    }
  } while (items.size < total);
  return [...items.values()];
}

export async function eventAudience(db: Client, initial: Audience = {}) {
  const rows = await complete(
    (from, to) => db.from("profiles")
      .select("id, display_name, tiktok_username, creator_category, language", { count: "exact" })
      .eq("role", "creator").eq("status", "active")
      .order("display_name", { ascending: true }).order("id", { ascending: true }).range(from, to),
    row => row.id,
  );
  if (!rows) return null;
  const values = (all: (string | null)[]) => [...new Set(all.filter((v): v is string => !!v))].sort();
  return {
    creators: rows.map(c => ({
      id: c.id, label: c.display_name || c.tiktok_username || "Creator",
      hint: c.tiktok_username ? `@${c.tiktok_username}` : undefined,
    })),
    availableCategories: values([...(initial.target_categories ?? []), ...rows.map(c => c.creator_category)]),
    availableLanguages: values([...(initial.target_languages ?? []), ...rows.map(c => c.language)]),
  };
}

export function selectedProfiles(db: Client, id: string) {
  return complete(
    (from, to) => db.from("event_allowed_profiles")
      .select("profile_id", { count: "exact" }).eq("event_id", id)
      .order("profile_id", { ascending: true }).range(from, to),
    row => row.profile_id,
  );
}
