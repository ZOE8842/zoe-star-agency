// ZOE Akademie 1.4 · echter Datenstand für die Akademie (nur Server, nur lesen).
//
// Quelle: Datei aus akademie_snapshot.py (Ordner 07_Akademie), Pfad in ZOE_AKADEMIE_SNAPSHOT.
// Die Datei liegt lokal außerhalb von Repo und Drive (C:\ZOE_RUNTIME\akademie), weil sie
// Creator-Handles enthält. Fehlt sie: Zustand "nicht verbunden", nie Beispieldaten.
// Inhalt: aktueller Gruppenabgleich (4 Gruppen), bestätigte Einzelpersonen (Luana),
// gesperrte Personen und bestätigte Versandhistorie aus Schulung_Streamer_Versand.xlsx.
// Ergebnis ist ein PlanInput (lib/planung/core.ts) plus Fakten für die Z-Fold-Simulation.

import { readFile } from "node:fs/promises";
import { z } from "zod";
import { HANDLE_RE, isIsoDate, type PlanInput, type PlanPerson } from "@/lib/planung/core";
import { ROSTER_MAX_AGE_MS } from "@/lib/push/admin";
import type { FoldFacts } from "./fold";
import type { SupabaseClient } from "@supabase/supabase-js";

const Market = z.enum(["DE", "FR"]);
const LessonId = z.string().min(1).max(20).regex(/^[A-Za-z0-9]+$/);
const Snapshot = z.object({
  kind: z.literal("akademie_snapshot"),
  today: z.string().refine(isIsoDate),
  asOf: z.string().max(200),
  rosterAt: z.string().datetime({ offset: true }).nullable(),
  rosterComplete: z.boolean(),
  listAt: z.string().datetime({ offset: true }),
  groups: z.array(z.object({ market: Market, label: z.string().max(80), current: z.boolean(), ids: z.array(z.string().min(1).max(40)) })).max(20),
  people: z.array(z.object({
    market: Market,
    id: z.string().regex(/^([0-9]{5,25}|@[a-z0-9._]{1,24})$/), // Backstage-ID oder @Username der Versandliste
    idSource: z.enum(["backstage", "versandliste"]),
    handle: z.string().regex(HANDLE_RE),
    active: z.boolean(),
    extra: z.boolean(),
    blocked: z.boolean(),
    reason: z.string().max(120).optional(),
    sent: z.array(LessonId).nullable(),
    sentAt: z.record(LessonId, z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?[+-]\d{2}:\d{2}$/)),
    history: z.enum(["confirmed", "unknown"]),
    groups: z.array(z.string().max(40)),
    // Vorbereitung (22.12.): Schulungssprache und Format aus der Versandliste, optional
    lang: z.string().max(10).optional(),
    format: z.string().max(40).optional(),
    multiMarket: z.boolean().optional(),
    aliases: z.array(z.string().max(80)).max(10).optional(),
    // 1.7: Star-Status aus dem Wochenvergleich (Stand am Wert), Backstage-Berechtigung (nur DE)
    star: z.object({ reached: z.boolean().nullable(), days: z.number().min(0).max(31).nullable(), at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).nullable().optional(),
    backstage: z.boolean().nullable().optional(),
  })).max(500),
  lessons: z.array(z.object({ id: LessonId, title: z.string().max(120) })).max(50),
  lessonDays: z.record(LessonId, z.number().int().min(0).max(365)),
  unresolved: z.array(z.object({ group: z.string().max(40), market: Market, reason: z.string().max(80) })).max(200),
  // 1.7: Backstage-Berechtigung (Teamliste DE) getrennt von der Gruppenmitgliedschaft, je Handle abgeglichen
  // Codex P2: partialRecord, damit ein Datenstand mit nur einem Markt nicht abgelehnt wird
  starSource: z.partialRecord(Market, z.object({ file: z.string().max(80), at: z.string().max(20), rows: z.number().int().min(0) })).optional(),
  backstage: z.object({
    at: z.string().max(40).nullable(),
    complete: z.boolean(),
    listed: z.number().int().min(0).max(1000),
    withoutHandle: z.number().int().min(0).max(1000),
    inGroups: z.number().int().min(0).max(1000),
    backstageNotInGroups: z.array(z.string().regex(HANDLE_RE)).max(500),
    backstageOnlyInFrGroup: z.array(z.string().regex(HANDLE_RE)).max(500),
    groupNotInBackstage: z.array(z.string().regex(HANDLE_RE)).max(500),
    exceptions: z.array(z.string().regex(HANDLE_RE)).max(20),
    idChanged: z.array(z.string().regex(HANDLE_RE)).max(500),
  }).optional(),
});

