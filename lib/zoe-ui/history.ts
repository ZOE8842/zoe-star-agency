// ZOE 1.6.3 · Aura-Historie im Dashboard (Agent 01, 20.12.2026).
//
// Uebernimmt aus dem Stundenbericht (TikTok Agency/03_Skripte/backstage_push_v3.py) nur,
// was belegt ist:
//   * Vergleich mit frueheren gleichen Wochentagen bis zur gleichen Uhrzeit im Backstage-Tag
//   * Tageskorridor (kleinster/groesster Vergleichswert)
//   * staerkste Stunde heute (groesster Zuwachs zwischen zwei Staenden desselben Tages)
//   * Luecke zur naechsten Stufe des inkrementellen Umsatzanreizes (nur mit belegtem Bezugswert)
// Keine Prozentchancen, keine eigene Monatsprognose. Zu wenig Historie = ausdruecklich "zu wenig".
// Reine Funktionen ohne Imports (Tests laden die Datei ohne Build).

export type HistMarket = "DE" | "FR";

export interface HistRow {
  scraped_at: string;
  logical_today_start: string | null;
  /** Kartenwert in Diamanten (gerundet laut Karte) oder null */
  diamonds: number | null;
  /** Rundungsschritt der Karte (1 = exakt) */
  step: number;
}

export interface HistCompare {
  ok: boolean;
  reason: string | null;
  /** Wochentag des laufenden Backstage-Tages (UTC-Tag, wie Backstage), deutsch */
  weekday: string;
  /** Minuten seit Tagesgrenze, bis zu denen verglichen wird */
  untilMin: number;
  /** Uhrzeit (Berlin) des aktuellen Stands */
  untilLocal: string;
  dayStart: string | null;
  measuredAt: string | null;
  today: number | null;
  samples: { day: string; value: number; at: string }[];
  avg: number | null;
  min: number | null;
  max: number | null;
  /** Abweichung heute zum Durchschnitt in Prozent (nur mit genug Vergleichstagen) */
  pct: number | null;
  approx: boolean;
}

export interface HistHour {
  ok: boolean;
  reason: string | null;
  /** Ende der staerksten Stunde (Berlin, HH:MM) */
  at: string | null;
  from: string | null;
  gain: number | null;
  approx: boolean;
}

export interface HistStage {
  ok: boolean;
  reason: string | null;
  month: string;
  reference: number | null;
  current: number | null;
  /** erreichte Stufe (Bonussatz) und Zielerfuellung in Prozent */
  reached: { rate: number; label: string } | null;
  next: { rate: number; label: string; threshold: number; gap: number } | null;
  source: string;
}

export interface HistView {
  compare: HistCompare;
  hour: HistHour;
}

/** Mindestanzahl frueherer gleicher Wochentage fuer einen Vergleich */
export const MIN_SAMPLES = 3;
/** Wie viele fruehere gleiche Wochentage hoechstens (5 Wochen) */
export const MAX_WEEKS = 5;

const DAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const DAY_MS = 86_400_000;

function berlinTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
}
function berlinDate(ms: number): string {
  return new Date(ms).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit" });
}

/**
 * Vergleich und staerkste Stunde aus den Staenden eines Marktes (neueste zuerst oder beliebig).
 * Tagesgrenze und Wochentag kommen aus logical_today_start der Quelle (Backstage-Tag = UTC-Tag).
 */
