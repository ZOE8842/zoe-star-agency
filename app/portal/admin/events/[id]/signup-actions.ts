"use server";

// A2 (AUFTEILUNG-2212): ausdrückliche Bestätigung einer einzelnen Event-Anmeldung durch einen Admin.
// Bisher gab es keinen Weg von "signed" zu "confirmed"; der Event-Chat nimmt aber nur bestätigte Teilnehmer auf.
// Regeln: nur Admins (Sitzungs-Client, RLS "admin sees all signups" und portal_pause_gate greifen wie vorgesehen),
// nur der Übergang signed -> confirmed für genau diese Anmeldung dieses Events, keine Sammelbestätigung,
// kein automatischer Chatbeitritt (der Abgleich bleibt ein eigener Klick), kein zusätzlicher Platz
// (signed und confirmed belegen beide genau einen Platz; Entwurf 0093 wertet den Wechsel nicht als neuen Platz).

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/supabase/auth-helpers";

export interface BestaetigungsErgebnis {
  ok: boolean;
  bereits?: boolean;
  error?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function confirmEventSignup(eventId: string, signupId: string): Promise<BestaetigungsErgebnis> {
  const failed = { ok: false, error: "Bestätigung nicht gespeichert. Bitte neu laden und den Stand prüfen." };
  if (typeof eventId !== "string" || typeof signupId !== "string" || !UUID.test(eventId) || !UUID.test(signupId)) {
    return failed;
  }
  // Außerhalb von try: requireAdmin leitet Nicht-Admins per redirect() um, das darf nicht verschluckt werden.
  const { supabase } = await requireAdmin();
  try {
    // Bedingtes Update: nur diese Anmeldung, nur dieses Event, nur aus "signed". Das Ergebnis wird über
    // .select() rückbestätigt; ohne Treffer wurde nichts geändert.
    const result = await supabase.from("event_signups")
      .update({ status: "confirmed" })
      .eq("id", signupId).eq("event_id", eventId).eq("status", "signed")
      .select("id, status");
    if (result.error || !Array.isArray(result.data)) return failed;
    if (result.data.length === 1 && result.data[0]?.status === "confirmed") {
      revalidatePath(`/portal/admin/events/${eventId}`);
      revalidatePath(`/portal/events/${eventId}`);
      return { ok: true };
    }
    if (result.data.length !== 0) return failed;

    // Kein Treffer: Doppelklick (schon bestätigt) ist kein Fehler; alles andere ist nicht mehr offen.
    const now = await supabase.from("event_signups").select("status")
      .eq("id", signupId).eq("event_id", eventId).maybeSingle();
    if (now.error) return failed;
    if (now.data?.status === "confirmed") return { ok: true, bereits: true };
    return { ok: false, error: "Diese Anmeldung ist nicht mehr offen. Bitte neu laden." };
  } catch {
    return failed;
  }
}
