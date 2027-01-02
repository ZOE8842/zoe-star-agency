// ZOE-UI 1.0 · Adapter-Logik als reine Funktionen (19.12.2026, Aura).
//
// Diese Datei hat bewusst KEINE Imports. So laden die Tests sie ohne Build
// (tests/zoe-ui-adapter.test.cjs, Muster wie tests/live-selection.test.cjs),
// und Server wie Browser koennen dieselben Typen nutzen.
//
// Datenvertrag: ZoeAdapter in components/zoe-ui/ZoeOverlay.tsx
// (aus der Designuebergabe ZOE-UI-1.0/ZoeOverlay.tsx).
//
// Supporter 1.4 (20.12.2026): Typen aus lib/supporter/events.ts nur als
// "import type" (faellt beim Laden in den Tests weg).
//
// Grundregeln (integration.md + Auftrag Nesip 19.12.2026):
//   * Scouting zeigt nur BESTAETIGT freie, aktuell sendende, nicht
//     zugeordnete Fremdprofile mit stabiler ID (sec_uid).
//   * unklar / Fehler ist weder "frei" noch "offline" (live = null).
//   * fehlende Werte bleiben null, IDs sind Strings, Zahlen unformatiert.
//   * Filtern, Sortieren, Seiten zu 24 und Zaehlen passieren auf dem Server
//     ueber ALLE Treffer; bei Gleichstand entscheidet die ID (stabile Reihenfolge).

import type { ZoeMarking, ZoeSupport } from "../supporter/events";

export type { ZoeMarking, ZoeSupport };

export type ZoeMarket = "DE" | "FR";
// Paket 118: ok = vollständig und frisch, teilstand = einzelne Zeilen unlesbar, unvollstaendig = letzte Lesung
// nicht vollständig belegt (verworfen), fehler = letzte Lesung fehlgeschlagen, alt = seit 15 Min. keine neue Lesung,
// unbekannt = noch kein gültiger Stand gemeldet.
export interface ZoeTeamStand { market: ZoeMarket; at: number | null; ageMin: number | null;
  state: "ok" | "teilstand" | "unvollstaendig" | "fehler" | "alt" | "unbekannt" }
// Supporter-Filter: all = ohne Filter, gift = nur mit zugeordnetem Geschenk
// markierter Supporter an diesen Creator, visit = nur Anwesenheit markierter Supporter
export type ZoeSupportFilter = "all" | "gift" | "visit";
export const ZOE_SUPPORT_FILTERS: readonly ZoeSupportFilter[] = ["all", "gift", "visit"];
export type ZoeView = "live" | "master" | "mine" | "off" | "hidden" | "today" | "own" | "push";
// ZOE 1.1: "taken" = von jemand anderem reserviert (Gruen eines anderen Admins).
// "off" bleibt der vorhandene GLOBALE Ausschluss (alter roter Knopf, nur Anzeige
// und bestaetigtes Aktivieren). Rot in der Oberflaeche ist jetzt persoenlich (hidden).
export type ZoeStatus = "active" | "off" | "mine" | "taken";
export type ZoeEligible = "own" | "bound" | "unknown" | "free";
export type ZoeOrder = "diamonds" | "minutes" | "eyes" | "name";

export const ZOE_MARKETS: readonly ZoeMarket[] = ["DE", "FR"];
export const ZOE_VIEWS: readonly ZoeView[] = ["live", "master", "mine", "off", "hidden", "today", "own", "push"];
export const ZOE_ORDERS: readonly ZoeOrder[] = ["diamonds", "minutes", "eyes", "name"];
export const PAGE_SIZE = 24;
export const MAX_PAGE_SIZE = 48;

export interface ZoeHistory {
  date: string;
  minutes: number;
  diamonds: number | null;
}

export interface ZoeProfile {
  id: string; // sec_uid oder (eigene Creator ohne sec_uid) "bs:<Markt>:<handle>"
  version: number; // Version der Entscheidung in live_decisions, 0 = keine
  handle: string;
  avatar?: string;
  videoKey?: string;
  takeRoom?: string; // B1 (Codex-P2 0731): Raum-ID als Bindung fuer "Bestaetigen", unabhaengig von der Videoanzeige
  scoutUntil?: number; // excl. expiry of the current pair (room, positive check)
  backstageRoomId?: string; // Nur autorisierte eigene LIVE-Sitzung, nie als JS-Zahl.
  session?: number; // Start oder erste Sichtung als Vergleichswert im Profil. Keine Raum-ID.
  seenAt?: number; // Scout 22.12.: letzte Sichtung (status_at des Raums), ms UTC
  neu?: boolean; // (b) neuer Feed-Kandidat (noch nicht in der Masterliste)
  quelle?: "master" | "neu" | "backstage"; // Update 7: Herkunft des Kandidaten
  /** Ohne bekannte Quelle an der aktuellen Raumzeile keine Bestätigung. */
  bestaetigung?: "nicht_freigeschaltet";
  /** ANZEIGE-0632 (Codex-Rest P3): positiver, frischer Befund fuer DIESEN Raum, obwohl der Raum kein
   *  Frei-Kandidat ist (reiner Backstage-Vorschlag). Nie zusammen mit eligible "free"; zaehlt weder unter
   *  "in Pruefung" noch unter "geprueft frei". at = Zeit der Pruefung (ms UTC). */
  pruefung?: { status: "positiv"; at: number };
  frSuche?: boolean; // FR-Suche: Zeile zeigt "gesichtet vor n min"
  checkedAt?: number; // Update 7: Zeit der positiven Pruefung dieses Raums (nur bei frei)
  invitation?: "regular" | "premium"; // nur aus der Pruefzeile (zoe:invite:*), sonst fehlt das Feld
  // 0078: belegte Profildaten aus der Masterliste (Haupt-PC) mit Stand der Quelle
  masterProfile?: ZoeMasterProfile;
  beobachtet?: ZoeBeobachtet; // Update 7: eigene Beobachtung (Stichprobe)
  detail?: import("./creator-detail").CreatorDetail;
  // ZOE 1.6 (Raumtest): https://www.tiktok.com/@<aktueller Handle>/live, serverseitig
  // geprueft (lib/live/view.ts tiktokLiveUrl). Nur fuer frisch LIVE gemeldete Profile.
  // Ein Link belegt weder LIVE-Status noch Wiedergabe.
  liveUrl?: string | null;
  market: ZoeMarket;
  own: boolean;
  // true = laeuft (frisch gemeldet), false = beendet, null = unklar/Fehler/alt
  live: boolean | null;
  status: ZoeStatus;
  eligible: ZoeEligible;
  diamonds: number | null;
  eyes: number | null;
  minutes: number | null;
  days: number | null;
  sessions: number | null;
  likes: number | null;
  views: number | null; // viewers_total, Gesamtzuschauer
  plays?: number | null; // views_total, tatsächliche Aufrufe
  average?: number | null;
  measuredDuration?: boolean;
  /** Hotfix 7.1.9: ungefaehrer Start = Messzeit des Teamstands minus gemessene Dauer (Anzeige "seit ca.") */
  seitCa?: number;
  /** Hotfix 7.1.9: Diamantenwert ist berechnet (Geschenke × Katalogpreis), kein Backstage-Messwert */
  diamondsCalc?: boolean;
  /** Karten-Korrektur P2-1: Backstage meldet nur eine gerundete K/M-Angabe (z. B. "1.2K"), Anzeige "ca." */
  diamondsRounded?: boolean;
  /** Karten-Korrektur P2-2: berechneter Raumwert erst ab Beobachtungsbeginn (Teilwert) */
  diamondsPartial?: boolean;
  /** Karten-Korrektur P1-2: Messzeit und Quelle je Wert (fehlt = kein Wert) */
  stand?: ZoeStandMap;
  /** P1-1 (nur Server, wird vor der Auslieferung entfernt): Team-Wert mit Team-Zeit, wenn ownMetrics
   *  den Raumwert gewaehlt hat. applyFieldMetrics vergleicht ihn mit dem echten Feldwert. */
  teamAlt?: Partial<Record<"eyes" | "views", { value: number; at: number }>>;
  // Folge-Update 2324, nur intern (wie teamAlt, nie ausgeliefert): Raumbeobachtung begann nach Sitzungsbeginn
  observedLate?: boolean;
  /** Hotfix 7.1.9: Schaetzwerte laut Backstage (nie Messwert, nie zum Sortieren) */
  viewsEst?: number | null;
  averageEst?: number | null;
  league?: string;
  watch?: string | null; // Kachel-Hinweis, nur bei zugeordnetem Geschenk an diesen Creator
  // neuestes zugeordnetes Geschenk (Kurzform fuer die bestehende Profilzeile)
  gift?: { name: string; amount: number; unit: string } | null;
  supporter?: ZoeSupport | null; // Supporter-Block im Profil

  history: ZoeHistory[];
  // ZOE 1.1: nur fuer den angemeldeten Nutzer ausgeblendet ("Fuer mich ausblenden")
  hidden?: boolean;
  // Meine Creator 1.4: Grund je fehlendem oder eingeschraenktem Wert ("–" mit Grund)
  notes?: ZoeNotes;
}

export type ZoeNoteKey = "diamonds" | "minutes" | "eyes" | "views";
// Karten-Korrektur P1-2: Messzeit (ms UTC, null = unbekannt) und Herkunft eines Werts.
// team = Backstage-Stand (Team-Liste oder Uebersicht), room = Raumzeile aus live_rooms.
// start = Dauer aus jetzt minus Startzeit berechnet (keine eigene Messzeit).
// older (P1-1): Feldwert aus einer aelteren Messzeile als der juengsten des Raums (live_room_metrics).
export interface ZoeStand { at: number | null; src: "team" | "room" | "start"; older?: boolean }
export type ZoeStandMap = Partial<Record<"diamonds" | "minutes" | "eyes" | "views", ZoeStand>>;
export type ZoeNotes = Partial<Record<ZoeNoteKey, string>>;

// Meine Creator 1.4: Zustand der eigenen LIVE-Liste je Markt.
// complete = alle gemeldeten Lives geladen; incomplete = weniger geladen als gemeldet;
// empty = bestaetigt niemand LIVE (einzige echte 0); unclear = Stand veraltet/unlesbar.
export interface ZoeOwnList {
  state: "complete" | "incomplete" | "empty" | "unclear";
  shown: number;
  total: number | null;
  note: string;
}

