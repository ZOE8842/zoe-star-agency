"use server";

// ZOE-UI 1.0 · Server Actions fuer den Adapter (components/zoe-ui/ZoeAdmin.tsx).
//
// * Jede Aktion: requireAdmin() (inkl. Portalpause) UND
//   portal_is_allowed_admin() (hasLiveAccess). Die Oberflaeche selbst ist
//   keine Zugriffskontrolle.
// * Eingaben werden mit zod geprueft; der Browser liefert nie Zeitstempel,
//   Raum-IDs oder Pruefergebnisse, nur ID, Zielzustand und gesehene Version.
// * Lesen und Entscheiden mit der Sitzung des Admins (RLS, live_decide ist
//   SECURITY DEFINER mit eigener Admin-Pruefung, Sperre und Versionspruefung).
// * Keine Nachricht, keine Einladung, kein Alarm, keine Aenderung an der
//   Masterliste. Fehler werden als Text zurueckgegeben (nie geworfen), damit
//   die Meldung auch im Produktions-Build ankommt.

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { isMissingRelation, loadLiveData } from "@/lib/live/data";
import { hasLiveAccess } from "@/lib/live/access-once";
import { loadHides, zoeQueryData, type QueryOutcome } from "@/lib/zoe-ui/server";
import {
  DECIDE_MESSAGES,
  hasStableId,
  lastCheckFor,
  mapDecideResult,
  recheckFor,
  PAGE_SIZE,
  planDecision,
  ZOE_MARKETS,
  ZOE_ORDERS,
  ZOE_VIEWS,
  type DecideOutcome,
} from "@/lib/zoe-ui/model";

const NO_ACCESS = "Kein Zugriff: Konto ist nicht als Admin freigegeben.";

const QueryInput = z.object({
  market: z.enum(ZOE_MARKETS as unknown as ["DE", "FR"]),
  view: z.enum(ZOE_VIEWS as unknown as ["live", "master", "mine", "off", "hidden", "today", "own", "push"]),
  search: z.string().max(200).default(""),
  only: z.boolean().default(false),
  // Supporter 1.4: Filter aus dem Supporter-Dialog (all | gift | visit)
  support: z.enum(["all", "gift", "visit"]).default("all"),
  order: z.enum(ZOE_ORDERS as unknown as ["diamonds", "minutes", "eyes", "name"]).default("diamonds"),
  offset: z.number().int().min(0).max(1_000_000).default(0),
  limit: z.number().int().min(1).max(48).default(PAGE_SIZE),
  // Update 7: Dashboard-Bereiche "Heute" mitladen
  dash: z.boolean().default(false),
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
    // Hotfix 7.1.6 (C1): keine Masterliste in der App, auch nicht ueber einen direkten Aufruf
    zoeQueryData(supabase, parsed.data.view === "master" ? { ...parsed.data, view: "live" } : parsed.data, Date.now(), user.id).catch(() => null),
  ]);
  if (!allowed) return { ok: false, message: NO_ACCESS };
  // ZOE 1.1: Betrachter aus der Sitzung (Besitz von Gruen, persoenliches Ausblenden)
  return out ?? { ok: false, message: "Daten konnten nicht geladen werden." };
}

const DecideInput = z.object({
  id: z.string().max(200),
  state: z.enum(["active", "off", "mine"]),
  version: z.number().int().min(0).max(1_000_000),
  market: z.enum(["DE", "FR"]),
  // ZOE 1.4: Bestaetigungstext aus dem Dialog "Ja, global aktivieren"
  confirm: z.string().max(200).optional(),
  // B1 (Codex/Pruefer-P2): automatische Bestaetigung bindet sich an den gedrueckten Raum und die Sitzung
  expectRoom: z.string().regex(/^[0-9]{1,32}$/).optional(),
  expectSession: z.number().int().min(0).optional(),
});

