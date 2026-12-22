// Gemeinsame Server-Huelle fuer /portal/admin/zoe und /portal/admin/zoe/heute.
//
// Zugriff: requireAdmin() (inkl. Portalpause) UND portal_is_allowed_admin().
// Die Seite liefert nur die Huelle; alle Daten kommen ueber die Server
// Actions in ./actions.ts, die beide Pruefungen erneut ausfuehren.
// Es werden keine Funktionen von hier an den Client gereicht.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { createClient } from "@/lib/supabase/server";
import { liveAccessForRequest } from "@/lib/live/access-cache";
import { zoeQueryData } from "@/lib/zoe-ui/server";
import { ZoeAdmin } from "@/components/zoe-ui/ZoeAdmin";
import { PAGE_SIZE, type ZoeMarket, type ZoeRequest, type ZoeView } from "@/lib/zoe-ui/model";

export async function ZoeAdminPage({ start }: { start: ZoeView }) {
  // gleiche Regionswahl wie /portal/admin/heute (Cookie aus RegionMemory)
  const saved = (await cookies()).get("zoe_admin_region")?.value;
  const market: ZoeMarket = saved === "FR" ? "FR" : "DE";

  // ZOE 1.5 (Tempo): Anmeldung zuerst (schnell, kein Profil), danach laufen
  // Rollenpruefung (requireAdmin inkl. Portalpause), Freigabe und der erste
  // Datenabruf PARALLEL. Die Daten gehen nur an den Browser, wenn beide
  // Pruefungen bestanden sind (requireAdmin leitet sonst um, ohne Freigabe
  // kommt nur der Hinweistext). Gelesen wird mit der Sitzung des Nutzers (RLS).
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/portal/login");
  // Startabfrage wie die Oberflaeche sie beim Mount stellt (Heute und
  // "Meine Creator · Jetzt LIVE" fragen beide view "today" ab)
  const req: ZoeRequest = { view: start === "own" ? "today" : start, market, search: "", order: "diamonds", only: false, support: "all", offset: 0, limit: PAGE_SIZE, dash: start === "today" };
  const [, allowed, first] = await Promise.all([
    requireAdmin(),
    liveAccessForRequest(),
    zoeQueryData(supabase, req, Date.now(), auth.user.id).catch(() => null),
  ]);
  if (!allowed) {
    return (
      <main style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>
        Kein Zugriff. Dieses Konto ist nicht als Admin freigegeben (portal_settings.admin_ids).
      </main>
    );
  }
  const initial = first && first.ok ? { req, data: first.data, at: Date.now() } : null;
  // Leiste Admin · Heute · LIVE · Scout kommt aus app/portal/admin/layout.tsx
  return <ZoeAdmin start={start} market={market} initial={initial} />;
}
