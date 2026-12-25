import { groupPage, type GroupQuery } from "./paging";
import Link from "next/link";
import { requireManagerOrAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = {
  group: "Gruppe",
  channel: "Channel",
  event: "Event",
  dm: "DM",
};

export default async function AdminGroupsPage({ searchParams }: { searchParams: Promise<GroupQuery> }) {
  const { supabase, profile } = await requireManagerOrAdmin();

  const { page, query, href } = groupPage(await searchParams);
  const size = 50;
  const start = (page - 1) * size;
  const result = await supabase
    .from("conversations")
    .select("id, type, title, created_at, last_message_at", { count: "exact" })
    .in("type", ["group", "channel", "event"])
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false }).order("id").range(start, start + size - 1);
  const { data, error, count } = result;
  const pastEnd = page > 1 && ((result.status === 416 && error?.code === "PGRST103") ||
    (!error && count != null && count <= start && data?.length === 0));
  const failed = !!error || count == null || !data ||
    data.length !== Math.max(0, Math.min(size, count - start));
  const rows = failed || pastEnd ? [] : data;

  return (
    <>
      <PortalNav
        userId={profile.id}
        displayName={profile.display_name}
        tiktokUsername={profile.tiktok_username}
        avatarUrl={profile.avatar_url}
        isAdmin={profile.role === "admin"}
        isManager={profile.role === "manager"}
      />
      <main className="container-luxe py-12 md:py-16 max-w-3xl">
        <div className="flex items-baseline justify-between gap-3 mb-8 flex-wrap">
          <div>
            <p className="eyebrow mb-3">Admin · Inbox</p>
            <h1 className="font-display italic text-cream text-4xl md:text-5xl leading-[1.05] tracking-[-0.02em]">
              Gruppen.
            </h1>
          </div>
          <Link
            href="/portal/admin/inbox/groups/new"
            className="btn-cta btn-shimmer"
          >
            Neue Gruppe
            <span className="btn-cta-arrow" aria-hidden>→</span>
          </Link>
        </div>

        <p className="text-cream/55 text-sm mb-10 max-w-xl">
          Gruppen-Threads fuer Creator-Community, Events, Big-Match und intern.
          Direct-Messages bleiben unveraendert im Postfach.
        </p>

        {pastEnd ? (
          <p role="status">Auf dieser Seite gibt es keine Gruppen mehr.</p>
        ) : failed ? (
          <p role="alert">Die Gruppen konnten nicht vollständig geladen werden. Bitte neu laden.</p>
        ) : null}
        {!failed && !pastEnd && !rows.length && (
          <div className="border border-champagne/15 p-8 text-center">
            <p className="font-display italic text-cream/45 text-xl mb-2">
              Noch keine Gruppen.
            </p>
            <p className="text-cream/35 text-sm">
              Erste Gruppe anlegen → Mitglieder waehlen → fertig.
            </p>
          </div>
        )}

        <ul className="space-y-3">
          {rows.map((c) => (
            <li key={c.id}>
              <Link
                href={`/portal/admin/inbox/groups/${c.id}${query}`}
                className="block border border-champagne/15 hover:border-champagne/50 hover:bg-champagne/5 p-4 md:p-5 transition-colors"
              >
                <div className="flex items-baseline justify-between gap-3 mb-1 flex-wrap">
                  <p className="font-display italic text-cream text-lg md:text-xl">{c.title}</p>
                  <span className="text-cream/40 text-[10px] uppercase tracking-[0.25em] shrink-0">
                    {TYPE_LABEL[c.type] ?? c.type}
                  </span>
                </div>
                <p className="text-cream/35 text-[10px] uppercase tracking-[0.22em]">
                  {c.last_message_at
                    ? `Letzte Nachricht ${new Date(c.last_message_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}`
                    : "Noch keine Nachricht"}
                </p>
              </Link>
            </li>
          ))}
        </ul>
        {(page > 1 || (!failed && count > size)) && (
          <nav aria-label="Gruppenseiten" className="flex items-center flex-wrap gap-4 mt-6 text-champagne">
            {page > 1 && (pastEnd || failed) ? <Link href={href(1)}>Zur ersten Seite</Link>
              : page > 1 && <Link href={href(page - 1)}>Zurück</Link>}
            {!failed && !pastEnd && <span>Seite {page} von {Math.ceil(count / size)}</span>}
            {!failed && start + size < count && <Link href={href(page + 1)}>Weiter</Link>}
          </nav>
        )}
      </main>
    </>
  );
}
