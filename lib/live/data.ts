// LIVE-Raster · Datenzugriff (nur Server).
//
// Liest die Tabellen aus Migration 0068 und baut daraus die Eingaben fuer
// lib/live/selection.ts sowie das Anzeigemodell fuer die Seite
// /portal/admin/scouting/live. Die Seite liest mit der Sitzung des Admins
// (RLS: nur portal_is_allowed_admin), der Sync-Dienst mit service_role.

import { hoechstens, nachSchluessel, readKeyset, readKeysetStabil, sortiere } from "./paged";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BOARD_ROOM_TTL_MS,
  BOARD_SEEN_TTL_MS,
  BOARD_CHECK_TTL_MS,
  BOARD_FEED_TTL_MS,
  CHECK_TTL_MS,
  MARKETS,
  inviteAusReason,
  select,
  signals,
  type CheckRecord,
  type DecisionState,
  type LiveEvent,
  type Market,
  type RoomRecord,
  type SelectInput,
} from "./selection";
import { captureState, normalizeLiveHandle, sourceLabel, sourceState, teamFreshness, TEAM_LIVE_STALE_MS, TEAM_STALE_MS, tiktokLiveUrl, type HealthRow, type SourceState } from "./view";
import { scoutEmptyText, todayOnly } from "@/lib/zoe-ui/model";

// ── Rohzeilen ──────────────────────────────────────────────────────────────

export interface RoomRow {
  market: Market;
  room_id: string;
  handle: string;
  creator_id: string | null; // sec_uid = einzige stabile Identitaet; null = Identitaet offen
  started_at: string | null;
  first_seen_at: string;
  status: "live" | "ended" | "unknown" | "error";
  status_at: string;
  in_master: boolean;
  is_team: boolean;
  viewers_now: number | null;
  viewers_total: number | null;
  likes_total: number | null;
  diamonds_session: number | null;
  gifters_count: number | null;
  followers_new: number | null;
  comments_count: number | null;
  follower_count: number | null;
  guest_count: number | null;
  observed_since: string | null;
  measured_at: string | null;
  source: string;
  labels: string[] | null;
  check_requested_at: string | null;
}

// A1-Folge: Leistungsgrenzen der stabilen Abrufe (vorher unbegrenzt). Darueber "kein Stand" statt
// stillem Kuerzen. Produktion 25.12.: 3.395 Raeume in 6 h, 255 Pruefungen DE in 2 h, 0 Entscheidungen.
export const LIVE_ROOM_MAX = 20_000;
export const LIVE_CHECK_MAX = 20_000;
export const LIVE_DECISION_MAX = 20_000;

export const ROOM_COLUMNS =
  "market,room_id,handle,creator_id,started_at,first_seen_at,status,status_at," +
  "in_master,is_team,viewers_now,viewers_total,likes_total,diamonds_session,gifters_count," +
  "followers_new,comments_count,follower_count,guest_count,observed_since,measured_at,source," +
  "labels,check_requested_at";

/** Hoechstens so viele Raum-IDs je in()-Filter fuer live_rooms (roomsFor in lib/zoe-ui/history.ts). */
export const ROOM_GROUP = 32;
/** KARTENHISTORIE (Pruefer B P2-1): Raum-IDs je in()-Filter fuer live_room_events. 128 IDs zu 19 Stellen
 * ergeben etwa 2,8 KB Filtertext, sicher unter ueblichen URL-Grenzen (8 KB). */
export const EVENT_ROOM_GROUP = 128;
/** Gleichzeitige Lesegruppen (begrenzt, Pruefer B P2-2). */
export const EVENT_READ_PARALLEL = 4;

/** Grenzen fuer readMarkedEvents (Codex P2, Buero KARTENGRENZE-0451):
 * maxTotal: hoechstens so viele Ereignisse insgesamt (Summe aller Gruppen, A1-Folge: gezaehlt nach dem
 *           Keyset-Lesen je Gruppe); darueber "history_too_large". Bei paralleler Lesung koennen vor dem
 *           Abbruch mehr Zeilen geladen sein (z. B. 4 Gruppen zu je 1.000); das Ergebnis wird dann ganz verworfen.
 *           Ohne maxTotal gilt EVENT_UNBOUNDED_MAX je Gruppe, darueber "incomplete_read".
 * maxReads: hoechstens so viele Leseseiten insgesamt (kurze PostgREST-Seiten); darueber "history_read_limit". */
/** Obergrenze je Gruppe ohne maxTotal (Pruefer P2-2): nie stillschweigend mehr Zeilen. */
export const EVENT_UNBOUNDED_MAX = 1_000_000;

export type EventBounds = { maxTotal?: number; maxReads?: number; watchParallel?: number };

