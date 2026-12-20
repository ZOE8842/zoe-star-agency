// Update 2 · Aktualisierung auf Knopfdruck, Admin-Seite (Migration 0076).
// POST /api/live/refresh  { market: "DE"|"FR", bereich?: "jetzt_live"|"events" }
//   -> legt einen Auftrag an den Haupt-PC an (RPC live_request_refresh, nur freigegebener Admin).
//      Liegt schon ein offener Auftrag vor, kommt dessen id zurueck (kein Duplikat).
// GET  /api/live/refresh?market=DE&bereich=jetzt_live
//   -> letzter Auftrag (RPC live_refresh_status) fuer die Anzeige "wird aktualisiert ...".
// Antworten immer JSON (kein redirect), damit der Knopf im Browser sauber auswerten kann.
// Waehrend der Portalpause laesst die Middleware hier nur den freigegebenen Admin durch.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasLiveAccess } from "@/lib/live/access-once";
import { isMissing, REFRESH_BEREICHE, REFRESH_MARKETS } from "@/lib/live/refresh";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function pick(market: unknown, bereich: unknown) {
  const m = typeof market === "string" && (REFRESH_MARKETS as readonly string[]).includes(market) ? market : null;
  const b =
    bereich === undefined || bereich === null
      ? "jetzt_live"
      : typeof bereich === "string" && (REFRESH_BEREICHE as readonly string[]).includes(bereich)
        ? bereich
        : null;
  return m && b ? { market: m, bereich: b } : null;
}

const fail = (reason: string, status: number) => NextResponse.json({ ok: false, reason }, { status, headers: NO_STORE });

async function admin() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return { sb, res: fail("nicht_angemeldet", 401) };
  // gleiche Pruefung wie die LIVE-Seiten (angemeldet + portal_is_allowed_admin), fail-closed
  if (!(await hasLiveAccess(sb))) return { sb, res: fail("kein_zugriff", 403) };
  return { sb, res: null };
}

function rpcFail(error: { code?: string; message?: string }) {
  if (isMissing(error)) return fail("nicht_verfuegbar", 503);
  if (error.code === "42501") return fail("kein_zugriff", 403);
  return fail("fehler", 500);
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    const text = await request.text();
    if (text.length > 1000) return fail("zu_gross", 413);
    body = text ? JSON.parse(text) : {};
  } catch {
    return fail("ungueltig", 400);
  }
  const input = pick(body?.market, body?.bereich);
  if (!input) return fail("ungueltig", 400);
  const { sb, res } = await admin();
  if (res) return res;
  const { data, error } = await sb.rpc("live_request_refresh", { p_market: input.market, p_bereich: input.bereich });
  if (error) return rpcFail(error);
  return NextResponse.json(data, { headers: NO_STORE });
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const input = pick(q.get("market"), q.get("bereich"));
  if (!input) return fail("ungueltig", 400);
  const { sb, res } = await admin();
  if (res) return res;
  const id = q.get("id");
  if (id !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return fail("ungueltig", 400);
  const { data, error } = await sb.rpc("live_refresh_status", { p_market: input.market, p_bereich: input.bereich, p_id: id });
  if (error) return rpcFail(error);
  return NextResponse.json(data, { headers: NO_STORE });
}