export interface ZoeRequest {
  market: ZoeMarket;
  view: ZoeView;
  search: string;
  only: boolean;
  support?: ZoeSupportFilter; // fehlt = "all"; only = true wirkt wie "gift"
  order: ZoeOrder;
  offset: number;
  limit: number;
  // Update 7: Dashboard-Bereiche (Anreize, Backstage, Fokus) nur fuer die Ansicht "Heute" laden
  dash?: boolean;
}

export interface ZoeCounts {
  master: number;
  off: number;
  // ZOE 1.1: fuer mich ausgeblendet (persoenlich)
  hidden: number;
  mine: number;
  own: number | null; // eigene Creator gerade LIVE; null = unbekannt
  live: number | null; // unbekannte Abdeckung ist keine bestätigte Null
  watch: number;
  pruefung?: number; // Update 7: aktuell LIVE, Pruefung steht noch aus (nur Zahl, keine Karten)
}

export interface ZoeSummary {
  asOf: string;
  today: number | null;
  yesterday: number | null;
  active: number | null;
  month: number | null;
  growth: number | null;
  rate: number | null;
  bonus: number | null; // nie hochgerechnet: ohne Quelle null
  // ZOE 1.4: nur die eigene Backstage-Prognose (ForecastContributionBonusUSD), sonst null
  forecast: number | null;
  // ZOE 1.4 · Dashboard Tag/Monat mit Art (Ist/Schaetzung/Prognose/Bezug), Zustand,
  // Rohanzeige, Quelle und Messzeit je Zahl (lib/zoe-ui/dashboard.ts). Fehlt bei Fehlern.
  board?: import("./dashboard").DashBoard | null;
}

export interface ZoeResponse {
  total: number;
  /** Hotfix 7.1.9 (A3): offener Aktualisierungsauftrag (live_refresh_requests) -> "wird aktualisiert" statt "veraltet" */
  refreshing?: boolean;
  items: ZoeProfile[];
  counts: ZoeCounts;
  // R2 (03): aktiver Bestand der Masterliste (Haupt-PC, Health master_list) getrennt vom
  // 6-h-Ausschnitt (counts.master). total null = unbekannt; at = Stand der Datei.
  masterActive?: { total: number | null; at: number | null };
  summary: ZoeSummary;
  notice?: string; // ZOE-Patch P3: Datenstand, Abdeckung, Entwurfshinweis
  noticeMore?: string; // B3: ausfuehrliche Diagnose, in der Oberflaeche einklappbar
  // P0 RK-0535 (20.12.): Grund, wenn counts.live null ist (Pause ausserhalb Fenster,
  // Ausfall/nicht erreichbar, nicht verbunden). Bei aktueller Quelle nicht gesetzt.
  liveReason?: string;
  supportDays?: number | null;
  markings?: ZoeMarking[]; // Supporter 1.4: markierte Supporter im Markt (ohne Klarnamen)
  // Gespeicherte Treffer sind ausschließlich Verlauf, niemals ein aktueller Alarm.
  alertHistory?: { handle: string; at: number; supporter?: string }[];
  alertHistoryState?: "ok" | "failed" | "partial";
  alertHistoryAt?: number;
  // Glocke (CODE_04, lib/zoe-ui/supporter.ts): null = aus/keine Verbindung, [] = keine
  alerts?: { creatorId: string; handle: string; supporter: string; giftName: string | null; count: number; at: number }[] | null;
  // missing = Ereignisquelle nicht lesbar; inactive = lesbar, aber Raumverbindung (Erfassung) nicht aktiv
  supportState?: "ok" | "missing" | "inactive";
  /** Hotfix 7.1.11: Zustand der Raumverbindung (room_ws) als Grund fuer "inactive" */
  supportRoomWs?: "not_connected" | "blocked" | "unreachable" | "stale" | "outside_window" | "ok";
  // R2 §3: Zustand der Glocke mit Grund (lib/supporter/events.ts alertState)
  alertState?: import("../supporter/events").ZoeAlertState;
  euler?: ReturnType<typeof import("../live/view").eulerOverview>;
  // ZOE 1.4 (ABNAHME_SCOUT_0003): Text fuer ein leeres Scouting, nie eine stille Null
  emptyText?: string;
  // ZOE 1.4: Zaehlerfolge des Marktes fuer die Admin-Diagnose (Ursache "52")
  diagnose?: ZoeFunnel;
  feedOK?: boolean;
  // Paket 101 I2: Zustand des Scout-Feeds (stale = letzte Meldung älter als 11 Min., BOARD_FEED_TTL_MS)
  feedState?: "not_connected" | "blocked" | "unreachable" | "stale" | "outside_window" | "ok";
  feedLastSuccessAt?: number; // Letzter erfolgreicher Scout-Feed dieses Markts, in ms.
  teamOK?: boolean;
  // Paket 118: Stand des Team-LIVE-Lesers je Markt (aus der Gesundheitszeile backstage_team_live, keine neue Abfrage).
  // at = letzter gültiger Stand (ms), ageMin = Alter in Minuten (Serverzeit), state = Zustand der letzten Lesung.
  teamStand?: ZoeTeamStand[];
  teamAsOf?: string;
  ownList?: ZoeOwnList; // Meine Creator 1.4
  // Update 7: Dashboard "Heute" (lib/zoe-ui/heute-load.ts), nur bei dash = true
  heute?: ZoeHeute;
}

// Update 7 · Dashboard "Heute". Jeder Bereich traegt seinen eigenen Zustand:
// ok | none (Quelle verbunden, noch kein Stand) | not_connected (Tabelle/Spalte fehlt) | failed.
export type ZoeHeuteState = "ok" | "none" | "not_connected" | "failed";
export interface ZoeHeute {
  /** Berliner Kalendertag YYYY-MM-DD (fuer "Erledigt" je Tag) */
  day: string;
  /** kurzer, nicht umkehrbarer Schluessel des Nutzers (fuer "Erledigt" je Nutzer) */
  viewer: string;
  indicators: { state: ZoeHeuteState; at: number | null; reason?: string; items: import("./day-value").DayIndicator[] };
  extras: { state: ZoeHeuteState; reason?: string; data?: import("./heute").ExtrasView };
  leads: { state: ZoeHeuteState; total: number | null; fullAt: number | null; reason?: string };
  focus: import("../heute/fokus").FocusTask[];
}

// ── Tageswechsel (ZOE 1.4, ABNAHME_SCOUT_0003) ──────────────────────────────
// Beginn des laufenden Kalendertags in Europe/Berlin als UTC-ms. Raeume, deren
// letzte Meldung vor diesem Zeitpunkt liegt, gelten ohne erneute Bestaetigung
// als "vom Vortag" und werden ausgeblendet. Ein ueber Mitternacht laufender
// Raum erscheint wieder, sobald eine frische Meldung desselben Raums (gleiche
// room_id, also dieselbe Zeile, keine Dublette) nach Mitternacht kommt.
function berlinOffsetMs(t: number): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(t));
  const g = (k: string) => Number(p.find((x) => x.type === k)?.value ?? 0);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second"));
  return asUtc - Math.floor(t / 1000) * 1000;
}

export function berlinDayStart(now: number): number {
  const local = now + berlinOffsetMs(now);
  const d = new Date(local);
  const midnightLocal = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  // Offset zur Mitternacht selbst (Sommer-/Winterzeit), zweimal angenaehert
  let t = midnightLocal - berlinOffsetMs(now);
  t = midnightLocal - berlinOffsetMs(t);
  return t;
}

// ZOE 1.6 (03): EINE gemeinsame Tagesregel fuer ZOE-Ansicht, altes LIVE-Raster
// (lib/live/data.ts selectInput) und Scout 1.1 (lib/scout/project-bindings.ts).
export function todayOnly<T>(rows: readonly T[], now: number, at: (row: T) => number): T[] {
  const start = berlinDayStart(now);
  return rows.filter((r) => {
    const t = at(r);
    return Number.isFinite(t) && t >= start;
  });
}

// ── Admin-Diagnose: Zaehlerfolge je Markt (ZOE 1.4, Ursache der "52") ─────────
// Jede Zahl ist eine Anzahl eindeutiger sec_uid (Einheit "Creator"), ausser
// rows/rooms (Raumzeilen / Raeume). Grundlage: dieselben Eingaben wie
// buildCandidates, also nur der Datenstand der letzten 6 h in live_rooms.
export interface ZoeFunnel {
  market: ZoeMarket;
  rows: number; // Raumzeilen des Marktes im Datenstand
  previousDay: number; // davon vom Vortag ohne neue Meldung (ausgeblendet)
  rooms: number; // eindeutige Raeume
  noId: number; // Raumzeilen ohne stabile ID (Identitaet offen)
  // ZOE 1.6 (aus dem alten LIVE-Raster uebernommen): Alarmstatus; null = unbekannt
  alertsArmed?: boolean | null;
  alertsOpen?: number | null;
  // ZOE 1.6 (PRIORITAET_START 2): Abdeckung der aktiven Masterliste
  coverage?: ZoeCoverage;
  coverageNow?: number; // Bezugszeit fuer das Alter der letzten Pruefung
  ids: number; // eindeutige sec_uid
  team: number; // davon eigene Creator (nie im Scouting)
  notMaster: number; // davon nicht als Masterlisten-Kandidat markiert
  master: number; // Master-Kandidaten im Datenstand (= frueherer Zaehler "Masterliste")
  liveFresh: number; // davon mit frischem LIVE-Status
  freeFresh: number; // davon frisch und raumbezogen als frei bestaetigt
  reserved: number; // davon reserviert (Gruen, egal von wem)
  globalOff: number; // davon global ausgeschlossen (altes Rot)
  hiddenMine: number; // davon fuer den Betrachter persoenlich ausgeblendet
  visible: number; // alle persönlich sichtbaren Scout-Profile vor Suche, Supporter-Filter und Seitenteilung
  visibleBySource?: { master: number; neu: number; backstage: number; unknown: number };
  // 23.12. (Pruefer A/B): Master-Creator (Abdeckung je Creator), deren freie Karte als neu/Backstage zaehlt,
  // weil ihr aktueller Raum neu ist - schliesst die Rechnung der Zaehlerfolge
  masterAlsNeu?: number;
}

