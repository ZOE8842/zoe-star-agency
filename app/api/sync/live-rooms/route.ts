// POST /api/sync/live-rooms
// Push-Senke fuer den LIVE-Raster-Dienst auf dem Haupt-PC (live_raster_sync.py).
// Auth: Authorization: Bearer <LIVE_SYNC_BEARER>, solange nicht gesetzt
//       <BACKSTAGE_SYNC_BEARER> (fail-closed, 503 wenn beides fehlt).
// Body: { rooms?, metrics?, events?, checks?, health? } (zod, max 1 MB).
//       Unbekannte Felder werden verworfen (z. B. Stream-URLs aus Raumdaten).
// Idempotent: gleiche Lieferung zweimal aendert nichts (Migration 0068).
// Antwort: geschriebene Zeilen, Alarme, offene Pruef-Anforderungen.

import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { checkLiveSyncAuth } from "@/lib/security/sync-auth";
import { LiveMigrationMissing, syncLiveRooms } from "@/lib/sync/live-rooms";
import { normalizeLiveHandle } from "@/lib/live/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;
const MAX_FUTURE_MS = 2 * 60_000; // Uhrabweichung des Haupt-PCs

const market = z.enum(["DE", "FR"]);
const roomId = z.string().regex(/^[0-9]{1,32}$/);
const handle = z
  .string()
  .max(80)
  .transform((s) => normalizeLiveHandle(s))
  .pipe(z.string().regex(/^[a-z0-9._]{1,64}$/));
const creatorId = z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/);
const time = z
  .string()
  .max(40)
  .refine((s) => /^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s)), "ISO time required")
  .refine((s) => Date.parse(s) <= Date.now() + MAX_FUTURE_MS, "time in the future");
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const optCount = count.nullable().optional();
const source = z.enum(["scout_feed", "room_ws", "backstage", "test"]);

const RoomSchema = z.object({
  market,
  room_id: roomId,
  handle,
  creator_id: creatorId.nullable().optional(),
  started_at: time.nullable().optional(),
  status: z.enum(["live", "ended", "unknown", "error"]),
  status_at: time,
  in_master: z.boolean().optional(),
  viewers_now: optCount,
  viewers_total: optCount,
  likes_total: optCount,
  diamonds_session: optCount,
  gifters_count: optCount,
  followers_new: optCount,
  comments_count: optCount,
  follower_count: optCount,
  guest_count: optCount,
  observed_since: time.nullable().optional(),
  measured_at: time.nullable().optional(),
  source,
  labels: z.array(z.string().regex(/^[\p{L}\p{N} *._-]{1,40}$/u)).max(10).optional(),
}).transform((r) =>
  // V1-0630 (Codex-P2): Vorcheck-Kennzeichen (zoe_*) nur aus scout_feed-Meldungen annehmen. live_rooms.labels
  // wird je Meldung GANZ ersetzt (0068), source aber nach measured_at; so belegt ein zoe_*-Label in der
  // Datenbank immer eine scout_feed-Meldung, ohne eigene Label-Herkunftsspalte (keine Migration).
  r.source === "scout_feed" || !r.labels ? r : { ...r, labels: r.labels.filter((l) => !l.startsWith("zoe_")) });

const MetricSchema = z.object({
  market,
  room_id: roomId,
  measured_at: time,
  source,
  viewers_now: optCount,
  viewers_total: optCount,
  likes_total: optCount,
  diamonds_session: optCount,
  gifters_count: optCount,
  followers_new: optCount,
});

