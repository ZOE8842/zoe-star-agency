// Supporter 1.4 · Zuordnung markierter Geschenkereignisse (20.12.2026, Aura, Agent 04).
//
// Reine Funktionen OHNE Imports. So laden die Tests die Datei ohne Build
// (tests/supporter.test.cjs, gleiches Muster wie tests/zoe-ui-adapter.test.cjs),
// und Server wie Browser nutzen dieselben Typen.
//
// Quelle: public.live_room_events (Migration 0068), gefuellt vom Haupt-PC
// (live_raster_sync.py, Raumverbindung). Der Empfaenger steht dort nur als
// Rolle host / guest / unknown. Daraus folgen die Regeln:
//
//   * Zugeordnet wird ein Geschenk NUR, wenn recipient_role = "host" ist UND
//     der Raum eine stabile Creator-ID (sec_uid) hat. Dann ist "wem" der Host.
//   * "guest" heisst: an einen Gast im Raum, dessen ID nicht gespeichert ist.
//     Das wird NIE dem Host zugerechnet, nur als Zahl "nicht zugeordnet" gezeigt.
//   * "unknown" (leerer Empfaenger) ebenso: nie automatisch Host.
//   * Nur abgeschlossene Serien (final), nur markierte Supporter, nur mit
//     stabiler Ereignis-ID, gueltigem Zeitpunkt und Menge > 0.
//   * Jedes Ereignis zaehlt einmal (Schluessel Markt + Ereignis-ID).
//   * Anwesenheit (kind = "visit") ist KEIN Geschenk und wird getrennt gefuehrt.
//   * Agenturbindung wird nie aus einem Geschenk abgeleitet. Ohne bestaetigte
//     Quelle steht dort "Daten fehlen".
//   * Wert: das Feld diamonds ist Anzahl x Katalogpreis des Geschenks, keine
//     bestaetigte Gutschrift beim Creator. Es wird nur mit dieser Kennzeichnung
//     gezeigt, und nur bei live empfangenen Ereignissen (realtime).
//   * Supporter erscheinen nur als Markierung (Label oder Hash), nie mit Klarnamen.

export type SupportMarket = "DE" | "FR";
export type SupportRole = "host" | "guest" | "unknown";

// Rohzeile aus live_room_events (nur die gelesenen Spalten)
export interface SupportEventRow {
  market: string;
  room_id: string;
  event_id: string;
  kind: string;
  occurred_at: string | null;
  recipient_role: string | null;
  gift_name: string | null;
  gift_count: number | null;
  diamonds: number | null;
  final: boolean | null;
  realtime: boolean | null;
  supporter_ref: string | null;
  supporter_marked?: boolean | null;
}

// Raum aus live_rooms: wem gehoert der Raum, seit wann laeuft er
export interface SupportRoom {
  market: string;
  room: string;
  creatorId: string | null; // sec_uid oder null (Identitaet offen)
  handle: string;
  start: number | null; // ms, null = unbekannt
  // Abgleich 1.7 (03/04/12): Host im Bestand? "master" = Masterliste, "team" = eigener
  // Creator, null = unbekannter Host (nur Hinweis, nie ins freie Raster aus diesem Grund)
  known?: "master" | "team" | null;
}

export interface SupportGift {
  eventId: string;
  market: SupportMarket;
  room: string;
  at: number;
  supporterRef: string;
  supporter: string; // Anzeige ohne Klarnamen
  recipientId: string; // sec_uid des Hosts
  recipientHandle: string;
  recipientKnown: "master" | "team" | null; // null = unbekannter Host
  giftName: string | null; // null = Name nicht uebermittelt
  count: number;
  // Katalogwert in Diamanten, nur bei live empfangenen Ereignissen, sonst null
  catalogDiamonds: number | null;
  realtime: boolean;
  source: string;
}

export interface SupportVisit {
  eventId: string;
  market: SupportMarket;
  room: string;
  at: number;
  supporterRef: string;
  supporter: string;
  hostId: string | null; // Raum-Host (nur Ort der Anwesenheit, kein Geschenk)
  hostHandle: string;
}

