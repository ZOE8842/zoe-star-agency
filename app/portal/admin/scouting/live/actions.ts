"use server";

// Server Action: Gruen (Uebernehmen) / Rot (Raus) / Rueckgaengig.
//
// * Nur der freigegebene Admin (requireAdmin + portal_is_allowed_admin).
// * Gruen braucht eine frische LIVE- und Einladbarkeitspruefung NACH dem
//   serverseitigen Anforderungszeitpunkt. Fehlt sie, wird sie angefordert und
//   die Aktion mit Grund abgelehnt (validateTake, lib/live/selection.ts).
// * Gespeichert wird in public.live_decide: Transaktion, Sperre je Creator,
//   Versionspruefung. Doppelklick und veraltete Ruecknahme scheitern dort.
// * Keine Nachricht, keine Einladung, keine Aenderung an der Masterliste.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { isMissingRelation, loadLiveData, selectInput } from "@/lib/live/data";
import { hasLiveAccess } from "@/lib/live/access-once";
import { CHECK_TTL_MS, TAKE_CHECK_TTL_MS, TAKE_ROOM_TTL_MS, TakeError, validateTake } from "@/lib/live/selection";

const Input = z.object({
  market: z.enum(["DE", "FR"]),
  // sec_uid: einzige stabile Identitaet; Raeume ohne sec_uid sind nicht entscheidbar
  creatorKey: z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/),
  roomId: z.string().regex(/^[0-9]{1,32}$/),
  action: z.enum(["green", "red", "undo"]),
  expectedVersion: z.number().int().min(0).max(1_000_000),
});

export interface DecideResult {
  ok: boolean;
  message: string;
}

const REASONS: Record<string, string> = {
  already_decided: "Schon entschieden (anderes Gerät oder Doppelklick). Ansicht wird neu geladen.",
  version_conflict: "Der Stand hat sich inzwischen geändert. Ansicht wird neu geladen.",
  nothing_to_undo: "Nichts rückgängig zu machen.",
  room_unknown: "Raum nicht mehr im Datenstand.",
  not_candidate: "Kein Scouting-Kandidat mehr (nicht in der Masterliste oder eigener Creator).",
  check_not_requested: "Es liegt keine Prüf-Anforderung vor.",
  live_not_fresh: "Kein frischer LIVE-Status nach der Prüf-Anforderung.",
  check_not_fresh: "Keine frische, positive Einladbarkeitsprüfung nach der Prüf-Anforderung.",
  bad_request: "Ungültige Anfrage.",
  // ZOE 1.4 / Entwurf 0071 v1.1
  not_owner: "Diese Reservierung gehört jemand anderem. Nur der Besitzer kann sie zurückgeben.",
  admin_action_required: "Globales Aussortieren und Aktivieren ist eine eigene Admin-Aktion mit Bestätigung (ZOE-Ansicht).",
};

const hhmm = (t: number) =>
  new Date(t).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });

export async function decideLive(raw: unknown): Promise<DecideResult> {
  const { supabase, user } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) {
    return { ok: false, message: "Kein Zugriff: Konto ist nicht als Admin freigegeben." };
  }
  const parsed = Input.safeParse(raw);
  if (!parsed.success) return { ok: false, message: REASONS.bad_request };
  const inp = parsed.data;

  // ZOE 1.4 (Update 1.1): altes Rot war eine globale Deaktivierung. Diese ist
  // jetzt nur noch die eigene, bestaetigte Admin-Aktion (live_admin_global).
  if (inp.action === "red") return { ok: false, message: REASONS.admin_action_required };

  // ZOE 1.1 (Codex-Gate P1): eine Reservierung (Gruen) gibt nur ihr Besitzer
  // zurueck. Die Datenbank prueft das erst mit Migration 0071; bis dahin hier.
  if (inp.action === "undo") {
    const cur = await supabase.from("live_decisions").select("state,decided_by").eq("creator_id", inp.creatorKey).maybeSingle();
    if (cur.error) return { ok: false, message: isMissingRelation(cur.error) ? "Noch nicht verbunden." : "Speichern fehlgeschlagen." };
    const row = cur.data as { state: string; decided_by: string | null } | null;
    // ZOE 1.4 (Codex P1): ein globales Rot hebt nur die bestaetigte Admin-Aktion auf
    if (row?.state === "red") return { ok: false, message: REASONS.admin_action_required };
    if (row?.state === "green" && row.decided_by !== user.id) {
      return { ok: false, message: "Diese Reservierung gehört jemand anderem. Nur der Besitzer kann sie zurückgeben." };
    }
  }

  if (inp.action === "green") {
    // ENTWURF 0088 (Pruefer-P2 7054c37): Reservieren nur noch ueber den gebundenen Auftrag im ZOE-Admin.
    // Der klassische Weg (live_request_check -> live_decide green) waere sonst eine Reservierung ohne Auftrag.
    return { ok: false, message: "Übernehmen geht nur noch im ZOE-Admin („Bestätigen“). Nichts angefordert, nichts reserviert." };
  }
  if (false as boolean) {
    const now = Date.now();
    const data = await loadLiveData(supabase, now);
    if (!data.connected) return { ok: false, message: "Noch nicht verbunden." };
    const room = data.rooms.find((r) => r.market === inp.market && r.room === inp.roomId && r.id === inp.creatorKey);
    if (!room) return { ok: false, message: REASONS.room_unknown };

    const requestedAt = room.row.check_requested_at ? Date.parse(room.row.check_requested_at) : null;
    if (requestedAt === null || !Number.isFinite(requestedAt) || now - requestedAt > CHECK_TTL_MS) {
      const { error } = await supabase.rpc("live_request_check", { p_market: inp.market, p_room_id: inp.roomId });
      if (error) return { ok: false, message: "Prüfung konnte nicht angefordert werden." };
      revalidatePath("/portal/admin/scouting/live");
      return {
        ok: false,
        message:
          "Frische Prüfung angefordert. Übernehmen klappt, sobald LIVE-Status und Einladbarkeit danach neu gemeldet sind.",
      };
    }
    try {
      validateTake(
        { ...selectInput(data, inp.market, now), roomTTL: TAKE_ROOM_TTL_MS, checkTTL: TAKE_CHECK_TTL_MS },
        { id: inp.creatorKey, market: inp.market, room: inp.roomId, start: room.start },
        requestedAt,
      );
    } catch (e) {
      if (e instanceof TakeError) {
        return {
          ok: false,
          message:
            e.reason === "not_fresh"
              ? `Noch keine frische LIVE- und Einladbarkeitsprüfung nach der Anforderung um ${hhmm(requestedAt)} Uhr.`
              : REASONS.bad_request,
        };
      }
      throw e;
    }
  }

  const { data: res, error } = await supabase.rpc("live_decide", {
    p_creator_id: inp.creatorKey,
    p_market: inp.market,
    p_room_id: inp.roomId,
    p_action: inp.action,
    p_expected_version: inp.expectedVersion,
  });
  if (error) {
    return { ok: false, message: isMissingRelation(error) ? "Noch nicht verbunden." : "Speichern fehlgeschlagen." };
  }
  const out = (res ?? {}) as { ok?: boolean; reason?: string; state?: string };
  revalidatePath("/portal/admin/scouting/live");
  if (!out.ok) return { ok: false, message: REASONS[out.reason ?? ""] ?? "Abgelehnt." };
  const done =
    out.state === "green" ? "Übernommen (interne Reservierung, keine Nachricht)." : out.state === "red" ? "Aussortiert." : "Rückgängig gemacht.";
  return { ok: true, message: done };
}
