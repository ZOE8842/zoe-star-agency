// Push · Wochenempfänger vom Haupt-PC (serverseitige Quelle statt lokaler Datei, Auftrag 20.12.2026).
// Prüft den Abgleich und übergibt ihn an push_sync_roster (Migration 0070, nur service_role).
// Keine Creator-Liste in Vercel-Variablen: Die Liste kommt bei jedem Abgleich frisch vom Haupt-PC.

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

// 0102 (26.12.2026): Schlüssel = Backstage-Creator-ID (Ziffern) ODER „@handle“ (klein) für Gruppenmitglieder ohne
// Backstage-ID (Quelle Gruppenlesung). Ein @-Schlüssel muss genau zum Handle der Zeile passen (wie in der Datenbank).
export const PUSH_KEY_RE = /^([0-9]{5,25}|@[a-z0-9._]{1,24})$/;
export const keyMatchesHandle = (key: string, handle: string) => !key.startsWith("@") || key === "@" + handle.toLowerCase();

const Row = z.object({
  creator_id: z.string().regex(PUSH_KEY_RE),
  handle: z.string().regex(/^[a-zA-Z0-9._]{1,24}$/),
  language: z.enum(["DE", "FR", "TR", "EN"]).default("DE"),
  origin: z.enum(["gruppe", "einzeln"]),
  eligible: z.boolean(),
  blocked_reason: z.string().max(80).nullable().optional(),
}).strict().refine((r) => keyMatchesHandle(r.creator_id, r.handle), { message: "key_handle_mismatch" });

export const RosterPush = z.object({
  market: z.literal("DE"),                                   // FR: keine Pushes (nicht Elite)
  week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  synced_at: z.string().datetime({ offset: true }),          // Zeitpunkt des Gruppenabgleichs
  complete: z.boolean(),                                     // alle Gruppen vollständig gelesen?
  source: z.string().max(60).default("haupt-pc"),
  rows: z.array(Row).max(500),
}).strict();
export type RosterPush = z.infer<typeof RosterPush>;

export type SyncResult =
  | { ok: true; rows: number; removed: number; campaignId: string }
  | { ok: false; status: number; reason: string };

// Je Backstage-ID genau einmal; gleiche ID zweimal = unklar -> ablehnen statt raten
export function checkRoster(p: RosterPush): string | null {
  const ids = new Set<string>(), handles = new Map<string, string>();
  for (const r of p.rows) {
    if (ids.has(r.creator_id)) return "duplicate_id";
    ids.add(r.creator_id);
    const h = r.handle.toLowerCase();
    if (handles.has(h) && handles.get(h) !== r.creator_id) return "duplicate_handle";
    handles.set(h, r.creator_id);
  }
  return null;
}

export function isKeyConflict(error: { code?: string; message?: string }): boolean {
  return error.code === "23505" || /push_recipients_campaign_handle_uq/.test(error.message ?? "");
}

export async function pushRoster(sb: SupabaseClient, p: RosterPush): Promise<SyncResult> {
  const bad = checkRoster(p);
  if (bad) return { ok: false, status: 422, reason: bad };
  const { data, error } = await sb.rpc("push_sync_roster", {
    p_market: p.market, p_week_start: p.week_start, p_rows: p.rows,
    p_synced_at: p.synced_at, p_complete: p.complete, p_source: p.source,
  });
  // 0102: Handle steht in dieser Runde schon unter anderem Schlüssel (eindeutiger Index) -> keine Dublette anlegen
  if (error) return isKeyConflict(error) ? { ok: false, status: 409, reason: "key_conflict" } : { ok: false, status: 503, reason: "store_unavailable" };
  const d = data as { ok?: boolean; reason?: string; rows?: number; removed?: number; campaign_id?: string };
  if (!d?.ok) return { ok: false, status: 409, reason: d?.reason ?? "rejected" };
  return { ok: true, rows: d.rows ?? 0, removed: d.removed ?? 0, campaignId: String(d.campaign_id) };
}