export type SkipReason =
  | "guest" // an Gast ohne ID
  | "unknown" // Empfaenger leer
  | "host_without_id" // Host-Rolle, aber Raum ohne sec_uid
  | "open_series" // Serie nicht abgeschlossen
  | "not_marked"
  | "invalid" // fehlende/kaputte Pflichtfelder
  | "duplicate"
  | "conflict" // gleiche Ereignis-ID mit abweichendem Inhalt (Regel aus CODE_04)
  | "before_start"
  | "future"
  | "room_unknown";

// Weg A (Entscheidung Nesip 22.12.2026): Geschenk eines markierten Supporters in einem Raum,
// Empfaenger aber nicht belegt (recipient_role "unknown" oder Host ohne stabile ID).
// Nie einem Creator zugeordnet; Anzeige "hat im Raum von @Y geschenkt, Empfaenger nicht belegt".
export interface SupportRoomGift {
  eventId: string;
  market: SupportMarket;
  room: string;
  at: number;
  supporterRef: string;
  supporter: string;
  roomHandle: string; // Host des Raums, nur Ort
  roomCreatorId: string | null; // stabile ID des Raums, falls vorhanden (nur fuer die Zuordnung zum Profil des Raums)
  roomKnown: "master" | "team" | null;
  giftName: string | null;
  count: number;
  realtime: boolean;
  source: string;
}

export interface Attribution {
  gifts: SupportGift[];
  visits: SupportVisit[];
  // pro Raum: Geschenke, die bewusst NICHT zugeordnet wurden (Gast/unbekannt)
  unassignedByRoom: Map<string, { guest: number; unknown: number; hostWithoutId: number }>;
  roomGifts: SupportRoomGift[]; // Weg A: Empfaenger nicht belegt, neueste zuerst
  skipped: Record<SkipReason, number>;
}

// Gleiche Regeln wie in Migration 0068 (event_id, supporter_ref) bzw. live_decisions
const EVENT_ID_RE = /^[A-Za-z0-9:_.-]{3,200}$/;
const REF_RE = /^[a-z0-9:_-]{4,80}$/;
const SEC_UID_RE = /^[A-Za-z0-9_.-]{1,128}$/;
const MAX_FUTURE_MS = 2 * 60_000; // Uhrabweichung Haupt-PC (Hotfix 7.1.10: gleich der Route, Pruefer B)

export const SUPPORT_SOURCE_LIVE = "Raumverbindung Haupt-PC (live)";
export const SUPPORT_SOURCE_LATE = "Raumverbindung Haupt-PC (Nachlauf)";
export const CATALOG_UNIT = "Diamanten Katalogwert";

export function roomKey(market: string, room: string): string {
  return `${market}:${room}`;
}

export function isStableCreatorId(id: unknown): id is string {
  // "open:..." und "bs:..." sind Platzhalter, keine stabile ID
  return typeof id === "string" && SEC_UID_RE.test(id) && !/^(open|bs):/.test(id) && !id.includes(":");
}

// Anzeige eines markierten Supporters: Label oder kurzer Hash, nie Klarname
export function supporterLabel(ref: string): string {
  // "wl:<id>" = Eintrag der Supporter-Watchlist (0069), vom Dienst mit --supporter-gifts
  if (/^wl:[0-9]{1,18}$/.test(ref)) return "Watchlist #" + ref.slice(3);
  if (ref.startsWith("m:")) return "Markiert " + ref.slice(2, 22);
  return "Markiert #" + ref.replace(/^[a-z]+:/, "").slice(0, 6);
}

function toMs(v: string | null): number | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

function asMarket(m: string): SupportMarket | null {
  return m === "DE" || m === "FR" ? m : null;
}

function emptySkipped(): Record<SkipReason, number> {
  return {
    guest: 0, unknown: 0, host_without_id: 0, open_series: 0, not_marked: 0,
    invalid: 0, duplicate: 0, conflict: 0, before_start: 0, future: 0, room_unknown: 0,
  };
}