export async function readMarkedEvents(sb: SupabaseClient, since: string, until: string, market?: Market,
  onWatchFail: "error" | "empty" = "error", end: "inclusive" | "exclusive" = "inclusive", onlyRooms?: string[],
  bounds?: EventBounds) {
  let reads = 0, total = 0;
  let limit: "history_too_large" | "history_read_limit" | null = null;
  // A1-Folge: Keyset nach id (Ereignisse werden nur angehaengt), Reihenfolge danach wie bisher
  const readGroup = async (rooms?: string[]) => {
    const r0 = await readKeyset(async (after, size) => {
      if (bounds?.maxReads != null && ++reads > bounds.maxReads) { limit = "history_read_limit"; throw new Error(limit); }
      const query = sb.from("live_room_events")
        .select("id,market,room_id,event_id,kind,occurred_at,recipient_role,gift_name,gift_count,diamonds,final,realtime,supporter_ref")
        .eq("supporter_marked", true).gte("occurred_at", since);
      if (end === "exclusive") query.lt("occurred_at", until);
      else query.lte("occurred_at", until);
      if (market) query.eq("market", market);
      if (rooms) query.in("room_id", rooms);
      return nachSchluessel(query, "id", after, size);
    }, "id", { max: bounds?.maxTotal != null ? bounds.maxTotal - total : EVENT_UNBOUNDED_MAX });
    const r = bounds?.maxTotal != null ? r0 : hoechstens(r0, EVENT_UNBOUNDED_MAX);
    if (!r.data) return r;
    total += r.data.length;
    if (bounds?.maxTotal != null && total > bounds.maxTotal) { limit = "history_too_large"; return { data: null, error: { code: limit } }; }
    return { data: sortiere(r.data as Record<string, unknown>[], [{ col: "occurred_at", desc: true }, { col: "market" }, { col: "event_id" }]), error: null };
  };
  // KARTENHISTORIE (00): Raumfilter in Gruppen zu ROOM_GROUP (wie roomsFor), nacheinander;
  // eine fehlgeschlagene Gruppe macht das ganze Ergebnis ungueltig (keine Teilmenge)
  let read: Awaited<ReturnType<typeof readGroup>>;
  if (onlyRooms) {
    const parts: string[][] = [];
    for (let i = 0; i < onlyRooms.length; i += EVENT_ROOM_GROUP) parts.push(onlyRooms.slice(i, i + EVENT_ROOM_GROUP));
    const results: Awaited<ReturnType<typeof readGroup>>[] = new Array(parts.length);
    let next = 0;
    // begrenzt parallel (EVENT_READ_PARALLEL); jede Gruppe vollstaendig oder das ganze Ergebnis ungueltig
    await Promise.all(Array.from({ length: Math.min(EVENT_READ_PARALLEL, parts.length) }, async () => {
      while (next < parts.length && !limit) {
        const k = next++;
        results[k] = await readGroup(parts[k]);
        if (results[k].error || !Array.isArray(results[k].data)) break;
      }
    }));
    const bad = results.find((r) => !r || r.error || !Array.isArray(r.data));
    read = bad ?? { data: results.flatMap((r) => r.data as unknown[]), error: null };
  } else read = await readGroup();
  if (limit) return { data: null, error: { code: limit } };
  if (bounds?.maxTotal != null && Array.isArray(read.data) && read.data.length > bounds.maxTotal) {
    return { data: null, error: { code: "history_too_large" } };       // Pruefer B P3-1: auch nach dem Lesen
  }
  if (read.error || !Array.isArray(read.data)) return read;
  // Hotfix 7.1.11 (Pruefer B): eine Markierung gilt nur, solange der Watchlist-Eintrag AKTIV ist,
  // und nur fuer Ereignisse ab activated_at (Migration 0069). Deaktivierte oder unbekannte
  // Eintraege zaehlen nicht mehr, auch nicht rueckwirkend im 6-Std.- oder 30-Tage-Fenster.
  const active = await activeWatch(sb, (read.data as EventRow[]).map((e) => e.supporter_ref), bounds?.watchParallel ?? 1);
  if (active === null) {
    // Ohne lesbare Watchlist keine Markierung: Anzeige meldet "nicht lesbar", der Sync arbeitet
    // ohne Markierungen weiter (keine Alarme), statt ganz zu stoppen.
    return onWatchFail === "empty" ? { data: [], error: null } : { data: null, error: { code: "watchlist_read_failed" } };
  }
  return { ...read, data: (read.data as EventRow[]).filter((e) => {
    const from = active.get(e.supporter_ref ?? "");
    const at = Date.parse(e.occurred_at);
    return from !== undefined && Number.isFinite(at) && at >= from;
  }) };
}

// Eine fehlende ID ist erlaubt, eine abgeschnittene Antwort auf die Gruppe nicht.
// Keine Zusatzabfragen: das Lesebudget der Karten bleibt unveraendert.
export function completeWatchBatch(ids: readonly string[], data: unknown, count: number | null): boolean {
  if (!Array.isArray(data) || count !== data.length) return false;
  const remaining = new Set(ids);
  return data.every(row => row != null && remaining.delete(String(row.id)));
}

/** Aktive Watchlist-Eintraege (Schluessel "wl:<id>") mit activated_at in ms; null bei Lesefehler. */
export async function activeWatch(sb: SupabaseClient, refs: readonly (string | null)[], parallel = 1): Promise<Map<string, number> | null> {
  const ids = [...new Set(refs.flatMap((r) => (r && /^wl:[1-9]\d{0,14}$/.test(r) ? [r.slice(3)] : [])))];
  const out = new Map<string, number>();
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  // KARTENHISTORIE (Pruefer B P3-2): Stuecke optional begrenzt parallel (Standard 1 = wie bisher nacheinander)
  let next = 0, failed = false;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(parallel, chunks.length)) }, async () => {
    while (!failed && next < chunks.length) {
      const part = chunks[next++];
      // Codex-P2 (7.1.11): auch eine abgelehnte Abfrage (Exception) gilt als "nicht lesbar"
      let res: { data: unknown; error: unknown; count: number | null };
      try {
        res = await sb.from("recruit_watchlist").select("id,active,activated_at", { count: "exact" }).in("id", part);
      } catch {
        failed = true;
        return;
      }
      const { data, error } = res;
      if (error || !completeWatchBatch(part, data, res.count)) { failed = true; return; }
      for (const w of data as { id: number | string; active: boolean; activated_at: string | null }[]) {
        const at = w.activated_at ? Date.parse(w.activated_at) : NaN;
        if (w.active === true && Number.isFinite(at)) out.set("wl:" + String(w.id), at);
      }
    }
  }));
  return failed ? null : out;
}

export interface EventRow {
  market: Market;
  room_id: string;
  event_id: string;
  kind: string;
  occurred_at: string;
  recipient_role: "host" | "guest" | "unknown";
  gift_name: string | null;
  gift_count: number | null;
  diamonds: number | null; // Anzahl x Katalogpreis (Haupt-PC), keine bestaetigte Gutschrift
  final: boolean;
  realtime: boolean;
  supporter_ref: string | null;
}

interface DecisionRowDb {
  creator_id: string;
  handle: string;
  market: Market;
  room_id: string | null;
  state: DecisionState;
  version: number;
  decided_at: string;
  // ZOE 1.1: Besitzer (auth.uid beim Setzen), fuer Gruen = Reservierung
  decided_by: string | null;
}

export type LiveRoom = RoomRecord & { row: RoomRow };

export interface LiveData {
  connected: boolean;
  problem: string | null;
  rooms: LiveRoom[];
  checks: CheckRecord[];
  // Zeitplanung getrennt halten. Die fachliche Auswahl vergleicht bei
  // Zeitgleichheit die vollständigen Prüfobjekte, unabhängig von der Quelle.
  dienstZeiten?: Pick<CheckRecord, "id" | "market" | "room" | "at">[];
  master: Set<string>;
  roster: Map<string, Market>;
  decided: Set<string>;
  blocked: Set<string>;
  decisions: DecisionRowDb[];
  health: HealthRow[];
  healthNotes: { service: string; market: string; roomsSeen: number | null; note: string | null }[];
  events: EventRow[];
  // Nur fuer Anzeigen. Fehlende Quellen nie als bestaetigte Null ausgeben.
  readGaps?: { events: boolean; settings: boolean; alertCount: boolean };
  armedAt: number | null;
  alertsOpen: number;
  teamBackstage: TeamSnapshot[];
}

