// ZOE Heute 1.6 · Daten für "Offene Aufgaben" laden (nur Server, nur lesen über die Admin-Sitzung).
// Quellen: push_admin_week (0070), Akademie-Datenstand (lib/akademie), live_room_events + live_rooms
// über loadLiveData (0068) mit der Zuordnung aus lib/supporter/events.ts, events (0001).
// Jede Quelle einzeln abgesichert: ein Ausfall macht nur die eigene Karte leer.

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadWeekOverview } from "@/lib/push/admin";
import { pushDates } from "@/lib/push/dates";
import { pushDeadline, testWeek, berlinDate } from "@/lib/push/time";
import { loadAkademie } from "@/lib/akademie/snapshot";
import { academyPreview } from "@/lib/planung/akademie";
import { buildFoldOrder } from "@/lib/akademie/fold";
import { loadLiveData } from "@/lib/live/data";
import { attributeEvents } from "@/lib/supporter/events";
import { countSupport, eventTask, pushTask, supporterTask, trainingTask, type TaskCard } from "./aufgaben";

const LIVE_WINDOW_HOURS = 6; // loadLiveData liest Räume und Ereignisse der letzten 6 Stunden

async function pushCard(sb: SupabaseClient, now: Date): Promise<TaskCard> {
  const week = testWeek(now);
  const label = pushDates(week, "DE").range;
  const ov = await loadWeekOverview(sb, week).catch(() => null);
  return pushTask(ov, label, pushDeadline(week).getTime(), now.getTime());
}

// Codex-P2 Update 7: optional nur ein Markt (Dashboard je Markt), ohne Angabe wie bisher DE + FR
export async function trainingCard(sb: SupabaseClient, now: Date, only?: "DE" | "FR"): Promise<TaskCard> {
  const st = await loadAkademie(now.getTime(), sb).catch(() => ({ kind: "failed" as const, message: "Akademie-Datenstand nicht lesbar." }));
  if (st.kind !== "ok") return trainingTask(st);
  const today = berlinDate(now);
  let due = 0, held = 0, blockedDE: string | undefined;
  const notes: string[] = [];
  for (const m of (only ? [only] : ["DE", "FR"]) as ("DE" | "FR")[]) {
    const pv = academyPreview(st.data, m);
    if (!pv.ok) {
      // Codex-P2: bei nur einem Markt ist eine fehlgeschlagene Vorschau "unbekannt", nie 0
      if (only) return trainingTask({ kind: "failed", message: pv.reason });
      if (m === "DE") blockedDE = pv.reason;
      else notes.push(`FR: ${pv.reason}`);
      continue;
    }
    const o = buildFoldOrder(pv.batches, st.facts, m, today);
    due += o.jobs.length;
    held += pv.held + o.held;
  }
  return trainingTask({ kind: "ok", stale: st.meta.stale, dueToday: due, held: held + (only ? st.meta.unresolvedByMarket?.[only] ?? st.meta.unresolved : st.meta.unresolved), rosterAt: st.meta.rosterAt, blockedDE, notes });
}

async function supporterCard(sb: SupabaseClient, now: number, market: "DE" | "FR"): Promise<TaskCard> {
  try {
    // Wie im LIVE-Raster muss ein Lesefehler der Watchlist von einer leeren Liste unterscheidbar bleiben.
    const data = await loadLiveData(sb, now, undefined, "board-display");
    if (!data.connected || data.problem) return supporterTask(null);
    const att = attributeEvents(
      data.events,
      data.rooms.map((r) => ({ market: r.market, room: r.room, creatorId: r.row.creator_id, handle: r.row.handle, start: r.row.started_at !== null ? r.start : null })),
      now,
    );
    return supporterTask(countSupport(att, market, LIVE_WINDOW_HOURS));
  } catch {
    return supporterTask(null);
  }
}

async function eventCard(sb: SupabaseClient, now: Date): Promise<TaskCard> {
  try {
    const { data, error } = await sb
      .from("events")
      .select("title, start_at")
      .eq("status", "open")
      .gte("start_at", now.toISOString())
      .order("start_at", { ascending: true })
      .limit(1);
    if (error || !Array.isArray(data)) return eventTask(null, false);
    if (data.length === 0) return eventTask(null, true);
    const r = data[0];
    if (!r || typeof r.title !== "string") return eventTask(null, false);
    return eventTask({ title: r.title, startAt: typeof r.start_at === "string" ? r.start_at : null }, true);
  } catch {
    return eventTask(null, false);
  }
}

export async function loadAufgaben(sb: SupabaseClient, market: "DE" | "FR", now = new Date()): Promise<TaskCard[]> {
  // Die Push-Planung liest ausschließlich DE. Auf FR darf schon der Abruf nicht stattfinden.
  return Promise.all([
    ...(market === "DE" ? [pushCard(sb, now)] : []),
    trainingCard(sb, now, market).then(card => ({ ...card, href: `${card.href}?markt=${market}` })),
    supporterCard(sb, now.getTime(), market),
    eventCard(sb, now),
  ]);
}
