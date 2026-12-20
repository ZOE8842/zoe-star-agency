// Update 2 · Haupt-PC holt offene Aktualisierungsauftraege ab (Migration 0076).
// GET /api/sync/live-refresh/pending[?bereich=jetzt_live|events]
// Auth: Authorization: Bearer <LIVE_SYNC_BEARER> (wie /api/sync/live-rooms).
// Antwort: { requests: [{ id, market, bereich, requested_at }] }, hoechstens einer je Markt und Bereich.
// Auftraege aelter als 10 Minuten gelten als verfallen und kommen nicht mehr mit.
import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { checkLiveSyncAuth } from "@/lib/security/sync-auth";
import { pendingRefresh, RefreshMissing, REFRESH_BEREICHE, type RefreshBereich } from "@/lib/live/refresh";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authResp = checkLiveSyncAuth(request);
  if (authResp) return authResp;
  const b = request.nextUrl.searchParams.get("bereich");
  if (b !== null && !(REFRESH_BEREICHE as readonly string[]).includes(b)) {
    return NextResponse.json({ error: "invalid bereich" }, { status: 400 });
  }
  try {
    const requests = await pendingRefresh(Date.now(), (b ?? undefined) as RefreshBereich | undefined);
    return NextResponse.json({ requests }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof RefreshMissing) {
      return NextResponse.json({ error: "migration 0076 missing" }, { status: 503 });
    }
    Sentry.captureException(e);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}
