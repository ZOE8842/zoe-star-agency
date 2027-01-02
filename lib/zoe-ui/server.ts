// ZOE-UI 1.0 · Datenaufbereitung (nur Server, aufgerufen aus
// app/portal/admin/zoe/actions.ts nach requireAdmin + portal_is_allowed_admin).
//
// Quellen (beide in Produktion vorhanden, nur LESEN mit der Admin-Sitzung, RLS):
//   * 0068 live_rooms / live_eligibility_checks / live_decisions /
//     live_source_health / live_team_backstage (ueber lib/live/data.ts)
//   * 0067 backstage_overview_snapshots (Heute, eigene Creator)
// Kein Service-Role-Schluessel, keine Schreibzugriffe, keine Demo-Daten.

import { hoechstens, nachSchluessel, readKeyset } from "../live/paged";
import type { SupabaseClient } from "@supabase/supabase-js";
import { agencyEvidence, buildBoard, isMissingRelation, loadLiveData, selectInput, type BoardView, type LiveData } from "@/lib/live/data";
import { BOARD_CHECK_TTL_MS, BOARD_FEED_TTL_MS, BOARD_SEEN_TTL_MS, MARKETS, select } from "@/lib/live/selection";
import { eulerOverview, normalizeLiveHandle, sourceLabel, sourceState, tiktokLiveUrl, TEAM_LIVE_STALE_MS } from "@/lib/live/view";
import { CARD_HISTORY_TIMEOUT_MS, cardScopeRooms, deadlineClient, historyHint, loadBeobachtet, pageRooms, supporterHistory } from "./history";
import { applyFieldMetrics, dropTeamAlt, fieldWindowStart, loadFieldMetrics } from "./field-metrics";
import { prepareCreatorDetails, type OfficialCreator } from "./creator-detail";
import { readMonthlyMetrics } from "@/lib/planung/snapshot";
import { alertState, roomAttribution, attributeEvents, markingsFor, supportFor, tileHint, type ZoeSupport } from "@/lib/supporter/events";
import { historySupporter, supporterAlerts } from "@/lib/zoe-ui/supporter";
import {
  computeDelta,
  formatAge,
  formatLocal,
  freshness,
  overviewSession,
  parseCardNumber,
  parseCount,
  parsePercent,
  pickPreviousHour,
  type SnapshotLite,
} from "@/lib/backstage/overview-parse";
import {
  berlinDayStart,
  liveHandleOk,
  ownListState,
  buildCandidates,
  countsFor,
  istFreiLive,
  coverageFor,
  funnelFor,
  funnelText,
  scoutEmptyText,
  scoutGap,
  planWeek,
  queryProfiles,
  resortAfterFields,
  type CandOwn,
  type CandRoom,
  type ZoeMarket,
  type ZoeTeamStand,
  ZOE_MARKETS,
  type ZoeMasterProfile,
  type ZoeRequest,
  type ZoeResponse,
  type ZoeSummary,
  type ZoeHeute,
  type ZoeHeuteState,
  rosterFromRows,
  raumKennung,
  type RosterRow,
} from "./model";
import { buildDashboard, type DashBoard } from "./dashboard";
import { applyDayValue, dayIndicators, latestDayValue, type DayValueRow } from "./day-value";
import { indicatorState, loadHeute } from "./heute-load";
import { mitZeitmessung, type Zeitmesser } from "./zeitmessung";

const TZ = "Europe/Berlin";
const OWN_HISTORY_DAYS = 7;
// Hotfix start-1: LIVE-Liste gilt nach 15 Min. als veraltet (10-min-Takt + 5 Min. Puffer)
// Update 7: gleiche Grenze wie TEAM_LIVE_STALE_MS (10-Min.-Takt + 5 Min.)
const LIVE_LIST_STALE_MIN = 15;

export type QueryOutcome = { ok: true; data: ZoeResponse } | { ok: false; message: string };

// ── Backstage-Uebersicht (0067) ─────────────────────────────────────────────

interface SnapRow {
  scraped_at: string;
  logical_today_start: string | null;
  live_status: "listed" | "confirmed_empty" | "unknown";
  live_list_complete: boolean | null;
  live_count: number | null;
  live_now: unknown;
  live_total: number | null;
  diamonds_current_raw: string | null;
  diamonds_yesterday_raw: string | null;
  active_creators_current_raw: string | null;
  active_creators_yesterday_raw: string | null;
  valid_active_creators_current_raw: string | null;
  new_creators_current_raw: string | null;
  go_live_rate_current_raw: string | null;
  valid_go_live_rate_current_raw: string | null;
  // ZOE 1.4: Monatsabruf (chart.backstage = Ist-Bonus, Toepfe, Backstage-Prognose)
  chart: unknown;
  chart_month: string | null;
}

const SNAP_COLUMNS =
  "scraped_at,logical_today_start,live_status,live_list_complete,live_count,live_total,live_now," +
  "diamonds_current_raw,diamonds_yesterday_raw,active_creators_current_raw,active_creators_yesterday_raw," +
  "valid_active_creators_current_raw,new_creators_current_raw," +
  "go_live_rate_current_raw,valid_go_live_rate_current_raw";
// ZOE 1.5 (Tempo): Monatsabruf (jsonb, ca. 1 KB je Zeile) nur fuer den neuesten Stand
// laden, nicht fuer alle bis zu 400 Zeilen der Wochenhistorie.

type SnapState = { kind: "ok"; rows: SnapRow[] } | { kind: "empty" } | { kind: "missing" } | { kind: "failed" };

