// ZOE Finanzen 1.6 · Daten laden (nur Server, nur lesen über die Admin-Sitzung).
// RLS: creator_revenue_metrics (crm_admin_read), creator_monthly_metrics (cmm_admin_read),
// v_creator_incentive_summary mit security_invoker (0064) -> es gelten die Rechte des Admins.
// Kein Service-Role-Schlüssel, kein Schreiben.

import type { SupabaseClient } from "@supabase/supabase-js";
import { readAllPages, readMonthlyMetrics } from "@/lib/planung/snapshot";
import { buildFinanceMonth, type FinanceMonth, type MonthlyFacts, type SummaryRow } from "./core";

export interface FinanceLoad {
  data: FinanceMonth;
  lastSyncedAt: string | null;
}

export async function loadFinanceMonth(sb: SupabaseClient, month: string, current: string): Promise<FinanceLoad> {
  const [summary, metrics] = await Promise.all([
    readAllPages((from, to) => sb.from("v_creator_incentive_summary")
      .select("tiktok_handle_normalized, tiktok_username, ist_estimated_bonus_usd, ist_activity_usd, ist_tier_usd, ist_incremental_usd, ist_forecast_revenue_usd, drift_pct, data_completeness, revenue_synced_at")
      .eq("period_month", month)
      .order("tiktok_handle_normalized")
      .range(from, to))
      .catch(() => ({ data: [], error: true })),
    readMonthlyMetrics(sb, month, null).catch(() => null),
  ]);
  const rows = (summary.error ? [] : summary.data) as unknown as SummaryRow[];
  const monthly = new Map<string, MonthlyFacts>();
  for (const [h, m] of metrics?.monthly ?? []) monthly.set(h, { diamonds_month: m.diamonds_month, valid_live_days: m.valid_live_days });
  const data = buildFinanceMonth(month, current, rows, monthly, {
    summaryError: !!summary.error,
    monthlyError: !metrics || metrics.monthlyError,
  });
  const stamps = [
    ...((summary.error ? [] : summary.data) as { revenue_synced_at?: string | null }[]).map((r) => r.revenue_synced_at ?? ""),
    metrics?.lastSyncedAt ?? "",
  ].filter(Boolean).sort();
  return { data, lastSyncedAt: stamps.at(-1) ?? null };
}
