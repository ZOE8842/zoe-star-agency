// POST /api/sync/akademie-versand · Haupt-PC holt Schulungs-Sendeaufträge ab und meldet Ergebnisse (0082, Agent 07).
// Auth: Authorization: Bearer <AKADEMIE_VERSAND_BEARER> (eigener Schlüssel, fail-closed 503 wenn nicht gesetzt).
// Aufträge entstehen NUR durch Nesips Druck in der App (academy_send_request). Dieser Endpunkt kann keine
// Aufträge anlegen, nur: "fold_frei" (Fold-Sperre frei, vor jedem Abholen), "claim" (ältesten wartenden übernehmen, mit Lease-Token), "heartbeat" (vor JEDEM
// Sendeschritt, 0083), "finish" (Ergebnis, nur mit Token), "stop" (Stoppregel).
// Antwort enthält nur den einen übernommenen Auftrag. Nichts wird protokolliert (das Protokoll liegt in 0082).

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { checkAkademieVersandAuth } from "@/lib/security/sync-auth";
import { isMissingRelation } from "@/lib/live/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 4_000;
const NO_STORE = { "Cache-Control": "no-store" };

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim") }).strict(),
  z.object({ action: z.literal("fold_frei"), geprueft_at: z.string().datetime({ offset: true }) }).strict(),
  z.object({ action: z.literal("heartbeat"), id: z.number().int().positive(), token: z.string().uuid() }).strict(),
  z.object({
    action: z.literal("finish"),
    id: z.number().int().positive(),
    token: z.string().uuid(),
    status: z.enum(["gesendet", "unklar", "fehler", "abgebrochen", "uebersprungen"]),
    note: z.string().max(300).nullable().optional(),
    beleg: z.string().max(200).nullable().optional(),
  }).strict(),
  z.object({ action: z.literal("stop"), note: z.string().max(300) }).strict(),
]);

export async function POST(request: NextRequest) {
  const auth = checkAkademieVersandAuth(request);
  if (auth) return auth;
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) return NextResponse.json({ ok: false, reason: "too_large" }, { status: 413 });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, reason: "bad_json" }, { status: 400 });
  }
  const b = Body.safeParse(raw);
  if (!b.success) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, reason: "store_unavailable" }, { status: 503 });
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const d = b.data;
  const res = d.action === "claim"
    ? await sb.rpc("academy_send_claim")
    : d.action === "fold_frei"
      ? await sb.rpc("academy_send_fold_frei", { p_geprueft_at: d.geprueft_at })
    : d.action === "heartbeat"
      ? await sb.rpc("academy_send_heartbeat", { p_id: d.id, p_token: d.token })
      : d.action === "finish"
        ? await sb.rpc("academy_send_finish", { p_id: d.id, p_token: d.token, p_status: d.status, p_note: d.note ?? null, p_beleg: d.beleg ?? null })
        : await sb.rpc("academy_send_stop", { p_note: d.note });
  if (res.error) {
    if (isMissingRelation(res.error) || res.error.code === "PGRST202") return NextResponse.json({ ok: false, reason: "store_missing" }, { status: 503 });
    return NextResponse.json({ ok: false, reason: "store_failed" }, { status: 502 });
  }
  return NextResponse.json(res.data ?? { ok: false }, { headers: NO_STORE });
}
