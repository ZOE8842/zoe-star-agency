"use server";

// Akademie · Senden-Knopf (Nesip 22.12.2026: "Den Senden-Knopf einbauen"). Agent 07.
// Regeln: Nur ein freigegebener Admin, nur nach Bestätigung im Dialog ("SENDEN <Anzahl>").
// Die Aktion legt ausschließlich Aufträge an (academy_send_request, seit 0083 NUR über service_role, damit
// niemand die Prüfungen hier umgehen kann; die RPC prüft die Admin-ID zusätzlich selbst). Sie sendet nichts:
// Der Haupt-PC holt die Aufträge ab und sendet am Akademie-Fold je Auftrag genau eine Person.
// Die Auswahl wird hier aus dem Datenstand NEU berechnet; Daten aus dem Browser zählen nur als Schlüssel.

import { revalidatePath } from "next/cache";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/access-once";
import { isMissingRelation } from "@/lib/live/data";
import { vorbereiten } from "@/lib/akademie/tabelle";
import { belegKey, ladeAkademieZeilen, ladeVersand } from "@/lib/akademie/laden";
import { planInhalt, sendenPlan } from "@/lib/akademie/senden";

export type SendenErgebnis = { ok: true; angelegt: number; doppelt: number } | { ok: false; message: string };

const KEY_RE = /^(DE|FR):([0-9]{5,25}|@[a-z0-9._]{1,24})$/;

// service_role nur hier auf dem Server, nur für academy_send_request (0083). Ohne Schlüssel: kein Senden.
function bestellClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } }) : null;
}

// erwartet: der im Dialog gezeigte Inhalt je Empfänger ("<Markt>:<ID>|<Lektion>|<Paket>", siehe planInhalt).
// Weicht der neu berechnete Plan auch nur in einem Punkt ab, wird nichts angelegt (Codex R1 P1).
export async function schulungSendenAction(keys: string[], bestaetigung: string, erwartet: string[]): Promise<SendenErgebnis> {
  const { supabase, user } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return { ok: false, message: "Kein Zugriff. Dieses Konto ist nicht als Admin freigegeben." };
  const sr = bestellClient();
  if (!sr) return { ok: false, message: "Sendeweg nicht verbunden (Server-Schlüssel fehlt)." };
  // nur Protokoll eines abgelehnten Drucks: leere Liste, die Datenbank legt nichts an
  const ablehnen = () => sr.rpc("academy_send_request", { p_admin: user.id, p_items: [], p_bestaetigung: "STAND GEAENDERT" });
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > 30 || !keys.every((k) => typeof k === "string" && KEY_RE.test(k))) {
    return { ok: false, message: "Auswahl ungültig. Wähle 1 bis 30 Streamer aus." };
  }
  const { state, tabRows } = await ladeAkademieZeilen(supabase);
  if (state.kind !== "ok") return { ok: false, message: "Schulungsstand nicht lesbar. Seite neu laden." };
  if (state.meta.stale) return { ok: false, message: "Kein gültiger Gruppenabgleich aus den letzten 48 Stunden. Erst die Gruppen neu lesen, dann senden." };
  const versand = await ladeVersand(supabase);
  if (!versand.verbunden) return { ok: false, message: "Sendeweg nicht verbunden (0082 nicht eingespielt)." };

  const plan = sendenPlan(vorbereiten(tabRows, new Set(keys)), new Set(versand.belegt));
  // Bestätigung muss zur Anzahl passen, die der Server berechnet. Weicht sie ab, hat sich der Stand geändert.
  if (plan.items.length === 0) {
    await ablehnen();
    return { ok: false, message: "Keiner der ausgewählten Streamer kann gerade eine Schulung bekommen." };
  }
  if (bestaetigung !== `SENDEN ${plan.items.length}` || !Array.isArray(erwartet) || erwartet.length > 30
      || JSON.stringify(planInhalt(plan.items)) !== JSON.stringify([...erwartet].map(String).sort())) {
    // Codex R2 P2: auch dieser Druck kommt ins Protokoll. Absichtlich falscher Bestätigungstext ->
    // die Datenbank legt nichts an und schreibt nur einen Eintrag "abgelehnt" (wer, wann).
    await ablehnen();
    return { ok: false, message: "Der Stand hat sich geändert. Seite neu laden und noch einmal prüfen." };
  }
  const items = plan.items.map((i) => ({
    market: i.market, person_id: i.key.slice(3), handle: i.handle, lesson_id: i.lektion,
    lang: i.sprache, format: i.format === "–" ? "" : i.format, paket: i.paket,
  }));
  // Gegenprobe: kein Eintrag, der in der Datenbank schon belegt ist
  if (items.some((i) => versand.belegt.includes(belegKey(i.market, i.person_id, i.lesson_id)))) {
    return { ok: false, message: "Der Stand hat sich geändert. Seite neu laden und noch einmal prüfen." };
  }
  const { data, error } = await sr.rpc("academy_send_request", { p_admin: user.id, p_items: items, p_bestaetigung: bestaetigung });
  if (error) {
    const fehlt = isMissingRelation(error) || error.code === "PGRST202" || error.code === "42883";
    return { ok: false, message: fehlt ? "Sendeweg nicht verbunden (0083 nicht eingespielt)." : "Aufträge konnten nicht angelegt werden." };
  }
  const d = data as { ok?: boolean; created?: number; duplicates?: number; reason?: string };
  if (!d?.ok) {
    const grund: Record<string, string> = {
      forbidden: "Kein Zugriff.", paused: "Portal ist pausiert. Senden ist gesperrt.",
      not_confirmed: "Nicht bestätigt. Es wurde nichts angelegt.", bad_count: "Auswahl ungültig.",
      bad_item: "Ein Eintrag ist ungültig. Es wurde nichts angelegt.",
    };
    return { ok: false, message: grund[d?.reason ?? ""] ?? "Aufträge abgelehnt." };
  }
  revalidatePath("/portal/admin/akademie");
  return { ok: true, angelegt: d.created ?? 0, doppelt: d.duplicates ?? 0 };
}