export interface TeamSnapshot {
  market: Market;
  scrapedAt: number | null;
  liveCount: number | null;
  liveTotal: number | null;
  // roomId: aktuelle Raum-ID als Text, nur wenn die Backstage-Liste sie liefert (Meine Creator 1.4)
  // roomUnique (AGENTURBELEG, Codex P2): Raum-ID kommt in der ROHEN Backstage-Liste genau einmal vor
  // (vor dem Filtern von Eintraegen ohne Handle)
  liveNow: { handle: string; diamonds: number | null; roomId: string | null; roomUnique?: boolean;
    teamMetrics?: { start: number | null; eyes: number | null; views: number | null;
    average?: number | null; plays?: number | null; likes?: number | null; duration?: number | null;
    totalEst?: number | null; avgEst?: number | null };
  }[];
}

/**
 * AGENTURBELEG-1305: stabile IDs (sec_uid) mit AKTUELLEM Nachweis der Mitgliedschaft, nur fuer die positive
 * Agenturangabe ("ZOE Star Agency"). Nachweis = frischer Backstage-Teamstand ("Jetzt LIVE", live_team_backstage,
 * hoechstens TEAM_LIVE_STALE_MS alt, nicht in der Zukunft) mit einer in dieser Liste eindeutigen Raum-ID, deren
 * Raumzeile in live_rooms genau einmal vorkommt, eine creator_id und denselben Handle traegt. Kein Rueckfall ueber
 * den Handle (Monatsquelle, Profile, creator_backstage_meta): die belegen keine stabile Zuordnung. Belegt nur gerade
 * LIVE gemeldete Creator; sonst bleibt die Agentur unbekannt. data.roster (Scouting-Ausschluss) bleibt unberuehrt.
 * Pruefer A P1 (Mischidentitaet): verworfen, wenn dieselbe creator_id in data.rooms mit einem anderen Handle oder
 * derselbe Handle mit einer anderen creator_id vorkommt. Eine von Anfang an falsche ID ohne zweite Zeile ist so
 * nicht erkennbar (Restgrenze; Schutz an der Quelle: Raster-Merkliste). Ergebnis: creator_id -> belegte Raeume
 * ("MARKT:room_id"); Kachel und Karte zeigen die Agentur nur zu diesen Raeumen.
 */
export function agencyEvidence(data: Pick<LiveData, "teamBackstage" | "rooms">, now: number): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const idHandles = new Map<string, Set<string>>(), handleIds = new Map<string, Set<string>>();
  for (const r of data.rooms ?? []) {
    const id = r.row.creator_id, h = r.row.handle ? normalizeLiveHandle(r.row.handle) : "";
    if (!id || !h) continue;
    (idHandles.get(id) ?? idHandles.set(id, new Set()).get(id)!).add(h);
    (handleIds.get(h) ?? handleIds.set(h, new Set()).get(h)!).add(id);
  }
  for (const t of data.teamBackstage ?? []) {
    if (t.scrapedAt === null || t.scrapedAt > now || now - t.scrapedAt > TEAM_LIVE_STALE_MS) continue;
    const perRoom = new Map<string, number>();
    for (const e of t.liveNow) if (e.roomId) perRoom.set(e.roomId, (perRoom.get(e.roomId) ?? 0) + 1);
    for (const e of t.liveNow) {
      // Codex P2: Eindeutigkeit an der ROHEN Liste (roomUnique) und an der aufbereiteten
      if (!e.roomId || e.roomUnique !== true || perRoom.get(e.roomId) !== 1) continue;
      const rooms = (data.rooms ?? []).filter((r) => r.market === t.market && r.room === e.roomId);
      if (rooms.length !== 1) continue;
      const row = rooms[0].row;
      if (!row.creator_id || !row.handle) continue;
      const h = normalizeLiveHandle(row.handle);
      if (h !== normalizeLiveHandle(e.handle)) continue;
      if ((idHandles.get(row.creator_id)?.size ?? 0) !== 1 || (handleIds.get(h)?.size ?? 0) !== 1) continue;
      (out.get(row.creator_id) ?? out.set(row.creator_id, new Set()).get(row.creator_id)!).add(t.market + ":" + e.roomId);
    }
  }
  return out;
}

const ms = (v: string | null | undefined): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const iso = (t: number) => new Date(t).toISOString();

// Fehlende Tabelle/Funktion = Migration 0068 noch nicht eingespielt.
export function isMissingRelation(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    err.code === "PGRST202" ||
    /does not exist|could not find the (table|function)/i.test(err.message ?? "")
  );
}

export async function hasLiveAccess(sb: SupabaseClient): Promise<boolean> {
  const { data, error } = await sb.rpc("portal_is_allowed_admin");
  return !error && data === true;
}

export function toRoom(row: RoomRow): LiveRoom | null {
  const at = ms(row.status_at);
  const start = ms(row.started_at) ?? ms(row.first_seen_at);
  if (at === null || start === null) return null;
  return {
    // ohne sec_uid: nur Anzeige-ID, nie Pruefung/Entscheidung/Alarm
    id: row.creator_id ?? `open:${row.market}:${row.room_id}`,
    market: row.market,
    room: row.room_id,
    live: row.status === "live" ? true : row.status === "ended" ? false : null,
    at,
    start,
    // 7.1.9 (02/ChatGPT): diamonds_session ist Geschenke × Katalogpreis; bei room_ws ganz ignorieren
    diamonds: row.source === "room_ws" ? null : num(row.diamonds_session),
    row,
  };
}

function emptyData(problem: string | null, connected = false): LiveData {
  return {
    connected,
    problem,
    rooms: [],
    checks: [],
    master: new Set(),
    roster: new Map(),
    decided: new Set(),
    blocked: new Set(),
    decisions: [],
    health: [],
    healthNotes: [],
    events: [],
    armedAt: null,
    alertsOpen: 0,
    teamBackstage: [],
  };
}

