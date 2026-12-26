// ZOE Planung 1.0 · Datenstand laden (nur Server, nur lesen).
//
// Quelle 1: Push-Wochen-Entwurf (Unterchat Push-Woche), Datei im Format PlanInput.
//   Pfad aus ZOE_PLANUNG_SNAPSHOT. Die Datei liegt außerhalb des Repos (Drive),
//   damit keine Creator-Liste eingecheckt wird. Fehlt sie: "Nicht verbunden",
//   nie Beispieldaten.
// Quelle 2: vorhandene Push-Speicherung tiktok_push_requests (Portal-Wunschzeiten),
//   nur lesend über die Sitzung des Admins (RLS tpr_admin_all). Treffer über
//   profiles.tiktok_username = handle. Nichts wird geschrieben.

import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HANDLE_RE, addDays, isIsoDate, isSlotRow, planKey, pushWeek, roster, type PlanInput, type SlotRow } from "./core";

// Portal-Zeile einzeln prüfen (Codex P2): fehlerhafte Einträge überspringen, Rest bleibt
const PortalSlots = z.array(z.object({ date: z.string(), time: z.string() }).passthrough()).max(20);

const Market = z.enum(["DE", "FR"]);
const Snapshot = z.object({
  today: z.string().refine(isIsoDate),
  asOf: z.string().max(200),
  rosterAt: z.string().datetime({ offset: true }).optional(), // Zeitpunkt des Gruppenabgleichs
  market: Market,
  groups: z.array(z.object({ market: Market, label: z.string().max(80), current: z.boolean(), ids: z.array(z.string().min(1).max(40)) })).max(20),
  people: z.array(z.object({
    market: Market,
    id: z.string().regex(/^([0-9]{5,25}|@[a-z0-9._]{1,24})$/), // 0102: Backstage-ID oder @handle (ohne Backstage-ID)
    handle: z.string().regex(HANDLE_RE),
    active: z.boolean(),
    extra: z.boolean().optional(),
    blocked: z.boolean().optional(),
    tier: z.string().max(40),
    days: z.number().nullable(),
    minutes: z.number().nullable(),
    diamonds: z.number().nullable(),
    agency: z.number().nullable(),
    sent: z.array(z.string().max(20)).nullable(),
    language: z.enum(["DE", "FR", "TR", "EN"]).optional(), // Sprache der Nachricht, unabhängig vom Land
  })).max(500),
  lessons: z.array(z.object({ id: z.string().max(20), title: z.string().max(120) })).max(50),
  plans: z.record(z.string(), z.unknown()),
});

export type SnapshotState =
  | { kind: "ok"; data: PlanInput; portalRows: number; portalNote: string; rosterAt: string | null }
  | { kind: "not_connected"; message: string }
  | { kind: "failed"; message: string };

// Snapshot nur aus Datei (ohne Portal-Zeiten); für Serveraktionen.
export async function readSnapshotFile(): Promise<SnapshotState> {
  // lokal: Dateipfad; Vercel-Vorschau: Inhalt als Base64 in ZOE_PLANUNG_SNAPSHOT_B64 (nur Preview-Umgebung)
  const file = process.env.ZOE_PLANUNG_SNAPSHOT;
  const b64 = process.env.ZOE_PLANUNG_SNAPSHOT_B64;
  if (!file && !b64) return { kind: "not_connected", message: "Datenstand nicht verbunden (ZOE_PLANUNG_SNAPSHOT fehlt)." };
  let raw: unknown;
  try {
    raw = JSON.parse(file ? await readFile(file, "utf8") : Buffer.from(b64!, "base64").toString("utf8"));
  } catch {
    return { kind: "failed", message: "Datenstand konnte nicht gelesen werden." };
  }
  const parsed = Snapshot.safeParse(raw);
  if (!parsed.success) return { kind: "failed", message: "Datenstand unvollständig. Gruppen und Profile prüfen." };
  const data = parsed.data as PlanInput;
  // Doppelte Handles mit verschiedener ID: nicht raten, Ausfall anzeigen
  const seen = new Map<string, string>();
  for (const p of data.people) {
    const h = p.handle.toLowerCase();
    if (seen.has(h) && seen.get(h) !== p.id) return { kind: "failed", message: "Doppelter Name im Datenstand. Zuordnung prüfen." };
    seen.set(h, p.id);
  }
  try {
    roster(data, "DE");
  } catch {
    return { kind: "failed", message: "Datenstand unvollständig. Gruppen und Profile prüfen." };
  }
  data.plans = Object.fromEntries(Object.entries(data.plans).filter(([, v]) => isSlotRow(v))) as Record<string, SlotRow>;
  return { kind: "ok", data, portalRows: 0, portalNote: "", rosterAt: parsed.data.rosterAt ?? null };
}

