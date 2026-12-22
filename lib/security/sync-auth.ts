// Sync-Auth-Helper fuer externe Push-Endpoints (Backstage-Metrics-Sync etc.).
// Pattern analog zu lib/security/cron-auth.ts: fail-CLOSED ohne Env-Var.
//
// Verwendung im Endpoint:
//   const authResp = checkSyncAuth(request);
//   if (authResp) return authResp;
//
// Workstation/Push-Client schickt:
//   Authorization: Bearer <BACKSTAGE_SYNC_BEARER>
//
// Bearer-Vergleich nutzt timingSafeEqual aus crypto, um Timing-Side-Channels
// beim Secret-Compare auszuschliessen (Codex-P3-Hint).

import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

export function checkSyncAuth(request: NextRequest): NextResponse | null {
  return checkBearerSecret(request, process.env.BACKSTAGE_SYNC_BEARER, "BACKSTAGE_SYNC_BEARER");
}

// LIVE-Raster (POST /api/sync/live-rooms): eigener Schluessel LIVE_SYNC_BEARER,
// solange keiner gesetzt ist, gilt BACKSTAGE_SYNC_BEARER (Entscheidung offen).
// Ist LIVE_SYNC_BEARER gesetzt, wird der Backstage-Schluessel NICHT angenommen.
export function checkLiveSyncAuth(request: NextRequest): NextResponse | null {
  const own = process.env.LIVE_SYNC_BEARER;
  if (own) return checkBearerSecret(request, own, "LIVE_SYNC_BEARER");
  return checkBearerSecret(request, process.env.BACKSTAGE_SYNC_BEARER, "BACKSTAGE_SYNC_BEARER");
}

// Push-Wochenempfänger (POST /api/sync/push-roster): eigener Schlüssel PUSH_SYNC_BEARER, kein Rückfall
// auf andere Schlüssel (Empfängerliste ist personenbezogen). Ohne Schlüssel: 503 (fail-closed).
export function checkPushSyncAuth(request: NextRequest): NextResponse | null {
  return checkBearerSecret(request, process.env.PUSH_SYNC_BEARER, "PUSH_SYNC_BEARER");
}

// Akademie-Datenstand (POST /api/sync/akademie, 0074 Entwurf): eigener Schlüssel AKADEMIE_SYNC_BEARER,
// kein Rückfall (enthält Creator-Handles und Schulungsverlauf). Ohne Schlüssel: 503 (fail-closed).
export function checkAkademieSyncAuth(request: NextRequest): NextResponse | null {
  return checkBearerSecret(request, process.env.AKADEMIE_SYNC_BEARER, "AKADEMIE_SYNC_BEARER");
}

// Akademie-Sendeaufträge (POST /api/sync/akademie-versand, 0082): eigener Schlüssel AKADEMIE_VERSAND_BEARER,
// kein Rückfall auf AKADEMIE_SYNC_BEARER (wer Aufträge abholt, steuert den Fold). Ohne Schlüssel: 503.
export function checkAkademieVersandAuth(request: NextRequest): NextResponse | null {
  return checkBearerSecret(request, process.env.AKADEMIE_VERSAND_BEARER, "AKADEMIE_VERSAND_BEARER");
}

function checkBearerSecret(
  request: NextRequest,
  secret: string | undefined,
  name: string,
): NextResponse | null {
  const header = request.headers.get("authorization");

  if (!secret) {
    return NextResponse.json(
      { error: `${name} not configured on server.` },
      { status: 503 },
    );
  }
  if (!header || !header.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const provided = header.slice(7);
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
