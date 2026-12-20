"use server";

// ZOE-UI 1.0 · Server Actions fuer den Adapter (components/zoe-ui/ZoeAdmin.tsx).
//
// * Jede Aktion: requireAdmin() (inkl. Portalpause) UND
//   portal_is_allowed_admin() (hasLiveAccess). Die Oberflaeche selbst ist
//   keine Zugriffskontrolle.
// * Eingaben werden mit zod geprueft; Zeitgrenze nur aus dem signierten Auftrag.
//   Raum und Einladbarkeit werden neu vom Server gelesen.
// * Lesen und Entscheiden mit der Sitzung des Admins (RLS, live_decide ist
//   SECURITY DEFINER mit eigener Admin-Pruefung, Sperre und Versionspruefung).
// * Keine Nachricht, keine Einladung, kein Alarm, keine Aenderung an der
//   Masterliste. Fehler werden als Text zurueckgegeben (nie geworfen), damit
//   die Meldung auch im Produktions-Build ankommt.

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess, isMissingRelation, loadLiveData, selectInput } from "@/lib/live/data";
import { scoutSession, issueTake, readTake } from "@/lib/zoe-ui/scout-session";
import { sourceState, tiktokLiveUrl } from "@/lib/live/view";
import { BOARD_ROOM_TTL_MS, select, CHECK_TTL_MS, TAKE_CHECK_TTL_MS, TAKE_ROOM_TTL_MS, TakeError, validateTake } from "@/lib/live/selection";
import { loadHides, zoeQueryData, type QueryOutcome } from "@/lib/zoe-ui/server";
import {
  DECIDE_MESSAGES,
  hasStableId,
  mapDecideResult,
  PAGE_SIZE,
  planDecision,
  ZOE_MARKETS,
  ZOE_ORDERS,
  ZOE_VIEWS,
  type DecideOutcome,
} from "@/lib/zoe-ui/model";

const NO_ACCESS = "Kein Zugriff: Konto ist nicht als Admin freigegeben.";

const QueryInput = z.object({
  invitation: z.enum(["all", "regular", "premium"]).default("all"),
  market: z.enum(ZOE_MARKETS as unknown as ["DE", "FR"]),
  view: z.enum(ZOE_VIEWS as unknown as ["live", "master", "mine", "off", "hidden", "today", "own", "push"]),
  search: z.string().max(200).default(""),
  only: z.boolean().default(false),
  // Supporter 1.4: Filter aus dem Supporter-Dialog (all | gift | visit)
  support: z.enum(["all", "gift", "visit"]).default("all"),
  order: z.enum(ZOE_ORDERS as unknown as ["diamonds", "minutes", "eyes", "name"]).default("diamonds"),
  offset: z.number().int().min(0).max(1_000_000).default(0),
  limit: z.number().int().min(1).max(48).default(PAGE_SIZE),
});

export async function zoeQuery(raw: unknown): Promise<QueryOutcome> {
  const { supabase, user } = await requireAdmin();
  const parsed = QueryInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Ungültige Anfrage." };
  // ZOE 1.5 (Tempo): Freigabepruefung und Datenabruf parallel statt nacheinander
  // (eine Datenbank-Rundreise weniger je Abruf). Gelesen wird ohnehin nur mit der
  // Sitzung des Nutzers (RLS: nur freigegebener Admin). Ohne Freigabe wird das
  // Ergebnis verworfen und nichts ausgeliefert.
  const [allowed, out] = await Promise.all([
    hasLiveAccess(supabase),
    zoeQueryData(supabase, parsed.data, Date.now(), user.id).catch(() => null),
  ]);
  if (!allowed) return { ok: false, message: NO_ACCESS };
  // ZOE 1.1: Betrachter aus der Sitzung (Besitz von Gruen, persoenliches Ausblenden)
  return out ?? { ok: false, message: "Daten konnten nicht geladen werden." };
}

const DecideInput = z.object({
  ticket: z.string().regex(/^[0-9]{13}\.[a-f0-9]{64}$/).optional(),
  scoutSession: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  id: z.string().max(200),
  state: z.enum(["active", "off", "mine"]),
  version: z.number().int().min(0).max(1_000_000),
  market: z.enum(["DE", "FR"]),
  // ZOE 1.4: Bestaetigungstext aus dem Dialog "Ja, global aktivieren"
  confirm: z.string().max(200).optional(),
});

const hhmm = (t: number) =>
  new Date(t).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });

