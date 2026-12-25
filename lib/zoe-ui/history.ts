import type { SupabaseClient } from "@supabase/supabase-js";
import { hoechstens, nachSchluessel, readKeyset } from "../live/paged";
import { agencyEvidence, completeWatchBatch, EVENT_READ_PARALLEL, EVENT_ROOM_GROUP, ROOM_COLUMNS, ROOM_GROUP, readMarkedEvents, toRoom, type LiveData, type LiveRoom, type RoomRow } from "../live/data";
import { attributeEvents, markingsFor } from "../supporter/events";
import type { ZoeBeobachtet, ZoeMarket, ZoeProfile } from "./model";

const iso = (ms: number) => new Date(ms).toISOString();
// A1-Folge: Obergrenze je Gruppe der Kartenraeume (vorher unbegrenzt); darueber kein Stand
const HISTORY_ROOM_MAX = 20_000;
const month = 30 * 86400000;

async function roomsFor(sb: SupabaseClient, market: ZoeMarket, field: "room_id" | "creator_id" | "handle",
  keys: string[], now: number, windowMs = month): Promise<LiveRoom[]> {
  const rooms: LiveRoom[] = [];
  for (let i = 0; i < keys.length; i += ROOM_GROUP) {
    const part = keys.slice(i, i + ROOM_GROUP);
    // A1-Folge: Keyset nach id (keine Luecke bei Verschiebungen). Ohne zweiten Vergleich: ein Raum, der
    // erst waehrend des Lesens ins 30-Tage-Fenster kommt oder herausfaellt (status_at > jetzt bzw. aelter
    // als das Fenster), folgt mit dem naechsten Abruf (Leistungsgrenze: je Gruppe 2 statt 4 Abfragen).
    // Lesereihenfolge jetzt nach id (uuid); die Aufrufer sortieren selbst.
    const abfrage = (cols: string) => {
      const q = sb.from("live_rooms").select(cols)
        .eq("market", market).in("source", ["room_ws", "scout_feed"]).in(field, part);
      if (field !== "room_id") q.gte("status_at", iso(now - windowMs)).lte("status_at", iso(now));
      // Wie bei der Profilzuordnung: fruehere Teamraeume gehoeren nicht zur Scout-Karte.
      if (field !== "room_id") q.eq("is_team", field === "handle");
      return q;
    };
    const result = hoechstens(await readKeyset((a, n) => nachSchluessel(abfrage("id," + ROOM_COLUMNS), "id", a, n),
      "id", { max: HISTORY_ROOM_MAX }), HISTORY_ROOM_MAX);
    if (!result.data) throw new Error("room_history_incomplete");
    for (const row of result.data as RoomRow[]) {
      const r = toRoom(row);
      if (r && r.market === market && r.at <= now) rooms.push(r);
    }
  }
  return rooms;
}

/** Raeume der Karten. windowMs: Untergrenze fuer status_at (Standard 30 Tage; Kartenweg 31 Tage, CARD_SCOPE_WINDOW_MS). */
export async function pageRooms(sb: SupabaseClient, market: ZoeMarket, profiles: ZoeProfile[], now: number, windowMs = month) {
  const visible = profiles.filter(p => p.market === market);
  const [team, scouts] = await Promise.all([
    roomsFor(sb, market, "handle", [...new Set(visible.filter(p => p.own).map(p => p.handle.toLowerCase()))], now, windowMs),
    roomsFor(sb, market, "creator_id", [...new Set(visible.filter(p => !p.own).map(p => p.id))], now, windowMs),
  ]);
  return [...team, ...scouts];
}

