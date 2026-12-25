"use client";

// Merkt die zuletzt gewaehlte Region (DE/FR) im Cookie, damit "Heute"
// beim naechsten Oeffnen wieder dort startet. Keine Daten, nur der Schalter.

import { useEffect } from "react";

export function RegionMemory({ region }: { region: "DE" | "FR" }) {
  useEffect(() => {
    try {
      document.cookie = `zoe_admin_region=${region}; path=/portal/admin; max-age=31536000; samesite=lax; secure`;
    } catch {
      // Nur eine Merkhilfe. Die angezeigte Region bleibt auch ohne Cookie gueltig.
    }
  }, [region]);
  return null;
}