// Das Raster benötigt die Alarmzahl und beide Teamlisten. ZOE zeigt eigene
// Supporterhinweise und braucht nur auf Heute/Creator eine aktuelle Teamliste.
// Leere Abfragen behalten die Prüfung auf fehlende Tabellen und Lesefehler.
// Quelle der raumgenauen Prüfzeilen (Prüfdienst DE/FR am Haupt-PC); nur sie darf die Einladungsart setzen
export const PRUEFDIENST_QUELLE = "backstage_pruefdienst";

export async function loadLiveData(sb: SupabaseClient, now: number, zoe?: { teamMarket: Market | null }, mode: "strict" | "zoe-display" | "board-display" | "recruiting-display" = "strict"): Promise<LiveData> {
  // ZOE und Recruiting isolieren Fehler optionaler Quellen. Das klassische
  // Raster zeigt Lesefehler auch bei der Watchlist. Sync und Entscheidungen
  // arbeiten wie bisher ohne Markierungen weiter, wenn die Watchlist ausfaellt.
  const isolated = mode === "zoe-display" || mode === "recruiting-display";
  const onWatchFail = mode === "strict" ? "empty" : "error";
  async function optionalRead<T>(request: PromiseLike<T>) {
    try {
      return await request;
    } catch (error) {
      if (!isolated) throw error;
      return { data: null, count: null, error: { message: "optional_read_failed" } };
    }
  }
  const since = iso(now - 6 * 3600_000);
  const teamQuery = sb.from("live_team_backstage").select("market,scraped_at,live_count,live_total,live_now");
  const [rooms, checks, decisions, health, settings, alerts, events, teamBs, teamRows] = await Promise.all([
    // A1-Folge: status_at aendert sich laufend -> Offset-Seiten konnten Raeume verlieren oder doppeln.
    // Keyset nach id + zweiter Vergleich der Schluesselmenge; danach die bisherige Reihenfolge.
    readKeysetStabil((a, n) => nachSchluessel(sb.from("live_rooms").select("id," + ROOM_COLUMNS)
      .in("source", ["scout_feed","room_ws"]).gte("status_at", since), "id", a, n),
    (a, n) => nachSchluessel(sb.from("live_rooms").select("id")
      .in("source", ["scout_feed","room_ws"]).gte("status_at", since), "id", a, n), "id", { max: LIVE_ROOM_MAX })
      .then((r) => hoechstens(r, LIVE_ROOM_MAX))
      .then((r) => r.data ? { data: sortiere(r.data as Record<string, unknown>[], [{ col: "status_at", desc: true }, { col: "market" }, { col: "room_id" }]), error: null } : r),
    // Pruefungen werden nur angehaengt: Keyset nach id genuegt
    readKeyset((a, n) => nachSchluessel(sb.from("live_eligibility_checks")
      .select("id,market,creator_id,room_id,result,checked_at,source,reason,handle")
      .gte("checked_at", iso(now - 2 * 3600_000)), "id", a, n), "id", { max: LIVE_CHECK_MAX })
      .then((r) => hoechstens(r, LIVE_CHECK_MAX))
      .then((r) => r.data ? { data: sortiere(r.data as Record<string, unknown>[], [{ col: "checked_at", desc: true }, { col: "market" }, { col: "creator_id" }, { col: "source" }]), error: null } : r),
    // Entscheidungen (Upsert je creator_id): zweiter Schluesselvergleich. Eine Reservierung, die waehrend der
    // ERSTEN Lesung entsteht, faellt als Abweichung auf und wird nachgelesen; eine, die erst waehrend der
    // Vergleichslesung entsteht, kann fehlen und folgt mit dem naechsten Abruf.
    readKeysetStabil((a, n) => nachSchluessel(sb.from("live_decisions")
      .select("creator_id,handle,market,room_id,state,version,decided_at,decided_by"), "creator_id", a, n),
    (a, n) => nachSchluessel(sb.from("live_decisions").select("creator_id"), "creator_id", a, n), "creator_id", { max: LIVE_DECISION_MAX })
      .then((r) => hoechstens(r, LIVE_DECISION_MAX)),
    sb.from("live_source_health").select("service,market,state,last_success_at,last_error_at,last_error_kind,rooms_seen,coverage_note,reported_at"),
    optionalRead(sb.from("live_alert_settings").select("armed_at").maybeSingle()),
    // Recruiting ermittelt die genaue Anzahl zusammen mit seiner Trefferliste.
    mode === "recruiting-display" ? { count: null, error: null } :
    optionalRead(zoe ? sb.from("live_alerts").select("id", { head: true }).limit(0) : sb
      .from("live_alerts")
      .select("id", { count: "exact", head: true })
      .is("seen_at", null)
      .gte("created_at", iso(now - 24 * 3600_000))),
    optionalRead(readMarkedEvents(sb, since, iso(now), undefined, onWatchFail)),
    !zoe ? teamQuery : zoe.teamMarket ? teamQuery.eq("market", zoe.teamMarket) : teamQuery.limit(0),
    // GELB 1 (Codex P2): Team-Identitaeten getrennt und ohne Quellenfilter laden, damit
    // eigene Creator (z. B. Backstage-Zeile im anderen Markt) nie als Scout-Treffer erscheinen.
    // Gleiches 6-h-Fenster wie bisher, nur Testzeilen bleiben aussen vor.
    readKeysetStabil((a, n) => nachSchluessel(sb.from("live_rooms").select("id,market,room_id,creator_id")
      .eq("is_team", true).neq("source", "test").gte("status_at", since), "id", a, n),
    (a, n) => nachSchluessel(sb.from("live_rooms").select("id")
      .eq("is_team", true).neq("source", "test").gte("status_at", since), "id", a, n), "id", { max: LIVE_ROOM_MAX })
      .then((r) => hoechstens(r, LIVE_ROOM_MAX))
      .then((r) => r.data ? { data: sortiere(r.data as Record<string, unknown>[], [{ col: "market" }, { col: "room_id" }]), error: null } : r),
  ]);

  const errs = [rooms.error, checks.error, decisions.error, health.error, ...(isolated ? [] : [settings.error, alerts.error, events.error]), teamBs.error, teamRows.error];
  if (errs.some(isMissingRelation)) return emptyData("migration_missing");
  const firstErr = errs.find(Boolean);
  if (firstErr) return emptyData("read_failed", true);

  const data = emptyData(null, true);
  for (const row of (rooms.data ?? []) as unknown as RoomRow[]) {
    if (row.source !== "scout_feed" && row.source !== "room_ws") continue;
    const r = toRoom(row);
    if (!r) continue;
    data.rooms.push(r);
    if (row.in_master && row.creator_id) data.master.add(r.id);
    if (row.is_team && !data.roster.has(r.id)) data.roster.set(r.id, row.market);
  }
  for (const t of (teamRows.data ?? []) as { market: Market; creator_id: string | null }[]) {
    if (t.creator_id && !data.roster.has(t.creator_id)) data.roster.set(t.creator_id, t.market);
  }
  // Nur den Zeitpunkt für denselben Raum merken, keinen zweiten Profilnamen.
  const aktuelleHandles = new Map(data.rooms.map(r =>
    [JSON.stringify([r.market, r.row.creator_id, r.room]), r.row.handle] as const));
  for (const c of (checks.data ?? []) as {
    market: Market;
    creator_id: string;
    room_id: string | null;
    result: string;
    checked_at: string;
    reason?: string | null;
    handle?: string | null;
    source?: string;
  }[]) {
    const at = ms(c.checked_at);
    if (at === null) continue;
    // Einladungsart nur bei positiver Prüfung des Prüfdiensts (Regel: eligible nur mit Regular/Premium).
    // Hinweis (Prüfer P2): invite gehört zum Prüfobjekt; zwei gleichzeitige Zeilen mit und ohne Marke
    // gelten in select() als widersprüchlich -> Prüfung offen (fail-closed).
    const invite = c.result === "eligible" && c.source === PRUEFDIENST_QUELLE ? inviteAusReason(c.reason) : null;
    if (c.source === PRUEFDIENST_QUELLE && c.handle && c.room_id &&
        aktuelleHandles.get(JSON.stringify([c.market, c.creator_id, c.room_id])) === c.handle) {
      (data.dienstZeiten ??= []).push({ id: c.creator_id, market: c.market, room: c.room_id, at });
    }
    data.checks.push({
      id: c.creator_id,
      market: c.market,
      room: c.room_id,
      eligible: c.result === "eligible" ? true : c.result === "not_eligible" ? false : null,
      at,
      // 7.1.9 (00): EIN Markenformat fuer Codex-Patch und 03+21 -> invitation = invite
      ...(invite ? { invitation: invite, invite } : {}),
    });
  }
  data.decisions = (decisions.data ?? []) as DecisionRowDb[];
  for (const d of data.decisions) {
    if (d.state === "green") data.decided.add(d.creator_id);
    if (d.state === "red") data.blocked.add(d.creator_id);
  }
  for (const h of (health.data ?? []) as {
    service: string;
    market: string;
    state: string;
    last_success_at: string | null;
    last_error_at: string | null;
    last_error_kind: string | null;
    rooms_seen: number | null;
    coverage_note: string | null;
    reported_at: string | null;
  }[]) {
    data.health.push({
      service: h.service,
      market: h.market,
      state: h.state,
      lastSuccessAt: ms(h.last_success_at),
      lastErrorAt: ms(h.last_error_at),
      lastErrorKind: h.last_error_kind,
      reportedAt: ms(h.reported_at),
    });
    data.healthNotes.push({ service: h.service, market: h.market, roomsSeen: h.rooms_seen, note: h.coverage_note });
  }
  if (isolated) {
    const gaps = {
      events: !!events.error || !Array.isArray(events.data),
      settings: !!settings.error,
      alertCount: !!alerts.error || (!zoe && alerts.count == null),
    };
    if (gaps.events || gaps.settings || gaps.alertCount) data.readGaps = gaps;
  } else if (mode === "board-display" &&
      (alerts.count == null || !Number.isSafeInteger(alerts.count) || alerts.count < 0)) {
    // Ein erfolgreicher HEAD ohne verwertbare Gesamtzahl ist keine bestaetigte Null.
    // Echte Abfragefehler werden fuer das Raster bereits oben abgefangen.
    data.readGaps = { events: false, settings: false, alertCount: true };
  }
  data.armedAt = data.readGaps?.settings ? null : ms((settings.data as { armed_at: string | null } | null)?.armed_at ?? null);
  data.alertsOpen = data.readGaps?.alertCount ? 0 : (alerts.count ?? 0);
  data.events = data.readGaps?.events ? [] : (events.data ?? []) as EventRow[];
  const teamCount = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
  for (const t of (teamBs.data ?? []) as { market: Market; scraped_at: string; live_count: number | null; live_total: number | null; live_now: unknown }[]) {
    const list = Array.isArray(t.live_now) ? (t.live_now as { handle?: unknown; diamonds?: unknown; room_id?: unknown; started_at?: unknown; viewers_now?: unknown; viewers_total?: unknown; viewers_avg?: unknown; views_total?: unknown; likes_total?: unknown; duration_seconds?: unknown }[]) : [];
    const byRoom = new Map<string, number>();
    for (const e of list) if (typeof e?.room_id === "string") byRoom.set(e.room_id, (byRoom.get(e.room_id) ?? 0) + 1);
    const sampled = ms(t.scraped_at);
    data.teamBackstage.push({
      market: t.market,
      scrapedAt: ms(t.scraped_at),
      liveCount: num(t.live_count),
      liveTotal: num(t.live_total),
      liveNow: list
        .filter((e) => typeof e?.handle === "string")
        .map((e) => {
          const roomId = typeof e.room_id === "string" && /^[1-9][0-9]{0,19}$/.test(e.room_id) ? e.room_id : null;
          const rawStart = typeof e.started_at === "string" && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(e.started_at) ? ms(e.started_at) : null;
          const start = rawStart !== null && rawStart > 0 && sampled !== null && rawStart <= sampled ? rawStart : null;
          const eyes = teamCount(e.viewers_now);
          const views = teamCount(e.viewers_total);
          const average = typeof e.viewers_avg === "number" && Number.isFinite(e.viewers_avg) && e.viewers_avg >= 0 ? e.viewers_avg : null;
          const plays = teamCount(e.views_total);
          const likes = teamCount(e.likes_total);
          const duration = teamCount(e.duration_seconds);
          // Hotfix 7.1.9: Schaetzwerte laut Backstage (Kalibrierung 02), getrennt gefuehrt
          const est = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
          const totalEst = est((e as { viewers_total_est?: unknown }).viewers_total_est);
          const avgEst = est((e as { viewers_avg_est?: unknown }).viewers_avg_est);
          const hasMetrics = roomId && byRoom.get(roomId) === 1 &&
            [start, eyes, views, average, plays, likes, duration, totalEst, avgEst].some(v => v !== null);
          return {
            handle: e.handle as string,
            diamonds: typeof e.diamonds === "number" ? e.diamonds : null,
            roomId,
            roomUnique: roomId !== null && byRoom.get(roomId) === 1,
            ...(hasMetrics ? { teamMetrics: { start, eyes, views, average, plays, likes, duration, totalEst, avgEst } } : {}),
          };
        }),
    });
  }
  return data;
}

