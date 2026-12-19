// Backstage-Uebersicht-Sync · Parsen + Dublettenschutz + Insert + Audit.
// Wird vom POST /api/sync/backstage-overview aufgerufen.
//
// Quelle: lokale Backstage-Abrufe je Region (overview_latest.json +
//         monthly_chart_latest.json), gesendet von
//         03_Skripte/backstage_overview_push.py.
// Ziel:   public.backstage_overview_snapshots (Migration 0067).
//
// Idempotenz: (region, scraped_at) ist unique.
//   - neuer Messstand            -> insert
//   - gleicher Messstand erneut  -> nichts aendern ("unchanged"),
//     ausser der mitgeschickte Monatschart ist neuer als der gespeicherte
//     ("chart_updated"). Aeltere Charts ueberschreiben keine neueren.
//   - Wettlauf zweier Inserts    -> unique-Verletzung zaehlt als "unchanged".

import { createClient as createSrClient } from "@supabase/supabase-js";
import { writeAudit } from "@/lib/audit/log";
import {
  localToUtcIso,
  METRIC_KEYS,
  parseOverviewDocument,
  type OverviewRecord,
  type Region,
} from "@/lib/backstage/overview-parse";

export const OVERVIEW_TABLE = "backstage_overview_snapshots";

export interface OverviewPushItem {
  region: Region;
  source_tz: string;
  source_file?: string | null;
  /** UTC-Messzeit, vom Push-Skript beim Lesen ermittelt (loest die doppelte
   *  Stunde bei der Zeitumstellung auf). Ohne Angabe wird eine mehrdeutige
   *  Ortszeit zurueckgewiesen. */
  scraped_at_utc?: string | null;
  overview: Record<string, unknown>;
  monthly_chart?: Record<string, unknown> | null;
}

export interface OverviewSyncError {
  region: Region;
  scraped_at_raw: string | null;
  reason: string;
}

export interface OverviewSyncResult {
  total: number;
  inserted: number;
  chart_updated: number;
  unchanged: number;
  skipped: number;
  errors: OverviewSyncError[];
}

