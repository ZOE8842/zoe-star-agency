import { selectedProfiles } from "./audience";

export type PreviousAudience = {
  status: string;
  visibility_mode: "all" | "selected";
  allowed_profile_ids: string[];
  // Ab 0092: Bearbeitungsstand des geladenen Inhalts (Konflikterkennung in der Datenbank)
  bearbeitungsstand?: number | null;
};

export function profileIds(ids: unknown): string[] | null {
  if (!Array.isArray(ids) || !ids.every(id => typeof id === "string" &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))) return null;
  return [...new Set(ids.map(id => id.toLowerCase()))].sort();
}

type Db = Parameters<typeof selectedProfiles>[0];
const conflict = "Event oder Auswahl inzwischen geändert. Bitte neu laden und prüfen.";
const partial = "Speichern unvollständig oder unbestätigt. Bitte das Event neu laden und die Auswahl prüfen.";
const reasons: Record<string, string> = {
  konflikt: conflict,
  auswahl_ungueltig: "Neue Creator-Auswahl nicht mehr verfügbar. Bitte neu laden.",
  keine_berechtigung: "Keine Berechtigung zum Speichern dieses Events.",
  nicht_gefunden: conflict,
  ungueltig: "Bitte mindestens ein gültiges Creator-Profil auswählen.",
};

type RpcAnswer = { ok?: unknown; grund?: unknown; status?: unknown; visibility_mode?: unknown;
  requires_registration?: unknown; auswahl?: unknown; bearbeitungsstand?: unknown; id?: unknown } | null;

function sameIds(saved: unknown, expected: string[] | null) {
  const s = profileIds(saved);
  return !!s && !!expected && s.join(",") === expected.join(",");
}

// Ab Migration 0092: Inhalt und Auswahl in EINER Transaktion speichern
// (public.event_save_atomar). Die Datenbank sperrt das Event, vergleicht den
// Ausgangsstand samt Bearbeitungsstand und prüft die Berechtigung der Sitzung.
// Deshalb MUSS hier der Sitzungs-Client übergeben werden, nicht der Service-Role-Client.
// Bei Fehlern gibt es bewusst KEINEN Rückfall auf getrennte Schreibvorgänge.
export async function saveEventEdit(
  session: Db, id: string, previous: PreviousAudience, wanted: string[],
  payload: { status: string; visibility_mode: string; requires_registration: boolean },
): Promise<{ error: string } | { error: null; bearbeitungsstand: number }> {
  const before = profileIds(previous?.allowed_profile_ids);
  const version = previous?.bearbeitungsstand;
  if (!before || !["all", "selected"].includes(previous?.visibility_mode) ||
      typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) return { error: conflict };
  try {
    const { data, error } = await session.rpc("event_save_atomar", {
      p_event_id: id,
      p_expected_version: version,
      p_expected_status: previous.status,
      p_expected_mode: previous.visibility_mode,
      p_expected_ids: before,
      p_payload: payload,
      p_wanted: wanted,
    });
    if (error?.code === "ZEC03") {
      return { error: "Es sind bereits mehr Plätze belegt. Bitte die Teilnehmergrenze erhöhen oder aufheben." };
    }
    const r = data as RpcAnswer;
    if (error || !r || typeof r !== "object") return { error: partial };
    if (r.ok !== true) return { error: reasons[String(r.grund)] ?? partial };
    // Rückmeldung der Datenbank gegen den gesendeten Stand prüfen
    const expected = payload.visibility_mode === "selected" ? profileIds(wanted) : [];
    if (r.status !== payload.status || r.visibility_mode !== payload.visibility_mode ||
        r.requires_registration !== payload.requires_registration || !sameIds(r.auswahl, expected) ||
        typeof r.bearbeitungsstand !== "number" || !Number.isSafeInteger(r.bearbeitungsstand) ||
        r.bearbeitungsstand < version || r.bearbeitungsstand > version + 1) return { error: partial };
    // Der Trigger erhöht nur bei geänderten Formularfeldern; sonst bleibt der Stand gleich.
    return { error: null, bearbeitungsstand: r.bearbeitungsstand };
  } catch {
    return { error: partial };
  }
}

// Ab Migration 0092: Anlegen mit Auswahl in EINER Transaktion (public.event_create_atomar).
const notCreated = "Anlegen nicht bestätigt. Bitte Eventliste prüfen.";
export async function createEventAtomar(
  session: Db, wanted: string[], payload: { visibility_mode: string } & Record<string, unknown>,
): Promise<{ error: string } | { error: null; id: string }> {
  try {
    const { data, error } = await session.rpc("event_create_atomar", { p_payload: payload, p_wanted: wanted });
    const r = data as RpcAnswer;
    if (error || !r || typeof r !== "object") return { error: notCreated };
    if (r.ok !== true) return { error: reasons[String(r.grund)] ?? notCreated };
    const expected = payload.visibility_mode === "selected" ? profileIds(wanted) : [];
    if (typeof r.id !== "string" || !profileIds([r.id]) || !sameIds(r.auswahl, expected) ||
        r.bearbeitungsstand !== 0) return { error: notCreated };
    return { error: null, id: r.id };
  } catch {
    return { error: notCreated };
  }
}