// Eingabe fuer select() in einem Markt. Anzeige-Fristen: Raum unter 6 min
// (Feed-Takt 5 min), Pruefung 5 min.
/**
 * Auswahl-Eingabe. Standard = STRENGE Fristen (Sichtung 6 Min., Pruefung 5 Min.) fuer alles,
 * was handelt: Pruefauftraege, Alarme, Glocke, Uebernahme. Hotfix 7.1.4 (Codex-P2): nur die
 * Anzeige (Scouting-Liste, Zaehler) nutzt mode "board" mit den Anzeige-Fristen.
 */
export function selectInput(data: LiveData, market: Market, now: number, mode: "strict" | "board" = "strict"): SelectInput<LiveRoom> {
  return {
    market,
    // ZOE 1.6: Raeume vom Vortag ohne neue Meldung zaehlen nirgends (gemeinsame Tagesregel)
    rooms: todayOnly(data.rooms, now, (r) => r.at),
    checks: data.checks,
    master: data.master,
    roster: data.roster,
    decided: data.decided,
    blocked: data.blocked,
    now,
    roomTTL: mode === "board" ? BOARD_SEEN_TTL_MS : BOARD_ROOM_TTL_MS,
    checkTTL: mode === "board" ? BOARD_CHECK_TTL_MS : CHECK_TTL_MS,
  };
}