// Portal-Wunschzeiten der Planungswoche als Vorbelegung (je Person und Tag die erste Zeit).
async function withPortal(sb: SupabaseClient, base: Extract<SnapshotState, { kind: "ok" }>): Promise<SnapshotState> {
  const data = base.data;
  const start = pushWeek(data.today);
  const monday = addDays(start, -2);
  try {
    const { data: rows, error } = await sb
      .from("tiktok_push_requests")
      .select("profile_id, status, requested_slots")
      .eq("week_start_monday", monday)
      .neq("status", "cancelled")
      .limit(500);
    if (error) return { ...base, portalNote: "Portal-Wunschzeiten nicht lesbar." };
    const ids = Array.from(new Set((rows ?? []).map((r) => r.profile_id as string)));
    const { data: profs } = ids.length
      ? await sb.from("profiles").select("id, tiktok_username").in("id", ids)
      : { data: [] as { id: string; tiktok_username: string | null }[] };
    const handleOf = new Map((profs ?? []).map((p) => [p.id, (p.tiktok_username ?? "").replace(/^@/, "").toLowerCase()]));
    const byHandle = new Map(data.people.filter((p) => p.market === "DE").map((p) => [p.handle.toLowerCase(), p.id]));
    let n = 0;
    for (const r of rows ?? []) {
      const id = byHandle.get(handleOf.get(r.profile_id as string) ?? "");
      if (!id) continue;
      const key = planKey("DE", start, id);
      const row: SlotRow = [...(data.plans[key] ?? ["", "", "", "", ""])] as SlotRow;
      const slots = PortalSlots.safeParse(r.requested_slots ?? []);
      if (!slots.success) continue;
      for (const s of slots.data) {
        const i = [0, 1, 2, 3, 4].find((k) => addDays(start, k) === s.date);
        const t = s.time.slice(0, 5);
        if (i !== undefined && !row[i] && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) row[i] = t;
      }
      data.plans[key] = row;
      n++;
    }
    return { ...base, data, portalRows: n, portalNote: n ? `${n} Portal-Anfragen übernommen (nur lesend).` : "Keine Portal-Anfragen für diese Woche." };
  } catch {
    return { ...base, portalNote: "Portal-Wunschzeiten nicht erreichbar." };
  }
}

// Monatswerte DE nur lesend aus den vorhandenen Tabellen (Entscheidung Nesip 19.12.):
//   creator_monthly_metrics (handle + Monat): gültige Tage, LIVE-Minuten, Diamanten
//   creator_revenue_metrics (handle + Monat): total_revenue_usd = Backstage-Zuordnung je Creator
// Schlüssel ist tiktok_handle_normalized (Migration 0046). Keine Hochrechnung, fehlend bleibt null.
const num = (v: unknown): number | null => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// Monatswerte lesen (gemeinsam für Planung und Finanzen 1.6). Nur lesend über die Admin-Sitzung (RLS).
// handles = null -> alle Creator des Monats. Fehler werden gemeldet, nie als 0 gefüllt.
export interface MonthlyRow { valid_live_days: number | null; live_minutes_total: number | null; diamonds_month: number | null; synced_at: string | null }
export interface RevenueRow { total_revenue_usd: number | null; forecast_bonus_usd: number | null; synced_at: string | null }
export interface MonthlyMetrics {
  month: string;
  monthly: Map<string, MonthlyRow>;
  revenue: Map<string, RevenueRow>;
  monthlyError: boolean;
  revenueError: boolean;
  lastSyncedAt: string | null;
}

