"use server";

import { revalidatePath } from "next/cache";
import { getAuthedProfile } from "@/lib/supabase/auth-helpers";
import { matchesAudience } from "@/lib/event-audience";
import { createClient as createSrClient } from "@supabase/supabase-js";

function admin() {
  return createSrClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

function refresh(eventId: string) {
  revalidatePath(`/portal/events/${eventId}`);
  revalidatePath("/portal/events");
  revalidatePath(`/portal/admin/events/${eventId}`);
}

type Db = Awaited<ReturnType<typeof getAuthedProfile>>["supabase"];

// A14: Nach einem Konflikt den eigenen Stand frisch lesen. Erfolg nur, wenn die Zeile nachweislich aktiv ist.
// Codex out27: Während der Portalpause blendet portal_pause_gate (RESTRICTIVE, 0066) die eigene Anmeldung für
// SELECT und DELETE aus; beide liefern dann fehlerfrei 0 Zeilen. Getrennte Freigabe-Abfragen davor und danach
// belegen nicht, dass die Freigabe WÄHREND des Lesens bestand (Wechsel an/aus/an). Deshalb ein einziges Statement:
// das eigene Profil (steht ebenfalls hinter portal_pause_gate) mit eingebetteter eigener Anmeldung zu diesem Event.
// Ist das Profil sichtbar, galt die Freigabe in genau diesem Datenbank-Schnappschuss, und eine leere Einbettung
// belegt echte Abwesenheit. Ist es nicht sichtbar oder die Antwort unklar: Stand unbekannt (undefined).
async function eigenerStand(supabase: Db, eventId: string, profileId: string): Promise<string | null | undefined> {
  const r = await supabase.from("profiles").select("id, event_signups(status)")
    .eq("id", profileId).eq("event_signups.event_id", eventId).maybeSingle();
  if (r.error || !r.data || r.data.id !== profileId) return undefined;   // ausgeblendet oder Fehler
  const liste = (r.data as { event_signups?: unknown }).event_signups;
  if (!Array.isArray(liste) || liste.length > 1) return undefined;        // unklar: nichts behaupten
  if (liste.length === 0) return null;                                    // nachweislich keine Anmeldung
  const status = (liste[0] as { status?: unknown } | null)?.status;
  return typeof status === "string" ? status : undefined;
}

const aktiv = (s: string | null | undefined) => s === "signed" || s === "confirmed";
const begonnen = (startAt: unknown) => typeof startAt === "string" && Date.parse(startAt) <= Date.now();

export async function signupForEvent(eventId: string): Promise<{ ok: boolean; error?: string; bereits?: boolean }> {
  const { supabase, profile } = await getAuthedProfile();
  const unavailable = { ok: false, error: "Dieses Event ist für die Anmeldung nicht verfügbar." };
  const failed = { ok: false, error: "Anmeldung nicht bestätigt. Bitte den aktuellen Stand prüfen." };
  try {
    const { data: event, error } = await supabase.from("events")
      .select("id, status, start_at, end_at, source, max_participants, requires_registration, visibility_mode, target_categories, target_languages")
      .eq("id", eventId).maybeSingle();
    if (error || !event || event.status !== "open" || event.source === "tiktok" ||
        event.requires_registration !== true || (event.end_at && !(Date.parse(event.end_at) >= Date.now()))) return unavailable;
    if (profile.role !== "admin" && profile.role !== "manager") {
      if (!matchesAudience(event, profile)) return unavailable;
      if (event.visibility_mode === "selected") {
        const allowed = await supabase.from("event_allowed_profiles").select("event_id")
          .eq("event_id", eventId).eq("profile_id", profile.id).maybeSingle();
        if (allowed.error || !allowed.data) return unavailable;
      } else if ((event.visibility_mode ?? "all") !== "all") return unavailable;
    }

    // Existierende Bestätigungen, Ablehnungen und Anwesenheitsvermerke niemals überschreiben.
    const existing = await supabase.from("event_signups").select("status")
      .eq("event_id", eventId).eq("creator_id", profile.id).maybeSingle();
    if (existing.error) return failed;
    if (existing.data) {
      // Wiederholung: den vorhandenen Stand bestätigen statt erneut anzulegen
      return aktiv(existing.data.status) ? { ok: true, bereits: true } : unavailable;
    }

    if (event.max_participants != null) {
      // Nur die Gesamtzahl erfordert die vorhandene serverseitige Übersicht.
      const capacity = await admin().from("event_signups")
        .select("id", { count: "exact", head: true })
        .eq("event_id", eventId).in("status", ["signed", "confirmed"]);
      if (capacity.error || capacity.count == null) return failed;
      if (capacity.count >= event.max_participants) return { ok: false, error: "Event ist voll." };
    }
    const result = await supabase.from("event_signups")
      .insert({ event_id: eventId, creator_id: profile.id, status: "signed" })
      .select("id").single();
    // Ein anderer Creator kann nach der Vorabzählung den letzten Platz belegen.
    if (result.error?.code === "ZEC01") return { ok: false, error: "Event ist voll." };
    if (result.error) {
      // A14: Doppelter Aufruf (23505, eindeutige Anmeldung je Person) und ZEC02 (Platzprüfung verlangt eine
      // Wiederholung) sind Wiederholungsfälle: Den tatsächlichen Stand lesen und nur dann Erfolg melden.
      if (result.error.code === "23505" || result.error.code === "ZEC02") {
        const stand = await eigenerStand(supabase, eventId, profile.id);
        if (aktiv(stand)) {
          refresh(eventId);
          return { ok: true, bereits: true };
        }
        if (stand !== null && stand !== undefined) return unavailable;   // abgelehnt oder nicht erschienen
        return { ok: false, error: "Anmeldung nicht abgeschlossen. Bitte den Stand prüfen und erneut versuchen." };
      }
      // Mit den Datenbankregeln (0099) endet die Anmeldung mit dem Beginn des Events (Abweisung durch RLS, 42501).
      if (result.error.code === "42501" && begonnen(event.start_at)) {
        return { ok: false, error: "Das Event hat bereits begonnen. Eine Anmeldung ist nicht mehr möglich." };
      }
      return failed;
    }
    if (!result.data?.id) return failed;
    refresh(eventId);
    return { ok: true };
  } catch {
    return failed;
  }
}

export async function cancelEventSignup(eventId: string): Promise<{ ok: boolean; error?: string; bereits?: boolean }> {
  const { supabase, profile } = await getAuthedProfile();
  const failed = { ok: false, error: "Stornierung nicht bestätigt. Bitte den aktuellen Stand prüfen." };
  try {
    const result = await supabase.from("event_signups")
      .delete().eq("event_id", eventId).eq("creator_id", profile.id)
      .in("status", ["signed", "confirmed"]).select("id").maybeSingle();
    if (!result.error && result.data?.id) {
      refresh(eventId);
      return { ok: true };
    }
    // A14: Nichts gelöscht. Den Stand lesen: Ist nachweislich keine Anmeldung mehr da (z. B. zweiter Klick),
    // ist die Stornierung bereits erfolgt. Sonst keine Erfolgsmeldung.
    const stand = await eigenerStand(supabase, eventId, profile.id);
    if (stand === null) {
      refresh(eventId);
      return { ok: true, bereits: true };
    }
    if (stand === "rejected" || stand === "no_show") {
      return { ok: false, error: "Diese Anmeldung ist nicht mehr aktiv und kann nicht storniert werden." };
    }
    // Nur wenn die Datenbank fehlerfrei nichts gelöscht hat (Regeln 0099 nach Beginn), nicht bei technischem Fehler:
    // Dann würde ein neuer Versuch gelingen, und die Aussage „bereits begonnen“ wäre falsch.
    if (!result.error && aktiv(stand)) {
      const ev = await supabase.from("events").select("start_at").eq("id", eventId).maybeSingle();
      if (!ev.error && begonnen(ev.data?.start_at)) {
        return { ok: false, error: "Das Event hat bereits begonnen. Eine Stornierung ist nicht mehr möglich." };
      }
    }
    return failed;
  } catch {
    return failed;
  }
}
