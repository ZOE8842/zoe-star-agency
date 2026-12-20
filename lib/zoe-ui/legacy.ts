// ZOE 1.6 (03) · Weiterleitung der alten Scouting-Seiten auf die ZOE-Ansicht.
//
// Entscheidung Oberchat 20.12.2026: nur in der Vorschau einschalten.
//   * ZOE_LEGACY_SCOUT_REDIRECT=1  -> immer weiterleiten
//   * ZOE_LEGACY_SCOUT_REDIRECT=0  -> nie weiterleiten
//   * nicht gesetzt                -> nur in Vercel-Vorschauen (VERCEL_ENV=preview),
//                                     nie in Produktion oder lokal
// Rueckweg ohne Deploy: ?ansicht=alt an die alte Adresse haengen.
// Keine Imports, damit Tests die Datei ohne Build laden koennen.

export const ZOE_SCOUTING = "/portal/admin/zoe/scouting";

// true = auf die ZOE-Ansicht weiterleiten
export function legacyScoutRedirect(
  flag: string | undefined,
  ansicht: string | string[] | undefined,
  vercelEnv?: string | undefined,
): boolean {
  const a = Array.isArray(ansicht) ? ansicht[0] : ansicht;
  if (a === "alt") return false;
  if (flag === "1") return true;
  if (flag === "0") return false;
  return vercelEnv === "preview";
}
