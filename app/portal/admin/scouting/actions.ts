"use server";

// Server Actions der Recruiting-Zentrale.
//
// * Nur der freigegebene Admin (requireAdmin + portal_is_allowed_admin);
//   die Datenbank-Funktionen pruefen das unabhaengig davon noch einmal.
// * Akte: public.recruit_set_profile (Sperre je sec_uid, Versionspruefung).
// * Watchlist: nur sec_uid, deaktivieren statt loeschen.
// * Keine Nachricht, keine Einladung, kein automatisches Anschreiben.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { isMissingRelation } from "@/lib/live/data";
import { hasLiveAccess } from "@/lib/live/access-once";
import { cleanLabel, cleanSecUid, isCreatorKey, isSecUid } from "@/lib/recruiting/handle";
import { CONFLICT_TEXT, NOTE_MAX, RECRUIT_STATUSES } from "@/lib/recruiting/status";

export interface ActionResult {
  ok: boolean;
  message: string;
  version?: number;
}

const NOT_CONNECTED = "Noch nicht eingerichtet (Migration 0069 fehlt).";

async function guard() {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return null;
  return supabase;
}

const ProfileInput = z.object({
  creatorId: z.string().refine(isCreatorKey),
  status: z.enum(RECRUIT_STATUSES),
  note: z.string().max(NOTE_MAX + 200).nullable(),
  expectedVersion: z.number().int().min(0).max(1_000_000),
});

export async function saveRecruitProfile(raw: unknown): Promise<ActionResult> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff: Konto ist nicht als Admin freigegeben." };
  const parsed = ProfileInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: CONFLICT_TEXT.bad_request };
  const inp = parsed.data;
  const { data, error } = await sb.rpc("recruit_set_profile", {
    p_creator_id: inp.creatorId,
    p_status: inp.status,
    p_note: inp.note,
    p_expected_version: inp.expectedVersion,
  });
  if (error) return { ok: false, message: isMissingRelation(error) ? NOT_CONNECTED : "Speichern fehlgeschlagen." };
  const out = (data ?? {}) as { ok?: boolean; reason?: string; version?: number };
  revalidatePath(`/portal/admin/scouting/${inp.creatorId}`);
  revalidatePath("/portal/admin/scouting");
  if (!out.ok) return { ok: false, message: CONFLICT_TEXT[out.reason ?? ""] ?? "Abgelehnt." };
  return { ok: true, message: "Gespeichert. Keine Nachricht verschickt.", version: out.version };
}

const WATCH_REASONS: Record<string, string> = {
  bad_id: "Nur eine sec_uid ist erlaubt (kein Handle).",
  bad_label: "Label höchstens 40 Zeichen, ohne Steuerzeichen.",
  exists: "Diese sec_uid steht bereits aktiv auf der Liste.",
  not_found: "Eintrag nicht gefunden.",
  version_conflict: "Der Eintrag wurde inzwischen geändert. Ansicht neu geladen.",
  unchanged: "Keine Änderung.",
  bad_request: "Ungültige Eingabe.",
};

const AddInput = z.object({ supporterId: z.string().max(200), label: z.string().max(200).nullable() });

export async function addWatch(raw: unknown): Promise<ActionResult> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff: Konto ist nicht als Admin freigegeben." };
  const parsed = AddInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: WATCH_REASONS.bad_request };
  const id = cleanSecUid(parsed.data.supporterId);
  if (!isSecUid(id)) return { ok: false, message: WATCH_REASONS.bad_id };
  const rawLabel = parsed.data.label ?? "";
  const label = cleanLabel(rawLabel);
  if (rawLabel.trim().length > 0 && label === null) return { ok: false, message: WATCH_REASONS.bad_label };
  const { data, error } = await sb.rpc("recruit_watch_add", { p_supporter_id: id, p_label: label, p_source: "manual" });
  if (error) return { ok: false, message: isMissingRelation(error) ? NOT_CONNECTED : "Speichern fehlgeschlagen." };
  const out = (data ?? {}) as { ok?: boolean; reason?: string; state?: string };
  revalidatePath("/portal/admin/scouting");
  if (!out.ok) return { ok: false, message: WATCH_REASONS[out.reason ?? ""] ?? "Abgelehnt." };
  return {
    ok: true,
    message:
      out.state === "reactivated"
        ? "Wieder aktiviert. Es zählen nur Ereignisse ab jetzt."
        : "Hinzugefügt. Es zählen nur Ereignisse ab jetzt.",
  };
}

const ActiveInput = z.object({
  id: z.number().int().positive(),
  active: z.boolean(),
  expectedVersion: z.number().int().min(1).max(1_000_000),
});

export async function setWatchActive(raw: unknown): Promise<ActionResult> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff: Konto ist nicht als Admin freigegeben." };
  const parsed = ActiveInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: WATCH_REASONS.bad_request };
  const { data, error } = await sb.rpc("recruit_watch_set_active", {
    p_id: parsed.data.id,
    p_active: parsed.data.active,
    p_expected_version: parsed.data.expectedVersion,
  });
  if (error) return { ok: false, message: isMissingRelation(error) ? NOT_CONNECTED : "Speichern fehlgeschlagen." };
  const out = (data ?? {}) as { ok?: boolean; reason?: string };
  revalidatePath("/portal/admin/scouting");
  if (!out.ok) return { ok: false, message: WATCH_REASONS[out.reason ?? ""] ?? "Abgelehnt." };
  return { ok: true, message: parsed.data.active ? "Wieder aktiviert (zählt ab jetzt)." : "Deaktiviert. Der Eintrag bleibt erhalten." };
}

// Alarm als gesehen markieren (live_mark_alert_seen, 0068). Aendert nur seen_at.
export async function markAlertSeen(raw: unknown): Promise<ActionResult> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff: Konto ist nicht als Admin freigegeben." };
  const parsed = z.object({ id: z.number().int().positive() }).safeParse(raw);
  if (!parsed.success) return { ok: false, message: WATCH_REASONS.bad_request };
  const { error } = await sb.rpc("live_mark_alert_seen", { p_id: parsed.data.id });
  revalidatePath("/portal/admin/scouting");
  if (error) return { ok: false, message: isMissingRelation(error) ? "Noch nicht verbunden." : "Speichern fehlgeschlagen." };
  return { ok: true, message: "Als gesehen markiert." };
}
