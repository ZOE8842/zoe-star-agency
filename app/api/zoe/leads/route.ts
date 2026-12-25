// Update 7 · Vollstaendige Lead-Liste "Zur Überprüfung" fuer das Dashboard (nur LESEN).
// GET /api/zoe/leads?market=DE&q=<handle-teil>&page=0
//   -> { ok, total (null wenn unbekannt), hasMore, page, pageSize, fullAt, runKnown, items: LeadView[] } (neueste Bewerbung zuerst, 50 je Seite)
// Zugriff wie app/api/live/refresh/route.ts: Sitzung + hasLiveAccess (portal_is_allowed_admin),
// fail-closed. Gelesen wird mit der Sitzung des Admins (RLS), nie mit Service-Role.
// Fehlt die Tabelle (Migration 0081 Teil 2 nicht eingespielt): 503 "nicht verbunden", nie leere Liste.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasLiveAccess } from "@/lib/live/access-once";
import { isMissingRelation } from "@/lib/live/data";
import { cleanSearch, LEAD_PAGE, leadView, type LeadRow, type LeadView } from "@/lib/zoe-ui/heute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const fail = (reason: string, message: string, status: number) =>
  NextResponse.json({ ok: false, reason, message }, { status, headers: NO_STORE });

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const market = q.get("market");
  if (market !== "DE" && market !== "FR") return fail("ungueltig", "Ungültige Anfrage.", 400);
  const page = Number(q.get("page") ?? "0");
  if (!Number.isSafeInteger(page) || page < 0 || page > 10_000) return fail("ungueltig", "Ungültige Anfrage.", 400);
  const input = q.get("q")?.trim() ?? "";
  const search = cleanSearch(input);
  if (input && !search) return fail("ungueltig", "Bitte gib einen Teil des Handles ein.", 400);

  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return fail("nicht_angemeldet", "Nicht angemeldet.", 401);
  if (!(await hasLiveAccess(sb))) return fail("kein_zugriff", "Kein Zugriff: Konto ist nicht als Admin freigegeben.", 403);

  let query = sb
    .from("backstage_leads")
    .select("handle,applied_at,invite_check_status,has_joined_agency,is_applied,first_seen_at,last_seen_at", { count: "exact" })
    .eq("market", market);
  // nur Handle-Zeichen (cleanSearch), daher kein Escape fuer ilike noetig ausser "_" und "."
  if (search) query = query.ilike("handle", "%" + search.replace(/_/g, "\\_") + "%");
  const start = page * LEAD_PAGE;
  // Eine zusätzliche Zeile belegt die Folgeseite auch ohne Gesamtzahl. Nur 50 ausgeben.
  const [list, run] = await Promise.all([
    query
      .order("applied_at", { ascending: false, nullsFirst: false })
      .order("handle", { ascending: true })
      .range(start, start + LEAD_PAGE),
    Promise.resolve().then(() => sb.from("backstage_lead_runs").select("full_at").eq("market", market).maybeSingle())
      .catch(() => ({ data: null, error: true })),
  ]);
  if (list.error) {
    if (isMissingRelation(list.error)) return fail("nicht_verbunden", "Lead-Liste nicht verbunden (Migration 0081 Teil 2 fehlt).", 503);
    return fail("fehler", "Lead-Liste nicht lesbar.", 500);
  }
  // Codex-P2: ist die Komplettlauf-Quelle nicht lesbar, bleibt "noch in Backstage" unbekannt (runKnown false)
  const runKnown = !run.error;
  const fullAt = runKnown && run.data && typeof run.data.full_at === "string" ? run.data.full_at : null;
  if (!Array.isArray(list.data)) return fail("fehler", "Lead-Liste nicht lesbar.", 500);
  const rows = list.data as LeadRow[];
  const total = list.count !== null && Number.isSafeInteger(list.count) && list.count >= 0
    && (!rows.length || list.count >= start + rows.length) ? list.count : null;
  const hasMore = total === null ? rows.length > LEAD_PAGE : start + LEAD_PAGE < total;
  const items = rows.slice(0, LEAD_PAGE).map((r) => leadView(r, fullAt)).filter((x): x is LeadView => x !== null);
  const f = fullAt ? Date.parse(fullAt) : NaN;
  return NextResponse.json(
    { ok: true, total, hasMore, page, pageSize: LEAD_PAGE, fullAt: Number.isFinite(f) ? f : null, runKnown, items },
    { headers: NO_STORE },
  );
}
