// Auth-Middleware: Refreshed Supabase-Session bei jedem Request,
// schützt /portal/* Routes vor unauthenticated Access.
//
// Phase-10-Erweiterung: Berechnet zusaetzlich die Public-Locale (Cookie →
// Accept-Language → 'de') und reicht sie als x-zoe-locale Request-Header
// an Server-Components weiter. Damit muss kein Server-Component mehr
// cookies()/headers() direkt fuer Locale-Detection lesen.

import { adminWindow, classifyPaused, PAUSE_PATH } from "./lib/portal-window";
import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";

const SUPPORTED_LOCALES = ["de", "en", "fr", "tr", "pt", "ar"] as const;
const DEFAULT_LOCALE = "de";
const LOCALE_COOKIE = "zoe_public_lang";
const LOCALE_HEADER = "x-zoe-locale";

function detectLocale(request: NextRequest): string {
  // 1) Cookie
  const cookieVal = request.cookies.get(LOCALE_COOKIE)?.value;
  if (cookieVal && (SUPPORTED_LOCALES as readonly string[]).includes(cookieVal)) {
    return cookieVal;
  }
  // 2) Accept-Language (alle Praeferenzen iterieren)
  const al = request.headers.get("accept-language");
  if (al) {
    const prefs = al.split(",")
      .map((p) => p.split(";")[0].trim().split("-")[0].toLowerCase())
      .filter(Boolean);
    for (const p of prefs) {
      if ((SUPPORTED_LOCALES as readonly string[]).includes(p)) {
        return p;
      }
    }
  }
  return DEFAULT_LOCALE;
}

export async function middleware(request: NextRequest) {
  // Public-Locale fuer alle Routes berechnen + als Header forwarden.
  const locale = detectLocale(request);
  request.headers.set(LOCALE_HEADER, locale);

  const path = request.nextUrl.pathname;

  // Codex-P2-Fix: Supabase-Auth-Lookup NUR fuer /portal Routes.
  // Public-Pages (Homepage, /agency, /join etc.) brauchen kein
  // auth.getUser → kein extra Supabase-Roundtrip pro Public-Render.
  //
  // Portalpause (ZOE_ADMIN_ONLY, siehe lib/portal-window.ts): waehrend der
  // Pause werden zusaetzlich /api/* und Server Actions geprueft.
  const isPortal = path === "/portal" || path.startsWith("/portal/");
  // Server Actions: mit JavaScript tragen sie den Header "next-action".
  // Ohne JavaScript (Formular-Absenden) steckt die Action-ID im Formular-
  // inhalt, ohne Header. Deshalb zaehlt jeder Formular-POST an eine Seite als
  // Action. Ausnahme: /portal/logout ist ein Route-Handler und fuehrt keine
  // Server Actions aus, Abmelden muss moeglich bleiben.
  const contentType = request.headers.get("content-type") ?? "";
  const formPost =
    request.method === "POST" &&
    !path.startsWith("/api/") &&
    path !== "/portal/logout" &&
    /multipart\/form-data|application\/x-www-form-urlencoded/i.test(contentType);
  const isAction = request.headers.has("next-action") || formPost;
  const paused = adminWindow(process.env.ZOE_ADMIN_ONLY);
  const pauseClass = paused ? classifyPaused(path, isAction) : "open";
  if (!isPortal && pauseClass === "open") {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const { data: { user } } = await supabase.auth.getUser();

  if (pauseClass === "closed") {
    // Registrierung ist waehrend der Pause fuer alle zu, auch fuer den Admin
    // (Codex-Review 19.12.2026, P2). Keine Datenbankabfrage noetig.
    const wantsJson = path.startsWith("/api/") || isAction;
    const denied = wantsJson
      ? NextResponse.json({ error: "portal_paused" }, { status: 403 })
      : NextResponse.redirect(new URL(PAUSE_PATH, request.url), 303);
    denied.headers.set("Cache-Control", "private, no-store");
    return denied;
  }

  if (pauseClass === "admin") {
    // Zugelassen ist nur, wen die Datenbank als freigegebenen Admin bestaetigt
    // (Rolle admin UND in portal_settings.admin_ids). Jeder Fehler zaehlt als
    // "nicht zugelassen" (fail-closed).
    let allowed = false;
    if (user) {
      const { data, error } = await supabase.rpc("portal_is_allowed_admin");
      allowed = !error && data === true;
    }
    if (!allowed) {
      const wantsJson = path.startsWith("/api/") || isAction;
      // Unangemeldete Besucher einer Portal-Seite gehen weiter unten zum
      // Login, damit sich der Admin anmelden kann. Alle anderen werden hier
      // abgewiesen.
      const toLogin = !user && !wantsJson;
      if (!toLogin) {
        const denied = wantsJson
          ? NextResponse.json({ error: "portal_paused" }, { status: 403 })
          : NextResponse.redirect(new URL(PAUSE_PATH, request.url), 303);
        denied.headers.set("Cache-Control", "private, no-store");
        return denied;
      }
    }
  }
  if (!isPortal) return response;

  // Public-Routes: kein Auth nötig
  const publicPaths = ["/portal/login", "/portal/signup", "/portal/forgot-password", "/portal/reset-password"];
  const isPublicPortalPath = publicPaths.some(p => path.startsWith(p));

  // /portal/* (außer Public-Auth-Pages) erfordert Login
  if (isPortal && !isPublicPortalPath && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/portal/login";
    url.searchParams.set("redirect", path);
    return NextResponse.redirect(url);
  }

  // Wenn eingeloggt + auf Login-Page → redirect zu Dashboard
  if (user && (path === "/portal/login" || path === "/portal/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/portal";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  // Matcher umfasst /portal (Auth) UND alle anderen Routes (Locale-Header).
  // Zusätzlich Portal und API explizit (Portalpause). Server Actions tragen
  // den Header "next-action" und lassen sich an jede Adresse schicken, auch an
  // die unten ausgenommenen. Deshalb ein eigener Eintrag ohne Ausnahmen.
  // Exclude (nur letzter Eintrag): _next-Assets, /studio, sitemap/robots, favicon.
  matcher: [
    "/api/:path*",
    "/portal/:path*",
    { source: "/:path*", has: [{ type: "header", key: "next-action" }] },
    { source: "/:path*", has: [{ type: "header", key: "content-type", value: ".*(multipart/form-data|x-www-form-urlencoded).*" }] },
    "/((?!api|_next|studio|sitemap.xml|robots.txt|favicon.ico|brand|icon|.*\\.png|.*\\.svg|.*\\.jpg|.*\\.webp).*)",
  ],
};
