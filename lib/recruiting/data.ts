// Recruiting-Zentrale · Datenzugriff (nur Server).
//
// Liest mit der Sitzung des freigegebenen Admins (RLS: portal_is_allowed_admin,
// Migrationen 0068 und 0069). Fehlende Tabellen = Migration noch nicht
// eingespielt -> "Noch nicht verbunden", nie eine erfundene Null.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingRelation, loadLiveData, selectInput, type LiveData } from "@/lib/live/data";
import { CHECK_TTL_MS, MARKETS, select, type Market } from "@/lib/live/selection";
import { sourceState, type SourceState } from "@/lib/live/view";
import { buildSessions, windowStats, latestHandle, latestValue, DAY_MS, type RoomInput, type Session, type WindowStats } from "./activity";
import { buildHints, checkSummary, type CheckInput, type CheckSummary, type EventInput, type HintRow, type WatchRef } from "./hints";
import { isRecruitStatus, RECRUIT_STATUSES, type RecruitStatus } from "./status";

const ms = (v: string | null | undefined): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const iso = (t: number) => new Date(t).toISOString();

export type Section<T> = { state: "ok"; data: T } | { state: "not_connected" } | { state: "error" };

function section<T>(err: { code?: string; message?: string } | null, build: () => T): Section<T> {
  if (err) return isMissingRelation(err) ? { state: "not_connected" } : { state: "error" };
  return { state: "ok", data: build() };
}

// ── Watchlist und Akten ────────────────────────────────────────────────────

export interface WatchEntry {
  id: number;
  supporterId: string;
  label: string | null;
  source: string;
  active: boolean;
  activatedAt: number | null;
  deactivatedAt: number | null;
  version: number;
}

export interface ProfileEntry {
  creatorId: string;
  status: RecruitStatus;
  note: string | null;
  handleHint: string | null;
  version: number;
  updatedAt: number | null;
}

interface WatchRowDb {
  id: number;
  supporter_id: string;
  label: string | null;
  source: string;
  active: boolean;
  activated_at: string;
  deactivated_at: string | null;
  version: number;
}

interface ProfileRowDb {
  creator_id: string;
  status: string;
  note: string | null;
  handle_hint: string | null;
  version: number;
  updated_at: string;
}

const toWatch = (w: WatchRowDb): WatchEntry => ({
  id: Number(w.id),
  supporterId: w.supporter_id,
  label: w.label,
  source: w.source,
  active: w.active,
  activatedAt: ms(w.activated_at),
  deactivatedAt: ms(w.deactivated_at),
  version: w.version,
});

const toProfile = (p: ProfileRowDb): ProfileEntry | null =>
  isRecruitStatus(p.status)
    ? {
        creatorId: p.creator_id,
        status: p.status,
        note: p.note,
        handleHint: p.handle_hint,
        version: p.version,
        updatedAt: ms(p.updated_at),
      }
    : null;

// ── Zentrale ───────────────────────────────────────────────────────────────

export interface AlertEntry {
  id: number;
  market: Market;
  creatorId: string;
  handle: string;
  roomId: string;
  createdAt: number | null;
  checkedAt: number | null;
  seen: boolean;
}

export interface OpenCheck {
  market: Market;
  creatorId: string;
  handle: string;
  roomId: string;
  kind: "pending" | "unclear"; // pending = Pruefung offen/alt/unklar; unclear = LIVE-Status unklar
  check: CheckSummary;
}

export interface CentralView {
  generatedAt: number;
  live: {
    connected: boolean; // 0068 lesbar
    feed: Record<Market, SourceState>;
    lastFeedSuccessAt: number | null;
    alertsArmed: boolean;
  };
  alerts: Section<AlertEntry[]>; // ungesehene zuerst, dann zuletzt gesehene (24 Std.)
  alertsUnseen: number | null; // exakter Zaehler aus demselben Abruf wie die ungesehenen Alarme
  openChecks: Section<OpenCheck[]>;
  profiles: Section<{ list: ProfileEntry[]; counts: Record<RecruitStatus, number | null>; total: number | null }>;
  watchlist: Section<{ list: WatchEntry[]; total: number | null }>; // total = exakte Anzahl, list ggf. gekuerzt
}

// Eine begrenzte Liste liefert nur eine Untergrenze, keinen Ersatz fuer den exakten Zaehler.
function exactCount(count: number | null, listed: number): number | null {
  return count !== null && Number.isSafeInteger(count) && count >= listed ? count : null;
}

