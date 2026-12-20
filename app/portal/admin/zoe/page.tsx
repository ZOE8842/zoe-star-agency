// /portal/admin/zoe · ZOE-UI 1.0, Einstieg eigene Lives (lokaler Test, 19.12.2026)
// Bestehende Seiten (heute, scouting, scouting/live) bleiben unveraendert.

import type { Metadata } from "next";
import { ZoeAdminPage } from "./ZoeAdminPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Meine Creator LIVE", robots: { index: false, follow: false } };

export default function ZoeLivePage() {
  return <ZoeAdminPage start="own" />;
}
