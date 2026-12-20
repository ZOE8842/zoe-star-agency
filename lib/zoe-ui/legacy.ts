// ZOE 1.6 (03) · Weiterleitung der alten Scouting-Seiten auf die ZOE-Ansicht.
//
// Vorbereitet, standardmaessig AUS: erst mit ZOE_LEGACY_SCOUT_REDIRECT=1 (Vercel,
// nach Freigabe Nesip). Rueckweg ohne Deploy: ?ansicht=alt an die alte Adresse
// haengen. Keine Imports, damit Tests die Datei ohne Build laden koennen.

export const ZOE_SCOUTING = "/portal/admin/zoe/scouting";

// true = auf die ZOE-Ansicht weiterleiten
export function legacyScoutRedirect(flag: string | undefined, ansicht: string | string[] | undefined): boolean {
  if (flag !== "1") return false;
  const a = Array.isArray(ansicht) ? ansicht[0] : ansicht;
  return a !== "alt";
}