export interface AkademieMeta {
  rosterAt: string | null;
  listAt: string;
  stale: boolean; // Gruppenabgleich außerhalb der letzten 48 h oder unvollständig -> keine Aufträge
  blocked: number;
  unresolved: number;
  /** Codex-P2 Update 7: ungeklaerte Faelle je Markt (fuer das Dashboard je Markt) */
  unresolvedByMarket?: { DE: number; FR: number };
  unknownHistory: number;
  renamed: number;
  multiMarket: number;
  backstage: NonNullable<z.infer<typeof Snapshot>["backstage"]> | null; // null = kein Backstage-Abgleich im Datenstand
  source?: "datenbank" | "datei"; // woher der Datenstand kam
  receivedAt?: string | null; // nur Datenbank: wann der Haupt-PC ihn geliefert hat
}

// 1.7: Status je Person (nicht gesperrt) für die Statusliste der Akademie
export interface AkademieProfile {
  id: string;
  handle: string;
  market: "DE" | "FR";
  star: { reached: boolean | null; days: number | null; at: string } | null;
  // Tabelle (Nesip 22.12.): Gruppe, Verlauf und Hinweis je Streamer
  groups: string[];
  extra: boolean;
  sent: string[] | null; // null = Verlauf unklar
  reason: string | null;
  lang: string | null; // z. B. DE, FR, TR, EN
  format: string | null; // z. B. "Folien + Video", "nur Folien"
}

export type AkademieState =
  | { kind: "ok"; data: PlanInput; facts: FoldFacts; meta: AkademieMeta; profiles: AkademieProfile[]; starSource: Partial<Record<"DE" | "FR", { file: string; at: string }>> }
  | { kind: "not_connected"; message: string }
  | { kind: "failed"; message: string };

