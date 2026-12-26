import { eventFilter, type EventParams } from "./filter";
import { eventAudience } from "./audience";
import Link from "next/link";
import { requireManagerOrAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { EventForm } from "./EventForm";
import { EVENTSTATUS, KATEGORIE, QUELLE, bezeichnung } from "../../events/labels";

export const dynamic = "force-dynamic";

export default async function AdminEventsPage({ searchParams }: { searchParams: Promise<EventParams> }) {
  const { supabase, profile } = await requireManagerOrAdmin();

  const { open, page, search, zoe } = eventFilter(await searchParams);
  const now = new Date();
  const listUrl = zoe ? "/portal/admin/events?ansicht=zoe" : "/portal/admin/events";
  const size = 80;
  const start = (page - 1) * size;
  const href = (n: number) => "/portal/admin/events" + search(n);
  const query = supabase.from("events")
    .select("id, title, category, source, start_at, end_at, status, max_participants", { count: "exact" });
  const filtered = open ? query.eq("status", "open").gte("start_at", now.toISOString()) : query;
  const [result, audience] = await Promise.all([
    filtered.order("start_at", { ascending: open }).order("id", { ascending: true })
      .range(start, start + size - 1),
    eventAudience(supabase),
  ]);
  const { data: events, count, error } = result;
  const pastEnd = page > 1 && result.status === 416 && error?.code === "PGRST103";
  const failed = !!error || !events || count == null ||
    events.length !== Math.max(0, Math.min(size, count - start));

  return (
    <>
      <PortalNav userId={profile.id}
        displayName={profile.display_name} email={profile.email}
        avatarUrl={profile.avatar_url}
        isAdmin={profile.role === "admin"}
        isManager={profile.role === "manager"} />
      <main className="container-luxe py-16">
        <p className="eyebrow mb-3">Admin · Events</p>
        <h1 className="heading-display text-4xl md:text-5xl mb-12">
          Event <span className="text-champagne">Management.</span>
        </h1>

        {audience ? <EventForm {...audience} /> : (
          <p role="status">Die Zielgruppen konnten nicht vollständig geladen werden. Bitte erneut laden.</p>
        )}

        <nav aria-label="Eventfilter" className="mt-16 mb-6 flex items-baseline gap-5 flex-wrap">
          <Link href={listUrl} aria-current={!open ? "page" : undefined} className="tap-link aria-[current=page]:underline">Alle Events</Link>
          <Link href={listUrl + (zoe ? "&" : "?") + "status=offen"} aria-current={open ? "page" : undefined} className="tap-link aria-[current=page]:underline">Offene Events ab jetzt</Link>
          {!failed && <span>{count} insgesamt</span>}
        </nav>
        {pastEnd || (!failed && !events.length) ? (
          <p role="status">Keine Events auf dieser Seite.{" "}
            {page > 1 && <Link href={href(1)}>Zur ersten Seite</Link>}
          </p>
        ) : failed ? <p role="status">Die Events konnten nicht vollständig geladen werden.</p> : null}
        <div className="space-y-2">
          {!failed && events.map((e) => {
            // Der Zeitablauf betrifft nur die Karten aus dem ZOE-Menü.
            // Ohne Endzeit lässt sich aus einem vergangenen Beginn kein Ende ableiten.
            const end = e.end_at ? Date.parse(e.end_at) : NaN;
            const elapsed = zoe && end < now.getTime();
            const timing = elapsed ? "Abgelaufen" :
              zoe && !Number.isFinite(end) && Date.parse(e.start_at) < now.getTime() ? "Beginn liegt zurück" : null;
            return <Link
              key={e.id}
              href={`/portal/admin/events/${e.id}${search(page)}`}
              className="block border border-champagne/15 hover:border-champagne/50 hover:bg-champagne/5 p-5 transition-colors group"
            >
              <div className="flex items-baseline justify-between gap-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-3 mb-1 flex-wrap">
                    <span className="eyebrow">{zoe && "Kategorie "}{bezeichnung(KATEGORIE, e.category)}</span>
                    <span className="text-cream/60 text-xs uppercase tracking-[0.2em]">
                      {bezeichnung(QUELLE, e.source ?? "agency")}
                    </span>
                    <span className={`text-xs uppercase tracking-[0.2em] px-1.5 py-0.5 ${
                      timing ? "border border-cream/30 text-cream/80" :
                      e.status === "open" ? "bg-champagne text-ink" :
                      e.status === "draft" ? "border border-yellow-400/40 text-yellow-300" :
                      e.status === "archived" ? "border border-cream/20 text-cream/55" :
                      "border border-champagne/40 text-champagne"
                    }`}>{timing ?? bezeichnung(EVENTSTATUS, e.status)}</span>
                  </div>
                  <h3 className="font-display italic text-lg text-cream group-hover:text-champagne transition-colors">{e.title}</h3>
                  <p className={zoe ? "text-cream/80 text-sm mt-1" : "text-cream/50 text-xs mt-1"}>
                    {zoe && "Beginn "}
                    {new Date(e.start_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" })}
                    {zoe && !Number.isFinite(end) ? " · Ende unbekannt" : e.end_at && (
                      <>{zoe ? " · Ende " : " — "}{new Date(e.end_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" })}</>
                    )}
                    {timing && <> · Gespeicherter Status „{bezeichnung(EVENTSTATUS, e.status)}“</>}
                    {e.max_participants && ` · max. ${e.max_participants} Plätze`}
                  </p>
                </div>
                <span className="text-champagne/60 group-hover:text-champagne shrink-0">→</span>
              </div>
            </Link>;
          })}
        </div>
        <nav aria-label="Eventseiten" className="mt-6 flex flex-wrap justify-between gap-5">
          {page > 1 && <Link className="tap-link" href={href(page - 1)}>Zurück</Link>}
          <span>Seite {page}</span>
          {!failed && start + size < count && <Link className="tap-link" href={href(page + 1)}>Weiter</Link>}
        </nav>
      </main>
    </>
  );
}