// Seitenweise lesen (Codex P2): nie still bei 1.000 Zeilen abschneiden. Mehr als maxPages Seiten -> error.
// make(from, to) baut die Abfrage jedes Mal neu, weil eine Supabase-Abfrage nur einmal ausgeführt werden kann.
type Page = { data: unknown[] | null; error: unknown };
export async function readAllPages(make: (from: number, to: number) => PromiseLike<Page>, pageSize = 1000, maxPages = 20): Promise<{ data: Record<string, unknown>[]; error: boolean }> {
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < maxPages; i++) {
    const r = await make(i * pageSize, (i + 1) * pageSize - 1);
    if (r.error) return { data: out, error: true };
    const rows = (r.data ?? []) as Record<string, unknown>[];
    out.push(...rows);
    if (rows.length < pageSize) return { data: out, error: false };
  }
  return { data: out, error: true }; // zu viele Zeilen: als unvollständig melden
}

export async function readMonthlyMetrics(sb: SupabaseClient, month: string, handles: string[] | null): Promise<MonthlyMetrics> {
  const mq = (from: number, to: number) => {
    let q = sb.from("creator_monthly_metrics")
      .select("tiktok_handle_normalized, valid_live_days, live_minutes_total, diamonds_month, synced_at")
      .eq("month", month);
    if (handles) q = q.in("tiktok_handle_normalized", handles);
    return q.order("tiktok_handle_normalized").range(from, to);
  };
  const rq = (from: number, to: number) => {
    let q = sb.from("creator_revenue_metrics")
      .select("tiktok_handle_normalized, total_revenue_usd, forecast_bonus_usd, synced_at")
      .eq("period_month", month);
    if (handles) q = q.in("tiktok_handle_normalized", handles);
    return q.order("tiktok_handle_normalized").range(from, to);
  };
  const [m, r] = await Promise.all([readAllPages(mq), readAllPages(rq)]);
  const stamps: string[] = [];
  const monthly = new Map<string, MonthlyRow>();
  for (const x of m.error ? [] : m.data) {
    monthly.set(String(x.tiktok_handle_normalized), { valid_live_days: num(x.valid_live_days), live_minutes_total: num(x.live_minutes_total), diamonds_month: num(x.diamonds_month), synced_at: x.synced_at ? String(x.synced_at) : null });
    if (x.synced_at) stamps.push(String(x.synced_at));
  }
  const revenue = new Map<string, RevenueRow>();
  for (const x of r.error ? [] : r.data) {
    revenue.set(String(x.tiktok_handle_normalized), { total_revenue_usd: num(x.total_revenue_usd), forecast_bonus_usd: num(x.forecast_bonus_usd), synced_at: x.synced_at ? String(x.synced_at) : null });
    if (x.synced_at) stamps.push(String(x.synced_at));
  }
  return { month, monthly, revenue, monthlyError: !!m.error, revenueError: !!r.error, lastSyncedAt: stamps.sort().pop() ?? null };
}

async function withMonthly(sb: SupabaseClient, base: Extract<SnapshotState, { kind: "ok" }>): Promise<Extract<SnapshotState, { kind: "ok" }>> {
  const data = base.data;
  const month = data.today.slice(0, 8) + "01";
  const handles = data.people.filter((p) => p.market === "DE").map((p) => p.handle.toLowerCase());
  if (!handles.length) return base;
  try {
    const mm = await readMonthlyMetrics(sb, month, handles);
    for (const p of data.people) {
      if (p.market !== "DE") continue;
      const h = p.handle.toLowerCase();
      const a = mm.monthly.get(h), b = mm.revenue.get(h);
      // Codex P2: nur Werte des abgefragten Monats zeigen, alte Snapshot-Werte nie stehen lassen
      p.days = p.minutes = p.diamonds = p.agency = null;
      if (a) {
        p.days = a.valid_live_days;
        p.minutes = a.live_minutes_total;
        p.diamonds = a.diamonds_month;
      }
      if (b) p.agency = b.total_revenue_usd;
    }
    const last = mm.lastSyncedAt;
    const note = mm.monthlyError || mm.revenueError
      ? "Monatswerte nicht vollständig lesbar"
      : `Monatswerte ${mm.monthly.size}/${handles.length} Creator` + (last ? `, Stand ${new Date(last).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })}` : "");
    data.asOf = data.asOf + " · " + note;
    return { ...base, data };
  } catch {
    data.asOf = data.asOf + " · Monatswerte nicht erreichbar";
    return { ...base, data };
  }
}

export async function loadSnapshot(sb: SupabaseClient): Promise<SnapshotState> {
  const base = await readSnapshotFile();
  if (base.kind !== "ok") return base;
  return withPortal(sb, await withMonthly(sb, base));
}