const EventSchema = z.object({
  market,
  room_id: roomId,
  event_id: z.string().regex(/^[A-Za-z0-9:_.-]{3,200}$/),
  kind: z.enum(["gift", "visit", "agency_hint"]),
  occurred_at: time,
  recipient_role: z.enum(["host", "guest", "unknown"]).default("unknown"),
  gift_name: z.string().regex(/^[\p{L}\p{N} '._-]{1,64}$/u).nullable().optional(),
  gift_count: z.number().int().positive().max(1_000_000).nullable().optional(),
  diamonds: z.number().int().nonnegative().max(100_000_000).nullable().optional(),
  final: z.boolean(),
  realtime: z.boolean(),
  // gehashte oder intern markierte Supporter-ID, nie ein Klarname
  supporter_ref: z.string().regex(/^[a-z0-9:_-]{4,80}$/).nullable().optional(),
  supporter_marked: z.boolean().default(false),
});

const CheckSchema = z.object({
  market,
  handle,
  creator_id: creatorId.nullable().optional(),
  room_id: roomId.nullable().optional(),
  result: z.enum(["eligible", "not_eligible", "unknown", "error"]),
  checked_at: time,
  source: z.string().regex(/^[a-z0-9_]{2,40}$/),
  // Hotfix 7.1.10 (Pruefer B): tolerant auf 200 Zeichen (Code Points) kuerzen statt den ganzen Body abzulehnen
  reason: z.string().max(4000).transform((s) => [...s].slice(0, 200).join("")).nullable().optional(),
});

const HealthSchema = z.object({
  service: z.string().regex(/^[a-z0-9_]{2,40}$/),
  market: z.enum(["DE", "FR", "ALL"]),
  state: z.enum(["ok", "degraded", "blocked", "error", "unknown"]),
  last_success_at: time.nullable().optional(),
  last_error_at: time.nullable().optional(),
  last_error_kind: z.string().regex(/^[a-z0-9_]{1,40}$/).nullable().optional(),
  rooms_seen: optCount,
  coverage_note: z.string().max(300).nullable().optional(),
  reported_at: time,
});

// Eigenes Team laut Backstage-Uebersicht (overview_latest.json, live_now).
// Handles werden serverseitig normalisiert, ungueltige Eintraege verworfen.
const TeamSchema = z.object({
  market,
  scraped_at: time,
  live_count: optCount,
  live_total: optCount,
  live_now: z
    // Meine Creator 1.4: room_id optional, nur als Ziffern-Text (nie Number, Praezision)
    .array(z.object({
      handle: z.string().max(80),
      diamonds: optCount,
      room_id: z.string().regex(/^[1-9][0-9]{0,19}$/).optional(),
      // Optionale Sitzungswerte. Ein defektes Feld verwirft nie das ganze Team.
      started_at: z.string().max(40).datetime({ offset: true }).optional().catch(undefined),
      viewers_now: count.optional().catch(undefined),
      viewers_total: count.optional().catch(undefined),
      viewers_avg: z.number().finite().nonnegative().optional().catch(undefined),
      views_total: count.optional().catch(undefined),
      likes_total: count.optional().catch(undefined),
      // Messwert in Sekunden (Kalibrierung 02, 23.12.): 0 bis 48 Std.
      duration_seconds: z.number().int().min(0).max(172800).optional().catch(undefined),
      // Hotfix 7.1.9 (Kalibrierung 02): Backstage-Zuschauerindikatoren sind SCHAETZWERTE (Endung _es)
      viewers_total_est: z.number().finite().nonnegative().optional().catch(undefined),
      viewers_avg_est: z.number().finite().nonnegative().optional().catch(undefined),
    }))
    .max(300),
});

// 0078: belegte Profildaten aus der Masterliste (Haupt-PC), je gesichtetem Kandidaten
const isoTs = z.string().datetime({ offset: true });
const ProfileSchema = z.object({
  market: z.enum(["DE", "FR"]),
  creator_id: z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/),
  handle: z.string().regex(/^[a-z0-9._]{1,64}$/),
  follower: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  seen_count: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
  first_seen: isoTs.nullable().optional(),
  last_seen: isoTs.nullable().optional(),
  ranking_position: z.number().int().min(1).max(2_000_000_000).nullable().optional(),
  creator_type: z.enum(["Regular", "Premium"]).nullable().optional(),
  quelle: z.enum(["master_scout", "france_scout"]).optional(),
  quelle_stand: isoTs,
});

// 0079 (Update 6): exakter Tageswert je Markt aus dem Jetzt-LIVE-Leser (today_core_metrics).
// Nur ganze Zahl >= 0, Zeiten ISO-UTC; Tagesbeginn <= Quellzeit <= Messzeit + 2 Min.
const MetricsSchema = z
  .record(
    z.string().max(60),
    z.object({
      value: z.number().finite().nullable().optional(),
      same_period: z.number().finite().nullable().optional(),
      change_pct: z.number().finite().nullable().optional(),
    }),
  )
  .refine((o) => Object.keys(o).length <= 10, "max 10 metrics");

const DayValueSchema = z
  .object({
    market: z.enum(["DE", "FR"]),
    diamonds: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    source_at: time,
    scraped_at: time,
    day_start: time,
    source: z.literal("backstage_today_core_metrics").optional(),
    // 0081 Teil 3: Tageskennzahlen; Pruefung getrennt (MetricsSchema), damit ein Fehler nur den
    // Zusatz verwirft und nie den ganzen Raster-Sync (Codex-P2 Update 7)
    metrics: z.unknown().optional(),
  })
  .refine((d) => Date.parse(d.day_start) <= Date.parse(d.source_at) && Date.parse(d.source_at) <= Date.parse(d.scraped_at) + MAX_FUTURE_MS,
    "day_start <= source_at <= scraped_at + 2 min");

// 0081 (Update 7): Backstage-Extras je Markt aus dem Jetzt-LIVE-Leser. Zahlen als Zahl,
// unbekannt = null (nie 0 als Ersatz). Grenzen gegen zu grosse Lieferungen.
// Hotfix 7.0.1 (Befund 02, 22.12.): Backstage liefert IDs teils als Zahl und Zeiten teils als
// Unix-Zeit. Beides wird hier verlustfrei in Text bzw. ISO umgewandelt, statt den ganzen Block zu verwerfen.
// Zahl oder reine Zahl als Text ("424", "-3.5"); alles andere bleibt ungueltig (nie 0 als Ersatz)
const num = z
  // Codex-P2: hoechstens 15 Ziffern vor und 6 nach dem Komma, Ergebnis muss endlich sein
  .union([z.number().finite(), z.string().regex(/^-?\d{1,15}(\.\d{1,6})?$/).transform(Number).pipe(z.number().finite())])
  .nullable()
  .optional();
const txt = (max: number) => z.string().max(max).nullable().optional();
const idText = z.union([z.string().max(80), z.number().int()]).transform((v) => String(v));
// Codex-P2: Sekunden und Millisekunden ueber getrennte, ueberschneidungsfreie Bereiche erkennen
// (2020 bis 2100): Sekunden 1,577e9..4,1e9, Millisekunden 1,577e12..4,1e12. Alles andere ist ungueltig.
const EPOCH_S_MIN = 1_577_836_800, EPOCH_S_MAX = 4_102_444_800;
const isEpochS = (v: number) => v >= EPOCH_S_MIN && v <= EPOCH_S_MAX;
const isEpochMs = (v: number) => v >= EPOCH_S_MIN * 1000 && v <= EPOCH_S_MAX * 1000;
const epochToIso = (v: number) => new Date(isEpochS(v) ? v * 1000 : v).toISOString();
// Befund 02: Zeitraum-Grenzen (period_start/period_end, z. B. Monatsende) liegen korrekt in der
// Zukunft. Dafuer eine Zeit ohne Zukunftspruefung (nur ISO bzw. plausible Unix-Zeit).
const isoAny = z
  .string()
  .max(40)
  .refine((s) => /^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s)), "ISO time required");
