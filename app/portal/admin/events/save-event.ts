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
    // Auch fremde, zwischenzeitlich erteilte Freigaben vor dem Inhalts-Update
    // entziehen, sonst sähen sie den neuen Inhalt bis zur Bereinigung.
    if (matches(await selectedProfiles(db, id), kept)) return null;
    if (!await sweep(db, id, kept)) return partial;
    return matches(await selectedProfiles(db, id), kept) ? null : partial;
  }

  // Ab dem Inhalts-Update kann der neue Inhalt gespeichert sein. Jeder spätere
  // Abbruch (auch ein gescheiterter oder unbestätigter Insert) läuft deshalb über
  // settle(), damit fremde Zusatzfreigaben für diesen Inhalt entfallen.
  let written = false;
  const fail = () => settle(db, id, payload, wanted, add, true);
  try {
    if (payload.visibility_mode === "selected" && await revoke()) return partial;
    written = true;
    let update = db.from("events").update(payload).eq("id", id).eq("status", previous.status);
    update = current.data.visibility_mode == null ? update.is("visibility_mode", null)
      : update.eq("visibility_mode", previous.visibility_mode);
    const { data, error } = await update.select("id,status,visibility_mode,requires_registration").single();
    if (error || !data || data.id !== id || data.status !== payload.status ||
        data.visibility_mode !== payload.visibility_mode ||
        data.requires_registration !== payload.requires_registration) return await fail();
    if (payload.visibility_mode === "all" && await revoke()) return await fail();
    if (add.length) {
      // Unmittelbar vor dem Freigeben: Hat inzwischen eine andere Speicherung die
      // Auswahl verändert, nicht freigeben, sondern bereinigen und neu laden lassen.
      if (payload.visibility_mode === "selected" &&
          !matches(await selectedProfiles(db, id), kept)) return await fail();
      const inserted = await db.from("event_allowed_profiles")
        .insert(add.map(profile_id => ({ event_id: id, profile_id })), { count: "exact" });
      if (inserted.error || inserted.count !== add.length) return await fail();
    }
    return await settle(db, id, payload, wanted, add, false);
  } catch {
    if (!written) return partial;
    try { return await fail(); } catch { return partial; }
  }
}

// Gleicher gespeicherter Wert? Zeitpunkte als Zeit, Listen ohne Reihenfolge vergleichen.
function sameValue(saved: unknown, sent: unknown) {
  if ((saved ?? null) === (sent ?? null)) return true;
  if (Array.isArray(saved) && Array.isArray(sent)) {
    return JSON.stringify([...saved].sort()) === JSON.stringify([...sent].sort());
  }
  if (typeof saved === "string" && typeof sent === "string") {
    // Ohne Zeitzone speichert die Datenbank (Sitzungszone UTC) den Wert als UTC.
    const utc = (v: string) => /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(v) ? v : `${v}Z`;
    const a = Date.parse(utc(saved)), b = Date.parse(utc(sent));
    return /^\d{4}-\d{2}-\d{2}T/.test(sent) && !Number.isNaN(a) && a === b;
  }
  return false;
}

// Abschluss nach dem Schreiben: Zwei gleichzeitige Speicherungen dürfen nie mehr
// Empfänger freigeben, als der zuletzt gespeicherte Inhalt vorsieht.
// Ist der Inhalt noch der eigene, fremde Zusatzfreigaben entziehen; ist er es
// nicht mehr, die eigenen neuen Freigaben zurücknehmen. Im Zweifel weniger Empfänger.
async function settle(
  db: Db, id: string, payload: Record<string, unknown>, wanted: string[], add: string[],
  failed: boolean,
) {
  const keys = Object.keys(payload);
  const row = await db.from("events").select(keys.join(",")).eq("id", id).maybeSingle();
  const data = row.data as Record<string, unknown> | null;
  const ours = !row.error && !!data && keys.every(k => sameValue(data[k], payload[k]));
  const known = !row.error && !!data;
  const rows = await selectedProfiles(db, id).catch(() => null);
  if (!failed && ours && matches(rows, wanted)) return null;
  // Eigener oder unbekannter Inhalt: alle Freigaben außerhalb der eigenen Auswahl entziehen.
  if (ours || !known) await sweep(db, id, wanted);
  // Fremder oder unbekannter Inhalt: eigene neue Freigaben zurücknehmen.
  if (!ours) {
    for (let i = 0; i < add.length; i += 80) {
      await db.from("event_allowed_profiles").delete()
        .eq("event_id", id).in("profile_id", add.slice(i, i + 80))
        .then(() => undefined, () => undefined);
    }
  }
  return partial;
}

// Entzieht alle Freigaben des Events außer den genannten Profilen.
async function sweep(db: Db, id: string, keep: string[]) {
  try {
    let del = db.from("event_allowed_profiles").delete().eq("event_id", id);
    if (keep.length) del = del.not("profile_id", "in", `(${keep.join(",")})`);
    const { error } = await del;
    return !error;
  } catch {
    return false;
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
