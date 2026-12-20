"use server";

// ZOE Planung 1.0 · Serveraktion "Zeiten übernehmen" (lokaler Einbau 19.12.2026).
//
// * Nur der freigegebene Admin: requireAdmin() (Sitzung, Rolle, Portalpause)
//   UND portal_is_allowed_admin() bei JEDEM Aufruf.
// * Prüft Markt, Zugehörigkeit, Woche und Zeitwerte gegen den Datenstand.
// * SIMULATION: Es wird nichts gespeichert, nichts gesendet, keine Datenbank
//   und keine Migration. Ziel-Speicherort ist eine offene Entscheidung.

import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/access-once";
import { checkSave } from "@/lib/planung/core";
import { readSnapshotFile } from "@/lib/planung/snapshot";

export interface PlanSaveResult {
  ok: boolean;
  message: string;
  simulated?: true;
}

export async function savePlanAction(key: unknown, times: unknown): Promise<PlanSaveResult> {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) {
    return { ok: false, message: "Kein Zugriff: Konto ist nicht als Admin freigegeben." };
  }
  const snap = await readSnapshotFile();
  if (snap.kind !== "ok") return { ok: false, message: snap.message };
  const check = checkSave(snap.data, key, times);
  if (!check.ok) return { ok: false, message: check.reason };
  return { ok: true, simulated: true, message: "Geprüft. Nur in dieser Ansicht übernommen, nicht gespeichert." };
}