const periodTime = z
  .union([isoAny, z.number().int().refine((v) => isEpochS(v) || isEpochMs(v), "epoch out of range").transform(epochToIso)])
  .nullable()
  .optional();
const opTime = z
  .union([time, z.number().int().refine((v) => isEpochS(v) || isEpochMs(v), "epoch out of range").transform(epochToIso)])
  .refine((s) => Date.parse(s) <= Date.now() + MAX_FUTURE_MS, "time in the future")
  .nullable()
  .optional();
const IncentiveFields = {
  total_diamonds: num, bonus_usd: num, forecast_bonus_usd: num, valid_live_rate: num,
  live_anchor_1d: num, rookie_graduations: num,
};
const ExtraSchema = z
  .object({
    market: z.enum(["DE", "FR"]),
    scraped_at: time,
    review: z.object({
      items: z.array(z.object({ item_key: z.number().int(), label: txt(200), count: num })).max(30).optional(),
      applicants: z.object({
        scraped_at: time,
        items: z.array(z.object({
          handle: z.string().max(80),
          applied_at: opTime,
          metrics: z.record(z.string().max(60), num).refine((o) => Object.keys(o).length <= 10, "max 10 metrics").optional(),
        })).max(50),
      }).optional(),
    }).optional(),
    abnormal: z.object({ relationship_expiring: num, irregular_decrease: num, audience_and_revenue: num }).optional(),
    notices: z.object({
      total: num, unread: num,
      items: z.array(z.object({ id: idText, type: z.union([txt(80), z.number().int().transform(String)]), template_id: z.union([txt(80), z.number().int().transform(String)]), text: txt(1000), link_text: txt(200), created_at: opTime })).max(30).nullable().optional(),
    }).optional(),
    announces: z.object({
      count: num,
      items: z.array(z.object({ id: idText, category: z.union([txt(80), z.number().int().transform(String)]), text: txt(1000), created_at: opTime })).max(10).nullable().optional(),
    }).optional(),
    incentive: z.object({
      period_start: periodTime, period_end: periodTime, update_time: opTime, ...IncentiveFields,
      last_month: z.object(IncentiveFields).optional(),
      stage: z.object({ current: num, list: z.array(z.object({ name: txt(100), target_usd: num })).max(5).nullable().optional() }).nullable().optional(),
    }).optional(),
  })
  
  .refine((e) => JSON.stringify(e).length <= 64_000, "backstage_extra > 64 KB");

