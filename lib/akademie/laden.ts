// Akademie · gemeinsame Zeilenberechnung für Seite und Senden-Aktion (Agent 07, 22.12.2026).
// Die Serveraktion rechnet die Auswahl hier NEU aus dem Datenstand aus und vertraut nicht den Daten
// aus dem Browser: gesendet wird nur, was auch die Seite als "auswählbar" mit Sprache zeigt.

import type { SupabaseClient } from "@supabase/supabase-js";
import { academyPreview } from "@/lib/planung/akademie";
import { loadAkademie } from "@/lib/akademie/snapshot";
import { buildFoldOrder } from "@/lib/akademie/fold";
import { berlinDate } from "@/lib/push/time";
import { buildStatusRows, type GradRow } from "@/lib/akademie/status";
import { buildTabRows, type TabRow } from "@/lib/akademie/tabelle";
import { isMissingRelation } from "@/lib/live/data";

// 1.7: Graduierung je Handle aus creator_backstage_meta (0059), nur lesen über die Admin-Sitzung (RLS)
export async function loadGrad(sb: SupabaseClient, handles: string[]): Promise<GradRow[] | null> {
  const out: GradRow[] = [];
  try {
    for (let i = 0; i < handles.length; i += 200) {
      const { data, error } = await sb
        .from("creator_backstage_meta")
        .select("tiktok_handle_normalized, graduation_status_label, management_period_start, is_new_creator, synced_at, markt:raw_snapshot->>market, creator_id:raw_snapshot->>creator_id")
        .in("tiktok_handle_normalized", handles.slice(i, i + 200));
      if (error) return null;
      out.push(...((data ?? []) as GradRow[]));
    }
    return out;
  } catch {
    return null;
  }
}

export async function ladeAkademieZeilen(sb: SupabaseClient, now = Date.now()) {
  const state = await loadAkademie(now, sb);
  if (state.kind !== "ok") return { state, tabRows: [] as TabRow[], orders: [] };
  const { data, facts, meta } = state;
  const grad = await loadGrad(sb, state.profiles.map((p) => p.handle.toLowerCase()));
  const statusRows = buildStatusRows(state.profiles, grad, state.starSource);
  const today = berlinDate(new Date(now));
  const orders = (["DE", "FR"] as const).flatMap((m) => {
    const pv = academyPreview(data, m);
    return pv.ok ? [{ m, order: buildFoldOrder(pv.batches, facts, m, today) }] : [];
  });
  // Fälligkeit nur bei frischem Gruppenabgleich
  const alleJobs = meta.stale ? null : {
    today: orders.flatMap(({ order }) => order.jobs.map((x) => ({ id: x.id, lessonId: x.lessonId, dueOn: x.dueOn }))),
    later: orders.flatMap(({ order }) => order.later.map((x) => ({ id: x.id, lessonId: x.lessonId, dueOn: x.dueOn }))),
  };
  const tabRows = buildTabRows(state.profiles, data.lessons, statusRows, alleJobs);
  return { state, tabRows, orders };
}

// ---- Sendeaufträge (0082) ----
export type AuftragStatus = "wartet" | "laeuft" | "gesendet" | "unklar" | "fehler" | "abgebrochen" | "uebersprungen";
export interface Auftrag {
  id: number; created_at: string; market: string; person_id: string; handle: string; lesson_id: string;
  paket: string; status: AuftragStatus; status_at: string; note: string | null;
  lease_until?: string | null; // 0083: Lease des Haupt-PC-Laufs
}
export type Versand = { verbunden: false } | { verbunden: true; auftraege: Auftrag[]; belegt: string[] };

// Schlüssel für Doppelversand-Schutz in der Oberfläche: gleicher Aufbau wie TabRow.key + Lektion
export const belegKey = (market: string, personId: string, lesson: string) => `${market}:${personId}|${lesson}`;

export async function ladeVersand(sb: SupabaseClient): Promise<Versand> {
  const seit = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { data, error } = await sb
    .from("academy_send_orders")
    .select("id, created_at, market, person_id, handle, lesson_id, paket, status, status_at, note, lease_until")
    .gte("created_at", seit)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) {
    // fehlende Tabelle (0082 nicht eingespielt) oder anderer Fehler: Senden bleibt aus
    if (!isMissingRelation(error)) console.info("[akademie] Aufträge nicht lesbar");
    return { verbunden: false };
  }
  const auftraege = (data ?? []) as Auftrag[];
  // aktive und erfolgreiche Aufträge sperren erneutes Senden (wie der Unique-Index in 0082).
  // Ältere als 30 Tage prüft die Datenbank selbst.
  const belegt = auftraege.filter((a) => a.status === "wartet" || a.status === "laeuft" || a.status === "gesendet" || a.status === "unklar")
    .map((a) => belegKey(a.market, a.person_id, a.lesson_id));
  return { verbunden: true, auftraege, belegt };
}
