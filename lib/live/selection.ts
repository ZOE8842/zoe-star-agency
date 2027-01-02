// LIVE-Raster · reine Auswahl-Logik (Port von ZOE-LIVE/selection.mjs, 19.12.2026)
//
// Nur serverseitig verwenden. Die Eingaben kommen aus vertrauenswuerdigen
// Server-Adaptern (Datenbank, Sync-Dienst), nie aus dem Browser.
// Alle Zeitstempel sind UTC-Millisekunden. Diese Datei hat bewusst KEINE
// Imports, damit Tests sie ohne Build direkt laden koennen
// (tests/live-selection.test.cjs, wie tests/portal-pause.test.cjs).
//
// Abweichungen gegenueber der Referenz (alle zusaetzlich, Referenzfaelle
// bleiben unveraendert gueltig):
//   * live kann null sein = Abfrage fehlgeschlagen oder Zustand unbekannt.
//     Solche Raeume landen in result.unclear und zaehlen NIE als offline.
//   * validateTake wirft TakeError mit einem Grund-Code statt Error.
//   * nextDecision bildet Gruen/Rot/Rueckgaengig mit Versionspruefung ab
//     (dieselbe Regel prueft die Datenbank-Funktion live_decide, 0068).

export type Market = "DE" | "FR";
export const MARKETS: readonly Market[] = ["DE", "FR"];

// Testwerte aus der Vorgabe (04-Scouting-LIVE.md): 90 s fuer den Raum,
// 5 min fuer die Einladbarkeitspruefung. Die Anzeige nutzt laengere Fristen,
// weil der Scout-Feed nur etwa alle 5 Minuten einen Stapel liefert.
export const REF_ROOM_TTL_MS = 90_000;
export const REF_CHECK_TTL_MS = 300_000;
export const BOARD_ROOM_TTL_MS = 360_000 - 1;
// Hotfix 7.1.4 (Befund Nesip 22.12. 13:45 "nichts funktioniert"): Der Scout-Feed ist eine
// Stichprobe (je 5 Min. nur ein Teil der Raeume), der Pruefdienst laeuft alle 10-20 Min.
// Mit 6 Min. Sichtung UND 5 Min. Pruefung war fast nie ein Creator zugleich frisch gesichtet
// und frisch geprueft -> 0 freie in der App trotz 18-23 freier je Lauf. Nur fuer die ANZEIGE:
//   * Sichtung gilt 15 Min. (Takt 5 Min. x Stichprobe), Pruefung 25 Min. (Takt bis 20 Min. + Puffer)
//   * Feed-Zustand gilt 11 Min. (ein ausgefallener Lauf macht nicht alles "unklar")
// Die neue ZOE-App bestätigt nach dem Anzeigestand. Standardweg (TAKE_*) und
// neue Prüfaufträge (BOARD_ROOM_TTL_MS) behalten ihre eigenen Fristen.
export const BOARD_SEEN_TTL_MS = 15 * 60_000;
export const BOARD_CHECK_TTL_MS = 25 * 60_000;
export const BOARD_FEED_TTL_MS = 11 * 60_000;
export const TAKE_ROOM_TTL_MS = 3 * 60_000;
export const CHECK_TTL_MS = 5 * 60_000;
// ZOE 1.4 (Update 1.1 Abschnitt 3): bei der Zuordnung (Gruen) hoechstens 3 min
// alte Bestaetigung; dieselbe Frist erzwingt live_decide ab Entwurf 0071 v1.1.
export const TAKE_CHECK_TTL_MS = 3 * 60_000;

export interface RoomRecord {
  id: string; // interne, unveraenderliche Creator-ID (live_creators.id)
  market: Market;
  room: string; // Raum-ID
  live: boolean | null; // true = laeuft, false = beendet, null = unbekannt/Fehler
  at: number; // Zeit der Statusmeldung
  start: number; // Sitzungsstart (oder erste Sichtung, falls Start unbekannt)
  diamonds?: number | null;
  ambiguous?: boolean;
  [extra: string]: unknown;
}