// Die Watchlist ist eine kleine, von Hand gepflegte Liste. Mehr Eintraege
// werden gezaehlt und als "nicht angezeigt" gemeldet, nie still verschluckt.
export const WATCH_LIMIT = 1000;

// Bei einem abgebrochenen Einzelabruf bleiben die anderen Abschnitte lesbar.
async function readSection<T>(query: PromiseLike<T>) {
  try {
    return await query;
  } catch {
    return { data: null, count: null, error: { message: "read_failed" } };
  }
}

export async function loadCentral(sb: SupabaseClient, now: number, status: RecruitStatus | null): Promise<CentralView> {
  // Ereignisse und der fruehere Alarmzaehler sind keine Voraussetzung fuer die Zentrale.
  const live: LiveData | null = await loadLiveData(sb, now, undefined, "recruiting-display").catch(() => null);
  const profileQuery = sb
    .from("recruit_profiles")
    .select("creator_id,status,note,handle_hint,version,updated_at")
    .order("updated_at", { ascending: false })
    .limit(300);
  const alertCols = "id,market,creator_id,handle,room_id,created_at,checked_at,seen_at";
  const [unseenAlerts, seenAlerts, rawChecks, profiles, counts, watch] = await Promise.all([
    readSection(sb
      .from("live_alerts")
      .select(alertCols, { count: "exact" })
      .is("seen_at", null)
      .gte("created_at", iso(now - 24 * 3600_000))
      .order("created_at", { ascending: false })
      .limit(200)),
    readSection(sb
      .from("live_alerts")
      .select(alertCols)
      .not("seen_at", "is", null)
      .gte("created_at", iso(now - 24 * 3600_000))
      .order("created_at", { ascending: false })
      .limit(20)),
    readSection(sb
      .from("live_eligibility_checks")
      .select("market,creator_id,room_id,result,checked_at")
      .gte("checked_at", iso(now - 2 * 3600_000))
      .order("checked_at", { ascending: false })
      .limit(3000)),
    readSection(status ? profileQuery.eq("status", status) : profileQuery),
    // exakte Zaehler je Status (count, nicht aus einer begrenzten Zeilenliste)
    Promise.all(
      RECRUIT_STATUSES.map((s) => readSection(sb.from("recruit_profiles").select("creator_id", { count: "exact", head: true }).eq("status", s))),
    ),
    readSection(sb
      .from("recruit_watchlist")
      .select("id,supporter_id,label,source,active,activated_at,deactivated_at,version", { count: "exact" })
      .order("active", { ascending: false })
      .order("activated_at", { ascending: false })
      .limit(WATCH_LIMIT)),
  ]);

  // offene Pruefungen aus derselben Auswahl-Logik wie das LIVE-Raster
  // Lesefehler (0068 vorhanden, Abruf gescheitert) ist nie "nichts offen"
  const liveReadFailed = !live || live.problem === "read_failed";
  const openChecks: OpenCheck[] = [];
  if (live?.connected && !liveReadFailed && !rawChecks.error) {
    const checksByCreator = new Map<string, CheckInput[]>();
    for (const c of (rawChecks.data ?? []) as { market: string; creator_id: string; room_id: string | null; result: string; checked_at: string }[]) {
      const at = ms(c.checked_at);
      if (at === null) continue;
      const list = checksByCreator.get(c.creator_id) ?? [];
      list.push({ market: c.market, roomId: c.room_id, result: c.result, at });
      checksByCreator.set(c.creator_id, list);
    }
    for (const m of MARKETS) {
      const res = select(selectInput(live, m, now));
      for (const [kind, rooms] of [["pending", res.pending], ["unclear", res.unclear]] as const) {
        for (const r of rooms) {
          if (!r.row.creator_id) continue;
          openChecks.push({
            market: m,
            creatorId: r.row.creator_id,
            handle: r.row.handle,
            roomId: r.room,
            kind,
            check: checkSummary(checksByCreator.get(r.row.creator_id) ?? [], m, r.room, now, CHECK_TTL_MS),
          });
        }
      }
    }
  }

  const health = live?.health ?? [];
  const feedRows = health.filter((h) => h.service === "scout_feed");
  const lastFeed = Math.max(...feedRows.map((h) => h.lastSuccessAt ?? -Infinity));
  // Beim Wechsel zu "gesehen" kann derselbe Alarm in beiden parallelen Abrufen stehen.
  // Der erste Abruf ist massgeblich fuer die Liste und ihren exakten Zaehler.
  const unseenIds = new Set((unseenAlerts.data ?? []).map((a) => a.id));
  const onlySeen = (seenAlerts.data ?? []).filter((a) => !unseenIds.has(a.id));

  return {
    generatedAt: now,
    live: {
      connected: live?.connected ?? false,
      feed: { DE: sourceState(health, "scout_feed", "DE", now), FR: sourceState(health, "scout_feed", "FR", now) },
      lastFeedSuccessAt: Number.isFinite(lastFeed) ? lastFeed : null,
      alertsArmed: live?.armedAt != null,
    },
    alertsUnseen: unseenAlerts.error ? null : exactCount(unseenAlerts.count, unseenAlerts.data?.length ?? 0),
    alerts: live && !live.connected
      ? { state: "not_connected" }
      : liveReadFailed || live?.readGaps?.settings
        ? { state: "error" }
        : section(unseenAlerts.error ?? seenAlerts.error, () =>
          ([...(unseenAlerts.data ?? []), ...onlySeen] as {
            id: number;
            market: Market;
            creator_id: string;
            handle: string;
            room_id: string;
            created_at: string;
            checked_at: string | null;
            seen_at: string | null;
          }[]).map((a) => ({
            id: Number(a.id),
            market: a.market,
            creatorId: a.creator_id,
            handle: a.handle,
            roomId: a.room_id,
            createdAt: ms(a.created_at),
            checkedAt: ms(a.checked_at),
            seen: a.seen_at !== null,
          })),
        ),
    openChecks: live && !live.connected
      ? { state: "not_connected" }
      : liveReadFailed
        ? { state: "error" }
        : section(rawChecks.error, () => openChecks),
    profiles: section(profiles.error, () => {
      const list = ((profiles.data ?? []) as ProfileRowDb[]).map(toProfile).filter((p): p is ProfileEntry => p !== null);
      const byStatus = {} as Record<RecruitStatus, number | null>;
      let total: number | null = 0;
      for (const [i, s] of RECRUIT_STATUSES.entries()) {
        const n = counts[i].error ? null : exactCount(counts[i].count, list.filter((p) => p.status === s).length);
        byStatus[s] = n;
        total = total === null || n === null ? null : total + n;
      }
      return { list, counts: byStatus, total };
    }),
    watchlist: section(watch.error, () => {
      const list = ((watch.data ?? []) as WatchRowDb[]).map(toWatch);
      return { list, total: exactCount(watch.count, list.length) };
    }),
  };
}

