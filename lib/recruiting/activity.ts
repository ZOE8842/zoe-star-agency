// Recruiting · Aktivitaet eines Creators aus live_rooms (reine Logik, ohne Imports).
//
// Grundsaetze (00-ERST-LESEN-ZOE.md §4, 04-Scouting-LIVE.md):
//   * Eine Sitzung = ein Raum (room_id). Derselbe Raum in DE und FR ist EINE
//     Sitzung. Mehrere Messungen oder Sichtungen desselben Raums sind keine
//     weiteren Sitzungen ("Sichtungen ≠ eigene Sitzungen").
//   * Die erste Sichtung ist kein Startzeitpunkt. Ohne bekannten Start wird
//     die erste Sichtung nur zur Einordnung ins Zeitfenster genutzt und als
//     "Start unbekannt" gekennzeichnet.
//   * Die Erfassung ist unvollstaendig (Feed-Abdeckung). Alle Zahlen sind
//     daher "mindestens … beobachtet seit …". Fehlende Werte bleiben null
//     (Anzeige "–"), echte Null bleibt 0.

export const DAY_MS = 86_400_000;
// gleiche Anzeige-Frist wie das LIVE-Raster (BOARD_ROOM_TTL_MS, 7 Minuten)
export const LIVE_FRESH_MS = 7 * 60_000;

export interface RoomInput {
  market: string;
  roomId: string;
  startedAt: number | null; // Start laut Raumdaten
  firstSeenAt: number; // erste Sichtung durch uns
  status: "live" | "ended" | "unknown" | "error";
  statusAt: number;
  measuredAt: number | null;
  observedSince: number | null; // Beginn der Raumverbindung (Abdeckung der Zaehler)
  likes: number | null;
  diamonds: number | null;
  viewersTotal: number | null;
  followerCount: number | null;
  handle: string;
  handleSeenAt: number;
}

export type SessionState = "live" | "ended" | "open";

export interface Session {
  roomId: string;
  markets: string[];
  start: number; // Start oder erste Sichtung
  startKnown: boolean;
  state: SessionState; // open = Ende nicht erfasst / Status unklar
  endReportedAt: number | null; // Zeitpunkt der Meldung "beendet" (nicht das echte Ende)
  minDurationMs: number | null; // mindestens beobachtete Dauer, null = unbekannt
  likes: number | null;
  diamonds: number | null;
  diamondsPartial: boolean; // Zaehler erst nach dem Start verbunden
  viewersTotal: number | null;
  measuredAt: number | null;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

// Mehrere Zeilen desselben Raums (z. B. DE und FR) zu einer Sitzung.
export function buildSessions(rows: RoomInput[], now: number): Session[] {
  const byRoom = new Map<string, RoomInput[]>();
  for (const r of rows) {
    if (typeof r.roomId !== "string" || r.roomId.length === 0 || !finite(r.firstSeenAt) || !finite(r.statusAt)) continue;
    const list = byRoom.get(r.roomId) ?? [];
    list.push(r);
    byRoom.set(r.roomId, list);
  }
  const out: Session[] = [];
  for (const [roomId, list] of byRoom) {
    const starts = list.map((r) => r.startedAt).filter(finite);
    const startKnown = starts.length > 0;
    const start = startKnown ? Math.min(...starts) : Math.min(...list.map((r) => r.firstSeenAt));
    // neueste Messung liefert die Zaehler
    const measured = list
      .filter((r) => finite(r.measuredAt))
      .sort((a, b) => (b.measuredAt as number) - (a.measuredAt as number))[0];
    const ended = list.filter((r) => r.status === "ended");
    const latest = [...list].sort((a, b) => b.statusAt - a.statusAt)[0];
    let state: SessionState;
    if (ended.length > 0) state = "ended";
    else if (latest.status === "live" && latest.statusAt <= now && now - latest.statusAt <= LIVE_FRESH_MS) state = "live";
    else state = "open";
    const endReportedAt = ended.length > 0 ? Math.min(...ended.map((r) => r.statusAt)) : null;
    // Dauer: nur mit bekanntem Start; Untergrenze = letzte Messung bzw. jetzt (laufend)
    let minDurationMs: number | null = null;
    if (startKnown) {
      const until = state === "live" ? now : measured?.measuredAt ?? null;
      if (finite(until) && until >= start) minDurationMs = until - start;
    }
    const observedSince = measured?.observedSince ?? null;
    const diamonds = measured ? measured.diamonds : null;
    out.push({
      roomId,
      markets: [...new Set(list.map((r) => r.market))].sort(),
      start,
      startKnown,
      state,
      endReportedAt,
      minDurationMs,
      likes: measured ? measured.likes : null,
      diamonds,
      diamondsPartial: diamonds !== null && (!startKnown || observedSince === null || observedSince - start > 60_000),
      viewersTotal: measured ? measured.viewersTotal : null,
      measuredAt: measured ? (measured.measuredAt as number) : null,
    });
  }
  return out.sort((a, b) => b.start - a.start);
}

// Kalendertag in Berlin (Sommerzeit korrekt), z. B. "2026-12-19".
export function berlinDay(t: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(t));
}

