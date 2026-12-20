// /portal/admin/zoe/scouting · ZOE-Ansicht direkt im LIVE-Scouting (ZOE 1.6, 03).
// Ziel der vorbereiteten Weiterleitung von /portal/admin/scouting/live und
// /portal/admin/scout (lib/zoe-ui/legacy.ts). Zugriff wie alle ZOE-Seiten
// ueber ZoeAdminPage (requireAdmin + portal_is_allowed_admin).

import type { Metadata } from "next";
import { ZoeAdminPage } from "../ZoeAdminPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · LIVE-Scouting", robots: { index: false, follow: false } };

export default function ZoeScoutingPage() {
  return <ZoeAdminPage start="live" />;
}
