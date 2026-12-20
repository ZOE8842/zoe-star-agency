// ZOE Finanzen 1.6 · Weiterleitung der alten Umsatzseite (gleiches Muster wie Scout, lib/zoe-ui/legacy.ts in feat/scout-1-6).
//
// Vorbereitet, standardmäßig AUS: erst mit ZOE_LEGACY_UMSATZ_REDIRECT=1. Nach Entscheidung des Oberchats
// 20.12. nur in der Vercel-Umgebung Preview setzen, nicht in Production. Rückweg ohne Deploy:
// ?ansicht=alt an die alte Adresse hängen. Die alte Seite wird (noch) nicht gelöscht.
// Keine Imports, damit Tests die Datei ohne Build laden können.

export const ZOE_FINANZEN = "/portal/admin/finanzen";

// true = auf die neue Finanzansicht weiterleiten
export function legacyUmsatzRedirect(flag: string | undefined, ansicht: string | string[] | undefined): boolean {
  if (flag !== "1") return false;
  const a = Array.isArray(ansicht) ? ansicht[0] : ansicht;
  return a !== "alt";
}