export function buildHistory(rows: HistRow[], now: number): HistView {
  const valid = rows
    .map((r) => ({ ...r, t: Date.parse(r.scraped_at), s: r.logical_today_start ? Date.parse(r.logical_today_start) : NaN }))
    .filter((r) => Number.isFinite(r.t) && Number.isFinite(r.s) && r.t >= r.s && r.t < r.s + DAY_MS && r.t <= now + 5 * 60_000)
    .sort((a, b) => a.t - b.t);
  const latest = valid[valid.length - 1];
  const emptyCompare = (reason: string): HistCompare => ({
    ok: false, reason, weekday: "–", untilMin: 0, untilLocal: "–", dayStart: null, measuredAt: null, today: null,
    samples: [], avg: null, min: null, max: null, pct: null, approx: false,
  });
  if (!latest) {
    return { compare: emptyCompare("Keine Staende in der Historie"), hour: { ok: false, reason: "Keine Staende", at: null, from: null, gain: null, approx: false } };
  }
  // Nur ein Stand des laufenden Backstage-Tages ist ein "heute"
  const dayStart = latest.s;
  if (now >= dayStart + DAY_MS) {
    const c = emptyCompare("Letzter Stand gehört zum vorigen Backstage-Tag");
    return { compare: c, hour: { ok: false, reason: c.reason, at: null, from: null, gain: null, approx: false } };
  }
  const untilMin = Math.floor((latest.t - dayStart) / 60_000);
  const wd = new Date(dayStart).getUTCDay();

  // fruehere gleiche Wochentage: je Tag der letzte Stand bis zur gleichen Minute seit Tagesgrenze
  const byDay = new Map<number, typeof valid>();
  for (const r of valid) {
    if (r.s === dayStart) continue;
    if (new Date(r.s).getUTCDay() !== wd) continue;
    if (dayStart - r.s > MAX_WEEKS * 7 * DAY_MS) continue;
    const list = byDay.get(r.s) ?? [];
    list.push(r);
    byDay.set(r.s, list);
  }
  const samples: HistCompare["samples"] = [];
  let approx = latest.step > 1;
  for (const [s, list] of [...byDay.entries()].sort((a, b) => b[0] - a[0])) {
    const until = list.filter((r) => r.t - s <= untilMin * 60_000 && r.diamonds !== null);
    const last = until[until.length - 1];
    // Vergleichspunkt hoechstens 90 Minuten vor der gleichen Uhrzeit, sonst nicht vergleichbar
    if (!last || untilMin * 60_000 - (last.t - s) > 90 * 60_000) continue;
    samples.push({ day: berlinDate(s), value: last.diamonds as number, at: berlinTime(last.t) });
    if (last.step > 1) approx = true;
  }
  const base: HistCompare = {
    ok: false, reason: null, weekday: DAYS[wd], untilMin, untilLocal: berlinTime(latest.t),
    dayStart: new Date(dayStart).toISOString(), measuredAt: new Date(latest.t).toISOString(),
    today: latest.diamonds, samples, avg: null, min: null, max: null, pct: null, approx,
  };
  let compare: HistCompare;
  if (latest.diamonds === null) compare = { ...base, reason: "Diamanten im aktuellen Stand nicht lesbar" };
  else if (samples.length < MIN_SAMPLES) {
    compare = { ...base, reason: `Zu wenig Historie: ${samples.length} von mindestens ${MIN_SAMPLES} früheren ${DAYS[wd]}en mit Stand bis ${base.untilLocal}` };
  } else {
    const vals = samples.map((x) => x.value);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    compare = {
      ...base, ok: true, avg: Math.round(avg), min: Math.min(...vals), max: Math.max(...vals),
      pct: avg > 0 ? Math.round(((latest.diamonds as number) / avg - 1) * 1000) / 10 : null,
    };
  }

  // staerkste Stunde heute: groesster Zuwachs zwischen aufeinanderfolgenden Staenden (40–100 Min.)
  const today = valid.filter((r) => r.s === dayStart && r.diamonds !== null);
  let best: HistHour = { ok: false, reason: "Weniger als zwei Stände heute", at: null, from: null, gain: null, approx: false };
  for (let i = 1; i < today.length; i++) {
    const a = today[i - 1], b = today[i];
    const mins = (b.t - a.t) / 60_000;
    if (mins < 40 || mins > 100) continue;
    const gain = (b.diamonds as number) - (a.diamonds as number);
    if (gain < 0) continue;
    if (!best.ok || gain > (best.gain as number)) {
      best = { ok: true, reason: null, at: berlinTime(b.t), from: berlinTime(a.t), gain, approx: a.step > 1 || b.step > 1 };
    }
  }
  if (!best.ok && today.length >= 2) best = { ...best, reason: "Keine vergleichbaren Stundenabstände heute" };
  return { compare, hour: best };
}

// ── Inkrementeller Umsatzanreiz: Stufen ─────────────────────────────────────
// Quelle: Backstage → Anreize → Inkrementeller Umsatzanreiz → Regeln (Stundenbericht,
// REFERENCE_DIAMONDS_BY_MONTH / INCENTIVE_LEVELS in backstage_push_v3.py).
// Schwelle = Bezugswert × Zielerfuellung. Bezugswert je Monat und Markt nur, wenn belegt.
export const INCENTIVE_LEVELS: readonly (readonly [number, string])[] = [
  [70, "2%"], [75, "3%"], [80, "4%"], [85, "5%"], [90, "7%"], [95, "8%"], [100, "9%"],
  [105, "10%"], [110, "11%"], [115, "12%"], [120, "13%"], [125, "14%"], [130, "15%"],
];
/** Belegte Bezugswerte (Diamanten). DE Dez 2026: Backstage, gelesen 05.12.2026 18:19. FR: nicht belegt. */
export const REFERENCE_DIAMONDS: Readonly<Record<string, number>> = Object.freeze({
  "DE:2026-10": 22_260_000,
  "DE:2026-11": 27_020_000,
  "DE:2026-12": 39_189_138,
});

export function buildStage(market: HistMarket, month: string | null, current: number | null): HistStage {
  const source = "Backstage-Regeln inkrementeller Umsatzanreiz (Bezugswert je Monat), eigene Berechnung der Lücke";
  const m = month ?? "";
  const reference = REFERENCE_DIAMONDS[`${market}:${m}`] ?? null;
  const base: HistStage = { ok: false, reason: null, month: m, reference, current, reached: null, next: null, source };
  if (reference === null) return { ...base, reason: `Bezugswert ${market} ${m || "?"} nicht belegt` };
  if (current === null) return { ...base, reason: "Monatsdiamanten fehlen" };
  let reached: HistStage["reached"] = null;
  let next: HistStage["next"] = null;
  for (const [rate, label] of INCENTIVE_LEVELS) {
    const threshold = Math.round((reference * rate) / 100);
    if (current >= threshold) reached = { rate, label };
    else {
      next = { rate, label, threshold, gap: threshold - current };
      break;
    }
  }
  return { ...base, ok: true, reached, next };
}
