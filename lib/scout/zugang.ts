// Scout-Bereich (SCOUTRECHTE-0538, Vorgaben 3, 7, 9): Datenzugriff fuer Scouts AUSSCHLIESSLICH ueber
// die Funktionen aus Entwurf 0089 (scout_rooms, scout_checks, scout_profile_values, scout_decision_states,
// scout_feed_state, scout_my_decisions, scout_my_hides) und die Aktionen live_decide / live_hide_for_me /
// live_unhide_for_me. Kein Tabellenzugriff (.from), keine Service-Rolle, keine Admin-Daten.
// Die Auswahlregeln sind dieselben wie in der Admin-Ansicht (select + buildCandidates, gemeinsamer Code).
import { BOARD_CHECK_TTL_MS, BOARD_SEEN_TTL_MS, select, type CheckRecord, type RoomRecord } from "@/lib/live/selection";
import { sourceState, type HealthRow } from "@/lib/live/view";
import {
  buildCandidates,
  todayOnly,
  type CandCheck,
  type CandDecision,
  type CandRoom,
  type ZoeMarket,
  type ZoeMasterProfile,
  type ZoeProfile,
} from "@/lib/zoe-ui/model";

// Feed gilt fuer die Anzeige 11 Min. als aktuell (wie BOARD_FEED_TTL_MS der Admin-Ansicht)
const FEED_TTL_MS = 11 * 60_000;

/** Nur rpc: der Scout-Client kann (und soll) keine Tabellen lesen. */
export interface ScoutRpc {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
}

export type ScoutGrund = "kein_zugang" | "lesefehler";
// Feld ZoeProfile.bestaetigung legt 00 im gemeinsamen Typ an (prep/anzeige-0632); bis dahin hier erweitert
export type ScoutProfil = ZoeProfile & { bestaetigung?: "nicht_freigeschaltet" };
export type ScoutLage =
  | { ok: true; market: ZoeMarket; profiles: ScoutProfil[]; feed: ReturnType<typeof sourceState> }
  | { ok: false; market: ZoeMarket; reason: ScoutGrund };

const LESEN = ["scout_rooms", "scout_checks", "scout_profile_values", "scout_decision_states",
  "scout_feed_state", "scout_my_decisions", "scout_my_hides"] as const;

