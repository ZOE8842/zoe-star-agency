// ZOE Scout 1.1 · projektspezifische Anbindung (nur Server).
//
// requireNesip: bei JEDEM Aufruf neu requireAdmin() (Sitzung, Rolle admin, Portalpause)
//   UND portal_is_allowed_admin() (erlaubte Admin-ID aus portal_settings.admin_ids).
//   Rueckgabe {id, isAllowedAdmin:true} oder null. Keine feste Test-ID, kein Cache.
// loadScoutSnapshot: liest mit der Admin-Sitzung (RLS) die 0068-Tabellen und baut den
//   Snapshot eines Marktes (lib/scout/db-snapshot.ts). Jeder Lesefehler, jede fehlende
//   Tabelle und jedes abgeschnittene Ergebnis bricht ab (Ausnahme), nie ein leerer
//   oder halber Stand. Entscheidungen werden nie als leer angenommen.
//
// STAND 19.12.2026: gebaut und typgeprueft, NICHT gegen die Produktions-Datenbank
// ausgefuehrt (Auftrag: lesender Test nur mit lokalen Dateien). Kein Service-Role-
// Schluessel, keine Schreibzugriffe, kein RPC ausser portal_is_allowed_admin.

import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/data";
import { nextScoutWindowStart, SCOUT_DAUERBETRIEB, scoutWindowStart, sourceState, type HealthRow } from "@/lib/live/view";
import {
  buildDbSnapshot,
  type DbCheckRow,
  type DbDecisionRow,
  type DbHealthRow,
  type DbMarket,
  type DbMetricRow,
  type DbRoomRow,
  type DbSnapshot,
  type DbTeamIdRow,
  type DbTeamRow,
} from "./db-snapshot";
import { LIVE_MS } from "./config";
import { todayOnly } from "@/lib/zoe-ui/model";

// Beschriftung des Masterlisten-Umfangs (Codex-Gate P2): nur im Raumfenster gesichtete Profile
export const SCOPE_LABEL = "gesichtet in den letzten 6 h";

export async function requireNesip(): Promise<{ id: string; isAllowedAdmin: true } | null> {
  // requireAdmin leitet Nicht-Admins und abgemeldete Sitzungen um (wirft NEXT_REDIRECT)
  const { supabase, user } = await requireAdmin();
  if (!user?.id) return null;
  if (!(await hasLiveAccess(supabase))) return null;
  return { id: user.id, isAllowedAdmin: true };
}

// Lesefenster wie lib/live/data.ts (Raeume 6 h, Pruefungen 2 h)
const ROOMS_WINDOW_MS = 6 * 3600_000;
const METRICS_WINDOW_MS = 2 * 3600_000;
const CHECKS_WINDOW_MS = 2 * 3600_000;
// Obergrenzen; wird eine erreicht, ist der Stand nicht nachweislich vollstaendig → Abbruch
const LIMIT = { rooms: 4000, metrics: 8000, checks: 4000, decisions: 5000 } as const;

const ROOM_COLUMNS =
  "market,room_id,handle,handle_seen_at,creator_id,started_at,status,status_at,in_master,is_team," +
  "viewers_now,viewers_total,likes_total,diamonds_session,measured_at,source";

type Result<T> = { data: T[] | null; error: { code?: string; message?: string } | null; count?: number | null };

// Vollstaendigkeit: die exakte Gesamtzahl (count: "exact") muss der Zahl gelieferter Zeilen
// entsprechen. So faellt auch ein serverseitiges Abschneiden (PostgREST max-rows) auf,
// das unter dem angeforderten Limit liegt (Codex-Befund 19.12.).
function rowsOf<T>(name: string, res: Result<T>, limit?: number): T[] {
  if (res.error) throw new Error(`Lesen fehlgeschlagen: ${name}`);
  const rows = res.data ?? [];
  if (typeof res.count !== "number" || res.count !== rows.length) throw new Error(`Stand unvollständig: ${name}`);
  if (limit !== undefined && rows.length > limit) throw new Error(`Stand unvollständig: ${name}`);
  return rows;
}
const EXACT = { count: "exact" } as const;