export function toLiveEvents(rows: EventRow[], hostKeyByRoom: Map<string, string>): LiveEvent[] {
  const out: LiveEvent[] = [];
  for (const e of rows) {
    const at = ms(e.occurred_at);
    if (at === null || !e.supporter_ref) continue;
    const host = hostKeyByRoom.get(`${e.market}:${e.room_id}`) ?? null;
    out.push({
      eventId: e.event_id,
      market: e.market,
      room: e.room_id,
      at,
      sender: e.supporter_ref,
      // Empfaenger nur als Rolle gespeichert: host → Creator-ID des Raums,
      // guest → Platzhalter, unknown → null (nie automatisch Host)
      recipient: e.recipient_role === "host" ? host : e.recipient_role === "guest" ? "guest" : null,
      kind: e.kind,
      final: e.final,
      count: e.gift_count ?? undefined,
      realtime: e.realtime,
      giftName: e.gift_name,
    });
  }
  return out;
}

export function buildEventsByRoom(events: LiveEvent[]): Map<string, LiveEvent[]> {
  const out = new Map<string, LiveEvent[]>();
  for (const e of events) {
    const k = `${e.market}:${e.room}`;
    const list = out.get(k) ?? [];
    list.push(e);
    out.set(k, list);
  }
  return out;
}

// ── Anzeigemodell ──────────────────────────────────────────────────────────

export interface HintView {
  at: number;
  role: "visit" | "host" | "guest" | "unknown";
  supporter: string;
  giftName: string | null;
  count: number | null;
}

export interface CardView {
  key: string;
  markets: Market[];
  market: Market;
  handle: string;
  creatorKey: string; // sec_uid oder open:... (Identitaet offen)
  identityOpen: boolean;
  roomId: string;
  startKnown: boolean;
  durationMs: number;
  diamonds: number | null;
  diamondsPartial: boolean;
  gifters: number | null;
  viewersTotal: number | null;
  viewersNow: number | null;
  followersNew: number | null;
  likes: number | null;
  followerCount: number | null;
  measuredAt: number | null;
  statusAt: number | null;
  observedSince: number | null;
  checkedAt: number | null;
  checkRequestedAt: number | null;
  marked: number;
  hints: HintView[];
  tiktokUrl: string | null;
  expectedVersion: number;
  labels: string[];
  // Team: "room" = Raumdaten, "backstage" = nur Backstage-Uebersicht
  origin: "room" | "backstage";
  backstageAt: number | null;
  backstageFresh: "live" | "stale" | "none";
  backstageDiamonds?: boolean;
}

export interface DecisionView {
  creatorKey: string;
  handle: string;
  market: Market;
  roomId: string | null;
  state: DecisionState;
  version: number;
  decidedAt: number | null;
  tiktokUrl: string | null;
}

export interface MarketStatus {
  feed: SourceState;
  roomWs: SourceState;
  lastSuccessAt: number | null;
  roomsSeen: number | null;
  note: string | null;
  pending: number;
  unclear: number;
  team: SourceState;
  teamScrapedAt: number | null;
  teamLiveCount: number | null;
  teamLiveTotal: number | null;
  // ZOE 1.6: gleicher Text fuer ein leeres Scouting wie in der ZOE-Ansicht
  scoutEmpty: string;
}

// Das Raster fasst DE und FR in "Alle" zusammen. Beim Filtern braucht
// jeder Markt seine eigenen Messwerte, Pruefzeiten und Entscheidungsdaten.
export type RoomCard = CardView & { alternate?: CardView };

export interface BoardView {
  connected: boolean;
  problem: string | null;
  generatedAt: number;
  scout: RoomCard[];
  team: RoomCard[];
  mine: DecisionView[];
  out: DecisionView[];
  markets: Record<Market, MarketStatus>;
  alertsArmed: boolean;
  alertsOpen: number | null;
}

function supporterLabel(ref: string): string {
  // "m:<label>" = intern markiert (Label aus der lokalen Liste), sonst Hash
  if (/^wl:[0-9]{1,18}$/.test(ref)) return "Watchlist #" + ref.slice(3); // Supporter 1.4
  if (ref.startsWith("m:")) return "Markiert " + ref.slice(2, 22);
  return "Markiert #" + ref.replace(/^[a-z]+:/, "").slice(0, 6);
}