function istVerweigert(e: { code?: string; message?: string } | null): boolean {
  return !!e && (e.code === "42501" || /not_allowed|permission denied/i.test(e.message ?? ""));
}
const ms = (v: unknown): number | null => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const labelsOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Liest alles fuer einen Markt. Verweigert die Datenbank (Widerruf, Pause, fremder Markt), "kein_zugang". */
export async function loadScout(sb: ScoutRpc, market: ZoeMarket, now: number, viewer: string): Promise<ScoutLage> {
  const res = await Promise.all(LESEN.map((fn) => sb.rpc(fn, { p_market: market })));
  if (res.some((r) => istVerweigert(r.error))) return { ok: false, market, reason: "kein_zugang" };
  if (res.some((r) => r.error)) return { ok: false, market, reason: "lesefehler" };
  const [rooms, checks, profiles, states, feed, mine, hides] = res.map((r) => arr(r.data));

  // Raeume (die Datenbank liefert keine eigenen Creator und keine Umsatzwerte)
  const roomRecords: RoomRecord[] = [];
  const cand: CandRoom[] = [];
  for (const r of rooms) {
    const at = ms(r.status_at);
    const start = ms(r.started_at) ?? ms(r.first_seen_at);
    const id = typeof r.creator_id === "string" && r.creator_id ? r.creator_id : null;
    if (at === null || start === null || r.market !== market || typeof r.room_id !== "string") continue;
    const labels = labelsOf(r.labels);
    const status = r.status === "live" ? "live" : r.status === "ended" ? "ended" : "unknown";
    const viewers = typeof r.viewers_now === "number" && Number.isFinite(r.viewers_now) ? r.viewers_now : null;
    if (id) roomRecords.push({ id, market, room: r.room_id, live: status === "live" ? true : status === "ended" ? false : null,
      at, start, row: { labels, market, creator_id: id, in_master: r.in_master === true } } as RoomRecord);
    cand.push({
      id, market, room: r.room_id, handle: typeof r.handle === "string" ? r.handle : "", status, at, start,
      startKnown: typeof r.started_at === "string", inMaster: r.in_master === true,
      // STUDIO-0652: Backstage-Vorschlaege bleiben als Kandidat "in Pruefung" sichtbar (quelle backstage),
      // aber nie "geprueft frei" (freeIds unten) und nie bestaetigbar
      neu: r.in_master !== true && (labels.includes("neu") || labels.includes("backstage")),
      // ANZEIGE-0632: "neu" plus "backstage" gilt als "neu"
      backstage: r.in_master !== true && labels.includes("backstage") && !labels.includes("neu"),
      frSuche: market === "FR" && labels.includes("fr_suche"),
      isTeam: false, diamonds: null, viewersNow: viewers, viewersTotal: null, likes: null,
    });
  }
  const checkRecords: CheckRecord[] = [];
  const candChecks: CandCheck[] = [];
  for (const c of checks) {
    const at = ms(c.checked_at);
    if (at === null || typeof c.creator_id !== "string" || c.market !== market) continue;
    const eligible = c.result === "eligible" ? true : c.result === "not_eligible" ? false : null;
    const room = typeof c.room_id === "string" ? c.room_id : null;
    const invite = c.invite === "regular" || c.invite === "premium" ? c.invite : undefined;
    checkRecords.push({ id: c.creator_id, market, room, eligible, at, ...(invite ? { invite } : {}) });
    candChecks.push({ id: c.creator_id, market, room, eligible, at, ...(invite ? { invite, invitation: invite } : {}) });
  }
  // Entscheidungen: Stand ohne Besitzer, eigene Gruen mit Besitzer (fremdes Gruen = "vergeben")
  const meine = new Set(mine.filter((d) => d.state === "green").map((d) => String(d.creator_id)));
  const decisions: CandDecision[] = states
    .filter((d) => typeof d.creator_id === "string" && (d.state === "green" || d.state === "red" || d.state === "withdrawn"))
    .map((d) => ({ id: d.creator_id as string, handle: "", market, state: d.state as CandDecision["state"],
      version: typeof d.version === "number" ? d.version : 0, by: meine.has(d.creator_id as string) ? viewer : null }));
  const decided = new Set(decisions.filter((d) => d.state !== "withdrawn").map((d) => d.id));
  const hidden = new Set(hides.map((h) => String(h.creator_id)));
  const hiddenInfo = new Map(hides.map((h) => [String(h.creator_id), { handle: String(h.handle ?? ""), market }]));
  const profileMap = new Map<string, ZoeMasterProfile>();
  for (const p of profiles) {
    const stand = ms(p.quelle_stand);
    if (typeof p.creator_id !== "string" || stand === null) continue;
    profileMap.set(p.creator_id, {
      follower: typeof p.follower === "number" ? p.follower : null, seenCount: typeof p.seen_count === "number" ? p.seen_count : null,
      firstSeen: ms(p.first_seen), lastSeen: ms(p.last_seen),
      ranking: typeof p.ranking_position === "number" ? p.ranking_position : null,
      creatorType: p.creator_type === "Regular" || p.creator_type === "Premium" ? p.creator_type : null,
      quelle: p.quelle === "france_scout" ? "france_scout" : "master_scout", stand,
    });
  }
  // Feed-Zustand wie in der Admin-Ansicht; ohne aktuellen Feed keine Kandidaten (fail-closed)
  const health: HealthRow[] = feed.map((h) => ({ service: "scout_feed", market, state: String(h.state ?? "unknown"),
    lastSuccessAt: ms(h.last_success_at), lastErrorAt: ms(h.last_error_at), lastErrorKind: typeof h.last_error_kind === "string" ? h.last_error_kind : null,
    reportedAt: ms(h.reported_at) }));
  const feedState = sourceState(health, "scout_feed", market, now, FEED_TTL_MS);
  const shown = feedState === "ok"
    ? select({ market, rooms: todayOnly(roomRecords, now, (r) => r.at), checks: checkRecords,
        master: new Set(roomRecords.filter((r) => (r.row as { in_master?: boolean }).in_master).map((r) => r.id)),
        roster: new Map(), decided, blocked: new Set(), now, roomTTL: BOARD_SEEN_TTL_MS, checkTTL: BOARD_CHECK_TTL_MS })
    : null;
  const freeIds = { DE: new Set<string>(), FR: new Set<string>() } as Record<ZoeMarket, Set<string>>;
  // ANZEIGE-0632 Punkt 1: "geprueft frei" nur Masterliste oder Label "neu" (neu + backstage = neu);
  // reine Backstage-Vorschlaege werden geprueft, zaehlen aber nicht als frei
  for (const s of shown?.scout ?? []) {
    const row = (s.row ?? {}) as { in_master?: boolean; labels?: string[] };
    if (row.in_master === true || (row.labels ?? []).includes("neu")) freeIds[market].add(s.id);
  }
  const list = buildCandidates({
    now, rooms: cand, checks: candChecks, freeIds, decisions, watch: new Map(), own: [],
    ownStale: { DE: false, FR: false }, roomTTL: BOARD_SEEN_TTL_MS, checkTTL: BOARD_CHECK_TTL_MS,
    viewer, hidden, hiddenInfo, profiles: profileMap,
  }).filter((p) => p.market === market && !p.own)
    // ANZEIGE-0632 Punkt 2 (Feld mit 00 abgestimmt): frei, aber noch nicht bestaetigbar
    .map((p): ScoutProfil => p.eligible === "free" && !bestaetigbar(p) ? { ...p, bestaetigung: "nicht_freigeschaltet" } : p);
  return { ok: true, market, profiles: list, feed: feedState };
}