// ── Abdeckung der Masterliste (ZOE 1.6) ─────────────────────────────────────
// Grundlage ist die gesamte aktive Masterliste; der Feed ist nur eine Stichprobe.
// masterTotal kommt vom Dienst auf dem Haupt-PC (Health-Zeile service=master_list,
// rooms_seen = Anzahl, last_success_at = Exportzeit); fehlt sie: null = unbekannt.
export interface ZoeCoverage {
  masterTotal: number | null; // aktive Masterliste des Marktes (Profile)
  masterAt: number | null; // Stand der Masterliste (ms)
  seenToday: number; // davon heute im Feed gesichtet (eindeutige sec_uid; Datenstand max. 6 h)
  checkedFresh: number; // davon frisch und raumbezogen geprueft (Frist checkTTL)
  checked2h: number; // mindestens ein eindeutiges Ergebnis in 2 h
  unresolved2h?: number; // Antworten in 2 h, aber keine einzige Entscheidung
  lastCheckAt: number | null; // juengstes eindeutiges Ergebnis des Marktes (ms)
}

// Equal timestamps with conflicting outcomes must never depend on row order.
function indexCheck(map: Map<string, CandCheck>, c: CandCheck) {
  const prior = map.get(c.id);
  if (!prior || c.at > prior.at) map.set(c.id, c);
  else if (c.at === prior.at && (prior.room !== c.room || prior.eligible !== c.eligible))
    map.set(c.id, { id: c.id, market: prior.market, room: c.room, at: c.at, eligible: null });
  else if (c.at === prior.at && prior.invitation !== c.invitation)
    map.set(c.id, { ...prior, invitation: undefined });
}

// Creator-IDs (stabil) mit heutigem Masterbeleg im Markt: mindestens ein heutiger Raum mit inMaster
function masterIdsToday(input: CandInput, market: ZoeMarket): Set<string> {
  const out = new Set<string>();
  for (const r of todayOnly(input.rooms, input.now, (x) => x.at))
    if (r.market === market && hasStableId(r.id) && r.inMaster && r.at <= input.now) out.add(r.id as string);
  return out;
}

export function coverageFor(
  input: CandInput,
  market: ZoeMarket,
  master: { total: number | null; at: number | null },
): ZoeCoverage {
  const teamIds = new Set(input.rooms.filter((r) => r.isTeam && r.id).map((r) => r.id as string));
  const latest = new Map<string, CandRoom>();
  for (const r of todayOnly(input.rooms, input.now, (x) => x.at)) {
    if (r.market !== market || !hasStableId(r.id) || teamIds.has(r.id)) continue;
    const prev = latest.get(r.id);
    if (!prev || prev.at < r.at || (prev.at === r.at && prev.room < r.room)) latest.set(r.id, r);
  }
  // Zaehlung je Creator-ID und Markt (Entscheidung Codex/Oberchat 23.12.): Master, sobald heute ein Raum dieses
  // Creators im Markt selbst als Master belegt ist; die Pruefungen beziehen sich weiter auf den juengsten Raum.
  // Die Karte (Quelle je Raum) bleibt davon unberuehrt, ein alter Masterstatus wird nicht auf den neuen Raum uebertragen.
  const masterIds = masterIdsToday(input, market);
  for (const [id, r] of latest) if (!masterIds.has(id) || r.at > input.now) latest.delete(id);
  let last: number | null = null;
  const decided = new Set<string>();
  // Für die Frische muss auch eine neuere unklare Antwort ein altes Ja verdrängen.
  // Die historische Abdeckung zählt je Profil mindestens ein Ja oder Nein im Fenster.
  const newest = new Map<string, CandCheck>();
  for (const c of input.checks) {
    if (c.market !== market || !Number.isFinite(c.at) || c.at > input.now || input.now - c.at > 7_200_000) continue;
    const definite = c.eligible === true || c.eligible === false;
    if (definite && (last === null || c.at > last)) last = c.at;
    if (!latest.has(c.id)) continue;
    if (definite) decided.add(c.id);
    indexCheck(newest, c);
  }
  const fresh = new Set<string>();
  for (const [id, c] of newest) {
    const r = latest.get(id)!;
    if ((c.eligible === true || c.eligible === false) && c.room === r.room && c.at >= r.start && input.now - c.at <= input.checkTTL) fresh.add(id);
  }
  const total = typeof master.total === "number" && Number.isSafeInteger(master.total) && master.total >= 0 ? master.total : null;
  return {
    masterTotal: total,
    masterAt: typeof master.at === "number" && Number.isFinite(master.at) ? master.at : null,
    seenToday: latest.size,
    checkedFresh: fresh.size,
    checked2h: decided.size,
    ...(newest.size > decided.size ? { unresolved2h: newest.size - decided.size } : {}),
    lastCheckAt: last,
  };
}

export function coverageText(c: ZoeCoverage, now: number): string {
  const pct = (n: number) => (c.masterTotal ? ` (${((n / c.masterTotal) * 100).toLocaleString("de-DE", { maximumFractionDigits: 2 })} %)` : "");
  const age = c.lastCheckAt === null
    ? "noch keine Prüfung mit eindeutigem Ergebnis in 2 h"
    : `letzte Prüfung vor ${Math.max(0, Math.floor((now - c.lastCheckAt) / 60_000))} min (eindeutiges Ergebnis)`;
  return (
    `Abdeckung: aktive Masterliste ${c.masterTotal === null ? "unbekannt (Dienst meldet sie noch nicht)" : c.masterTotal.toLocaleString("de-DE")}` +
    // Codex P2: der Datenstand reicht nur 6 h zurueck, das steht so in der Anzeige
    ` · heute gesichtet (letzte 6 h) ${c.seenToday}${pct(c.seenToday)}` +
    ` · frisch geprüft ${c.checkedFresh}${pct(c.checkedFresh)}` +
    ` · in 2 h eindeutig geprüft ${c.checked2h}` +
    (c.unresolved2h ? ` · ohne eindeutiges Ergebnis ${c.unresolved2h}` : "") +
    ` · Markt insgesamt: ${age}.`
  );
}

// Zaehlerfolge als eine Zeile fuer den Hinweis (ABNAHME_SCOUT_0003, Fall FR ohne Treffer)
export function funnelText(f: ZoeFunnel): string {
  const v = f.visibleBySource;
  const total = v && f.visible > 0
    ? ` Scouting vor Suche und Supporter-Filter · ${f.visible} sichtbar insgesamt · ${v.master} Masterliste · ${v.neu} neu · ${v.backstage} Backstage` +
      (v.unknown ? ` · ${v.unknown} ohne Quelle` : "") + "."
    : v ? " Kein bestätigtes freies Profil für dich sichtbar." : "";
  return (
    `Zählerfolge ${f.market}: ${f.rows} Raumzeilen` +
    (f.previousDay ? ` (davon ${f.previousDay} vom Vortag ausgeblendet)` : "") +
    ` → ${f.ids} Creator → −${f.team} eigene → −${f.notMaster} nicht Masterliste → ${f.master} Master-Kandidaten` +
    ` → ${f.liveFresh} frisch LIVE → ${f.freeFresh} frisch als frei geprüft` +
    ` → −${f.reserved} reserviert, −${f.globalOff} global aus, −${f.hiddenMine} für mich ausgeblendet → ${v?.master ?? f.visible} aus der Masterliste angezeigt` +
    (f.masterAlsNeu ? ` (dazu ${f.masterAlsNeu} Master-Creator mit Karte neu/Backstage, aktueller Raum neu)` : "") + "." + total +
    // ZOE 1.6: Restfunktionen des alten LIVE-Rasters
    ` Identität offen (ohne stabile ID, nie entscheidbar): ${f.noId} Raumzeilen.` +
    (f.coverage ? " " + coverageText(f.coverage, f.coverageNow ?? Date.now()) : "") +
    (f.alertsArmed === undefined
      ? ""
      : f.alertsArmed === null
        ? " Der Status der Raumalarme ist unbekannt."
        : f.alertsArmed
          ? ` Raumalarme aktiv · DE und FR · letzte 24 Stunden · ${f.alertsOpen == null ? "Anzahl unbekannt" : `${f.alertsOpen} offen`}.`
          : " Raumalarme für DE und FR sind ausgeschaltet.")
  );
}

// Leeres Scouting: "Keine geprüften freien Lives" nur bei aktueller Quelle und
// wenn kein frisch LIVE-Profil mehr auf eine Pruefung wartet. Sonst der Grund.
// P0-1133: positive Treffer sind nutzbar. Eine Stichprobe ohne Treffer
// beweist hingegen keine Null, auch bei gesundem Feed (Dashboard und Scout).
export function scoutGap(
  hits: number | null, coverage: ZoeCoverage | undefined, unchecked: number,
): string | null {
  if (hits != null && hits > 0) return null;
  if (coverage?.unresolved2h && coverage.checked2h === 0)
    return "Für die gesichteten Masterprofile liegt in den letzten 2 Stunden kein eindeutiges Ergebnis vor";
  // Hotfix 7.1.6 (P1-2): bei vorhandenen frischen Ergebnissen genau formulieren, mit letzter Pruefung
  if (unchecked > 0 && coverage && (coverage.checkedFresh > 0 || coverage.checked2h > 0)) {
    const at = coverage.lastCheckAt;
    const hm = at != null && Number.isFinite(at)
      ? new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at))
      : null;
    return "Noch kein freies LIVE bestätigt. Weitere Prüfungen offen" + (hm ? ` · letzte Prüfung ${hm}` : "");
  }
  if (unchecked > 0) return "Aktuelle Freigabeprüfung fehlt";
  if (!coverage || coverage.masterTotal == null) return "Abdeckung unbekannt";
  if (coverage.masterTotal === 0) return "Kein aktiver Masterbestand gemeldet";
  if (coverage.checked2h === 0) return coverage.lastCheckAt != null
    ? "Keine Prüfung in den letzten 2 Stunden für die heute gesichteten Masterprofile belegt"
    : "Keine Prüfung in den letzten 2 Stunden belegt";
  if (coverage.seenToday < coverage.masterTotal || coverage.checkedFresh < coverage.masterTotal)
    return "Masterliste nur teilweise geprüft";
  return null;
}

