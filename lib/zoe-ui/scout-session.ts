// Server-only. Opaque comparison value, never an authorization token.
import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

export function scoutSession(market: string, id: string, room: string, start: number, invitation?: string): string {
  return createHash("sha256").update(JSON.stringify([market, id, room, start, invitation ?? null])).digest("hex");
}

// Server-only, short-lived, bound to user, market, version and room.
// No browser timestamp is trusted, no bearer is transmitted.
// Scout 1.9 (Entscheidung Oberchat 20.12.): NUR der eigene Schluessel
// ZOE_SCOUT_INTENT_KEY (>= 32 Byte), kein Rueckgriff auf LIVE_SYNC_BEARER.
// Fehlt er, gibt es keinen Auftrag und damit keine Reservierung (fail-closed).
function sign(scope: readonly string[], after: number): string | null {
  const seed = process.env.ZOE_SCOUT_INTENT_KEY;
  if (!seed || Buffer.byteLength(seed) < 32) return null;
  const key = hkdfSync("sha256", seed, "zoe-scout-v1", "reservation-intent-only", 32);
  return createHmac("sha256", Buffer.from(key)).update(JSON.stringify([scope, after])).digest("hex");
}

export function issueTake(scope: readonly string[], after: number): string | null {
  const sig = sign(scope, after);
  return sig ? after + "." + sig : null;
}

export function readTake(scope: readonly string[], ticket: string, now: number): number | null {
  if (!/^[0-9]{13}\.[a-f0-9]{64}$/.test(ticket)) return null;
  const [stamp, tag] = ticket.split(".");
  const after = Number(stamp);
  if (after > now + 1000 || now - after > 60000) return null;
  const sig = sign(scope, after);
  return sig && timingSafeEqual(Buffer.from(tag, "hex"), Buffer.from(sig, "hex")) ? after : null;
}