export async function loadScoutSnapshot({ actor, market }: { actor: string; market: DbMarket }): Promise<DbSnapshot> {
  if (market !== "DE" && market !== "FR") throw new Error("Ungültiger Markt");
  // Sitzung erneut pruefen: Daten nur mit der Sitzung genau dieses Admins lesen
  const { supabase, user } = await requireAdmin();
  if (!user?.id || user.id !== actor || !(await hasLiveAccess(supabase))) throw new Error("Kein Zugriff");

  const now = Date.now();
  const since = (w: number) => new Date(now - w).toISOString();
  const [teamIds, rooms, metrics, checks, decisions, team, health] = await Promise.all([
    // Team-Zuordnung ohne Zeitfenster, beide Maerkte (Vorrang eigener Creator ueberall)
    supabase
      .from("live_rooms")
      .select("creator_id,handle,market", EXACT)
      .eq("is_team", true)
      .neq("source", "test")
      .limit(LIMIT.rooms + 1),
    // beide Maerkte: eigene Creator haben Vorrang in allen Maerkten
    supabase
      .from("live_rooms")
      .select(ROOM_COLUMNS, EXACT)
      .gte("status_at", since(ROOMS_WINDOW_MS))
      .order("status_at", { ascending: false })
      .limit(LIMIT.rooms + 1),
    supabase
      .from("live_room_metrics")
      .select("market,room_id,measured_at,source,viewers_now,viewers_total,likes_total,diamonds_session", EXACT)
      .eq("market", market)
      .gte("measured_at", since(METRICS_WINDOW_MS))
      .order("measured_at", { ascending: false })
      .limit(LIMIT.metrics + 1),
    supabase
      .from("live_eligibility_checks")
      .select("market,creator_id,room_id,result,checked_at", EXACT)
      .eq("market", market)
      .gte("checked_at", since(CHECKS_WINDOW_MS))
      .order("checked_at", { ascending: false })
      .limit(LIMIT.checks + 1),
    // Entscheidungen gelten marktuebergreifend
    supabase.from("live_decisions").select("creator_id,state,version,handle,market", EXACT).limit(LIMIT.decisions + 1),
    supabase.from("live_team_backstage").select("market,scraped_at,live_now", EXACT),
    supabase
      .from("live_source_health")
      .select("service,market,state,last_success_at,last_error_at,last_error_kind,reported_at", EXACT)
      .eq("service", "scout_feed"),
  ]);

  return buildDbSnapshot(market, {
    teamIds: rowsOf("live_rooms (Team)", teamIds as unknown as Result<DbTeamIdRow>, LIMIT.rooms),
    // ZOE 1.6: gleiche Tagesregel wie ZOE-Ansicht und LIVE-Raster (Vortag ohne neue Meldung raus).
    // Vollstaendigkeit wird vorher an der ungefilterten Menge geprueft.
    rooms: todayOnly(rowsOf("live_rooms", rooms as unknown as Result<DbRoomRow>, LIMIT.rooms), now, (r) => Date.parse(r.status_at)),
    metrics: rowsOf("live_room_metrics", metrics as unknown as Result<DbMetricRow>, LIMIT.metrics),
    checks: rowsOf("live_eligibility_checks", checks as unknown as Result<DbCheckRow>, LIMIT.checks),
    decisions: rowsOf("live_decisions", decisions as unknown as Result<DbDecisionRow>, LIMIT.decisions),
    team: rowsOf("live_team_backstage", team as unknown as Result<DbTeamRow>),
    health: rowsOf("live_source_health", health as unknown as Result<DbHealthRow>),
  }, { now, liveMs: LIVE_MS, scope: SCOPE_LABEL, ...feedQuietFor(health, market, now) });
}

// Scout-Fenster (Codex-Gate P1, 20.12.2026): dieselbe fehlerbewahrende Einordnung
// wie das LIVE-Raster (sourceState in lib/live/view.ts). "Ausserhalb Scout-Fenster"
// nur, wenn kein ungeloester echter Fehler vorliegt; sonst bleibt es ein Ausfall.
function feedQuietFor(
  health: { data: unknown; error: unknown },
  market: string,
  now: number,
): { feedQuiet?: boolean; feedNextAt?: number; feedSinceAt?: number } {
  // Hotfix 7.1.10 (Nesip 23.12.2026): 24 Std. Betrieb, keine geplante Ruhe. Ein fehlender
  // Feed erscheint nie als "Außerhalb Scout-Fenster", sondern als Ausfall.
  if (SCOUT_DAUERBETRIEB) return {};
  if (health.error || !Array.isArray(health.data)) return {};
  const ms = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null);
  const rows: HealthRow[] = (health.data as Record<string, unknown>[]).map((h) => ({
    service: String(h.service ?? ""),
    market: String(h.market ?? ""),
    state: String(h.state ?? ""),
    lastSuccessAt: ms(h.last_success_at),
    lastErrorAt: ms(h.last_error_at),
    lastErrorKind: typeof h.last_error_kind === "string" ? h.last_error_kind : null,
    reportedAt: ms(h.reported_at),
  }));
  if (sourceState(rows, "scout_feed", market, now) !== "outside_window") return {};
  // Codex P2 (Runde 2): Anlaufzeit getrennt. Laeuft ein Fenster schon (erste
  // Minuten), wird dessen Beginn uebertragen, die naechste Zeit nur ausserhalb.
  const since = scoutWindowStart(now);
  if (since !== null) return { feedQuiet: true, feedSinceAt: since };
  const next = nextScoutWindowStart(now);
  return { feedQuiet: true, ...(next !== null ? { feedNextAt: next } : {}) };
}