export function scoutEmptyText(
  f: Pick<ZoeFunnel, "liveFresh" | "master">,
  feed: { ok: boolean; label: string },
  unchecked: number,
): string {
  if (!feed.ok) return `${feed.label}. Ohne aktuelle Quelle wird nichts als frei gemeldet, das ist kein Nullwert.`;
  if (unchecked > 0) {
    return `${unchecked} ${unchecked === 1 ? "LIVE-Profil" : "LIVE-Profile"} ohne frische Einladbarkeitsprüfung. Nur positiv geprüfte Kandidaten können als frei erscheinen.`;
  }
  if (f.liveFresh === 0) {
    return `Für die ${f.master} gesichteten Master-Kandidaten fehlt ein aktueller LIVE-Nachweis.`;
  }
  return `Keine geprüften freien Lives. Alle ${f.liveFresh} LIVE-Profile sind geprüft und reserviert, ausgeblendet, global aus oder nicht frei.`;
}

export function funnelFor(input: CandInput, list: ZoeProfile[], market: ZoeMarket): ZoeFunnel {
  const all = input.rooms.filter((r) => r.market === market);
  const dayStart = berlinDayStart(input.now);
  const rows = all.filter((r) => r.at >= dayStart);
  const teamIds = new Set(input.rooms.filter((r) => r.isTeam && r.id).map((r) => r.id as string));
  const latest = new Map<string, CandRoom>();
  for (const r of rows) {
    // Pruefer B P3 (9abc56c): nicht endliche Zeiten wie in coverageFor (todayOnly) nie als juengster Raum
    if (!hasStableId(r.id) || !Number.isFinite(r.at)) continue;
    const prev = latest.get(r.id);
    if (!prev || prev.at < r.at || (prev.at === r.at && prev.room < r.room)) latest.set(r.id, r);
  }
  const ids = [...latest.keys()];
  const team = ids.filter((id) => teamIds.has(id));
  const rest = ids.filter((id) => !teamIds.has(id));
  // je Creator-ID und Markt: Master, wenn heute ein Raum des Creators im Markt selbst als Master belegt ist
  const masterIds = masterIdsToday(input, market);
  // Codex P2-2 (35f5156): wie coverageFor - ist der juengste Raum zukuenftig, zaehlt der Creator nicht als Master
  const master = rest.filter((id) => masterIds.has(id) && latest.get(id)!.at <= input.now);
  // Codex P2-1 (35f5156): die Aufteilung nach Quelle folgt der Karte (Kennung des juengsten Raums wie bis 0453cda),
  // nicht der Creator-Abdeckung - eine Karte "neu" zaehlt als neu, auch wenn der Creator heute einen Masterraum hat
  const masterSet = new Set(rest.filter((id) => latest.get(id)!.inMaster));
  const byId = new Map(list.filter((p) => p.market === market && !p.own).map((p) => [p.id, p]));
  // Gleiches Sichtbarkeitskriterium wie countsFor. Die bisherigen Vorstufen
  // zählen nur die Masterliste. byId enthält den ganzen Markt vor Seitenteilung.
  const visibleBySource = { master: 0, neu: 0, backstage: 0, unknown: 0 };
  for (const p of byId.values()) {
    if (!istFreiLive(p)) continue;
    if (masterSet.has(p.id)) visibleBySource.master++;
    else if (p.quelle === "backstage") visibleBySource.backstage++;
    else if (p.quelle === "neu") visibleBySource.neu++;
    else visibleBySource.unknown++;
  }
  const dec = new Map(input.decisions.map((d) => [d.id, d]));
  const hidden = input.hidden ?? new Set<string>();
  const of = (pred: (id: string) => boolean) => master.filter(pred).length;
  // Codex P2: "frisch frei" direkt aus den Pruefungen (raumbezogen, positiv,
  // frisch, nach Sitzungsbeginn), NICHT aus freeIds: select() filtert dort
  // Reservierte und global Ausgeschlossene schon heraus.
  // Eine aktuelle, eindeutige Prüfung je Markt und ID.
  const checkById = new Map<string, CandCheck>();
  for (const x of input.checks) {
    if (x.market !== market) continue;
    indexCheck(checkById, x);
  }
  const freshFree = (id: string) => {
    const r = latest.get(id)!;
    const c = checkById.get(id);
    return (
      byId.get(id)?.live === true &&
      !!c &&
      c.eligible === true &&
      c.room === r.room &&
      c.at >= r.start &&
      c.at <= input.now &&
      input.now - c.at <= input.checkTTL
    );
  };
  return {
    market,
    rows: all.length,
    previousDay: all.length - rows.length,
    rooms: new Set(rows.map((r) => r.room)).size,
    noId: rows.filter((r) => !hasStableId(r.id)).length,
    ids: ids.length,
    team: team.length,
    notMaster: rest.length - master.length,
    master: master.length,
    liveFresh: of((id) => byId.get(id)?.live === true),
    freeFresh: of(freshFree),
    reserved: of((id) => freshFree(id) && dec.get(id)?.state === "green"),
    globalOff: of((id) => freshFree(id) && dec.get(id)?.state === "red"),
    hiddenMine: of((id) => freshFree(id) && hidden.has(id) && dec.get(id)?.state !== "green" && dec.get(id)?.state !== "red"),
    visible: visibleBySource.master + visibleBySource.neu + visibleBySource.backstage + visibleBySource.unknown,
    visibleBySource,
    // Codex P2 (d9617f5): nur tatsaechlich sichtbare Karten (gleiches Kriterium wie visibleBySource), sonst zaehlte
    // z. B. eine Karte mit ungueltigem Handle mit, die nie angezeigt wird
    masterAlsNeu: master.filter((id) => {
      const p = byId.get(id);
      return !latest.get(id)!.inMaster && !!p && istFreiLive(p) && freshFree(id) && dec.get(id)?.state !== "green" &&
        dec.get(id)?.state !== "red" && !hidden.has(id);
    }).length,
  };
}

// ── IDs ────────────────────────────────────────────────────────────────────

// Gleiche Regel wie live_decisions.creator_id (Migration 0068).
export const SEC_UID_RE = /^[A-Za-z0-9_.-]{1,128}$/;

// In der neuen App ist ein führender Punkt bei Team und Scouting zulässig.
export function liveHandleOk(h: unknown): boolean {
  if (typeof h !== "string") return false;
  const x = h.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{2,24}$/.test(x) && !x.endsWith(".");
}

export function hasStableId(id: unknown): id is string {
  return typeof id === "string" && SEC_UID_RE.test(id);
}

// ── Sichten und Zaehler ─────────────────────────────────────────────────────

/** Geprueft frei und aktuell LIVE (Zaehler "frei", Glocke, Zusage). Seit Update 7 = inView("live"). */
export function istFreiLive(p: ZoeProfile): boolean {
  return inView(p, "live");
}

/** Update 7: aktuell LIVE, noch ohne frische Pruefung (nur als Zahl "in Prüfung" im Kopf). */
export function istInPruefung(p: ZoeProfile): boolean {
  // ANZEIGE-0632: positiv gepruefte Backstage-Vorschlaege sind geprueft, nicht "in Pruefung"
  return !p.own && p.live === true && p.eligible === "unknown" && p.pruefung === undefined && p.status === "active" &&
    p.hidden !== true && liveHandleOk(p.handle) && hasStableId(p.id);
}

export function inView(p: ZoeProfile, view: ZoeView): boolean {
  switch (view) {
    case "live":
      // Update 7 (Korrektur Nesip 22.12.): nur geprueft FREIE, aktuell LIVE gesichtete Kandidaten.
      // Persoenlich abgelehnte (hidden) erscheinen fuer diesen Nutzer nie wieder (live_personal_hides
      // ohne Ablauf, Schluessel sec_uid), fuer andere Nutzer weiter.
      return (
        !p.own &&
        p.live === true &&
        p.eligible === "free" &&
        liveHandleOk(p.handle) &&
        p.status === "active" &&
        p.hidden !== true &&
        hasStableId(p.id)
      );
    case "master":
      // STUDIO-0652: reine Backstage-Vorschlaege gehoeren nicht in die Masterlisten-Sicht
      return !p.own && p.status !== "off" && p.hidden !== true && p.quelle !== "backstage" && hasStableId(p.id);
    case "mine":
      return !p.own && p.status === "mine" && hasStableId(p.id);
    case "hidden":
      return !p.own && p.hidden === true && hasStableId(p.id);
    case "off":
      return !p.own && p.status === "off" && hasStableId(p.id);
    case "today":
      return p.own && p.live === true;
    case "own":
    case "push":
      return p.own;
  }
}

export function countsFor(list: ZoeProfile[], market: ZoeMarket, ownLive?: number | null): ZoeCounts {
  const m = list.filter((p) => p.market === market);
  const live = m.filter(istFreiLive);
  return {
    master: m.filter((p) => inView(p, "master")).length,
    off: m.filter((p) => inView(p, "off")).length,
    hidden: m.filter((p) => inView(p, "hidden")).length,
    mine: m.filter((p) => inView(p, "mine")).length,
    // Backstage-Zaehler hat Vorrang (die Liste kann gekuerzt sein, DE zeigt oft nur 8)
    own: ownLive !== undefined ? ownLive : m.filter((p) => inView(p, "today")).length,
    live: live.length,
    watch: live.filter((p) => !!p.watch).length,
    pruefung: m.filter(istInPruefung).length,
  };
}

export function normalizeSearch(s: unknown): string {
  if (typeof s !== "string") return "";
  return s.trim().replace(/^@+/, "").toLowerCase().slice(0, 64);
}

// Absteigend nach Kennzahl; echte 0 vor fehlendem Wert; laufende vor nicht
// laufenden; bei Gleichstand ID aufsteigend (stabile Reihenfolge ueber Seiten).
export function compareProfiles(order: ZoeOrder): (a: ZoeProfile, b: ZoeProfile) => number {
  const byId = (a: ZoeProfile, b: ZoeProfile) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (order === "name") {
    return (a, b) => {
      const first = normalizeSearch(a.handle), second = normalizeSearch(b.handle);
      return first < second ? -1 : first > second ? 1 : byId(a, b);
    };
  }
  const key = order === "eyes" ? "eyes" : order === "minutes" ? "minutes" : "diamonds";
  return (a, b) => {
    const la = a.live === true ? 1 : 0;
    const lb = b.live === true ? 1 : 0;
    if (la !== lb) return lb - la;
    const x = a[key];
    const y = b[key];
    if (x === null && y !== null) return 1;
    if (y === null && x !== null) return -1;
    if (x !== null && y !== null && x !== y) return y - x;
    return byId(a, b);
  };
}

