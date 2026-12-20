// POST /api/sync/akademie · Akademie-Datenstand vom Haupt-PC (0074 ENTWURF, Agent 07, 20.12.2026).
// Auth: Authorization: Bearer <AKADEMIE_SYNC_BEARER> (fail-closed, 503 wenn nicht gesetzt).
// Body: Datenstand aus akademie_snapshot.py (kind = "akademie_snapshot"), max. 600 KB, wird vor dem
// Speichern mit derselben Prüfung wie die Admin-Seite gelesen (parseAkademie). Gleicher Inhalt wird
// nur einmal gespeichert (SHA-256). Antwort ohne Personendaten, nur Zustand. Nichts wird protokolliert.
// Solange 0074 nicht eingespielt ist: 503 "store_missing". Kein Versand, kein Gerät.

import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkAkademieSyncAuth } from "@/lib/security/sync-auth";
import { isMissingRelation } from "@/lib/live/data";
import { parseAkademie } from "@/lib/akademie/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 600_000;

// Codex P2: kanonisches JSON (Schlüssel sortiert, ohne Leerraum) -> gleicher Inhalt = gleicher Hash
function canonical(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object") {
    return "{" + Object.keys(v as Record<string, unknown>).sort()
      .map((k) => JSON.stringify(k) + ":" + canonical((v as Record<string, unknown>)[k])).join(",") + "}";
  }
  return JSON.stringify(v);
}

export async function POST(request: NextRequest) {
  const auth = checkAkademieSyncAuth(request);
  if (auth) return auth;
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) return NextResponse.json({ ok: false, reason: "too_large" }, { status: 413 });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, reason: "bad_json" }, { status: 400 });
  }
  // gleiche Prüfung wie beim Lesen: nur ein Datenstand, den die Admin-Seite auch anzeigen würde
  const st = parseAkademie(raw);
  if (st.kind !== "ok") return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  const doc = raw as { rosterAt?: string | null; listAt: string; backstage?: { at?: string | null } };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, reason: "store_unavailable" }, { status: 503 });
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const sha = createHash("sha256").update(canonical(raw), "utf8").digest("hex");
  const { error } = await sb.from("academy_snapshots").insert({
    roster_at: doc.rosterAt ?? null, list_at: doc.listAt, backstage_at: doc.backstage?.at ?? null,
    payload: raw, payload_sha256: sha, source: "haupt-pc",
  });
  if (error) {
    if (error.code === "23505") return NextResponse.json({ ok: true, stored: false, reason: "unchanged" }, { headers: { "Cache-Control": "no-store" } });
    if (isMissingRelation(error)) return NextResponse.json({ ok: false, reason: "store_missing" }, { status: 503 });
    return NextResponse.json({ ok: false, reason: "store_failed" }, { status: 502 });
  }
  return NextResponse.json({ ok: true, stored: true }, { headers: { "Cache-Control": "no-store" } });
}