// Ausschliesslich die sichtbaren, bereits geprueft freien Kandidaten. Das erste
// belegte Datum und die Zuschauer-Stichprobe stammen aus denselben Raeumen.
export async function loadBeobachtet(sb: SupabaseClient, market: ZoeMarket, profiles: ZoeProfile[],
  freeIds: ReadonlySet<string>, now: number): Promise<Map<string, ZoeBeobachtet>> {
  const ids = [...new Set(profiles.filter(p => !p.own && p.market === market && p.id && freeIds.has(p.id)).map(p => p.id))];
  const stats = new Map<string, { seit: number; lives: number; sum: number; samples: number }>();
  let rows = 0, requests = 0;
  for (let i = 0; i < ids.length; i += ROOM_GROUP) {
    const group = ids.slice(i, i + ROOM_GROUP);
    // A1-Folge: Keyset nach id. Grenzen wie bisher: hoechstens 10 Anfragen und 5000 Zeilen insgesamt,
    // darueber keine Teilstatistik. first_seen_at aendert sich nicht -> keine zweite Lesung noetig.
    const result = hoechstens(await readKeyset((after, size) => {
      if (++requests > 10) throw new Error("history_read_limit");
      return nachSchluessel(sb.from("live_rooms").select("id,market,creator_id,room_id,viewers_now,first_seen_at,measured_at")
        .eq("market", market).in("source", ["scout_feed", "room_ws"]).in("creator_id", group)
        .lte("first_seen_at", iso(now)), "id", after, size);
    }, "id", { max: 5000 - rows }), 5000 - rows);
    if (!result.data) throw new Error("history_read_failed");
    rows += result.data.length;
    for (const r of result.data as RoomRow[]) {
      if (r.market !== market || !r.creator_id || !group.includes(r.creator_id) || !r.first_seen_at) continue;
      const at = Date.parse(r.first_seen_at);
      if (!Number.isFinite(at) || at > now) continue;
      const t = stats.get(r.creator_id) ?? { seit: at, lives: 0, sum: 0, samples: 0 };
      t.seit = Math.min(t.seit, at);
      t.lives++;
      // Die Erstsichtung belegt den Raum, aber nicht die Zeit der Zuschauermessung.
      const measured = r.measured_at ? Date.parse(r.measured_at) : NaN;
      const v = r.viewers_now;
      if (Number.isFinite(measured) && measured <= now && typeof v === "number" && Number.isFinite(v) && v >= 0) {
        t.sum += v;
        t.samples++;
      }
      stats.set(r.creator_id, t);
    }
  }
  const out = new Map<string, ZoeBeobachtet>();
  for (const [id, t] of stats) {
    out.set(id, { seit: t.seit, lives: t.lives, avgZuschauer: t.samples ? Math.round(t.sum / t.samples) : null });
  }
  return out;
}

// Separate from current-room filters, alerts and eligibility. Use a single bounded
// time interval so an older event cannot become a new notification.
/** Hotfix 7.1.9 (Codex-P2): Obergrenze der 30-Tage-Historie je Abfrage; darueber nur das aktuelle Fenster. */
export const HISTORY_MAX_EVENTS = 3000;
/** KARTENHISTORIE (00, Pruefer B P2-1): hoechstens 12 Gruppen zu 128 Raum-IDs = 1.536 Raeume (48 Karten x 32).
 * Darueber bleibt der bisherige Hinweis (keine Teilmenge als vollstaendig). Die 3.000 Ereignisse gelten fuer
 * die Summe aller Gruppen, gemessen an der Kopfzaehlung UND an der ersten Leseseite je Gruppe. */
export const CARD_HISTORY_MAX_GROUPS = 12;
export const CARD_HISTORY_MAX_ROOMS = CARD_HISTORY_MAX_GROUPS * EVENT_ROOM_GROUP;
/** Lesebudget im Kartenweg (durchgesetzt in readMarkedEvents): je Gruppe eine Seite plus hoechstens
 * ceil(3.000 / 1.000) Folgeseiten; kuerzere PostgREST-Seiten ueber dem Budget -> unvollstaendig. */
// A1-Folge (Keyset): je Gruppe zusaetzlich eine leere Endseite (Ende erst bei leerer Seite, PostgREST
// kann kuerzer als angefragt liefern) -> 2 je Gruppe + volle Seiten fuer hoechstens 3.000 Ereignisse
export const cardReadBudget = (groups: number) => 2 * groups + Math.ceil(HISTORY_MAX_EVENTS / 1000);
/** Ereignis-Abfragen im Kartenweg hoechstens: Zaehlungen + Lesebudget (12 + 27 = 39, seit Keyset). Watchlist-Pruefung
 * (activeWatch, je 100 Supporter eine Abfrage, hoechstens 30) und Raumabfragen (pageRooms) kommen hinzu. */