export function parseAkademie(raw: unknown, now = Date.now()): AkademieState {
  const parsed = Snapshot.safeParse(raw);
  if (!parsed.success) return { kind: "failed", message: "Akademie-Datenstand unvollständig." };
  const s = parsed.data;
  // Verlauf und Liste müssen zusammenpassen: bestätigt <=> sent gesetzt, sentAt nur für gesendete Lektionen
  // Codex P2: jede ID genau einmal, sonst könnten sich zwei Verläufe gegenseitig überschreiben
  if (new Set(s.people.map((p) => p.id)).size !== s.people.length) {
    return { kind: "failed", message: "Doppelte ID im Akademie-Datenstand. Zuordnung prüfen." };
  }
  const lessonIds = new Set(s.lessons.map((l) => l.id));
  for (const p of s.people) {
    const ok = p.history === "confirmed"
      ? Array.isArray(p.sent) && p.sent.every((id) => lessonIds.has(id)) && Object.keys(p.sentAt).sort().join() === [...p.sent].sort().join()
      : p.sent === null && Object.keys(p.sentAt).length === 0;
    if (!ok) return { kind: "failed", message: "Akademie-Datenstand widersprüchlich. Verlauf prüfen." };
  }
  if (s.lessons.some((l) => !(l.id in s.lessonDays))) return { kind: "failed", message: "Abstände der Lektionen fehlen." };

  const people: PlanPerson[] = s.people.map((p) => ({
    market: p.market, id: p.id, handle: p.handle, active: p.active, extra: p.extra, blocked: p.blocked,
    tier: "Creator", days: null, minutes: null, diamonds: null, agency: null,
    sent: p.history === "confirmed" ? p.sent : null, // unbekannte Historie bleibt null -> academyPreview stellt zurück
  }));
  const data: PlanInput = { today: s.today, asOf: s.asOf, market: "DE", groups: s.groups, people, lessons: s.lessons, plans: {} };
  const facts: FoldFacts = {
    sentAt: Object.fromEntries(s.people.filter((p) => p.history === "confirmed").map((p) => [p.id, p.sentAt])),
    lessonDays: s.lessonDays,
  };
  const age = s.rosterAt ? now - Date.parse(s.rosterAt) : Infinity;
  const meta: AkademieMeta = {
    rosterAt: s.rosterAt,
    listAt: s.listAt,
    stale: !s.rosterComplete || !(age >= 0 && age <= ROSTER_MAX_AGE_MS),
    blocked: s.people.filter((p) => p.blocked).length,
    unresolved: s.unresolved.length,
    unresolvedByMarket: {
      DE: s.unresolved.filter((u) => u.market === "DE").length,
      FR: s.unresolved.filter((u) => u.market === "FR").length,
    },
    unknownHistory: s.people.filter((p) => !p.blocked && p.history === "unknown").length,
    renamed: s.people.filter((p) => p.aliases?.length).length,
    multiMarket: s.people.filter((p) => p.multiMarket).length,
    backstage: s.backstage ?? null,
  };
  const profiles: AkademieProfile[] = s.people.filter((p) => !p.blocked)
    .map((p) => ({ id: p.id, handle: p.handle, market: p.market, star: p.star ?? null,
      groups: p.groups, extra: p.extra, sent: p.history === "confirmed" ? p.sent : null, reason: p.reason ?? null,
      lang: p.lang ?? null, format: p.format ?? null }));
  return { kind: "ok", data, facts, meta, profiles, starSource: s.starSource ?? {} };
}

// Tabelle 0074 fehlt (noch nicht eingespielt) -> kein Fehler, sondern "nicht verbunden" bzw. Datei
function tableMissing(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  return /academy_snapshots/.test(err.message ?? "") && /does not exist|could not find/i.test(err.message ?? "");
}

// Reihenfolge: 1. Datenbank (0074, über die Admin-Sitzung, RLS), 2. lokale Datei (nur Haupt-PC).
// Keine Creator-Listen in Vercel-Variablen (Entscheidung 19.12.).
export async function loadAkademie(now = Date.now(), sb?: SupabaseClient): Promise<AkademieState> {
  if (sb) {
    try {
      const { data, error } = await sb
        .from("academy_snapshots")
        .select("payload, received_at")
        // Codex P2: neuester Stand nach QUELLZEIT (Versandliste, dann Gruppenlesung), nicht nach Ankunft,
        // damit eine verspätete alte Lieferung keinen neueren Stand verdrängt
        .order("list_at", { ascending: false })
        .order("roster_at", { ascending: false, nullsFirst: false })
        .order("received_at", { ascending: false })
        .limit(1);
      if (!error && data && data.length) {
        const st = parseAkademie((data[0] as { payload: unknown }).payload, now);
        if (st.kind === "ok") return { ...st, meta: { ...st.meta, source: "datenbank", receivedAt: String((data[0] as { received_at?: unknown }).received_at ?? "") || null } };
        return st;
      }
      if (error && !tableMissing(error)) return { kind: "failed", message: "Akademie-Datenstand in der Datenbank nicht lesbar." };
    } catch {
      return { kind: "failed", message: "Akademie-Datenstand in der Datenbank nicht erreichbar." };
    }
  }
  const file = process.env.ZOE_AKADEMIE_SNAPSHOT;
  if (!file) return { kind: "not_connected", message: "Akademie-Datenstand nicht verbunden." };
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch {
    return { kind: "failed", message: "Akademie-Datenstand konnte nicht gelesen werden." };
  }
  const st = parseAkademie(raw, now);
  return st.kind === "ok" ? { ...st, meta: { ...st.meta, source: "datei", receivedAt: null } } : st;
}
