import { eventFilter, type EventParams } from "../filter";
import { eventAudience, selectedProfiles } from "../audience";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManagerOrAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { EventForm, type EventInitial } from "../EventForm";
import { StatusActions } from "./StatusActions";
import { DeleteEventButton } from "./DeleteEventButton";
import { EventChatActions } from "./EventChatActions";
import { SignupConfirmList, type SignupRow } from "./SignupConfirmList";

// Eine zusätzliche Zeile zeigt die Folgeseite auch ohne Gesamtzahl an.
const ANMELDUNGEN_MAX = 200;
const pageLink = "inline-flex min-h-[44px] items-center px-3 border border-champagne/30 text-champagne hover:border-champagne";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<EventParams & { anmeldungen?: string | string[] }>;
}

export default async function AdminEventEditPage({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const { page, open, search } = eventFilter(query);
  const signupPage = eventFilter({ seite: query.anmeldungen }).page;
  const offset = (signupPage - 1) * ANMELDUNGEN_MAX;
  function signupHref(n: number) {
    const params = new URLSearchParams(search(page));
    if (n > 1) params.set("anmeldungen", String(n));
    return "/portal/admin/events/" + encodeURIComponent(id) + (params.size ? "?" + params : "") + "#teilnehmer";
  }
  const { supabase, profile } = await requireManagerOrAdmin();
  const isAdmin = profile.role === "admin";

  const { data: event, error: eventError } = await supabase
    .from("events")
    .select(
      "id, title, description, category, source, start_at, end_at, max_participants, status, cover_image_url, prize_description, registration_url, rules, visibility_mode, requires_registration, target_categories, target_languages, chat_conversation_id, bearbeitungsstand",
    )
    .eq("id", id)
    .maybeSingle();
  if (eventError) return (
    <main className="container-luxe py-12">
      <p role="alert">Das Event konnte nicht geladen werden. Bitte erneut versuchen.</p>
      <Link href={"/portal/admin/events" + search(page)}>Zur Eventliste</Link>
    </main>
  );
  if (!event) notFound();

  const [signups, allowedRows, audience, membership, signupList] = await Promise.all([
    supabase
      .from("event_signups")
      .select("id", { count: "exact", head: true })
      .eq("event_id", id)
      .in("status", ["signed", "confirmed"]),
    selectedProfiles(supabase, id),
    eventAudience(supabase, event),
    !isAdmin && event.chat_conversation_id ? supabase.from("conversation_members")
      .select("id").eq("conversation_id", event.chat_conversation_id)
      .eq("profile_id", profile.id).maybeSingle() : null,
    // A2: Teilnehmerliste zur Bestätigung, nur für Admins (nur Admins dürfen laut RLS den Status ändern).
    isAdmin ? supabase.from("event_signups")
      .select("id, status, signed_at, profiles(display_name, tiktok_username)", { count: "exact" })
      .eq("event_id", id).in("status", ["signed", "confirmed"])
      .order("signed_at", { ascending: true }).order("id", { ascending: true })
      .range(offset, offset + ANMELDUNGEN_MAX) : null,
  ]);
  const signupCount = signups.error ? null : signups.count;
  const signupRows: SignupRow[] | null = !signupList || signupList.error || !Array.isArray(signupList.data) ? null
    : signupList.data.slice(0, ANMELDUNGEN_MAX).map((s) => {
      const p = (Array.isArray(s.profiles) ? s.profiles[0] : s.profiles) as
        { display_name?: string | null; tiktok_username?: string | null } | null;
      return {
        id: s.id as string,
        status: s.status === "confirmed" ? "confirmed" : "signed",
        signedAt: (s.signed_at as string | null) ?? null,
        name: p?.display_name || (p?.tiktok_username ? "@" + p.tiktok_username : "Unbekanntes Profil"),
      };
    });
  const signupListTotal = signupList && !signupList.error ? signupList.count : null;
  const hasNext = (signupList?.data?.length ?? 0) > ANMELDUNGEN_MAX;
  const navigation = signupRows?.length && (signupPage > 1 || hasNext) ? (
    <div className="flex flex-wrap gap-3 items-center my-3 text-sm text-cream/85">
      <span>Seite {signupPage} · {offset + 1}–{offset + signupRows.length}
        {signupListTotal != null && ` von ${signupListTotal}`}</span>
      {signupPage > 1 && <Link className={pageLink} prefetch={false} href={signupHref(signupPage - 1)}>Zurück</Link>}
      {hasNext && <Link className={pageLink} prefetch={false} href={signupHref(signupPage + 1)}>Weiter</Link>}
    </div>
  ) : null;

  const initial: EventInitial = {
    id: event.id,
    title: event.title,
    description: event.description ?? null,
    category: event.category,
    source: event.source ?? "agency",
    start_at: event.start_at,
    end_at: event.end_at ?? null,
    max_participants: event.max_participants ?? null,
    prize_description: event.prize_description ?? null,
    registration_url: event.registration_url ?? null,
    rules: event.rules ?? null,
    cover_image_url: event.cover_image_url ?? null,
    status: event.status,
    visibility_mode: (event.visibility_mode as "all" | "selected" | null) ?? "all",
    allowed_profile_ids: (allowedRows ?? []).map(row => row.profile_id),
    // Ab 0092: Ausgangsstand des Inhalts für den Konfliktvergleich beim Speichern
    bearbeitungsstand: typeof event.bearbeitungsstand === "number" ? event.bearbeitungsstand : null,
    requires_registration: event.requires_registration ?? true,
    target_categories: event.target_categories ?? [],
    target_languages: event.target_languages ?? [],
  };

  return (
    <>
      <PortalNav userId={profile.id}
        displayName={profile.display_name} email={profile.email}
        avatarUrl={profile.avatar_url}
        isAdmin={isAdmin}
        isManager={profile.role === "manager"} />
      <main className="container-luxe py-12 md:py-16">
        <div className="mb-8 flex items-baseline justify-between gap-3 flex-wrap">
          <Link
            href={"/portal/admin/events" + search(page)}
            className="tap-link text-cream/60 hover:text-champagne text-xs uppercase tracking-[0.2em] inline-flex items-center"
          >
            ← {open ? "Offene Events ab jetzt" : "Alle Events"}
          </Link>
          <div className="flex items-baseline gap-4 flex-wrap">
            {(isAdmin || event.status !== "draft") && <Link
              href={`/portal/events/${event.id}`}
              className="tap-link text-cream/60 hover:text-champagne text-xs uppercase tracking-[0.2em]"
            >
              Vorschau →
            </Link>}
            {isAdmin && (
              <a
                href="#gefahrenzone"
                className="tap-link text-red-300/80 hover:text-red-300 text-xs uppercase tracking-[0.2em]"
              >
                Zum Löschen ↓
              </a>
            )}
          </div>
        </div>

        <p className="eyebrow mb-3">Admin · Event bearbeiten</p>
        <h1 className="heading-display text-3xl md:text-4xl mb-3">
          {event.title}
        </h1>
        <p className="text-cream/45 text-sm mb-12">
          {signupCount == null ? "Anmeldezahl nicht verfügbar"
            : isAdmin ? `${signupCount} Anmeldungen insgesamt`
            : `${signupCount} für dich sichtbare Anmeldungen · Gesamtzahl nur für Admins`}
          {event.max_participants ? ` · ${event.max_participants} Plätze` : ""}
        </p>

        <section className="border border-champagne/15 p-4 sm:p-6 md:p-7 mb-8">
          <p className="eyebrow mb-2">Status</p>
          <p className="text-cream/60 text-sm leading-relaxed mb-4 max-w-xl">
            <span className="text-cream/80">Entwurf</span> · nicht sichtbar für Creator ·
            <span className="text-cream/80"> Offen</span> · sichtbar, Anmeldung möglich ·
            <span className="text-cream/80"> Geschlossen</span> · sichtbar, keine Anmeldung mehr ·
            <span className="text-cream/80"> Beendet</span> · Archiv-Anzeige
          </p>
          <StatusActions eventId={event.id} current={event.status} title={event.title} />
        </section>

        {isAdmin && (
          <section id="teilnehmer" className="scroll-mt-24 border border-champagne/15 p-4 sm:p-6 md:p-7 mb-8" aria-labelledby="teilnehmer-titel">
            <h2 id="teilnehmer-titel" className="eyebrow mb-2">Teilnehmer</h2>
            <p className="text-cream/60 text-sm leading-relaxed mb-4 max-w-xl">
              Anmeldungen sind zunächst offen. Bestätige Teilnehmer einzeln. Die Bestätigung belegt keinen
              weiteren Platz und fügt niemanden automatisch dem Chat hinzu; bestätigte Teilnehmer ergänzt erst
              der Abgleich im Event-Chat.
            </p>
            {signupRows == null || (signupPage > 1 && signupRows.length === 0) ? (
              <>
                <p role="status">{signupRows == null ? "Die Anmeldungen konnten nicht geladen werden. Bitte neu laden."
                  : "Auf dieser Seite gibt es keine Anmeldungen mehr."}</p>
                {signupPage > 1 && <Link className={pageLink} href={signupHref(1)}>Zur ersten Seite</Link>}
              </>
            ) : (
              <>
                {navigation}
                <SignupConfirmList key={signupPage} eventId={event.id} rows={signupRows} />
                {navigation}
              </>
            )}
          </section>
        )}

        <section className="border border-champagne/15 p-4 sm:p-6 md:p-7 mb-8">
          <p className="eyebrow mb-2">Event-Chat</p>
          <p className="text-cream/60 text-sm leading-relaxed mb-4 max-w-xl">
            Admins können den Chat anlegen und fehlende Teammitglieder und bestätigte Teilnehmer manuell ergänzen.
          </p>
          {isAdmin ? (
            <EventChatActions eventId={event.id} chatConversationId={event.chat_conversation_id ?? null} />
          ) : membership?.error ? (
            <p role="status">Die Chat-Mitgliedschaft konnte nicht geprüft werden. Bitte neu laden.</p>
          ) : membership?.data && event.chat_conversation_id ? (
            <Link className="btn-cta" href={`/portal/inbox/group/${event.chat_conversation_id}`}>Chat öffnen</Link>
          ) : event.chat_conversation_id ? (
            <p>Du bist noch kein Mitglied. Ein Admin kann die Mitgliederliste abgleichen.</p>
          ) : <p>Noch kein Event-Chat vorhanden.</p>}
        </section>

        {audience && allowedRows ? <EventForm initial={initial} {...audience} /> : (
          <p role="status">Die gespeicherte Zielgruppe konnte nicht vollständig geladen werden. Bitte vor dem Bearbeiten erneut laden.</p>
        )}

        {isAdmin && (
          <section id="gefahrenzone" aria-labelledby="gefahrenzone-titel" className="border-2 border-red-500/40 bg-red-500/[0.03] p-4 sm:p-6 md:p-7 mt-12 scroll-mt-24">
            <h2 id="gefahrenzone-titel" className="eyebrow mb-2 text-red-300">Gefahrenzone</h2>
            <p className="text-cream/70 text-sm mb-4 leading-relaxed">
              Event endgültig löschen. Anmeldungen und Freigaben werden mitgelöscht. Das Cover-Bild bleibt im
              Speicher.
            </p>
            <DeleteEventButton eventId={event.id} title={event.title} returnTo={"/portal/admin/events" + search(page)} />
          </section>
        )}

        <p className="text-cream/45 text-xs uppercase tracking-[0.2em] mt-16 text-center">
          Build · {process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local"}
        </p>
      </main>
    </>
  );
}