/** ANZEIGE-0632 Punkt 2: "neu" ausserhalb der Masterliste ist sichtbar, aber (noch) nicht bestaetigbar. */
export const BESTAETIGUNG_GESPERRT = "Bestätigung noch nicht freigeschaltet";
export function bestaetigbar(p: { neu?: boolean; quelle?: string }): boolean {
  return p.neu !== true && p.quelle === "master";
}

// ── Aktionen (nur ueber die Datenbankfunktionen, Markt wird dort erneut geprueft) ──────────
export type ScoutAktion = { ok: true; version?: number } | { ok: false; reason: string };

async function aktion(sb: ScoutRpc, fn: string, args: Record<string, unknown>): Promise<ScoutAktion> {
  const { data, error } = await sb.rpc(fn, args);
  if (istVerweigert(error)) return { ok: false, reason: "kein_zugang" };
  if (error) return { ok: false, reason: "fehler" };
  const r = (data ?? {}) as { ok?: boolean; reason?: string; version?: number };
  return r.ok === true ? { ok: true, ...(typeof r.version === "number" ? { version: r.version } : {}) } : { ok: false, reason: r.reason ?? "fehler" };
}

export const scoutBestaetigen = (sb: ScoutRpc, market: ZoeMarket, id: string, room: string, version: number) =>
  aktion(sb, "live_decide", { p_creator_id: id, p_market: market, p_room_id: room, p_action: "green", p_expected_version: version });
export const scoutZurueckgeben = (sb: ScoutRpc, market: ZoeMarket, id: string, version: number) =>
  aktion(sb, "live_decide", { p_creator_id: id, p_market: market, p_room_id: "", p_action: "undo", p_expected_version: version });
export const scoutAusblenden = (sb: ScoutRpc, market: ZoeMarket, id: string, handle: string) =>
  aktion(sb, "live_hide_for_me", { p_creator_id: id, p_market: market, p_handle: handle });
export const scoutEinblenden = (sb: ScoutRpc, id: string) => aktion(sb, "live_unhide_for_me", { p_creator_id: id });

/** Meldungen fuer die Oberflaeche (Gruende aus 0089/0071). */
export const SCOUT_MELDUNG: Record<string, string> = {
  kein_zugang: "Kein Scout-Zugang für diesen Markt (nicht freigegeben, widerrufen oder Portalpause).",
  limit_reached: "Höchstzahl gleichzeitiger Reservierungen erreicht. Bitte erst eine zurückgeben.",
  already_decided: "Bereits vergeben.",
  version_conflict: "Stand hat sich geändert. Bitte neu laden.",
  not_candidate: "Kein Scouting-Kandidat (nicht Masterliste oder neu, oder eigener Creator).",
  check_not_fresh: "Keine aktuelle Prüfung für diesen Raum. Bestätigen erst mit frischer Prüfung.",
  check_not_requested: "Für diesen Raum läuft noch keine Prüfung.",
  live_not_fresh: "LIVE nicht mehr frisch gesichtet.",
  not_owner: "Nur die reservierende Person kann zurückgeben.",
  undo_first: "Erst die eigene Reservierung zurückgeben.",
  fehler: "Aktion fehlgeschlagen.",
};
