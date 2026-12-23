// Server-only adapter. Neither the 6-hour feed nor individual Backstage snapshots
// are complete monthly records. Never infer official targets from those sources.
type Profile = import("./model").ZoeProfile;
type Data = import("../live/data").LiveData;
type Market = import("./model").ZoeMarket;

export interface OfficialCreator {
  source: "Backstage";
  market: Market;
  handle: string;
  month: string; // YYYY-MM, Berlin
  at: number;
  liveMinutes?: number | null;
  validDays?: number | null;
  league?: string | null;
  starCreator?: boolean | null;
  livePro?: boolean | null;
  graduations?: number | null;
  // ZOE 1.5 (03/09): Monatswerte aus creator_monthly_metrics / creator_revenue_metrics
  // (dieselbe Abfrage wie Planung, lib/planung/snapshot.ts readMonthlyMetrics)
  diamonds?: number | null;
  revenueUsd?: number | null;
}

interface Session {
  source: "Raum" | "Scout";
  at: number;
  start: number | null;
  state: "live" | "ended" | "unknown";
  minutesAtObservation: number | null;
  diamonds: number | null;
  partial: boolean;
  measured: number | null;
}

export interface CreatorDetail {
  days?: number | null;
  support?: import("../supporter/events").ZoeSupport;
  own?: boolean;
  official: Omit<Required<OfficialCreator>, "handle" | "market"> | null;
  history: Session[];
  ambiguous: boolean;
  connected: boolean;
}

const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
});
const normalize = (s: string) => s.trim().replace(/^@/, "").toLowerCase();
const count = (n: unknown) =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
const yesNo = (v: unknown) => typeof v === "boolean" ? v : null;
const stamp = (value: string | null) => value ? Date.parse(value) : NaN;

function confirmed(p: Profile, now: number, entry?: OfficialCreator): CreatorDetail["official"] {
  if (!entry || entry.source !== "Backstage" || p.market !== entry.market ||
      typeof entry.handle !== "string" || normalize(p.handle) !== normalize(entry.handle) ||
      !Number.isSafeInteger(entry.at) || entry.at <= 0 || entry.at > now) return null;
  const date = clock.format(entry.at);
  if (entry.month !== date.slice(0, 7) || clock.format(now).slice(0, 7) !== entry.month) return null;
  const valid = count(entry.validDays);
  return {
    source: "Backstage", at: entry.at, month: entry.month,
    liveMinutes: count(entry.liveMinutes),
    validDays: valid !== null && valid <= Number(date.slice(-2)) ? valid : null,
    league: typeof entry.league === "string" ? entry.league.trim().slice(0, 36) || null : null,
    starCreator: yesNo(entry.starCreator), livePro: yesNo(entry.livePro),
    graduations: count(entry.graduations),
    diamonds: count(entry.diamonds),
    // USD mit Nachkommastellen, nie negativ
    revenueUsd: typeof entry.revenueUsd === "number" && Number.isFinite(entry.revenueUsd) && entry.revenueUsd >= 0 ? entry.revenueUsd : null,
  };
}

type Rooms = Data["rooms"];
type Lookup = (market: Market, handle: string, id?: string) => Rooms;
const roomMatches = (r: Rooms[number], now: number) =>
  r.market === r.row.market && typeof r.row.is_team === "boolean" && r.room && r.row.room_id === r.room &&
  (r.row.source === "scout_feed" || r.row.source === "room_ws") &&
  Number.isSafeInteger(r.at) && r.at <= now && now - r.at <= 30 * 86400000;

// Use this only within one server response. Keep all rows for the identity
// checks below, including duplicate or conflicting observations. Neither a
// profile's ID check nor the returned detail object can be shared by handle.
export function prepareCreatorDetails(data: Data, now: number) {
  let index: Map<string, Rooms> | undefined;
  const lookup: Lookup = (market, handle, id) => {
    if (!index) {
      index = new Map<string, Rooms>();
      for (const r of data.rooms) {
        if (!roomMatches(r, now)) continue;
        const key = r.market + (r.row.is_team ? ":team:" + normalize(r.row.handle) : ":id:" + r.row.creator_id);
        const bucket = index.get(key);
        if (bucket) bucket.push(r);
        else index.set(key, [r]);
      }
    }
    return index.get(market + (id ? ":id:" + id : ":team:" + handle)) ?? [];
  };
  return (p: Profile, official?: OfficialCreator) => detail(p, data, now, lookup, official);
}

// A single lookup needs no additional index.
export function creatorDetail(
  p: Profile, data: Data, now: number, official?: OfficialCreator,
): CreatorDetail | undefined {
  return detail(p, data, now, (market, handle, id) => data.rooms.filter(r =>
    r.market === market && roomMatches(r, now) && (id ? r.row.creator_id === id : normalize(r.row.handle) === handle)), official);
}

function detail(
  p: Profile, data: Data, now: number, lookup: Lookup, official?: OfficialCreator,
): CreatorDetail | undefined {
  if ((!p.own && (!p.id || p.id.startsWith("bs:"))) || !Number.isSafeInteger(now) || now <= 0) return undefined;
  const handle = normalize(p.handle);
  if (!handle) return undefined;
  const result: CreatorDetail = {
    own: p.own,
    official: p.own ? confirmed(p, now, official) : null,
    connected: data.connected && !data.problem,
    history: [], ambiguous: false,
  };
  if (!result.connected) return result;
  const relevant = lookup(p.market, handle, p.own ? undefined : p.id).filter(r => r.row.is_team === p.own &&
    (p.own || r.row.creator_id === p.id));
  // A reused handle must never join two different creators' histories.
  const ids = new Set(relevant.map(r => r.row.creator_id).filter(Boolean));
  if (ids.size > 1 || (ids.size === 1 && !p.id.startsWith("bs:") && !ids.has(p.id))) {
    result.ambiguous = true;
    return result;
  }
  const byRoom = new Map<string, { at: number; session: Session | null }>();
  for (const r of relevant) {
    const row = r.row;
    const prev = byRoom.get(r.room);
    if (prev && prev.at > r.at) continue;
    const t = stamp(row.started_at);
    const start = t > 0 && t <= r.at ? t : null;
    const m = stamp(row.measured_at);
    const measured = m > 0 && m <= now && (start === null || m >= start) ? m : null;
    const since = stamp(row.observed_since);
    const state = row.status === "live" || row.status === "ended" ? row.status : "unknown";
    const session: Session = {
      source: row.source === "room_ws" ? "Raum" : "Scout",
      at: r.at, start, state,
      // status_at for an ended room is only the observation of the end.
      minutesAtObservation: state === "live" && start !== null ? Math.floor((r.at - start) / 60000) : null,
      diamonds: measured !== null ? count(r.diamonds) : null,
      partial: start === null || !Number.isFinite(since) || since > start,
      measured,
    };
    if (prev && prev.at === r.at && JSON.stringify(prev.session) !== JSON.stringify(session)) {
      byRoom.set(r.room, { at: r.at, session: null });
    } else {
      byRoom.set(r.room, { at: r.at, session });
    }
  }
  for (const {session} of byRoom.values()) {
    if (session) result.history.push(session);
    else result.ambiguous = true;
  }
  result.history.sort((a,b) => b.at - a.at);
  return result;
}
