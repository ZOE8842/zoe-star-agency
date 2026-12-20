// Update 2 · Quittung des Haupt-PCs fuer einen Aktualisierungsauftrag (Migration 0076).
// POST /api/sync/live-refresh/ack
// Koerper: { id, status: "laeuft"|"erledigt"|"abgelehnt", reason?, started_at?, finished_at? }
// reason z. B. drossel_2min, sperre_aktiv, anderer_backstage_lauf, charlie, risiko_stopp, unvollstaendig
// Auth: Authorization: Bearer <LIVE_SYNC_BEARER>. Das Ergebnis selbst kommt ueber /api/sync/live-rooms.
import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { checkLiveSyncAuth } from "@/lib/security/sync-auth";
import { ackRefresh, ACK_STATUS, RefreshMissing } from "@/lib/live/refresh";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4_000;
const MAX_FUTURE_MS = 2 * 60_000; // Uhrabweichung des Haupt-PCs
const time = z
  .string()
  .max(40)
  .refine((s) => /^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s)), "ISO time required")
  .refine((s) => Date.parse(s) <= Date.now() + MAX_FUTURE_MS, "time in the future");

const AckSchema = z
  .object({
    id: z.string().uuid(),
    status: z.enum(ACK_STATUS),
    reason: z.string().regex(/^[a-z0-9_]{1,40}$/).nullable().optional(),
    started_at: time.nullable().optional(),
    finished_at: time.nullable().optional(),
  })
  .strict()
  // Codex-P2: "erledigt" nur mit belegter Messzeit (finished_at = Zeitpunkt der neuen Messung)
  .refine((a) => a.status !== "erledigt" || !!a.finished_at, { message: "finished_at required for erledigt", path: ["finished_at"] });

export async function POST(request: NextRequest) {
  const authResp = checkLiveSyncAuth(request);
  if (authResp) return authResp;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "body too large" }, { status: 413 });
  }
  let raw: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return NextResponse.json({ error: "body too large" }, { status: 413 });
    raw = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const parsed = AckSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid body schema", issues: parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path, message: i.message })) },
      { status: 400 },
    );
  }
  try {
    const r = await ackRefresh(parsed.data, Date.now());
    return NextResponse.json(r, { status: r.ok ? 200 : 409, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof RefreshMissing) return NextResponse.json({ error: "migration 0076 missing" }, { status: 503 });
    Sentry.captureException(e);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}