export const CARD_HISTORY_MAX_QUERIES = CARD_HISTORY_MAX_GROUPS + cardReadBudget(CARD_HISTORY_MAX_GROUPS);
/** Raumfenster des Kartenwegs (Pruefer A P3-1/P3-2, Codex P1): 30 Tage + 1 Tag, damit ein Raum, dessen letzte
 * Statusmeldung knapp vor dem 30-Tage-Fenster liegt, mit seinen Ereignissen im Fenster mitkommt. */
export const CARD_SCOPE_WINDOW_MS = month + 86400000;

// Nur den fehlenden Randtag laden. Die inklusive Grenze vermeidet Luecken bei
// Submillisekunden. Bei Ueberlappung hat die bereits geladene Raumzeile Vorrang.
export async function cardScopeRooms(sb: SupabaseClient, market: ZoeMarket, profiles: ZoeProfile[],
  now: number, recent: LiveRoom[]): Promise<LiveRoom[]> {
  const older = await pageRooms(sb, market, profiles, now - month, CARD_SCOPE_WINDOW_MS - month);
  const scope = new Map(older.map(r => [r.room, r]));
  for (const r of recent) if (r.market === market) scope.set(r.room, r);
  return [...scope.values()];
}

/** Frist des Kartenwegs im Server (Pruefer B P2-2): Promise.race begrenzt nur die Wartezeit, danach bisheriger
 * Hinweis. Laufende Abfragen werden nicht abgebrochen; deadlineClient verhindert nur neue. */
export const CARD_HISTORY_TIMEOUT_MS = 3000;

/** Codex P3 / Pruefer B P3-1: nach Ablauf der Frist startet der Kartenweg keine neue Abfrage mehr
 * (laufende enden von selbst). Jeder from()-Aufruf nach der Frist wirft "card_history_timeout". */
export function deadlineClient(sb: SupabaseClient, deadline: number, clock: () => number = Date.now): SupabaseClient {
  return { from: (table: string) => {
    if (clock() > deadline) throw new Error("card_history_timeout");
    const q = sb.from(table);
    return { select: (columns: string, options?: { count?: "exact"; head?: boolean }) => {
      if (clock() > deadline) throw new Error("card_history_timeout");
      return q.select(columns, options).retry(false);
    } };
  } } as unknown as SupabaseClient;
}

/** Hoechstens `limit` gleichzeitige Aufgaben, Ergebnis in Eingabereihenfolge. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => PromiseLike<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) { const k = next++; out[k] = await fn(items[k]); }
  }));
  return out;
}

/** Teilfehler-Text: "Karten 30 Tage" nur, wenn der Kartenweg fuer die ganze Seite gelang; Karten ohne Zuordnung
 * wegen Mehrdeutigkeit werden genannt. */
export function historyHint(reason: string, cardOk: boolean, ambiguous: number): string {
  if (reason !== "support_history_too_large") return "Supporter-Historie";
  if (!cardOk) return "Supporter-Historie (über 3.000 Ereignisse, nur aktuelles 6-Std.-Fenster)";
  return ambiguous > 0
    ? "Supporter-Übersicht (nur 6 Std., Karten 30 Tage außer " + ambiguous + " mehrdeutigen Karten)"
    : "Supporter-Übersicht (nur 6 Std., Karten 30 Tage)";
}

