// Update 6 (Vorgabe Nesip 22.12.2026): Tagesdiamanten aktuell aus dem Jetzt-LIVE-Leser
// (Migration 0079 live_day_values, Verlauf je Messung) statt nur stuendlich aus dem Overview.
//
// Regeln:
//   * Der exakte Tageswert ersetzt die Kachel "Diamanten heute" nur, wenn er JUENGER ist als
//     die Overview-Messung und zum selben oder einem neueren Backstage-Tag gehoert.
//   * Keine Hochrechnung, keine Rundung, keine bestaetigte Null bei unklarer Lage.
//   * Tagesverlauf: heute gegen den gleichen Wochentag der Vorwoche bis zur gleichen Uhrzeit.
//     Ohne Vergleichswert ehrlich "zu wenig Verlauf".
// Reine Funktionen (ohne Datenbank), damit sie isoliert testbar sind.

import type { DashBoard, DashMetric } from "./dashboard";

export interface DayValueRow {
  market: string;
  source_at: string;
  day_start: string;
  diamonds: number | string;
}

const WEEK_MS = 7 * 86_400_000;
// Codex-P1: ein Tageswert gilt nur, solange sein Backstage-Tag laeuft (hoechstens 24 Std. ab
// Tagesbeginn; am Tag der Zeitumstellung lieber eine Stunde zu frueh "fehlt" als ein Vortageswert)
export const DAY_MS = 86_400_000;
// Codex-P2: Vorwochenvergleich nur mit einem Wert hoechstens 30 Min. vor der gleichen Uhrzeit
export const WEEK_MATCH_MS = 30 * 60_000;
const HM = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const hm = (iso: string) => HM.format(new Date(iso));
const n = (v: number | string) => (typeof v === "number" ? v : Number(v));

/** Juengster gueltiger Tageswert eines Markts (Zukunft > 2 Min. verworfen). */
export function latestDayValue(rows: DayValueRow[], market: string, now: number): DayValueRow | null {
  let best: DayValueRow | null = null;
  for (const r of rows) {
    const t = Date.parse(r.source_at);
    const v = n(r.diamonds);
    const ds = Date.parse(r.day_start);
    if (r.market !== market || !Number.isFinite(t) || t > now + 2 * 60_000 || !Number.isSafeInteger(v) || v < 0) continue;
    if (!Number.isFinite(ds) || ds > now || now - ds >= DAY_MS) continue; // nicht der laufende Backstage-Tag
    if (!best || t > Date.parse(best.source_at)) best = r;
  }
  return best;
}

/** Vergleich mit dem gleichen Wochentag der Vorwoche bis zur gleichen Uhrzeit. */
export function weekCompare(rows: DayValueRow[], cur: DayValueRow): { prev: number; at: string } | null {
  const dayPrev = Date.parse(cur.day_start) - WEEK_MS;
  const cutoff = Date.parse(cur.source_at) - WEEK_MS;
  let best: DayValueRow | null = null;
  for (const r of rows) {
    if (r.market !== cur.market || Date.parse(r.day_start) !== dayPrev) continue;
    const t = Date.parse(r.source_at);
    if (!Number.isFinite(t) || t > cutoff || cutoff - t > WEEK_MATCH_MS) continue;
    if (!best || t > Date.parse(best.source_at)) best = r;
  }
  return best ? { prev: n(best.diamonds), at: best.source_at } : null;
}

/**
 * Tageskachel mit dem exakten, juengeren Tageswert ersetzen und den Tagesverlauf ergaenzen.
 * overviewDayStart = logical_today_start der Overview-Messung (ISO UTC) oder null.
 */
export function applyDayValue(
  board: DashBoard,
  rows: DayValueRow[],
  market: string,
  overviewDayStart: string | null,
  now: number,
): DashBoard {
  const cur = latestDayValue(rows, market, now);
  if (!cur) return board;
  const curT = Date.parse(cur.source_at);
  const ovT = board.day.measuredAt ? Date.parse(board.day.measuredAt) : NaN;
  const ovDay = overviewDayStart ? Date.parse(overviewDayStart) : NaN;
  const sameOrNewerDay = !Number.isFinite(ovDay) || Date.parse(cur.day_start) >= ovDay;
  if (!sameOrNewerDay || (Number.isFinite(ovT) && curT <= ovT)) return board;

  const value = n(cur.diamonds);
  const exact: DashMetric = {
    key: "diamonds",
    label: "Tagesdiamanten",
    value,
    raw: value.toLocaleString("de-DE"),
    unit: "diamonds",
    kind: "ist",
    state: value === 0 ? "zero" : "exact",
    note: `Stand ${hm(cur.source_at)} · exakt aus Backstage (Jetzt-LIVE-Leser)`,
    period: "heute bis zur Messung",
    source: "Backstage today_core_metrics (Jetzt-LIVE-Leser)",
  };
  const cmp = weekCompare(rows, cur);
  const trend: DashMetric = cmp
    ? {
        key: "dayVsLastWeek",
        label: "Gegen Vorwoche",
        value: value - cmp.prev,
        raw: null,
        unit: "diamonds",
        kind: "bezug",
        state: value - cmp.prev === 0 ? "zero" : "exact",
        note: `gleicher Wochentag letzte Woche bis ${hm(cmp.at)}: ${cmp.prev.toLocaleString("de-DE")}`,
        period: "heute gegen gleichen Wochentag der Vorwoche, gleiche Uhrzeit",
        source: "Verlauf live_day_values",
      }
    : {
        key: "dayVsLastWeek",
        label: "Gegen Vorwoche",
        value: null,
        raw: null,
        unit: "diamonds",
        kind: "bezug",
        state: "missing",
        note: "zu wenig Verlauf (noch kein Wert vom gleichen Wochentag der Vorwoche)",
        period: "heute gegen gleichen Wochentag der Vorwoche, gleiche Uhrzeit",
        source: "Verlauf live_day_values",
      };
  const metrics = board.day.metrics.filter((m) => m.key !== "dayVsLastWeek").map((m) => (m.key === "diamonds" ? exact : m));
  if (!metrics.some((m) => m.key === "diamonds")) metrics.unshift(exact);
  const at = metrics.findIndex((m) => m.key === "diamonds");
  metrics.splice(at + 1, 0, trend);
  // Hotfix U6: eigene Messzeit des Tageswerts mitgeben, damit die Anzeige "Stand HH:MM"
  // nicht die aeltere Overview-Zeit zeigt
  return { ...board, day: { ...board.day, metrics, diamondsAt: cur.source_at } };
}