export async function zoeDecide(raw: unknown): Promise<DecideOutcome> {
  const { supabase, user } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return { ok: false, message: NO_ACCESS };
  const parsed = DecideInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: DECIDE_MESSAGES.bad_request };
  const { id, state, version, market, confirm, expectRoom, expectSession } = parsed.data;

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
  // B1 (Pruefer-P2): ein fuer mich ausgeblendetes Profil wird nie (automatisch) zugeordnet
  if (state === "mine" && hides.ids.has(id)) return { ok: false, message: "Für dich ausgeblendet. Nichts bestätigt." };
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
    // B1 (Codex-P2 0731): ohne Bindung an Raum UND Sitzung nie zuordnen und nie anfordern
    // (sonst waehlte der Server bei Raumwechsel den neuesten Raum, ggf. eine andere Sitzung).
    if (expectRoom === undefined || expectSession === undefined) {
      return { ok: false, message: "Nichts bestätigt, keine Prüfung angefordert: Stand veraltet oder LIVE nicht mehr belegt. Bitte neu laden." };
    }
    // Gruen: wie decideLive (scouting/live/actions.ts) frische LIVE- und
    // Einladbarkeitspruefung NACH der serverseitigen Anforderung verlangen.
    const now = Date.now();
    const data = await loadLiveData(supabase, now);
    if (!data.connected || data.problem) return { ok: false, message: "Noch nicht verbunden." };
    const room = data.rooms
      .filter((r) => r.market === market && r.id === id)
      // Pruefer-P3: gleicher Tie-Break wie buildCandidates (bei gleichem at gewinnt die groessere Raum-ID)
      .sort((a, b) => b.at - a.at || (a.room < b.room ? 1 : a.room > b.room ? -1 : 0))[0];
    if (!room) return { ok: false, message: DECIDE_MESSAGES.room_unknown };
    roomId = room.room;
    // B1 (Codex-P2): anderer Raum oder andere Sitzung als gedrueckt -> nichts bestaetigen, nichts anfordern
    if (room.room !== expectRoom || room.start !== expectSession) {
      return { ok: false, message: "Status hat sich geändert. Nichts bestätigt, bitte neu entscheiden." };
    }
    // B1-Ursache (02/Oberchat 07:1x): live_decide (0068) lehnt Raeume ohne in_master als not_candidate ab.
    // Bis zur Freischaltung per Migration sofort klarer Grund, KEINE Pruefung anfordern (fuehrt nicht zum Ziel).
    if (room.row.in_master !== true) {
      return { ok: false, message: "Neue Kandidaten und Backstage-Vorschläge lassen sich noch nicht bestätigen (Freischaltung ausstehend). Es wurde keine Prüfung angefordert." };
    }
    // 30-min-Hinweis (Oberchat 23.12.): neue Pruefung voraussichtlich ab (nur Zeit, nur Text; Klick unveraendert)
    const recheckFrom = recheckFor(lastCheckFor(data.checks, id, market, now)).recheckFrom;
    // ENTWURF 0088 (B1-Klick): der Klick wird ein serverseitig gebundener Auftrag (Nutzer, Creator, Markt,
    // Raum, Sitzung, Version). Reserviert wird NUR ueber live_take_finish mit einem Ergebnis zu genau diesem
    // Auftrag. Kein Rueckfall auf den alten Anforderungsweg oder live_decide, wenn 0088 fehlt.
    const { data: click, error: clickError } = await supabase.rpc("live_take_click", {
      p_creator_id: id,
      p_market: market,
      p_room_id: roomId,
      p_session: expectSession,
      p_expected_version: plan.expectedVersion,
    });
    if (clickError) {
      // Pruefer-P3: nur eine fehlende Funktion ist "Migration offen"; sonst allgemeiner Fehler (nie Rueckfall)
      const missing = clickError.code === "PGRST202" || clickError.code === "42883" || /does not exist|could not find the function/i.test(clickError.message ?? "");
      return { ok: false, message: missing
        ? "Bestätigen per Auftrag ist noch nicht eingerichtet (Migration 0088 offen). Nichts angefordert."
        : "Bestätigen fehlgeschlagen. Nichts reserviert. Bitte Status prüfen." };
    }
    const c = (click ?? {}) as { ok?: unknown; reason?: unknown; order?: unknown; expires_at?: unknown; waiting?: unknown; retry_in_s?: unknown };
    const order = asOrderId(c.order);
    if (c.ok === true && order !== null) {
      // expires_at fehlt oder ist unlesbar: Auftrag trotzdem verfolgen (NaN = Frist unbekannt)
      // 0088 v6: Pruefbudget gerade ausgeschoepft -> Auftrag wartet, die Anforderung wird nachgeholt (nie ueber das Budget)
      return { ok: false, retry: "auftrag", order, expiresAt: typeof c.expires_at === "string" ? Date.parse(c.expires_at) : Number.NaN,
        // 30-min-Hinweis: nur wenn die neue Pruefung voraussichtlich noch bevorsteht
        // Folgecommit 76c05e5 (Codex P2): Restdauer mitgeben, die Oberflaeche rechnet damit ohne Browseruhr-Versatz
        ...(typeof recheckFrom === "number" && recheckFrom > Date.now() ? { recheckFrom, recheckIn: recheckFrom - Date.now() } : {}),
        message: c.waiting === "kein_pruefbudget"
          ? "Ausgewählt. Prüfbudget gerade ausgeschöpft, Prüfung wird nachgeholt. Noch nicht reserviert."
          : "Ausgewählt. Prüfung läuft. Noch nicht reserviert." };
    }
    // 0088 v6/v6.3: Wartezeit bis zur naechsten moeglichen Anforderung nennen
    const minuten = typeof c.retry_in_s === "number" && Number.isFinite(c.retry_in_s) ? Math.max(1, Math.ceil(c.retry_in_s / 60)) : null;
    const spaeter = minuten ? " In etwa " + minuten + " Min. erneut versuchen." : "";
    if (c.reason === "gerade_geprueft") {
      // 30-min-Hinweis: bei bekannter Pruefzeit deren Uhrzeit nennen; Klicksperre getrennt (Folgecommit 76c05e5)
      if (typeof recheckFrom === "number" && recheckFrom > Date.now()) {
        const uhr = new Date(recheckFrom).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
        return { ok: false, message: "Kürzlich geprüft, Ergebnis reicht nicht für eine Reservierung. Nichts angefordert. "
          + "Neue Prüfung voraussichtlich ab " + uhr + " Uhr. "
          + (minuten ? "Erneut bestätigen frühestens in etwa " + minuten + " Min., sobald das LIVE neu gesehen wurde." : "Dann erneut bestätigen, sobald das LIVE neu gesehen wurde.") };
      }
      // Oberchat (23.12.): neue LIVE-Sichtung ist zusaetzlich noetig; keine Zusage, dass es dann klappt
      return { ok: false, message: "Kürzlich geprüft, Ergebnis reicht nicht für eine Reservierung. Nichts angefordert. "
        + (minuten ? "Frühestens in etwa " + minuten + " Min. erneut versuchen, sobald das LIVE neu gesehen wurde." : "Später erneut versuchen, sobald das LIVE neu gesehen wurde.") };
    }
    if (c.reason === "pruefung_nicht_moeglich") {
      return { ok: false, message: "Für dieses LIVE steht noch eine ältere Prüfanforderung ohne Antwort. Eine neue Prüfung ist gerade nicht möglich, nichts angefordert." + spaeter };
    }
    return { ok: false, message: TAKE_CLICK_MESSAGES[String(c.reason)] ?? "Nichts angefordert. Bitte Status prüfen." };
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

