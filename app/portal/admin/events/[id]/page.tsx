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

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<EventParams>;
}

export default async function AdminEventEditPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { page, open, search } = eventFilter(await searchParams);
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

  const [signups, allowedRows, audience, membership] = await Promise.all([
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
  ]);
  const signupCount = signups.error ? null : signups.count;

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
            className="text-cream/45 hover:text-champagne text-[11px] uppercase tracking-[0.25em] inline-flex items-center"
          >
            ← {open ? "Offene Events ab jetzt" : "Alle Events"}
          </Link>
          <div className="flex items-baseline gap-4 flex-wrap">
            {(isAdmin || event.status !== "draft") && <Link
              href={`/portal/events/${event.id}`}
              className="text-cream/45 hover:text-champagne text-[10px] uppercase tracking-[0.25em]"
            >
              Vorschau →
            </Link>}
            {isAdmin && (
              <a
                href="#gefahrenzone"
                className="text-red-300/70 hover:text-red-300 text-[10px] uppercase tracking-[0.25em]"
              >
                Loeschen ↓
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
          {event.max_participants ? ` · ${event.max_participants} Plaetze` : ""}
        </p>

        <section className="border border-champagne/15 p-6 md:p-7 mb-8">
          <p className="eyebrow mb-2">Status</p>
          <p className="text-cream/45 text-xs leading-relaxed mb-4 max-w-xl">
            <span className="text-cream/70">Entwurf</span> · nicht sichtbar fuer Creator ·
            <span className="text-cream/70"> Offen</span> · sichtbar + Anmeldung moeglich ·
            <span className="text-cream/70"> Geschlossen</span> · sichtbar, keine Anmeldung mehr ·
            <span className="text-cream/70"> Beendet</span> · Archiv-Anzeige
          </p>
          <StatusActions eventId={event.id} current={event.status} />
        </section>

        <section className="border border-champagne/15 p-6 md:p-7 mb-8">
          <p className="eyebrow mb-2">Event-Chat</p>
          <p className="text-cream/45 text-xs leading-relaxed mb-4 max-w-xl">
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
          <section id="gefahrenzone" className="border-2 border-red-500/40 bg-red-500/[0.03] p-6 md:p-7 mt-12 scroll-mt-24">
            <p className="eyebrow mb-2 text-red-300">Gefahrenzone</p>
            <p className="text-cream/65 text-sm mb-4 leading-relaxed">
              Event hart loeschen. Anmeldungen + Berechtigungen werden mitgeloescht. Cover-Bild bleibt im Storage.
            </p>
            <DeleteEventButton eventId={event.id} title={event.title} returnTo={"/portal/admin/events" + search(page)} />
          </section>
        )}

        <p className="text-cream/25 text-[9px] uppercase tracking-[0.3em] mt-16 text-center">
          Build · {process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local"}
        </p>
      </main>
    </>
  );
}
