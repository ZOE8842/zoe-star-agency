// Eingabe ausschließlich aus loadLiveData (supporter_marked=true) und
// select(...).scout. Der Server liefert weder Event-ID noch rohe Sender-ID.
import type { LiveData, LiveRoom } from "../live/data";
import type { Market, ScoutRow } from "../live/selection";

export type SupporterAlert = {
  creatorId: string;
  handle: string;
  supporter: string;
  giftName: string | null;
  count: number;
  at: number;
};

type Marked = LiveData["events"][number] & { supporter_marked?: boolean };
function display(ref: string | null): string | null {
  if (!ref) return null;
  // Supporter 1.4 (Agent 04): Watchlist-Eintrag aus dem Dienst (--supporter-gifts)
  if (/^wl:[0-9]{1,18}$/.test(ref)) return "Watchlist #" + ref.slice(3);
  if (ref.startsWith("m:")) {
    const name = ref.slice(2).trim().slice(0, 20);
    return name.length >= 2 ? "Markiert " + name : null;
  }
  const short = ref.replace(/^[a-z]+:/, "").slice(0, 6);
  return /^[a-zA-Z0-9_-]{6}$/.test(short) ? "Markiert #" + short : null;
}

// Die Historie zeigt nur vorhandene, eindeutig zugeordnete Markierungen.
// Kein zusätzlicher Abruf für ältere Treffer außerhalb des Ereignisfensters.
export function historySupporter(
  data: LiveData, market: Market, row: { room_id: unknown; event_id: unknown; creator_id: string },
  since: number, checked: number,
): string | undefined {
  if (typeof row.room_id !== "string" || !row.room_id.trim() ||
      typeof row.event_id !== "string" || !row.event_id.trim()) return;
  const rooms = data.rooms.filter(r => r.market === market && r.room === row.room_id);
  if (rooms.length !== 1 || rooms[0].id !== row.creator_id || rooms[0].row.is_team) return;
  const events: Marked[] = data.events.filter(e => e.market === market &&
    e.room_id === row.room_id && e.event_id === row.event_id);
  if (events.length !== 1) return;
  const e = events[0], at = Date.parse(e.occurred_at);
  if (e.kind !== "gift" || e.recipient_role !== "host" || e.final !== true ||
      e.realtime !== true || e.supporter_marked === false || !Number.isFinite(at) ||
      !Number.isFinite(rooms[0].start) || at < Math.max(since, rooms[0].start) || at > checked) return;
  return display(e.supporter_ref) ?? undefined;
}

function signature(e: Marked) {
  return JSON.stringify([e.supporter_ref, e.recipient_role, e.kind, e.gift_name,
    e.gift_count, e.occurred_at, e.realtime, e.supporter_marked !== false]);
}

// Anzeigeliste, keine Nachricht und keine neue Datenbankaktion.
// Frische und Einladbarkeit des Raums prüft die vorhandene select-Funktion.
// Nach dem neuesten Geschenk muss nochmals positiv geprüft worden sein.
export function supporterAlerts(
  data: LiveData,
  scout: readonly ScoutRow<LiveRoom>[],
  market: Market,
  now: number,
): SupporterAlert[] | null {
  const armed = data.armedAt;
  if (!data.connected || data.problem || armed === null || !Number.isSafeInteger(armed) ||
      !Number.isSafeInteger(now) || armed > now) return null;
  const rooms = new Map<string, ScoutRow<LiveRoom>>();
  for (const r of scout) {
    if (r.market !== market || !r.room || r.row.creator_id !== r.id || r.live !== true ||
        r.row.is_team || r.row.room_id !== r.room || r.row.market !== market ||
        !Number.isSafeInteger(r.checked) || r.checked > now || r.checked < r.start ||
        !Number.isSafeInteger(r.start)) continue;
    rooms.set(r.room, r);
  }
  // Ein Raum mit widersprüchlicher Zuordnung liefert keinen Host-Nachweis.
  for (const r of data.rooms) {
    const host = rooms.get(r.room);
    if (host && r.market === market && (r.id !== host.id || r.start !== host.start)) rooms.delete(r.room);
  }

  const events = new Map<string, Marked | null>();
  for (const e of data.events) {
    if (e.market !== market || !rooms.has(e.room_id) || !e.event_id?.trim() || e.final !== true) continue;
    const k = JSON.stringify([e.room_id, e.event_id]);
    const old = events.get(k);
    if (old === undefined) events.set(k, e);
    else if (old && signature(old) !== signature(e)) events.set(k, null);
  }

  const waiting = new Set<string>();
  const alerts: SupporterAlert[] = [];
  for (const e of events.values()) {
    if (!e || e.supporter_marked === false || e.kind !== "gift" || e.recipient_role !== "host" ||
        e.realtime !== true || e.gift_count === null || !Number.isSafeInteger(e.gift_count) || e.gift_count < 1) continue;
    const at = Date.parse(e.occurred_at);
    const r = rooms.get(e.room_id);
    const supporter = display(e.supporter_ref);
    if (!r || !supporter || !Number.isSafeInteger(at) || at < armed || at < r.start || at > now) continue;
    if (at > r.checked) {
      waiting.add(r.id);
      continue;
    }
    const handle = r.row.handle.trim().replace(/^@/, "");
    if (!/^[a-z0-9_][a-z0-9._]{0,22}[a-z0-9_]$/i.test(handle)) continue;
    alerts.push({ creatorId: r.id, handle, supporter, at, count: e.gift_count,
      giftName: e.gift_name?.trim().slice(0, 80) || null });
  }
  return alerts.filter(a => !waiting.has(a.creatorId)).sort((a,b) => b.at - a.at);
}