async function loadSnapshots(sb: SupabaseClient, market: ZoeMarket, now: number): Promise<SnapState> {
  try {
    // ZOE 1.5 (Tempo): Wochenhistorie ohne Monatsabruf und der neueste Monatsabruf
    // parallel (keine zusaetzliche Rundreise nacheinander).
    const [hist, latestChart] = await Promise.all([
      sb
        .from("backstage_overview_snapshots")
        .select(SNAP_COLUMNS)
        .eq("region", market)
        .gte("scraped_at", new Date(now - OWN_HISTORY_DAYS * 86_400_000).toISOString())
        .order("scraped_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(400),
      sb
        .from("backstage_overview_snapshots")
        .select("scraped_at,chart,chart_month")
        .eq("region", market)
        .order("scraped_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1),
    ]);
    const { data, error } = hist;
    if (error) return isMissingRelation(error) ? { kind: "missing" } : { kind: "failed" };
    const rows = (data ?? []) as unknown as SnapRow[];
    if (!rows.length) return { kind: "empty" };
    // Monatsabruf nur, wenn er zur selben Messzeit wie der neueste Stand gehoert
    type Top = { scraped_at?: string; chart?: unknown; chart_month?: string | null } | null;
    let top = ((latestChart.data ?? [])[0] ?? null) as Top;
    // Codex P3: kam zwischen beiden Abfragen ein neuer Import, gezielt zur Messzeit der Historie nachladen
    if (!latestChart.error && top && top.scraped_at !== rows[0].scraped_at) {
      const again = await sb
        .from("backstage_overview_snapshots")
        .select("scraped_at,chart,chart_month")
        .eq("region", market)
        .eq("scraped_at", rows[0].scraped_at)
        .limit(1);
      top = ((again.data ?? [])[0] ?? null) as Top;
    }
    const same = !!top && !latestChart.error && top.scraped_at === rows[0].scraped_at;
    for (let k = 0; k < rows.length; k++) {
      rows[k] = { ...rows[k], chart: k === 0 && same ? top!.chart ?? null : null, chart_month: k === 0 && same ? top!.chart_month ?? null : null };
    }
    return { kind: "ok", rows };
  } catch {
    return { kind: "failed" };
  }
}

type OverviewLive = Pick<CandOwn, "handle" | "diamonds" | "diamondsRounded" | "diamondsAt" | "roomId" | "teamMetrics" | "teamMeasuredAt">;
// Karten-Korrektur P2-1: Backstage kuerzt grosse Werte auf K/M ("1.2K", "3m"). Die Zahl ist dann
// nur gerundet, auch wenn diamonds_status "ok" meldet.
const ROUNDED_RAW_RE = /[0-9]\s*[km]\s*$/i;
function liveList(v: unknown, measured = NaN): OverviewLive[] {
  if (!Array.isArray(v)) return [];
  const out: OverviewLive[] = [];
  const byRoom = new Map<string, number>();
  const byHandle = new Map<string, number>();
  for (const e of v as { username?: unknown; diamonds?: unknown; diamonds_raw?: unknown }[]) {
    if (!e || typeof e.username !== "string") continue;
    const handle = normalizeLiveHandle(e.username);
    if (!handle) continue;
    const row: OverviewLive = { handle, diamonds: typeof e.diamonds === "number" && Number.isFinite(e.diamonds) ? e.diamonds : null };
    if (row.diamonds !== null && typeof e.diamonds_raw === "string" && ROUNDED_RAW_RE.test(e.diamonds_raw.trim())) row.diamondsRounded = true;
    // Karten-Korrektur P1-2: Messzeit des Diamantenwerts = Stand der Uebersicht
    if (row.diamonds !== null && Number.isFinite(measured)) row.diamondsAt = measured;
    byHandle.set(handle,(byHandle.get(handle) ?? 0)+1);
    const session = overviewSession(e, measured);
    if (session.room_id) {
      row.roomId = session.room_id;
      byRoom.set(row.roomId,(byRoom.get(row.roomId) ?? 0)+1);
      row.teamMeasuredAt = measured;
      row.teamMetrics = { start: session.started_at ? Date.parse(session.started_at) : null,
        eyes: session.viewers_now ?? null, views: session.viewers_total ?? null };
    }
    out.push(row);
  }
  return out.map(e => e.roomId && (byRoom.get(e.roomId)!==1 || byHandle.get(e.handle)!==1)
    ? { handle:e.handle, diamonds:e.diamonds,
        ...(e.diamondsRounded ? { diamondsRounded: true } : {}), ...(e.diamondsAt != null ? { diamondsAt: e.diamondsAt } : {}) } : e);
}

function lite(r: SnapRow): SnapshotLite {
  return {
    scraped_at: r.scraped_at,
    logical_today_start: r.logical_today_start,
    diamonds: parseCardNumber(r.diamonds_current_raw),
    go_live_rate: parsePercent(r.go_live_rate_current_raw),
    valid_go_live_rate: parsePercent(r.valid_go_live_rate_current_raw),
  };
}

interface OwnInfo {
  // ZOE 1.4: Messzeit der vollstaendigen Team-Liste (ms), wenn teamNow sie verwendet
  teamAt?: number;
  // 23.12.: Zeit der Uebersicht (Seite 1), wenn fillPartialOverview sie aus dem Team-Stand ergaenzt hat
  pageOneAt?: number;
  own: CandOwn[];
  stale: boolean;
  liveCount: number | null;
  summary: ZoeSummary;
  text: string;
}

const EMPTY_SUMMARY: ZoeSummary = {
  asOf: "kein Stand",
  today: null,
  yesterday: null,
  active: null,
  month: null,
  growth: null,
  rate: null,
  bonus: null,
  forecast: null,
};

// Hotfix start-1 (Nesip 04:55 "Alle Creator geht nicht"): Bestand der eigenen Creator.
// Quelle: creator_backstage_meta (Backstage-Creator-Karten, taeglicher Abgleich, nur DE,
// Lesen nur fuer Admins per RLS). Aktuell = Teil des neuesten Abgleichs (bis 36 h davor)
// und Betreuung nicht beendet. FR hat keine solche Quelle.
type RosterState = { kind: "ok"; handles: string[]; at: string } | { kind: "none"; reason: string };

export async function loadRoster(sb: SupabaseClient, market: ZoeMarket, now: number): Promise<RosterState> {
  try {
    const { data, error } = await sb
      .from("creator_backstage_meta")
      .select("tiktok_handle_normalized,synced_at,management_period_end,market:raw_snapshot->>market")
      // Codex-P2: Markt VOR dem Limit filtern (Zeilen ohne Markt = DE), sonst koennten
      // 1000 neuere Zeilen des anderen Markts den Bestand verdraengen
      .or(market === "DE" ? "raw_snapshot->>market.eq.DE,raw_snapshot->>market.is.null" : "raw_snapshot->>market.eq.FR")
      .order("synced_at", { ascending: false })
      .limit(1000);
    if (error) return { kind: "none", reason: "Creator-Bestand nicht lesbar." };
    const r = rosterFromRows((data ?? []) as RosterRow[], now, normalizeLiveHandle, market);
    if (r) return { kind: "ok", ...r };
    return { kind: "none", reason: market === "FR" ? "Für FR ist kein Creator-Bestand angebunden." : "Creator-Bestand leer." };
  } catch {
    return { kind: "none", reason: "Creator-Bestand nicht lesbar." };
  }
}

// known und rosterExtra sind je Markt disjunkt. Der Bestandszähler nennt keine Identitäten.
function rosterNotice(roster: Extract<RosterState, { kind: "ok" }>, total: number, snaps: SnapState): string {
  const extra = total - roster.handles.length;
  const snapshot = snaps.kind === "ok" ? snaps.rows[0] : undefined;
  let text = ` Alle Creator · ${total} ${total === 1 ? "Profil" : "Profile"} vor Filtern.` +
    ` Kartenabgleich vom ${formatLocal(roster.at, TZ)} · ${roster.handles.length} ${roster.handles.length === 1 ? "Profil" : "Profile"}.`;
  if (extra > 0) text += ` Dazu ${extra} ${extra === 1 ? "weiteres Profil" : "weitere Profile"} aus den LIVE-Listen der letzten ${OWN_HISTORY_DAYS} Tage.`;
  if (snapshot?.live_total == null) return text;
  text += ` Backstage meldet insgesamt ${snapshot.live_total} (Stand ${formatLocal(snapshot.scraped_at, TZ)}).`;
  if (snapshot.live_total > total) text += " Die Profilliste ist noch unvollständig.";
  if (snapshot.live_total < total) text += " Die Profilliste enthält mehr Einträge als der gemeldete Bestand.";
  return text;
}

// Update 6: offener oder laufender Aktualisierungsauftrag (0076) fuer Jetzt LIVE dieses Markts?
// Fehlt 0076 oder scheitert der Abruf: false (dann bleibt die bisherige Anzeige "veraltet").
async function refreshPending(sb: SupabaseClient, market: ZoeMarket, now: number): Promise<boolean> {
  try {
    const { data, error } = await sb.rpc("live_refresh_status", { p_market: market, p_bereich: "jetzt_live" });
    if (error || !data) return false;
    const d = data as { status?: string; requested_at?: string };
    const at = d.requested_at ? Date.parse(d.requested_at) : NaN;
    return (d.status === "offen" || d.status === "laeuft") && Number.isFinite(at) && now - at < 3 * 60_000;
  } catch {
    return false;
  }
}

// Abgelaufener Stand waehrend eines laufenden Auftrags: Text "wird aktualisiert … (Stand HH:MM)".
// Zahlen bleiben unveraendert unklar (liveCount null), es entsteht keine Null.
export function markRefreshing(info: OwnInfo): OwnInfo {
  if (!info.stale && info.liveCount !== null) return info;
  const text = info.text
    .replace(/LIVE-Liste Stand ([0-9.:, ]+?), veraltet \(älter als \d+ Min\.\), LIVE-Angaben unklar/, "wird aktualisiert … (LIVE-Liste Stand $1)")
    .replace(/Stand ([0-9.:, ]+?) abgelaufen, LIVE unklar/, "wird aktualisiert … (Stand $1)");
  return text === info.text ? { ...info, text: "wird aktualisiert … " + info.text } : { ...info, text };
}

// Update 6 (0079): Tagesdiamanten-Verlauf lesen (heute und gleicher Wochentag der Vorwoche).
// Fehlt die Tabelle oder scheitert der Abruf, bleibt die Overview-Kachel unveraendert.
async function withDayValue(sb: SupabaseClient, info: OwnInfo, snaps: SnapState, market: ZoeMarket, now: number): Promise<{ info: OwnInfo; indicators: ZoeHeute["indicators"] }> {
  const board = info.summary.board;
  try {
    // Codex-P2: juengster Wert und Vorwochenfenster getrennt (sonst schneidet ein Limit die Vorwoche ab)
    // Update 7: Kennzahlen (Spalte metrics, 0081 Teil 3) mitlesen; fehlt die Spalte, ohne sie weiter
    const topQuery = (cols: string) => sb
      .from("live_day_values")
      .select(cols)
      .eq("market", market)
      .lte("source_at", new Date(now + 2 * 60_000).toISOString())
      .order("source_at", { ascending: false })
      .limit(20);
    let metricsState: ZoeHeuteState = "ok";
    let { data: top, error } = await topQuery("market,source_at,day_start,diamonds,metrics");
    if (error && (error.code === "42703" || /metrics/.test(error.message ?? "")) && !isMissingRelation(error)) {
      metricsState = "not_connected";
      ({ data: top, error } = await topQuery("market,source_at,day_start,diamonds"));
    }
    if (error) return { info, indicators: indicatorState(null, [], isMissingRelation(error) ? "not_connected" : "failed") };
    // Codex-P2 R2: erst gueltig filtern, dann den juengsten nehmen (ein ungueltiger neuester
    // Datensatz darf einen gueltigen dahinter nicht verdecken)
    const cur = latestDayValue((top ?? []) as unknown as DayValueRow[], market, now);
    const indicators = indicatorState(cur, cur ? dayIndicators(cur.metrics) : [], metricsState);
    if (!cur || !board) return { info, indicators };
    const cutoff = Date.parse(cur.source_at) - 7 * 86_400_000;
    const { data: prev } = await sb
      .from("live_day_values")
      .select("market,source_at,day_start,diamonds")
      .eq("market", market)
      .gte("source_at", new Date(cutoff - 30 * 60_000).toISOString())
      .lte("source_at", new Date(cutoff).toISOString())
      .order("source_at", { ascending: false })
      .limit(20);
    const rows = [cur, ...((prev ?? []) as DayValueRow[])];
    const dayStart = snaps.kind === "ok" ? snaps.rows[0].logical_today_start : null;
    const next = applyDayValue(board, rows, market, dayStart, now);
    if (next === board) return { info, indicators };
    const today = next.day.metrics.find((m) => m.key === "diamonds")?.value ?? info.summary.today;
    // Hotfix 7.1.4: Kopfzeile/Banner "Tageswerte · Stand" nimmt die juengste Messzeit (Tageswert),
    // nicht die aeltere Overview-Zeit; "veraltet" nur, wenn auch der Tageswert alt ist
    const asOf = `${formatLocal(cur.source_at, TZ)}${freshness(cur.source_at, now).stale ? " · veraltet" : ""}`;
    // Messzeit der Tagesdiamanten ist unabhängig vom Stand der LIVE-Liste.
    const text = info.text.replace(" · Tagesdiamanten laut Karte gerundet", "") + " Tagesdiamanten · " + asOf + ".";
    return { info: { ...info, text, summary: { ...info.summary, today, board: next, asOf } }, indicators };
  } catch {
    return { info, indicators: indicatorState(null, [], "failed") };
  }
}

function ownInfo(state: SnapState, market: ZoeMarket, now: number): OwnInfo {
  if (state.kind !== "ok") {
    const text =
      state.kind === "missing"
        ? `Backstage ${market}: noch nicht verbunden (Tabelle fehlt). Keine Zahlen.`
        : state.kind === "empty"
          ? `Backstage ${market}: noch kein Stand in den letzten ${OWN_HISTORY_DAYS} Tagen importiert.`
          : `Backstage ${market}: Abruf fehlgeschlagen. Das ist kein Nullwert.`;
    return { own: [], stale: true, liveCount: null, summary: EMPTY_SUMMARY, text };
  }
  const [latest, ...older] = state.rows;
  const fresh = freshness(latest.scraped_at, now);
  // Hotfix start-1 (20.12.2026): Die LIVE-Liste altert schneller als die Tageswerte.
  // Ist sie aelter als 15 Min. (10-min-Takt + Puffer), zeigt die App niemanden mehr als
  // "gerade live", sondern "Stand HH:MM, veraltet" und die Zahl als unklar (keine falsche Null).
  const liveFresh = freshness(latest.scraped_at, now, LIVE_LIST_STALE_MIN);
  const listed = latest.live_status === "listed" ? liveList(latest.live_now, Date.parse(latest.scraped_at)) : [];
  const own: CandOwn[] = listed.map((e) => ({ ...e, market, listed: !liveFresh.stale }));
  for (const r of older) {
    for (const e of liveList(r.live_now)) own.push({ handle: e.handle, market, listed: false, diamonds: null });
  }
  const cur = lite(latest);
  // ZOE 1.4 (aus CODE_01 uebernommen): Vergleichsstand nach Zeit statt nach Anzahl waehlen.
  // Bei haeufigen Importen liegen mehr als sechs Zeilen in einer Stunde. Nur derselbe
  // Backstage-Tag, hoechstens 100 Minuten zurueck.
  const curAt = Date.parse(latest.scraped_at);
  const candidates = older.filter((r) => {
    const t = Date.parse(r.scraped_at);
    return r.logical_today_start === latest.logical_today_start && Number.isFinite(t) && t < curAt && t >= curAt - 100 * 60_000;
  });
  const prev = pickPreviousHour(cur, candidates.map(lite));
  const prevRow = prev ? candidates.find((r) => r.scraped_at === prev.scraped_at) ?? null : null;
  const prevActive = prevRow ? parseCount(prevRow.active_creators_current_raw) : null;
  const curActive = parseCount(latest.active_creators_current_raw);
  const delta = computeDelta(cur, prev);
  const rounded = cur.diamonds.status === "ok" && cur.diamonds.step > 1;
  const num = (p: { status: string; value: number | null }) => (p.status === "ok" ? p.value : null);
  // ZOE 1.4: Dashboard Tag/Monat mit Kennzeichnung je Zahl
  const board: DashBoard = buildDashboard(
    market,
    { ...latest, live_listed: listed.length },
    {
      diamonds: cur.diamonds,
      diamondsYesterday: parseCardNumber(latest.diamonds_yesterday_raw),
      active: parseCount(latest.active_creators_current_raw),
      activeYesterday: parseCount(latest.active_creators_yesterday_raw),
      validActive: parseCount(latest.valid_active_creators_current_raw),
      newCreators: parseCount(latest.new_creators_current_raw),
      goLive: parsePercent(latest.go_live_rate_current_raw),
      validGoLive: parsePercent(latest.valid_go_live_rate_current_raw),
    },
    {
      ...delta,
      previousStep: prev ? prev.diamonds.step : undefined,
      activeDelta:
        delta.ok && prevActive?.status === "ok" && curActive.status === "ok" && prevActive.value !== null && curActive.value !== null
          ? curActive.value - prevActive.value
          : null,
    },
    now,
  );
  const metric = (list: { key: string; value: number | null }[], key: string) => list.find((m) => m.key === key)?.value ?? null;

  const parts = [
    `Backstage ${market}: Stand ${formatLocal(latest.scraped_at, TZ)} (${fresh.text})`,
    fresh.stale ? "VERALTET, LIVE-Angaben gelten als unklar" : liveFresh.stale ? `LIVE-Liste Stand ${formatLocal(latest.scraped_at, TZ)}, veraltet (älter als ${LIVE_LIST_STALE_MIN} Min.), LIVE-Angaben unklar` : null,
    latest.live_status === "listed" && latest.live_list_complete === false
      ? `LIVE-Liste unvollständig (${listed.length} von ${latest.live_count ?? "?"})`
      : null,
    latest.live_status === "unknown" ? "LIVE-Liste nicht lesbar" : null,
    rounded ? "Tagesdiamanten laut Karte gerundet" : null,
    board.month.valid ? null : `Monat: ${board.month.reason}`,
    board.day.valid ? null : `Tag: ${board.day.reason}`,
  ].filter(Boolean);

  return {
    own,
    stale: fresh.stale,
    // veralteter Stand ist keine "jetzt LIVE"-Zahl
    liveCount: fresh.stale || liveFresh.stale || latest.live_status === "unknown" ? null : latest.live_status === "confirmed_empty" ? 0 : latest.live_count,
    summary: {
      asOf: `${formatLocal(latest.scraped_at, TZ)}${fresh.stale ? " · veraltet" : ""}`,
      // Tageswerte nur, wenn der Stand zum laufenden Backstage-Tag gehoert
      today: board.day.valid ? num(cur.diamonds) : null,
      yesterday: board.day.valid ? num(parseCardNumber(latest.diamonds_yesterday_raw)) : null,
      active: board.day.valid ? num(parseCount(latest.active_creators_current_raw)) : null,
      month: metric(board.month.metrics, "monthDiamonds"),
      growth: board.day.valid && delta.ok ? delta.diamonds : null,
      rate: board.day.valid ? num(parsePercent(latest.valid_go_live_rate_current_raw)) : null,
      bonus: metric(board.month.bonus, "bonusIst"),
      forecast: metric(board.month.forecast, "bonusPrognose"),
      board,
    },
    text: parts.join(" · ") + ".",
  };
}

// ── LIVE-Tabellen (0068) ───────────────────────────────────────────────────

// Diagnose nur fuer die gleiche Auswahl wie board.pending. Keine Auskunft
// ueber Abholung, Abschluss oder einen laufenden Auftrag auf dem Haupt-PC.
function checkWindow(data: LiveData, market: ZoeMarket, pending: readonly LiveData["rooms"][number][], now: number): string {
  const times = new Map<string,number>();
  const key = (id: string, room: string | null) => JSON.stringify([id, room || null]);
  for (const c of data.checks) {
    if (c.market !== market || !Number.isFinite(c.at)) continue;
    const k = key(c.id, c.room ?? null);
    times.set(k, Math.max(times.get(k) ?? -Infinity, c.at));
  }
  let never = 0, inside = 0, expired = 0, answered = 0, unknown = 0;
  for (const r of pending) {
    const raw = r.row.check_requested_at;
    if (raw === null) { never++; continue; }
    const at = Date.parse(raw);
    const exact = times.get(key(r.id, r.room)) ?? -Infinity;
    const other = times.get(key(r.id, null)) ?? -Infinity;
    // Ergebnisse werden nur fuer die letzten 2 h geladen. Aeltere
    // Auftraege daher nie voreilig als unbeantwortet ausweisen.
    if (!r.row.creator_id || !Number.isFinite(at) || at > now || now-at > 7200000 || exact > now || other > now) unknown++;
    else if (exact >= at) answered++;
    else if (other >= at) unknown++;
    else if (now-at <= 15*60000) inside++;
    else expired++;
  }
  return " Prüfaufträge dieser Auswahl ohne frische Prüfung · ohne Auftrag " + never +
    ", im 15-Minuten-Fenster " + inside + ", außerhalb " + expired +
    ", mit Raumantwort " + answered + ", Zuordnung unklar " + unknown +
    ". Die beiden Zeitgruppen zählen Aufträge ohne belegte Raumantwort. Abholung unbekannt.";
}

function feedText(full: BoardView | null, market: ZoeMarket, now: number): { text: string; asOf: string } {
  if (!full) return { text: `Scout-Feed ${market}: noch nicht verbunden.`, asOf: "nicht verbunden" };
  const board = full.markets[market];
  const at = board.lastSuccessAt;
  // Die Überschrift nennt bereits Quelle und Stand.
  const asOf = at ? formatLocal(new Date(at).toISOString(), TZ, false) : "kein Stand";
  const parts = [
    `Scout-Feed ${market}: ${sourceLabel(board.feed, now)}`,
    at ? `letzter Abgleich ${formatLocal(new Date(at).toISOString(), TZ)} (${formatAge(Math.max(0, Math.floor((now - at) / 60_000)))})` : "noch kein erfolgreicher Abgleich",
    board.roomsSeen !== null ? `${board.roomsSeen} Räume gesichtet` : null,
    board.note,
    // Hotfix 7.1.6 (P1-1): Bezug nennen; "offen" belegt keine Abholung durch den Pruefdienst
    `${board.pending} in der Auswahl ohne frische Prüfung (alle Nutzer, Abholung nicht belegt), ${board.unclear} unklar (nicht als frei oder offline gezählt)`,
    "Fenster: Räume der letzten 6 Stunden",
  ].filter(Boolean);
  return { text: parts.join(" · ") + ".", asOf };
}

function candRooms(data: LiveData): CandRoom[] {
  const master = new Set(data.rooms.filter(r => r.row.in_master && r.row.creator_id)
    .map(r => r.market + ":" + r.row.creator_id));
  return data.rooms.map((r) => {
    // Folge-Update 2324: Beobachtung begann nach Sitzungsbeginn (oder unbekannt). Unabhaengig vom
    // Diamantenwert, damit spaeter aus live_room_metrics ergaenzte Diamanten als Teilwert gelten.
    const obs = r.row.observed_since === null ? NaN : Date.parse(r.row.observed_since);
    // Pruefer A P3-3: nicht lesbares observed_since gilt als spaet (fail-safe Teilwert)
    const late = r.row.started_at === null || !Number.isFinite(obs) || obs - r.start > 60_000;
    return {
    id: r.row.creator_id,
    market: r.market,
    room: r.room,
    handle: r.row.handle,
    status: r.row.status,
    at: r.at,
    start: r.start,
    startKnown: r.row.started_at !== null,
    inMaster: r.row.in_master || master.has(r.market + ":" + r.row.creator_id),
    isTeam: r.row.is_team,
    // ANZEIGE-0632: Kandidat wie bisher ("neu" oder "backstage"); Quelle "backstage" nur ohne Label "neu". Frei nur ueber freeIds
    ...raumKennung(r.row),
    // C2: Maßgeblich ist die Quelle dieser Raumzeile.
    roomInMaster: r.row.in_master === true,
    frSuche: r.row.market === "FR" && Array.isArray(r.row.labels) && r.row.labels.includes("fr_suche"),
    // 7.1.9: berechneter Raumwert (Geschenke × Katalogpreis); bei room_ws ignoriert
    diamonds: r.row.diamonds_session === null || r.row.source === "room_ws" ? null : Number(r.row.diamonds_session),
    measuredAt: r.row.measured_at ? Date.parse(r.row.measured_at) : null,
    viewersNow: r.row.viewers_now,
    viewersTotal: r.row.viewers_total,
    likes: r.row.likes_total === null ? null : Number(r.row.likes_total),
    // Meine Creator 1.4: Raumverbindung erst nach Sitzungsbeginn -> Diamanten nur ab Beobachtung
    // room_ws-Diamanten sind unbekannt (siehe diamonds), dann auch kein Teilwert-Kennzeichen
    diamondsPartial: r.row.diamonds_session !== null && late && r.row.source !== "room_ws",
    ...(late ? { lateObserve: true } : {}),
  };
  });
}

// Eigene Lives aus EINEM Markt und EINEM Abruf. Die vollständige Liste
// darf einen älteren oder gekürzten Überblick ersetzen, nie ergänzen.
// Keine Vermischung von Agentur- und Scouting-Räumen.
function guardOverview(base: OwnInfo, selectedTeam: OwnInfo, snaps: SnapState, now: number): OwnInfo {
  // The daily overview can remain useful long after a LIVE list has expired.
  // Never reuse its slower freshness rule for either "live now" or "nobody live".
  const liveStamp = selectedTeam.teamAt ?? (snaps.kind === "ok" && snaps.rows[0]
    ? Date.parse(snaps.rows[0].scraped_at) : NaN);
  const oldOverview = selectedTeam === base && !base.stale &&
    (!Number.isFinite(liveStamp) || liveStamp > now || now - liveStamp > TEAM_LIVE_STALE_MS);
  return oldOverview ? {
    ...base, stale: true, liveCount: null,
    text: base.text + " LIVE-Stand abgelaufen. Die Tageswerte bleiben sichtbar.",
  } : selectedTeam;
}

function teamNow(info: OwnInfo, snapshots: SnapState, team: LiveData["teamBackstage"], market: ZoeMarket, now: number): OwnInfo {
  const overview = snapshots.kind === "ok" ? snapshots.rows[0] : null;
  const stamp = overview ? Date.parse(overview.scraped_at) : 0;
  const latest = team.filter(x => x.market === market && x.scrapedAt !== null)
    .sort((a,b) => (b.scrapedAt ?? 0) - (a.scrapedAt ?? 0))[0];
  const at = latest?.scrapedAt;
  // A metrics-only update is not evidence that an independent LIVE list ended.
  // Never reuse a team list across the source day boundary or after an explicit zero.
  const dayStart = overview?.logical_today_start ? Date.parse(overview.logical_today_start) : NaN;
  const metricsOnly = overview?.live_status === "unknown" && overview.live_count == null &&
    Array.isArray(overview.live_now) && overview.live_now.length === 0 &&
    Number.isFinite(dayStart) && dayStart <= now && stamp <= now && stamp >= dayStart;
  if (!latest || !at || at > now) return info;
  // Hotfix 7.1.10 (Sichtpruefung 23.12. 03:04): Ist die Uebersicht NEUER als der Team-Stand,
  // bleibt ihre LIVE-Liste massgeblich. Die Team-Felder (Dauer, Schaetzwerte, Raum-ID) gingen
  // bisher komplett verloren ("kein Raum"). Jetzt je Profil ergaenzt, nur aus einem frischen
  // Team-Stand (hoechstens 15 Min.) und nur fuer dieselbe Sitzung.
  if (at < stamp && !(metricsOnly && at >= dayStart)) {
    const merged = mergeTeamFields(info, latest, at, now, stamp);
    // Befund 23.12. 20:59: Die Uebersicht liest nur Seite 1 des Kastens (8 von 13). Nur ERGAENZEN,
    // nie ersetzen: die gelisteten Profile der Uebersicht bleiben (neuere Daten, Raum, Sitzung), dazu kommen die
    // fehlenden Profile eines frischen, vollstaendigen Team-Stands, der dieselbe Gesamtzahl meldet und jedes
    // gelistete Profil der Uebersicht enthaelt. Sonst bleibt alles wie bisher.
    return fillPartialOverview(merged, overview, latest, at, now, dayStart, market, stamp) ?? merged;
  }
  // Integration 1.4 (Codex-P2 aus 1.3): Ein abgelaufener Team-Stand ist neuer als die
  // Uebersicht. Ein Rueckfall auf die aeltere Uebersicht wuerde dort noch gelistete,
  // inzwischen beendete Lives zurueckholen. Deshalb: niemand gilt als LIVE, Zahl unklar
  // (keine bestaetigte Null).
  // Bisherige Profile nur als Historie, niemand LIVE, Zahl unklar (keine bestaetigte Null)
  const unclear = (why: string): OwnInfo => ({
    ...info, own: info.own.map(p => ({ ...p, listed: false, diamonds: null })), liveCount: null, stale: true,
    text: "Jetzt LIVE · Team " + market + " · Stand " + formatLocal(new Date(at).toISOString(), TZ) + " " + why + ", LIVE unklar. Tageswerte · " + info.summary.asOf + ".",
  });
  // Hotfix start-1: Gueltigkeit an den 10-Min.-Takt des Jetzt-LIVE-Lesers gekoppelt
  // (15 Min. = Takt + Puffer). Mit BOARD_ROOM_TTL_MS (6 Min.) fiel die Teamliste
  // in jedem Zyklus rund 4 Min. aus.
  if (now - at > TEAM_LIVE_STALE_MS) return unclear("abgelaufen"); // gleiche Grenze wie teamFreshness
  if (at === stamp && overview && overview.live_status !== "unknown" &&
      (overview.live_status === "confirmed_empty" || overview.live_list_complete === true ||
       (overview.live_count != null && overview.live_count !== latest.liveCount))) {
    // Codex P2: gleicher Stand, Ueberblick gilt; Raum-IDs aus der Teamliste trotzdem
    // ergaenzen, wenn der Handle exakt passt (Raum-ID nur als Ziffern-Text)
    return mergeTeamFields(info, latest, at, now, stamp);
  }
  // Integration 1.4 (Codex-P2 Runde 2): Ein NEUERER, aber unbrauchbarer Team-Stand
  // (unvollstaendig, ungueltige oder doppelte Handles) darf nicht auf die aeltere
  // Uebersicht zurueckfallen. Bei gleichem Zeitstempel bleibt die Uebersicht gueltig.
  const reject = () => (at > stamp ? unclear("unvollständig") : info);
  const n = latest.liveCount;
  if (n === null || !Number.isSafeInteger(n) || n < 0 || latest.liveNow.length !== n) return reject();
  const seen = new Set<string>();
  const live: CandOwn[] = [];
  for (const e of latest.liveNow) {
    const handle = normalizeLiveHandle(e.handle);
    if (!liveHandleOk(handle) || seen.has(handle)) return reject();
    seen.add(handle);
    live.push({ market, handle, listed: true, diamonds: Number.isFinite(e.diamonds) ? e.diamonds : null, roomId: e.roomId ?? null, teamMeasuredAt: at, teamMetrics: e.teamMetrics });
  }
  const history = info.own.filter(p => !seen.has(p.handle)).map(p => ({...p, listed: false, diamonds: null}));
  const time = formatLocal(new Date(at).toISOString(), TZ);
  return { ...info, own: [...live, ...history], liveCount: n, stale: false, teamAt: at,
    text: "Jetzt LIVE · Team " + market + " · " + time + " · " + n + (n === 1 ? " Profil" : " Profile") + ". Tageswerte · " + info.summary.asOf + ".",
  };
}

// Befund 23.12. 20:59: unvollstaendige, neuere Uebersicht um die fehlenden Profile eines aelteren, aber
// frischen und vollstaendigen Team-Stands ergaenzen. null = Bedingungen nicht erfuellt (Aufrufer behaelt "info").
function fillPartialOverview(info: OwnInfo, overview: SnapRow | null, latest: LiveData["teamBackstage"][number],
                             at: number, now: number, dayStart: number, market: ZoeMarket, stamp: number): OwnInfo | null {
  if (!overview || overview.live_status !== "listed" || overview.live_list_complete !== false) return null;
  if (now - at > TEAM_LIVE_STALE_MS || !Number.isFinite(dayStart) || at < dayStart) return null;
  // R2 (Codex/Pruefer P2): Uebersicht nicht in der Zukunft (sonst greift guardOverview nicht mehr) und
  // hoechstens TEAM_LIVE_STALE_MS nach dem Team-Stand (wie mergeTeamFields)
  if (!Number.isFinite(stamp) || stamp > now || stamp - at > TEAM_LIVE_STALE_MS) return null;
  const n = latest.liveCount;
  if (n === null || !Number.isSafeInteger(n) || n <= 0 || latest.liveNow.length !== n) return null;
  if (overview.live_count !== n) return null;                 // gleiche Gesamtzahl wie der Kasten (z. B. 13)
  const team = new Map<string, (typeof latest.liveNow)[number]>();
  for (const e of latest.liveNow) {
    const h = normalizeLiveHandle(e.handle);
    if (!liveHandleOk(h) || team.has(h)) return null;
    team.set(h, e);
  }
  const listed = info.own.filter(p => p.listed && p.market === market);
  if (!listed.length || listed.some(p => !team.has(p.handle))) return null;   // jedes gelistete Profil enthalten
  const shown = new Set(listed.map(p => p.handle));
  if (shown.size !== listed.length) return null;                // R2 P3: doppelte Handles auf Seite 1
  const extra: CandOwn[] = [];
  const rooms = new Set(listed.map(p => p.roomId).filter(Boolean));
  for (const [handle, e] of team) {
    if (shown.has(handle)) continue;
    // TEAMRAUM-2235: Eine Sitzung darf durch die Ergaenzung nicht zwei Profilen zugeordnet werden.
    if (e.roomId) {
      if (rooms.has(e.roomId)) return null;
      rooms.add(e.roomId);
    }
    extra.push({ market, handle, listed: true, diamonds: Number.isFinite(e.diamonds) ? e.diamonds : null,
      roomId: e.roomId ?? null, teamMeasuredAt: at, teamMetrics: e.teamMetrics });
  }
  if (!extra.length) return null;                               // R2 P3: nichts zu ergaenzen, nichts aendern
  const rest = info.own.filter(p => !(p.listed && p.market === market) && !team.has(p.handle));
  // R2 P2: teamAt = aeltere Team-Zeit (vorsichtige Quellenzeit fuer teamAsOf/guardOverview), pageOneAt fuer die Kachel
  return { ...info, own: [...listed, ...extra, ...rest], liveCount: n, stale: false, teamAt: at, pageOneAt: stamp,
    text: "Jetzt LIVE · Team " + market + " · Übersicht " + formatLocal(new Date(stamp).toISOString(), TZ) +
      " (Seite 1) ergänzt aus Team-Stand " + formatLocal(new Date(at).toISOString(), TZ) + " · " + n +
      (n === 1 ? " Profil" : " Profile") + ". Tageswerte · " + info.summary.asOf + ".",
  };
}

// Quellenangabe der Kachel "Jetzt LIVE", wenn teamNow die Liste ersetzt oder ergaenzt hat.
// R2 (Codex/Pruefer P2): ergaenzte Liste nicht als "vollstaendige Team-Liste, Stand unbekannt" ausgeben.
// Paket 112: Meldet der Team-LIVE-Leser zu genau dieser Team-Messung einen Teilstand, heißt die Liste
// nicht mehr "vollständig". teilstand kommt nur aus teamTeilstand() (feste Zahlenform, kein Fremdtext).
function teamTileSource(t: OwnInfo, teilstand?: string | null): { note: string; source: string; teamMeasuredAt?: number } {
  const at = (ms?: number) => ms ? formatLocal(new Date(ms).toISOString(), TZ) : "unbekannt";
  const label = t.pageOneAt
    ? { note: `Übersicht ${at(t.pageOneAt)} (Seite 1) ergänzt aus Team-Liste, Stand ${at(t.teamAt)}` +
          (teilstand ? ` · ${teilstand}` : ""),
        source: "Backstage Jetzt LIVE (Übersicht Seite 1 + Team)" }
    : teilstand
      ? { note: `${teilstand} · Team-Liste, Stand ${at(t.teamAt)}`, source: "Backstage Jetzt LIVE (Team, Teilstand)" }
      : { note: `vollständige Team-Liste, Stand ${at(t.teamAt)}`, source: "Backstage Jetzt LIVE (Team, alle Seiten)" };
  return { ...label, teamMeasuredAt: t.teamAt };
}

// Team-Felder je Profil aus dem Team-Stand ergaenzen (gleicher oder aelterer Stand als die
// Uebersicht). Nur: Profil laut Uebersicht LIVE, Handle im Team-Stand eindeutig, Raum-ID
// vorhanden, bei bekanntem Raum genau dieser. Aelterer Stand hoechstens TEAM_LIVE_STALE_MS alt
// und nicht weiter als TEAM_LIVE_STALE_MS vor der Uebersicht. Messzeit bleibt die des
// Team-Stands (fuer "seit ca." = Messzeit - Dauer). Nichts passend: unveraendert (gleiches Objekt).
function mergeTeamFields(info: OwnInfo, latest: LiveData["teamBackstage"][number], at: number, now: number, stamp: number): OwnInfo {
  if (at < stamp && (now - at > TEAM_LIVE_STALE_MS || stamp - at > TEAM_LIVE_STALE_MS)) return info;
  const ids = new Map<string, (typeof latest.liveNow)[number] | null>();
  for (const e of latest.liveNow) {
    const h = normalizeLiveHandle(e.handle);
    if (h) ids.set(h, ids.has(h) ? null : e);
  }
  if (!ids.size) return info;
  let changed = false;
  const own = info.own.map((p) => {
    const e = ids.get(p.handle);
    if (!p.listed || !e?.roomId || (p.roomId && p.roomId !== e.roomId)) return p;
    // Ist bereits ein Raum bekannt, nur genau diesen ergaenzen.
    const a = p.teamMetrics, raw = e.teamMetrics;
    // aelterer Team-Stand: nur Felder ergaenzen, die die Uebersicht nicht hat (Uebersicht ist neuer).
    if (at < stamp && !raw) return p;
    // Codex-P2 (Messzeit, Runde 2): Momentwerte (Zuschauer jetzt/gesamt) aus dem AELTEREN Team-Stand
    // nie ergaenzen, sie wuerden sonst die neuere Messzeit der Uebersicht erben. Raumwerte gehen vor.
    const b = raw && at < stamp ? { ...raw, eyes: null, views: null } : raw;
    // Codex-P2 (Sitzung): kennt die Uebersicht einen Start, muss der Team-Start (Messzeit - Dauer)
    // auf 5 Min. dazu passen; ohne Team-Start und ohne Dauer ist dieselbe Sitzung nicht belegt.
    // Beides: vermutlich eine beendete Sitzung, nichts mischen.
    const bStart = b?.start ?? (b?.duration != null ? at - b.duration * 1000 : null);
    if (at < stamp && a?.start != null && (bStart == null || Math.abs(a.start - bStart) > 5 * 60_000)) return p;
    changed = true;
    // Codex-P2 (Messzeit): die Messzeit der Uebersichtswerte bleibt; kommt die Dauer aus dem
    // aelteren Team-Stand, bekommt sie eine eigene Messzeit ("seit ca." = Messzeit - Dauer).
    const older = at < stamp && !!a;
    const durFromTeam = older && b?.duration != null && a!.duration == null;
    // Folgecommit f7fce46 (Pruefer A/B P2): ebenso die Backstage-Schaetzung der Gesamtzuschauer
    const estFromTeam = older && b?.totalEst != null && a!.totalEst == null;
    return { ...p, roomId: e.roomId, teamMeasuredAt: older ? p.teamMeasuredAt ?? at : at,
      ...(durFromTeam ? { teamDurationAt: at } : {}), ...(estFromTeam ? { teamEstAt: at } : {}), teamMetrics: a && b ? {
      start: a.start ?? b.start, eyes: a.eyes ?? b.eyes, views: a.views ?? b.views,
      // 7.1.9 (Codex-Patch): Backstage-Zuschauer/Aufrufe/Likes/Dauer ebenso je Feld ergaenzen
      average: a.average ?? b.average ?? null, plays: a.plays ?? b.plays ?? null,
      likes: a.likes ?? b.likes ?? null, duration: a.duration ?? b.duration ?? null,
      totalEst: a.totalEst ?? b.totalEst ?? null, avgEst: a.avgEst ?? b.avgEst ?? null,
    } : a ?? b };
  });
  return changed ? { ...info, own } : info;
}

const RECRUITING = new Set(["live", "master", "mine", "off", "hidden"]);

// ZOE 1.1 · persoenlich ausgeblendete Profile des angemeldeten Nutzers
// (Tabelle live_personal_hides, Migrationsentwurf 0071, noch NICHT eingespielt).
// Fehlt die Tabelle, gibt es keine persoenlichen Ausblendungen: ready=false.
export type HideState = {
  ready: boolean;
  ids: Set<string>;
  info: Map<string, { handle: string; market: ZoeMarket }>;
};

export async function loadHides(sb: SupabaseClient, viewer: string): Promise<HideState> {
  const none: HideState = { ready: false, ids: new Set(), info: new Map() };
  try {
    // A1-Folge: Keyset nach creator_id. Eigene Ausblendungen aendert nur dieser Nutzer selbst, deshalb
    // ohne zweiten Vergleich (Leistungsgrenze: 2 statt 4 Abfragen je Ansicht).
    const { data, error } = await readKeyset((a, n) => nachSchluessel(sb.from("live_personal_hides")
      .select("creator_id,market,handle").eq("user_id", viewer), "creator_id", a, n), "creator_id", { max: 20_000 }).then((r) => hoechstens(r, 20_000));
    if (error) return none;
    const rows = (data ?? []) as { creator_id: string; market: ZoeMarket; handle: string | null }[];
    return {
      ready: true,
      ids: new Set(rows.map((r) => r.creator_id)),
      // Handle nur zur Anzeige in "Fuer mich ausgeblendet"
      info: new Map(rows.map((r) => [r.creator_id, { handle: r.handle || r.creator_id.slice(0, 12), market: r.market }])),
    };
  } catch {
    return none;
  }
}

// ZOE 1.5 (03/09): Monatswerte eigener Creator, nur DE wie in der Planung, nur die
// ausgelieferte Seite, nur lesen. Liga, Star Creator, LIVE Pro und Graduierung bleiben
// null ("fehlen noch"), bis 02 die Teamliste mit stabiler ID liefert.
async function monthlyFor(sb: SupabaseClient, items: { own: boolean; market: ZoeMarket; handle: string }[], now: number) {
  const out = new Map<string, OfficialCreator>();
  const handles = [...new Set(items.filter((p) => p.own && p.market === "DE").map((p) => p.handle.toLowerCase()))];
  if (!handles.length) return out;
  const ym = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit" }).format(now).slice(0, 7);
  const n = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  try {
    const got = await readMonthlyMetrics(sb, ym + "-01", handles);
    for (const h of handles) {
      const a = got.monthly.get(h), b = got.revenue.get(h);
      if (!a && !b) continue;
      // Messzeit = juengster Synchronisationszeitpunkt der beiden Quellen
      const at = Math.max(...[a?.synced_at, b?.synced_at].map((s) => (typeof s === "string" ? Date.parse(s) : NaN)).filter(Number.isFinite));
      if (!Number.isFinite(at)) continue;
      out.set(h, {
        source: "Backstage", market: "DE", handle: h, month: ym, at,
        validDays: a ? n(a.valid_live_days) : null,
        liveMinutes: a ? n(a.live_minutes_total) : null,
        diamonds: a ? n(a.diamonds_month) : null,
        revenueUsd: b ? n(b.total_revenue_usd) : null,
        league: null, starCreator: null, livePro: null, graduations: null,
      });
    }
  } catch {
    // Lesefehler: keine Monatswerte, das Profil zeigt "fehlen noch"
  }
  return out;
}

// 0078: belegte Profildaten der gesichteten fremden Kandidaten (Admin-Lesen ueber RLS).
// Fehlt die Tabelle oder ist sie nicht lesbar, gibt es keine Profile (Anzeige "Nicht belegt").
async function loadScoutProfiles(
  sb: SupabaseClient,
  market: ZoeMarket,
  rooms: { id: string | null; market: string; isTeam?: boolean }[],
): Promise<Map<string, ZoeMasterProfile>> {
  const out = new Map<string, ZoeMasterProfile>();
  const ids = [...new Set(rooms.filter((r) => r.market === market && r.id && !r.isTeam).map((r) => r.id as string))];
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) ? v : typeof v === "string" && /^[0-9]{1,15}$/.test(v) ? Number(v) : null);
  const ts = (v: unknown): number | null => { const t = typeof v === "string" ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
  for (let i = 0; i < ids.length; i += 32) {
    const { data, error } = await sb
      .from("scout_profiles")
      .select("creator_id,follower,seen_count,first_seen,last_seen,ranking_position,creator_type,quelle,quelle_stand")
      .eq("market", market)
      .in("creator_id", ids.slice(i, i + 32));
    if (error || !Array.isArray(data)) throw new Error("extra_read_failed");
    for (const r of data as Record<string, unknown>[]) {
      const stand = ts(r.quelle_stand);
      if (typeof r.creator_id !== "string" || stand === null) continue;
      out.set(r.creator_id, {
        follower: num(r.follower), seenCount: num(r.seen_count), firstSeen: ts(r.first_seen), lastSeen: ts(r.last_seen),
        ranking: num(r.ranking_position),
        creatorType: r.creator_type === "Regular" || r.creator_type === "Premium" ? r.creator_type : null,
        quelle: r.quelle === "france_scout" ? "france_scout" : "master_scout", stand,
      });
    }
  }
  return out;
}

// Aktive Masterliste je Markt aus live_source_health (service master_list):
// rooms_seen = Anzahl Profile, last_success_at = Exportzeit. Fehlt sie: unbekannt.
function masterListOf(data: LiveData, market: ZoeMarket): { total: number | null; at: number | null } {
  const note = data.healthNotes.find((h) => h.service === "master_list" && h.market === market);
  const row = data.health.find((h) => h.service === "master_list" && h.market === market);
  return { total: note?.roomsSeen ?? null, at: row?.lastSuccessAt ?? null };
}

// Paket 112: Teilstand des Team-LIVE-Lesers (Dienst backstage_team_live). Der Leser schreibt dann die
// Gesundheitsnotiz "Teilstand: k von n, v Zeile unlesbar (codes), …". Übernommen werden nur die drei
// Zahlen, und nur wenn die Notiz zu genau der Team-Messung gehört, die die Kachel zeigt
// (last_success_at = Messzeit). Ohne Präfix, bei anderer Form oder anderer Messzeit: kein Hinweis.
const TEILSTAND_RE = /^Teilstand: (\d{1,4}) von (\d{1,4}), (\d{1,3}) Zeile unlesbar(?: \([a-z0-9_]{1,40}(?:, [a-z0-9_]{1,40}){0,9}\))?(?:,|$)/;
export function teamTeilstand(data: Pick<LiveData, "health" | "healthNotes">, market: ZoeMarket, teamAt?: number): string | null {
  if (!teamAt) return null;
  const note = data.healthNotes.filter((h) => h.service === "backstage_team_live" && h.market === market);
  const row = data.health.filter((h) => h.service === "backstage_team_live" && h.market === market);
  // Genau eine Zeile je Markt, sonst ist die Zuordnung nicht belegt.
  if (note.length !== 1 || row.length !== 1 || row[0].lastSuccessAt !== teamAt) return null;
  const m = typeof note[0].note === "string" ? TEILSTAND_RE.exec(note[0].note) : null;
  if (!m) return null;
  const [k, n, v] = [m[1], m[2], m[3]].map(Number);
  if (!(v >= 1 && k + v <= n)) return null;
  return `Teilstand: ${k} von ${n} gelesen, ${v} ${v === 1 ? "Zeile" : "Zeilen"} unlesbar`;
}

// Paket 118: Stand des Team-LIVE-Lesers je Markt für die Kachel "Jetzt LIVE". Nur aus der vorhandenen
// Gesundheitszeile (backstage_team_live): last_success_at = letzter gültiger Stand, state = Zustand der
// NEUESTEN Lesung (degraded = verworfen, weil nicht vollständig belegt; error/blocked = fehlgeschlagen).
// Keine Notiztexte und keine Fehlercodes nach außen; Teilstand nur über die geprüfte Zahlenform (teamTeilstand).
export function teamStandAll(data: Pick<LiveData, "health" | "healthNotes">, now: number): ZoeTeamStand[] {
  return ZOE_MARKETS.map((market) => {
    const rows = data.health.filter((h) => h.service === "backstage_team_live" && h.market === market);
    // Bei mehreren Zeilen gilt die neueste Meldung (reported_at)
    const row = rows.sort((a, b) => (b.reportedAt ?? 0) - (a.reportedAt ?? 0))[0];
    const at = row && typeof row.lastSuccessAt === "number" && Number.isFinite(row.lastSuccessAt) && row.lastSuccessAt <= now
      ? row.lastSuccessAt : null;
    const ageMin = at === null ? null : Math.floor((now - at) / 60_000);
    // Codex p118: Zustand der neuesten Meldung auch ohne bisherigen gültigen Stand erhalten
    const state: ZoeTeamStand["state"] = !row ? "unbekannt"
      : row.state === "degraded" ? "unvollstaendig"
      : row.state === "error" || row.state === "blocked" ? "fehler"
      : at === null ? "unbekannt"
      : now - at > TEAM_LIVE_STALE_MS ? "alt"
      : rows.length === 1 && teamTeilstand(data, market, at) ? "teilstand"
      : row!.state === "ok" ? "ok" : "alt";
    // 118b (Codex out157): wie sourceState auch eine Zeile market "ALL" beachten. Ein ALL-Fehler oder eine
    // ALL-Sperre, die NEUER ist als die Meldung des Markts, gilt als Fehlschlag. Ein ALL-Erfolg belegt keinen
    // Marktstand und ändert weder Zustand noch Zeit.
    const rep = row?.reportedAt ?? -Infinity;
    const allFail = data.health.some((h) => h.service === "backstage_team_live" && h.market === "ALL" &&
      (h.state === "error" || h.state === "blocked") && typeof h.reportedAt === "number" && h.reportedAt <= now && h.reportedAt > rep);
    return { market, at, ageMin, state: allFail ? "fehler" : state };
  });
}

// Zeitmessung (Oberchat 23.12.): je Anfrage EINE Logzeile mit festen Abschnittsnamen und Dauern, ohne Inhalte
export async function zoeQueryData(
  sb: SupabaseClient,
  req: ZoeRequest,
  now: number,
  viewer: string,
): Promise<QueryOutcome> {
  return mitZeitmessung((zeit) => zoeQueryDataInner(sb, req, now, viewer, zeit));
}

async function zoeQueryDataInner(
  sb: SupabaseClient,
  req: ZoeRequest,
  now: number,
  viewer: string,
  zeit: Zeitmesser,
): Promise<QueryOutcome> {
  const recruiting = RECRUITING.has(req.view);
  const [data, snaps, hides, roster] = await Promise.all([
    loadLiveData(sb, now, undefined, "zoe-display"),
    loadSnapshots(sb, req.market, now),
    loadHides(sb, viewer),
    // Hotfix start-1: "Alle Creator" braucht den Bestand, nicht nur LIVE-Sichtungen
    req.view === "own" ? loadRoster(sb, req.market, now) : Promise.resolve(null),
  ]);
  zeit.mark("basis");

  if (recruiting) {
    if (data.problem === "migration_missing") {
      return { ok: false, message: "LIVE-Scouting noch nicht verbunden (Tabellen aus 0068 fehlen). Keine Daten." };
    }
    if (!data.connected || data.problem) {
      return { ok: false, message: "LIVE-Daten konnten nicht gelesen werden. Das heißt nicht, dass niemand LIVE ist." };
    }
  }

  const base0 = ownInfo(snaps, req.market, now);
  // Update 6: laeuft gerade ein Aktualisierungsauftrag, heisst ein abgelaufener Stand
  // "wird aktualisiert … (Stand HH:MM)" statt "veraltet". LIVE bleibt unklar (keine Null).
  const refreshing = req.view === "today" || req.view === "own" ? await refreshPending(sb, req.market, now) : false;
  zeit.mark("auffrischen");
  // Update 6 (0079): exakter Tageswert aus dem Jetzt-LIVE-Leser, wenn juenger als der Overview
  const dv = req.view === "today" ? await withDayValue(sb, base0, snaps, req.market, now) : null;
  zeit.mark("tageswert");
  const base = dv ? dv.info : base0;
  const selectedTeam = (req.view === "today" || req.view === "own") && data.connected && !data.problem
    ? teamNow(base, snaps, data.teamBackstage, req.market, now) : base;
  const teamed = guardOverview(base, selectedTeam, snaps, now);
  // ZOE 1.4: ersetzt die vollstaendige Team-Liste den Ueberblick, zeigt das Dashboard
  // dieselbe Zahl (eine Quelle fuer Kachel und Liste), mit eigener Quellenangabe.
  const own0 = teamed === base || !teamed.summary.board ? teamed : {
    ...teamed,
    summary: {
      ...teamed.summary,
      board: {
        ...teamed.summary.board,
        day: {
          ...teamed.summary.board.day,
          metrics: teamed.summary.board.day.metrics.map((m) =>
            m.key !== "liveNow" ? m
              : teamed.liveCount !== null
                ? { ...m, value: teamed.liveCount, raw: null, state: teamed.liveCount === 0 ? "zero" as const : "exact" as const,
                    // Codex R2 P2: eigene Messzeit der Team-Liste, nicht die des Tagesstands
                    ...teamTileSource(teamed, teamTeilstand(data, req.market, teamed.teamAt)) }
                // Integration 1.4 (Codex-P2 Runde 3): neuerer, aber unbrauchbarer oder
                // abgelaufener Team-Stand -> auch die Kachel zeigt "unklar", nicht den alten Wert
                : { ...m, value: null, raw: null, state: "missing" as const, note: "LIVE unklar (Messung fehlt, ist unvollständig oder abgelaufen)" }),
        },
      },
    },
  };
  const own = refreshing ? markRefreshing(own0) : own0;
  // Hotfix start-1: Bestand ergaenzt die Liste (nicht LIVE, ohne Diamanten); LIVE-Status
  // und Zaehler kommen weiter nur aus der Backstage-Liste.
  const known = new Set(own.own.filter((o) => o.market === req.market).map((o) => o.handle));
  const rosterExtra: CandOwn[] = roster && roster.kind === "ok"
    ? roster.handles.filter((h) => !known.has(h)).map((h) => ({ handle: h, market: req.market, listed: false, diamonds: null }))
    : [];
  const ownAll: CandOwn[] = [...own.own, ...rosterExtra];
  if (!recruiting && own === base && (snaps.kind === "failed" || snaps.kind === "missing") && !rosterExtra.length) {
    return { ok: false, message: base.text };
  }
  let checkNote = "";
  const freeIds = Object.fromEntries(
    MARKETS.map((m) => {
      const shown = data.connected && !data.problem && sourceState(data.health, "scout_feed", m, now, BOARD_FEED_TTL_MS) === "ok"
        ? select({ ...selectInput(data, m, now, "board"), nurFreiKandidaten: true }, "zoe") : null;
      if (shown && recruiting && m === req.market && shown.pending.length)
        checkNote = checkWindow(data, m, shown.pending, now);
      return [m, new Set(shown?.scout.map(s => s.id) ?? [])];
    }),
  ) as Record<ZoeMarket, Set<string>>;

  // Supporter 1.4: markierte Geschenke je sec_uid. Zugeordnet wird nur ein
  // Geschenk an den Host eines Raums mit stabiler ID. Gast/unbekannt nie dem
  // Host zurechnen, Anwesenheit getrennt (lib/supporter/events.ts).
  const watch = new Map<string, string>();
  const support = new Map<string, ZoeSupport>();
  const board = data.connected && !data.problem ? buildBoard(data, now) : null;
  const gaps = data.readGaps;
  const supportOk = !!board && !gaps?.events;
  const alertOk = supportOk && !gaps?.settings;
  const att = supportOk
    ? attributeEvents(
        data.events,
        data.rooms.map((r) => ({
          market: r.market,
          room: r.room,
          creatorId: r.row.creator_id,
          handle: r.row.handle,
          start: r.row.started_at !== null ? r.start : null,
          // Abgleich 1.7: Bestand nur als Kennzeichnung, Zuordnung haengt nicht davon ab
          // Codex P2: Bestand ueber die stabile ID (Teamliste zuerst, dann Masterliste),
          // nicht ueber die einzelne Raumzeile
          known: (r.row.creator_id && data.roster.has(r.row.creator_id)) || r.row.is_team
            ? ("team" as const)
            : (r.row.creator_id && data.master.has(r.row.creator_id)) || r.row.in_master
              ? ("master" as const)
              : null,
        })),
        now,
      )
    : null;
  // AGENTURBELEG-1305: positive Agenturangabe nur mit aktuellem Nachweis und stabiler ID (sonst unbekannt);
  // data.roster bleibt fuer den Scouting-Ausschluss und "known" unveraendert.
  const members = agencyEvidence(data, now);
  if (att) {
    const getRoom = roomAttribution(att, req.market);
    for (const r of data.rooms) {
      const id = r.row.creator_id;
      if (r.market !== req.market || !id) continue;
      const events = getRoom(r.room);
      if (!events) continue;
      // Pruefer A P1: Agentur nur zu genau dem belegten Raum
      const s = supportFor(id, req.market, events, [r.room], now,
        members.get(id)?.has(r.market + ":" + r.room) ? "ZOE Star Agency" : null);
      if (s.giftTotal === 0 && s.visitTotal === 0 && !s.unassigned.guest && !s.unassigned.unknown && !s.unassigned.hostWithoutId) continue;
      const key = JSON.stringify([req.market, id, r.room]);
      support.set(key, s);
      const hint = tileHint(s);
      if (hint) watch.set(key, hint);
    }
  }

  const candInput: Parameters<typeof buildCandidates>[0] = {
    now,
    rooms: candRooms(data),
    // 7.1.9: EIN Markenformat (reason-Token zoe:invite:regular|premium, nur eligible, nur Pruefdienst)
    checks: data.checks.map((c) => ({ id: c.id, market: c.market, room: c.room, eligible: c.eligible, at: c.at, ...(c.invite ? { invitation: c.invite, invite: c.invite } : {}) })),
    freeIds,
    decisions: data.decisions.map((d) => ({
      id: d.creator_id,
      handle: d.handle,
      market: d.market,
      state: d.state,
      version: d.version,
      by: d.decided_by ?? null,
    })),
    viewer,
    hidden: hides.ids,
    hiddenInfo: hides.info,
    watch,
    support,
    supportByRoom: true,
    own: ownAll,
    ownStale: { DE: req.market === "DE" ? own.stale : true, FR: req.market === "FR" ? own.stale : true },
    // Hotfix 7.1.4: Anzeige-Fristen (Stichprobe + Pruefdienst-Takt), siehe lib/live/selection.ts
    roomTTL: BOARD_SEEN_TTL_MS,
    checkTTL: BOARD_CHECK_TTL_MS,
  };
  // Profil und Historie sind Zusatzinformationen, keine Freigabequellen.
  const extrasMissing: string[] = [];
  const all = buildCandidates(candInput);
  const page = queryProfiles(all, req);
  zeit.mark("aufbau");
  if (recruiting) {
    const [profiles, history] = await Promise.allSettled([
      loadScoutProfiles(sb, req.market, page.items.map(p => ({ id: p.id, market: p.market, isTeam: p.own }))),
      loadBeobachtet(sb, req.market, page.items, freeIds[req.market], now),
    ]);
    if (profiles.status === "fulfilled") { for (const p of page.items) p.masterProfile = profiles.value.get(p.id); }
    else extrasMissing.push("Profildaten");
    if (history.status === "fulfilled") { for (const p of page.items) p.beobachtet = history.value.get(p.id); }
    else extrasMissing.push("LIVE-Historie");
  }

  // ZOE 1.5 (03/09): Profilindex eigener Creator, ein Index je Anfrage, nur die
  // ausgelieferte Seite. Mehrdeutige Handles werden nie zusammengefuehrt.
  zeit.mark("zusatz");
  const ownHandles = page.items.filter(p => p.own).map(p => p.handle.toLowerCase());
  // P1-1: Messwerte je Feld (live_room_metrics), EINE Abfrage fuer alle Raeume dieser Seite
  const [roomsResult, supportResult, portraits, fieldsResult] = await Promise.allSettled([
    pageRooms(sb, req.market, page.items, now),
    supportOk ? supporterHistory(sb, req.market, data, now) : Promise.resolve(null),
    ownHandles.length ? sb.from("profiles").select("tiktok_username,avatar_url")
      .eq("role", "creator").eq("status", "active").in("tiktok_username", ownHandles) : null,
    loadFieldMetrics(sb, req.market, page.items, now),
  ]);
  zeit.mark("seite");
  // Fehler: Werte bleiben wie bisher (Raumzeile mit ihrer Messzeit), dazu ein Teilfehler-Hinweis
  if (fieldsResult.status === "fulfilled") {
    applyFieldMetrics(page.items, fieldsResult.value, now, fieldWindowStart(page.items, now) ?? now);
    resortAfterFields(page.items, req);
  } else { dropTeamAlt(page.items); extrasMissing.push("Messwerte je Feld"); }
  const history = supportResult.status === "fulfilled" ? supportResult.value : null;
  let cardHistory = history;
  // Codex P2 (Runde 2): auch bei leerem 30-Tage-Ergebnis, das 31-Tage-Fenster entscheidet selbst
  if (supportResult.status === "rejected" && supportResult.reason?.message === "support_history_too_large"
      && roomsResult.status === "fulfilled") {
    // 00: vorhandene 30 Tage um den Randtag ergaenzen; Frist begrenzt die Wartezeit (laufende Abfragen
    // werden nicht abgebrochen, nach der Frist startet keine neue); jeder Fehler -> bisheriger Hinweis.
    // Grund ohne Personendaten im Serverlog (Pruefer B P3-2).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("card_history_timeout")), CARD_HISTORY_TIMEOUT_MS);
    });
    const guarded = deadlineClient(sb, Date.now() + CARD_HISTORY_TIMEOUT_MS);   // nach der Frist keine neue Abfrage
    cardHistory = await Promise.race([
      cardScopeRooms(guarded, req.market, page.items, now, roomsResult.value)
        .then(scope => supporterHistory(guarded, req.market, data, now, scope)),
      timeout,
    ]).catch((e: unknown) => {
      console.warn("card_history_failed", String((e as Error)?.message ?? "unknown").slice(0, 40));
      return null;
    }).finally(() => clearTimeout(timer));
  }
  zeit.mark("karten");                            // KARTENHISTORIE: eigener Abschnitt (0 ms ohne Kartenweg)
  // 00: Text erst nach der Kartenschleife endgueltig (mehrdeutige Karten der Seite werden genannt)
  const hintReason = supportResult.status === "rejected" ? String((supportResult.reason as Error)?.message) : "";
  const hintAt = supportResult.status === "rejected" ? extrasMissing.length : -1;
  if (supportResult.status === "rejected") extrasMissing.push(historyHint(hintReason, !!cardHistory, 0));
  // HISTORIE-AGENTUR-1100: Agenturangabe fehlt -> Teilfehler wie die anderen Zusatzquellen, ohne Personendaten
  if (history?.agencyMissing) extrasMissing.push("Supporter-Agentur");
  if (roomsResult.status === "rejected") extrasMissing.push("Raumhistorie");
  const historyRooms = roomsResult.status === "fulfilled" ? roomsResult.value : data.rooms;
  const getCreatorDetail = prepareCreatorDetails({ ...data, rooms: historyRooms }, now);
  const official = await monthlyFor(sb, page.items, now);
  zeit.mark("monat");
  let cardSkipped = 0;                               // Karten ohne Zuordnung im Kartenweg (Mehrdeutigkeit)
  for (const p of page.items) {
    if (p.own && portraits.status === "fulfilled" && !portraits.value?.error) {
      const url = portraits.value?.data?.find(r => r.tiktok_username === p.handle.toLowerCase())?.avatar_url;
      if (typeof url === "string" && /^https:\/\//.test(url)) p.avatar = url;
    }
    p.detail = getCreatorDetail(p, p.own ? official.get(p.handle.toLowerCase()) : undefined);
    if (!p.detail) continue;
    p.detail.days = roomsResult.status === "fulfilled" ? 30 : null;
    if (!cardHistory) continue;
    if (p.detail.ambiguous) { cardSkipped++; continue; }
    const matches = cardHistory.rooms.filter(r => p.own
      ? r.row.is_team && r.row.handle.toLowerCase() === p.handle.toLowerCase()
      : !r.row.is_team && r.row.creator_id === p.id);
    const ids = new Set(matches.map(r => r.row.creator_id).filter(Boolean));
    const [id] = ids;
    if (ids.size > 1) cardSkipped++;                 // Codex P2: auch nicht als mehrdeutig markierte Mehrfach-IDs
    if (id && ids.size === 1) {
      const roomIds = new Set(matches.filter(r => r.row.creator_id === id).map(r => r.room));
      p.detail.support = supportFor(id, req.market, {
        ...cardHistory.att, gifts: cardHistory.att.gifts.filter(g => roomIds.has(g.room)),
      }, [...roomIds], now, [...roomIds].some(x => members.get(id)?.has(req.market + ":" + x)) ? "ZOE Star Agency" : null);
    }
  }
  // ZOE 1.6 (Raumtest 20.12.): Link auf die oeffentliche LIVE-Seite nur fuer frisch LIVE
  // gemeldete Profile der ausgelieferten Seite. Handle = juengste Raumzeile der stabilen
  // ID (Namenswechsel folgt automatisch). Einbetten ist blockiert (X-Frame-Options,
  // Test 20.12.), deshalb nur Link in neuem Tab: Scroll und Filter bleiben erhalten.
  if (hintAt >= 0 && cardHistory) extrasMissing[hintAt] = historyHint(hintReason, true, cardSkipped);
  for (const p of page.items) p.liveUrl = p.live === true && liveHandleOk(p.handle) ? tiktokLiveUrl(p.handle, true) : null;
  const feed = feedText(board, req.market, now);
  // ZOE 1.4 (ABNAHME_SCOUT_0003): Zaehlerfolge je Markt und Grund fuer ein leeres Scouting
  const diag = recruiting
    ? {
        ...funnelFor(candInput, all, req.market),
        // ZOE 1.6: Alarmstatus wie im alten LIVE-Raster (live_alert_settings / live_alerts)
        alertsArmed: data.connected && !data.problem && !gaps?.settings ? data.armedAt !== null : null,
        alertsOpen: data.connected && !data.problem && !gaps?.alertCount ? data.alertsOpen : null,
        // ZOE 1.6: Abdeckung der aktiven Masterliste (Health service=master_list vom Haupt-PC)
        coverage: coverageFor(candInput, req.market, masterListOf(data, req.market)),
        coverageNow: now,
      }
    : null;
  const feedLastSuccessAt = board?.markets[req.market].lastSuccessAt;
  const feedState = board ? board.markets[req.market].feed : "not_connected";
  // Dasselbe Ergebnis auf Dashboard und Scouting, keine zweite Datenabfrage.
  const counted = countsFor(all, req.market, own.liveCount);
  // Nur ausstehende Prüfungen gehören in diesen Zähler.
  const unchecked = counted.pruefung ?? 0;
  // Tagesgrenze nicht mit einem Pruefausfall verwechseln. Keine alten Raeume freischalten.
  const onlyPriorDay = () => {
    const start = berlinDayStart(now);
    let prior = false;
    for (const r of candInput.rooms) {
      if (r.market !== req.market || r.isTeam || !Number.isFinite(r.at) || r.at <= 0 || r.at > now) continue;
      if (r.at >= start) return false;
      prior = true;
    }
    return prior;
  };
  const gap = feedState !== "ok" ? sourceLabel(feedState, now)
    : !hides.ready ? "Persönlicher Filter nicht verfügbar"
    : !counted.live && onlyPriorDay() ? "Tageswechsel · Noch keine neue LIVE-Sichtung seit Mitternacht"
    : scoutGap(counted.live, diag?.coverage ?? (req.view === "today" && !counted.live
        ? coverageFor(candInput, req.market, masterListOf(data, req.market)) : undefined), unchecked);
  const showGap = (req.view === "today" || recruiting) && gap !== null;
  let notice: string;
  let noticeMore: string | undefined;
  let summary: ZoeSummary;
  if (recruiting) {
    summary = { ...own.summary, asOf: feed.asOf };
    // B3 (20.12.): kurzer Hinweis sichtbar, lange Diagnose einklappbar (noticeMore)
    const quelle = feedState === "ok" ? "Quelle aktuell" : `Stand unklar: ${sourceLabel(feedState, now)}`;
    // Wie directLiveURL im neuen Scouting, nur für die tatsächlich ausgelieferte Seite.
    const hasLiveLink = feedState === "ok" && hides.ready && page.items.some(p =>
      p.market === req.market && p.live && p.liveUrl && !p.hidden && p.eligible === "free" &&
      p.status !== "taken" && p.status !== "off");
    noticeMore = feed.text + checkNote + (diag ? " " + funnelText(diag) : "");
    notice =
      `Scout-Feed ${req.market}: ${quelle}.` +
      (req.view === "master"
        ? " Masterliste hier = Kandidaten, die in diesem Fenster in Räumen gesichtet wurden, nicht die vollständige Liste vom Haupt-PC."
        : "") +
      (hides.ready ? "" : " Persönliches Ausblenden noch nicht eingerichtet (Migration 0071 offen).") +
      (hasLiveLink ? " Profil öffnen und „LIVE öffnen · extern“ wählen." : "");
  } else if (req.view === "push") {
    summary = own.summary;
    const [y, m, d] = planWeek(now).split("-");
    notice =
      `ENTWURF, nur dieses Gerät (Browser-Speicher), kein Versand. Planwoche ab Mi ${d}.${m}.${y}. ` +
      `Empfänger: eigene Creator, die in den letzten ${OWN_HISTORY_DAYS} Tagen laut Backstage ${req.market} LIVE gelistet waren.`;
  } else {
    summary = own.summary;
    notice =
      own.text +
      (req.view === "own"
        ? roster && roster.kind === "ok"
          ? rosterNotice(roster, known.size + rosterExtra.length, snaps)
          : ` Weitere Creator = in den letzten ${OWN_HISTORY_DAYS} Tagen laut Backstage LIVE gelistet, keine vollständige Creator-Liste. ${roster && roster.kind === "none" ? roster.reason : ""}`
        : "");
  }

  if (gaps || extrasMissing.length) {
    const missing = [
      ...extrasMissing,
      gaps?.events && "Supporter-Ereignisse",
      gaps?.settings && "Alarmeinstellungen",
      gaps?.alertCount && "Anzahl offener Alarme",
    ].filter(Boolean);
    notice += " Nicht lesbar: " + missing.join(", ") + ".";
  }
  // Update 7: Dashboard-Bereiche nur fuer die Ansicht "Heute" (dash), Scouting-Zahl und
  // Supporter-Zuordnung aus diesem Abruf (keine zweite LIVE-Abfrage)
  const liveOut = showGap ? null : recruiting && feedState !== "ok" ? null : counted.live;
  // Dashboard und Glocke nutzen dieselben qualifizierten Hinweise, nie den
  // Sechs-Stunden-Verlauf als Alarm. Die Historie bleibt auch bei Ausfall lesbar.
  // Ein späterer Ausfall der Erfassung entwertet kein bereits bestätigtes Geschenk.
  // Die Quelle für den aktuellen LIVE-Status des Profils muss weiterhin frisch sein.
  // Gleiche sichtbare Grundmenge wie „Treffer ansehen“, unabhängig von Seite und Suche.
  const liveIds = new Set(all.filter(p => p.market === req.market && istFreiLive(p)).map(p => p.id));
  const verifiedAlerts = alertOk && feedState === "ok" && hides.ready
    ? supporterAlerts(data, select({ ...selectInput(data, req.market, now), nurFreiKandidaten: true }, "zoe").scout
        .filter(row => liveIds.has(row.id)), req.market, now)
    : null;
  // Bei Erfassungslücken sind nur positive Nachweise belastbar.
  const currentAlerts = board?.markets[req.market].roomWs === "ok" || verifiedAlerts?.length
    ? verifiedAlerts : null;
  // Beim Wechsel von veraltet zu nicht erreichbar bleiben bereits bestätigte
  // Alarme als Verlauf lesbar. Neue LIVE-Hinweise brauchen weiterhin frische Daten.
  // Keine Rekonstruktion aus ungeprüften Geschenken, keine LIVE-Freigabe.
  const alertHistory: { handle: string; at: number; supporter?: string }[] = [];
  let alertHistoryState: "ok" | "failed" | "partial" | undefined;
  if ((feedState === "stale" || feedState === "unreachable") && alertOk && hides.ready && data.armedAt !== null &&
      Number.isSafeInteger(data.armedAt) && data.armedAt <= now) {
    const since = Math.max(data.armedAt, now - 24 * 3600_000);
    try {
      // Bis zu 20 sichtbare Treffer. Bei vielen Ausschlüssen bleibt der Abruf begrenzt.
      const pageSize = 50, target = 20;
      alertHistoryState = "partial";
      for (let pageIndex = 0; pageIndex < 4; pageIndex++) {
        const start = pageIndex * pageSize;
        const stored = await sb.from("live_alerts").select("market,creator_id,handle,room_id,event_id,checked_at,created_at")
          .eq("market", req.market).gte("created_at", new Date(since).toISOString())
          .lte("created_at", new Date(now).toISOString()).order("created_at", { ascending: false })
          .order("id", { ascending: false }).range(start, start + pageSize - 1);
        if (stored.error || !Array.isArray(stored.data)) throw new Error("Alarmverlauf nicht lesbar");
        const recent = stored.data;
        const candidates: { id: string; handle: string; at: number; supporter?: string }[] = [];
        for (const row of recent) {
          const at = Date.parse(row.created_at), checked = Date.parse(row.checked_at);
          if (row.market !== req.market || typeof row.creator_id !== "string" || !row.creator_id ||
              data.roster.has(row.creator_id) || hides.ids.has(row.creator_id) ||
              !Number.isFinite(at) || !Number.isFinite(checked) || checked < since || checked > at || at > now ||
              data.decisions.some(d => d.creator_id === row.creator_id && (d.state === "green" || d.state === "red")) ||
              data.rooms.some(r => r.row.creator_id === row.creator_id && r.row.is_team) ||
              typeof row.handle !== "string" || !liveHandleOk(row.handle)) continue;
          const supporter = historySupporter(data, req.market, row, since, checked);
          candidates.push({ id: row.creator_id, handle: row.handle.trim().replace(/^@/, ""), at, ...(supporter ? { supporter } : {}) });
        }
        if (candidates.length) {
          // Der reguläre Teamabgleich deckt 6 h ab. Für den längeren Verlauf zusätzlich
          // nur die betroffenen IDs in beiden Märkten prüfen, auch bei Backstage als Quelle.
          const team = await sb.from("live_rooms").select("creator_id", { count: "exact" })
            .in("creator_id", [...new Set(candidates.map(r => r.id))]).eq("is_team", true).neq("source", "test")
            .gte("status_at", new Date(now - 24 * 3600_000).toISOString()).limit(1000);
          if (team.error || !team.data || team.count !== team.data.length) throw new Error("Teamabgleich unvollständig");
          const ownIds = new Set(team.data.map(r => r.creator_id));
          for (const { id, ...hit } of candidates) {
            if (!ownIds.has(id)) alertHistory.push(hit);
            if (alertHistory.length === target) break;
          }
        }
        if (alertHistory.length === target || recent.length < pageSize) {
          alertHistoryState = "ok";
          break;
        }
      }
    } catch {
      alertHistory.length = 0;
      alertHistoryState = "failed";
    }
  }
  const heute = req.view === "today" && req.dash && dv
    ? await loadHeute(sb, req.market, now, viewer, {
        indicators: dv.indicators,
        scoutLive: feedState === "ok" && hides.ready ? liveOut : null,
        supporter: currentAlerts?.length ?? null,
      }).catch(() => undefined)
    : undefined;

  return {
    ok: true,
    data: {
      ...(heute ? { heute } : {}),
      feedOK: feedState === "ok" && hides.ready,
      feedState,
      ...(typeof feedLastSuccessAt === "number" && Number.isSafeInteger(feedLastSuccessAt)
        && feedLastSuccessAt > 0 && feedLastSuccessAt <= now ? { feedLastSuccessAt } : {}),
      ...(own.teamAt ? { teamAsOf: formatLocal(new Date(own.teamAt).toISOString(), TZ) }
        : !own.stale && own.liveCount !== null && snaps.kind === "ok" && snaps.rows[0] && (req.view === "today" || req.view === "own")
          ? { teamAsOf: formatLocal(snaps.rows[0].scraped_at, TZ) } : {}),
      // R2 (03): aktiver Bestand getrennt vom 6-h-Ausschnitt (nur Zahl und Stand, keine Liste)
      ...(recruiting ? { masterActive: masterListOf(data, req.market) } : {}),
      teamOK: !own.stale && own.liveCount !== null,
      // Paket 118: Team-LIVE-Stand beider Märkte (Zeit, Alter, Zustand), damit erkennbar ist, welcher Markt aktuell ist
      teamStand: teamStandAll(data, now),
      total: page.total,
      items: page.items,
      // B3 (20.12.): ohne aktuelle Quelle keine 0, sondern "Stand unklar" (null)
      counts: (() => {
        const c = showGap ? { ...counted, live: null } : counted;
        return recruiting && feedState !== "ok" ? { ...c, live: null } : c;
      })(),
      // Meine Creator 1.4: Listenzustand (unvollstaendig deutlich, 0 nur bestaetigt leer)
      // Codex P2: dieselbe Zaehlung wie die Ausgabe (je Handle einmal), Dubletten melden
      ownList: (() => {
        const raw = own.own.filter((o) => o.market === req.market && o.listed && o.handle);
        const unique = new Set(raw.map((o) => o.handle)).size;
        return ownListState(unique, own.liveCount, own.stale, own.text, raw.length - unique);
      })(),
      summary,
      ...(refreshing ? { refreshing: true } : {}),
      notice,
      ...(noticeMore ? { noticeMore } : {}),
      // P0 RK-0535: Pause, Ausfall und bestaetigt leer getrennt; ohne aktuelle Quelle keine Zahl
      ...(recruiting && feedState !== "ok" ? { liveReason: sourceLabel(feedState, now) } : showGap && gap ? { liveReason: gap } : {}),
      markings: history?.marks ?? (att ? markingsFor(att, req.market) : []),
      supportDays: history ? 30 : null,
      // Glocke: nur bestaetigte, live empfangene Host-Geschenke in geprueft freien Raeumen ab Scharfschaltung
      alerts: currentAlerts,
      ...(alertHistory.length ? { alertHistory } : {}),
      ...(alertHistoryState ? { alertHistoryState, alertHistoryAt: now } : {}),
      // Abgleich 1.7: inaktive Erfassung klar ausweisen (Raumverbindung nicht "ok")
      supportState: !supportOk ? "missing" : board.markets[req.market].roomWs === "ok" ? "ok" : "inactive",
      ...(board ? { euler: eulerOverview(data.health, now) } : {}),
      // Hotfix 7.1.11: differenzierter Grund (gesperrt / veraltet / Fehler / noch nicht verbunden) statt pauschal "aus"
      ...(supportOk && board ? { supportRoomWs: board.markets[req.market].roomWs } : {}),
      alertState: alertState(alertOk, data.armedAt, board ? board.markets[req.market].roomWs : null, data.events, req.market, now),
      // ZOE 1.4: Zaehlerfolge nur fuer die Scouting-Ansichten (Admin-Diagnose)
      ...(diag
        ? {
            diagnose: diag,
            emptyText: gap ? gap + ". Es werden nur aktuell bestätigte, freie LIVE-Profile angezeigt." : scoutEmptyText(diag, { ok: feedState === "ok", label: sourceLabel(feedState, now) }, unchecked),
          }
        : {}),
    },
  };
}