export function attributeEvents(rows: SupportEventRow[], rooms: SupportRoom[], now: number): Attribution {
  const roomBy = new Map<string, SupportRoom>();
  for (const r of rooms) roomBy.set(roomKey(r.market, r.room), r);
  const skipped = emptySkipped();
  const gifts: SupportGift[] = [];
  const visits: SupportVisit[] = [];
  const unassignedByRoom: Attribution["unassignedByRoom"] = new Map();
  const roomGifts: SupportRoomGift[] = [];
  const seen = new Set<string>();

  // Abgeschlossene Serien zuerst, damit bei doppelter Ereignis-ID die finale Meldung gewinnt
  const sorted = [...rows].sort((a, b) => Number(b.final === true) - Number(a.final === true));

  // Widerspruch: dieselbe Ereignis-ID kommt abgeschlossen mit unterschiedlichem Inhalt.
  // Dann ist keine Meldung belegt, das Ereignis faellt ganz weg (wie CODE_04 signature()).
  const sig = (e: SupportEventRow) =>
    JSON.stringify([e.room_id, e.supporter_ref, e.recipient_role, e.kind, e.gift_name, e.gift_count,
      e.diamonds, e.occurred_at, e.realtime, e.supporter_marked !== false]);
  const finalSig = new Map<string, string>();
  const conflicted = new Set<string>();
  for (const e of sorted) {
    if (e.final !== true || typeof e.event_id !== "string") continue;
    const k = e.market + ":" + e.event_id;
    const prev = finalSig.get(k);
    if (prev === undefined) finalSig.set(k, sig(e));
    else if (prev !== sig(e)) conflicted.add(k);
  }

  for (const e of sorted) {
    const market = asMarket(e.market);
    const at = toMs(e.occurred_at);
    if (
      !market ||
      typeof e.room_id !== "string" || !e.room_id ||
      typeof e.event_id !== "string" || !EVENT_ID_RE.test(e.event_id) ||
      at === null ||
      typeof e.supporter_ref !== "string" || !REF_RE.test(e.supporter_ref)
    ) {
      skipped.invalid++;
      continue;
    }
    if (e.supporter_marked === false) {
      skipped.not_marked++;
      continue;
    }
    const dedupe = market + ":" + e.event_id;
    if (conflicted.has(dedupe)) {
      if (!seen.has(dedupe)) skipped.conflict++;
      seen.add(dedupe);
      continue;
    }
    if (seen.has(dedupe)) {
      skipped.duplicate++;
      continue;
    }
    const room = roomBy.get(roomKey(market, e.room_id));
    if (!room) {
      skipped.room_unknown++;
      continue;
    }
    if (at > now + MAX_FUTURE_MS) {
      skipped.future++;
      continue;
    }
    if (room.start !== null && at < room.start) {
      skipped.before_start++;
      continue;
    }

    if (e.kind === "visit") {
      seen.add(dedupe);
      visits.push({
        eventId: e.event_id,
        market,
        room: e.room_id,
        at,
        supporterRef: e.supporter_ref,
        supporter: supporterLabel(e.supporter_ref),
        hostId: isStableCreatorId(room.creatorId) ? room.creatorId : null,
        hostHandle: room.handle,
      });
      continue;
    }
    if (e.kind !== "gift") {
      // agency_hint u. a.: kein Geschenk, keine Zurechnung
      skipped.invalid++;
      continue;
    }
    if (e.final !== true) {
      skipped.open_series++;
      continue;
    }
    if (typeof e.gift_count !== "number" || !Number.isSafeInteger(e.gift_count) || e.gift_count <= 0) {
      skipped.invalid++;
      continue;
    }
    seen.add(dedupe);

    const k = roomKey(market, e.room_id);
    const role: SupportRole = e.recipient_role === "host" ? "host" : e.recipient_role === "guest" ? "guest" : "unknown";
    const hostOk = role === "host" && isStableCreatorId(room.creatorId);
    if (!hostOk) {
      const u = unassignedByRoom.get(k) ?? { guest: 0, unknown: 0, hostWithoutId: 0 };
      if (role === "guest") {
        u.guest++;
        skipped.guest++;
      } else if (role === "host") {
        u.hostWithoutId++;
        skipped.host_without_id++;
      } else {
        u.unknown++;
        skipped.unknown++;
      }
      unassignedByRoom.set(k, u);
      // Weg A: unbekannter Empfaenger bzw. Host ohne stabile ID -> im Raum geschenkt, nicht zugeordnet.
      // Ein erkennbarer Gast bleibt nur Zahl.
      if (role !== "guest") {
        const rt = e.realtime === true;
        roomGifts.push({
          eventId: e.event_id,
          market,
          room: e.room_id,
          at,
          supporterRef: e.supporter_ref,
          supporter: supporterLabel(e.supporter_ref),
          roomHandle: room.handle,
          roomCreatorId: isStableCreatorId(room.creatorId) ? room.creatorId : null,
          roomKnown: room.known ?? null,
          giftName: typeof e.gift_name === "string" && e.gift_name.trim() ? e.gift_name.trim().slice(0, 64) : null,
          count: e.gift_count,
          realtime: rt,
          source: rt ? SUPPORT_SOURCE_LIVE : SUPPORT_SOURCE_LATE,
        });
      }
      continue;
    }
    const realtime = e.realtime === true;
    const dia = e.diamonds;
    gifts.push({
      eventId: e.event_id,
      market,
      room: e.room_id,
      at,
      supporterRef: e.supporter_ref,
      supporter: supporterLabel(e.supporter_ref),
      recipientId: room.creatorId as string,
      recipientHandle: room.handle,
      recipientKnown: room.known ?? null,
      giftName: typeof e.gift_name === "string" && e.gift_name.trim() ? e.gift_name.trim().slice(0, 64) : null,
      count: e.gift_count,
      catalogDiamonds:
        realtime && typeof dia === "number" && Number.isSafeInteger(dia) && dia >= 0 ? dia : null,
      realtime,
      source: realtime ? SUPPORT_SOURCE_LIVE : SUPPORT_SOURCE_LATE,
    });
  }
  gifts.sort((a, b) => b.at - a.at || (a.eventId < b.eventId ? -1 : 1));
  visits.sort((a, b) => b.at - a.at || (a.eventId < b.eventId ? -1 : 1));
  roomGifts.sort((a, b) => b.at - a.at || (a.eventId < b.eventId ? -1 : 1));
  return { gifts, visits, unassignedByRoom, roomGifts, skipped };
}

