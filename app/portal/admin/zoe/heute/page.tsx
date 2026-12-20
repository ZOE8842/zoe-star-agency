// /portal/admin/zoe/heute · ZOE-UI 1.0, Einstieg "Heute" (lokaler Test, 19.12.2026)
// Die bestehende Seite /portal/admin/heute bleibt unveraendert.

import type { Metadata } from "next";
import { ZoeAdminPage } from "../ZoeAdminPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Dashboard", robots: { index: false, follow: false } };

export default function ZoeTodayPage() {
  return <ZoeAdminPage start="today" />;
}