export interface CheckRecord {
  invitation?: "regular" | "premium";
  id: string;
  market: Market;
  room: string | null;
  eligible: boolean | null; // null = unbekannt oder Fehler
  at: number;
  ambiguous?: boolean;
  // Einladungsart aus der Prüfzeile (reason enthält "zoe:invite:regular|premium"), sonst fehlt das Feld
  invite?: "regular" | "premium";
}

/** Einladungsart aus dem reason-Text einer Prüfzeile; nur die feste Marke zählt, sonst null. */
export function inviteAusReason(reason: unknown): "regular" | "premium" | null {
  if (typeof reason !== "string") return null;
  const m = /(?:^|\s)zoe:invite:(regular|premium)(?=\s|$)/.exec(reason);
  return m ? (m[1] as "regular" | "premium") : null;
}

export interface SelectInput<R extends RoomRecord = RoomRecord> {
  market: Market;
  rooms: R[];
  checks: CheckRecord[];
  master: Set<string>;
  roster: Map<string, Market>;
  decided: Set<string>;
  blocked: Set<string>;
  now: number;
  roomTTL?: number;
  checkTTL?: number;
  // C2: Geprüfte Räume ohne gültige aktuelle Quelle getrennt halten.
  nurFreiKandidaten?: boolean;
}

export type ScoutRow<R extends RoomRecord = RoomRecord> = R & { checked: number };

export interface SelectResult<R extends RoomRecord = RoomRecord> {
  scout: ScoutRow<R>[]; // frisch als einladbar geprueft
  team: R[]; // eigene Creator in diesem Markt, ohne Verfuegbarkeitsfilter
  pending: R[]; // Masterliste, Pruefung offen/alt/unklar
  unclear: R[]; // Status unbekannt oder Abfrage fehlgeschlagen
  // ANZEIGE-0632 (nur mit nurFreiKandidaten): positiv geprueft, aber kein Kandidat fuer "geprueft frei"
  keinKandidat?: ScoutRow<R>[];
}

const key = (...parts: unknown[]) => JSON.stringify(parts);

function recent(at: unknown, now: number, ms: number): boolean {
  return typeof at === "number" && Number.isSafeInteger(at) && at <= now && now - at <= ms;
}

function required(x: unknown): x is string {
  return typeof x === "string" && x.trim().length > 0;
}

// Neueste Zeile je Schluessel. Zwei verschiedene Zeilen mit gleicher Zeit
// gelten als widerspruechlich und werden gesperrt (fail-closed).
function latest<T extends { at: number }>(records: T[], getKey: (row: T) => string): Map<string, T> {
  const out = new Map<string, T>();
  for (const row of records) {
    if (!Number.isSafeInteger(row.at)) throw new Error("Invalid timestamp");
    const k = getKey(row);
    const prev = out.get(k);
    if (!prev || prev.at < row.at) out.set(k, row);
    else if (prev.at === row.at && JSON.stringify(prev) !== JSON.stringify(row)) {
      out.set(k, { at: row.at, ambiguous: true } as unknown as T);
    }
  }
  return out;
}