// R2 §3 (Agent 04): Zustand der Glocke mit belegtem Grund.
// nicht_verbunden = LIVE-Daten nicht lesbar; nicht_scharf = Hinweise (live_alert_settings.armed_at)
// nicht freigegeben; aktiv = scharf. Daneben die tatsaechlich gelieferten markierten Ereignisse im
// Datenfenster des Marktes (abgeschlossene Geschenke, Besuche) und der Zustand der Raumverbindung.
export interface ZoeAlertState {
  state: "nicht_verbunden" | "nicht_scharf" | "aktiv";
  roomWs: string | null; // Zustand der Raumverbindung im Markt ("ok", "stale", ...)
  gifts: number; // abgeschlossene, markierte Geschenke im Datenfenster (alle Rollen)
  visits: number; // markierte Besuche im Datenfenster
}

export function alertState(
  connected: boolean,
  armedAt: number | null,
  roomWs: string | null,
  rows: SupportEventRow[],
  market: string,
  now: number,
): ZoeAlertState {
  const m = rows.filter((e) => e.market === market);
  const gifts = new Set(m.filter((e) => e.kind === "gift" && e.final === true).map((e) => e.event_id)).size;
  const visits = new Set(m.filter((e) => e.kind === "visit").map((e) => e.event_id)).size;
  // Codex P2: Zeitpunkt in der Zukunft gilt wie supporterAlerts als nicht scharf
  const scharf = armedAt !== null && Number.isSafeInteger(armedAt) && armedAt <= now;
  const state = !connected ? "nicht_verbunden" : scharf ? "aktiv" : "nicht_scharf";
  return { state, roomWs, gifts, visits };
}