// 0081 Teil 2: vollstaendige Lead-Liste "Zur Ueberpruefung" (Lead-Leser, Teile <= 1000)
const LeadSchema = z.object({
  handle: z.string().max(80),
  applied_at: time.nullable().optional(),
  invite_check_status: z.number().int().nullable().optional(),
  has_joined_agency: z.number().int().nullable().optional(),
  is_applied: z.number().int().nullable().optional(),
});
const LeadsSchema = z.object({
  market: z.enum(["DE", "FR"]),
  scraped_at: time,
  full: z.boolean().optional(),
  items: z.array(LeadSchema).max(1000),
});

const BodySchema = z
  .object({
    rooms: z.array(RoomSchema).max(500).default([]),
    metrics: z.array(MetricSchema).max(2000).default([]),
    // Hotfix 7.1.10 (Pruefer B P1): Ereignisse einzeln pruefen; ein ungueltiges verwirft nie Raeume/Health
    events: z.array(z.unknown()).max(2000).default([]),
    checks: z.array(CheckSchema).max(500).default([]),
    health: z.array(HealthSchema).max(20).default([]),
    team: z.array(TeamSchema).max(2).default([]),
    profiles: z.array(ProfileSchema).max(500).default([]),
    day_value: z.array(DayValueSchema).max(2).default([]),
    // ungueltige Extras verwerfen, nie den ganzen Raster-Sync (Raeume) scheitern lassen
    backstage_extra: z.array(z.unknown()).max(2).default([]),
    leads: z.array(z.unknown()).max(2).default([]),
  })
  .refine(
    (b) =>
      b.rooms.length + b.metrics.length + b.events.length + b.checks.length + b.health.length + b.team.length +
        b.profiles.length + b.day_value.length + b.backstage_extra.length + b.leads.length > 0,
    "empty payload",
  );

