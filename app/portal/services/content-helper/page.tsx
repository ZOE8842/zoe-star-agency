import { openReviews } from "./open";
import Link from "next/link";
import { getAuthedProfile } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  submitted: "Eingereicht",
  queued: "Wartet",
  processing: "Wird analysiert",
  done: "Fertig",
  failed: "Fehler",
  reviewed: "Geprueft",
  in_review: "In Pruefung",
};

const STATUS_TONE: Record<string, string> = {
  submitted: "border border-champagne/40 text-champagne",
  queued: "border border-champagne/30 text-champagne/85",
  processing: "border border-champagne/60 text-champagne",
  done: "bg-champagne text-ink",
  failed: "border border-red-400/40 text-red-300/85",
  reviewed: "bg-champagne text-ink",
  in_review: "border border-champagne/40 text-champagne",
};

const KIND_LABEL: Record<string, string> = {
  video_link: "Video-Link",
  video_file: "Video-Upload",
  image: "Bild",
  profile: "Profil",
};

export default async function ContentHelperHub({ searchParams }: { searchParams: Promise<{ seite?: string | string[] }> }) {
  const { supabase, profile } = await getAuthedProfile();

  const { seite } = await searchParams;
  const page = typeof seite === "string" && /^[1-9]\d{0,6}$/.test(seite) ? Number(seite) : 1;
  const first = (page - 1) * 40;
  const [history, openJobs] = await Promise.all([
    supabase.from("content_reviews")
      .select("id, kind, source_url, status, manual_note, created_at, reviewed_at", { count: "exact" })
      .eq("profile_id", profile.id)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(first, first + 39),
    openReviews(supabase, profile.id),
  ]);
  const total = history.count ?? 0;
  const gone = page > 1 && ((history.status === 416 && history.error?.code === "PGRST103") ||
    (!history.error && history.count !== null && first >= total));
  const failed = !!history.error || history.count === null || history.data?.length !== Math.min(40, total - first);
  const rows = failed || gone ? [] : history.data ?? [];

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

      <main className="container-luxe relative z-10 py-12 md:py-16 max-w-3xl">
        <div className="mb-10">
          <Link
            href="/portal/services"
            className="text-cream/45 hover:text-champagne text-[11px] uppercase tracking-[0.25em] inline-flex items-center"
          >
            ← Creator Services
          </Link>
        </div>

        <p className="eyebrow mb-3">Content Helfer</p>
        <h1 className="font-display italic text-cream text-4xl md:text-5xl leading-[1.05] tracking-[-0.02em] mb-4">
          Feedback auf <span className="text-champagne">deinen Content.</span>
        </h1>
        <p className="text-cream/60 text-base md:text-lg leading-relaxed mb-10 max-w-xl">
          Video, Bild oder Link einreichen. Hook, Schnitt, Licht, Ton — konkrete Schritte zurueck.
        </p>

        <div className="flex items-center justify-between gap-3 mb-8 flex-wrap">
          <p className="text-cream/45 text-xs">
            {failed || gone ? "Verlauf nicht verfügbar" : `${total} Anfragen insgesamt`}
            {openJobs === null ? " · Anzahl offener Anfragen nicht verfügbar" : openJobs > 0 && (
              <span className="text-champagne"> · {openJobs} offen</span>
            )}
          </p>
          {openJobs !== null && openJobs < 5 && <Link
            href="/portal/services/content-helper/new"
            className="btn-cta btn-shimmer"
          >
            Neue Anfrage
            <span className="btn-cta-arrow" aria-hidden>→</span>
          </Link>}
        </div>

        {gone ? <Link href="/portal/services/content-helper">Zur ersten Seite</Link>
          : failed && <p role="alert">Anfragen konnten nicht vollständig geladen werden.</p>}
        {!failed && !gone && rows.length === 0 && (
          <div className="border border-champagne/15 p-8 md:p-10 text-center">
            <p className="font-display italic text-cream/45 text-xl mb-2">
              Noch nichts eingereicht.
            </p>
            <p className="text-cream/35 text-sm">
              Erste Anfrage erscheint hier mit Status und Ergebnis.
            </p>
          </div>
        )}

        <ul className="space-y-3">
          {rows.map((j) => (
            <li key={j.id}>
              <Link
                href={`/portal/services/content-helper/${j.id}${page > 1 ? `?seite=${page}` : ""}`}
                className="border border-champagne/15 hover:border-champagne/40 hover:bg-champagne/5 p-4 md:p-5 transition-colors block"
              >
                <div className="flex items-baseline justify-between gap-3 mb-2 flex-wrap">
                  <p className="font-display italic text-cream text-lg md:text-xl">
                    {KIND_LABEL[j.kind] ?? j.kind}
                  </p>
                  <span className={`shrink-0 px-2.5 py-0.5 text-[10px] uppercase tracking-[0.25em] ${STATUS_TONE[j.status] ?? ""}`}>
                    {STATUS_LABEL[j.status] ?? j.status}
                  </span>
                </div>
                {j.source_url && (
                  <p className="text-cream/55 text-xs truncate mb-1">{j.source_url}</p>
                )}
                {j.manual_note && (
                  <p className="text-cream/55 text-sm italic truncate">„{j.manual_note}"</p>
                )}
                <p className="text-cream/35 text-[10px] uppercase tracking-[0.25em] mt-2">
                  {new Date(j.created_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}
                </p>
              </Link>
            </li>
          ))}
        </ul>
        {!failed && !gone && total > 40 && (
          <nav aria-label="Anfragen" className="flex gap-5 mt-5 text-champagne text-sm">
            {page > 1 && <Link href={`/portal/services/content-helper?seite=${page - 1}`}>Zurück</Link>}
            {first + 40 < total && <Link href={`/portal/services/content-helper?seite=${page + 1}`}>Weiter</Link>}
          </nav>
        )}

        <p className="text-cream/35 text-xs mt-12 leading-relaxed">
          Max 5 offene Anfragen parallel. Sobald eine zurueck ist, geht eine neue.
        </p>
      </main>
    </>
  );
}
