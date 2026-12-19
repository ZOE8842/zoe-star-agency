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

import Link from "next/link";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import {
  METRIC_KEYS,
  computeDelta,
  describeRatio,
  formatDecimal,
  formatDiamonds,
  formatInt,
  formatLocal,
  formatPp,
  formatSignedInt,
  freshness,
  liveHeadline,
  parseCardNumber,
  parseCount,
  parseLiveDiamonds,
  parsePercent,
  percentagePointDiff,
  pickPreviousHour,
  topLive,
  type LiveEntry,
  type LiveStatus,
  type MetricKey,
  type ParsedValue,
  type Region,
  type SnapshotLite,
} from "@/lib/backstage/overview-parse";
import { RegionMemory } from "./RegionMemory";

export const dynamic = "force-dynamic";

const TABLE = "backstage_overview_snapshots";
const DISPLAY_TZ = "Europe/Berlin"; // Anzeige in Nesips Ortszeit
const REGIONS: Region[] = ["DE", "FR"];
const REGION_LABEL: Record<Region, string> = { DE: "Deutschland", FR: "Frankreich" };
const ROWS_PER_REGION = 4; // aktueller Stand + Vergleichsstaende der letzten Stunden

const METRIC_LABEL: Record<MetricKey, string> = {
  diamonds: "Tagesdiamanten",
  active_creators: "Aktive Creator",
  valid_active_creators: "Gültig aktive Creator",
  new_creators: "Neue Creator",
  go_live_rate: "Go-LIVE-Quote",
  valid_go_live_rate: "Gültige Go-LIVE-Quote",
};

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

type Row = Record<string, unknown> & {
  region: Region;
  scraped_at: string;
  imported_at: string;
  source_tz: string;
  logical_today_start: string | null;
  metrics_status: "ok" | "partial" | "missing";
  parse_issues: unknown;
  live_count: number | null;
  live_total: number | null;
  live_status: LiveStatus;
  live_list_complete: boolean | null;
  live_now: unknown;
};

type LoadState =
  | { kind: "not_connected" }
  | { kind: "failed"; message: string }
  | { kind: "empty" }
  | { kind: "ok"; rows: Row[] };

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

// Gespeicherte Rohtexte mit demselben Parser wie beim Import lesen,
// damit Status (fehlend / nicht lesbar / gerundet) erhalten bleibt.
function metricValues(row: Row, key: MetricKey) {
  const parse = key === "diamonds" ? parseCardNumber : key.endsWith("_rate") ? parsePercent : parseCount;
  return {
    current: parse(row[`${key}_current_raw`]),
    yesterday: parse(row[`${key}_yesterday_raw`]),
    ratio: parsePercent(row[`${key}_ratio_raw`]),
  };
}

function lite(row: Row): SnapshotLite {
  return {
    scraped_at: row.scraped_at,
    logical_today_start: row.logical_today_start,
    diamonds: metricValues(row, "diamonds").current,
    go_live_rate: metricValues(row, "go_live_rate").current,
    valid_go_live_rate: metricValues(row, "valid_go_live_rate").current,
  };
}

function liveEntries(v: unknown): LiveEntry[] {
  if (!Array.isArray(v)) return [];
  return v.filter(
    (e): e is LiveEntry => typeof e === "object" && e !== null && typeof (e as LiveEntry).username === "string",
  );
}

function formatValue(key: MetricKey, p: ParsedValue): string {
  if (p.status === "missing") return "fehlt";
  if (p.status === "unparsed") return "nicht lesbar";
  if (p.status === "no_comparison" || p.value === null) return "–";
  if (key === "diamonds") return formatDiamonds(p);
  if (key.endsWith("_rate")) return `${formatDecimal(p.value)} %`;
  return formatInt(p.value);
}

function isRegion(v: unknown): v is Region {
  return v === "DE" || v === "FR";
}

