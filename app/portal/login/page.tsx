"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { BrandLogo } from "@/components/zoe-ui/BrandLogo";
import { authErrorText } from "@/lib/auth/error-messages";
import { portalPaused } from "@/lib/portal-window";

// Whitelist: nur relative Portal-Pfade akzeptieren. URL-Normalisierung
// fängt zusätzlich Path-Traversal (/portal/../external) und Null-Bytes ab.
// Dummy-Base statt window.location.origin, damit der Helper auch ausserhalb
// des Browser-Contexts safe ist.
function safeRedirect(raw: string | null): string {
  if (!raw || typeof raw !== "string") return "/portal";
  if (raw.includes("\0") || raw.startsWith("//") || raw.startsWith("\\")) {
    return "/portal";
  }
  try {
    const u = new URL(raw, "https://internal.invalid");
    if (u.origin !== "https://internal.invalid") return "/portal";
    if (u.pathname !== "/portal" && !u.pathname.startsWith("/portal/")) {
      return "/portal";
    }
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return "/portal";
  }
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = safeRedirect(searchParams.get("redirect"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  // Error-Param aus URL (z.B. /portal/login?error=... von /auth/confirm)
  // Auch Fehler aus dem URL-Param (z.B. von /auth/confirm) uebersetzen.
  // WICHTIG: nur uebersetzen wenn der Param wirklich da ist. authErrorText
  // gibt fuer null seinen Fallback-Satz zurueck — dadurch stand die rote
  // Fehlerbox bis 06.09.2026 bei JEDEM Aufruf der Login-Seite.
  const rawError = searchParams.get("error");
  const [error, setError] = useState<string | null>(
    rawError ? authErrorText(rawError) : null,
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      setError(authErrorText(error.message));
      setLoading(false);
      return;
    }

    // Login-Tracking (fire-and-forget, blockt Redirect nicht)
    try {
      const sid = (typeof document !== "undefined")
        ? (document.cookie.match(/(?:^|;\s*)zoe_session_id=([^;]+)/)?.[1] ?? null)
        : null;
      fetch("/api/analytics/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_type: "login_success", path: "/portal/login", session_id: sid }),
        keepalive: true,
      }).catch(() => {});
    } catch { /* silent */ }

    router.push(redirect);
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
      <div className="stagger-3">
        <label htmlFor="email" className="block text-cream/80 text-xs uppercase tracking-[0.18em] mb-2">
          E-Mail
        </label>
        <input
          id="email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full bg-transparent border border-champagne/30 px-4 py-3 text-cream placeholder-cream/60 text-base focus:border-champagne focus:outline-none transition"
          placeholder="name@beispiel.de"
          autoComplete="email"
        />
      </div>

      <div className="stagger-4">
        <label htmlFor="password" className="block text-cream/80 text-xs uppercase tracking-[0.18em] mb-2">
          Passwort
        </label>
        <input
          id="password"
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full bg-transparent border border-champagne/30 px-4 py-3 text-cream placeholder-cream/60 text-base focus:border-champagne focus:outline-none transition"
          placeholder="Dein Portal-Passwort"
          autoComplete="current-password"
        />
        <p className="hidden sm:block text-cream/75 text-sm mt-2">
          Nutze dein persönliches ZOE-Portal-Passwort.
        </p>
      </div>

      {error && (
        <div role="alert" className="border border-red-500/40 bg-red-500/10 px-4 py-3 text-red-300 text-sm">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="btn-cta w-full disabled:opacity-50 stagger-5"
      >
        {loading ? "Einloggen…" : "Einloggen"}
        {!loading && <span className="btn-cta-arrow" aria-hidden>→</span>}
      </button>
    </form>
  );
}

const FEATURES = [
  "Creator Services",
  "Creator-Inbox",
  "Event-System",
  "Analytics",
  "Management",
];

export default function LoginPage() {
  // Portalpause (ZOE_ADMIN_ONLY): keine Verweise auf Registrierung und
  // Creator-Funktionen. Der Login selbst bleibt fuer den Admin erreichbar.
  const paused = portalPaused();
  return (
    <>
      <div className="atelier-atmosphere" />
      <div className="atelier-grain" />

      <main className="relative z-10 min-h-screen flex items-center justify-center px-4 py-5 sm:px-6 sm:py-16">
        <div className="w-full max-w-md">

          <Link href="/" className="block mb-4 sm:mb-10 mx-auto w-fit stagger-1">
            <BrandLogo size={96} className="max-sm:!w-16 max-sm:!h-16" />
          </Link>

          <p className="eyebrow text-center mb-2 sm:mb-4 stagger-1">Login</p>

          <h1 className="heading-display text-cream text-3xl sm:text-4xl md:text-5xl text-center leading-[1.05] mb-2 sm:mb-4 stagger-2">
            Willkommen <span className="text-champagne italic">zurück.</span>
          </h1>

          <p className="text-cream/75 text-center text-sm md:text-base mb-5 sm:mb-10 stagger-2">
            {paused ? "Interner Zugang." : "Zugang zum TikTok LIVE Creator Portal."}
          </p>

          <Suspense fallback={<div className="text-cream/40 text-sm text-center">Lade…</div>}>
            <LoginForm />
          </Suspense>

          {/* Sub-Links — kompakter, sekundärer */}
          <div className="flex justify-between items-center mt-4 sm:mt-10 text-xs">
            <Link
              href="/portal/forgot-password"
              className="inline-flex min-h-11 items-center text-cream/75 hover:text-champagne transition-colors text-sm"
            >
              Passwort vergessen?
            </Link>
            {!paused && (
              <Link
                href="/portal/signup"
                className="text-champagne hover:text-champagne-300 transition-colors uppercase tracking-[0.2em] text-[10px]"
              >
                Creator-Zugang aktivieren →
              </Link>
            )}
          </div>

          {/* Feature-Leiste — was kann das Portal */}
          <div className={paused ? "hidden" : "mt-14 pt-8 border-t border-champagne/10"}>
            <p className="eyebrow text-center mb-5">Im Portal</p>
            <ul className="flex flex-wrap justify-center gap-x-3 gap-y-2 text-cream/55 text-[11px]">
              {FEATURES.map((f, i) => (
                <li key={f} className="inline-flex items-center gap-2">
                  <span className="text-champagne/60">✓</span>
                  <span>{f}</span>
                  {i < FEATURES.length - 1 && (
                    <span className="text-champagne/25 ml-1" aria-hidden>·</span>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Status-Marker — keine Phase, klare Identität */}
          <p className="text-cream/40 text-[10px] uppercase tracking-[0.3em] text-center mt-10">
            TikTok Elite Agency Club Deutschland
          </p>

          <Link
            href="/"
            className="block text-center mt-8 text-cream/35 text-[10px] uppercase tracking-[0.3em] hover:text-champagne transition-colors"
          >
            ← Zur Website
          </Link>
        </div>
      </main>
    </>
  );
}
