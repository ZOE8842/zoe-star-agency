import { openMatches } from "./open";
import Link from "next/link";
import { getAuthedProfile } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { BigMatchForm } from "./BigMatchForm";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  requested: "Angefragt",
  in_review: "In Pruefung",
  partner_found: "Partner gefunden",
  scheduled: "Geplant",
  done: "Abgeschlossen",
  rejected: "Abgelehnt",
};

const STATUS_TONE: Record<string, string> = {
  requested: "border border-champagne/40 text-champagne",
  in_review: "border border-champagne/60 text-champagne",
  partner_found: "bg-champagne/20 text-champagne border border-champagne/40",
  scheduled: "bg-champagne text-ink",
  done: "border border-cream/20 text-cream/60",
  rejected: "border border-red-400/40 text-red-300/85",
};

export default async function BigMatchPage({ searchParams }: { searchParams: Promise<{ seite?: string | string[] }> }) {
  const { supabase, profile } = await getAuthedProfile();

  const { seite } = await searchParams;
  const page = typeof seite === "string" && /^[1-9]\d{0,6}$/.test(seite) ? Number(seite) : 1;
  const first = (page - 1) * 20;
  const [open, history] = await Promise.all([
    openMatches(supabase, profile.id),
    supabase
    .from("match_requests")
    .select(
      "id, status, desired_date, desired_time, own_level, match_type, desired_opponent_level, goal, language, country, message, scheduled_for, created_at, updated_at", { count: "exact" },
    )
    .eq("profile_id", profile.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false }).range(first, first + 19),
  ]);
  const total = history.count ?? 0;
  const gone = page > 1 && ((history.status === 416 && history.error?.code === "PGRST103") ||
    (!history.error && history.count !== null && first >= total));
  const failed = !!history.error || history.count === null || history.data?.length !== Math.min(20, total - first);
  const list = failed || gone ? [] : history.data ?? [];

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

      <div className="atelier-atmosphere" />
      <div className="atelier-grain" />

      <main className="container-luxe relative z-10 py-12 md:py-16 max-w-2xl">
        <div className="mb-10">
          <Link
            href="/portal/services"
            className="text-cream/45 hover:text-champagne text-[11px] uppercase tracking-[0.25em] inline-flex items-center"
          >
            ← Services
          </Link>
        </div>

        <p className="eyebrow mb-3">Big Match</p>
        <h1 className="font-display italic text-cream text-4xl md:text-5xl leading-[1.05] tracking-[-0.02em] mb-4">
          ZOE organisiert starke <span className="text-champagne">Matches.</span>
        </h1>
        <p className="text-cream/60 text-base md:text-lg leading-relaxed mb-10 max-w-xl">
          Wir suchen Matches, die zu deinem LIVE wirklich passen. Du
          gibst uns Datum, dein Level und dein Ziel — wir kuemmern uns
          um den Gegner.
        </p>

        {open === null ? <p role="alert">Offene Anfragen konnten nicht geprüft werden. Bitte aktualisieren.</p>
          : <BigMatchForm blocked={open >= 2} />}
        {gone ? <Link href="/portal/services/big-match">Zur ersten Seite</Link>
          : failed && <p role="alert">Verlauf nicht vollständig verfügbar.</p>}

        {list.length > 0 && (
          <section className="mt-12">
            <p className="eyebrow mb-4">Deine Anfragen</p>
            <ul className="space-y-3">
              {list.map((r) => (
                <li key={r.id} className="border border-champagne/15 p-4 md:p-5">
                  <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
                    <p className="font-display italic text-cream text-lg">
                      {r.match_type} · {r.own_level}
                    </p>
                    <span className={`shrink-0 px-2.5 py-0.5 text-[10px] uppercase tracking-[0.25em] ${STATUS_TONE[r.status] ?? ""}`}>
                      {STATUS_LABEL[r.status] ?? r.status}
                    </span>
                  </div>
                  <p className="text-cream/55 text-[11px] uppercase tracking-[0.22em] mb-2">
                    {r.desired_date ? new Date(r.desired_date).toLocaleDateString("de-DE", { timeZone: "UTC" }) : "Datum offen"}
                    {r.desired_time && <> · {r.desired_time}</>}
                    {r.goal && <> · Ziel: {r.goal}</>}
                    {r.desired_opponent_level && <> · Gegner: {r.desired_opponent_level}</>}
                  </p>
                  {r.scheduled_for && r.status === "scheduled" && (
                    <p className="text-champagne text-sm mb-2">
                      Geplant für {new Date(r.scheduled_for).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "long", timeZone: "Europe/Berlin" })} (Berlin)
                    </p>
                  )}
                  {r.message && (
                    <p className="text-cream/55 text-sm italic mb-2">„{r.message}"</p>
                  )}
                  <p className="text-cream/35 text-[10px] uppercase tracking-[0.25em]">
                    Eingereicht {new Date(r.created_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}
                  </p>
                </li>
              ))}
            </ul>
            <nav className="flex gap-5 mt-5 text-champagne text-sm" aria-label="Anfragen">
              {page > 1 && <Link href={`/portal/services/big-match?seite=${page - 1}`}>Zurück</Link>}
              {first + 20 < total && <Link href={`/portal/services/big-match?seite=${page + 1}`}>Weiter</Link>}
            </nav>
          </section>
        )}

        <p className="text-cream/35 text-xs mt-12 leading-relaxed">
          Big Match ist agencygefuehrt. Keine offene Liste, keine
          automatische Zuweisung — ZOE entscheidet welcher Gegner zu
          deinem Profil und deinen Zielen passt.
        </p>
      </main>
    </>
  );
}