export function select<R extends RoomRecord>(input: SelectInput<R>, app: "zoe" | "standard" = "standard"): SelectResult<R> {
  const { market, rooms, checks, master, roster, decided, blocked, now } = input;
  const roomTTL = input.roomTTL ?? REF_ROOM_TTL_MS;
  const checkTTL = input.checkTTL ?? REF_CHECK_TTL_MS;
  if (!MARKETS.includes(market) || !Number.isSafeInteger(now)) throw new Error("market or time");
  const free = latest(checks.filter((c) => c.market === market), (c) => c.id);
  const active = latest(rooms.filter((s) => s.market === market), (r) => r.id);
  const result: SelectResult<R> = { scout: [], team: [], pending: [], unclear: [] };
  const anzeige = input.nurFreiKandidaten === true;
  if (anzeige) result.keinKandidat = [];
  for (const s of active.values()) {
    if (s.ambiguous || !required(s.id) || !required(s.room) || !recent(s.at, now, raumFrist(s, roomTTL))) continue;
    if (!Number.isSafeInteger(s.start) || s.start > s.at) continue;
    if (s.live === null) {
      // Fehler oder unbekannt: weder LIVE noch beendet. Sichtbar halten.
      if (roster.has(s.id) || master.has(s.id)) result.unclear.push(s);
      continue;
    }
    if (s.live !== true) continue;
    if (roster.has(s.id)) {
      if (roster.get(s.id) === market) result.team.push(s);
      continue; // eigene Creator nie im Scouting, auch nicht im anderen Markt
    }
    // (b) 22.12.: neue Feed-Kandidaten ohne Masterliste (Label "neu" vom Raster-Sync)
    if ((!master.has(s.id) && !istNeu(s)) || decided.has(s.id) || blocked.has(s.id)) continue;
    const c = free.get(s.id);
    if (
      !c ||
      c.ambiguous ||
      !recent(c.at, now, checkTTL) ||
      c.at < s.start ||
      c.room !== s.room ||
      !(c.eligible === true || c.eligible === false)
    ) {
      result.pending.push(s);
      continue;
    }
    if (c.eligible) {
      // C2: aktuelle Raumzeile entscheidet über die Quelle.
      if (anzeige && !istFreiKandidat(s, app)) result.keinKandidat!.push({ ...s, checked: c.at });
      else result.scout.push({ ...s, checked: c.at });
    }
  }
  for (const list of [result.scout, result.team, result.pending, result.unclear, result.keinKandidat ?? []] as RoomRecord[][]) {
    // fehlende Diamanten ans Ende, echte 0 davor
    list.sort((x, y) => (y.diamonds ?? -1) - (x.diamonds ?? -1));
  }
  return result;
}

// ── Hinweise und Alarme ────────────────────────────────────────────────────
// Eingabevertrag: normalisierte Ereignisse mit finalen Zaehlwerten, genau eine
// kanonische Ereignis-ID je Geschenkserie. Anwesenheit ist nur Historie.
// Gast-Geschenke, unklare Empfaenger und Besuche loesen keinen Host-Alarm aus.

export interface LiveEvent {
  eventId: string;
  market: Market;
  room: string;
  at: number;
  sender: string; // gehashte bzw. intern markierte Supporter-ID, nie Klarname
  recipient: string | null; // Creator-ID des Empfaengers, null = unbekannt
  kind: "gift" | "visit" | string;
  final?: boolean;
  count?: number;
  realtime?: boolean;
  [extra: string]: unknown;
}

export type HintRole = "visit" | "host" | "guest" | "unknown";
export type Hint = LiveEvent & { role: HintRole };

export interface SignalResult {
  hints: Hint[];
  needsCheck: boolean;
  alertKey: string | null;
  // neuestes Geschenk, das den Alarm ausloesen darf (exakt die supports-Menge)
  triggerEventId: string | null;
}