// ── Profil ─────────────────────────────────────────────────────────────────

interface RoomRowDb {
  market: string;
  room_id: string;
  handle: string;
  handle_seen_at: string;
  started_at: string | null;
  first_seen_at: string;
  status: "live" | "ended" | "unknown" | "error";
  status_at: string;
  is_team: boolean;
  in_master: boolean;
  likes_total: number | null;
  diamonds_session: number | null;
  viewers_total: number | null;
  follower_count: number | null;
  observed_since: string | null;
  measured_at: string | null;
  source: string;
}

export interface ProfileLogEntry {
  version: number;
  statusBefore: string | null;
  statusAfter: string;
  noteBefore: string | null;
  noteAfter: string | null;
  changedBy: string | null;
  changedAt: number | null;
}

export interface CreatorProfileView {
  generatedAt: number;
  creatorId: string;
  live: Section<{
    handle: { handle: string; at: number } | null;
    followers: { value: number | null; at: number | null };
    sessions: Session[];
    lastSession: Session | null;
    w7: WindowStats;
    w30: WindowStats;
    coverageStart: number | null;
    dataAt: number | null; // neuester Zeitstempel der Raumdaten dieses Creators
    lastFeedSuccessAt: number | null;
    isTeam: boolean;
    inMaster: boolean;
    checks: Record<Market, CheckSummary & { current: boolean }>; // current = es laeuft eine Sitzung
    alerts: { market: Market; roomId: string; createdAt: number | null; checkedAt: number | null }[];
    decision: { state: string; version: number; decidedAt: number | null } | null;
  }>;
  hints: Section<HintRow[]>;
  akte: Section<{ profile: ProfileEntry | null; log: ProfileLogEntry[] }>;
}

const ROOM_COLS =
  "market,room_id,handle,handle_seen_at,started_at,first_seen_at,status,status_at,is_team,in_master," +
  "likes_total,diamonds_session,viewers_total,follower_count,observed_since,measured_at,source";

