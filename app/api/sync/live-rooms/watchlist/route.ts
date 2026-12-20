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
    const { data, error } = await sb
      .from("recruit_watchlist")
      .select("id,supporter_id,activated_at")
      .eq("active", true)
      .order("id", { ascending: true })
      .limit(MAX_ITEMS + 1);
    if (error) {
      if (isMissingRelation(error)) {
        return NextResponse.json({ error: "not_connected: migration 0069 missing" }, { status: 503 });
      }
      throw error;
    }
    const rows = data ?? [];
    // Abgeschnittene Liste nie als vollstaendig ausgeben: dann lieber gar keine Markierung
    if (rows.length > MAX_ITEMS) {
      return NextResponse.json({ error: "watchlist too large" }, { status: 507 });
    }
    return NextResponse.json(
      { items: rows, count: rows.length, generated_at: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    Sentry.captureException(e);
    return NextResponse.json({ error: "watchlist read failed" }, { status: 500 });
  }
}
