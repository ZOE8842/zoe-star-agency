// ZOE-UI 1.0 · Datenaufbereitung (nur Server, aufgerufen aus
// app/portal/admin/zoe/actions.ts nach requireAdmin + portal_is_allowed_admin).
//
// Quellen (beide in Produktion vorhanden, nur LESEN mit der Admin-Sitzung, RLS):
//   * 0068 live_rooms / live_eligibility_checks / live_decisions /
//     live_source_health / live_team_backstage (ueber lib/live/data.ts)
//   * 0067 backstage_overview_snapshots (Heute, eigene Creator)
// Kein Service-Role-Schluessel, keine Schreibzugriffe, keine Demo-Daten.

import { readPages } from "@/lib/live/paged";
import { scoutSession } from "./scout-session";
import type { SupabaseClient } from "@supabase/supabase-js";
import { feedStatus, isMissingRelation, loadLiveData, selectInput, type LiveData } from "@/lib/live/data";
import { BOARD_ROOM_TTL_MS, CHECK_TTL_MS, select } from "@/lib/live/selection";
import { normalizeLiveHandle, sourceLabel, sourceState, tiktokLiveUrl } from "@/lib/live/view";
import { prepareCreatorDetails, type OfficialCreator } from "./creator-detail";
import { readMonthlyMetrics } from "@/lib/planung/snapshot";
import { attributeEvents, markingsFor, supportFor, tileHint, type ZoeSupport } from "@/lib/supporter/events";
import { supporterAlerts } from "@/lib/zoe-ui/supporter";
import {
  computeDelta,
  formatAge,
  formatLocal,
  freshness,
  parseCardNumber,
  parseCount,
  parsePercent,
  pickPreviousHour,
  type SnapshotLite,
} from "@/lib/backstage/overview-parse";
import {
  ownListState,
  buildCandidates,
  countsFor,
  coverageFor,
  funnelFor,
  funnelText,
  readScoutCoverage,
  scoutEmptyText,
  planWeek,
  queryProfiles,
  type CandOwn,
  type CandRoom,
  type ZoeMarket,
  type ZoeRequest,
  type ZoeResponse,
  type ZoeSummary,
} from "./model";
import { buildDashboard, utcMonth, type DashBoard } from "./dashboard";
import { buildHistory, buildStage, MAX_WEEKS, type HistRow } from "./history";

const TZ = "Europe/Berlin";
const OWN_HISTORY_DAYS = 7;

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

// ZOE 1.6.3 · Historie fuer den Wochentagsvergleich: nur Messzeit, Tagesgrenze und
// Tagesdiamanten (klein), bis zu MAX_WEEKS Wochen zurueck. Fehler = keine Historie.
async function loadHistRows(sb: SupabaseClient, market: ZoeMarket, now: number): Promise<HistRow[] | null> {
  try {
    const { data, error } = await sb
      .from("backstage_overview_snapshots")
      .select("scraped_at,logical_today_start,diamonds_current_raw")
      .eq("region", market)
      .gte("scraped_at", new Date(now - (MAX_WEEKS * 7 + 1) * 86_400_000).toISOString())
      .order("scraped_at", { ascending: false })
      .limit(2000);
    if (error) return null;
    return ((data ?? []) as { scraped_at: string; logical_today_start: string | null; diamonds_current_raw: string | null }[]).map((r) => {
      const v = parseCardNumber(r.diamonds_current_raw);
      return { scraped_at: r.scraped_at, logical_today_start: r.logical_today_start, diamonds: v.status === "ok" ? v.value : null, step: v.step };
    });
  } catch {
    return null;
  }
}

