// Agentursuche (Weg b) · POST /api/sync/agentursuche/zustand · ENTWURF (0090 nicht eingespielt).
// Koerper: { zugang: bereit|halt|kontingent_erschoepft, grund?, zeit } (strikt). grund nur bei halt/kontingent_erschoepft,
// zeit mit Zeitzone, hoechstens 5 min in der Zukunft. Antwort 200 { code: 200 } oder 409 { code: 409 }.
// Ein aelterer Zustand ueberschreibt keinen neueren (RPC euler_agentursuche_zugang_melden, nur service_role).
// Auth: Authorization: Bearer <LIVE_SYNC_BEARER> (wie /api/sync/live-refresh). Nichts protokollieren.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkLiveSyncAuth } from "@/lib/security/sync-auth";
import { leseKoerper, zustandMelden } from "@/lib/euler/agentursuche-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const KOPF = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export async function POST(request: NextRequest) {
  // Codex-P2: alles (Auth, Lesen, Client, RPC) in der eigenen Fehlerbehandlung ohne Details
  try {
    const authResp = checkLiveSyncAuth(request);
    if (authResp) return authResp;
    // Koerper als Strom mit Bytezaehlung (413 ueber 40.000 Bytes, Content-Length sofort)
    const k = await leseKoerper(request);
    if (!k.ok) return NextResponse.json(k.antwort.body, { status: k.antwort.status, headers: KOPF });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return NextResponse.json({ ok: false, reason: "store_unavailable" }, { status: 503, headers: KOPF });
    const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
    const a = await zustandMelden(sb, k.raw);
    return NextResponse.json(a.body, { status: a.status, headers: KOPF });
  } catch {
    // keine Details nach aussen und nicht ins Protokoll (Zustand)
    return NextResponse.json({ ok: false, reason: "failed" }, { status: 500, headers: KOPF });
  }
}
