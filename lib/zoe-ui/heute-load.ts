// Update 7 · Dashboard "Heute": Daten laden (nur Server, nur LESEN mit der Admin-Sitzung, RLS).
// Kein Service-Role-Schluessel. Jede Quelle einzeln abgesichert: fehlt eine Tabelle oder Spalte,
// zeigt nur ihr Bereich "nicht verbunden" (nie Fehler fuer die ganze Seite, nie 0).
//
// Quellen:
//   backstage_extras (0081)                 -> Anreize, Backstage-Kachel, Glocke, Achtung
//   backstage_leads + backstage_lead_runs   -> Gesamtzahl der Lead-Liste, Stand des Komplettlaufs
//   push_admin_week (0070)                  -> Pushes heute (DE, Mi–So), fehlende Rückmeldungen
//   Akademie (lib/heute/load-aufgaben.ts)   -> heute faellige Schulungen
//   events (0001)                           -> Events mit Start in <= 48 Std.

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingRelation } from "@/lib/live/data";
import { loadWeekOverview } from "@/lib/push/admin";
import { addDays } from "@/lib/push/rules";
import { berlinDate, testWeek } from "@/lib/push/time";
import { trainingCard } from "@/lib/heute/load-aufgaben";
import { berlinDay, focusTasks, type FocusInput } from "@/lib/heute/fokus";
import { readExtras, type ExtrasView } from "./heute";
import type { DayIndicator } from "./day-value";
import type { ZoeHeute, ZoeHeuteState, ZoeMarket } from "./model";

type Err = { code?: string; message?: string } | null;
const stateOf = (e: Err): ZoeHeuteState => (isMissingRelation(e) || e?.code === "42703" ? "not_connected" : "failed");

/** Kurzer Nutzerschluessel fuer localStorage ("Erledigt"), keine Nutzer-ID im Browser-Speicher. */
export function viewerKey(viewer: string): string {
  return createHash("sha256").update("zoe-fokus:" + viewer).digest("hex").slice(0, 16);
}

async function loadExtras(sb: SupabaseClient, market: ZoeMarket, now: number): Promise<ZoeHeute["extras"]> {
  try {
    const { data, error } = await sb.from("backstage_extras").select("scraped_at,payload").eq("market", market).maybeSingle();
    if (error) return { state: stateOf(error), reason: stateOf(error) === "not_connected" ? "Tabelle backstage_extras fehlt (Migration 0081)" : "nicht lesbar" };
    const view = readExtras(data as { scraped_at: unknown; payload: unknown } | null, now);
    if (!view) return { state: "none", reason: "noch kein Stand vom Haupt-PC" };
    return { state: "ok", data: view };
  } catch {
    return { state: "failed", reason: "nicht lesbar" };
  }
}

async function loadLeadSummary(sb: SupabaseClient, market: ZoeMarket): Promise<ZoeHeute["leads"]> {
  try {
    const [{ count, error }, run] = await Promise.all([
      sb.from("backstage_leads").select("handle", { count: "exact", head: true }).eq("market", market),
      // Der Zeitstempel ist optional. Sein Ausfall darf die exakte Anzahl nicht verdecken.
      Promise.resolve(sb.from("backstage_lead_runs").select("full_at").eq("market", market).maybeSingle()).catch(() => null),
    ]);
    if (error) return { state: stateOf(error), total: null, fullAt: null, reason: stateOf(error) === "not_connected" ? "Lead-Liste nicht verbunden (Migration 0081 Teil 2)" : "Lead-Liste nicht lesbar" };
    const time = !run?.error && typeof run?.data?.full_at === "string" ? Date.parse(run.data.full_at) : NaN;
    const fullAt = Number.isFinite(time) ? time : null;
    if (count == null || !Number.isSafeInteger(count) || count < 0) {
      return { state: "failed", total: null, fullAt, reason: "Anzahl der Leads unbekannt" };
    }
    return count === 0
      ? { state: "none", total: 0, fullAt, reason: "noch keine Leads gespeichert" }
      : { state: "ok", total: count, fullAt };
  } catch {
    return { state: "failed", total: null, fullAt: null, reason: "Lead-Liste nicht lesbar" };
  }
}