export async function supporterHistory(sb: SupabaseClient, market: ZoeMarket, data: LiveData, now: number, page?: LiveRoom[]) {
  const boundary = now - 6 * 3600000;
  // Erst zaehlen (nur Kopf), dann lesen: kein unbegrenzter Vollabruf bei wachsendem Bestand
  // Bei grossem Markt nur die geladenen Karten auswerten. Keine Teilliste als Marktstatistik.
  const scope = page && new Set(page.filter(r => r.market === market).map(r => r.room));
  if (scope && !scope.size) throw new Error("support_history_incomplete");
  // 00: feste Obergrenze VOR jeder Abfrage; Gruppen zu ROOM_GROUP statt einer einzigen Gruppe zu 32
  if (scope && scope.size > CARD_HISTORY_MAX_ROOMS) throw new Error("support_history_too_large");
  const onlyRooms = scope && [...scope].sort();
  const groups: (string[] | undefined)[] = [];
  if (onlyRooms) for (let i = 0; i < onlyRooms.length; i += EVENT_ROOM_GROUP) groups.push(onlyRooms.slice(i, i + EVENT_ROOM_GROUP));
  else groups.push(undefined);
  // Pruefer B P3-3: Kopfzaehlungen hoechstens EVENT_READ_PARALLEL gleichzeitig
  const heads = await mapLimit(groups, EVENT_READ_PARALLEL, (g) => {
    const countQuery = sb.from("live_room_events").select("event_id", { count: "exact", head: true })
      .eq("supporter_marked", true).eq("market", market)
      .gte("occurred_at", iso(now - month)).lt("occurred_at", iso(boundary));
    if (g) countQuery.in("room_id", g);
    return countQuery;
  });
  let total = 0;
  for (const head of heads) {
    if (head.error || typeof head.count !== "number" || !Number.isSafeInteger(head.count) || head.count < 0) {
      throw new Error("support_history_incomplete");
    }
    total += head.count;
  }
  // Summe aller Gruppen (00): sonst koennte jede Gruppe knapp unter der Grenze liegen
  if (total > HISTORY_MAX_EVENTS) throw new Error("support_history_too_large");
  // Die Grenze selbst gehoert bereits zum aktuellen Fenster (gte).
  // Marktweg und Kartenweg: Summe auch an der ersten Leseseite (Nachlieferung); Kartenweg zusaetzlich mit Lesebudget
  const events = await readMarkedEvents(sb, iso(now - month), iso(boundary), market, "error", "exclusive", onlyRooms,
    { maxTotal: HISTORY_MAX_EVENTS, ...(onlyRooms ? { maxReads: cardReadBudget(groups.length), watchParallel: EVENT_READ_PARALLEL } : {}) });
  if (!events.data) {
    throw new Error((events.error as { code?: string } | null)?.code === "history_too_large"
      ? "support_history_too_large" : "support_history_incomplete");
  }
  const rows = [
    ...data.events.filter(e => e.market === market && (!scope || scope.has(e.room_id))),
    ...(events.data as LiveData["events"]).filter(e => Date.parse(e.occurred_at) < boundary),
  ];
  // 00: Zuordnung wie im bisherigen Weg (aktuelle Raeume + Raeume MIT Ereignis). Raeume der Seite ohne Ereignis
  // kommen nicht hinzu, sonst koennte ein fremder Raum mit gleichem Handle eine Karte mehrdeutig machen.
  const rooms = new Map(data.rooms.filter(r => r.market === market).map(r => [r.room, r]));
  const pageMap = new Map((page ?? []).filter(r => r.market === market).map(r => [r.room, r]));
  let missing = [...new Set(rows.map(e => e.room_id).filter(id => !rooms.has(id)))];
  for (const id of missing) { const r = pageMap.get(id); if (r) rooms.set(id, r); }
  missing = missing.filter(id => !rooms.has(id));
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
  // AGENTURBELEG-1305: nur eine stabile Watchlist-ID, deren supporter_id (sec_uid) AKTUELL als eigener Creator
  // belegt ist (agencyEvidence), ist Beleg. data.roster (auch Handle aus der Monatsquelle) reicht nicht.
  // HISTORIE-AGENTUR-1100: Die Agenturangabe ist optional. Faellt die Abfrage aus (Ausnahme oder Fehlerobjekt),
  // bleibt die Historie erhalten, es wird keine Agentur behauptet, und agencyMissing meldet den Teilfehler.
  // Die Aktivpruefung der Markierung (readMarkedEvents) bleibt zwingend und stoppt die Historie weiterhin.
  let agencyMissing = false;
  const members = agencyEvidence(data, now);
  if (members.size) {
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100);
      let result;
      try {
        result = await sb.from("recruit_watchlist").select("id,supporter_id", { count: "exact" }).in("id", part);
      } catch {
        agencyMissing = true;
        continue;
      }
      if (result.error || !completeWatchBatch(part, result.data, result.count)) { agencyMissing = true; continue; }
      for (const w of result.data ?? []) {
        if (members.has(w.supporter_id)) agencies.set("wl:" + w.id, "ZOE Star Agency");
      }
    }
  }
  return { att, agencies, agencyMissing, marks: markingsFor(att, market, agencies), rooms: [...rooms.values()] };
}
