import Link from "next/link";
import type { ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

export type ServiceProps = { searchParams: Promise<{ seite?: string | string[]; filter?: string | string[] }> };

const size = 50;
type PageResult<T> = {
  error: { code?: string } | null; status: number; count: number | null; data: T[] | null;
};

export async function servicePage<T extends { id: string; profile_id: string }>(
  db: SupabaseClient, table: string, area: string, open: string[], params: Awaited<ServiceProps["searchParams"]>,
  read: (first: number, last: number, statuses: string[] | null) => PromiseLike<PageResult<T>>,
) {
  const page = typeof params.seite === "string" && /^[1-9]\d{0,6}$/.test(params.seite) ? Number(params.seite) : 1;
  const filtered = params.filter === "offen";
  const first = (page - 1) * size;
  const [result, other] = await Promise.all([
    read(first, first + size - 1, filtered ? open : null),
    filtered ? null : db.from(table).select("id", { count: "exact", head: true }).in("status", open),
  ]);
  const total = result.count ?? 0;
  const rows = result.data ?? [];
  const gone = page > 1 && ((result.status === 416 && result.error?.code === "PGRST103") ||
    (!result.error && result.count !== null && first >= total));
  let failed = !gone && (!!result.error || !result.data || result.count === null ||
    rows.length !== Math.min(size, total - first) || new Set(rows.map(r => r.id)).size !== rows.length);
  const ids = [...new Set(rows.map(r => r.profile_id))];
  const profiles = !failed && !gone && ids.length
    ? await db.from("profiles").select("id, display_name, tiktok_username").in("id", ids)
    : { data: [], error: null };
  const labels = new Map((profiles.data ?? []).map(p => [p.id, p]));
  if (profiles.error || ids.some(id => !labels.has(id))) failed = true;
  const openCount = filtered ? total : other?.error ? null : other?.count ?? null;
  const meta = { area, failed, gone, total, page, filtered, openCount };
  return { rows: failed || gone ? [] : rows, labels, meta };
}

export function ServicePage({ meta, children }: {
  meta: Awaited<ReturnType<typeof servicePage>>["meta"]; children: ReactNode;
}) {
  const { area, failed, gone, total, page, filtered, openCount } = meta;
  const path = "/portal/admin/services/" + area;
  const href = (n: number) => path + "?seite=" + n + (filtered ? "&filter=offen" : "");
  const pages = Math.max(1, Math.ceil(total / size));
  const links = (
    <nav aria-label="Seitenauswahl" className="flex flex-wrap gap-5 items-center my-5 text-sm text-champagne">
      {page > 1 && <Link prefetch={false} href={href(page - 1)}>Zurück</Link>}
      <span className="text-cream/60">Seite {page} von {pages} · {total} Einträge</span>
      {page < pages && <Link prefetch={false} href={href(page + 1)}>Weiter</Link>}
    </nav>
  );
  return (
    <>
      <nav aria-label="Anfragen filtern" className="flex flex-wrap gap-5 text-sm text-champagne mb-6">
        <Link prefetch={false} href={path} aria-current={!filtered ? "page" : undefined}>Alle</Link>
        <Link prefetch={false} href={path + "?filter=offen"} aria-current={filtered ? "page" : undefined}>
          Offen {failed || gone || openCount === null ? "–" : openCount}
        </Link>
      </nav>
      {gone ? <p>Diese Seite ist nicht mehr verfügbar. <Link href={href(1)}>Zur ersten Seite</Link></p>
        : failed ? <p role="alert">Anfragen oder Profile konnten nicht vollständig geladen werden. Bitte aktualisieren.</p>
        : <>
          {links}
          {pages > 1 && <p className="text-cream/60 text-sm mb-4">Zahlen und Summen beziehen sich auf diese Seite.</p>}
          {filtered && !total ? <p>Keine offenen Anfragen.</p> : children}
          {pages > 1 && links}
        </>}
    </>
  );
}
