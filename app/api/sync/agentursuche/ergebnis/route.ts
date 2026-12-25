// Agentursuche (Weg b) · POST /api/sync/agentursuche/ergebnis · ENTWURF (0090 nicht eingespielt).
// Koerper: { id, token, status, grund?, treffer?, has_more?, messzeit? } (strikt, keine Zusatzfelder).
// Antwort 200 { code: 200 } (auch idempotente Wiederholung) oder 409 { code: 409 } (Token falsch, Status/Grund
// unzulaessig, uebernahme_frist vom Haupt-PC, Treffer nicht genau agency_id + name oder mehr als 25, anderer Inhalt).
// Auth: Authorization: Bearer <LIVE_SYNC_BEARER> (wie /api/sync/live-refresh). Treffer und Token nie protokollieren.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkLiveSyncAuth } from "@/lib/security/sync-auth";
import { leseKoerper, melden } from "@/lib/euler/agentursuche-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const KOPF = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export async function POST(request: NextRequest) {
  const authResp = checkLiveSyncAuth(request);
  if (authResp) return authResp;
  const k = leseKoerper(await request.text());
  if (!k.ok) return NextResponse.json(k.antwort.body, { status: k.antwort.status, headers: KOPF });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, reason: "store_unavailable" }, { status: 503, headers: KOPF });
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  try {
    const a = await melden(sb, k.raw);
    return NextResponse.json(a.body, { status: a.status, headers: KOPF });
  } catch {
    // keine Details nach aussen und nicht ins Protokoll
    return NextResponse.json({ ok: false, reason: "failed" }, { status: 500, headers: KOPF });
  }
}