export async function auftragStornierenAction(id: number): Promise<{ ok: boolean; message?: string }> {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return { ok: false, message: "Kein Zugriff." };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, message: "Auftrag unbekannt." };
  const { data, error } = await supabase.rpc("academy_send_cancel", { p_id: id });
  if (error) return { ok: false, message: "Auftrag konnte nicht geschlossen werden." };
  const d = data as { ok?: boolean; reason?: string };
  revalidatePath("/portal/admin/akademie");
  return d?.ok ? { ok: true } : { ok: false, message: d?.reason === "paused" ? "Portal ist pausiert." : "Auftrag läuft gerade oder ist schon abgeschlossen." };
}

// "unklar" freigeben: nur nachdem Nesip am Fold geprüft hat, dass nichts angekommen ist
export async function auftragFreigebenAction(id: number): Promise<{ ok: boolean; message?: string }> {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return { ok: false, message: "Kein Zugriff." };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, message: "Auftrag unbekannt." };
  const { data, error } = await supabase.rpc("academy_send_release", { p_id: id, p_bestaetigung: "NICHTS ANGEKOMMEN" });
  if (error) return { ok: false, message: "Freigabe nicht möglich." };
  const d = data as { ok?: boolean; reason?: string };
  revalidatePath("/portal/admin/akademie");
  const grund: Record<string, string> = {
    paused: "Portal ist pausiert.",
    fold_busy: "Noch nicht möglich: Der Haupt-PC hat seit dem Schließen noch nicht gemeldet, dass der alte Lauf beendet ist. In ein paar Minuten noch einmal versuchen.",
  };
  return d?.ok ? { ok: true } : { ok: false, message: grund[d?.reason ?? ""] ?? "Auftrag ist nicht mehr unklar." };
}
