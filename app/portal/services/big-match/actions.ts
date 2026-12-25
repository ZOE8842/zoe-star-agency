"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export interface BigMatchInput {
  desired_date?: string | null;
  desired_time?: string | null;
  own_level: string;
  match_type: string;
  desired_opponent_level?: string | null;
  language?: string | null;
  country?: string | null;
  goal?: string | null;
  message?: string | null;
}

import { BIG_MATCH_OPTIONS as options } from "./options";
import { openMatches } from "./open";
import { berlinDate } from "@/lib/push/time";

function pick(val: string | undefined | null, allowed: string[]): string | null {
  if (typeof val !== "string" || !val) return null;
  const v = val.trim();
  return allowed.includes(v) ? v : null;
}

export async function submitBigMatch(
  input: BigMatchInput,
): Promise<{ ok: boolean; error?: string; id?: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Nicht eingeloggt." };

  if (!input || [input.desired_time, input.message, input.desired_date].some(v => v != null && typeof v !== "string")) {
    return { ok: false, error: "Eingaben ungültig." };
  }
  // own_level + match_type sind Pflicht und muessen in der Whitelist sein
  const own = pick(input.own_level, options.own_levels);
  const type = pick(input.match_type, options.match_types);
  if (!own) return { ok: false, error: "Eigenes Level bitte aus der Liste waehlen." };
  if (!type) return { ok: false, error: "Match-Art bitte aus der Liste waehlen." };

  const opponent = pick(input.desired_opponent_level, options.opponent_levels);
  const lang = pick(input.language, options.languages);
  const country = pick(input.country, options.countries);
  const goal = pick(input.goal, options.goals);

  const desired_date = input.desired_date || null;
  if (desired_date) {
    const d = new Date(desired_date + "T00:00:00Z");
    if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== desired_date ||
        desired_date < berlinDate(new Date())) return { ok: false, error: "Bitte ein gültiges Datum ab heute wählen." };
  }
  const desired_time = (input.desired_time || "").trim().slice(0, 24) || null;
  const message = (input.message || "").trim().slice(0, 500) || null;

  // Rate-Limit: max 2 offene Anfragen pro Creator
  const openCount = await openMatches(supabase, user.id);
  if (openCount === null) return { ok: false, error: "Offene Anfragen konnten nicht geprüft werden." };
  const limit = { ok: false, error: "Du hast bereits 2 offene Big-Match-Anfragen. Warte, bis ZOE eine geplant hat." };
  if (openCount >= 2) return limit;

  const { data, error } = await supabase
    .from("match_requests")
    .insert({
      profile_id: user.id,
      desired_date,
      desired_time,
      own_level: own,
      match_type: type,
      desired_opponent_level: opponent,
      language: lang,
      country,
      goal,
      message,
      status: "requested",
    })
    .select("id")
    .single();
  if (error?.code === "ZMR01") return limit;
  if (error || !data?.id) return { ok: false, error: "Speichern nicht bestätigt. Bitte zuerst den Verlauf prüfen." };

  revalidatePath("/portal");
  revalidatePath("/portal/admin/services/big-match");

  revalidatePath("/portal/services/big-match");
  revalidatePath("/portal/services");
  return { ok: true, id: data.id };
}