export function signals(
  s: { id: string; market: Market; room: string; start: number; checked?: number },
  events: LiveEvent[],
  watch: Set<string>,
  now: number,
  armedAt: number,
): SignalResult {
  const seen = new Set<string>();
  const hints: Hint[] = [];
  const supports: LiveEvent[] = [];
  for (const e of events) {
    if (
      e.market !== s.market ||
      e.room !== s.room ||
      !required(e.eventId) ||
      seen.has(e.eventId) ||
      !Number.isSafeInteger(e.at) ||
      e.at < s.start ||
      e.at > now ||
      !required(e.sender) ||
      !watch.has(e.sender)
    ) continue;
    if (e.kind === "visit") {
      hints.push({ ...e, role: "visit" });
      seen.add(e.eventId);
      continue;
    }
    if (e.kind !== "gift" || e.final !== true || !Number.isSafeInteger(e.count) || (e.count as number) <= 0) continue;
    seen.add(e.eventId);
    const role: HintRole = !required(e.recipient) ? "unknown" : e.recipient === s.id ? "host" : "guest";
    hints.push({ ...e, role });
    if (role === "host" && e.at >= armedAt && e.realtime === true) supports.push(e);
  }
  const newest = supports.reduce((x, e) => Math.max(x, e.at), -Infinity);
  const trigger = supports.reduce<LiveEvent | null>((x, e) => (!x || e.at > x.at ? e : x), null);
  const checked = typeof s.checked === "number" ? s.checked : -Infinity;
  return {
    hints,
    needsCheck: supports.length > 0 && !(checked >= newest),
    alertKey: supports.length > 0 && checked >= newest ? key(s.market, s.id, s.room, s.start) : null,
    triggerEventId: trigger ? trigger.eventId : null,
  };
}

// ── Uebernehmen (Gruen) ────────────────────────────────────────────────────

export type TakeReason = "bad_request_time" | "not_fresh" | "not_candidate";

