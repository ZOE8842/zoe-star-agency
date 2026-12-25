// Analyse-Watchdog · CDX-1 Stop-the-Bleed
//
// Markiert "stuck" rows in account_analyses, live_performance_reports und content_reviews als failed.
// Lifecycle:
//   status='processing' + processing_started_at < NOW() - 5 min
//   -> status='failed' + error_message='watchdog: ...'
//
// Verhindert:
//   - ewig haengende Analysen wenn Vercel-Function nach maxDuration killed
//   - dauerhafte 'processing'-States im UI
//
// Schedule: vercel.json -> /api/cron/analyse-watchdog alle 5 min.
// Manuell: curl -H "Authorization: Bearer $CRON_SECRET"
//          https://www.zoe-star.de/api/cron/analyse-watchdog

import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const STUCK_THRESHOLD_MINUTES = 5;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function recordHealth(
  supabase: any,
  ok: boolean,
  aaCount: number,
  crCount: number,
  liveCount: number,
  errorMsg: string | null,
): Promise<void> {
  await supabase
    .from("data_source_health")
    .insert({
      source: "claude_worker",
      kind: "analyse_watchdog",
      ok,
      count_items: aaCount + crCount + liveCount,
      error_message: errorMsg,
      payload: {
        threshold_minutes: STUCK_THRESHOLD_MINUTES,
        account_analyses_failed: aaCount,
        content_reviews_failed: crCount,
        live_performance_reports_failed: liveCount,
      },
    })
    .then(
      () => undefined,
      () => undefined,
    );
}

export async function GET(req: NextRequest) {
  const denied = checkCronAuth(req);
  if (denied) return denied;

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  const now = Date.now();
  const cutoffIso = new Date(
    now - STUCK_THRESHOLD_MINUTES * 60 * 1000,
  ).toISOString();
  const stuckMsg = `watchdog: processing > ${STUCK_THRESHOLD_MINUTES}min (function-timeout-suspected)`;
  const nowIso = new Date(now).toISOString();

  // Gleiche Frist für alle drei Arbeitslisten. Der Abschlusszeitpunkt
  // heißt bei Content-Prüfungen reviewed_at (Migrationen 0014 und 0015).
  async function expire(table: string, finishedAt: "completed_at" | "reviewed_at") {
    const { error, count } = await supabase.from(table)
      .update({ status: "failed", error_message: stuckMsg, [finishedAt]: nowIso }, { count: "exact" })
      .eq("status", "processing")
      .lt("processing_started_at", cutoffIso);
    return { count: count ?? 0, error: error || count === null ? table : null };
  }

  const [accounts, content, live] = await Promise.all([
    expire("account_analyses", "completed_at"),
    expire("content_reviews", "reviewed_at"),
    expire("live_performance_reports", "completed_at"),
  ]);
  const aaCount = accounts.count;
  const crCount = content.count;
  const liveCount = live.count;
  const errorParts = [accounts.error, content.error, live.error].filter(Boolean);

  if (errorParts.length) {
    await recordHealth(
      supabase,
      false,
      aaCount,
      crCount,
      liveCount,
      `watchdog query failed: ${errorParts.join(" | ")}`,
    );
    return NextResponse.json(
      {
        ok: false,
        threshold_minutes: STUCK_THRESHOLD_MINUTES,
        account_analyses_failed: aaCount,
        content_reviews_failed: crCount,
        live_performance_reports_failed: liveCount,
        error: errorParts.join(" | "),
      },
      { status: 500 },
    );
  }

  await recordHealth(supabase, true, aaCount, crCount, liveCount, null);

  return NextResponse.json({
    ok: true,
    threshold_minutes: STUCK_THRESHOLD_MINUTES,
    account_analyses_failed: aaCount,
    content_reviews_failed: crCount,
    live_performance_reports_failed: liveCount,
  });
}