// Pruefer-P3: bigint kann als Zahl oder als Ziffern-String ankommen
function asOrderId(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^[1-9][0-9]{0,15}$/.test(v) ? Number(v) : Number.NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// ENTWURF 0088 · Meldungen zu live_take_click (kein Auftrag angelegt)
const TAKE_CLICK_MESSAGES: Record<string, string> = {
  live_not_fresh: "Letzte LIVE-Sichtung älter als 3 Minuten. Nichts angefordert. Bitte warten, bis das Profil wieder frisch gesehen wurde.",
  session_changed: "Status hat sich geändert. Nichts angefordert, bitte neu entscheiden.",
  room_unknown: "Raum nicht mehr im Datenstand. Nichts angefordert.",
  version_conflict: "Status hat sich geändert. Nichts angefordert, bitte neu entscheiden.",
  already_decided: "Schon vergeben oder entschieden. Nichts angefordert.",
  not_candidate: "Kein Scouting-Kandidat mehr. Nichts angefordert.",
  anderer_raum: "Creator ist inzwischen in einem anderen LIVE. Nichts angefordert, bitte neu laden.",
  bad_request: "Ungültige Anfrage. Nichts angefordert.",
  // 0088 v6
  anforderung_zukunft: "Prüfanforderung mit ungültiger Zeit. Nichts angefordert, bitte später erneut versuchen.",
  pruefung_gesperrt: "Für dieses LIVE wurde schon einmal ohne Antwort nachgefragt. Keine weitere Prüfung möglich, nichts angefordert.",
  anforderung_geaendert: "Prüfanforderung hat sich gerade geändert. Nichts angefordert, bitte erneut versuchen.",
  befund_zukunft: "Prüfergebnis mit ungültiger Zeit. Nichts angefordert, bitte später erneut versuchen.",
};

// ENTWURF 0088 · Meldungen zu live_take_finish (Auftrag geschlossen)
const TAKE_END_MESSAGES: Record<string, string> = {
  frist: "Prüfung kam nicht rechtzeitig. Nicht reserviert, bitte erneut bestätigen.",
  beleg_alt: "Prüfergebnis zu alt. Nicht reserviert, bitte erneut bestätigen.",
  negativ: "Prüfung negativ oder widersprüchlich. Nicht reserviert.",
  ended: "LIVE beendet. Nicht reserviert.",
  session_changed: "Neue LIVE-Sitzung. Nicht reserviert, bitte neu entscheiden.",
  anderer_raum: "Creator ist in einem anderen LIVE. Nicht reserviert, bitte neu entscheiden.",
  room_unknown: "Raum nicht mehr im Datenstand. Nicht reserviert.",
  not_candidate: "Kein Scouting-Kandidat mehr. Nicht reserviert.",
  version_conflict: "Inzwischen anders vergeben oder entschieden. Nicht reserviert.",
  nutzer: "Abgebrochen. Nicht reserviert.",
  neuer_klick: "Durch neue Auswahl ersetzt.",
  ausgeblendet: "Für dich ausgeblendet. Nicht reserviert.",
  // 0088 v6
  // 0088 v6.6 (Pruefer A P3-3): ohne Anforderung bis zur Frist - Budget oder fehlende Sichtung
  kein_pruefbudget: "Prüfung konnte nicht angefordert werden (Prüfbudget ausgeschöpft oder keine frische LIVE-Sichtung). Nicht reserviert, bitte später erneut bestätigen.",
  nicht_einladbar: "Prüfung negativ oder nicht eindeutig. Nicht reserviert.",
  sichtung_fehlt: "Prüfung positiv, aber keine frische LIVE-Sichtung danach. Nicht reserviert, bitte erneut bestätigen.",
  beleg_ungueltig: "Prüfergebnis passt nicht zu diesem LIVE. Nicht reserviert.",
  anforderung_erneuert: "Prüfung wurde neu angefordert und kam nicht rechtzeitig. Nicht reserviert, bitte erneut bestätigen.",
  pruefung_gesperrt: "Keine weitere Prüfung möglich. Nicht reserviert.",
  anforderung_geaendert: "Prüfanforderung hat sich geändert. Nicht reserviert, bitte erneut bestätigen.",
  bad_request: "Ungültige Anfrage. Nicht reserviert.",
  anforderung_zukunft: "Prüfanforderung mit ungültiger Zeit. Nicht reserviert, bitte später erneut bestätigen.",
  befund_zukunft: "Prüfergebnis mit ungültiger Zeit. Nicht reserviert, bitte später erneut bestätigen.",
  pruefung_nicht_moeglich: "Für dieses LIVE steht noch eine ältere Prüfanforderung ohne Antwort. Nicht reserviert, bitte später erneut bestätigen.",
};

// 0088 v6: Gruende, mit denen der Server den Auftrag offen laesst (weiter warten)
const TAKE_WAIT_REASONS = new Set(["wartet", "live_nicht_frisch", "beleg_alt", "status_unklar", "kein_pruefbudget", "angefordert",
  "anforderung_unklar", "anforderung_erneuert", "wartet_sichtung_fehlt", "wartet_anderer_raum", "wartet_beleg_ungueltig",
  "wartet_sichtung_fuer_anforderung"]);

export type TakeStatus =
  | { ok: true; done: true; revision: number }
  | { ok: true; done: false; waiting: true; reason: string }
  // closed: der Server hat den Auftrag selbst geschlossen (kein Abbruch noetig); sonst Status unklar
  | { ok: false; message: string; closed?: true; reason?: string };

const OrderInput = z.object({ order: z.number().int().min(1) });

// Abschluss abfragen (gepollt). Verlaengert nichts; reserviert nur, wenn live_take_finish alles belegt.
export async function zoeTakeStatus(raw: unknown): Promise<TakeStatus> {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return { ok: false, message: NO_ACCESS };
  const parsed = OrderInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: DECIDE_MESSAGES.bad_request };
  const { data, error } = await supabase.rpc("live_take_finish", { p_order_id: parsed.data.order });
  // Pruefer-P3 (9a7ca39): Antwort fehlt -> Ausgang unklar, nicht "nicht reserviert" behaupten
  if (error) return { ok: false, message: "Status unklar. Bitte Meine Auswahl prüfen." };
  const r = (data ?? {}) as { ok?: unknown; state?: unknown; reason?: unknown; version?: unknown };
  const version = typeof r.version === "number" ? r.version : typeof r.version === "string" && /^[0-9]{1,9}$/.test(r.version) ? Number(r.version) : null;
  if (r.ok === true && r.state === "erledigt" && version !== null) {
    revalidatePath("/portal/admin/scouting/live");
    return { ok: true, done: true, revision: version };
  }
  // Pruefer-P2: auch beleg_alt (neue Pruefung kommt) und status_unklar laesst der Server offen -> weiter warten
  if (r.state === "offen" && typeof r.reason === "string" && TAKE_WAIT_REASONS.has(r.reason)) {
    return { ok: true, done: false, waiting: true, reason: r.reason };
  }
  if (r.reason === "not_owner") return { ok: false, message: "Auftrag gehört nicht zu dir. Nichts reserviert.", closed: true };
  // Pruefer-P3: zweiter Tab, Auftrag schon erledigt -> ehrlich melden statt "Nicht reserviert"
  if (r.state === "erledigt") {
    revalidatePath("/portal/admin/scouting/live");
    return { ok: false, message: "Bereits zugeordnet (anderer Tab). Ansicht neu laden.", closed: true };
  }
  // Server hat geschlossen (state abgelehnt/abgelaufen/abgebrochen): Grund melden, KEIN Abbruch mehr senden
  if (r.state === "abgelehnt" || r.state === "abgelaufen" || r.state === "abgebrochen") {
    // 30-min-Hinweis: Grund mitgeben, die Oberflaeche ergaenzt bei "frist" die voraussichtliche neue Pruefung
    return { ok: false, message: TAKE_END_MESSAGES[String(r.reason)] ?? "Nicht reserviert. Bitte Status prüfen.", closed: true, reason: String(r.reason) };
  }
  return { ok: false, message: "Status unklar. Bitte Meine Auswahl prüfen." };
}

// Abbrechen: danach reserviert nichts mehr automatisch.
export async function zoeTakeCancel(raw: unknown): Promise<{ ok: boolean }> {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return { ok: false };
  const parsed = OrderInput.safeParse(raw);
  if (!parsed.success) return { ok: false };
  const { data, error } = await supabase.rpc("live_take_cancel", { p_order_id: parsed.data.order });
  return { ok: !error && (data as { ok?: unknown } | null)?.ok === true };
}