export async function POST(request: NextRequest) {
  const authResp = checkLiveSyncAuth(request);
  if (authResp) return authResp;

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: `body too large (max ${MAX_BODY_BYTES} bytes)` }, { status: 413 });
  }

  let raw: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: `body too large (max ${MAX_BODY_BYTES} bytes)` }, { status: 413 });
    }
    raw = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid body schema", issues: parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path, message: i.message })) },
      { status: 400 },
    );
  }

  try {
    // 0081: Extras einzeln pruefen, ungueltige still verwerfen (Raeume bleiben gueltig)
    // Hotfix 7.0.1: verworfene Extras mit Pfad und Fehlerart (ohne Inhalte) in der Antwort melden,
    // damit der Haupt-PC sieht, woran es scheitert
    const extraRejected: { market: unknown; issues: { path: string; code: string }[] }[] = [];
    const extras = parsed.data.backstage_extra.flatMap((x) => {
      const r = ExtraSchema.safeParse(x);
      if (!r.success) {
        // Codex-P2: Markt nur als DE/FR, frei gelieferte Schluessel im Pfad maskiert (nur feste Feldnamen und Indizes)
        const m = (x as { market?: unknown } | null)?.market;
        const KNOWN = /^(market|scraped_at|review|items|item_key|label|count|applicants|handle|applied_at|metrics|abnormal|relationship_expiring|irregular_decrease|audience_and_revenue|notices|total|unread|id|type|template_id|text|link_text|created_at|announces|category|incentive|period_start|period_end|update_time|total_diamonds|bonus_usd|forecast_bonus_usd|valid_live_rate|live_anchor_1d|rookie_graduations|last_month|stage|current|list|name|target_usd)$/;
        extraRejected.push({
          market: m === "DE" || m === "FR" ? m : null,
          issues: r.error.issues.slice(0, 10).map((i) => ({
            path: i.path.map((seg) => (typeof seg === "number" || KNOWN.test(String(seg)) ? String(seg) : "*")).join("."),
            code: i.code,
          })),
        });
      }
      return r.success ? [r.data] : [];
    });
    // day_value.metrics: ungueltige Kennzahlen weglassen, Diamanten bleiben gueltig
    const dayValues = parsed.data.day_value.map((d) => {
      if (d.metrics === undefined) return { ...d, metrics: undefined };
      const m = MetricsSchema.safeParse(d.metrics);
      return { ...d, metrics: m.success ? m.data : undefined };
    });
    const leadParts = parsed.data.leads.flatMap((x) => {
      const r = LeadsSchema.safeParse(x);
      return r.success ? [r.data] : [];
    });
    // Hotfix 7.1.10: ungueltige Ereignisse einzeln verwerfen und nur mit Pfad/Fehlerart melden (ohne Inhalte)
    const eventRejected: { index: number; issues: { path: string; code: string }[] }[] = [];
    const events = parsed.data.events.flatMap((x, index) => {
      const r = EventSchema.safeParse(x);
      if (r.success) return [r.data];
      if (eventRejected.length < 50) eventRejected.push({ index, issues: r.error.issues.slice(0, 5).map((i) => ({ path: i.path.join("."), code: i.code })) });
      return [];
    });
    const eventsDropped = parsed.data.events.length - events.length;
    const result = await syncLiveRooms({ ...parsed.data, events, day_value: dayValues, backstage_extra: extras, leads: leadParts });
    const body: Record<string, unknown> = { ...result };
    if (extraRejected.length) body.extra_rejected = extraRejected;
    if (eventsDropped) { body.events_rejected = eventsDropped; body.events_rejected_detail = eventRejected; }
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof LiveMigrationMissing) {
      return NextResponse.json({ error: "not_connected: migration 0068 missing" }, { status: 503 });
    }
    Sentry.captureException(e);
    console.error("[sync/live-rooms] crash:", e instanceof Error ? e.message : "unknown error");
    return NextResponse.json({ error: "sync failed" }, { status: 500 });
  }
}
