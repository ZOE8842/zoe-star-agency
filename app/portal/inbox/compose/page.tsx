import { allRows } from "@/lib/inbox/rows";
import Link from "next/link";
import { defaultRecipient } from "./default-recipient";
import { getAuthedProfile } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { ComposeForm, type RecipientOption } from "./ComposeForm";

export const dynamic = "force-dynamic";

export default async function ComposePage() {
  const { supabase, profile } = await getAuthedProfile();
  const isAdmin = profile.role === "admin" || profile.role === "manager";

  let defaultRecipientId: string | null = null;
  let defaultRecipientName = "ZOE Star Agency";
  let creatorOptions: RecipientOption[] | undefined;

  let problem = "";
  if (profile.status !== "active" ||
      (!isAdmin && (profile.role !== "creator" || profile.onboarding_completed !== true))) {
    problem = "Dein Konto ist für den Versand noch nicht freigeschaltet.";
  } else if (isAdmin) {
    const creators = await allRows<{ id: string; display_name: string; tiktok_username: string | null }>(
      (first, last) => supabase.from("profiles")
        .select("id, display_name, tiktok_username", { count: "exact" })
        .eq("role", "creator")
        .eq("status", "active")
        .order("display_name", { ascending: true })
        .order("id", { ascending: true })
        .range(first, last),
      (creator) => creator.id,
    ).catch(() => null);
    creatorOptions = creators?.map((c) => ({
      id: c.id,
      label: c.display_name,
      hint: c.tiktok_username ? `@${c.tiktok_username}` : undefined,
    }));
  } else {
    try {
      const recipient = await defaultRecipient(profile.manager_id);
      if (recipient?.id && recipient.id !== profile.id) {
        defaultRecipientId = recipient.id;
        defaultRecipientName = recipient.display_name || defaultRecipientName;
      } else {
        problem = profile.manager_id === null
          ? "Zurzeit ist keine aktive Betreuung verfügbar."
          : "Deine zugewiesene Betreuung ist nicht verfügbar. Bitte lass die Zuordnung prüfen.";
      }
    } catch {
      problem = "Deine Betreuung konnte nicht geladen werden. Bitte lade die Seite erneut.";
    }
  }

  return (
    <>
      <PortalNav
        userId={profile.id}
        displayName={profile.display_name}
        email={profile.email}
        avatarUrl={profile.avatar_url}
        isAdmin={profile.role === "admin"}
        isManager={profile.role === "manager"}
      />

      <main className="container-luxe py-16 md:py-24 max-w-2xl mx-auto">
        <Link
          href="/portal/inbox"
          className="inline-flex items-center gap-2 text-cream/45 hover:text-champagne text-[10px] uppercase tracking-[0.3em] mb-16 transition-colors"
        >
          <span aria-hidden="true">←</span> Inbox
        </Link>

        <p className="eyebrow mb-4">Verfassen</p>
        <h1 className="font-display italic text-cream text-3xl md:text-5xl leading-[1.05] tracking-[-0.015em] mb-6">
          Nachricht verfassen.
        </h1>

        {isAdmin && (
          <div className="border border-champagne/30 bg-champagne/[0.04] p-4 md:p-5 mb-10 flex items-baseline justify-between gap-3 flex-wrap">
            <p className="text-cream/70 text-sm">
              Mehrere Empfaenger gleichzeitig? Lege eine Gruppe an.
            </p>
            <Link
              href="/portal/admin/inbox/groups/new"
              className="text-champagne hover:text-champagne-300 text-[10px] uppercase tracking-[0.25em] shrink-0"
            >
              Neue Gruppe →
            </Link>
          </div>
        )}

        {isAdmin && !problem && !creatorOptions?.length && (
          <p role={creatorOptions ? "status" : "alert"} className="text-cream/80 text-sm mb-6">
            {creatorOptions
              ? "Es gibt keine aktiven Creator für eine Einzelnachricht."
              : "Die Empfängerliste konnte nicht vollständig geladen werden. Bitte lade die Seite für eine Einzelnachricht erneut."}
          </p>
        )}

        {!isAdmin && defaultRecipientId && (
          <p className="text-cream/45 text-sm mb-16">
            An <span className="text-cream/70">{defaultRecipientName}</span>
          </p>
        )}

        {!problem && (isAdmin || defaultRecipientId) ? (
          <ComposeForm
            recipientId={defaultRecipientId ?? ""}
            recipientName={defaultRecipientName}
            recipientOptions={creatorOptions}
            allowBroadcast={isAdmin}
          />
        ) : (
          <p role="alert" className="text-cream/80 text-sm">
            {problem} Du erreichst uns unter{" "}
            <a href="mailto:info@zoe-star.de" className="text-champagne hover:underline">
              info@zoe-star.de
            </a>.
          </p>
        )}
      </main>
    </>
  );
}
