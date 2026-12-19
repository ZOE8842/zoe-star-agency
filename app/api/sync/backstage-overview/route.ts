// POST /api/sync/backstage-overview
// Push-Senke fuer die Backstage-Uebersicht je Region (DE/FR): Tageskarte,
// Jetzt-LIVE-Liste und Monatschart. Ziel: backstage_overview_snapshots (0067).
// Auth: Authorization: Bearer <BACKSTAGE_SYNC_BEARER> (fail-closed, 503 wenn unset).
// Body: { snapshots: OverviewPushItem[] } (max 50 pro Batch, max 2 MB).
// Idempotent: gleicher Messstand (region + scraped_at) wird nicht doppelt gespeichert.
// Ergebnis: OverviewSyncResult mit Zaehlern + Fehlern.

import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { checkSyncAuth } from "@/lib/security/sync-auth";
import { isValidTimeZone } from "@/lib/backstage/overview-parse";
import {
  syncBackstageOverview,
  type OverviewPushItem,
} from "@/lib/sync/backstage-overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ITEMS_PER_BATCH = 50;
const MAX_BODY_BYTES = 2_000_000; // 2 MB
const MAX_LIVE_ROWS = 500;

// Quelle liefert Kennzahlen als Text ("643,03K", "11,25 %"). Nur Text oder
// null (= fehlt) zulassen: eine Zahl wie 11.25 waere mehrdeutig und wuerde
// vom Parser ohnehin als "nicht lesbar" verworfen.
const Cell = z.union([z.string().max(64), z.null()]).optional();
// LIVE-Liste: Text wie "3,671" oder eine ganze Zahl.
const LiveCell = z.union([z.string().max(64), z.number().int().nonnegative(), z.null()]).optional();

const MetricSchema = z
  .object({
    current: Cell,
    yesterday: Cell,
    ratio: Cell,
    layout: z.string().max(32).nullable().optional(),
  })
  .passthrough();

const OverviewSchema = z
  .object({
    scraped_at: z.string().min(10).max(40),
    day_anchor: z
      .object({
        logical_today_start: z.string().max(40).nullable().optional(),
        logical_yesterday_start: z.string().max(40).nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    url: z.string().max(500).nullable().optional(),
    // Unbekannte Kennzahl-Schluessel aelterer Abrufe kommen als null an.
    metrics: z.record(z.string().max(64), z.union([MetricSchema, z.null()])).nullable().optional(),
    live_count: z.number().int().nonnegative().nullable().optional(),
    live_total: z.number().int().nonnegative().nullable().optional(),
    live_now: z
      .array(
        z
          .object({
            username: z.string().min(1).max(100),
            diamonds: LiveCell,
          })
          .passthrough(),
      )
      .max(MAX_LIVE_ROWS)
      .nullable()
      .optional(),
  })
  .passthrough();

const ItemSchema = z.object({
  region: z.enum(["DE", "FR"]),
  source_tz: z.string().min(1).max(64).refine(isValidTimeZone, "source_tz must be an IANA time zone"),
  source_file: z.string().max(200).nullable().optional(),
  // UTC-Messzeit mit Offset, vom Push-Skript ermittelt (Zeitumstellung).
  scraped_at_utc: z
    .string()
    .max(40)
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/, "scraped_at_utc must be ISO with offset")
    .nullable()
    .optional(),
  overview: OverviewSchema,
  monthly_chart: z.record(z.string(), z.unknown()).nullable().optional(),
});

const BodySchema = z.object({
  snapshots: z.array(ItemSchema).min(1).max(MAX_ITEMS_PER_BATCH),
});

export async function POST(request: NextRequest) {
  const authResp = checkSyncAuth(request);
  if (authResp) return authResp;

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: `body too large (max ${MAX_BODY_BYTES} bytes)` },
      { status: 413 },
    );
  }

  // Text zuerst lesen: so greift das Limit auch ohne content-length-Header.
  let text: string;
  try {
    text = await request.text();
  } catch {
    return NextResponse.json({ error: "unreadable body" }, { status: 400 });
  }
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: `body too large (max ${MAX_BODY_BYTES} bytes)` },
      { status: 413 },
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid body schema", issues: parsed.error.issues.slice(0, 20) },
      { status: 400 },
    );
  }

  try {
    const result = await syncBackstageOverview(parsed.data.snapshots as OverviewPushItem[]);
    return NextResponse.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown error";
    Sentry.captureException(e);
    console.error("[sync/backstage-overview] crash:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
