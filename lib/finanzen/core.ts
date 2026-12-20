// ZOE Finanzen 1.6 · Umsatz und Bonus je Monat, reine Logik (Agent 07 für Bereich 10, 20.12.2026).
//
// Nur Ist-Werte aus Backstage, nie Schätzungen als Ist:
//   Agenturumsatz (Ist)  = ist_estimated_bonus_usd (TikTok Backstage, Source of Truth seit 0057).
//                          Fehlt er, aber alle drei Töpfe sind da, gilt die Summe der Töpfe
//                          (Quelle "Töpfe"; laut 0057 Drift 0,00 $ gegen Backstage). Sonst "–" mit Grund.
//   Bonus nach Topf      = Aktivität, Stufe, Inkrementell (ist_activity_usd, ist_tier_usd, ist_incremental_usd).
//   Prognose             = ist_forecast_revenue_usd (Backstage-Prognose), getrennt vom Ist, nie addiert.
//   Beitrag je Creator   = Anteil am Agenturumsatz der Creator mit belegtem Wert.
// Summen zählen nur belegte Werte und nennen immer, wie viele fehlen. Fehlend bleibt fehlend, nie 0.
// Markt: keine der Quellen hat eine Markt-Spalte -> "–" (keine Quelle), keine Zuordnung über Sprache o. Ä.

export type Cell = { v: number | null; why?: string };

export interface SummaryRow {
  tiktok_handle_normalized: string;
  tiktok_username?: string | null;
  ist_estimated_bonus_usd: unknown;
  ist_activity_usd: unknown;
  ist_tier_usd: unknown;
  ist_incremental_usd: unknown;
  ist_forecast_revenue_usd: unknown;
  drift_pct?: unknown;
  data_completeness?: string | null;
}

export interface MonthlyFacts {
  diamonds_month: number | null;
  valid_live_days: number | null;
}

export interface FinanceCreator {
  handle: string;
  agency: Cell;
  agencySource: "backstage" | "toepfe" | null;
  activity: Cell;
  tier: Cell;
  incremental: Cell;
  forecast: Cell;
  share: number | null; // Anteil am belegten Agenturumsatz in Prozent
  diamonds: Cell;
  days: Cell;
  drift: number | null; // Abweichung Backstage gegen Summe der Töpfe in Prozent, nur Hinweis
}

export interface Total {
  sum: number | null; // null, wenn kein einziger Wert belegt ist
  known: number;
  missing: number;
}

export interface FinanceMonth {
  month: string;
  running: boolean; // laufender Monat: Werte sind Zwischenstand
  creators: FinanceCreator[];
  totals: { agency: Total; activity: Total; tier: Total; incremental: Total; forecast: Total };
  market: Cell;
  notes: string[];
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])-01$/;

export function isMonth(v: unknown): v is string {
  return typeof v === "string" && MONTH_RE.test(v);
}

// Monat aus ?monat=JJJJ-MM, nur bis zum laufenden Monat; sonst der laufende Monat
export function pickMonth(param: unknown, current: string): string {
  if (typeof param !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(param)) return current;
  const m = param + "-01";
  return m <= current ? m : current;
}

export function shiftMonth(month: string, n: number): string {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)) - 1 + n;
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

// Zahl oder null; Text, leer, NaN und Unendlich gelten als fehlend
export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

const cell = (v: unknown, why: string): Cell => {
  const n = num(v);
  return n === null ? { v: null, why } : { v: n };
};

function total(cells: Cell[]): Total {
  const known = cells.filter((c) => c.v !== null);
  return {
    sum: known.length ? Math.round(known.reduce((a, c) => a + (c.v as number), 0) * 100) / 100 : null,
    known: known.length,
    missing: cells.length - known.length,
  };
}

