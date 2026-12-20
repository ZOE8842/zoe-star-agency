"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { berlinMonthEnd, berlinMonthStart } from "@/lib/zeit/berlin-monat";

interface SubmitInput {
  period_label?: string;
  manual_note?: string;
}

export async function requestLiveReport(
  input: SubmitInput,
): Promise<{ ok: boolean; id?: string; error?: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Nicht eingeloggt." };

  const label = (input.period_label || "Aktueller Monat").trim().slice(0, 60);
  const note = (input.manual_note || "").trim().slice(0, 500) || null;

  // Rate-Limit: max 1 offener Report pro Creator
  const { count: openCount } = await supabase
    .from("live_performance_reports")
    .select("id", { count: "exact", head: true })
    .eq("profile_id", user.id)
    .in("status", ["submitted", "queued", "processing"]);
  if ((openCount ?? 0) >= 1) {
    return { ok: false, error: "Es laeuft bereits ein Report. Warte bis er fertig ist." };
  }

  // Default-Period: aktueller Monat
  const now = new Date();
  // R2: Monatsgrenzen nach Berliner Kalender (vorher lokale Zeit + toISOString, an Monatsgrenzen um einen Tag versetzt)
  const start = berlinMonthStart(now);
  const end = berlinMonthEnd(now);

  const { data, error } = await supabase
    .from("live_performance_reports")
    .insert({
      profile_id: user.id,
      period_label: label,
      period_start: start,
      period_end: end,
      manual_note: note,
      status: "submitted",
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: error.message };
  revalidatePath("/portal/analyse");
  revalidatePath("/portal/analyse/live");
  return { ok: true, id: data.id };
}
