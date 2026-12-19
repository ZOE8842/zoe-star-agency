// /portal/admin/planung · ZOE Planung 1.0 (Push-Zeiten, Creator, Akademie), lokaler Einbau 19.12.2026.
//
// Zugriff: requireAdmin() (Sitzung, Rolle, Portalpause) UND portal_is_allowed_admin().
// Die Serveraktion prüft beides bei jedem Aufruf erneut.
// Daten: Push-Wochen-Entwurf (ZOE_PLANUNG_SNAPSHOT) + vorhandene Portal-Wunschzeiten (nur lesend).
// Nesips Entscheidungen 19.12.: FR keine Pushes (Schalter aus), nur einzeln anschreiben
// (Gruppenhinweis als Option, standardmäßig aus), Versand macht Nesip selbst. Hier: nur Simulation.

import type { Metadata } from "next";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/data";
import { FR_ENABLED, pushWeek, textsDE } from "@/lib/planung/core";
import { loadSnapshot } from "@/lib/planung/snapshot";
import { PlanungClient } from "./PlanungClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Planung", robots: { index: false, follow: false } };

function Note({ text }: { text: string }) {
  return <main style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>{text}</main>;
}

export default async function PlanungPage() {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) {
    return <Note text="Kein Zugriff. Dieses Konto ist nicht als Admin freigegeben (portal_settings.admin_ids)." />;
  }
  const state = await loadSnapshot(supabase);
  // Bei Fehler keine Demowerte einblenden
  if (state.kind !== "ok") return <Note text={state.message} />;
  const start = pushWeek(state.data.today);
  const options = {
    allowFR: FR_ENABLED,
    logo: "/brand/zoe_lockup_v3.svg",
    savedText: "Geprüft · nur in dieser Ansicht übernommen, nicht gespeichert",
    note: ["Speichern nur Simulation", "FR ohne Push (nicht Elite)", "Stand " + state.data.asOf, state.portalNote]
      .filter(Boolean)
      .join(" · "),
    texts: { DE: textsDE(start) },
  };
  return <PlanungClient snapshot={state.data} options={options} />;
}