export interface WindowStats {
  days: number;
  connected: boolean; // false = keine Erfassung vorhanden -> "Noch nicht verbunden"
  sessions: number; // eindeutige Sitzungen mit Start im Fenster (mindestens)
  activeDays: number; // eindeutige Berliner Kalendertage mit Sitzungsstart
  startUnknown: number; // davon ohne bekannten Start (erste Sichtung)
  likesSum: number | null; // Summe der bekannten LIVE-Likes, null = keine Werte
  likesMissing: number; // Sitzungen ohne Likes-Wert
  coverageFrom: number | null; // "beobachtet seit"
  partialWindow: boolean; // Erfassung beginnt erst innerhalb des Fensters
  sightings: number | null; // nur informativ, NIE als Sitzungen gezaehlt; null = Zaehlung fehlgeschlagen
}

// coverageStart = Beginn unserer Erfassung insgesamt (erste je gespeicherte
// Raumsichtung), null = noch keine Erfassung. sightings = Anzahl Beobachtungen
// (z. B. Messzeilen) im Fenster, wird getrennt ausgewiesen.
export function windowStats(
  sessions: Session[],
  now: number,
  days: number,
  coverageStart: number | null,
  sightings: number | null = 0,
): WindowStats {
  const from = now - days * DAY_MS;
  if (!finite(coverageStart)) {
    return {
      days,
      connected: false,
      sessions: 0,
      activeDays: 0,
      startUnknown: 0,
      likesSum: null,
      likesMissing: 0,
      coverageFrom: null,
      partialWindow: true,
      sightings,
    };
  }
  const inside = sessions.filter((s) => s.start >= from && s.start <= now);
  const known = inside.map((s) => s.likes).filter(finite);
  return {
    days,
    connected: true,
    sessions: new Set(inside.map((s) => s.roomId)).size,
    activeDays: new Set(inside.map((s) => berlinDay(s.start))).size,
    startUnknown: inside.filter((s) => !s.startKnown).length,
    likesSum: known.length > 0 ? known.reduce((a, b) => a + b, 0) : null,
    likesMissing: inside.length - known.length,
    coverageFrom: Math.max(from, coverageStart),
    partialWindow: coverageStart > from,
    sightings,
  };
}

// Letzter bekannter Wert je Feld (neueste Messung mit Wert).
export function latestValue(rows: RoomInput[], pick: (r: RoomInput) => number | null): { value: number | null; at: number | null } {
  let best: { value: number | null; at: number | null } = { value: null, at: null };
  for (const r of rows) {
    const v = pick(r);
    if (!finite(v) || !finite(r.measuredAt)) continue;
    if (best.at === null || r.measuredAt > best.at) best = { value: v, at: r.measuredAt };
  }
  return best;
}

// Neuester Anzeige-Handle (nach handle_seen_at, nie zur Zuordnung).
export function latestHandle(rows: RoomInput[]): { handle: string; at: number } | null {
  let best: { handle: string; at: number } | null = null;
  for (const r of rows) {
    if (typeof r.handle !== "string" || !finite(r.handleSeenAt)) continue;
    if (!best || r.handleSeenAt > best.at) best = { handle: r.handle, at: r.handleSeenAt };
  }
  return best;
}

// "mindestens 3 Sitzungen, beobachtet seit 12.12." – Text fuer die Anzeige.
export function coverageText(w: WindowStats, fmtDate: (t: number) => string): string {
  if (!w.connected) return "Noch nicht verbunden";
  const since = w.coverageFrom !== null ? fmtDate(w.coverageFrom) : "–";
  return w.partialWindow
    ? `mindestens, beobachtet erst seit ${since} (Fenster ${w.days} Tage nur teilweise erfasst)`
    : `mindestens, beobachtet seit ${since}`;
}
