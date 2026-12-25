// Push 1.2 · Wochenliste für die Admin-Planung aus der serverseitigen Quelle (Migration 0070, nur lesen).
// Ohne Migration oder ohne Runde: null -> die Seite zeigt den passenden Zustand, nie Beispieldaten.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingRelation } from "@/lib/live/data";
import type { PlanInput, SlotRow } from "@/lib/planung/core";
import { planKey, pushWeek } from "@/lib/planung/core";

export type RosterState = "fehlt" | "veraltet" | "leer" | "vollstaendig";
export const ROSTER_MAX_AGE_MS = 48 * 3600 * 1000; // wie push_roster_max_age() in 0070

export interface WeekOverview {
  campaignId: string;
  rosterSyncedAt: string | null;
  rosterComplete: boolean;
  rosterSource: string | null;
  state: RosterState;
  people: PlanInput["people"];
  plans: Record<string, SlotRow>;
  statuses: Record<string, string>;
}

export function rosterState(syncedAt: string | null, complete: boolean, count: number, now = Date.now()): RosterState {
  if (!syncedAt) return "fehlt";
  // Wie 0070: Ohne plausiblen Zeitpunkt ist auch eine abgeschlossene Runde nicht belegt.
  const age = now - Date.parse(syncedAt);
  if (!Number.isFinite(age) || age < 0) return "fehlt";
  if (!complete || age > ROSTER_MAX_AGE_MS) return "veraltet";
  return count ? "vollstaendig" : "leer";
}

// Gleiche Freigabe für die Schaltfläche und die erneute Prüfung vor dem Abgleich.
export function snapshotSyncIssue(today: string, rosterAt: string | null, week: string, now: number): string | null {
  if (pushWeek(today) !== week) return "Die Datei gehört zu einer anderen Planungswoche.";
  const state = rosterState(rosterAt, true, 0, now);
  if (state === "fehlt") return "Zeitpunkt des Gruppenabgleichs fehlt oder ist ungültig.";
  if (state === "veraltet") return "Der Gruppenabgleich ist älter als 48 Stunden.";
  return null;
}

// Ist der Push-Speicher (Migration 0070) erreichbar? Unabhängig davon, ob schon eine Runde existiert.
export async function pushStoreConnected(sb: SupabaseClient, weekStart: string): Promise<boolean> {
  try {
    const { error } = await sb.rpc("push_admin_week", { p_market: "DE", p_week_start: weekStart });
    return !error;
  } catch {
    return false;
  }
}

export async function loadWeekOverview(sb: SupabaseClient, weekStart: string): Promise<WeekOverview | null> {
  try {
    const { data, error } = await sb.rpc("push_admin_week", { p_market: "DE", p_week_start: weekStart });
    if (error || !data || (data as { ok?: boolean }).ok !== true) {
      if (error && !isMissingRelation(error)) return null;
      return null;
    }
    const d = data as {
      campaign_id: string;
      campaign: { roster_synced_at: string | null; roster_complete: boolean; roster_source: string | null };
      rows: { creator_id: string; handle: string; eligible: boolean; status: string; slots: string[] | null }[];
    };
    const rows = d.rows.filter((r) => r.eligible);
    const plans: Record<string, SlotRow> = {};
    const statuses: Record<string, string> = {};
    for (const r of rows) {
      if (r.slots) plans[planKey("DE", weekStart, r.creator_id)] = r.slots as SlotRow;
      statuses[r.creator_id] = r.status;
    }
    const state = rosterState(d.campaign.roster_synced_at, d.campaign.roster_complete, rows.length);
    return {
      campaignId: d.campaign_id,
      rosterSyncedAt: state === "fehlt" ? null : d.campaign.roster_synced_at,
      rosterComplete: d.campaign.roster_complete,
      rosterSource: d.campaign.roster_source ?? null,
      state,
      people: rows.map((r) => ({ market: "DE" as const, id: r.creator_id, handle: r.handle, active: true, extra: true,
        tier: "Creator", days: null, minutes: null, diamonds: null, agency: null, sent: null })),
      plans, statuses,
    };
  } catch {
    return null;
  }
}