// Supporter-Filter. "gift" verlangt ein dem Creator zugeordnetes Geschenk
// (Gast/unbekannt zaehlt nie), "visit" nur Anwesenheit. Beides getrennt.
export function supportMatches(p: ZoeProfile, req: ZoeRequest): boolean {
  const mode: ZoeSupportFilter = req.only ? "gift" : req.support ?? "all";
  if (mode === "all") return true;
  const s = p.supporter;
  // Mit Block entscheidet der Block (auch nach Ende des Lives, watch ist dann leer).
  // Ohne Block nur der Kachel-Hinweis, der serverseitig nur aus zugeordneten Geschenken entsteht.
  if (mode === "gift") return s ? s.state === "ok" && s.giftTotal > 0 : !!p.watch;
  return !!s && s.state === "ok" && s.visitTotal > 0;
}

export interface PageResult {
  total: number;
  items: ZoeProfile[];
  offset: number;
}

// Pruefer B P2 (Folge-Update): today/push liefern alle Treffer; nach den Messwerten je Feld dort neu
// sortieren (keine weitere Abfrage). Seitenweise Ansichten nicht: die Reihenfolge ueber Seiten bleibt.
export function resortAfterFields(items: ZoeProfile[], req: Pick<ZoeRequest, "view" | "order">): void {
  if (req.view === "today" || req.view === "push") items.sort(compareProfiles(req.order));
}

export function queryProfiles(all: ZoeProfile[], req: ZoeRequest): PageResult {
  const q = normalizeSearch(req.search);
  const hits = all
    .filter((p) => p.market === req.market && inView(p, req.view))
    .filter((p) => supportMatches(p, req) && (!q || p.handle.toLowerCase().includes(q)))
    .sort(compareProfiles(req.order));
  // Alle aktuell eigenen Lives aus einem Stand. Keine zweite Abfrage mit
  // wechselnder Reihenfolge. Masterliste und Scouting bleiben seitenweise.
  if (req.view === "today" || req.view === "push") return { total: hits.length, items: hits, offset: 0 };
  const limit = Math.min(Math.max(1, Math.floor(req.limit) || PAGE_SIZE), MAX_PAGE_SIZE);
  let offset = Math.max(0, Math.floor(req.offset) || 0);
  if (offset >= hits.length) offset = 0;
  return { total: hits.length, items: hits.slice(offset, offset + limit), offset };
}

// ── Kandidaten aus den LIVE-Tabellen (0068) ────────────────────────────────

export interface CandRoom {
  id: string | null; // sec_uid oder null (Identitaet offen)
  market: ZoeMarket;
  room: string;
  handle: string;
  status: "live" | "ended" | "unknown" | "error";
  measuredAt?: number | null; // Zeitpunkt der Raummessung, nicht des LIVE-Status
  at: number; // status_at
  start: number; // started_at oder erste Sichtung
  startKnown: boolean;
  inMaster: boolean;
  neu?: boolean; // (b) neuer Feed-Kandidat ohne Masterliste
  backstage?: boolean; // (c) reiner Backstage-Vorschlag (Label "backstage" ohne "neu")
  // ANZEIGE-0632: in_master genau dieser Raumzeile (Bedingung von live_decide). Fehlt = wie inMaster.
  roomInMaster?: boolean;
  frSuche?: boolean; // FR-Suche (Label "fr_suche"), Sichtung bis 15 min frisch
  isTeam: boolean;
  diamonds: number | null;
  viewersNow: number | null;
  viewersTotal: number | null;
  likes: number | null;
  // Meine Creator 1.4: Diamanten nur ab Beobachtungsbeginn (Raumverbindung kam spaeter)
  diamondsPartial?: boolean;
  // Folge-Update 2324: dasselbe ohne Bezug zum Diamantenwert (fuer spaeter ergaenzte Feldwerte)
  lateObserve?: boolean;
}

/** ANZEIGE-0632: Kennung einer Raumzeile fuer die Anzeige. neu = Kandidat ausserhalb der Masterliste (Label
 *  "neu" oder "backstage", wie bisher); backstage nur fuer reine Backstage-Vorschlaege (bei "neu" + "backstage"
 *  gilt "neu"). Masterlisten-Zeilen tragen keine der beiden. */
export function raumKennung(row: { in_master?: boolean | null; labels?: unknown }): { neu: boolean; backstage: boolean } {
  const l = Array.isArray(row.labels) ? row.labels : [];
  const ausserhalb = row.in_master !== true;
  return { neu: ausserhalb && (l.includes("neu") || l.includes("backstage")), backstage: ausserhalb && !l.includes("neu") && l.includes("backstage") };
}

export interface CandCheck {
  invitation?: "regular" | "premium";
  id: string;
  market: ZoeMarket;
  room: string | null;
  eligible: boolean | null;
  at: number;
  invite?: "regular" | "premium"; // nur aus der Prüfzeile (zoe:invite:*)
}

export interface CandDecision {
  id: string;
  handle: string;
  market: ZoeMarket;
  state: "green" | "red" | "withdrawn";
  version: number;
  // ZOE 1.1: Besitzer der Entscheidung (live_decisions.decided_by), null = unbekannt
  by?: string | null;
}

export interface CandOwn {
  handle: string;
  market: ZoeMarket;
  // im neuesten Backstage-Stand gelistet?
  listed: boolean;
  diamonds: number | null;
  /** Karten-Korrektur P2-1: diamonds stammt aus einer gerundeten K/M-Angabe der Uebersicht */
  diamondsRounded?: boolean;
  /** Karten-Korrektur P1-2: Messzeit des Diamantenwerts (Stand der Uebersicht oder Team-Liste) */
  diamondsAt?: number;
  teamMeasuredAt?: number;
  /** 7.1.10: eigene Messzeit der Dauer, wenn sie aus einem aelteren Team-Stand ergaenzt wurde. */
  teamDurationAt?: number;
  /** Folgecommit f7fce46: eigene Messzeit der Schaetzung totalEst, wenn sie aus einem aelteren Team-Stand ergaenzt wurde. */
  teamEstAt?: number;
  teamMetrics?: { start: number | null; eyes: number | null; views: number | null;
    average?: number | null; plays?: number | null; likes?: number | null; duration?: number | null;
    totalEst?: number | null; avgEst?: number | null };
  roomId?: string | null; // aus der vollstaendigen Backstage-Liste, falls geliefert (Text)
}

// TikTok-Raum-IDs bleiben Text (bis 20 Stellen, groesser als Number.MAX_SAFE_INTEGER)
export const ROOM_ID_RE = /^[1-9][0-9]{0,19}$/;
export function roomIdText(v: unknown): string | null {
  return typeof v === "string" && ROOM_ID_RE.test(v) ? v : null;
}

