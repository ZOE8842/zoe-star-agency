// Portalpause ("Admin-only-Fenster").
//
// Schalter: ZOE_ADMIN_ONLY. Alles ausser dem exakten Wert "false" bedeutet
// "Pause aktiv" (fail-closed). ZOE_ADMIN_ONLY=false + erneute Bereitstellung
// stellt die bisherige Portalpruefung wieder her.
//
// Wer waehrend der Pause hinein darf, entscheidet NICHT die Rolle allein,
// sondern die Datenbank-Funktion public.portal_is_allowed_admin()
// (Migration 0066): Rolle admin UND Konto steht in portal_settings.admin_ids.
// So wird kein weiterer Admin automatisch zugelassen.
//
// Diese Datei enthaelt nur reine Funktionen ohne Imports, damit Middleware
// (Edge), Server-Components, Client-Components und Tests sie teilen koennen.

export function adminWindow(value: string | undefined) {
  return value !== "false";
}

// Client-Components lesen den beim Build eingesetzten Wert
// (next.config.mjs → env.NEXT_PUBLIC_ZOE_ADMIN_ONLY), Server-Code den
// Laufzeitwert. Beide stammen aus derselben Vercel-Einstellung.
export function portalPaused() {
  const value =
    typeof window === "undefined"
      ? process.env.ZOE_ADMIN_ONLY || process.env.NEXT_PUBLIC_ZOE_ADMIN_ONLY
      : process.env.NEXT_PUBLIC_ZOE_ADMIN_ONLY;
  return adminWindow(value || undefined);
}

export const PAUSE_PATH = "/portal-pause";

// Portal-Seiten, die auch waehrend der Pause ohne Admin-Pruefung erreichbar
// bleiben: Nesip muss sich anmelden und sein Passwort zuruecksetzen koennen,
// und jede bestehende Sitzung muss sich abmelden koennen.
const OPEN_PORTAL_PATHS = [
  "/portal/login",
  "/portal/logout",
  "/portal/forgot-password",
  "/portal/reset-password",
];

// API-Routen, die zur oeffentlichen Website gehoeren oder von autorisierten
// Hintergrunddiensten mit eigenem Geheimnis aufgerufen werden (Cron-Secret,
// Backstage-Sync-Bearer). Sie pruefen ihre Berechtigung selbst.
const OPEN_API_PREFIXES = [
  "/api/contact",
  "/api/cooperation",
  "/api/creator-applications",
  "/api/analytics/track",
  "/api/i18n/set-lang",
  "/api/cron/",
  "/api/sync/",
];

// Registrierung: waehrend der Pause fuer alle geschlossen, auch unangemeldet.
const CLOSED_PREFIXES = ["/portal/signup", "/api/check-invite", "/api/signup-profile"];

function matchesPrefix(path: string, prefix: string) {
  if (prefix.endsWith("/")) return path.startsWith(prefix);
  return path === prefix || path.startsWith(prefix + "/");
}

export type PauseClass =
  | "open" // oeffentlich, keine Pruefung
  | "closed" // fuer alle zu, auch fuer den Admin (Registrierung)
  | "admin"; // nur der zugelassene Admin, Unangemeldete duerfen zum Login

// Ordnet eine Anfrage waehrend der Pause ein.
// hasActionHeader: Anfrage traegt den Header "next-action" (Server Action).
// Server Actions lassen sich an JEDE Adresse schicken, auch an oeffentliche
// Seiten. Deshalb zaehlt hier der Header und nicht der Pfad.
// Push 1.2: der persoenliche Wochenlink (/push) bleibt auch waehrend der Pause erreichbar,
// einschliesslich seiner Server Actions. Er oeffnet ausschliesslich den einen Wochenvorgang;
// Berechtigung = gueltige Linkkennung, geprueft in der Datenbank (Migration 0070).
export const PUSH_LINK_PATH = "/push";

export function classifyPaused(path: string, hasActionHeader: boolean): PauseClass {
  if (path === PUSH_LINK_PATH) return "open";
  if (hasActionHeader) return "admin";
  if (path === PAUSE_PATH) return "open";
  if (CLOSED_PREFIXES.some((p) => matchesPrefix(path, p))) return "closed";

  if (path === "/portal" || path.startsWith("/portal/")) {
    return OPEN_PORTAL_PATHS.some((p) => matchesPrefix(path, p)) ? "open" : "admin";
  }
  if (path.startsWith("/api/")) {
    return OPEN_API_PREFIXES.some((p) => matchesPrefix(path, p)) ? "open" : "admin";
  }
  return "open";
}
