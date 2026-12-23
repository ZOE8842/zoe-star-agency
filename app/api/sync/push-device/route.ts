// POST /api/sync/push-device · Geräteversand der persönlichen Wochenlinks (Push 1.9.4, ENTWURF, Aura/05 20.12.2026).
// Auth: Authorization: Bearer <PUSH_SYNC_BEARER> (fail-closed). Nur Markt DE. Schreibt nur über 0077-Funktionen.
// Ablauf je Creator (das Gerät ruft in genau dieser Reihenfolge):
//   plan  -> Wochenliste ohne Kennungen
//   claim -> NACH Profil- und Chatprüfung am Gerät (Absender + exakter Chat-Handle)
//   issue -> Link + persönlicher Text werden HIER erzeugt und genau einmal zurückgegeben (nie gespeichert, nie protokolliert)
//   mark  -> gesendet_unbestaetigt / fehlgeschlagen / unklar / zugestellt (nur erlaubte Übergänge, siehe 0077)
// Antworten mit Kennung: Cache-Control no-store. Kein console.log mit Inhalt.

import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { checkPushSyncAuth } from "@/lib/security/sync-auth";
import { hashToken } from "@/lib/push/store";
import { personalMessage } from "@/lib/push/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 4_000;
const HANDLE = z.string().regex(/^[a-zA-Z0-9._]{1,24}$/);
const CID = z.string().regex(/^[0-9]{5,25}$/);
const WEEK = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const Body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("plan"), week_start: WEEK }),
  z.object({ op: z.literal("claim"), week_start: WEEK, creator_id: CID, sender_handle: HANDLE, chat_handle: HANDLE }),
  z.object({ op: z.literal("issue"), week_start: WEEK, creator_id: CID, expected_revision: z.number().int().min(0) }),
  z.object({ op: z.literal("mark"), week_start: WEEK, creator_id: CID,
    status: z.enum(["gesendet_unbestaetigt", "fehlgeschlagen", "unklar", "zugestellt"]), note: z.string().max(200).optional() }),
]);

const json = (b: unknown, status = 200) => NextResponse.json(b, { status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

export async function POST(request: NextRequest) {
  const auth = checkPushSyncAuth(request);
  if (auth) return auth;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return json({ ok: false, reason: "too_large" }, 413);
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return json({ ok: false, reason: "bad_json" }, 400); }
  const p = Body.safeParse(raw);
  if (!p.success) return json({ ok: false, reason: "bad_request" }, 400);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return json({ ok: false, reason: "store_unavailable" }, 503);
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const b = p.data;

  const plan = await sb.rpc("push_device_plan", { p_market: "DE", p_week_start: b.week_start });
  if (plan.error) return json({ ok: false, reason: "not_connected" }, 503);
  const pd = plan.data as { ok?: boolean; campaign_id?: string } & Record<string, unknown>;
  if (!pd?.ok || !pd.campaign_id) return json({ ok: false, reason: "invalid" }, 404);
  if (b.op === "plan") return json(pd);

  if (b.op === "claim") {
    const r = await sb.rpc("push_device_claim", { p_campaign_id: pd.campaign_id, p_creator_id: b.creator_id,
      p_sender_handle: b.sender_handle, p_chat_handle: b.chat_handle });
    return r.error ? json({ ok: false, reason: "failed" }, 500) : json(r.data);
  }

  if (b.op === "issue") {
    // fester Ursprung wie createLinksAction (kein Host-Header)
    const origin = process.env.ZOE_PUSH_ORIGIN ?? "";
    let okOrigin = false;
    try { okOrigin = origin.startsWith("https://") && new URL(origin).origin === origin; } catch {}
    if (!okOrigin) return json({ ok: false, reason: "origin_missing" }, 503);
    const token = randomBytes(32).toString("base64url");
    const r = await sb.rpc("push_device_issue", { p_campaign_id: pd.campaign_id, p_creator_id: b.creator_id,
      p_token_hash: hashToken(token), p_expected_revision: b.expected_revision });
    if (r.error) return json({ ok: false, reason: "failed" }, 500);
    const d = r.data as { ok?: boolean; revision?: number; handle?: string; language?: string; reason?: string };
    if (!d?.ok) return json(d);
    const lang = d.language === "FR" || d.language === "TR" ? d.language : "DE";
    return json({ ok: true, revision: d.revision, handle: d.handle, message: personalMessage(b.week_start, lang, `${origin}/push#${token}`) });
  }

  const r = await sb.rpc("push_device_mark", { p_campaign_id: pd.campaign_id, p_creator_id: b.creator_id, p_status: b.status, p_note: b.note ?? null });
  return r.error ? json({ ok: false, reason: "failed" }, 500) : json(r.data);
}