// Werte und Gruende fuer einen eigenen Creator. room = laufender Team-Raum aus
// live_rooms (Feed oder Raumverbindung), falls vorhanden.
export function ownMetrics(
  o: CandOwn,
  live: boolean | null,
  room: CandRoom | undefined,
  now: number,
): Pick<ZoeProfile, "diamonds" | "eyes" | "minutes" | "views" | "likes" | "notes" | "backstageRoomId" | "plays" | "average" | "measuredDuration" | "seitCa" | "viewsEst" | "averageEst" | "diamondsCalc" | "diamondsRounded" | "diamondsPartial" | "stand" | "teamAlt" | "observedLate"> {
  const notes: ZoeNotes = {};
  // Codex P2: liefert Backstage eine Raum-ID, gilt nur ein Feed-Raum mit GENAU dieser ID.
  // Sonst keine Kennzahlen aus einem anderen LIVE mischen.
  const bsRoom = roomIdText(o.roomId);
  const other = !!(bsRoom && room && room.room !== bsRoom);
  if (other) room = undefined;
  if (live !== true) {
    if (live === null) {
      const why = "LIVE-Stand unklar (Backstage veraltet oder nicht lesbar)";
      notes.diamonds = notes.minutes = notes.eyes = notes.views = why;
    }
    return { diamonds: null, eyes: null, minutes: null, views: null, likes: null, notes, backstageRoomId: undefined };
  }
  let diamonds: number | null = o.diamonds;
  let diamondsCalc = false;
  // Karten-Korrektur P1-2: Messzeit je Wert. Raumwerte tragen die Zeit der Raummessung
  // (measured_at), ohne sie "Stand unbekannt". Nie die Zeit eines anderen Werts uebernehmen.
  const stand: ZoeStandMap = {};
  const roomStand = (): ZoeStand => ({ at: room?.measuredAt != null && room.measuredAt > 0 ? room.measuredAt : null, src: "room" });
  const teamAt = (t: number | null | undefined): number | null => (t != null && Number.isFinite(t) && t > 0 ? t : null);
  if (diamonds !== null) stand.diamonds = { at: teamAt(o.diamondsAt ?? o.teamMeasuredAt), src: "team" };
  if (diamonds === null) {
    if (room && room.diamonds !== null) {
      diamonds = room.diamonds;
      diamondsCalc = true;
      stand.diamonds = roomStand();
      // Hotfix 7.1.9 (02): diamonds_session war Anzahl x Katalogpreis, kein Messwert -> klar "berechnet"
      notes.diamonds = room.diamondsPartial
        ? "berechnet (Geschenke × Katalogpreis), erst ab Beobachtungsbeginn, kein Backstage-Wert"
        : "berechnet (Geschenke × Katalogpreis), kein Backstage-Wert";
    } else notes.diamonds = room ? "Backstage und Raum ohne Diamantenwert" : other ? "Backstage ohne Wert, " + noRoomShort(other) : "Backstage ohne Wert, kein Raum verbunden";
  }
  const noRoom = other
    ? "Feed zeigt einen anderen Raum als Backstage, Werte nicht übernommen"
    : "kein Raum im Feed oder in der Raumverbindung";
  // Nur im frischen Team-Snapshot derselben Sitzung. Keine Scout- oder Supporter-Freigabe.
  // Neue Felder ergaenzen fehlende Raumwerte. Eine echte 0 ist ein Messwert.
  const team = bsRoom ? o.teamMetrics : undefined;
  // Messzeit der Dauer (7.1.10, Codex-P2): eigene Zeit, wenn die Dauer aus einem aelteren Team-Stand kommt
  const durAt = o.teamDurationAt ?? o.teamMeasuredAt ?? null;
  const start = room?.startKnown ? room.start : team?.start;
  const minutes = team?.duration != null ? Math.floor(team.duration / 60)
    : start != null && start > 0 && start <= now ? Math.floor((now - start) / 60_000) : null;
  if (minutes === null) notes.minutes = room ? "Startzeit unbekannt" : noRoom;
  // Folgeauftrag P1-2: Dauer bei Messung traegt die Messzeit des Team-Stands, sonst "aus Startzeit berechnet"
  if (minutes !== null) stand.minutes = team?.duration != null ? { at: teamAt(durAt), src: "team" } : { at: null, src: "start" };
  // Vergleiche nur dieselbe Sitzung und zwei bekannte Messzeiten.
  // Aktuellere Werte einzeln bevorzugen. 0 ist ein echter Messwert.
  const newerTeam = !!team && o.teamMeasuredAt != null && o.teamMeasuredAt <= now &&
    room?.measuredAt != null && room.measuredAt > 0 && o.teamMeasuredAt > room.measuredAt;
  const eyes = newerTeam ? team.eyes ?? room?.viewersNow ?? null : room?.viewersNow ?? team?.eyes ?? null;
  if (eyes === null) notes.eyes = room ? "Raum ohne Zuschauerzahl" : noRoom;
  const views = newerTeam ? team.views ?? room?.viewersTotal ?? null : room?.viewersTotal ?? team?.views ?? null;
  if (views === null) notes.views = room ? "Gesamtzuschauer nicht gemeldet" : noRoom;
  // Karten-Korrektur P1-2: Herkunft genau wie die Auswahl oben bestimmen (bei newerTeam gewinnt ein
  // Team-Wert != null, sonst der Raum zuerst). Ersetzt ein Raumwert den fehlenden Team-Wert, steht das dabei.
  const pickSrc = (teamVal: number | null | undefined, roomVal: number | null | undefined): ZoeStand | undefined => {
    const fromTeam = newerTeam ? teamVal != null : roomVal == null && teamVal != null;
    if (fromTeam) return { at: teamAt(o.teamMeasuredAt), src: "team" };
    return roomVal != null ? roomStand() : undefined;
  };
  const eyesStand = pickSrc(team?.eyes, room?.viewersNow);
  const viewsStand = pickSrc(team?.views, room?.viewersTotal);
  if (eyesStand) stand.eyes = eyesStand;
  // P1-1: Wurde der Raumwert gewaehlt (gemeinsames measured_at von live_rooms wirkt durch coalesce
  // neuer), den Team-Wert mit Team-Zeit fuer den Vergleich mit dem echten Feldwert behalten.
  const teamAlt: NonNullable<ZoeProfile["teamAlt"]> = {};
  const tAt = teamAt(o.teamMeasuredAt);
  if (tAt !== null && tAt <= now) {
    if (eyesStand?.src === "room" && team?.eyes != null) teamAlt.eyes = { value: team.eyes, at: tAt };
    if (viewsStand?.src === "room" && team?.views != null) teamAlt.views = { value: team.views, at: tAt };
  }
  if (viewsStand) stand.views = viewsStand;
  // Folgecommit b0c0a43 (Codex P2): ohne Messwert zeigt das Profil die Backstage-Schaetzung; sie stammt aus
  // demselben Team-Stand und traegt dessen Messzeit
  else if (views === null && team?.totalEst != null) stand.views = { at: teamAt(o.teamEstAt ?? o.teamMeasuredAt), src: "team" };
  return {
    diamonds,
    eyes,
    minutes,
    views,
    plays: team?.plays ?? null,
    average: team?.average ?? null,
    measuredDuration: team?.duration != null,
    ...(diamondsCalc ? { diamondsCalc: true } : {}),
    ...(diamondsCalc && room?.diamondsPartial ? { diamondsPartial: true } : {}),
    ...(!diamondsCalc && diamonds !== null && o.diamondsRounded ? { diamondsRounded: true } : {}),
    stand,
    ...(teamAlt.eyes || teamAlt.views ? { teamAlt } : {}),
    ...(live === true && room?.lateObserve ? { observedLate: true } : {}),
    ...(team?.totalEst != null ? { viewsEst: team.totalEst } : {}),
    ...(team?.avgEst != null ? { averageEst: team.avgEst } : {}),
    ...(team?.duration != null && durAt != null && durAt <= now ? { seitCa: durAt - team.duration * 1000 } : {}),
    likes: room?.likes ?? team?.likes ?? null,
    notes,
    // ZOE 1.7: Feldname backstageRoomId (Text), nur eigene laufende Lives
    backstageRoomId: bsRoom ?? (room ? roomIdText(room.room) : null) ?? undefined,
  };
}

// Karten-Korrektur P1-2: Scout-Werte stammen alle aus der Raumzeile (measured_at, sonst unbekannt)
function scoutStand(r: CandRoom): ZoeStandMap {
  const s: ZoeStand = { at: r.measuredAt != null && r.measuredAt > 0 ? r.measuredAt : null, src: "room" };
  const out: ZoeStandMap = {};
  if (r.diamonds !== null) out.diamonds = s;
  // Folgeauftrag P1-2: Scout-Dauer ist immer aus der Startzeit berechnet
  if (r.startKnown) out.minutes = { at: null, src: "start" };
  if (r.viewersNow !== null) out.eyes = s;
  if (r.viewersTotal !== null) out.views = s;
  return out;
}

function noRoomShort(other: boolean): string {
  return other ? "Feed-Raum passt nicht" : "kein Raum verbunden";
}

// Zustand der eigenen LIVE-Liste. 0 nur bei bestaetigt leerer Liste.
// duplicates = doppelte Eintraege in der Quelle (Codex P2): nie "vollstaendig".
export function ownListState(shown: number, total: number | null, stale: boolean, note: string, duplicates = 0): ZoeOwnList {
  if (duplicates > 0 && !stale && total !== null) {
    return { state: "unclear", shown, total: null, note: `${duplicates} doppelte Einträge in der Backstage-Liste: Stand widersprüchlich.` };
  }
  if (stale || total === null || !Number.isSafeInteger(total) || total < 0) {
    return { state: "unclear", shown, total: null, note: note || "LIVE-Stand unklar, keine bestätigte Zahl." };
  }
  if (total === 0) {
    return shown === 0
      ? { state: "empty", shown: 0, total: 0, note: "Bestätigt: gerade niemand LIVE." }
      : { state: "unclear", shown, total: null, note: "Zähler 0, aber Profile gelistet: Stand widersprüchlich." };
  }
  if (shown < total) {
    return { state: "incomplete", shown, total, note: `Liste unvollständig: ${shown} von ${total} LIVEs geladen.` };
  }
  if (shown > total) {
    return { state: "unclear", shown, total: null, note: `Mehr Profile gelistet (${shown}) als gemeldet (${total}): Stand widersprüchlich.` };
  }
  return { state: "complete", shown, total, note: `Vollständig: ${total} von ${total} LIVEs.` };
}

export interface ZoeBeobachtet {
  lives: number; // Anzahl verschiedener gesichteter LIVE-Raeume
  avgZuschauer: number | null; // Mittel der zuletzt gemessenen Zuschauer je Raum
  seit: number; // Erste belegte Sichtung dieses Creators im gewaehlten Markt
}

export interface ZoeMasterProfile {
  follower: number | null;
  seenCount: number | null;
  firstSeen: number | null;
  lastSeen: number | null;
  ranking: number | null;
  creatorType: "Regular" | "Premium" | null; // Backstage-Abgleich je Creator, keine Raumpruefung
  quelle: "master_scout" | "france_scout";
  stand: number; // Aenderungszeit der Quelldatei
}

export interface CandInput {
  now: number;
  rooms: CandRoom[];
  checks: CandCheck[];
  // Ergebnis von select() (lib/live/selection.ts): frisch als einladbar geprueft
  freeIds: Record<ZoeMarket, Set<string>>;
  decisions: CandDecision[];
  watch: Map<string, string>; // sec_uid -> Anzeige des markierten Supporters
  // Supporter 1.4: Block je sec_uid (nur zugeordnete Geschenke, Anwesenheit getrennt)
  support?: Map<string, ZoeSupport>;
  supportByRoom?: boolean;
  own: CandOwn[];
  ownStale: Record<ZoeMarket, boolean>; // Backstage-Stand veraltet
  roomTTL: number; // Anzeige-Frist Raum (BOARD_ROOM_TTL_MS)
  checkTTL: number; // Frist Einladbarkeitspruefung (CHECK_TTL_MS)
  // ZOE 1.1: angemeldeter Nutzer (auth.uid) und seine persoenlich ausgeblendeten IDs
  viewer?: string | null;
  hidden?: Set<string>;
  // Anzeige fuer ausgeblendete Profile ohne aktuellen Raum (Handle/Markt aus live_personal_hides)
  hiddenInfo?: Map<string, { handle: string; market: ZoeMarket }>;
  // 0078: Profil je sec_uid (nur fremde Kandidaten des Markts)
  profiles?: Map<string, ZoeMasterProfile>;
  // Update 7: eigene Beobachtung je sec_uid (live_rooms, Stichprobe)
  beobachtet?: Map<string, ZoeBeobachtet>;
}

// ZOE 1.1: Gruen gehoert dem, der es gesetzt hat. Ist ein Betrachter bekannt,
// sieht nur der Besitzer "mine", alle anderen "taken" (reserviert). Ohne
// bekannten Besitzer gilt Gruen fuer andere ebenfalls als reserviert (fail-closed).
export function statusFromDb(
  state: string | null | undefined,
  by?: string | null,
  viewer?: string | null,
): ZoeStatus {
  if (state === "green") {
    if (viewer === undefined) return "mine";
    return viewer !== null && by === viewer ? "mine" : "taken";
  }
  return state === "red" ? "off" : "active";
}

function liveState(r: CandRoom, now: number, ttl: number): boolean | null {
  // FR-Suche 22.12.: Sichtungen aus der FR-Suche (Takt 15 min) gelten 15 min
  const frist = r.frSuche ? Math.max(ttl, 15 * 60_000) : ttl;
  const fresh = r.at <= now && now - r.at <= frist;
  if (r.status === "unknown" || r.status === "error") return null;
  if (r.status === "ended") return false;
  // "live", aber alte Meldung: unklar, nicht offline
  return fresh ? true : null;
}

// Kurzform des neuesten zugeordneten Geschenks fuer die Profilzeile
export function giftOf(s: ZoeSupport | null | undefined): ZoeProfile["gift"] {
  const g = s && s.state === "ok" ? s.gifts[0] : undefined;
  if (!g) return null;
  return { name: g.gift ?? "Geschenk (Name fehlt)", amount: g.count, unit: "×" };
}

