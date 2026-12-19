// Gemeinsame Server-Huelle fuer /portal/admin/zoe und /portal/admin/zoe/heute.
//
// Zugriff: requireAdmin() (inkl. Portalpause) UND portal_is_allowed_admin().
// Die Seite liefert nur die Huelle; alle Daten kommen ueber die Server
// Actions in ./actions.ts, die beide Pruefungen erneut ausfuehren.
// Es werden keine Funktionen von hier an den Client gereicht.

import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/data";
import { ZoeAdmin } from "@/components/zoe-ui/ZoeAdmin";
import { ZoeSwitch } from "@/components/zoe-ui/ZoeSwitch";
import type { ZoeMarket, ZoeView } from "@/lib/zoe-ui/model";

export async function ZoeAdminPage({ start }: { start: ZoeView }) {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) {
    return (
      <main style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>
        Kein Zugriff. Dieses Konto ist nicht als Admin freigegeben (portal_settings.admin_ids).
      </main>
    );
  }
  // gleiche Regionswahl wie /portal/admin/heute (Cookie aus RegionMemory)
  const saved = (await cookies()).get("zoe_admin_region")?.value;
  const market: ZoeMarket = saved === "FR" ? "FR" : "DE";
  // GELB 1: Leiste Admin · Heute · LIVE · Scout erst nach bestandener Zugriffspruefung
  return (
    <>
      <ZoeSwitch active={start === "today" ? "today" : "live"} />
      <ZoeAdmin start={start} market={market} />
    </>
  );
}