// ── Anzeige je Creator ──────────────────────────────────────────────────────

export interface ZoeSupportGift {
  eventId: string;
  room: string; // Raum-ID (Text)
  at: string; // ISO
  supporter: string;
  recipient: string; // @handle des Empfaengers (Host)
  gift: string | null;
  count: number;
  value: number | null; // Katalogwert, null = kein belastbares Feld
  unit: string;
  source: string;
}

export interface ZoeSupportVisit {
  at: string;
  supporter: string;
}

export interface ZoeSupport {
  state: "ok" | "missing"; // missing = Quelle nicht lesbar, also "Daten fehlen"
  gifts: ZoeSupportGift[]; // neueste zuerst
  giftTotal: number; // alle zugeordneten Geschenkereignisse (vor Kuerzung)
  supporters: number; // verschiedene markierte Supporter mit Geschenk an diesen Creator
  visits: ZoeSupportVisit[]; // Anwesenheit, getrennt, hoechstens 10
  visitTotal: number;
  unassigned: { guest: number; unknown: number; hostWithoutId: number }; // im Raum dieses Creators
  // Weg A: im Raum dieses Creators geschenkt, Empfaenger nicht belegt (hoechstens 20, neueste zuerst)
  inRoom: ZoeSupportRoomGift[];
  inRoomTotal: number;
  agency: string | null; // nie aus Geschenken abgeleitet; ohne bestaetigte Quelle null
  checkedAt: string; // Zeitpunkt der Auswertung
}

export interface ZoeSupportRoomGift {
  eventId: string;
  at: string;
  supporter: string;
  room: string;
  roomHandle: string; // "@handle" des Raum-Hosts, nur Ort
  gift: string | null;
  count: number;
  source: string;
}

export const MAX_GIFTS = 20;
export const MAX_VISITS = 10;

// Block fuer einen Creator (sec_uid). rooms = Raeume dieses Creators im Markt.
export function supportFor(
  creatorId: string,
  market: SupportMarket,
  att: Attribution,
  creatorRooms: string[],
  now: number,
  agency: string | null = null,
): ZoeSupport {
  const gifts = att.gifts.filter((g) => g.market === market && g.recipientId === creatorId);
  const roomSet = new Set(creatorRooms);
  const visits = att.visits.filter((v) => v.market === market && roomSet.has(v.room) && v.hostId === creatorId);
  const unassigned = { guest: 0, unknown: 0, hostWithoutId: 0 };
  // Weg A: nur Raeume dieses Creators, Empfaenger nicht belegt (kein Zuordnungsanspruch)
  const inRoom = (att.roomGifts ?? []).filter((g) => g.market === market && roomSet.has(g.room));
  for (const r of roomSet) {
    const u = att.unassignedByRoom.get(roomKey(market, r));
    if (!u) continue;
    unassigned.guest += u.guest;
    unassigned.unknown += u.unknown;
    unassigned.hostWithoutId += u.hostWithoutId;
  }
  return {
    state: "ok",
    gifts: gifts.slice(0, MAX_GIFTS).map((g) => ({
      eventId: g.eventId,
      at: new Date(g.at).toISOString(),
      supporter: g.supporter,
      room: g.room,
      recipient: "@" + g.recipientHandle,
      gift: g.giftName,
      count: g.count,
      value: g.catalogDiamonds,
      unit: CATALOG_UNIT,
      source: g.source,
    })),
    giftTotal: gifts.length,
    supporters: new Set(gifts.map((g) => g.supporterRef)).size,
    visits: visits.slice(0, MAX_VISITS).map((v) => ({ at: new Date(v.at).toISOString(), supporter: v.supporter })),
    visitTotal: visits.length,
    unassigned,
    inRoom: inRoom.slice(0, MAX_GIFTS).map((g) => ({
      eventId: g.eventId,
      at: new Date(g.at).toISOString(),
      supporter: g.supporter,
      room: g.room,
      roomHandle: "@" + g.roomHandle,
      gift: g.giftName,
      count: g.count,
      source: g.source,
    })),
    inRoomTotal: inRoom.length,
    agency,
    checkedAt: new Date(now).toISOString(),
  };
}