function srClient() {
  return createSrClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

interface ChartColumns {
  chart: Record<string, unknown> | null;
  chart_month: string | null;
  chart_fetched_at: string | null;
  chart_backstage_update_at: string | null;
}

export function chartColumns(chart: Record<string, unknown> | null | undefined, tz: string): ChartColumns {
  if (!chart) return { chart: null, chart_month: null, chart_fetched_at: null, chart_backstage_update_at: null };
  const month = typeof chart.month === "string" && /^\d{4}-\d{2}$/.test(chart.month) ? chart.month : null;
  return {
    chart,
    chart_month: month,
    chart_fetched_at: localToUtcIso(chart.fetched_at, tz),
    // backstage_update_utc traegt in der Quelle einen Offset (+00:00)
    chart_backstage_update_at: localToUtcIso(chart.backstage_update_utc, "UTC"),
  };
}

/** Datenbankzeile aus einem geparsten Stand bauen (ohne imported_at: default now()). */
export function toDbRow(rec: OverviewRecord, sourceFile: string | null, chart: ChartColumns): Record<string, unknown> {
  const row: Record<string, unknown> = {
    region: rec.region,
    scraped_at: rec.scraped_at,
    scraped_at_raw: rec.scraped_at_raw,
    source_tz: rec.source_tz,
    logical_today_start: rec.logical_today_start,
    logical_today_start_raw: rec.logical_today_start_raw,
    logical_yesterday_start: rec.logical_yesterday_start,
    logical_yesterday_start_raw: rec.logical_yesterday_start_raw,
    source_url: rec.source_url,
    source_file: sourceFile,
    metrics_status: rec.metrics_status,
    metrics_layout: rec.metrics_layout,
    parse_issues: rec.issues,
    live_count: rec.live_count,
    live_total: rec.live_total,
    live_status: rec.live_status,
    live_list_complete: rec.live_list_complete,
    live_now: rec.live_now,
    ...chart,
  };
  for (const key of METRIC_KEYS) {
    const m = rec.metrics[key];
    row[`${key}_current`] = m.current.value;
    row[`${key}_current_raw`] = m.current.raw;
    row[`${key}_yesterday`] = m.yesterday.value;
    row[`${key}_yesterday_raw`] = m.yesterday.raw;
    row[`${key}_ratio_pct`] = m.ratio.value;
    row[`${key}_ratio_raw`] = m.ratio.raw;
  }
  return row;
}

export async function syncBackstageOverview(items: OverviewPushItem[]): Promise<OverviewSyncResult> {
  const sb = srClient();
  const result: OverviewSyncResult = {
    total: items.length,
    inserted: 0,
    chart_updated: 0,
    unchanged: 0,
    skipped: 0,
    errors: [],
  };

  // Pre-Flight: Migration 0067 muss eingespielt sein.
  const { error: preflightErr } = await sb.from(OVERVIEW_TABLE).select("id").limit(0);
  if (preflightErr) {
    throw new Error(`preflight failed: ${OVERVIEW_TABLE} missing? (${preflightErr.message})`);
  }

  for (const item of items) {
    const rec = parseOverviewDocument(item.overview, item.region, item.source_tz, item.scraped_at_utc ?? null);
    const fail = (reason: string) => {
      result.errors.push({ region: item.region, scraped_at_raw: rec.scraped_at_raw, reason });
      result.skipped++;
    };
    if (!rec.scraped_at) {
      fail("scraped_at fehlt oder ist nicht lesbar");
      continue;
    }
    const chart = chartColumns(item.monthly_chart ?? null, item.source_tz);

    const { data: existing, error: selErr } = await sb
      .from(OVERVIEW_TABLE)
      .select("id")
      .eq("region", rec.region)
      .eq("scraped_at", rec.scraped_at)
      .maybeSingle();
    if (selErr) {
      fail(`lookup failed: ${selErr.message}`);
      continue;
    }

    if (!existing) {
      const { error: insErr } = await sb.from(OVERVIEW_TABLE).insert(toDbRow(rec, item.source_file ?? null, chart));
      if (insErr) {
        if (insErr.code === "23505") result.unchanged++; // paralleler Insert desselben Stands
        else fail(`insert failed: ${insErr.message}`);
        continue;
      }
      result.inserted++;
      continue;
    }

    // Gleicher Messstand: nur einen NEUEREN Monatschart nachtragen.
    // Die Zeitbedingung steht im UPDATE selbst (atomar in der Datenbank):
    // laeuft parallel ein neuerer Chart durch, trifft ein aelterer danach
    // keine Zeile mehr und ueberschreibt nichts.
    if (!chart.chart_fetched_at) {
      result.unchanged++;
      continue;
    }
    const { data: updated, error: updErr } = await sb
      .from(OVERVIEW_TABLE)
      .update(chart)
      .eq("id", existing.id)
      .or(`chart_fetched_at.is.null,chart_fetched_at.lt."${chart.chart_fetched_at}"`)
      .select("id");
    if (updErr) {
      fail(`chart update failed: ${updErr.message}`);
      continue;
    }
    if (updated && updated.length > 0) result.chart_updated++;
    else result.unchanged++;
  }

  await writeAudit({
    actorId: null,
    actorRole: "system",
    action: "backstage.overview.sync",
    targetTable: OVERVIEW_TABLE,
    targetId: null,
    payload: {
      total: result.total,
      inserted: result.inserted,
      chart_updated: result.chart_updated,
      unchanged: result.unchanged,
      skipped: result.skipped,
      error_count: result.errors.length,
      errors: result.errors.slice(0, 20),
    },
    ok: result.errors.length === 0,
    errorMsg: result.errors.length > 0 ? `${result.errors.length} items failed` : null,
  });

  return result;
}