export function buildFinanceMonth(
  month: string,
  current: string,
  summary: SummaryRow[],
  monthly: Map<string, MonthlyFacts>,
  sources: { summaryError: boolean; monthlyError: boolean },
): FinanceMonth {
  const notes: string[] = [];
  if (!isMonth(month)) throw new Error("Monat ungültig");
  if (sources.summaryError) notes.push("Umsatz-Ansicht nicht lesbar: alle Umsatzwerte fehlen.");
  if (sources.monthlyError) notes.push("Monatswerte (Diamanten, Tage) nicht lesbar.");

  // je Handle genau eine Zeile; doppelte Zeilen = nicht eindeutig -> Werte nicht verwenden
  const byHandle = new Map<string, SummaryRow | null>();
  for (const r of summary) {
    const h = String(r.tiktok_handle_normalized ?? "").trim().toLowerCase();
    if (!h) continue;
    byHandle.set(h, byHandle.has(h) ? null : r);
  }
  const handles = new Set<string>([...byHandle.keys(), ...monthly.keys()]);
  const noRevenue = sources.summaryError ? "Umsatz-Ansicht nicht lesbar" : "kein Backstage-Umsatz für diesen Monat";

  const creators: FinanceCreator[] = [...handles].sort().map((h) => {
    const r = byHandle.get(h);
    const mf = monthly.get(h);
    const diamonds = mf ? cell(mf.diamonds_month, "nicht gemeldet") : { v: null, why: sources.monthlyError ? "Monatswerte nicht lesbar" : "keine Monatswerte" };
    const days = mf ? cell(mf.valid_live_days, "nicht gemeldet") : { v: null, why: diamonds.why };
    if (r === null) {
      const why = "mehrere Umsatzzeilen, nicht eindeutig";
      return { handle: h, agency: { v: null, why }, agencySource: null, activity: { v: null, why }, tier: { v: null, why }, incremental: { v: null, why }, forecast: { v: null, why }, share: null, diamonds, days, drift: null };
    }
    if (!r) {
      const why = noRevenue;
      return { handle: h, agency: { v: null, why }, agencySource: null, activity: { v: null, why }, tier: { v: null, why }, incremental: { v: null, why }, forecast: { v: null, why }, share: null, diamonds, days, drift: null };
    }
    const activity = cell(r.ist_activity_usd, "Topf nicht gemeldet");
    const tier = cell(r.ist_tier_usd, "Topf nicht gemeldet");
    const incremental = cell(r.ist_incremental_usd, "Topf nicht gemeldet");
    const est = num(r.ist_estimated_bonus_usd);
    let agency: Cell, agencySource: FinanceCreator["agencySource"] = null;
    if (est !== null) {
      agency = { v: est };
      agencySource = "backstage";
    } else if (activity.v !== null && tier.v !== null && incremental.v !== null) {
      agency = { v: Math.round((activity.v + tier.v + incremental.v) * 100) / 100 };
      agencySource = "toepfe";
    } else {
      agency = { v: null, why: "Backstage-Bonus fehlt, Töpfe unvollständig" };
    }
    return {
      handle: h, agency, agencySource, activity, tier, incremental,
      forecast: cell(r.ist_forecast_revenue_usd, "keine Backstage-Prognose"),
      share: null, diamonds, days, drift: num(r.drift_pct),
    };
  });

  const agencyTotal = total(creators.map((c) => c.agency));
  if (agencyTotal.sum !== null && agencyTotal.sum > 0) {
    for (const c of creators) if (c.agency.v !== null) c.share = Math.round((c.agency.v / agencyTotal.sum) * 1000) / 10;
  }
  creators.sort((a, b) => (b.agency.v ?? -Infinity) - (a.agency.v ?? -Infinity) || a.handle.localeCompare(b.handle));
  if (creators.some((c) => c.agencySource === "toepfe")) notes.push("Bei einigen Creatorn fehlt der Backstage-Bonus; dort steht die Summe der drei Töpfe.");
  if (creators.some((c) => (c.drift ?? 0) > 1)) notes.push("Bei einigen Creatorn weicht der Backstage-Bonus um mehr als 1 % von der Summe der Töpfe ab.");

  return {
    month,
    running: month === current,
    creators,
    totals: {
      agency: agencyTotal,
      activity: total(creators.map((c) => c.activity)),
      tier: total(creators.map((c) => c.tier)),
      incremental: total(creators.map((c) => c.incremental)),
      forecast: total(creators.map((c) => c.forecast)),
    },
    market: { v: null, why: "keine Markt-Spalte in den Quellen" },
    notes,
  };
}

// ---- Offizieller Agenturstand aus Backstage (backstage_overview_snapshots.chart, Migration 0067) ----
// chart = unverändertes monthly_chart_latest.json: backstage.bonus_usd, bonus_prognose_usd,
// toepfe_jetzt {stufen, aktivitaet, inkrementell, regional}. Je Region (DE/FR) der jüngste Stand des Monats.
export interface Official {
  region: "DE" | "FR";
  updateAt: string | null;
  bonus: number | null;
  prognose: number | null;
  pots: { stufen: number | null; aktivitaet: number | null; inkrementell: number | null; regional: number | null };
}

export interface OfficialRow {
  region: unknown;
  chart: unknown;
  chart_month: unknown;
  chart_backstage_update_at: unknown;
}

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

// Jüngster gültiger Stand je Region für den Monat. Ungültige Zeilen werden übersprungen, nie geraten.
export function pickOfficial(rows: OfficialRow[], month: string): Official[] {
  const want = month.slice(0, 7);
  const best = new Map<"DE" | "FR", Official>();
  for (const r of rows) {
    if ((r.region !== "DE" && r.region !== "FR") || r.chart_month !== want) continue;
    const c = rec(r.chart), b = rec(c?.backstage);
    if (!c || !b || c.month !== want) continue;
    const t = rec(b.toepfe_jetzt);
    const at = typeof r.chart_backstage_update_at === "string" ? r.chart_backstage_update_at : typeof b.update_utc === "string" ? b.update_utc : null;
    const o: Official = {
      region: r.region, updateAt: at,
      bonus: num(b.bonus_usd), prognose: num(b.bonus_prognose_usd),
      pots: { stufen: num(t?.stufen), aktivitaet: num(t?.aktivitaet), inkrementell: num(t?.inkrementell), regional: num(t?.regional) },
    };
    const prev = best.get(r.region);
    if (!prev || (o.updateAt ?? "") > (prev.updateAt ?? "")) best.set(r.region, o);
  }
  return [...best.values()].sort((a, b) => a.region.localeCompare(b.region));
}

// Abweichung offiziell gegen Summe je Creator: nur, wenn beide Regionen und ein Creator-Ist vorliegen,
// weil die Creator-Zeilen keinen Markt haben (sonst würde DE allein gegen DE+FR verglichen).
export function officialGap(official: Official[], creatorSum: number | null): Cell {
  if (creatorSum === null) return { v: null, why: "keine Creator-Werte" };
  if (official.length < 2) return { v: null, why: official.length ? "nur Region " + official[0].region + " vorhanden" : "kein offizieller Stand für diesen Monat" };
  if (official.some((o) => o.bonus === null)) return { v: null, why: "offizieller Bonus unvollständig" };
  return { v: Math.round((official.reduce((a, o) => a + (o.bonus as number), 0) - creatorSum) * 100) / 100 };
}
