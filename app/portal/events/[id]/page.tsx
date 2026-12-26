import { matchesAudience } from "@/lib/event-audience";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuthedProfile } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { SignupButtons } from "./SignupButtons";
import { EventCoverLightbox } from "@/components/events/EventCoverLightbox";
import { createClient as createSrClient } from "@supabase/supabase-js";
import { EVENTSTATUS as STATUS_LABEL, KATEGORIE, TEILNAHME, bezeichnung } from "../labels";

export const dynamic = "force-dynamic";

// A14: Ob das Event voll ist, vor dem Klick zeigen, ohne die Teilnehmerzahl offenzulegen. Die Zählung läuft
// serverseitig (wie in signupForEvent); an die Seite geht nur Ja/Nein. Bei Fehlern: unbekannt (null).
async function eventVoll(eventId: string, max: number): Promise<boolean | null> {
  try {
    const sr = createSrClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } });
    const r = await sr.from("event_signups").select("id", { count: "exact", head: true })
      .eq("event_id", eventId).in("status", ["signed", "confirmed"]);
    return r.error || r.count == null ? null : r.count >= max;
  } catch {
    return null;
  }
}

interface Props {
  params: Promise<{ id: string }>;
}

export default async function EventDetailPage({ params }: Props) {
  const { id } = await params;
  const { supabase, profile } = await getAuthedProfile();
  const isAdmin = profile.role === "admin";

  const { data: event } = await supabase
    .from("events")
    .select(
      "id, title, description, category, source, start_at, end_at, status, max_participants, cover_image_url, prize_description, registration_url, rules, winners, created_at, requires_registration, target_categories, target_languages, visibility_mode, chat_conversation_id",
    )
    .eq("id", id)
    .maybeSingle();
  if (!event) notFound();

  // Gleiche Zielgruppenlogik wie in der Liste. Entwürfe bleiben Admins vorbehalten.
  if (!isAdmin && profile.role !== "manager") {
    if (!matchesAudience(event, profile)) notFound();
    if (event.visibility_mode === "selected") {
      const { data: allowed } = await supabase
        .from("event_allowed_profiles")
        .select("event_id")
        .eq("event_id", id)
        .eq("profile_id", profile.id)
        .maybeSingle();
      if (!allowed) notFound();
    }
  }

  // Drafts nur fuer Admins sichtbar
  if (event.status === "draft" && !isAdmin) notFound();

  const now = new Date();
  const isPast = event.status === "archived" || (!!event.end_at && new Date(event.end_at) < now);
  const isTikTok = event.source === "tiktok";

  // Signup-Status fuer aktuellen User
  const { data: mySignup, error: signupError } = await supabase
    .from("event_signups")
    .select("status, signed_at")
    .eq("event_id", id)
    .eq("creator_id", profile.id)
    .maybeSingle();

  // Nur Admins sehen laut Profilrichtlinien die vollständige Anmeldezahl.
  const totals = isAdmin && event.max_participants ? await supabase
    .from("event_signups")
    .select("id", { count: "exact", head: true })
    .eq("event_id", id)
    .in("status", ["signed", "confirmed"]) : null;
  const signupCount = totals && !totals.error ? totals.count : null;
  const signedUp = mySignup?.status === "signed" || mySignup?.status === "confirmed";

  // Wie im Gruppenchat brauchen auch Manager einen Mitgliedseintrag.
  let chatVisibleHref: string | null = null;
  let membershipUnavailable = false;
  if (event.chat_conversation_id) {
    if (isAdmin) {
      chatVisibleHref = `/portal/inbox/group/${event.chat_conversation_id}`;
    } else {
      const { data: cm, error } = await supabase
        .from("conversation_members")
        .select("id")
        .eq("conversation_id", event.chat_conversation_id)
        .eq("profile_id", profile.id)
        .maybeSingle();
      membershipUnavailable = !!error;
      if (!error && cm) chatVisibleHref = `/portal/inbox/group/${event.chat_conversation_id}`;
    }
  }

  // Defensive: nur exakt false bedeutet "keine Anmeldung". Null, undefined,
  // true, oder string-Varianten → default true.
  const rrRaw = event.requires_registration;
  const requiresRegistration = !(rrRaw === false || rrRaw === "false");
  const canSignup = requiresRegistration && event.status === "open" && !isPast && !isTikTok;
  // Admins kennen die Zahl; für alle anderen nur Ja/Nein und nur, wenn eine Anmeldung überhaupt in Frage kommt.
  const voll = !event.max_participants ? false
    : isAdmin ? (signupCount == null ? null : signupCount >= event.max_participants)
    : canSignup && !mySignup && !signupError ? await eventVoll(event.id, event.max_participants) : null;
  const signupsFull = voll === true;
  const signupDisabledReason = isTikTok
    ? "TikTok-Events: Teilnahme direkt auf TikTok."
    : isPast
    ? "Event ist beendet."
    : event.status !== "open"
    ? "Event ist nicht offen."
    : signupsFull
    ? "Event ist voll."
    : undefined;

  const winners = Array.isArray(event.winners) ? event.winners as Array<{ display_name?: string; rank?: number; note?: string }> : [];

  return (
    <>
      <PortalNav
        userId={profile.id}
        displayName={profile.display_name}
        tiktokUsername={profile.tiktok_username}
        avatarUrl={profile.avatar_url}
        isAdmin={isAdmin}
        isManager={profile.role === "manager"}
      />

      <main className="container-luxe py-12 md:py-16 max-w-3xl">
        <div className="mb-8 flex items-baseline justify-between gap-3 flex-wrap">
          <Link
            href="/portal/events"
            className="tap-link text-cream/60 hover:text-champagne text-xs uppercase tracking-[0.2em] inline-flex items-center"
          >
            ← Events
          </Link>
          {isAdmin && (
            <Link
              href={`/portal/admin/events/${event.id}`}
              className="tap-link text-cream/60 hover:text-champagne text-xs uppercase tracking-[0.2em]"
            >
              Admin · Bearbeiten →
            </Link>
          )}
        </div>

        {event.cover_image_url && (
          <EventCoverLightbox src={event.cover_image_url} alt={event.title ?? ""} />
        )}

        <div className="flex items-baseline justify-between gap-3 mb-3 flex-wrap">
          <p className="eyebrow">
            {isTikTok ? "TikTok-Event" : "Agentur-Event"}
            {event.category && <> · {bezeichnung(KATEGORIE, event.category)}</>}
          </p>
          <span className={`px-2.5 py-0.5 text-xs uppercase tracking-[0.2em] ${
            event.status === "open" ? "bg-champagne text-ink"
            : event.status === "archived" ? "border border-cream/20 text-cream/55"
            : event.status === "draft" ? "border border-yellow-400/40 text-yellow-300"
            : "border border-champagne/40 text-champagne"
          }`}>
            {STATUS_LABEL[event.status] ?? event.status}
          </span>
        </div>

        <h1 className="font-display italic text-cream text-3xl md:text-5xl leading-[1.05] tracking-[-0.02em] mb-6">
          {event.title}
        </h1>

        <p className="text-cream/55 text-sm uppercase tracking-[0.2em] mb-8">
          {new Date(event.start_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" })}
          {event.end_at && (
            <> — {new Date(event.end_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" })}</>
          )}
        </p>

        {event.description && (
          <p className="text-cream/75 text-base md:text-lg leading-relaxed mb-8 whitespace-pre-wrap">
            {event.description}
          </p>
        )}

        {event.prize_description && (
          <section className="border-l-2 border-champagne/40 pl-4 mb-8">
            <p className="eyebrow mb-2">Gewinn</p>
            <p className="text-cream/85 text-base leading-relaxed whitespace-pre-wrap">
              {event.prize_description}
            </p>
          </section>
        )}

        {event.rules && (
          <section className="border border-champagne/15 p-5 md:p-6 mb-8">
            <p className="eyebrow mb-3">Regeln</p>
            <p className="text-cream/75 text-sm md:text-base leading-relaxed whitespace-pre-wrap">
              {event.rules}
            </p>
          </section>
        )}

        {(event.status === "closed" || event.status === "archived") && (
          <div className="border border-cream/20 px-5 py-4 mb-8 flex items-center justify-between gap-3 flex-wrap">
            <p className="text-cream/75 text-sm">
              {event.status === "closed"
                ? "Anmeldung geschlossen."
                : "Event ist beendet."}
            </p>
            <span className="text-cream/60 text-xs uppercase tracking-[0.2em]">
              {STATUS_LABEL[event.status]}
            </span>
          </div>
        )}

        {membershipUnavailable && <p role="status">Die Chat-Mitgliedschaft konnte nicht geprüft werden. Bitte neu laden.</p>}
        {chatVisibleHref && (
          <div className="border border-champagne/30 px-5 py-4 mb-8 flex items-center justify-between gap-3 flex-wrap">
            <p className="text-cream/85 text-sm">
              Event-Chat verfügbar: Austausch mit dem Team und anderen Teilnehmern.
            </p>
            <Link
              href={chatVisibleHref}
              className="btn-cta btn-shimmer"
            >
              Chat öffnen
              <span className="btn-cta-arrow" aria-hidden>→</span>
            </Link>
          </div>
        )}

        {/* Signup-Block — nur wenn Anmeldung erforderlich + Event nicht closed/archived */}
        {requiresRegistration ? (
          <section className="border-t border-champagne/15 pt-8 mb-8">
            <div className="flex items-baseline justify-between gap-3 mb-4 flex-wrap">
              <p className="eyebrow">Teilnahme</p>
              {event.max_participants && (
                <p className="text-cream/60 text-xs uppercase tracking-[0.2em]">
                  {isAdmin ? `${signupCount ?? "–"} / ` : "Max. "}{event.max_participants} Plätze
                  {!isAdmin && voll === true && " · voll"}
                </p>
              )}
            </div>

            {isTikTok ? (
              event.registration_url && !isPast ? (
                <div className="space-y-2">
                  <a
                    href={event.registration_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-cta btn-shimmer"
                  >
                    Bei TikTok anmelden
                    <span className="btn-cta-arrow" aria-hidden>↗</span>
                  </a>
                  <p className="text-cream/60 text-sm">
                    Die Anmeldung läuft direkt über TikTok. Eine Anmeldung im Portal ist nicht nötig.
                  </p>
                </div>
              ) : (
                <p className="text-cream/45 text-sm">
                  {isPast ? "Event ist beendet." : "Kein TikTok-Anmelde-Link gesetzt."}
                </p>
              )
            ) : signupError ? (
              <p role="status">Der Anmeldestand konnte nicht geladen werden. Bitte erneut versuchen.</p>
            ) : mySignup && !signedUp ? (
              // A14: gleiche Bezeichnung wie in der Liste, keine erneute Anmeldung anbieten
              <p role="status">
                {mySignup.status === "rejected" ? "Anmeldung abgelehnt."
                  : mySignup.status === "no_show" ? "Als nicht erschienen vermerkt."
                  : `Keine aktive Anmeldung (${bezeichnung(TEILNAHME, mySignup.status)}).`}
              </p>
            ) : (
              <SignupButtons
                eventId={event.id}
                signedUp={signedUp}
                confirmed={mySignup?.status === "confirmed"}
                disabled={!canSignup || signupsFull}
                disabledReason={signupDisabledReason}
              />
            )}
          </section>
        ) : (
          <section className="border-t border-champagne/15 pt-8 mb-8">
            <p className="eyebrow mb-3">Hinweis</p>
            <p className="text-cream/70 text-sm md:text-base leading-relaxed">
              Keine Anmeldung erforderlich. Dieses Event ist eine Information oder Ankündigung.
            </p>
          </section>
        )}

        {winners.length > 0 && (
          <section className="border-t border-champagne/15 pt-8 mb-8">
            <p className="eyebrow mb-3">Gewinner</p>
            <ul className="space-y-1">
              {winners.slice(0, 20).map((w, i) => (
                <li key={i} className="text-cream/85 text-sm md:text-base">
                  {w.rank && <span className="text-champagne mr-2">#{w.rank}</span>}
                  {w.display_name || "—"}
                  {w.note && <span className="text-cream/45 text-xs ml-2">{w.note}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}