function card(
  r: LiveRoom,
  now: number,
  checkedAt: number | null,
  data: LiveData,
  eventsByRoom: Map<string, LiveEvent[]>,
  watch: Set<string>,
): CardView {
  const row = r.row;
  const startKnown = row.started_at !== null;
  const observedSince = ms(row.observed_since);
  const sig = signals(
    { id: r.id, market: r.market, room: r.room, start: r.start, checked: checkedAt ?? undefined },
    eventsByRoom.get(`${r.market}:${r.room}`) ?? [],
    watch,
    now,
    data.armedAt ?? Number.POSITIVE_INFINITY,
  );
  const hints: HintView[] = sig.hints
    .sort((a, b) => b.at - a.at)
    .slice(0, 30)
    .map((h) => ({
      at: h.at,
      role: h.role,
      supporter: supporterLabel(h.sender),
      giftName: typeof h.giftName === "string" ? h.giftName : null,
      count: typeof h.count === "number" ? h.count : null,
    }));
  // Supporter 1.4: nur Geschenke an den Host zaehlen als Markierung dieses Creators.
  // Gast- und unbekannte Empfaenger nie dem Host zurechnen, Anwesenheit getrennt.
  const marked = new Set(sig.hints.filter((h) => h.role === "host").map((h) => h.sender)).size;
  const decision = data.decisions.find((d) => d.creator_id === r.id);
  return {
    key: `${r.market}:${r.room}`,
    markets: [r.market],
    market: r.market,
    handle: row.handle,
    creatorKey: r.id,
    identityOpen: !row.creator_id,
    roomId: r.room,
    startKnown,
    durationMs: Math.max(0, now - r.start),
    // 7.1.9: Wert aus toRoom, bei room_ws unbekannt (null, hochgerechnet), sonst diamonds_session
    diamonds: r.diamonds ?? null,
    // Diamanten nur ab Beginn der Raumverbindung beobachtet; ohne Wert kein Teilwert-Kennzeichen
    diamondsPartial:
      r.diamonds != null && (observedSince === null || !startKnown || observedSince - r.start > 60_000),
    gifters: num(row.gifters_count),
    viewersTotal: num(row.viewers_total),
    viewersNow: num(row.viewers_now),
    followersNew: num(row.followers_new),
    likes: num(row.likes_total),
    followerCount: num(row.follower_count),
    measuredAt: ms(row.measured_at),
    statusAt: r.at,
    observedSince,
    checkedAt,
    checkRequestedAt: ms(row.check_requested_at),
    marked,
    hints,
    tiktokUrl: tiktokLiveUrl(row.handle),
    expectedVersion: decision && decision.state === "withdrawn" ? decision.version : 0,
    labels: (row.labels ?? []).slice(0, 5),
    origin: "room",
    backstageAt: null,
    backstageFresh: "none",
  };
}

// Team eines Marktes: Backstage-Uebersicht ist die Hauptquelle (Entscheidung
// Nesip 19.12.2026). Gibt es fuer denselben Handle zusaetzlich Raumdaten
// (Ausnahme: eigener Creator im Scout-Feed), bekommt die Karte deren Messwerte;
// Backstage-Diamanten nur derselben Sitzung zuordnen. Die Altersgrenze
// haengt vom jeweiligen Leser ab.
function teamCards(market: Market, roomCards: CardView[], data: LiveData, now: number): CardView[] {
  const snap = data.teamBackstage.find((t) => t.market === market);
  // Hotfix start-1: meldet der Jetzt-LIVE-Leser (10-min-Takt), gilt die kurze Grenze
  const teamLive = data.health.some((h) => h.service === "backstage_team_live" && (h.market === market || h.market === "ALL"));
  const fresh = teamFreshness(snap?.scrapedAt ?? null, now, teamLive ? TEAM_LIVE_STALE_MS : TEAM_STALE_MS);
  const byHandle = new Map(roomCards.map((c) => [c.handle, c]));
  const out: CardView[] = [];
  for (const e of snap?.liveNow ?? []) {
    const room = byHandle.get(e.handle);
    // Nach einem Neustart kann derselbe Handle bereits einen anderen Raum haben.
    if (room && (!e.roomId || e.roomId === room.roomId)) {
      byHandle.delete(e.handle);
      out.push({
        ...room,
        diamonds: e.diamonds ?? room.diamonds,
        backstageDiamonds: e.diamonds !== null,
        diamondsPartial: e.diamonds === null ? room.diamondsPartial : false,
        backstageAt: snap?.scrapedAt ?? null,
        backstageFresh: fresh,
      });
      continue;
    }
    out.push({
      key: `${market}:bs:${e.handle}:${e.roomId ?? ""}`,
      markets: [market],
      market,
      handle: e.handle,
      creatorKey: `open:${market}:bs:${e.handle}`,
      identityOpen: true,
      // Hotfix start-1 (E): Raum-ID aus der Backstage-Teamliste (Zifferntext, sonst leer)
      roomId: e.roomId ?? "",
      startKnown: false,
      durationMs: -1,
      diamonds: e.diamonds,
      backstageDiamonds: e.diamonds !== null,
      diamondsPartial: false,
      gifters: null,
      viewersTotal: null,
      viewersNow: null,
      followersNew: null,
      likes: null,
      followerCount: null,
      measuredAt: snap?.scrapedAt ?? null,
      statusAt: snap?.scrapedAt ?? null,
      observedSince: null,
      checkedAt: null,
      checkRequestedAt: null,
      marked: 0,
      hints: [],
      tiktokUrl: tiktokLiveUrl(e.handle),
      expectedVersion: 0,
      labels: [],
      origin: "backstage",
      backstageAt: snap?.scrapedAt ?? null,
      backstageFresh: fresh,
    });
  }
  // eigene Raeume ohne Backstage-Eintrag bleiben sichtbar (Raumdaten)
  out.push(...byHandle.values());
  return out;
}

// Pro Raum nur eine Karte; bei mehreren Maerkten bleibt jede Kennzeichnung.
function mergeByRoom(cards: CardView[]): RoomCard[] {
  const byRoom = new Map<string, RoomCard>();
  for (const c of cards) {
    const k = c.roomId || c.key;
    const prev = byRoom.get(k);
    if (!prev) byRoom.set(k, c);
    else if (!prev.markets.includes(c.market)) {
      byRoom.set(k, { ...prev, markets: [...prev.markets, c.market], alternate: c });
    }
  }
  return [...byRoom.values()].sort((a, b) => (b.diamonds ?? -1) - (a.diamonds ?? -1));
}

