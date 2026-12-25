"use client";

// Auto-Tracker fuer Portal-Page-Views.
// Mounts auf jeder Portal-Seite (via Layout) und sendet beim Pfadwechsel
// einen page_view-Event. Dedupe via session_id (cookie) + Server-Window.

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const SESSION_COOKIE = "zoe_session_id";
const SESSION_TTL_DAYS = 365;

// Nr. 37: Ohne lesbares und speicherbares Cookie gibt es keine Sitzungs-ID (null) und damit kein Tracking.
// Eine bei jedem Aufruf neu erfundene ID wuerde Sitzungen und Aufrufe aufblaehen (lieber keine Zahlen als falsche).
function readSession(): string | null {
  try {
    const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
    return m ? m[1] : null;
  } catch {
    return null;
  }
}
function getOrCreateSessionId(): string | null {
  if (typeof document === "undefined") return null;
  let readable = true;
  try { void document.cookie; } catch { readable = false; }
  if (!readable) return null;
  const existing = readSession();
  if (existing) return existing;
  const id = (typeof crypto !== "undefined" && "randomUUID" in crypto)
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  const exp = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toUTCString();
  try {
    document.cookie = `${SESSION_COOKIE}=${id}; expires=${exp}; path=/; SameSite=Lax`;
  } catch {
    return null;
  }
  // nur verwenden, wenn das Cookie wirklich gespeichert wurde
  return readSession() === id ? id : null;
}

interface Props {
  eventType?: "page_view" | "portal_open" | "admin_open" | "creator_dashboard_open";
  fireOnce?: boolean;
}

export function PortalAnalyticsTracker({ eventType = "page_view", fireOnce = false }: Props) {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;
    const session_id = getOrCreateSessionId();
    if (!session_id) return;
    const payload = { event_type: eventType, path: pathname, session_id };
    // beacon-style (fire-and-forget, kein await)
    fetch("/api/analytics/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => { /* silent */ });
    // fireOnce: nur 1x pro Mount (nicht bei jedem Pfadwechsel)
    // (Standard-Hook reagiert bei jedem Pfadwechsel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, fireOnce ? [] : [pathname, eventType]);

  return null;
}