export function missingSupport(now: number): ZoeSupport {
  return {
    state: "missing",
    gifts: [],
    giftTotal: 0,
    supporters: 0,
    visits: [],
    visitTotal: 0,
    unassigned: { guest: 0, unknown: 0, hostWithoutId: 0 },
    inRoom: [],
    inRoomTotal: 0,
    agency: null,
    checkedAt: new Date(now).toISOString(),
  };
}

// Kurzer Hinweis fuer die Kachel im Raster. Nur bei zugeordnetem Geschenk.
export function tileHint(s: ZoeSupport | null | undefined): string | null {
  if (!s || s.state !== "ok" || s.giftTotal === 0 || !s.gifts[0]) return null;
  const first = s.gifts[0].supporter;
  return s.supporters > 1 ? `${first} +${s.supporters - 1}` : first;
}

// ── Markierungen fuer den Filterdialog ──────────────────────────────────────

export interface ZoeMarkingRecipient {
  diamonds?: number | null;
  units?: number | null;
  handle: string; // @handle des Empfaengers (Host)
  known: "master" | "team" | null; // null = unbekannter Host: nur Hinweis
  gifts: number;
  lastAt: string;
}

export interface ZoeMarking {
  agency?: string;
  supporter: string;
  creatorsWithGift: number; // verschiedene Hosts mit zugeordnetem Geschenk
  gifts: number;
  // BESUCHE-1201: bis zu 20 neueste erfasste Eintritte (nur Handle bei stabiler Host-Zuordnung, sonst null; keine IDs)
  visitHistory?: { handle: string | null; at: string }[];
  visits: number; // Besuche (nur Eintritt belegt), getrennt
  lastAt: string | null;
  // Abgleich 1.7: Empfaengerhistorie (Supporter -> Empfaenger), neueste zuerst
  recipients: ZoeMarkingRecipient[];
  // Weg A: Raeume, in denen der Supporter geschenkt hat, Empfaenger nicht belegt (kein Empfaenger!)
  inRooms: ZoeMarkingRecipient[];
  roomGifts: number;
}

