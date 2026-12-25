// Content-Cleanup-Cron
// Loescht Original-Storage-Files aus content_reviews die aelter als
// 5 Tage sind. Die Analyse-Daten (summary, ai_score, cost, etc.) bleiben
// in der DB unangetastet — Creator sieht nach 5 Tagen einen Platzhalter
// statt des Originalbilds.
//
// Schedule: vercel.json → daily 04:00 UTC
// Manuell triggerbar: curl -H "Authorization: Bearer $CRON_SECRET" https://www.zoe-star.de/api/cron/content-cleanup

import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { ownContentFile } from "@/lib/services/content-file";
import { checkCronAuth } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FINISHED = ["done", "reviewed", "failed"];
const EXPIRY_DAYS = 5;
const BUCKET = "creator-content";

export async function GET(request: NextRequest) {
  const denied = checkCronAuth(request);
  if (denied) return denied;

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  const cutoff = new Date(Date.now() - EXPIRY_DAYS * 24 * 3600 * 1000).toISOString();

  // Reviews finden, deren created_at aelter als 5 Tage ist UND noch ein Storage-Path hat
  const { data: rows, error: fetchErr } = await supabase
    .from("content_reviews")
    .select("id, profile_id, kind, status, video_storage_path, created_at")
    .in("status", FINISHED)
    .lt("created_at", cutoff)
    .not("video_storage_path", "is", null)
    .order("created_at").order("id").limit(500);

  if (fetchErr) {
    // CDX-1: Auch der Early-Fail-Pfad MUSS data_source_health-Row schreiben,
    // sonst silent fail bei DB-Fehlern im Vor-Cleanup.
    await supabase
      .from("data_source_health")
      .insert({
        source: "claude_worker",
        kind: "content_cleanup",
        ok: false,
        count_items: 0,
        error_message: `fetch candidates failed: ${fetchErr.message}`,
        payload: { cutoff, stage: "fetch_candidates" },
      })
      .then(() => undefined, () => undefined);
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }

  const candidates = (rows ?? []).filter((r) => r.video_storage_path);

  // Parallel mit Concurrency-Cap. Storage-API kann pro Call latent sein.
  // Batches von 8 gleichzeitigen Deletes haelt die Function unter Timeout.
  const CONCURRENCY = 8;

  async function processOne(row: (typeof candidates)[number]) {
    const path = row.video_storage_path;
    const skip = (error: string) => ({ id: row.id, ok: false, error });
    if (!FINISHED.includes(row.status) || !ownContentFile(row.profile_id, row.kind, path)) {
      return skip("Dateizuordnung nicht bestätigt");
    }
    // Eine erneut eingereichte Datei kann noch für einen anderen Auftrag nötig sein.
    // Unmittelbar vor dem Entfernen auch zwischenzeitliche Statuswechsel prüfen.
    const { data: refs, error, count } = await supabase.from("content_reviews")
      .select("id, profile_id, kind, status, created_at", { count: "exact" })
      .eq("video_storage_path", path);
    if (error || count !== refs?.length || !refs?.some(r => r.id === row.id && r.status === row.status) ||
        refs.some(r => r.profile_id !== row.profile_id || r.kind !== row.kind ||
          !FINISHED.includes(r.status) || !(Date.parse(r.created_at) < Date.parse(cutoff)))) {
      return skip("Datei weiterhin benötigt oder Zuordnung geändert");
    }
    // Erst die Referenz an den geprüften Status gebunden entfernen, dann die Datei.
    // Erneutes Einreihen verlangt einen vorhandenen Pfad und scheitert danach sauber,
    // statt einen Auftrag mit bereits gelöschtem Original zu starten.
    const { data: saved, error: upErr } = await supabase
      .from("content_reviews")
      .update({ video_storage_path: null })
      .eq("id", row.id)
      .eq("profile_id", row.profile_id)
      .eq("status", row.status)
      .eq("video_storage_path", path)
      .select("id").maybeSingle();
    if (upErr || saved?.id !== row.id) {
      return skip("Entfernen der Referenz nicht bestätigt");
    }
    // Die Referenz wird bewusst nicht wiederhergestellt: Eine Wiederherstellung
    // könnte parallel eine bereits als frei gezählte Datei erneut einreihbar machen.
    // Die Zeile ist abgeschlossen und abgelaufen; die Datei bleibt dann nur liegen.
    const { count: left, error: leftErr } = await supabase.from("content_reviews")
      .select("id", { count: "exact", head: true })
      .eq("video_storage_path", path);
    if (leftErr || left !== 0) return skip("Datei weiterhin benötigt oder Zuordnung geändert");
    const { error: rmErr } = await supabase.storage.from(BUCKET).remove([path]);
    if (rmErr && !rmErr.message.toLowerCase().includes("not found")) {
      return skip("Datei konnte nicht entfernt werden");
    }
    return { id: row.id, ok: true };
  }

  // 100ms Backoff zwischen Batches verhindert Storage-Rate-Limits bei
  // grossen Cleanup-Runs.
  const BATCH_DELAY_MS = 100;

  const results: Array<{ id: string; ok: boolean; error?: string }> = [];
  for (let i = 0; i < candidates.length; i += CONCURRENCY) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, BATCH_DELAY_MS));
    }
    const batch = candidates.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(batch.map(processOne));
    for (let j = 0; j < settled.length; j++) {
      const s = settled[j];
      if (s.status === "fulfilled") {
        results.push(s.value);
      } else {
        const r = batch[j];
        results.push({
          id: r.id,
          ok: false,
          error: "Bereinigung fehlgeschlagen",
        });
      }
    }
  }

  const cleaned = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;

  // Audit-Log — source ist auf ('apify_tiktok','backstage_sync','claude_worker')
  // eingeschraenkt (Check-Constraint), deshalb "claude_worker" mit kind als
  // Sub-Tag.
  //
  // CDX-1: error_message MUSS gesetzt sein wenn ok=false (CHECK-Constraint
  // aus Migration 0054). Bei partial failure listen wir die ersten Fehler
  // explizit, damit das Dashboard nicht "FAIL ohne Grund" zeigt.
  const errorDetails = results
    .filter((r) => !r.ok && r.error)
    .slice(0, 10)
    .map((r) => `${r.id}: ${r.error}`);
  const isOk = failed === 0;
  const errorSummary = isOk
    ? null
    : `partial cleanup failure: ${failed}/${candidates.length} items failed${
        errorDetails.length > 0
          ? ` · first errors: ${errorDetails.slice(0, 3).join(" | ")}`
          : ""
      }`;
  await supabase
    .from("data_source_health")
    .insert({
      source: "claude_worker",
      kind: "content_cleanup",
      ok: isOk,
      count_items: cleaned,
      error_message: errorSummary,
      payload: {
        cutoff,
        cleaned,
        failed,
        total_candidates: candidates.length,
        sample_errors: errorDetails,
      },
    })
    .then(() => undefined, () => undefined);

  return NextResponse.json({
    success: isOk,
    cutoff,
    cleaned,
    failed,
    total_candidates: candidates.length,
    details: results,
  });
}
