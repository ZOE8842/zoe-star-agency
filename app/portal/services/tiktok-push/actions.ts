"use server";

// Creator-Server-Actions fuer TikTok Push.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  nextMonday,
  weekKey,
  validateSlots,
  type SlotInput,
} from "@/lib/services/week";

interface Previous {
  id: string;
  status: string;
  requested_slots: SlotInput[];
}

interface SubmitInput {
  week: string;
  previous: Previous | null;
  slots: SlotInput[];
  note?: string;
}

interface ActionResult {
  ok: boolean;
  error?: string;
}

export async function submitPushRequest(input: SubmitInput): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Nicht eingeloggt." };

  const monday = nextMonday();
  const week = weekKey(monday);
  if (!input || input.week !== week) return conflict;
  const v = validateSlots(input.slots, monday);
  if (!v.ok) return v;
  if (input.note != null && typeof input.note !== "string") return { ok: false, error: "Hinweis ungültig." };

  const fields = {
    requested_slots: input.slots.map(({ date, time, duration_min }) => ({ date, time, duration_min })),
    status: "submitted",
    note: input.note?.trim().slice(0, 240) || null,
  };
  const old = input.previous;
  if (old !== null && !editable(old)) return conflict;
  const table = supabase.from("tiktok_push_requests");
  // Ein neues Formular darf keine zwischenzeitlich eingegangene Auswahl überschreiben.
  const mutation = old
    ? table.update({ ...fields, reviewed_at: null, reviewed_by: null })
        .eq("profile_id", user.id).eq("week_start_monday", week)
        .eq("id", old.id).eq("status", old.status)
        .eq("requested_slots", JSON.stringify(old.requested_slots))
    : table.insert({ ...fields, profile_id: user.id, week_start_monday: week });
  const { data, error } = await mutation.select("id, status").maybeSingle();
  if (error || !data?.id || (old && old.id !== data.id) || data.status !== "submitted") return conflict;
  return confirmed();
}

const conflict = { ok: false, error: "Anfrage nicht bestätigt. Bitte neu laden und den aktuellen Stand prüfen." };

function editable(old: Previous) {
  return !!old?.id && Array.isArray(old.requested_slots) && ["submitted", "reviewed"].includes(old.status);
}

function confirmed() {
  revalidatePath("/portal/services/tiktok-push");
  revalidatePath("/portal/admin/services/tiktok-push");
  revalidatePath("/portal");
  return { ok: true };
}

export async function cancelPushRequest(old: Previous, week: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Nicht eingeloggt." };
  if (!editable(old) || week !== weekKey(nextMonday())) return conflict;
  const { data, error } = await supabase.from("tiktok_push_requests")
    .update({ status: "cancelled" })
    .eq("id", old.id).eq("profile_id", user.id).eq("week_start_monday", week)
    .eq("status", old.status).eq("requested_slots", JSON.stringify(old.requested_slots))
    .select("id, status").maybeSingle();
  if (error || !data || data.id !== old.id || data.status !== "cancelled") return conflict;
  return confirmed();
}