export async function loadCreatorProfile(sb: SupabaseClient, creatorId: string, now: number): Promise<CreatorProfileView> {
  const [rooms, first, checks, alerts, decision, akte, log, watch, health] = await Promise.all([
    sb.from("live_rooms").select(ROOM_COLS).eq("creator_id", creatorId).order("first_seen_at", { ascending: false }).limit(500),
    sb.from("live_rooms").select("first_seen_at").order("first_seen_at", { ascending: true }).limit(1),
    sb
      .from("live_eligibility_checks")
      .select("market,room_id,result,checked_at")
      .eq("creator_id", creatorId)
      .order("checked_at", { ascending: false })
      .limit(100),
    sb
      .from("live_alerts")
      .select("market,room_id,created_at,checked_at")
      .eq("creator_id", creatorId)
      .order("created_at", { ascending: false })
      .limit(50),
    sb.from("live_decisions").select("state,version,decided_at").eq("creator_id", creatorId).maybeSingle(),
    sb.from("recruit_profiles").select("creator_id,status,note,handle_hint,version,updated_at").eq("creator_id", creatorId).maybeSingle(),
    sb
      .from("recruit_profile_log")
      .select("version,status_before,status_after,note_before,note_after,changed_by,changed_at")
      .eq("creator_id", creatorId)
      .order("version", { ascending: false })
      .limit(50),
    sb.from("recruit_watchlist").select("id,label,activated_at,active").limit(1000),
    sb.from("live_source_health").select("service,market,last_success_at").eq("service", "scout_feed"),
  ]);

  const roomRows = ((rooms.data ?? []) as unknown as RoomRowDb[]).filter((r) => ms(r.first_seen_at) !== null && ms(r.status_at) !== null);
  const inputs: RoomInput[] = roomRows.map((r) => ({
    market: r.market,
    roomId: r.room_id,
    startedAt: ms(r.started_at),
    firstSeenAt: ms(r.first_seen_at) as number,
    status: r.status,
    statusAt: ms(r.status_at) as number,
    measuredAt: ms(r.measured_at),
    observedSince: ms(r.observed_since),
    likes: num(r.likes_total),
    // 7.1.9: bei room_ws hochgerechnet (Geschenke × Katalogpreis) -> unbekannt, nie 0
    diamonds: r.source === "room_ws" ? null : num(r.diamonds_session),
    viewersTotal: num(r.viewers_total),
    followerCount: num(r.follower_count),
    handle: r.handle,
    handleSeenAt: ms(r.handle_seen_at) ?? 0,
  }));

  // Sichtungen (Messzeilen) getrennt zaehlen, nie als Sitzungen
  const recentRooms = [...new Set(roomRows.filter((r) => (ms(r.first_seen_at) ?? 0) >= now - 31 * DAY_MS).map((r) => r.room_id))].slice(0, 200);
  const [m7, m30, events] = recentRooms.length
    ? await Promise.all([
        sb.from("live_room_metrics").select("id", { count: "exact", head: true }).in("room_id", recentRooms).gte("measured_at", iso(now - 7 * DAY_MS)),
        sb.from("live_room_metrics").select("id", { count: "exact", head: true }).in("room_id", recentRooms).gte("measured_at", iso(now - 30 * DAY_MS)),
        sb
          .from("live_room_events")
          .select("market,room_id,event_id,kind,occurred_at,recipient_role,gift_name,gift_count,final,realtime,supporter_ref")
          .in("room_id", recentRooms)
          .eq("supporter_marked", true)
          .order("occurred_at", { ascending: false })
          .limit(300),
      ])
    : [null, null, null];

  const liveErr = rooms.error ?? first.error ?? checks.error ?? alerts.error ?? decision.error;
  const coverageStart = ms((first.data as { first_seen_at: string }[] | null)?.[0]?.first_seen_at ?? null);
  const sessions = buildSessions(inputs, now);
  const feed = ((health.data ?? []) as { last_success_at: string | null }[]).map((h) => ms(h.last_success_at) ?? -Infinity);
  const lastFeed = feed.length ? Math.max(...feed) : -Infinity;

  const checkInputs: CheckInput[] = ((checks.data ?? []) as { market: string; room_id: string | null; result: string; checked_at: string }[])
    .map((c) => ({ market: c.market, roomId: c.room_id, result: c.result, at: ms(c.checked_at) ?? NaN }))
    .filter((c) => Number.isFinite(c.at));

  const live = section(liveErr, () => {
    const dataAt = inputs.reduce<number | null>((x, r) => Math.max(x ?? -Infinity, r.statusAt, r.measuredAt ?? -Infinity), null);
    const d = decision.data as { state: string; version: number; decided_at: string } | null;
    return {
      handle: latestHandle(inputs),
      followers: latestValue(inputs, (r) => r.followerCount),
      sessions,
      lastSession: sessions[0] ?? null,
      // fehlgeschlagene Zaehlung = null ("–"), nie eine erfundene 0
      w7: windowStats(sessions, now, 7, coverageStart, m7 ? (m7.error ? null : m7.count ?? null) : 0),
      w30: windowStats(sessions, now, 30, coverageStart, m30 ? (m30.error ? null : m30.count ?? null) : 0),
      coverageStart,
      dataAt: dataAt !== null && Number.isFinite(dataAt) ? dataAt : null,
      lastFeedSuccessAt: Number.isFinite(lastFeed) ? lastFeed : null,
      isTeam: roomRows.some((r) => r.is_team),
      inMaster: roomRows.some((r) => r.in_master),
      checks: Object.fromEntries(
        MARKETS.map((m) => {
          // ohne laufende Sitzung ist jede Pruefung nur historisch
          const room = sessions.find((s) => s.state === "live" && s.markets.includes(m))?.roomId ?? null;
          return [m, { ...checkSummary(checkInputs, m, room, now, CHECK_TTL_MS), current: room !== null }];
        }),
      ) as Record<Market, CheckSummary & { current: boolean }>,
      alerts: ((alerts.data ?? []) as { market: Market; room_id: string; created_at: string; checked_at: string | null }[]).map((a) => ({
        market: a.market,
        roomId: a.room_id,
        createdAt: ms(a.created_at),
        checkedAt: ms(a.checked_at),
      })),
      decision: d ? { state: d.state, version: d.version, decidedAt: ms(d.decided_at) } : null,
    };
  });

  // Hinweise: nur Ereignisse in Raeumen dieses Creators (Markt + Raum)
  const roomKeys = new Set(roomRows.map((r) => `${r.market}:${r.room_id}`));
  // Watchlist nicht lesbar -> null: Aktivierung gilt als unbekannt, nie als "nach Aktivierung"
  let watchMap: Map<number, WatchRef> | null = null;
  if (!watch.error) {
    watchMap = new Map();
    for (const w of (watch.data ?? []) as { id: number; label: string | null; activated_at: string; active: boolean }[]) {
      const at = ms(w.activated_at);
      if (at === null) continue;
      watchMap.set(Number(w.id), { id: Number(w.id), label: w.label, activatedAt: at, active: w.active });
    }
  }
  const evErr = events?.error ?? null;
  const hints: Section<HintRow[]> = rooms.error
    ? section(rooms.error, () => [])
    : section(evErr, () => {
        const list: EventInput[] = ((events?.data ?? []) as {
          market: string;
          room_id: string;
          event_id: string;
          kind: string;
          occurred_at: string;
          recipient_role: string;
          gift_name: string | null;
          gift_count: number | null;
          final: boolean;
          realtime: boolean;
          supporter_ref: string | null;
        }[])
          .filter((e) => roomKeys.has(`${e.market}:${e.room_id}`))
          .map((e) => ({
            eventId: e.event_id,
            market: e.market,
            roomId: e.room_id,
            kind: e.kind,
            at: ms(e.occurred_at) ?? NaN,
            recipientRole: e.recipient_role,
            giftName: e.gift_name,
            giftCount: e.gift_count,
            final: e.final,
            realtime: e.realtime,
            supporterRef: e.supporter_ref,
          }));
        return buildHints(list, watchMap, now);
      });

  const akteSection = section(akte.error ?? log.error, () => ({
    profile: akte.data ? toProfile(akte.data as ProfileRowDb) : null,
    log: ((log.data ?? []) as {
      version: number;
      status_before: string | null;
      status_after: string;
      note_before: string | null;
      note_after: string | null;
      changed_by: string | null;
      changed_at: string;
    }[]).map((l) => ({
      version: l.version,
      statusBefore: l.status_before,
      statusAfter: l.status_after,
      noteBefore: l.note_before,
      noteAfter: l.note_after,
      changedBy: l.changed_by,
      changedAt: ms(l.changed_at),
    })),
  }));

  return { generatedAt: now, creatorId, live, hints, akte: akteSection };
}
