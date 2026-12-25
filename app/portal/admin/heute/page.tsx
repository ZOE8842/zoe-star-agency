// Admin · "Heute" (iPhone-first) fuer DE und FR.
// Liest die stuendlichen Backstage-Staende aus backstage_overview_snapshots
// (Migration 0067, gefuellt ueber POST /api/sync/backstage-overview).
//
// Regeln (00-ERST-LESEN §1, 03-iPhone-Dashboard):
//   * je Wert Region, Bezugszeitraum, Einheit, Herkunft, gemessen um, importiert um
//   * fehlend / veraltet / fehlgeschlagen / echte Null getrennt anzeigen
//   * ratio = Verhaeltnis zum Vortag, Quoten-Differenzen in Prozentpunkten
//   * "Niemand LIVE" nur bei bestaetigter leerer Liste, alter Stand -> "Zuletzt LIVE um"
//   * keine Werte fest eingebaut
//
// Zugriff: requireAdmin() (inkl. Portalpause), danach Lesen per Service-Role
// wie in den uebrigen Admin-Seiten. Fehlt die Tabelle noch, zeigt die Seite
// "Noch nicht verbunden" statt abzustuerzen.

import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { METRIC_KEYS, type Region } from "@/lib/backstage/overview-parse";
import { RegionMemory } from "./RegionMemory";
import { HeuteView, REGIONS, type LoadState, type Row } from "./HeuteView";
import { OffeneAufgaben } from "./OffeneAufgaben";
import { hasLiveAccess } from "@/lib/live/access-once";
import { loadAufgaben } from "@/lib/heute/load-aufgaben";

export const dynamic = "force-dynamic";

const TABLE = "backstage_overview_snapshots";
const ROWS_PER_REGION = 4; // aktueller Stand + Vergleichsstaende der letzten Stunden

function sr() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

const COLUMNS = [
  "id", "region", "scraped_at", "imported_at", "source_tz", "logical_today_start",
  "source_url", "metrics_status", "parse_issues",
  "live_count", "live_total", "live_status", "live_list_complete", "live_now",
  ...METRIC_KEYS.flatMap((k) => [`${k}_current_raw`, `${k}_yesterday_raw`, `${k}_ratio_raw`]),
].join(",");

function isMissingTable(err: { code?: string; message?: string }): boolean {
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    /does not exist|could not find the table/i.test(err.message ?? "")
  );
}

async function loadRegion(region: Region): Promise<LoadState> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { kind: "failed", message: "Server-Konfiguration fehlt" };
  }
  try {
    const { data, error } = await sr()
      .from(TABLE)
      .select(COLUMNS)
      .eq("region", region)
      .order("scraped_at", { ascending: false })
      .limit(ROWS_PER_REGION);
    if (error) {
      if (isMissingTable(error)) return { kind: "not_connected" };
      return { kind: "failed", message: "Datenbankabfrage fehlgeschlagen" };
    }
    const rows = (data ?? []) as unknown as Row[];
    return rows.length ? { kind: "ok", rows } : { kind: "empty" };
  } catch {
    return { kind: "failed", message: "Datenbank nicht erreichbar" };
  }
}

function isRegion(v: unknown): v is Region {
  return v === "DE" || v === "FR";
}

export default async function AdminHeutePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase } = await requireAdmin();

  const sp = await searchParams;
  const qRegion = typeof sp.region === "string" ? sp.region.toUpperCase() : null;
  const saved = (await cookies()).getAll("zoe_admin_region");
  const region = sp.region === undefined && saved.length === 1 ? saved[0].value : qRegion;
  // Ein Anzeige-Standard ist keine Marktwahl. Erst nach der Wahl Aufgaben laden und Region merken.
  if (!isRegion(region)) {
    return (
      <main className="mx-auto max-w-md px-4 py-10 text-cream">
        <h1 className="text-xl font-semibold">Heute · Markt wählen</h1>
        <p className="my-4 text-sm">Für welchen Markt möchtest du die Übersicht und die Aufgaben sehen?</p>
        <nav aria-label="Region" className="flex flex-wrap gap-3">
          {REGIONS.map(r => (
            <a key={r} href={`/portal/admin/heute?region=${r}`}
              className="rounded-full border border-champagne/40 px-4 py-3 text-champagne">
              {r === "DE" ? "Deutschland" : "Frankreich"}
            </a>
          ))}
        </nav>
      </main>
    );
  }

  const states = Object.fromEntries(
    await Promise.all(REGIONS.map(async (r) => [r, await loadRegion(r)] as const)),
  ) as Record<Region, LoadState>;
  const nowMs = Date.now();
  // Offene Aufgaben (1.6): nur für freigegebene Admins, gelesen über die Sitzung (RLS)
  const cards = (await hasLiveAccess(supabase)) ? await loadAufgaben(supabase, region, new Date(nowMs)) : null;

  return (
    <>
      <RegionMemory region={region} />
      <HeuteView region={region} states={states} nowMs={nowMs} extra={cards ? <OffeneAufgaben cards={cards} /> : null} />
    </>
  );
}
