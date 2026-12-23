// GET /api/sync/live-rooms/watchlist
// Supporter 1.4 (20.12.2026, Aura, Agent 04): liefert dem LIVE-Raster-Dienst auf
// dem Haupt-PC (live_raster_sync.py --supporter-gifts) die AKTIVEN Eintraege der
// Supporter-Watchlist (Migration 0069), damit er Geschenke markierter Supporter
// als supporter_ref = "wl:<id>" meldet.
//
// Auth wie POST /api/sync/live-rooms (Bearer LIVE_SYNC_BEARER, fail-closed).
// Nur lesen. Ausgeliefert werden nur id, sec_uid und activated_at, KEIN Label
// (das Label kann ein Name sein) und keine Bearbeiter-IDs.

import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createClient } from "@supabase/supabase-js";
import { checkLiveSyncAuth } from "@/lib/security/sync-auth";
import { isMissingRelation } from "@/lib/live/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ITEMS = 5000;

export async function GET(request: NextRequest) {
  const authResp = checkLiveSyncAuth(request);
  if (authResp) return authResp;
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    // PostgREST kann auch bei groesserem Limit eine kurze Seite liefern.
    // Nur eine vollstaendige, streng sortierte Liste an den Dienst geben.
    const rows: { id: number; supporter_id: string; activated_at: string }[] = [];
    let total: number | undefined;
    do {
      const { data, error, count } = await sb
        .from("recruit_watchlist")
        .select("id,supporter_id,activated_at", { count: "exact" })
        .eq("active", true)
        .order("id", { ascending: true })
        .range(rows.length, rows.length + 999);
      if (error) {
        if (isMissingRelation(error)) {
          return NextResponse.json({ error: "not_connected: migration 0069 missing" }, { status: 503 });
        }
        throw error;
      }
      if (count === null || !Number.isSafeInteger(count) || count < 0 ||
          (total !== undefined && count !== total) || !Array.isArray(data) ||
          rows.length + data.length > count || (count > 0 && !data.length)) {
        throw new Error("watchlist_incomplete");
      }
      if (count > MAX_ITEMS) {
        return NextResponse.json({ error: "watchlist too large" }, { status: 507 });
      }
      total = count;
      for (const row of data) {
        if (!Number.isSafeInteger(row.id) || row.id <= (rows[rows.length - 1]?.id ?? 0)) {
          throw new Error("watchlist_invalid_order");
        }
        rows.push(row);
      }
    } while (rows.length < total);
    return NextResponse.json(
      { items: rows, count: rows.length, generated_at: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    Sentry.captureException(e);
    return NextResponse.json({ error: "watchlist read failed" }, { status: 500 });
  }
}