// Pushes heute: laufende Push-Woche (Mittwoch <= heute, nur Mi–So), Slot des heutigen Tages
async function pushSources(sb: SupabaseClient, now: Date): Promise<{ today: number | null; open: FocusInput["pushOpen"] }> {
  const day = berlinDate(now);
  const dow = new Date(day + "T12:00Z").getUTCDay();
  // Nur Sonntag braucht beide Runden: heutige Zeiten und Rücklauf für den nächsten Mittwoch.
  const idx = (dow + 7 - 3) % 7; // 0 = Mi … 4 = So
  const [slots, replies] = await Promise.all([
    idx <= 4 ? loadWeekOverview(sb, addDays(day, -idx)).catch(() => null) : null,
    dow === 0 || dow === 1 ? loadWeekOverview(sb, testWeek(now)).catch(() => null) : null,
  ]);
  const today = slots
    ? Object.values(slots.plans).filter((s) => typeof s[idx] === "string" && /^\d\d:\d\d$/.test(s[idx])).length
    : null;
  const open = replies && replies.state !== "fehlt"
    ? { open: Object.values(replies.statuses).filter((s) => s === "offen").length, deadlineAt: null }
    : null;
  return { today, open };
}

async function eventsSoon(sb: SupabaseClient, now: number) {
  try {
    // Der Fokus benötigt nur den ersten Termin, aber die Zahl aller Treffer im Fenster.
    const { data, error, count } = await sb
      .from("events")
      .select("title, start_at", { count: "exact" })
      .eq("status", "open")
      .gt("start_at", new Date(now).toISOString())
      .lte("start_at", new Date(now + 48 * 3600_000).toISOString())
      .order("start_at", { ascending: true })
      .limit(1);
    const first = data?.[0];
    if (error || typeof first?.title !== "string" || typeof first.start_at !== "string") return null;
    const startAt = Date.parse(first.start_at);
    if (!Number.isFinite(startAt)) return null;
    return {
      first: { title: first.title, startAt },
      total: count != null && Number.isSafeInteger(count) && count > 0 ? count : null,
    };
  } catch {
    return null;
  }
}

export async function loadHeute(
  sb: SupabaseClient,
  market: ZoeMarket,
  now: number,
  viewer: string,
  ctx: { indicators: ZoeHeute["indicators"]; scoutLive: number | null; supporter: number | null },
): Promise<ZoeHeute> {
  const [extras, leads, push, training, events] = await Promise.all([
    loadExtras(sb, market, now),
    loadLeadSummary(sb, market),
    market === "DE" ? pushSources(sb, new Date(now)).catch(() => ({ today: null, open: null })) : Promise.resolve({ today: null, open: null }),
    trainingCard(sb, new Date(now), market).catch(() => null),
    eventsSoon(sb, now),
  ]);
  const x: ExtrasView | undefined = extras.data;
  const focus = focusTasks({
    now,
    market,
    review: x ? { count: x.review, at: x.at } : null,
    notices: x?.notices ? { unread: x.notices.unread, at: x.at } : null,
    scoutLive: ctx.scoutLive,
    abnormal: x?.abnormal ? { total: x.abnormal.total, at: x.at } : null,
    supporter: ctx.supporter,
    pushesToday: push.today,
    pushOpen: push.open,
    academy: training && training.value !== null ? training.value : null,
    events: events ? [events.first] : null,
    eventCount: events?.total ?? null,
    // Anreiz-Rest nur mit frischem Stand
    incentive: x?.incentive?.fresh
      ? x.incentive.rows.filter((r) => r.rest !== null).map((r) => ({ rest: r.rest as number, label: r.label, unit: r.unit }))
      : null,
  });
  return { day: berlinDay(now).day, viewer: viewerKey(viewer), indicators: ctx.indicators, extras, leads, focus };
}

/** Kennzahlen-Bereich aus der juengsten gueltigen Messung (oder "nicht verbunden"). */
export function indicatorState(
  cur: { source_at: string } | null,
  items: DayIndicator[],
  state: ZoeHeuteState,
): ZoeHeute["indicators"] {
  if (state !== "ok") return { state, at: null, items: [], reason: state === "not_connected" ? "Tageskennzahlen nicht verbunden (live_day_values.metrics, 0081 Teil 3)" : "Tageskennzahlen nicht lesbar" };
  if (!cur) return { state: "none", at: null, items: [], reason: "noch keine Messung für den laufenden Backstage-Tag" };
  return { state: "ok", at: Date.parse(cur.source_at), items, ...(items.length ? {} : { reason: "Messung ohne bekannte Kennzahlen" }) };
}
