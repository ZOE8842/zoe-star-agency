import { selectedProfiles } from "./audience";

export type PreviousAudience = {
  status: string;
  visibility_mode: "all" | "selected";
  allowed_profile_ids: string[];
};

export function profileIds(ids: unknown): string[] | null {
  if (!Array.isArray(ids) || !ids.every(id => typeof id === "string" &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))) return null;
  return [...new Set(ids.map(id => id.toLowerCase()))].sort();
}

type Db = Parameters<typeof selectedProfiles>[0];
const conflict = "Event oder Auswahl inzwischen geändert. Bitte neu laden und prüfen.";
const partial = "Speichern unvollständig oder unbestätigt. Bitte das Event neu laden und die Auswahl prüfen.";

function matches(rows: { profile_id: string }[] | null, ids: string[]) {
  return rows !== null && rows.length === ids.length &&
    rows.every((row, i) => row.profile_id === ids[i]);
}

// Mehrere REST-Aufrufe sind keine Transaktion. Vor neuen Inhalten zuerst alte
// Freigaben einschränken, neue erst danach erteilen. Nie pauschal löschen.
export async function saveEventEdit(
  db: Db, id: string, previous: PreviousAudience, wanted: string[],
  payload: { status: string; visibility_mode: string; requires_registration: boolean },
) {
  const before = profileIds(previous?.allowed_profile_ids);
  if (!before || !["all", "selected"].includes(previous.visibility_mode)) return conflict;
  const current = await db.from("events").select("status,visibility_mode").eq("id", id).maybeSingle();
  if (current.error || !current.data || current.data.status !== previous.status ||
      (current.data.visibility_mode ?? "all") !== previous.visibility_mode) return conflict;
  if (!matches(await selectedProfiles(db, id), before)) return conflict;

  const old = new Set(before);
  const next = new Set(wanted);
  const add = wanted.filter(pid => !old.has(pid));
  const remove = before.filter(pid => !next.has(pid));
  const invalid = await validateNewProfiles(db, add);
  if (invalid) return invalid;

  const kept = before.filter(pid => next.has(pid));
  async function revoke() {
    for (let i = 0; i < remove.length; i += 80) {
      const group = remove.slice(i, i + 80);
      const del = await db.from("event_allowed_profiles").delete({ count: "exact" })
        .eq("event_id", id).in("profile_id", group);
      if (del.error || del.count !== group.length) return partial;
    }
    if (remove.length && !matches(await selectedProfiles(db, id), kept)) return partial;
    return null;
  }

  try {
    if (payload.visibility_mode === "selected" && await revoke()) return partial;
    let update = db.from("events").update(payload).eq("id", id).eq("status", previous.status);
    update = current.data.visibility_mode == null ? update.is("visibility_mode", null)
      : update.eq("visibility_mode", previous.visibility_mode);
    const { data, error } = await update.select("id,status,visibility_mode,requires_registration").single();
    if (error || !data || data.id !== id || data.status !== payload.status ||
        data.visibility_mode !== payload.visibility_mode ||
        data.requires_registration !== payload.requires_registration) return partial;
    if (payload.visibility_mode === "all" && await revoke()) return partial;
    if (add.length) {
      const inserted = await db.from("event_allowed_profiles")
        .insert(add.map(profile_id => ({ event_id: id, profile_id })), { count: "exact" });
      if (inserted.error || inserted.count !== add.length) return partial;
    }
    return matches(await selectedProfiles(db, id), wanted) ? null : partial;
  } catch {
    return partial;
  }
}

export async function validateNewProfiles(db: Db, ids: string[]) {
  // Vor dem ersten Schreibzugriff alle neu gewählten Profile prüfen.
  for (let i = 0; i < ids.length; i += 80) {
    const group = ids.slice(i, i + 80);
    const check = await db.from("profiles").select("id", { count: "exact", head: true })
      .eq("role", "creator").eq("status", "active").in("id", group);
    if (check.error || check.count !== group.length) return "Neue Creator-Auswahl nicht mehr verfügbar. Bitte neu laden.";
  }

  return null;
}