export class TakeError extends Error {
  reason: TakeReason;
  constructor(reason: TakeReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

export interface TakeRequest {
  id: string;
  market: Market;
  room: string;
  start: number;
}

// Scouting verwendet dieselbe Regel wie liveHandleOk. Nur die aktuelle Raumzeile zählt.
export function zoeTakeHandleOk(handle: unknown): boolean {
  if (typeof handle !== "string") return false;
  const h = handle.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{2,24}$/.test(h) && !h.endsWith(".");
}

// Innerhalb der Server-Aktion erneut ausfuehren. Die Untergrenze kommt aus
// dem Serverstand (Standard: Prüfanforderung, ZOE-Board: Sitzungsbeginn).
// Gespeichert wird danach exklusiv unter der stabilen Creator-ID (live_decide).
export function validateTake<R extends RoomRecord>(
  ctx: SelectInput<R>,
  requested: TakeRequest,
  requestTime: number,
  app: "zoe" | "standard" = "standard",
): { creator: string; room: string; market: Market; checked: number } {
  if (!Number.isSafeInteger(requestTime) || requestTime > ctx.now) {
    throw new TakeError("bad_request_time", "Bad request time");
  }
  const live = select(ctx, app).scout.find(
    (s) =>
      s.id === requested.id &&
      s.room === requested.room &&
      s.start === requested.start &&
      s.market === requested.market,
  );
  if (!live || live.checked < requestTime || live.at < requestTime) {
    throw new TakeError("not_fresh", "Fresh LIVE and eligibility checks required");
  }
  // C2/C6: Nur die Quelle des aktuell positiv geprüften Raums zählt.
  const handle = (live.row as { handle?: unknown } | null | undefined)?.handle;
  if (!(app === "zoe" ? istFreiKandidat(live, app) && zoeTakeHandleOk(handle) : takeKandidat(live, ctx.master))) {
    throw new TakeError("not_candidate", "Room is not a confirmable candidate");
  }
  return { creator: live.id, room: live.room, market: live.market, checked: live.checked };
}

// Derselbe Select wie für „geprüft frei“. Eine spätere Turnusanforderung
// ist kein neues Ergebnis und darf ein vorhandenes nicht entwerten.
export function validateZoeBoardTake<R extends RoomRecord>(ctx: SelectInput<R>, target: TakeRequest) {
  return validateTake(
    { ...ctx, roomTTL: BOARD_SEEN_TTL_MS, checkTTL: BOARD_CHECK_TTL_MS, nurFreiKandidaten: true },
    target, target.start, "zoe",
  );
}

/** Bestehende Regel für Aufrufer außerhalb der neuen Scouting-App. */
function takeKandidat(r: unknown, master: ReadonlySet<string>): boolean {
  const o = (r ?? {}) as { id?: unknown; in_master?: unknown; row?: { in_master?: unknown } };
  const flag = o.row?.in_master ?? o.in_master;
  if (typeof flag === "boolean") return flag;
  return typeof o.id === "string" && master.has(o.id);
}

// ── Entscheidungen mit Versionspruefung ────────────────────────────────────

export type DecisionState = "green" | "red" | "withdrawn";
export type DecisionAction = "green" | "red" | "undo";
export interface DecisionRow {
  state: DecisionState;
  version: number;
}

export class DecisionConflict extends Error {
  code: "already_decided" | "version_conflict" | "nothing_to_undo";
  constructor(code: "already_decided" | "version_conflict" | "nothing_to_undo") {
    super(code);
    this.code = code;
  }
}

// Gleiche Regel wie public.live_decide (Migration 0068). expectedVersion ist
// die Version, die das Geraet zuletzt gesehen hat (0 = noch keine Entscheidung).
// Doppelklick und veraltete Ruecknahme scheitern an der Version.
export function nextDecision(
  current: DecisionRow | null,
  action: DecisionAction,
  expectedVersion: number,
): DecisionRow {
  const version = current ? current.version : 0;
  if (action === "undo") {
    if (!current || current.state === "withdrawn") throw new DecisionConflict("nothing_to_undo");
    if (version !== expectedVersion) throw new DecisionConflict("version_conflict");
    return { state: "withdrawn", version: version + 1 };
  }
  if (current && current.state !== "withdrawn") throw new DecisionConflict("already_decided");
  if (version !== expectedVersion) throw new DecisionConflict("version_conflict");
  return { state: action, version: version + 1 };
}

// ── Pruefauftraege an den DE-Pruefdienst (ZOE 1.6, PRIORITAET_START 2) ─────────
// Erscheint ein Masterlisten-Profil frisch LIVE ohne frische Pruefung (select():
// pending), entsteht genau EIN Pruefauftrag je Raum: live_rooms.check_requested_at
// wird gesetzt, solange es noch leer ist. Der Pruefdienst von ZOE_Admin liest die
// Auftraege aus pending_checks (Antwort von /api/sync/live-rooms) und arbeitet sie
// mit seinen eigenen Grenzen ab. Diese Funktion haelt sich zusaetzlich an seinen
// Durchsatz, damit keine Auftraege verfallen:
//   * nur DE (der Pruefdienst prueft nur DE)
//   * je Aufruf hoechstens ein Block (CHECK_BLOCK = 30 Handles)
//   * offene Auftraege der letzten Stunde hoechstens 6 Bloecke (CHECK_HOUR_CAP = 180,
//     Nesip C10 "Block 30, 6 pro Stunde"; Hotfix 7.1.1, vorher 120)
// Reihenfolge: juengste LIVE-Meldung zuerst, bei Gleichstand ID (stabil).
export const CHECK_BLOCK = 30;
export const CHECK_HOUR_CAP = 180;

/** (b) 22.12.: Raum eines neuen Feed-Kandidaten (nicht in der Masterliste, Label "neu"). */
export function istNeu(r: unknown): boolean {
  const o = (r ?? {}) as { labels?: unknown; row?: { labels?: unknown } };
  const l = Array.isArray(o.labels) ? o.labels : Array.isArray(o.row?.labels) ? o.row?.labels : null;
  // Update 7: auch Backstage-Vorschlaege (Label "backstage") ohne Masterliste werden geprueft
  return Array.isArray(l) && (l.includes("neu") || l.includes("backstage"));
}

/** ANZEIGE-0632: Raum traegt ausdruecklich das Label "neu" (auch zusammen mit "backstage"). */
export function istNeuLabel(r: unknown): boolean {
  const o = (r ?? {}) as { labels?: unknown; row?: { labels?: unknown } };
  const l = Array.isArray(o.labels) ? o.labels : Array.isArray(o.row?.labels) ? o.row?.labels : null;
  return Array.isArray(l) && l.includes("neu");
}

/** C2 und C6: dieselben drei Quellen für Anzeige, Bestätigung und Frei-Alarm.
 *  Die frühere Masterzugehörigkeit eines anderen Raums genügt nicht. */
export function istFreiKandidat(r: unknown, app: "zoe" | "standard" = "standard"): boolean {
  const o = (r ?? {}) as { in_master?: unknown; row?: { in_master?: unknown } };
  const room = o.row ?? o;
  return room.in_master === true || (app === "zoe" ? istNeu(room) : istNeuLabel(room));
}

/** FR-Suche 22.12.: Sichtung aus fr_live_search (Label "fr_suche"), Such-Takt 15 min. */
export const FR_SUCHE_TTL_MS = 15 * 60_000;
export function istFrSuche(r: unknown): boolean {
  const o = (r ?? {}) as { market?: unknown; labels?: unknown; row?: { market?: unknown; labels?: unknown } };
  const l = Array.isArray(o.labels) ? o.labels : Array.isArray(o.row?.labels) ? o.row?.labels : null;
  // Codex-P2 (Hotfix 7.1.3): Ausnahme nur fuer FR-Raeume, ein DE-Raum mit dem Label bleibt bei 6 Min.
  const market = o.market ?? o.row?.market;
  return market === "FR" && Array.isArray(l) && l.includes("fr_suche");
}
/** Anzeige-Frist eines Raums: FR-Suche 15 min, sonst die uebergebene Frist. */
export function raumFrist(r: unknown, ttl: number): number {
  // Pruefer P2-6: nur die Board-Frist verlaengern, Uebernahme (TAKE_ROOM_TTL_MS) bleibt streng
  return istFrSuche(r) && ttl === BOARD_ROOM_TTL_MS ? FR_SUCHE_TTL_MS : ttl;
}

export interface CheckCandidate {
  id: string; // sec_uid
  market: Market;
  room: string;
  handle: string;
  at: number; // LIVE-Meldung
  requestedAt: number | null; // live_rooms.check_requested_at
  neu?: boolean; // (b) neuer Feed-Kandidat: nach den Masterlisten-Raeumen
  /** Ein neuer Raum hebt den Abstand des Prüfdienstes für dasselbe Profil nicht auf. */
  previousRoomFresh?: boolean;
  // Hotfix 7.1.6: juengstes Ergebnis fuer DIESEN Creator in DIESEM Raum (null = keins)
  checkedAt?: number | null;
  // Hotfix 7.1.6: Originalwert von check_requested_at fuer den atomaren Vergleich im Update
  requestedRaw?: string | null;
  /** Hotfix 7.1.6 (00): Alarm braucht eine Nachpruefung (Geschenk nach der letzten Pruefung) */
  alarm?: boolean;
  /** Der aktuelle Masterraum steht mit positiver Raumpruefung in der Board-Auswahl. */
  retainFree?: boolean;
  /** Frühere übergangene Feed-Sichtung, nur zur Reihenfolge frischer Erstanfragen. */
  waitingSince?: number;
}

// Hotfix 7.1.6 (Korrektur Oberchat 22.12., C2 "sichtbar solange live"): Ein Raum darf erneut
// angefordert werden, wenn
//   * der alte Auftrag BEANTWORTET ist (Ergebnis fuer diesen Creator in diesem Raum nach dem Auftrag),
//   * dieses Ergebnis aelter als ERNEUERN_AB_MS ist und der Raum danach erneut gesichtet wurde.
//     ERNEUERN_AB_MS = Anzeige-Gueltigkeit (BOARD_CHECK_TTL_MS, 25 Min.) minus die laengste
//     Antwortzeit (Sync 5 Min. + Pruefdienst-Takt 10 Min.) = 10 Min., damit das neue Ergebnis da ist,
//     bevor das alte in der Anzeige ablaeuft. Bei Ueberlast schuetzt der Plan einen Teil der faelligen Masterraeume.
// Der alte Auftrag ist dann > 10 Min. alt, also ausserhalb des 10-Min.-Blockzaehlers. Fuer den
// Stundenzaehler rechnet der Sync verdeckte Versuche nach (verdeckteVersuche in live-rooms.ts).
// 7.1.8: Fuer unbeantwortete Auftraege gelten die getrennten Grenzen unten.
export const ERNEUERN_AB_MS = BOARD_CHECK_TTL_MS - 15 * 60_000;
export type Anforderung = "neu" | "zyklus" | "alarm" | "unbeantwortet";
/** Hotfix 7.1.7 (Entscheidung Oberchat 23.12., Codex-P2): unbeantworteter Auftrag darf nach diesem
 *  Abstand je neuer Sichtung erneut gestellt werden. 60 Min. statt der gewuenschten 15 Min.: Erst dann
 *  liegt der ueberschriebene alte Auftrag ausserhalb des Stundenzaehlers, das Budget bleibt EXAKT ohne
 *  Migration. 15 Min. braeuchte einen gespeicherten Versuchszaehler (Migration, Entscheidung Oberchat);
 *  eine Schaetzung ohne Speicher haette DE bei heutiger Last komplett gesperrt (150 + 146 > 180). */
export const UNBEANTWORTET_NACH_MS = 60 * 60_000;
/** Hotfix 7.1.6: fruehestens so lange nach dem alten Auftrag eine Alarm-Nachpruefung (= 10-Min.-Block). */
export const ALARM_ABSTAND_MS = 10 * 60_000;

/** Hotfix 7.1.6: Darf fuer diesen Raum (wieder) ein Auftrag entstehen? null = nein. */
/** Hotfix 7.1.8: mit Versuchsprotokoll (0085) darf ein unbeantworteter Auftrag schon nach 15 Min. EINMAL neu
 *  gestellt werden; Budget und Einmaligkeit prueft live_check_attempt in der Datenbank. */
export const UNBEANTWORTET_MIT_PROTOKOLL_MS = 15 * 60_000;

export function anforderbar(c: CheckCandidate, now?: number, unbeantwortetNach: number = UNBEANTWORTET_NACH_MS): Anforderung | null {
  if (c.requestedAt === null) return "neu";
  if (typeof now !== "number" || !Number.isFinite(now) || !Number.isFinite(c.requestedAt) || c.requestedAt > now) return null;
  const checked = typeof c.checkedAt === "number" && Number.isFinite(c.checkedAt) ? c.checkedAt : null;
  if (checked === null || checked < c.requestedAt) {
    // Hotfix 7.1.7: unbeantwortet (Pruefdienst verwirft Auftraege > 15 Min. und meldet das als Health).
    // Neu stellen nur nach UNBEANTWORTET_NACH_MS und nur mit neuer Sichtung NACH dem alten Auftrag;
    // der alte Zeitstempel liegt dann ausserhalb des 10-Min.-Blocks, die Stunde zaehlt der Sync nach.
    return now - c.requestedAt > unbeantwortetNach && c.at > c.requestedAt ? "unbeantwortet" : null;
  }
  if (checked > now) return null; // unklar
  // Hotfix 7.1.6 (00, Codex-P1): Alarm-Nachpruefung ohne die 10-Min.-Erneuerungssperre, aber nur fuer
  // einen BEANTWORTETEN Auftrag (Versuch bleibt ueber verdeckteVersuche im Budget) und nicht oefter als
  // ALARM_ABSTAND_MS: der alte Auftrag liegt dann ausserhalb des 10-Min.-Blockzaehlers (Codex-P2 R3)
  if (c.alarm === true && now - c.requestedAt > ALARM_ABSTAND_MS) return "alarm";
  return now - checked > ERNEUERN_AB_MS && c.at > checked ? "zyklus" : null;
}

export function planCheckRequests(
  pending: readonly CheckCandidate[],
  openLastHour: number,
  opts: { block?: number; hourCap?: number; market?: Market; now?: number; unbeantwortetNach?: number } = {},
): CheckCandidate[] {
  // Update 3: Markt waehlbar (DE Standard, FR freigegeben 20.12.2026), immer nur EIN Markt je Plan
  const market = opts.market ?? "DE";
  const block = Math.min(opts.block ?? CHECK_BLOCK, CHECK_BLOCK);
  const cap = Math.min(opts.hourCap ?? CHECK_HOUR_CAP, CHECK_HOUR_CAP);
  const budget = Math.max(0, Math.min(block, cap - Math.max(0, openLastHour)));
  if (!budget) return [];
  const seenRoom = new Set<string>();
  const seenId = new Set<string>();
  const ordered = pending
    // Hotfix 7.1.6: nicht mehr nur requestedAt === null, sondern anforderbar() (ohne opts.now wie bisher)
    .filter((c) => c.market === market && anforderbar(c, opts.now, opts.unbeantwortetNach) !== null && typeof c.id === "string" && c.id && c.room)
    // Korrektur Oberchat: neue (nie angeforderte) Raeume vor Erneuerungen; je Art Masterliste vor "neu"
    .sort((a, b) => Number(a.requestedAt !== null) - Number(b.requestedAt !== null) ||
      Number(!!a.neu) - Number(!!b.neu) ||
      (a.waitingSince ?? Number.MAX_SAFE_INTEGER) - (b.waitingSince ?? Number.MAX_SAFE_INTEGER) ||
      b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .filter((c) => {
      // einmal je Raum und je Creator pro Aufruf
      if (seenRoom.has(c.room) || seenId.has(c.id)) return false;
      seenRoom.add(c.room);
      seenId.add(c.id);
      return true;
    });
  // Erst nach der Entdoppelung umsortieren. Keine andere Raumwahl, kein
  // Ausschluss und weiter Master vor neuen Profilen. Stabile Reihenfolge
  // innerhalb jeder Gruppe, insbesondere für bereits wartende Erstanfragen.
  if (ordered.length > budget && ordered.some(c => c.previousRoomFresh)) {
    ordered.sort((a, b) => Number(a.requestedAt !== null) - Number(b.requestedAt !== null) ||
      Number(!!a.neu) - Number(!!b.neu) ||
      Number(!!a.previousRoomFresh) - Number(!!b.previousRoomFresh));
  }
  const first = ordered.slice(0, budget);
  if (ordered.length <= budget || budget < 2 || opts.now === undefined) return first;
  const now = opts.now;
  // Nur bei Konkurrenz: bis zu 5 der 30 Plaetze fuer rechtzeitige
  // Nachpruefungen bereits bestaetigter Masterraeume. Nicht mehr Auftraege.
  const quota = Math.ceil(budget / 6);
  // Bei erneut gesichteten, wieder zulaessigen unbeantworteten Masterraeumen
  // einen dieser Plaetze nach Alter nutzen. Keine eigene Wiederholungslogik.
  const recovery = ordered.filter(c => c.neu === false && c.at <= now &&
    now - c.at <= BOARD_ROOM_TTL_MS && anforderbar(c, now, opts.unbeantwortetNach) === "unbeantwortet")
    .sort((a,b) => a.requestedAt! - b.requestedAt!)[0];
  const due = ordered.filter((c) => c.retainFree === true && c.neu === false &&
    c.requestedAt !== null && c.checkedAt != null && c.checkedAt >= c.requestedAt && c.at > c.checkedAt &&
    c.at <= now && now - c.at <= BOARD_ROOM_TTL_MS &&
    now - c.checkedAt > ERNEUERN_AB_MS && now - c.checkedAt <= BOARD_CHECK_TTL_MS)
    .sort((a,b) => a.checkedAt! - b.checkedAt!)
    .slice(0, quota - (recovery ? 1 : 0));
  if (recovery) due.push(recovery);
  if (!due.length) return first;
  const keep = new Set(due);
  return [...due, ...first.filter(c => !keep.has(c))].slice(0, budget);
}