function liveList(v: unknown): { handle: string; diamonds: number | null }[] {
  if (!Array.isArray(v)) return [];
  const out: { handle: string; diamonds: number | null }[] = [];
  for (const e of v as { username?: unknown; diamonds?: unknown }[]) {
    if (!e || typeof e.username !== "string") continue;
    const handle = normalizeLiveHandle(e.username);
    if (!handle) continue;
    out.push({ handle, diamonds: typeof e.diamonds === "number" && Number.isFinite(e.diamonds) ? e.diamonds : null });
  }
  return out;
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
  const listed = latest.live_status === "listed" ? liveList(latest.live_now) : [];
  const own: CandOwn[] = listed.map((e) => ({ handle: e.handle, market, listed: true, diamonds: e.diamonds }));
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
    fresh.stale ? "VERALTET, LIVE-Angaben gelten als unklar" : null,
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
    liveCount: fresh.stale || latest.live_status === "unknown" ? null : latest.live_status === "confirmed_empty" ? 0 : latest.live_count,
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

function feedText(board: ReturnType<typeof feedStatus> | null, market: ZoeMarket, now: number): { text: string; asOf: string } {
  if (!board) return { text: `Scout-Feed ${market}: noch nicht verbunden.`, asOf: "nicht verbunden" };
  const at = board.lastSuccessAt;
  const asOf = at ? `Feed ${formatLocal(new Date(at).toISOString(), TZ, false)}` : "Feed: kein Stand";
  const parts = [
    `Scout-Feed ${market}: ${sourceLabel(board.feed, now)}`,
    at ? `letzter Abgleich ${formatLocal(new Date(at).toISOString(), TZ)} (${formatAge(Math.max(0, Math.floor((now - at) / 60_000)))})` : "noch kein erfolgreicher Abgleich",
    board.roomsSeen !== null ? `${board.roomsSeen} Räume gesichtet` : null,
    board.note,
    `${board.pending} mit offener Prüfung, ${board.unclear} unklar (nicht als frei oder offline gezählt)`,
    "Fenster: Räume der letzten 6 Stunden",
  ].filter(Boolean);
  return { text: parts.join(" · ") + ".", asOf };
}

function candRooms(data: LiveData): CandRoom[] {
  return data.rooms.map((r) => ({
    id: r.row.creator_id,
    market: r.market,
    room: r.room,
    handle: r.row.handle,
    status: r.row.status,
    at: r.at,
    start: r.start,
    startKnown: r.row.started_at !== null,
    inMaster: r.row.in_master,
    isTeam: r.row.is_team,
    diamonds: r.row.diamonds_session === null ? null : Number(r.row.diamonds_session),
    viewersNow: r.row.viewers_now,
    viewersTotal: r.row.viewers_total,
    likes: r.row.likes_total === null ? null : Number(r.row.likes_total),
    // Meine Creator 1.4: Raumverbindung erst nach Sitzungsbeginn -> Diamanten nur ab Beobachtung
    diamondsPartial:
      r.row.diamonds_session !== null &&
      (r.row.observed_since === null || r.row.started_at === null || Date.parse(r.row.observed_since) - r.start > 60_000),
  }));
}

// Eigene Lives aus EINEM Markt und EINEM Abruf. Die vollständige Liste
// darf einen älteren oder gekürzten Überblick ersetzen, nie ergänzen.
// Keine Vermischung von Agentur- und Scouting-Räumen.
function teamNow(info: OwnInfo, snapshots: SnapState, team: LiveData["teamBackstage"], market: ZoeMarket, now: number): OwnInfo {
  const overview = snapshots.kind === "ok" ? snapshots.rows[0] : null;
  const stamp = overview ? Date.parse(overview.scraped_at) : 0;
  const latest = team.filter(x => x.market === market && x.scrapedAt !== null)
    .sort((a,b) => (b.scrapedAt ?? 0) - (a.scrapedAt ?? 0))[0];
  const at = latest?.scrapedAt;
  if (!latest || !at || at > now || at < stamp) return info;
  // Integration 1.4 (Codex-P2 aus 1.3): Ein abgelaufener Team-Stand ist neuer als die
  // Uebersicht. Ein Rueckfall auf die aeltere Uebersicht wuerde dort noch gelistete,
  // inzwischen beendete Lives zurueckholen. Deshalb: niemand gilt als LIVE, Zahl unklar
  // (keine bestaetigte Null).
  // Bisherige Profile nur als Historie, niemand LIVE, Zahl unklar (keine bestaetigte Null)
  const unclear = (why: string): OwnInfo => ({
    ...info, own: info.own.map(p => ({ ...p, listed: false, diamonds: null })), liveCount: null, stale: true,
    text: "Jetzt LIVE · Team " + market + " · Stand " + formatLocal(new Date(at).toISOString(), TZ) + " " + why + ", LIVE unklar. Tageswerte · " + info.summary.asOf + ".",
  });
  if (now - at >= BOARD_ROOM_TTL_MS) return unclear("abgelaufen");
  if (at === stamp && overview && overview.live_status !== "unknown" &&
      (overview.live_status === "confirmed_empty" || overview.live_list_complete === true ||
       (overview.live_count != null && overview.live_count !== latest.liveCount))) {
    // Codex P2: gleicher Stand, Ueberblick gilt; Raum-IDs aus der Teamliste trotzdem
    // ergaenzen, wenn der Handle exakt passt (Raum-ID nur als Ziffern-Text)
    const ids = new Map<string, string>();
    for (const e of latest.liveNow) {
      const h = normalizeLiveHandle(e.handle);
      if (h && e.roomId) ids.set(h, e.roomId);
    }
    return ids.size ? { ...info, own: info.own.map((p) => (p.listed && ids.has(p.handle) ? { ...p, roomId: ids.get(p.handle) } : p)) } : info;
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
    // Codex-P3 Runde 3: nur gueltige TikTok-Handles (wie tiktokLiveUrl in lib/live/view.ts)
    if (!handle || !/^[a-z0-9._]{2,24}$/.test(handle) || handle.startsWith(".") || handle.endsWith(".") || seen.has(handle)) return reject();
    seen.add(handle);
    live.push({ market, handle, listed: true, diamonds: Number.isFinite(e.diamonds) ? e.diamonds : null, roomId: e.roomId ?? null });
  }
  const history = info.own.filter(p => !seen.has(p.handle)).map(p => ({...p, listed: false, diamonds: null}));
  const time = formatLocal(new Date(at).toISOString(), TZ);
  return { ...info, own: [...live, ...history], liveCount: n, stale: false, teamAt: at,
    text: "Jetzt LIVE · Team " + market + " · " + time + " · " + n + " Profile. Tageswerte · " + info.summary.asOf + ".",
  };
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
    const { data, error } = await readPages((from, to) => sb
      .from("live_personal_hides")
      .select("creator_id,market,handle", { count: "exact" })
      .eq("user_id", viewer)
      .order("creator_id").range(from, to), ["creator_id"]);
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

// Aktive Masterliste je Markt aus live_source_health (service master_list):
// rooms_seen = Anzahl Profile, last_success_at = Exportzeit. Fehlt sie: unbekannt.
function masterListOf(data: LiveData, market: ZoeMarket): { total: number | null; at: number | null } {
  const note = data.healthNotes.find((h) => h.service === "master_list" && h.market === market);
  const row = data.health.find((h) => h.service === "master_list" && h.market === market);
  return { total: note?.roomsSeen ?? null, at: row?.lastSuccessAt ?? null };
}

export async function zoeQueryData(
  sb: SupabaseClient,
  req: ZoeRequest,
  now: number,
  viewer: string,
): Promise<QueryOutcome> {
  const recruiting = RECRUITING.has(req.view);
  const [data, snaps, hides, hist] = await Promise.all([
    loadLiveData(sb, now),
    loadSnapshots(sb, req.market, now),
    loadHides(sb, viewer),
    // ZOE 1.6.3: Aura-Historie nur fuer das Dashboard (parallel, nur lesend)
    req.view === "today" ? loadHistRows(sb, req.market, now) : Promise.resolve(null),
  ]);

  if (recruiting) {
    if (data.problem === "migration_missing") {
      return { ok: false, message: "LIVE-Scouting noch nicht verbunden (Tabellen aus 0068 fehlen). Keine Daten." };
    }
    if (!data.connected || data.problem) {
      return { ok: false, message: "LIVE-Daten konnten nicht gelesen werden. Das heißt nicht, dass niemand LIVE ist." };
    }
  }

  if (recruiting && !hides.ready) {
    return { ok: false, message: "Persönliche Ausschlüsse nicht lesbar. Bitte erneut laden." };
  }
  const base = ownInfo(snaps, req.market, now);
  const teamed = (req.view === "today" || req.view === "own") && data.connected && !data.problem
    ? teamNow(base, snaps, data.teamBackstage, req.market, now) : base;
  // ZOE 1.4: ersetzt die vollstaendige Team-Liste den Ueberblick, zeigt das Dashboard
  // dieselbe Zahl (eine Quelle fuer Kachel und Liste), mit eigener Quellenangabe.
  const own = teamed === base || !teamed.summary.board ? teamed : {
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
                    note: `vollständige Team-Liste, Stand ${teamed.teamAt ? formatLocal(new Date(teamed.teamAt).toISOString(), TZ) : "unbekannt"}`,
                    source: "Backstage Jetzt LIVE (Team, alle Seiten)" }
                // Integration 1.4 (Codex-P2 Runde 3): neuerer, aber unbrauchbarer oder
                // abgelaufener Team-Stand -> auch die Kachel zeigt "unklar", nicht den alten Wert
                : { ...m, value: null, raw: null, state: "missing" as const, note: "LIVE unklar (Team-Stand unvollständig oder abgelaufen)" }),
        },
      },
    },
  };
  if (!recruiting && own === base && (snaps.kind === "failed" || snaps.kind === "missing")) {
    return { ok: false, message: base.text };
  }
  // One market, one consistent selection for tiles, status and alerts.
  const selected = select(selectInput(data, req.market, now));
  const board = data.connected && !data.problem ? feedStatus(data, req.market, now, selected) : null;
  const eligible = board?.feed === "ok" && hides.ready ? selected.scout.filter(s => !hides.ids.has(s.id)) : [];
  const sessions = new Map(eligible.map(s => [s.id, s]));
  const freeIds = { DE: new Set<string>(), FR: new Set<string>() };
  for (const s of eligible) freeIds[req.market].add(s.id);

  // Supporter 1.4: markierte Geschenke je sec_uid. Zugeordnet wird nur ein
  // Geschenk an den Host eines Raums mit stabiler ID. Gast/unbekannt nie dem
  // Host zurechnen, Anwesenheit getrennt (lib/supporter/events.ts).
  const watch = new Map<string, string>();
  const support = new Map<string, ZoeSupport>();
  const supportOk = !!board;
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
  if (att) {
    const roomsById = new Map<string, string[]>();
    for (const r of data.rooms) {
      if (r.market !== req.market || !r.row.creator_id) continue;
      const list = roomsById.get(r.row.creator_id) ?? [];
      list.push(r.room);
      roomsById.set(r.row.creator_id, list);
    }
    for (const [id, rooms] of roomsById) {
      const s = supportFor(id, req.market, att, rooms, now);
      if (s.giftTotal === 0 && s.visitTotal === 0 && !s.unassigned.guest && !s.unassigned.unknown && !s.unassigned.hostWithoutId) continue;
      support.set(id, s);
      const hint = tileHint(s);
      if (hint) watch.set(id, hint);
    }
  }

  const candInput: Parameters<typeof buildCandidates>[0] = {
    now,
    rooms: candRooms(data),
    checks: data.checks.map((c) => ({ id: c.id, market: c.market, room: c.room, eligible: c.eligible, at: c.at })),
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
    own: own.own,
    ownStale: { DE: req.market === "DE" ? own.stale : true, FR: req.market === "FR" ? own.stale : true },
    roomTTL: BOARD_ROOM_TTL_MS,
    checkTTL: CHECK_TTL_MS,
  };
  const all = buildCandidates(candInput);

  for (const p of all) {
    if (!p.own && p.market === req.market && !p.hidden && p.eligible === "free") p.invitation = sessions.get(p.id)?.invitation;
  }
  const page = queryProfiles(all, req);
  // ZOE 1.5 (03/09): Profilindex eigener Creator, ein Index je Anfrage, nur die
  // ausgelieferte Seite. Mehrdeutige Handles werden nie zusammengefuehrt.
  const getCreatorDetail = page.items.some(p => p.own) ? prepareCreatorDetails(data, now) : null;
  const official = await monthlyFor(sb, page.items, now);
  for (const p of page.items) if (p.own && getCreatorDetail) p.detail = getCreatorDetail(p, official.get(p.handle.toLowerCase()));
  // ZOE 1.6 (Raumtest 20.12.): Link auf die oeffentliche LIVE-Seite nur fuer frisch LIVE
  // gemeldete Profile der ausgelieferten Seite. Handle = juengste Raumzeile der stabilen
  // ID (Namenswechsel folgt automatisch). Einbetten ist blockiert (X-Frame-Options,
  // Test 20.12.), deshalb nur Link in neuem Tab: Scroll und Filter bleiben erhalten.
  const seen = new Map<string, Map<string, { at: number; diamonds: number | null }>>();
  for (const p of page.items) {
    p.liveUrl = p.live === true ? tiktokLiveUrl(p.handle) : null;
    const s = sessions.get(p.id);
    if (!p.own && p.eligible === "free" && !p.hidden && s && p.market === req.market) {
      p.eligibilityAt = s.checked;
      p.scoutSession = scoutSession(req.market, p.id, s.room, s.start, s.invitation);
      seen.set(p.id, new Map());
    }
  }
  for (const r of candInput.rooms) {
    if (!r.id || r.market !== req.market || r.isTeam || !r.inMaster || r.at > now || r.at < now - 21600000 ||
        (r.status !== "ended" && r.status !== "live") || sessions.get(r.id)?.room === r.room) continue;
    const byRoom = seen.get(r.id);
    if (byRoom && (byRoom.get(r.room)?.at ?? 0) < r.at) byRoom.set(r.room, { at: r.at, diamonds: r.diamonds });
  }
  for (const p of page.items) {
    const earlier = seen.get(p.id);
    if (earlier) p.sightings = [...earlier.values()].sort((a, b) => b.at - a.at);
  }
  const feed = feedText(board, req.market, now);
  // ZOE 1.4 (ABNAHME_SCOUT_0003): Zaehlerfolge je Markt und Grund fuer ein leeres Scouting
  const diag = recruiting
    ? {
        ...funnelFor(candInput, all, req.market),
        // ZOE 1.6: Alarmstatus wie im alten LIVE-Raster (live_alert_settings / live_alerts)
        alertsArmed: data.connected && !data.problem ? data.armedAt !== null : null,
        alertsOpen: data.connected && !data.problem ? data.alertsOpen : null,
        // ZOE 1.6: Abdeckung der aktiven Masterliste (Health service=master_list vom Haupt-PC)
        coverage: coverageFor(candInput, req.market, masterListOf(data, req.market)),
        coverageNow: now,
      }
    : null;
  const feedState = board ? board.feed : "not_connected";
  const coverage = data.health.filter(h => h.service === "scout_coverage" && h.market === req.market);
  const notes = data.healthNotes.filter(h => h.service === "scout_coverage" && h.market === req.market);
  const scoutInfo = coverage.length === 1 && notes.length === 1 && ["ok", "degraded"].includes(coverage[0].state)
    ? readScoutCoverage(notes[0].note, coverage[0].reportedAt, now) : null;
  const unchecked = all.filter(
    (p) => p.market === req.market && !p.own && p.live === true && p.eligible === "unknown" && p.status === "active" && p.hidden !== true,
  ).length;
  let notice: string;
  let noticeMore: string | undefined;
  let summary: ZoeSummary;
  if (recruiting) {
    summary = { ...own.summary, asOf: feed.asOf };
    // B3 (20.12.): kurzer Hinweis sichtbar, lange Diagnose einklappbar (noticeMore)
    const quelle = feedState === "ok" ? "Quelle aktuell" : `Stand unklar: ${sourceLabel(feedState, now)}`;
    // Abgleich 00-21 (02/03/04): Alter des Abgleichs und Abdeckung immer sichtbar, Details eingeklappt
    const lastAt = board ? board.lastSuccessAt : null;
    const alter = lastAt ? ` · letzter Abgleich vor ${Math.max(0, Math.floor((now - lastAt) / 60_000))} min` : " · noch kein Abgleich";
    const cov = diag?.coverage;
    const abdeckung = cov
      ? ` · heute gesichtet ${cov.seenToday}${cov.masterTotal !== null ? " von " + cov.masterTotal.toLocaleString("de-DE") + " (Masterliste)" : " (Masterliste unbekannt)"} · Stichprobe, keine vollständige Abdeckung`
      : "";
    noticeMore = feed.text + (diag ? " " + funnelText(diag) : "");
    notice =
      `Scout-Feed ${req.market}: ${quelle}${alter}${abdeckung}.` +
      (req.view === "master"
        ? " Masterliste hier = Kandidaten, die in diesem Fenster in Räumen gesichtet wurden, nicht die vollständige Liste vom Haupt-PC."
        : "") +
      (hides.ready ? "" : " Persönliches Ausblenden noch nicht eingerichtet (Migration 0071 offen).") +
      " Kein Videobild: Profil öffnen, dann „In TikTok öffnen“.";
  } else if (req.view === "push") {
    summary = own.summary;
    const [y, m, d] = planWeek(now).split("-");
    notice =
      `ENTWURF, nur dieses Gerät (Browser-Speicher), kein Versand. Planwoche ab Mi ${d}.${m}.${y}. ` +
      `Empfänger: eigene Creator, die in den letzten ${OWN_HISTORY_DAYS} Tagen laut Backstage ${req.market} LIVE gelistet waren.`;
  } else {
    summary = own.summary;
    // ZOE 1.6.3: Vergleich gleicher Wochentage, staerkste Stunde, Luecke zur naechsten Stufe
    if (hist && summary.board) {
      const md = summary.board.month.metrics.find((m) => m.key === "monthDiamonds")?.value ?? null;
      summary = {
        ...summary,
        history: { ...buildHistory(hist, now), stage: buildStage(req.market, summary.board.month.valid ? utcMonth(now) : null, md) },
      };
    }
    notice =
      own.text +
      (req.view === "own"
        ? ` Weitere Creator = in den letzten ${OWN_HISTORY_DAYS} Tagen laut Backstage LIVE gelistet, keine vollständige Creator-Liste.`
        : "");
  }

  return {
    ok: true,
    data: {
      feedOK: feedState === "ok" && hides.ready,
      scoutInfo,
      total: page.total,
      items: page.items,
      // B3 (20.12.): ohne aktuelle Quelle keine 0, sondern "Stand unklar" (null)
      counts: (() => {
        const c = countsFor(all, req.market, own.liveCount);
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
      notice,
      ...(noticeMore ? { noticeMore } : {}),
      markings: att ? markingsFor(att, req.market) : [],
      // Glocke: nur bestaetigte, live empfangene Host-Geschenke in geprueft freien Raeumen ab Scharfschaltung
      // Scout 1.9: Alarm nur fuer frei gepruefte Raeume nach persoenlichem Ausblenden
      // (eligible), nur mit geladener Ausblendliste; armedAt bleibt als Doppelschutz
      alerts: board && hides.ready && feedState === "ok" && data.armedAt !== null
        ? supporterAlerts(data, eligible, req.market, now)
        : null,
      // Abgleich 1.7 (04): inaktive Erfassung klar ausweisen (Raumverbindung nicht "ok")
      supportState: !supportOk ? "missing" : board.roomWs === "ok" ? "ok" : "inactive",
      // ZOE 1.4: Zaehlerfolge nur fuer die Scouting-Ansichten (Admin-Diagnose)
      ...(diag
        ? {
            diagnose: diag,
            emptyText: scoutEmptyText(diag, { ok: feedState === "ok", label: sourceLabel(feedState, now) }, unchecked),
          }
        : {}),
    },
  };
}
