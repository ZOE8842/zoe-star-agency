// /portal/admin/scout · ZOE Scout 1.1, lesender Modus (lokaler Einbau 19.12.2026).
//
// Zugriff: requireAdmin() (Sitzung, Rolle, Portalpause) UND portal_is_allowed_admin().
// Die Seite liefert nur die Huelle. Alle Daten kommen ueber queryAction
// (./actions.ts), die beide Pruefungen bei jedem Aufruf erneut ausfuehrt.
// Kein decisionAction: keine Schreibknoepfe. Bestehende Seiten (zoe, scouting) bleiben.

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/data";
import { ScoutPanel } from "@/components/scout/ScoutPanel";
import { ZoeSwitch } from "@/components/zoe-ui/ZoeSwitch";
import { queryAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Scout 1.1", robots: { index: false, follow: false } };

export default async function ScoutPage() {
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
  const market = saved === "FR" ? "FR" : "DE";
  // GELB 1: Leiste Admin · Heute · LIVE · Scout erst nach bestandener Zugriffspruefung
  return (
    <>
      <ZoeSwitch active="scout" />
      <ScoutPanel queryAction={queryAction} market={market} />
    </>
  );
}