// Für Hinweise im ZOE-Portal reicht der Status eines Markts. Dort keine
// Rasterkarten, Geschenklisten und sortierten Entscheidungen beider Märkte bauen.
export function feedStatus(
  data: LiveData, m: Market, now: number,
  // ANZEIGE-0632: Anzeige-Sicht (nur Masterliste oder "neu"), wie die Liste
  result: { pending: readonly unknown[]; unclear: readonly unknown[] } = select({ ...selectInput(data, m, now, "board"), nurFreiKandidaten: true }),
) {
  const notes = data.healthNotes.filter((h) => h.service === "scout_feed" && (h.market === m || h.market === "ALL"));
  const feedRows = data.health.filter((h) => h.service === "scout_feed" && (h.market === m || h.market === "ALL"));
  const last = Math.max(...feedRows.map((h) => h.lastSuccessAt ?? -Infinity));
  return {
    feed: sourceState(data.health, "scout_feed", m, now, BOARD_FEED_TTL_MS),
    lastSuccessAt: Number.isFinite(last) ? last : null,
    roomsSeen: notes.find((n) => n.market === m)?.roomsSeen ?? notes[0]?.roomsSeen ?? null,
    note: notes.find((n) => n.market === m)?.note ?? notes[0]?.note ?? null,
    pending: result.pending.length,
    unclear: result.unclear.length,
  };
}

// Nur das klassische Raster wandelt auch einen abgebrochenen Lesevorgang
// in einen sichtbaren Fehlerzustand um. Kein Einfluss auf Entscheidungswege.
export async function loadLiveBoard(sb: SupabaseClient, now: number): Promise<BoardView> {
  const data = await loadLiveData(sb, now, undefined, "board-display").catch(() => emptyData("read_failed", true));
  return buildBoard(data, now);
}

export function buildBoard(data: LiveData, now: number): BoardView {
  const markets = {} as Record<Market, MarketStatus>;
  const scout: CardView[] = [];
  const team: CardView[] = [];
  // Codex P2 (Supporter 1.4): nur Raeume mit sec_uid liefern einen Host-Empfaenger.
  // "open:..." ist eine Anzeige-ID; Geschenke dort bleiben "unbekannt", nie Host.
  const hostKeyByRoom = new Map(
    data.rooms.filter((r) => !!r.row.creator_id).map((r) => [`${r.market}:${r.room}`, r.id]),
  );
  const events = toLiveEvents(data.events, hostKeyByRoom);
  const watch = new Set(events.map((e) => e.sender));
  const eventsByRoom = buildEventsByRoom(events);

  for (const m of MARKETS) {
    const res = data.connected
      // ANZEIGE-0632: Karten "geprueft frei" nur fuer Masterliste oder "neu" (reine Backstage-Vorschlaege nicht)
      ? select({ ...selectInput(data, m, now), nurFreiKandidaten: true })
      : { scout: [], team: [], pending: [], unclear: [] };
    for (const s of res.scout) scout.push(card(s, now, s.checked, data, eventsByRoom, watch));
    // Hotfix 7.1.4 (Codex-P2 R2): Zaehler/Diagnose der Scouting-Anzeige aus derselben
    // Anzeige-Auswahl wie die Liste (sonst "1 frei" und zugleich "1 mit offener Pruefung")
    const shown = data.connected ? select({ ...selectInput(data, m, now, "board"), nurFreiKandidaten: true }) : res;
    // ZOE 1.6: Master-Kandidaten heute (eindeutige sec_uid, ohne Team) fuer den Leertext
    const masterToday = new Set(
      todayOnly(data.rooms, now, (r) => r.at)
        .filter((r) => r.market === m && data.master.has(r.id) && !data.roster.has(r.id))
        .map((r) => r.id),
    ).size;
    const feedNow = sourceState(data.health, "scout_feed", m, now, BOARD_FEED_TTL_MS);
    const scoutEmpty = scoutEmptyText(
      { liveFresh: shown.scout.length + shown.pending.length, master: masterToday },
      { ok: feedNow === "ok", label: sourceLabel(feedNow, now) },
      shown.pending.length,
    );
    team.push(...teamCards(m, res.team.map((t) => card(t, now, null, data, eventsByRoom, watch)), data, now));
    // Hotfix 20.12.2026: Die Teamliste schreibt jetzt der Jetzt-LIVE-Leser (Dienst
    // "backstage_team_live"). Nur wenn er noch nie gemeldet hat, gilt wie bisher der
    // Zustand des Uebersichts-Pushs ("backstage_overview").
    const teamLiveState = sourceState(data.health, "backstage_team_live", m, now, TEAM_LIVE_STALE_MS);
    const teamState = teamLiveState !== "not_connected"
      ? teamLiveState
      : sourceState(data.health, "backstage_overview", m, now, TEAM_STALE_MS);
    markets[m] = {
      ...feedStatus(data, m, now, shown),
      scoutEmpty,
      // Feldname im Board beibehalten, Erfassungsstatus ausschließlich von Euler.
      roomWs: captureState(data.health, m, now),
      team: teamState,
      teamScrapedAt: data.teamBackstage.find((t) => t.market === m)?.scrapedAt ?? null,
      teamLiveCount: data.teamBackstage.find((t) => t.market === m)?.liveCount ?? null,
      teamLiveTotal: data.teamBackstage.find((t) => t.market === m)?.liveTotal ?? null,
    };
  }

  const decisionView = (d: DecisionRowDb): DecisionView => ({
    creatorKey: d.creator_id,
    handle: d.handle,
    market: d.market,
    roomId: d.room_id,
    state: d.state,
    version: d.version,
    decidedAt: ms(d.decided_at),
    tiktokUrl: tiktokLiveUrl(d.handle),
  });
  const byTime = (a: DecisionView, b: DecisionView) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0);

  return {
    connected: data.connected,
    problem: data.problem,
    generatedAt: now,
    scout: mergeByRoom(scout),
    team: mergeByRoom(team),
    mine: data.decisions.filter((d) => d.state === "green").map(decisionView).sort(byTime),
    out: data.decisions.filter((d) => d.state === "red").map(decisionView).sort(byTime),
    markets,
    alertsArmed: data.armedAt !== null,
    alertsOpen: data.readGaps?.alertCount ? null : data.alertsOpen,
  };
}
