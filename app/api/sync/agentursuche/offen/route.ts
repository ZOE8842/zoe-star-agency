// Agentursuche (Weg b) · GET /api/sync/agentursuche/offen[?limit=n] · ENTWURF (0090 nicht eingespielt).
// Haupt-PC holt offene Suchauftraege ab. Auth: Authorization: Bearer <LIVE_SYNC_BEARER> (wie /api/sync/live-refresh).
// Antwort: { items: [{ id, query, gueltig_bis }], count, uebersprungen }, hoechstens 3, serverseitig erzwungen (auch bei anderem limit).
// Nur RPC euler_agentursuche_offen. Suchtexte werden nicht protokolliert.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkLiveSyncAuth } from "@/lib/security/sync-auth";
import { holeOffen } from "@/lib/euler/agentursuche-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const KOPF = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export async function GET(request: NextRequest) {
  // Codex-P2: alles (Auth, Client, RPC) in der eigenen Fehlerbehandlung ohne Details
  try {
    const authResp = checkLiveSyncAuth(request);
    if (authResp) return authResp;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return NextResponse.json({ ok: false, reason: "store_unavailable" }, { status: 503, headers: KOPF });
    const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
    const a = await holeOffen(sb, request.nextUrl.searchParams.get("limit"));
    return NextResponse.json(a.body, { status: a.status, headers: KOPF });
  } catch {
    // keine Details nach aussen und nicht ins Protokoll (koennten Suchtexte enthalten)
    return NextResponse.json({ ok: false, reason: "failed" }, { status: 500, headers: KOPF });
  }
}
