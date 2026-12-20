// POST /api/sync/push-roster · Wochenempfänger der Push-Runde vom Haupt-PC.
// Auth: Authorization: Bearer <PUSH_SYNC_BEARER> (fail-closed, 503 wenn nicht gesetzt).
// Body: RosterPush (lib/push/sync.ts), max. 500 Zeilen, max. 200 KB. Schreibt nur über push_sync_roster (0070).
// Antwort enthält keine Personendaten, nur Zähler. Nichts wird protokolliert.

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkPushSyncAuth } from "@/lib/security/sync-auth";
import { RosterPush, pushRoster } from "@/lib/push/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 200_000;

export async function POST(request: NextRequest) {
  const auth = checkPushSyncAuth(request);
  if (auth) return auth;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return NextResponse.json({ ok: false, reason: "too_large" }, { status: 413 });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, reason: "bad_json" }, { status: 400 });
  }
  const parsed = RosterPush.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, reason: "store_unavailable" }, { status: 503 });
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const res = await pushRoster(sb, parsed.data);
  return res.ok
    ? NextResponse.json(res, { headers: { "Cache-Control": "no-store" } })
    : NextResponse.json({ ok: false, reason: res.reason }, { status: res.status });
}
