import type { SupabaseClient } from "@supabase/supabase-js";
import { readPages } from "../live/paged";
import { ROOM_COLUMNS, readMarkedEvents, toRoom, type LiveData, type LiveRoom, type RoomRow } from "../live/data";
import { attributeEvents, markingsFor } from "../supporter/events";
import type { ZoeMarket, ZoeProfile } from "./model";

const iso = (ms: number) => new Date(ms).toISOString();
const month = 30 * 86400000;

async function roomsFor(sb: SupabaseClient, market: ZoeMarket, field: "room_id" | "creator_id" | "handle",
  keys: string[], now: number): Promise<LiveRoom[]> {
  const rooms: LiveRoom[] = [];
  for (let i = 0; i < keys.length; i += 32) {
    const part = keys.slice(i, i + 32);
    const result = await readPages((lo, hi) => {
      const q = sb.from("live_rooms").select(ROOM_COLUMNS, {count:"exact"})
        .eq("market", market).in("source", ["room_ws", "scout_feed"]).in(field, part);
      if (field !== "room_id") q.gte("status_at", iso(now - month)).lte("status_at", iso(now));
      if (field === "handle") q.eq("is_team", true);
      return q.order("room_id").range(lo, hi);
    }, ["market", "room_id"]);
    if (!result.data) throw new Error("room_history_incomplete");
    for (const row of result.data as RoomRow[]) {
      const r = toRoom(row);
      if (r && r.market === market && r.at <= now) rooms.push(r);
    }
  }
  return rooms;
}

export async function pageRooms(sb: SupabaseClient, market: ZoeMarket, profiles: ZoeProfile[], now: number) {
  const [team, scouts] = await Promise.all([
    roomsFor(sb, market, "handle", profiles.filter(p => p.own).map(p => p.handle.toLowerCase()), now),
    roomsFor(sb, market, "creator_id", profiles.filter(p => !p.own).map(p => p.id), now),
  ]);
  return [...team, ...scouts];
}

// Separate from current-room filters, alerts and eligibility. Use a single bounded
// time interval so an older event cannot become a new notification.
/** Hotfix 7.1.9 (Codex-P2): Obergrenze der 30-Tage-Historie je Abfrage; darueber nur das aktuelle Fenster. */
export const HISTORY_MAX_EVENTS = 3000;

export async function supporterHistory(sb: SupabaseClient, market: ZoeMarket, data: LiveData, now: number, page?: LiveRoom[]) {
  const boundary = now - 6 * 3600000;
  // Erst zaehlen (nur Kopf), dann lesen: kein unbegrenzter Vollabruf bei wachsendem Bestand
  // Bei grossem Markt nur die geladenen Karten auswerten. Keine Teilliste als Marktstatistik.
  const scope = page && new Set(page.filter(r => r.market === market).map(r => r.room));
  if (scope && !scope.size) throw new Error("support_history_incomplete");
  if (scope && scope.size > 32) throw new Error("support_history_too_large");
  const onlyRooms = scope && [...scope];
  const countQuery = sb.from("live_room_events").select("event_id", { count: "exact", head: true })
    .eq("supporter_marked", true).eq("market", market)
    .gte("occurred_at", iso(now - month)).lt("occurred_at", iso(boundary));
  if (onlyRooms) countQuery.in("room_id", onlyRooms);
  const head = await countQuery;
  if (head.error || typeof head.count !== "number") throw new Error("support_history_incomplete");
  if (head.count > HISTORY_MAX_EVENTS) throw new Error("support_history_too_large");
  // Die Grenze selbst gehoert bereits zum aktuellen Fenster (gte).
  const events = await readMarkedEvents(sb, iso(now - month), iso(boundary), market, "error", "exclusive", onlyRooms);
  if (!events.data) throw new Error("support_history_incomplete");
  const rows = [
    ...data.events.filter(e => e.market === market && (!scope || scope.has(e.room_id))),
    ...(events.data as LiveData["events"]).filter(e => Date.parse(e.occurred_at) < boundary),
  ];
  const rooms = new Map((page ?? data.rooms).filter(r => r.market === market).map(r => [r.room, r]));
  const missing = [...new Set(rows.map(e => e.room_id).filter(id => !rooms.has(id)))];
  for (const r of await roomsFor(sb, market, "room_id", missing, now)) rooms.set(r.room, r);
  const att = attributeEvents(rows, [...rooms.values()].map(r => ({
    market, room: r.room, creatorId: r.row.creator_id, handle: r.row.handle,
    start: r.row.started_at ? r.start : null,
    known: r.row.is_team ? "team" : r.row.in_master ? "master" : null,
  })), now);
  const agencies = new Map<string, string>();
  if (scope) return { att, agencies, agencyMissing: false, marks: [], rooms: [...rooms.values()] };
  const ids = [...new Set(rows.flatMap(e => /^wl:[1-9]\d{0,14}$/.test(e.supporter_ref ?? "")
    ? [e.supporter_ref!.slice(3)] : []))];
  // Only a stable watchlist ID matching the current team roster is evidence.
  // HISTORIE-AGENTUR-1100: Die Agenturangabe ist optional. Faellt die Abfrage aus (Ausnahme oder Fehlerobjekt),
  // bleibt die Historie erhalten, es wird keine Agentur behauptet, und agencyMissing meldet den Teilfehler.
  // Die Aktivpruefung der Markierung (readMarkedEvents) bleibt zwingend und stoppt die Historie weiterhin.
  let agencyMissing = false;
  if (data.roster.size) {
    for (let i = 0; i < ids.length; i += 100) {
      let result;
      try {
        result = await sb.from("recruit_watchlist").select("id,supporter_id").in("id", ids.slice(i, i + 100));
      } catch {
        agencyMissing = true;
        continue;
      }
      if (result.error) { agencyMissing = true; continue; }
      for (const w of result.data ?? []) {
        if (data.roster.has(w.supporter_id)) agencies.set("wl:" + w.id, "ZOE Star Agency");
      }
    }
  }
  return { att, agencies, agencyMissing, marks: markingsFor(att, market, agencies), rooms: [...rooms.values()] };
}