export function buildCandidates(input: CandInput): ZoeProfile[] {
  const { now } = input;
  const eventKey = (room: CandRoom) => input.supportByRoom
    ? JSON.stringify([room.market, room.id, room.room]) : (room.id ?? "");
  // ZOE 1.1: undefined = altes Verhalten (Tests/Aufrufer ohne Sitzung)
  const viewer = input.viewer;
  const hidden = input.hidden ?? new Set<string>();
  const out: ZoeProfile[] = [];
  const decisionById = new Map(input.decisions.map((d) => [d.id, d]));
  const teamIds = new Set(input.rooms.filter((r) => r.isTeam && r.id).map((r) => r.id as string));

  // ZOE 1.4: Raeume vom Vortag ohne neue Meldung nicht anzeigen (Teamerkennung oben nutzt alle Zeilen)
  const dayStart = berlinDayStart(now);
  for (const market of ZOE_MARKETS) {
    // Ein Durchlauf je Markt. Bei gleicher Zeit zählt wie bisher der erste Treffer.
    const checkById = new Map<string, CandCheck>();
    for (const check of input.checks) {
      if (check.market !== market) continue;
      // 7.1.9 (00): EIN Markenformat, beide Feldnamen (Codex invitation, 03+21 invite) tragen denselben Wert
      indexCheck(checkById, { id: check.id, room: check.room, market, at: check.at, eligible: check.eligible,
        ...(check.invitation ?? check.invite ? { invitation: check.invitation ?? check.invite, invite: check.invite ?? check.invitation } : {}) });
    }
    // Match an explicit Backstage room first. Without one, consider the latest
    // status per handle, including ended and unknown. Never revive older data.
    const teamRooms = new Map<string, Map<string, CandRoom>>();
    const teamLatest = new Map<string, CandRoom>();
    // neueste Raumzeile je sec_uid in diesem Markt
    const latest = new Map<string, CandRoom>();
    for (const r of input.rooms) {
      if (r.market !== market) continue;
      if (r.isTeam && liveHandleOk(r.handle)) {
        const handle = normalizeSearch(r.handle);
        const rooms = teamRooms.get(handle) ?? new Map<string, CandRoom>();
        teamRooms.set(handle, rooms);
        for (const [map, key] of [[rooms, r.room], [teamLatest, handle]] as const) {
          const prev = map.get(key);
          if (!prev || prev.at < r.at) map.set(key, r);
          else if (prev.at === r.at && (prev.room !== r.room || prev.id !== r.id || prev.status !== r.status))
            map.set(key, { ...r, status: "unknown" });
        }
      }
      // ZOE 1.4 (03): Raeume vom Vortag ohne neue Meldung nicht als Kandidat
      if (!hasStableId(r.id) || r.at < dayStart) continue;
      const prev = latest.get(r.id);
      if (!prev || prev.at < r.at || (prev.at === r.at && prev.room < r.room)) latest.set(r.id, r);
    }
    const seen = new Set<string>();
    for (const [id, r] of latest) {
      const decision = decisionById.get(id);
      // eigene Creator nie im Scouting, in keinem Markt
      if (teamIds.has(id)) continue;
      if (!r.inMaster && !r.neu && !decision) continue;
      seen.add(id);
      const live = liveState(r, now, input.roomTTL);
      let eligible: ZoeEligible = "unknown";
      // Paket 1.7 (Abgleich): ohne gueltigen TikTok-Handle (Regel scoutLiveUrl) keine Karte
      if (live === true && input.freeIds[market].has(id) && liveHandleOk(r.handle)) eligible = "free";
      else {
        const c = checkById.get(id);
        if (
          c &&
          c.eligible === false &&
          c.room === r.room &&
          c.at >= r.start &&
          c.at <= now &&
          now - c.at <= input.checkTTL
        ) eligible = "bound";
      }
      const proof = checkById.get(id);
      // ANZEIGE-0632 (Codex-Rest P3): positiver frischer Befund fuer diesen Raum ohne Frei-Kandidat
      const positivKein = live === true && eligible === "unknown" && r.backstage === true && (r.roomInMaster ?? r.inMaster) !== true &&
        !!proof && proof.eligible === true && proof.room === r.room && proof.at >= r.start && proof.at <= now &&
        now - proof.at <= input.checkTTL;
      const media = eligible === "free" && !hidden.has(id) && (!decision || decision.state === "withdrawn") &&
        proof?.eligible === true && proof.room === r.room && proof.at >= r.start && proof.at <= now &&
        now - proof.at <= input.checkTTL && /^[1-9][0-9]{0,31}$/.test(r.room)
          ? { videoKey: r.room, scoutUntil: Math.min(r.at + (r.frSuche ? Math.max(input.roomTTL, 15 * 60_000) : input.roomTTL), proof.at + input.checkTTL) + 1 }
          : {};
      out.push({
        id,
        ...media,
        ...(media.videoKey && proof?.invitation ? { invitation: proof.invitation } : {}),
        version: decision?.version ?? 0,
        handle: r.handle,
        session: r.start,
        // B1 (Codex-P2 0731): Erstklick bindet sich an diesen Raum, auch ohne videoKey
        ...(live === true && /^[0-9]{1,32}$/.test(r.room) ? { takeRoom: r.room } : {}),
        seenAt: r.at,
        ...(r.frSuche ? { frSuche: true } : {}),
        ...(r.neu && !r.inMaster ? { neu: true } : {}),
        ...(positivKein ? { pruefung: { status: "positiv" as const, at: proof!.at } } : {}),
        // C2/C6: Der neue Feed und Backstage sind eigenständige Quellen, keine Mastereinträge.
        ...((r.roomInMaster ?? r.inMaster) !== true && !r.neu && !r.backstage
          ? { bestaetigung: "nicht_freigeschaltet" as const } : {}),
        ...(eligible === "free" && proof?.eligible === true && proof.room === r.room ? { checkedAt: proof.at } : {}),
        // Einladungsart nur aus DER Prüfung, die frei belegt (gleicher Raum, nach Raumbeginn)
        ...(eligible === "free" && proof?.eligible === true && proof.room === r.room && proof.at >= r.start && proof.invite
          ? { invitation: proof.invite } : {}),
        // Update 7: Quelle klein auf der Karte (Masterliste / neu aus dem Feed / Backstage-Vorschlag)
        // ANZEIGE-0632 (Codex P2-1): Quelle nach der aktuellen Raumzeile, nicht nach frueheren Masterraeumen
        quelle: (r.roomInMaster ?? r.inMaster) ? "master" : r.backstage ? "backstage" : "neu",
        ...(input.profiles?.get(id) ? { masterProfile: input.profiles.get(id) } : {}),
        ...(input.beobachtet?.get(id) ? { beobachtet: input.beobachtet.get(id) } : {}),
        market,
        own: false,
        live,
        status: statusFromDb(decision?.state, decision?.by ?? null, viewer),
        hidden: hidden.has(id),
        eligible,
        diamonds: live === true ? r.diamonds : null,
        // Karten-Korrektur P2-2: Scout-Diamanten sind immer berechnet (diamonds_session); Teilwert mitgeben
        ...(live === true && r.diamonds !== null ? { diamondsCalc: true, ...(r.diamondsPartial ? { diamondsPartial: true } : {}) } : {}),
        ...(live === true && r.lateObserve ? { observedLate: true } : {}),
        // Karten-Korrektur P1-2: Messzeit der Raumzeile je vorhandenem Wert
        ...(live === true ? { stand: scoutStand(r) } : {}),
        eyes: live === true ? r.viewersNow : null,
        minutes: live === true && r.startKnown ? Math.max(0, Math.floor((now - r.start) / 60_000)) : null,
        days: null,
        sessions: null,
        likes: live === true ? r.likes : null,
        views: live === true ? r.viewersTotal : null,
        watch: live === true ? input.watch.get(eventKey(r)) ?? null : null,
        gift: giftOf(input.support?.get(eventKey(r))),
        supporter: input.support?.get(eventKey(r)) ?? null,
        history: [],
      });
    }
    // Entscheidungen ohne aktuellen Raum (z. B. Rot vor Tagen) bleiben sichtbar
    for (const d of input.decisions) {
      if (d.market !== market || seen.has(d.id) || !hasStableId(d.id) || teamIds.has(d.id)) continue;
      if (d.state === "withdrawn") continue;
      seen.add(d.id);
      out.push({
        id: d.id,
        version: d.version,
        handle: d.handle,
        market,
        own: false,
        live: null,
        status: statusFromDb(d.state, d.by ?? null, viewer),
        hidden: hidden.has(d.id),
        eligible: "unknown",
        diamonds: null,
        eyes: null,
        minutes: null,
        days: null,
        sessions: null,
        likes: null,
        views: null,
        watch: null,
        gift: null,
        history: [],
      });
    }
    // ZOE 1.1: persoenlich ausgeblendete Profile ohne aktuellen Raum, damit
    // "Fuer mich ausgeblendet" einen dauerhaften Rueckweg hat (Codex-Gate P2)
    for (const [id, info] of input.hiddenInfo ?? new Map<string, { handle: string; market: ZoeMarket }>()) {
      if (info.market !== market || seen.has(id) || !hasStableId(id) || teamIds.has(id) || !hidden.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        version: 0,
        handle: info.handle,
        market,
        own: false,
        live: null,
        status: "active",
        hidden: true,
        eligible: "unknown",
        diamonds: null,
        eyes: null,
        minutes: null,
        days: null,
        sessions: null,
        likes: null,
        views: null,
        watch: null,
        gift: null,
        history: [],
      });
    }
    // Eigene Creator laut Backstage (ohne sec_uid, nur Anzeige)
    const ownSeen = new Set<string>();
    for (const o of input.own) {
      if (o.market !== market || !o.handle || ownSeen.has(o.handle)) continue;
      ownSeen.add(o.handle);
      const live = o.listed ? (input.ownStale[market] ? null : true) : false;
      const handle = normalizeSearch(o.handle);
      const specific = roomIdText(o.roomId);
      const match = specific ? teamRooms.get(handle)?.get(specific) : teamLatest.get(handle);
      const room = live === true && match && liveState(match, now, input.roomTTL) === true ? match : undefined;
      out.push({
        id: `bs:${market}:${o.handle}`,
        session: room?.start,
        version: 0,
        handle: o.handle,
        market,
        own: true,
        live,
        status: "active",
        eligible: "own",
        // Meine Creator 1.4: Werte mit Grund, Raum-ID als Text
        ...ownMetrics(o, live, room, now),
        days: null,
        sessions: null,
        // eigene Creator: Ereignisse nur ueber die stabile ID des laufenden Raums
        watch: room && hasStableId(room.id) ? input.watch.get(eventKey(room)) ?? null : null,
        gift: room && hasStableId(room.id) ? giftOf(input.support?.get(eventKey(room))) : null,
        supporter: room && hasStableId(room.id) ? input.support?.get(eventKey(room)) ?? null : null,
        history: [],
      });
    }
  }
  return out;
}

