// /portal/admin/scouting/live · Recruiting → LIVE-Raster (19.12.2026)
//
// Zugriff: requireAdmin UND public.portal_is_allowed_admin() (Migration 0066).
// Ein zweites Admin-Konto ohne Freigabe sieht nur einen Hinweis; die Datenbank
// liefert ihm ohnehin keine Zeilen (RLS, Migration 0068).
// Daten: Tabellen aus 0068, gelesen mit der Sitzung des Admins.
// Video: es gibt keinen freigegebenen Videoweg fuer LIVEs. Jede Karte zeigt
// "Vorschau fehlt" und einen geprueften Link "In TikTok öffnen".
// Keine Stream-URLs, keine Nachrichten, keine Einladungen.

import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { MobileBackWrapper } from "@/components/mobile/MobileBackWrapper";
import { buildBoard, loadLiveData } from "@/lib/live/data";
import { hasLiveAccess } from "@/lib/live/access-once";
import LiveBoard from "./LiveBoard";
import { redirect } from "next/navigation";
import { legacyScoutRedirect, ZOE_SCOUTING } from "@/lib/zoe-ui/legacy";

export const dynamic = "force-dynamic";

export default async function LiveScoutingPage({
  searchParams,
}: {
  searchParams: Promise<{ ansicht?: string | string[] }>;
}) {
  const { supabase, profile } = await requireAdmin();
  // ZOE 1.6: Weiterleitung auf die ZOE-Ansicht, nur Vorschau (lib/zoe-ui/legacy.ts)
  if (legacyScoutRedirect(process.env.ZOE_LEGACY_SCOUT_REDIRECT, (await searchParams).ansicht, process.env.VERCEL_ENV)) redirect(ZOE_SCOUTING);
  const allowed = await hasLiveAccess(supabase);
  const now = Date.now();
  const board = allowed ? buildBoard(await loadLiveData(supabase, now), now) : null;

  return (
    <>
      <PortalNav
        userId={profile.id}
        displayName={profile.display_name}
        email={profile.email}
        avatarUrl={profile.avatar_url}
        isAdmin={true}
        isManager={false}
      />
      <main className="container-luxe py-6 md:py-12">
        <MobileBackWrapper fallbackHref="/portal/admin" label="Zurück zu Master">
          <p className="eyebrow mb-2">Admin · Recruiting</p>
          <h1 className="heading-display text-cream text-3xl md:text-4xl mb-1">LIVE-Raster</h1>
          <p className="text-cream/50 text-sm mb-5">
            Masterliste · frisch geprüft · eigenes Team getrennt. Keine automatische Nachricht, keine Einladung.
          </p>
          {board ? (
            <LiveBoard board={board} />
          ) : (
            <div className="rounded-2xl border border-champagne/20 bg-white/[0.03] p-5 text-cream/80 text-sm">
              Kein Zugriff. Dieses Konto ist nicht als Admin für das LIVE-Raster freigegeben
              (portal_settings.admin_ids).
            </div>
          )}
        </MobileBackWrapper>
      </main>
    </>
  );
}
