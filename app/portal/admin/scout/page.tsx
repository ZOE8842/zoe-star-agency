// /portal/admin/scout · ZOE Scout 1.1, lesender Modus (lokaler Einbau 19.12.2026).
//
// Zugriff: requireAdmin() (Sitzung, Rolle, Portalpause) UND portal_is_allowed_admin().
// Die Seite liefert nur die Huelle. Alle Daten kommen ueber queryAction
// (./actions.ts), die beide Pruefungen bei jedem Aufruf erneut ausfuehrt.
// Kein decisionAction: keine Schreibknoepfe. Bestehende Seiten (zoe, scouting) bleiben.

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/access-once";
import { ScoutPanel } from "@/components/scout/ScoutPanel";
import { queryAction } from "./actions";
import { redirect } from "next/navigation";
import { legacyScoutRedirect, ZOE_SCOUTING } from "@/lib/zoe-ui/legacy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Scout 1.1", robots: { index: false, follow: false } };

export default async function ScoutPage({
  searchParams,
}: {
  searchParams: Promise<{ ansicht?: string | string[] }>;
}) {
  const { supabase } = await requireAdmin();
  // ZOE 1.6: Weiterleitung auf die ZOE-Ansicht, nur Vorschau (lib/zoe-ui/legacy.ts)
  if (legacyScoutRedirect(process.env.ZOE_LEGACY_SCOUT_REDIRECT, (await searchParams).ansicht, process.env.VERCEL_ENV)) redirect(ZOE_SCOUTING);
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
  // Leiste Admin · Heute · LIVE · Scout kommt aus app/portal/admin/layout.tsx
  return <ScoutPanel queryAction={queryAction} market={market} />;
}
