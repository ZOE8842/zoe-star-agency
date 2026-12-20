// Update 2 · Aktualisierung auf Knopfdruck (Migration 0076 live_refresh_requests).
//
// Haupt-PC-Seite (nur Server, Bearer LIVE_SYNC_BEARER, Service-Rolle):
//   pendingRefresh()  -> offene Auftraege, hoechstens einer je Markt und Bereich
//   ackRefresh()      -> Quittung laeuft / erledigt / abgelehnt
// Auftraege aelter als 10 Minuten gelten als verfallen und werden nicht mehr ausgeliefert.
// Die Admin-Seite (Anlegen, Status) laeuft ueber die RPCs mit der Admin-Sitzung,
// siehe app/api/live/refresh/route.ts.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const REFRESH_EXPIRE_MS = 10 * 60_000;
export const REFRESH_MARKETS = ["DE", "FR"] as const;
export const REFRESH_BEREICHE = ["jetzt_live", "events"] as const;
export const ACK_STATUS = ["laeuft", "erledigt", "abgelehnt"] as const;
export type RefreshMarket = (typeof REFRESH_MARKETS)[number];
export type RefreshBereich = (typeof REFRESH_BEREICHE)[number];
export type AckStatus = (typeof ACK_STATUS)[number];

export class RefreshMissing extends Error {}

function srClient(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

// Tabelle/Funktion fehlt (0076 noch nicht eingespielt)
export function isMissing(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "42883" || err.code === "PGRST202" || err.code === "PGRST205" ||
    /does not exist|could not find/i.test(err.message ?? "");
}

export type Pending = { id: string; market: RefreshMarket; bereich: RefreshBereich; requested_at: string };

export async function pendingRefresh(now: number, bereich?: RefreshBereich): Promise<Pending[]> {
  const sb = srClient();
  const cutoff = new Date(now - REFRESH_EXPIRE_MS).toISOString();
  // Verfallene offene Auftraege kennzeichnen (sonst blockieren sie den Partial-Index nicht dauerhaft,
  // weil das Anlegen sie ebenfalls verfallen laesst; hier nur fuer saubere Anzeige)
  const exp = await sb
    .from("live_refresh_requests")
    .update({ status: "verfallen", finished_at: new Date(now).toISOString() })
    .in("status", ["offen", "laeuft"])
    .lt("requested_at", cutoff);
  if (exp.error) {
    if (isMissing(exp.error)) throw new RefreshMissing();
    throw new Error("expire failed");
  }
  let q = sb
    .from("live_refresh_requests")
    .select("id,market,bereich,requested_at")
    .eq("status", "offen")
    .gte("requested_at", cutoff)
    .order("requested_at", { ascending: true })
    .limit(10);
  if (bereich) q = q.eq("bereich", bereich);
  const { data, error } = await q;
  if (error) {
    if (isMissing(error)) throw new RefreshMissing();
    throw new Error("read failed");
  }
  // hoechstens einer je Markt und Bereich (der Index sichert das bereits ab)
  const seen = new Set<string>();
  return ((data ?? []) as Pending[]).filter((r) => {
    const k = `${r.market}:${r.bereich}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export type Ack = {
  id: string;
  status: AckStatus;
  reason?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
};

// Erlaubte Uebergaenge: offen -> laeuft/erledigt/abgelehnt, laeuft -> erledigt/abgelehnt.
// Abgeschlossene oder verfallene Auftraege bleiben unveraendert (Antwort ok:false, reason "abgeschlossen").
export async function ackRefresh(ack: Ack, now: number): Promise<{ ok: boolean; reason?: string }> {
  const sb = srClient();
  const from = ack.status === "laeuft" ? ["offen"] : ["offen", "laeuft"];
  const patch: Record<string, string | null> = { status: ack.status };
  if (ack.reason !== undefined) patch.reason = ack.reason ?? null;
  if (ack.status === "laeuft") patch.started_at = ack.started_at ?? new Date(now).toISOString();
  else {
    if (ack.started_at) patch.started_at = ack.started_at;
    // Codex-P2: "erledigt" braucht die belegte Messzeit (Pflichtfeld laut Route), keine
    // Eingangszeit als Datenstand. Bei "abgelehnt" ist finished_at nur der Abschlusszeitpunkt.
    patch.finished_at = ack.finished_at ?? new Date(now).toISOString();
  }
  const { data, error } = await sb
    .from("live_refresh_requests")
    .update(patch)
    .eq("id", ack.id)
    .in("status", from)
    // Codex-P2: abgelaufene Auftraege (aelter als 10 Min.) nehmen keine Quittung mehr an
    .gte("requested_at", new Date(now - REFRESH_EXPIRE_MS).toISOString())
    .select("id");
  if (error) {
    if (isMissing(error)) throw new RefreshMissing();
    throw new Error("ack failed");
  }
  return data && data.length ? { ok: true } : { ok: false, reason: "abgeschlossen_oder_unbekannt" };
}
