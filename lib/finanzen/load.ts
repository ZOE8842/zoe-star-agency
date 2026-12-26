// ZOE Finanzen 1.6 · Daten laden (nur Server, nur lesen über die Admin-Sitzung).
// RLS: creator_revenue_metrics (crm_admin_read), creator_monthly_metrics (cmm_admin_read),
// v_creator_incentive_summary mit security_invoker (0064) -> es gelten die Rechte des Admins.
// Kein Service-Role-Schlüssel, kein Schreiben.

import type { SupabaseClient } from "@supabase/supabase-js";
import { readAllPages, readMonthlyMetrics } from "@/lib/planung/snapshot";
import { buildFinanceMonth, pickOfficial, type FinanceMonth, type MarketOf, type MonthlyFacts, type Official, type OfficialRow, type SummaryRow } from "./core";

export interface FinanceLoad {
  data: FinanceMonth;
  lastSyncedAt: string | null;
  /** Pruefauftrag 26.12.: Stand je Quelle (jüngster Stempel der Creator-Werte bzw. der Monatswerte) */
  creatorAt: string | null;
  monthlyAt: string | null;
  official: Official[]; // offizieller Backstage-Stand je Region (0067), leer wenn keiner vorliegt
  officialError: boolean;
}

export async function loadFinanceMonth(sb: SupabaseClient, month: string, current: string): Promise<FinanceLoad> {
  const [summary, metrics, overview] = await Promise.all([
    readAllPages((from, to) => sb.from("v_creator_incentive_summary")
      .select("tiktok_handle_normalized, tiktok_username, ist_estimated_bonus_usd, ist_activity_usd, ist_tier_usd, ist_incremental_usd, ist_forecast_revenue_usd, drift_pct, data_completeness, revenue_synced_at")
      .eq("period_month", month)
      .order("tiktok_handle_normalized")
      .range(from, to))
      .catch(() => ({ data: [], error: true })),
    readMonthlyMetrics(sb, month, null).catch(() => null),
    // offizieller Agenturstand: jüngste Stände des Monats je Region (Admin-Lesen laut 0067)
    // Codex P2: je Region getrennt, damit viele DE-Stände FR nie verdrängen (und umgekehrt)
    Promise.all((["DE", "FR"] as const).map((region) => sb.from("backstage_overview_snapshots")
      .select("region, chart, chart_month, chart_backstage_update_at")
      .eq("region", region)
      .eq("chart_month", month.slice(0, 7))
      .order("chart_backstage_update_at", { ascending: false, nullsFirst: false })
      .limit(20)
      .then((r) => r, () => ({ data: null, error: true }))))
      .then((rs) => ({ data: rs.flatMap((r) => (r.error ? [] : r.data ?? [])), error: rs.some((r) => !!r.error) })),
  ]);
  const rows = (summary.error ? [] : summary.data) as unknown as SummaryRow[];
  const monthly = new Map<string, MonthlyFacts>();
  for (const [h, m] of metrics?.monthly ?? []) monthly.set(h, { diamonds_month: m.diamonds_month, valid_live_days: m.valid_live_days, synced_at: m.synced_at });
  // R2: Markt je Creator nur aus Backstage-Meta (raw_snapshot.market), seitenweise, nur lesen
  const markets: MarketOf = new Map();
  const meta = await readAllPages((from, to) => sb.from("creator_backstage_meta")
    .select("tiktok_handle_normalized, markt:raw_snapshot->>market")
    .order("tiktok_handle_normalized")
    .range(from, to)).catch(() => ({ data: [], error: true }));
  if (!meta.error) {
    for (const r of meta.data as { tiktok_handle_normalized?: unknown; markt?: unknown }[]) {
      const h = String(r.tiktok_handle_normalized ?? "").toLowerCase();
      if (h && (r.markt === "DE" || r.markt === "FR")) markets.set(h, r.markt);
    }
  }
  const data = buildFinanceMonth(month, current, rows, monthly, {
    summaryError: !!summary.error,
    monthlyError: !metrics || metrics.monthlyError,
  }, markets);
  const stamps = [
    ...((summary.error ? [] : summary.data) as { revenue_synced_at?: string | null }[]).map((r) => r.revenue_synced_at ?? ""),
    metrics?.lastSyncedAt ?? "",
  ].filter(Boolean).sort();
  const official = overview.error ? [] : pickOfficial((overview.data ?? []) as OfficialRow[], month);
  const creatorStamps = ((summary.error ? [] : summary.data) as { revenue_synced_at?: string | null }[])
    .map((r) => r.revenue_synced_at ?? "").filter(Boolean).sort();
  return { data, lastSyncedAt: stamps.at(-1) ?? null, creatorAt: creatorStamps.at(-1) ?? null,
    // Codex-P2: nur aus erfolgreich gelesenen Monatszeilen, nicht aus Umsatzzeilen gemischt
    monthlyAt: metrics && !metrics.monthlyError ? ([...monthly.values()].map((m) => m.synced_at ?? "").filter(Boolean).sort().at(-1) ?? null) : null,
    official, officialError: !!overview.error };
}
