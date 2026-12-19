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
  market: Market,
  groups: z.array(z.object({ market: Market, label: z.string().max(80), current: z.boolean(), ids: z.array(z.string().min(1).max(40)) })).max(20),
  people: z.array(z.object({
    market: Market,
    id: z.string().regex(/^[0-9]{5,25}$/),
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
  })).max(500),
  lessons: z.array(z.object({ id: z.string().max(20), title: z.string().max(120) })).max(50),
  plans: z.record(z.string(), z.unknown()),
});

export type SnapshotState =
  | { kind: "ok"; data: PlanInput; portalRows: number; portalNote: string }
  | { kind: "not_connected"; message: string }
  | { kind: "failed"; message: string };

// Snapshot nur aus Datei (ohne Portal-Zeiten); für Serveraktionen.
export async function readSnapshotFile(): Promise<SnapshotState> {
  const file = process.env.ZOE_PLANUNG_SNAPSHOT;
  if (!file) return { kind: "not_connected", message: "Datenstand nicht verbunden (ZOE_PLANUNG_SNAPSHOT fehlt)." };
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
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
  return { kind: "ok", data, portalRows: 0, portalNote: "" };
}

// Portal-Wunschzeiten der Planungswoche als Vorbelegung (je Person und Tag die erste Zeit).
export async function loadSnapshot(sb: SupabaseClient): Promise<SnapshotState> {
  const base = await readSnapshotFile();
  if (base.kind !== "ok") return base;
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
