// Recruiting · Hinweise und Pruefungen (reine Logik, ohne Imports).
//
// Hinweise: Ereignisse markierter Supporter in Raeumen des Creators.
//   * Empfaenger strikt getrennt: Host / Gast / unbekannt. Ein leerer
//     Empfaenger ist nie automatisch der Host.
//   * Ein Besuch ist kein Geschenk, ein Agenturhinweis sagt nichts ueber die
//     Vertragsbindung des Hosts.
//   * Supporter erscheinen nur als Watchlist-Label bzw. Kurzkennung, nie als
//     Klarname aus den Ereignissen.

export type HintGroup = "host" | "guest" | "unknown" | "visit" | "agency";

export interface EventInput {
  eventId: string;
  market: string;
  roomId: string;
  kind: string; // gift | visit | agency_hint
  at: number;
  recipientRole: string; // host | guest | unknown
  giftName: string | null;
  giftCount: number | null;
  final: boolean;
  realtime: boolean;
  supporterRef: string | null;
}

export interface WatchRef {
  id: number;
  label: string | null;
  activatedAt: number;
  active: boolean;
}

export interface HintRow {
  eventId: string;
  market: string;
  roomId: string;
  at: number;
  group: HintGroup;
  supporter: string;
  giftName: string | null;
  giftCount: number | null;
  open: boolean; // Serie noch nicht abgeschlossen
  imported: boolean; // nicht live empfangen (Nachlauf/Import)
  // vor Aktivierung des Watchlist-Eintrags; null = unbekannt (kein bekannter
  // Watchlist-Eintrag oder Watchlist nicht lesbar), nie stillschweigend "nein"
  beforeActivation: boolean | null;
}

const WL_RE = /^wl:([0-9]{1,18})$/;

// watch = null: Watchlist nicht lesbar.
export function supporterName(ref: string, watch: Map<number, WatchRef> | null): { name: string; watch: WatchRef | null } {
  const m = WL_RE.exec(ref);
  if (m) {
    const w = watch?.get(Number(m[1])) ?? null;
    return { name: w?.label ? w.label : `Watchlist #${m[1]}`, watch: w };
  }
  if (ref.startsWith("m:")) return { name: "Markiert " + ref.slice(2, 22), watch: null };
  return { name: "Markiert #" + ref.replace(/^[a-z]+:/, "").slice(0, 6), watch: null };
}

export function groupOf(kind: string, recipientRole: string): HintGroup | null {
  if (kind === "visit") return "visit";
  if (kind === "agency_hint") return "agency";
  if (kind !== "gift") return null;
  if (recipientRole === "host") return "host";
  if (recipientRole === "guest") return "guest";
  return "unknown";
}

// Nach Zeit absteigend, je Ereignis-ID nur ein Eintrag.
export function buildHints(events: EventInput[], watch: Map<number, WatchRef> | null, now: number): HintRow[] {
  const seen = new Set<string>();
  const out: HintRow[] = [];
  for (const e of events) {
    if (!e.supporterRef || seen.has(`${e.market}:${e.eventId}`)) continue;
    if (!Number.isFinite(e.at) || e.at > now) continue;
    const group = groupOf(e.kind, e.recipientRole);
    if (!group) continue;
    seen.add(`${e.market}:${e.eventId}`);
    const s = supporterName(e.supporterRef, watch);
    out.push({
      eventId: e.eventId,
      market: e.market,
      roomId: e.roomId,
      at: e.at,
      group,
      supporter: s.name,
      giftName: group === "visit" || group === "agency" ? null : e.giftName,
      giftCount: group === "visit" || group === "agency" ? null : e.giftCount,
      open: !e.final,
      imported: !e.realtime,
      beforeActivation: s.watch === null ? null : e.at < s.watch.activatedAt,
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

export const GROUP_LABEL: Record<HintGroup, string> = {
  host: "Geschenk an Host",
  guest: "Geschenk an Gast",
  unknown: "Geschenk, Empfänger unbekannt",
  visit: "Besuch (kein Geschenk)",
  agency: "Agenturhinweis (sagt nichts über Vertragsbindung)",
};

// ── Einladbarkeitspruefungen ────────────────────────────────────────────────

export interface CheckInput {
  market: string;
  roomId: string | null;
  result: string; // eligible | not_eligible | unknown | error
  at: number;
}

export type CheckState = "eligible" | "not_eligible" | "unknown" | "error" | "missing" | "conflict";

export interface CheckSummary {
  state: CheckState;
  at: number | null;
  stale: boolean; // aelter als ttl -> erneut pruefen
  otherRoom: boolean; // Pruefung gehoert zu einem anderen Raum
}

// Neueste Pruefung eines Marktes. Gleichzeitige widerspruechliche Pruefungen
// sperren (fail-closed). "unbekannt", "Fehler" und "nicht einladbar" bleiben
// getrennt; nur "eligible" + frisch + gleicher Raum ist positiv.
export function checkSummary(
  checks: CheckInput[],
  market: string,
  roomId: string | null,
  now: number,
  ttlMs: number,
): CheckSummary {
  const own = checks.filter((c) => c.market === market && Number.isFinite(c.at) && c.at <= now);
  if (own.length === 0) return { state: "missing", at: null, stale: false, otherRoom: false };
  const newest = Math.max(...own.map((c) => c.at));
  const top = own.filter((c) => c.at === newest);
  const results = new Set(top.map((c) => c.result));
  const known = ["eligible", "not_eligible", "unknown", "error"];
  const state: CheckState =
    results.size > 1 ? "conflict" : known.includes(top[0].result) ? (top[0].result as CheckState) : "unknown";
  return {
    state,
    at: newest,
    stale: now - newest > ttlMs,
    otherRoom: roomId !== null && top.some((c) => c.roomId !== roomId),
  };
}

export function isPositiveCheck(s: CheckSummary): boolean {
  return s.state === "eligible" && !s.stale && !s.otherRoom;
}

export const CHECK_LABEL: Record<CheckState, string> = {
  eligible: "einladbar",
  not_eligible: "nicht einladbar (gebunden oder unzulässig)",
  unknown: "unbekannt",
  error: "Prüfung fehlgeschlagen",
  missing: "keine Prüfung",
  conflict: "widersprüchlich (gesperrt)",
};