export default async function AdminHeutePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();

  const sp = await searchParams;
  const qRegion = typeof sp.region === "string" ? sp.region.toUpperCase() : null;
  const cookieRegion = (await cookies()).get("zoe_admin_region")?.value;
  const region: Region = isRegion(qRegion) ? qRegion : isRegion(cookieRegion) ? cookieRegion : "DE";

  const states = Object.fromEntries(
    await Promise.all(REGIONS.map(async (r) => [r, await loadRegion(r)] as const)),
  ) as Record<Region, LoadState>;
  const state = states[region];
  const nowMs = Date.now();

  return (
    <div className="min-h-screen bg-ink text-cream">
      <RegionMemory region={region} />
      <main className="mx-auto w-full max-w-md px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-[calc(env(safe-area-inset-bottom)+5.5rem)]">
        {/* Kopfzeile */}
        <header className="flex items-center justify-between gap-3 py-2">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[0.25em] text-champagne/80">ZOE Admin</p>
            <h1 className="text-xl font-semibold leading-tight">Heute</h1>
          </div>
          <nav aria-label="Region" className="flex shrink-0 rounded-full border border-champagne/30 p-0.5">
            {REGIONS.map((r) => {
              const s = states[r];
              const age = s.kind === "ok" ? freshness(s.rows[0].scraped_at, nowMs) : null;
              const active = r === region;
              return (
                <Link
                  key={r}
                  href={`/portal/admin/heute?region=${r}`}
                  aria-current={active ? "page" : undefined}
                  title={REGION_LABEL[r]}
                  className={`flex min-h-[40px] min-w-[56px] flex-col items-center justify-center rounded-full px-3 text-sm font-semibold ${
                    active ? "bg-champagne text-ink-300" : "text-cream/70"
                  }`}
                >
                  <span>{r}</span>
                  {age?.stale ? (
                    <span className={`text-[9px] font-normal ${active ? "text-ink-300/80" : "text-amber-300"}`}>alt</span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </header>

        {state.kind === "ok" ? (
          <RegionView region={region} rows={state.rows} nowMs={nowMs} />
        ) : (
          <StatusCard region={region} state={state} />
        )}
      </main>

      {/* Untere Leiste */}
      <nav
        aria-label="Admin"
        className="fixed inset-x-0 bottom-0 border-t border-champagne/20 bg-ink-200/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto flex max-w-md justify-around text-xs">
          <span aria-current="page" className="flex min-h-[52px] flex-1 items-center justify-center font-semibold text-champagne">
            Heute
          </span>
          <a href="#live" className="flex min-h-[52px] flex-1 items-center justify-center text-cream/75">
            LIVE
          </a>
          <Link href="/portal/admin" className="flex min-h-[52px] flex-1 items-center justify-center text-cream/75">
            Mehr
          </Link>
        </div>
      </nav>
    </div>
  );
}

function StatusCard({ region, state }: { region: Region; state: Exclude<LoadState, { kind: "ok" }> }) {
  const content =
    state.kind === "not_connected"
      ? {
          title: "Noch nicht verbunden",
          text: "Die Datenquelle für die Tagesansicht ist noch nicht eingerichtet (Migration 0067 fehlt). Es werden keine Zahlen angezeigt.",
        }
      : state.kind === "empty"
        ? {
            title: `Noch keine Daten für ${region}`,
            text: "Die Verbindung steht, aber es wurde noch kein Backstage-Stand für diese Region importiert.",
          }
        : {
            title: "Abruf fehlgeschlagen",
            text: `${state.message}. Das ist kein Nullwert, die Zahlen sind gerade nicht abrufbar.`,
          };
  return (
    <section className="mt-4 rounded-2xl border border-amber-300/40 bg-amber-300/5 p-4" role="status">
      <p className="text-[11px] uppercase tracking-[0.2em] text-amber-300">{REGION_LABEL[region]}</p>
      <h2 className="mt-1 text-lg font-semibold">{content.title}</h2>
      <p className="mt-2 text-sm text-cream/75">{content.text}</p>
    </section>
  );
}

function RegionView({ region, rows, nowMs }: { region: Region; rows: Row[]; nowMs: number }) {
  const row = rows[0];
  const fresh = freshness(row.scraped_at, nowMs);
  const measured = formatLocal(row.scraped_at, DISPLAY_TZ);
  const measuredTime = formatLocal(row.scraped_at, DISPLAY_TZ, false);
  const imported = formatLocal(row.imported_at, DISPLAY_TZ);

  const metrics = Object.fromEntries(METRIC_KEYS.map((k) => [k, metricValues(row, k)])) as Record<
    MetricKey,
    ReturnType<typeof metricValues>
  >;
  const prevRow = (() => {
    const cands = rows.slice(1);
    const picked = pickPreviousHour(lite(row), cands.map(lite));
    return picked ? cands.find((c) => c.scraped_at === picked.scraped_at) ?? null : null;
  })();
  const delta = computeDelta(lite(row), prevRow ? lite(prevRow) : null);
  const prevMetrics = prevRow
    ? (Object.fromEntries(METRIC_KEYS.map((k) => [k, metricValues(prevRow, k)])) as typeof metrics)
    : null;

  const dia = metrics.diamonds;
  const ratio = describeRatio(dia.ratio, "des Vortags gesamt");
  const live = liveEntries(row.live_now);
  const top = topLive(live, 3);
  const issues = Array.isArray(row.parse_issues) ? (row.parse_issues as unknown[]).filter((i) => typeof i === "string") as string[] : [];
  const missing = row.metrics_status === "missing";

  return (
    <>
      {/* Datenstand */}
      <section className="mt-2 rounded-xl bg-ink-100/60 px-3 py-2 text-xs text-cream/75" aria-label="Datenstand">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-cream">{REGION_LABEL[region]}</span>
          <span>gemessen {measured}</span>
          <span className={fresh.stale ? "font-semibold text-amber-300" : ""}>({fresh.text})</span>
          {fresh.stale ? (
            <span className="rounded-full border border-amber-300/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
              veraltet
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 text-cream/55">
          importiert {imported} · Tag ab {formatLocal(row.logical_today_start, DISPLAY_TZ)} laut Backstage
        </p>
      </section>

      {missing ? (
        <section className="mt-3 rounded-2xl border border-amber-300/40 bg-amber-300/5 p-4" role="status">
          <h2 className="text-base font-semibold">Daten fehlen im letzten Abruf</h2>
          <p className="mt-1 text-sm text-cream/75">
            Der Abruf um {measuredTime} hat keine Kennzahlen geliefert. Das ist kein Nullwert.
          </p>
        </section>
      ) : null}

      {/* Tagesdiamanten */}
      <section className="mt-3 rounded-2xl border border-champagne/25 bg-ink-100/70 p-4" aria-label="Tagesdiamanten">
        <p className="text-xs text-cream/70">Tagesdiamanten · heute bis {measuredTime}</p>
        <p className="mt-1 font-sans text-[2.6rem] font-semibold leading-none tabular-nums text-champagne">
          {dia.current.status === "ok" && dia.current.value !== null ? (
            <>
              {dia.current.step > 1 ? <span className="mr-1 align-middle text-base font-normal text-cream/60">rund</span> : null}
              {formatInt(dia.current.value)}
            </>
          ) : (
            <span className="text-2xl text-amber-300">{formatValue("diamonds", dia.current)}</span>
          )}
        </p>
        <p className="mt-1 text-[11px] text-cream/50">
          Einheit Diamanten · Backstage-Anzeige {dia.current.raw ?? "–"}
        </p>

        <div className="mt-3 space-y-1.5 text-sm">
          <p>
            <span className="text-cream/60">Letzte Stunde: </span>
            {delta.ok && delta.diamonds !== null ? (
              <span className="font-semibold tabular-nums">
                {delta.approx ? "rund " : ""}
                {formatSignedInt(delta.diamonds)}
                <span className="font-normal text-cream/55">
                  {" "}seit {formatLocal(delta.previousAt, DISPLAY_TZ, false)} ({delta.minutes} Min.)
                </span>
              </span>
            ) : (
              <span className="text-cream/55">{delta.reason}</span>
            )}
          </p>
          <p>
            <span className="text-cream/60">Vortag gesamt: </span>
            <span className="tabular-nums">{formatValue("diamonds", dia.yesterday)}</span>
          </p>
          <p className="text-cream/80">
            {ratio.kind === "ok" ? (
              <>
                Heute bis jetzt = {ratio.text}
                <span className="block text-[11px] text-cream/50">Verhältnis zum ganzen Vortag, der heutige Tag läuft noch.</span>
              </>
            ) : (
              <span className="text-cream/55">Vergleich zum Vortag: {ratio.text}</span>
            )}
          </p>
        </div>
      </section>

      {/* Creator und Quoten */}
      <section className="mt-3 grid grid-cols-2 gap-2" aria-label="Creator und Quoten">
        {(["active_creators", "valid_active_creators", "go_live_rate", "valid_go_live_rate"] as MetricKey[]).map((k) => {
          const m = metrics[k];
          const isRate = k.endsWith("_rate");
          const pp = isRate ? percentagePointDiff(m.current, m.yesterday) : null;
          return (
            <div key={k} className="rounded-xl border border-cream/10 bg-ink-100/60 p-3">
              <p className="text-[11px] leading-tight text-cream/65">{METRIC_LABEL[k]}</p>
              <p className={`mt-1 text-2xl font-semibold tabular-nums ${m.current.status === "ok" ? "" : "text-base text-amber-300"}`}>
                {formatValue(k, m.current)}
              </p>
              <p className="mt-0.5 text-[11px] text-cream/50">
                Vortag {formatValue(k, m.yesterday)}
                {pp !== null ? ` · ${formatPp(pp)}` : ""}
              </p>
            </div>
          );
        })}
      </section>

      {/* Vergleich per Tipp */}
      <details className="mt-2 rounded-xl border border-cream/10 bg-ink-100/40 px-3 py-2">
        <summary className="min-h-[40px] cursor-pointer list-none py-2 text-sm font-semibold text-champagne">
          Vergleich heute · letzte Stunde · Vortag
        </summary>
        <div className="-mx-1 overflow-x-auto pb-2">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="text-cream/55">
              <tr>
                <th className="px-1 py-1 font-normal">Kennzahl</th>
                <th className="px-1 py-1 font-normal">Heute</th>
                <th className="px-1 py-1 font-normal">
                  {prevRow ? formatLocal(prevRow.scraped_at, DISPLAY_TZ, false) : "Vor 1 Std."}
                </th>
                <th className="px-1 py-1 font-normal">Vortag gesamt</th>
              </tr>
            </thead>
            <tbody>
              {METRIC_KEYS.map((k) => (
                <tr key={k} className="border-t border-cream/10">
                  <td className="px-1 py-1.5 text-cream/75">{METRIC_LABEL[k]}</td>
                  <td className="px-1 py-1.5">{formatValue(k, metrics[k].current)}</td>
                  <td className="px-1 py-1.5 text-cream/70">
                    {prevMetrics && delta.ok ? formatValue(k, prevMetrics[k].current) : "–"}
                  </td>
                  <td className="px-1 py-1.5 text-cream/70">{formatValue(k, metrics[k].yesterday)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-cream/50">
            Quoten in Prozent, Differenzen in Prozentpunkten (Pp.). „Vortag gesamt“ ist der ganze Vortag, nicht der
            Stand zur gleichen Uhrzeit. Ein Stundenvergleich gilt nur innerhalb desselben Backstage-Tages.
          </p>
        </div>
      </details>

      {/* LIVE */}
      <section id="live" className="mt-3 scroll-mt-4 rounded-2xl border border-champagne/25 bg-ink-100/70 p-4" aria-label="LIVE">
        <h2 className="text-base font-semibold">
          {liveHeadline(row.live_status, row.live_count, row.live_total, fresh.stale, measuredTime)}
        </h2>
        {row.live_status === "unknown" ? (
          <p className="mt-1 text-sm text-cream/60">
            Der letzte Abruf hat keine verlässliche LIVE-Liste geliefert. Es wird nicht „niemand LIVE“ angenommen.
          </p>
        ) : null}
        {row.live_status === "listed" && row.live_list_complete === false ? (
          <p className="mt-1 text-[11px] text-cream/55">
            Backstage-Liste zeigt {live.length} von {row.live_count ?? "?"} Sitzungen.
          </p>
        ) : null}

        {top.length ? (
          <ol className="mt-3 space-y-1.5">
            {top.map((e, i) => (
              <LiveRow key={`${e.username}-${i}`} rank={i + 1} entry={e} />
            ))}
          </ol>
        ) : null}

        {live.length > top.length ? (
          <details className="mt-2">
            <summary className="min-h-[40px] cursor-pointer list-none py-2 text-sm font-semibold text-champagne">
              Alle erfassten Sitzungen ({live.length})
            </summary>
            <ol className="space-y-1.5">
              {topLive(live, live.length).map((e, i) => (
                <LiveRow key={`${e.username}-all-${i}`} rank={i + 1} entry={e} />
              ))}
            </ol>
          </details>
        ) : null}

        {row.live_status === "listed" ? (
          <p className="mt-3 text-[11px] text-cream/50">
            Diamanten laut Jetzt-LIVE-Liste um {measuredTime}. Dauer, Zuschauer und Start sind in dieser Quelle nicht
            verfügbar.
          </p>
        ) : null}
      </section>

      {/* Herkunft und Pruefhinweise */}
      <section className="mt-3 space-y-1 px-1 text-[11px] text-cream/45" aria-label="Herkunft">
        <p>
          Herkunft: TikTok LIVE Backstage, Übersicht {region}, stündlicher lokaler Abruf. Zeiten in {DISPLAY_TZ}
          {row.source_tz !== DISPLAY_TZ ? ` (Quelle ${row.source_tz})` : ""}.
        </p>
        {issues.length ? (
          <details>
            <summary className="cursor-pointer list-none py-1 text-amber-300/80">Prüfhinweise ({issues.length})</summary>
            <ul className="list-disc pl-4">
              {issues.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    </>
  );
}

function LiveRow({ rank, entry }: { rank: number; entry: LiveEntry }) {
  const handle = entry.username.replace(/^@/, "");
  return (
    <li className="flex items-center gap-3 rounded-lg bg-ink-200/60 px-3 py-2">
      <span className="w-5 shrink-0 text-center text-sm font-semibold text-champagne tabular-nums">{rank}</span>
      <a
        href={`https://www.tiktok.com/@${encodeURIComponent(handle)}/live`}
        target="_blank"
        rel="noopener noreferrer"
        className="min-w-0 flex-1 truncate text-sm"
      >
        @{handle}
      </a>
      <span className="shrink-0 text-sm font-semibold tabular-nums">
        {entry.diamonds !== null ? (
          <>
            {parseLiveDiamonds(entry.diamonds_raw).step > 1 ? (
              <span className="mr-1 text-[10px] font-normal text-cream/55">rund</span>
            ) : null}
            {formatInt(entry.diamonds)}
          </>
        ) : (
          <span className="text-amber-300">nicht lesbar</span>
        )}
      </span>
    </li>
  );
}