export async function zoeDecide(raw: unknown): Promise<DecideOutcome> {
  const { supabase, user } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return { ok: false, message: NO_ACCESS };
  const parsed = DecideInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: DECIDE_MESSAGES.bad_request };
  const { id, state, version, market, confirm } = parsed.data;

  // Ohne stabile ID (sec_uid) weder zuordnen noch ausschliessen
  if (!hasStableId(id)) return { ok: false, message: DECIDE_MESSAGES.no_stable_id };

  const [cur, hides] = await Promise.all([
    supabase.from("live_decisions").select("state,version,market,room_id,decided_by").eq("creator_id", id).maybeSingle(),
    loadHides(supabase, user.id),
  ]);
  if (cur.error) {
    return { ok: false, message: isMissingRelation(cur.error) ? "Noch nicht verbunden." : "Speichern fehlgeschlagen." };
  }
  const row = cur.data as {
    state: string;
    version: number;
    market: "DE" | "FR";
    room_id: string | null;
    decided_by: string | null;
  } | null;
  const current = row ? { ...row, by: row.decided_by } : null;
  // ZOE 1.1: Besitzer kommt aus der Sitzung (user.id), nie aus dem Browser
  const plan = planDecision(id, current, state, version, { viewer: user.id, hidden: hides.ids.has(id) });
  if (!plan.ok) return { ok: false, message: DECIDE_MESSAGES[plan.reason] };

  // ZOE 1.1 · Rot = nur fuer mich ausblenden / Rueckgaengig. Keine globale
  // Deaktivierung. Ohne eingespielte Migration 0071 wird NICHTS gespeichert.
  if (plan.action === "hide" || plan.action === "unhide") {
    if (!hides.ready) return { ok: false, message: DECIDE_MESSAGES.hide_missing };
    const fn = plan.action === "hide" ? "live_hide_for_me" : "live_unhide_for_me";
    let args: Record<string, string> = { p_creator_id: id };
    if (plan.action === "hide") {
      // Handle nur zur Anzeige in "Fuer mich ausgeblendet" (neuester Raum)
      const r = await supabase
        .from("live_rooms")
        .select("handle")
        .eq("creator_id", id)
        .eq("market", market)
        .order("status_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const handle = (r.data as { handle?: string } | null)?.handle ?? "";
      args = { p_creator_id: id, p_market: market, p_handle: handle.slice(0, 64) };
    }
    const { data: out, error } = await supabase.rpc(fn, args);
    if (error) {
      return { ok: false, message: isMissingRelation(error) ? DECIDE_MESSAGES.hide_missing : "Speichern fehlgeschlagen." };
    }
    if ((out as { ok?: unknown } | null)?.ok !== true) return { ok: false, message: "Abgelehnt." };
    // globale Version bleibt unveraendert, Rueckgaengig nutzt sie weiter
    return { ok: true, revision: current?.version ?? 0, previous: plan.previous };
  }

  let roomId = "";
  let rpcMarket: "DE" | "FR" = market;

  if (plan.action === "undo" && current?.state === "red") {
    // ZOE 1.4 / Entwurf 0071 v1.1: ein globaler Ausschluss wird nur ueber die
    // eigene Admin-Aktion live_admin_global aufgehoben. Die Oberflaeche erreicht
    // diesen Weg nur ueber den Dialog "Ja, global aktivieren", der den
    // Bestaetigungstext mitschickt. Ohne ihn wird nichts geaendert (Codex P1).
    if (confirm !== `GLOBAL:reactivate:${id}`) return { ok: false, message: DECIDE_MESSAGES.confirm_required };
    const { data: res, error } = await supabase.rpc("live_admin_global", {
      p_creator_id: id,
      p_market: current.market,
      p_action: "reactivate",
      p_expected_version: plan.expectedVersion,
      p_confirm: confirm,
    });
    if (error) {
      // vor 0071 v1.1 fehlt die Funktion: dann NICHTS aendern (kein Rueckfall auf live_decide)
      return { ok: false, message: "Globales Aktivieren ist noch nicht eingerichtet (Migration 0071 offen). Nichts geändert." };
    }
    revalidatePath("/portal/admin/scouting/live");
    return mapDecideResult(res as { ok?: unknown; reason?: unknown; version?: unknown } | null, plan.previous);
  }

  if (plan.action === "undo") {
    // live_decide nutzt Raum und Markt beim Zuruecknehmen nicht
    rpcMarket = current?.market ?? market;
    roomId = current?.room_id ?? "";
  } else if (plan.action === "red") {
    const room = await supabase
      .from("live_rooms")
      .select("room_id")
      .eq("creator_id", id)
      .eq("market", market)
      .order("status_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (room.error) return { ok: false, message: "Speichern fehlgeschlagen." };
    if (!room.data) return { ok: false, message: DECIDE_MESSAGES.room_unknown };
    roomId = (room.data as { room_id: string }).room_id;
  } else {
    // Gruen: wie decideLive (scouting/live/actions.ts) frische LIVE- und
    // Einladbarkeitspruefung NACH der serverseitigen Anforderung verlangen.
    if (!hides.ready || hides.ids.has(id)) return { ok: false, message: "Persönliche Auswahl bitte neu laden." };
    const data = await loadLiveData(supabase, Date.now(), { teamMarket: null, recruiting: false });
    const now = Date.now();
    if (!data.connected || data.problem) return { ok: false, message: "Noch nicht verbunden." };
    const room = data.rooms
      .filter((r) => r.market === market && r.id === id)
      .sort((a, b) => b.at - a.at)[0];
    if (!room) return { ok: false, message: DECIDE_MESSAGES.room_unknown };
    const candidate = select(selectInput(data, market, now)).scout.find(s => s.id === id && s.room === room.room && s.start === room.start);
    if (!candidate || sourceState(data.health, "scout_feed", market, now, BOARD_ROOM_TTL_MS) !== "ok" ||
        !tiktokLiveUrl(room.row.handle) ||
        parsed.data.scoutSession !== scoutSession(market, id, room.room, room.start, candidate.invitation)) {
      return { ok: false, message: "LIVE, Verfügbarkeit oder Einladungsart geändert. Bitte Profil neu prüfen." };
    }
    roomId = room.room;
    const requestedAt = room.row.check_requested_at ? Date.parse(room.row.check_requested_at) : null;
    const scope = [user.id, market, id, String(version), parsed.data.scoutSession];
    if (!parsed.data.ticket) {
      const ticket = issueTake(scope, now + 1);
      if (!ticket) return { ok: false, message: "Abschlussprüfung nicht eingerichtet. Keine Reservierung." };
      // The existing RPC deduplicates requests for five minutes. Its old
      // timestamp is never enough to confirm the new click.
      const { error, data: stamp } = await supabase.rpc("live_request_check", { p_market: market, p_room_id: roomId });
      if (error || typeof stamp !== "string" || !Number.isFinite(Date.parse(stamp))) {
        return { ok: false, message: "Prüfung konnte nicht angefordert werden." };
      }
      return { ok: false, retryCheck: true, ticket, message: "Abschlussprüfung läuft. Noch keine Reservierung." };
    }
    const after = readTake(scope, parsed.data.ticket, now);
    if (!after) return { ok: false, message: "Abschlussprüfung ungültig oder abgelaufen. Keine Reservierung." };
    if (requestedAt === null || !Number.isFinite(requestedAt) || requestedAt > now ||
        now - requestedAt > CHECK_TTL_MS) {
      return { ok: false, message: "Prüfauftrag abgelaufen. Keine Reservierung." };
    }
    try {
      validateTake(
        { ...selectInput(data, market, now), roomTTL: TAKE_ROOM_TTL_MS, checkTTL: TAKE_CHECK_TTL_MS },
        { id, market, room: roomId, start: room.start },
        Math.max(after, requestedAt),
      );
    } catch (e) {
      if (e instanceof TakeError) {
        return {
          ok: false,
          retryCheck: e.reason === "not_fresh",
          message:
            e.reason === "not_fresh"
              ? `Noch keine frische LIVE- und Einladbarkeitsprüfung nach der Anforderung um ${hhmm(after)} Uhr.`
              : DECIDE_MESSAGES.bad_request,
        };
      }
      throw e;
    }
  }

  const { data: res, error } = await supabase.rpc("live_decide", {
    p_creator_id: id,
    p_market: rpcMarket,
    p_room_id: roomId,
    p_action: plan.action,
    p_expected_version: plan.expectedVersion,
  });
  if (error) {
    return { ok: false, message: isMissingRelation(error) ? "Noch nicht verbunden." : "Speichern fehlgeschlagen." };
  }
  // bestehendes LIVE-Raster zeigt denselben Stand
  revalidatePath("/portal/admin/scouting/live");
  return mapDecideResult(res as { ok?: unknown; reason?: unknown; version?: unknown } | null, plan.previous);
}

// ZOE 1.4 · Globales Deaktivieren als eigene, bestaetigte Admin-Aktion
// (Entscheidung Oberchat 20.12.2026, Update 1.1 Abschnitt 3). Nur aus dem Dialog
// der Masterliste. Bestaetigungstext und Begruendung kommen vom Nutzer; die
// Datenbank (live_admin_global, Entwurf 0071 v1.2) prueft beides erneut,
// dazu Sperre, Version und dass keine Reservierung ueberschrieben wird.

const GlobalInput = z.object({
  id: z.string().max(200),
  action: z.literal("deactivate"),
  version: z.number().int().min(0).max(1_000_000),
  market: z.enum(["DE", "FR"]),
  confirm: z.string().max(200),
  reason: z.string().trim().min(3).max(200),
});

export async function zoeAdminGlobal(raw: unknown): Promise<DecideOutcome> {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return { ok: false, message: NO_ACCESS };
  const parsed = GlobalInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: DECIDE_MESSAGES.reason_required };
  const { id, version, market, confirm, reason } = parsed.data;
  if (!hasStableId(id)) return { ok: false, message: DECIDE_MESSAGES.no_stable_id };
  if (confirm !== `GLOBAL:deactivate:${id}`) return { ok: false, message: DECIDE_MESSAGES.confirm_required };
  const { data: res, error } = await supabase.rpc("live_admin_global", {
    p_creator_id: id,
    p_market: market,
    p_action: "deactivate",
    p_expected_version: version,
    p_confirm: confirm,
    p_reason: reason,
  });
  if (error) {
    // vor 0071 v1.2 fehlt die Funktion: nichts aendern, kein Rueckfall auf live_decide
    return { ok: false, message: "Globales Deaktivieren ist noch nicht eingerichtet (Migration 0071 offen). Nichts geändert." };
  }
  revalidatePath("/portal/admin/scouting/live");
  return mapDecideResult(res as { ok?: unknown; reason?: unknown; version?: unknown } | null, "active");
}