// ── Entscheidungen: ZOE-UI → live_decide ───────────────────────────────────

// ZOE 1.1: "hide"/"unhide" = persoenliches Ausblenden (nur dieser Nutzer,
// Tabelle live_personal_hides aus dem Migrationsentwurf 0071). "red" (globaler
// Ausschluss) erzeugt die Oberflaeche nicht mehr; vorhandene globale
// Ausschluesse lassen sich nur ueber "Global aktivieren" (undo) aufheben.
export type DecideAction = "green" | "red" | "undo" | "hide" | "unhide";
export type PlanReason =
  | "bad_request"
  | "no_stable_id"
  | "version_conflict"
  | "nothing_to_do"
  | "undo_first"
  | "not_owner"
  | "taken";

export type DecisionPlan =
  | { ok: true; action: DecideAction; expectedVersion: number; previous: ZoeStatus }
  | { ok: false; reason: PlanReason };

// Ziel aus der Oberflaeche: "mine" = Gruen (Zu mir), "off" = Rot (Fuer mich
// ausblenden), "active" = Rueckgaengig / Freigeben / Global aktivieren.
// current = aktuelle Zeile aus live_decisions (null = keine Entscheidung),
// by = deren Besitzer. ctx.viewer = angemeldeter Nutzer (aus der Sitzung, nie
// aus dem Browser), ctx.hidden = fuer ihn persoenlich ausgeblendet.
// version = Version, die das Geraet gesehen hat. Die Datenbank (live_decide)
// prueft dieselbe Version unter Sperre noch einmal.
export function planDecision(
  id: unknown,
  current: { state: string; version: number; by?: string | null } | null,
  target: unknown,
  version: unknown,
  ctx: { viewer?: string | null; hidden?: boolean } = {},
): DecisionPlan {
  if (!hasStableId(id)) return { ok: false, reason: "no_stable_id" };
  if (target !== "active" && target !== "off" && target !== "mine") return { ok: false, reason: "bad_request" };
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) {
    return { ok: false, reason: "bad_request" };
  }
  const curVersion = current ? current.version : 0;
  const viewer = ctx.viewer === undefined ? undefined : ctx.viewer;
  const shown = statusFromDb(current?.state, current?.by ?? null, viewer);
  const hidden = ctx.hidden === true;

  // Persoenliche Aktionen haengen NICHT an der globalen Entscheidungsversion
  // (Codex-Gate P2): eine fremde Reservierung dazwischen blockiert sie nicht.
  if (target === "off") {
    if (hidden) return { ok: false, reason: "nothing_to_do" };
    if (shown === "mine") return { ok: false, reason: "undo_first" };
    return { ok: true, action: "hide", expectedVersion: curVersion, previous: "active" };
  }
  if (target === "active" && hidden) {
    // Rueckgaengig nach "Ausblenden" bzw. "Wieder einblenden"
    return { ok: true, action: "unhide", expectedVersion: curVersion, previous: "off" };
  }
  if (curVersion !== version) return { ok: false, reason: "version_conflict" };
  if (target === "active") {
    if (shown === "active") return { ok: false, reason: "nothing_to_do" };
    // fremde Reservierung gibt nur der Besitzer zurueck
    if (shown === "taken") return { ok: false, reason: "not_owner" };
    return { ok: true, action: "undo", expectedVersion: version, previous: shown };
  }
  // target === "mine"
  if (shown === "mine") return { ok: false, reason: "nothing_to_do" };
  if (shown === "taken") return { ok: false, reason: "taken" };
  if (shown !== "active") return { ok: false, reason: "undo_first" };
  return { ok: true, action: "green", expectedVersion: version, previous: "active" };
}

export const DECIDE_MESSAGES: Record<string, string> = {
  bad_request: "Ungültige Anfrage.",
  no_stable_id: "Ohne stabile ID (sec_uid) wird nichts zugeordnet oder ausgeschlossen. Erst prüfen.",
  version_conflict: "Der Stand hat sich inzwischen geändert (anderes Gerät?). Ansicht wird neu geladen.",
  nothing_to_do: "Schon in diesem Zustand.",
  undo_first: "Erst die bestehende Entscheidung zurücknehmen, dann neu entscheiden.",
  already_decided: "Schon entschieden (anderes Gerät oder Doppelklick). Ansicht wird neu geladen.",
  nothing_to_undo: "Nichts rückgängig zu machen.",
  room_unknown: "Kein Raum mit dieser ID im Datenstand.",
  not_candidate: "Das Profil gehört zum eigenen Team oder der aktuelle Raum ist keiner Scouting-Quelle zugeordnet (Masterliste, neuer Feed-Treffer oder Backstage).",
  check_not_requested: "Es liegt keine Prüf-Anforderung vor.",
  live_not_fresh: "Der Raum ist nicht mehr als LIVE bestätigt. Nichts reserviert.",
  check_not_fresh: "Für diesen Raum fehlt eine gültige positive Prüfung. Nichts reserviert.",
  not_owner: "Diese Reservierung gehört jemand anderem. Nur der Besitzer kann sie zurückgeben.",
  taken: "Schon von jemand anderem reserviert. Ansicht wird neu geladen.",
  // ZOE 1.4 / Entwurf 0071 v1.1 (live_admin_global)
  admin_action_required: "Globales Aussortieren und Aktivieren ist eine eigene Admin-Aktion mit Bestätigung.",
  confirm_required: "Ohne Bestätigung wird nichts global geändert.",
  reason_required: "Bitte eine Begründung mit 3 bis 200 Zeichen eingeben.",
  reserved: "Reserviert. Eine Reservierung wird nie global überschrieben.",
  hide_missing:
    "Persönliches Ausblenden ist noch nicht eingerichtet (Migration 0071 offen). Es wurde nichts global deaktiviert.",
};

export type DecideOutcome =
  | { ok: true; revision: number; previous: ZoeStatus }
  // Hotfix 7.1.5: retry "pruefung" = Bestaetigen wartet nur auf eine frische Pruefung (angefordert);
  // die Oberflaeche wiederholt den Druck dann selbst, bis die Pruefung frisch ist
  | { ok: false; message: string; retry?: "pruefung" | "platz" };

// Antwort von live_decide in das ZOE-Format uebersetzen.
export function mapDecideResult(
  out: { ok?: unknown; reason?: unknown; version?: unknown } | null | undefined,
  previous: ZoeStatus,
): DecideOutcome {
  if (!out || out.ok !== true) {
    const reason = typeof out?.reason === "string" ? out.reason : "";
    return { ok: false, message: DECIDE_MESSAGES[reason] ?? "Abgelehnt." };
  }
  if (typeof out.version !== "number" || !Number.isSafeInteger(out.version)) {
    return { ok: false, message: "Antwort ohne Version. Bitte Status prüfen." };
  }
  return { ok: true, revision: out.version, previous };
}

// ── Push-Entwurf (nur Browser-Speicher, kein Versand) ─────────────────────

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// Planwoche = Mittwoch, ab dem Mi–So geplant wird. Samstag bis Dienstag:
// der kommende Mittwoch. Mittwoch bis Freitag: Mittwoch der Folgewoche
// (die laufende Woche ist schon verplant). Kalendertag in Europe/Berlin.
export function planWeek(nowMs: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const dow = WEEKDAY_INDEX[get("weekday")] ?? 0;
  const delta = (3 - dow + 7) % 7 || 7;
  const base = Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day")));
  return new Date(base + delta * 86_400_000).toISOString().slice(0, 10);
}

export function slotKey(week: string, id: string): string {
  return `zoe.push.v1.${week}.${id}`;
}

const SLOT_RE = /^(Mi|Do|Fr|Sa|So) ([01][0-9]|2[0-3]):[0-5][0-9]$/;

export function cleanSlots(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const s of raw) {
    if (typeof s === "string" && SLOT_RE.test(s) && !out.some((o) => o.slice(0, 2) === s.slice(0, 2))) out.push(s);
  }
  return out.slice(0, 5);
}

// Hotfix start-1 · Bestand fuer "Alle Creator" aus creator_backstage_meta (Backstage-Creator-Karten).
// Aktuell = Teil des neuesten Abgleichs (bis 36 h davor) und Betreuung nicht beendet.
export interface RosterRow {
  tiktok_handle_normalized: string | null;
  synced_at: string | null;
  management_period_end: string | null;
  market?: string | null; // raw_snapshot->>market, fehlt bei aelteren Zeilen (= DE)
}

export function rosterFromRows(
  rows: RosterRow[],
  now: number,
  normalize: (h: string) => string | null,
  market: "DE" | "FR" = "DE",
): { handles: string[]; at: string } | null {
  // Update 2: Bestand je Markt. raw_snapshot.market kommt ab 20.12.2026 vom Haupt-PC,
  // aeltere Zeilen ohne Markt gelten als DE.
  rows = rows.filter((r) => ((r.market ?? "").toUpperCase() || "DE") === market);
  const times = rows.map((r) => (r.synced_at ? Date.parse(r.synced_at) : NaN)).filter((t) => Number.isFinite(t));
  if (!times.length) return null;
  const newest = Math.max(...times);
  const today = new Date(now).toISOString().slice(0, 10);
  const seen = new Set<string>();
  for (const r of rows) {
    const t = r.synced_at ? Date.parse(r.synced_at) : NaN;
    if (!Number.isFinite(t) || t < newest - 36 * 3_600_000) continue;
    if (r.management_period_end && r.management_period_end < today) continue;
    const h = normalize(r.tiktok_handle_normalized ?? "");
    if (h) seen.add(h);
  }
  return seen.size ? { handles: [...seen], at: new Date(newest).toISOString() } : null;
}