export function markingsFor(att: Attribution, market: SupportMarket, agencies = new Map<string, string>()): ZoeMarking[] {
  type Rec = { diamonds?: number | null; units?: number | null; handle: string; known: "master" | "team" | null; gifts: number; last: number };
  // Ereignisse und Stückzahlen getrennt zählen. Eine unsichere Summe bleibt unbekannt.
  const addGift = (r: Rec, count: number, at: number) => {
    r.gifts++;
    const units = (r.units ?? 0) + count;
    r.units = r.units === null || !Number.isSafeInteger(units) ? null : units;
    r.last = Math.max(r.last, at);
  };
  const seen = new Map<string, { handle: string | null; at: number }[]>();
  const by = new Map<string, { label: string; hosts: Set<string>; gifts: number; visits: number; last: number; rec: Map<string, Rec>; inr: Map<string, Rec>; rg: number }>();
  const get = (ref: string, label: string) => {
    let m = by.get(ref);
    if (!m) {
      m = { label, hosts: new Set(), gifts: 0, visits: 0, last: -Infinity, rec: new Map(), inr: new Map(), rg: 0 };
      by.set(ref, m);
    }
    return m;
  };
  for (const g of att.gifts) {
    if (g.market !== market) continue;
    const m = get(g.supporterRef, g.supporter);
    m.hosts.add(g.recipientId);
    m.gifts++;
    m.last = Math.max(m.last, g.at);
    const r = m.rec.get(g.recipientId) ?? { handle: "@" + g.recipientHandle, known: g.recipientKnown, gifts: 0, last: -Infinity };
    addGift(r, g.count, g.at);
    const total = (r.diamonds ?? 0) + (g.catalogDiamonds ?? 0);
    r.diamonds = r.diamonds === null || g.catalogDiamonds === null || !Number.isSafeInteger(total) ? null : total;
    m.rec.set(g.recipientId, r);
  }
  for (const g of att.roomGifts ?? []) {
    if (g.market !== market) continue;
    const m = get(g.supporterRef, g.supporter);
    m.rg++;
    m.last = Math.max(m.last, g.at);
    const key = g.roomCreatorId ?? "raum:" + g.room;
    const r = m.inr.get(key) ?? { handle: "@" + g.roomHandle, known: g.roomKnown, gifts: 0, last: -Infinity };
    addGift(r, g.count, g.at);
    m.inr.set(key, r);
  }
  for (const v of att.visits) {
    if (v.market !== market) continue;
    const m = get(v.supporterRef, v.supporter);
    m.visits++;
    m.last = Math.max(m.last, v.at);
    // attributeEvents liefert att.visits bereits nach Zeit absteigend (events.ts, visits.sort am Ende),
    // auch fuer aktuelles Fenster + 30-Tage-Historie (ein gemeinsamer Aufruf). Daher genuegen die ersten 20.
    // Handle nur mit stabiler Host-ID; ohne Zuordnung kein Handle (Raum-Handle kann wechseln/fremd sein)
    const list = seen.get(v.supporterRef) ?? [];
    if (list.length < 20) list.push({ handle: v.hostId && v.hostHandle ? "@" + v.hostHandle : null, at: v.at });
    seen.set(v.supporterRef, list);
  }
  const recent = (ref: string) => seen.get(ref)?.map((x) => ({ handle: x.handle, at: new Date(x.at).toISOString() }));
  return [...by.entries()]
    .map(([ref, m]) => ({
      ref,
      supporter: m.label,
      ...(agencies.has(ref) ? {agency: agencies.get(ref)} : {}),
      creatorsWithGift: m.hosts.size,
      gifts: m.gifts,
      visits: m.visits,
      ...(seen.has(ref) ? { visitHistory: recent(ref) } : {}),
      lastAt: Number.isFinite(m.last) ? new Date(m.last).toISOString() : null,
      roomGifts: m.rg,
      inRooms: [...m.inr.values()]
        .sort((a, b) => b.last - a.last || (a.handle < b.handle ? -1 : 1))
        .slice(0, 20)
        .map((r) => ({ units: r.units, handle: r.handle, known: r.known, gifts: r.gifts, lastAt: new Date(r.last).toISOString() })),
      recipients: [...m.rec.values()]
        .sort((a, b) => b.last - a.last || (a.handle < b.handle ? -1 : 1))
        .map((r) => ({ diamonds: r.diamonds, units: r.units, handle: r.handle, known: r.known, gifts: r.gifts, lastAt: new Date(r.last).toISOString() })),
    }))
    .sort((a, b) => b.gifts - a.gifts || b.visits - a.visits || (a.ref < b.ref ? -1 : 1))
    .map(({ ref: _ref, ...rest }) => rest);
}


// Pro Anfrage einmal aufteilen. Bei zwei LIVEs desselben Kontos darf der
// erste Raum keine Geschenk- oder Besuchsmarkierung im zweiten erzeugen.
export function roomAttribution(att: Attribution, market: SupportMarket) {
  const rooms = new Map<string, Attribution>();
  function bucket(room: string) {
    let entry = rooms.get(room);
    if (!entry) {
      entry = { ...att, gifts: [], visits: [], roomGifts: [] };
      rooms.set(room, entry);
    }
    return entry;
  }
  for (const gift of att.gifts) if (gift.market === market) bucket(gift.room).gifts.push(gift);
  for (const visit of att.visits) if (visit.market === market) bucket(visit.room).visits.push(visit);
  for (const rg of att.roomGifts ?? []) if (rg.market === market) bucket(rg.room).roomGifts.push(rg);
  return (room: string): Attribution | null =>
    rooms.get(room) ?? (att.unassignedByRoom.has(roomKey(market, room)) ? bucket(room) : null);
}
