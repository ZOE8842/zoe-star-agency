import Link from "next/link";
import type { Metadata } from "next";
import { Logo } from "@/components/Logo";

// Hinweisseite der Portalpause (ZOE_ADMIN_ONLY, siehe lib/portal-window.ts).
// Bewusst ohne Datenbankzugriff und ohne Portal-Navigation.
export const metadata: Metadata = {
  title: "Portal pausiert",
  robots: { index: false, follow: false },
};

export default function PortalPause() {
  return (
    <main className="min-h-screen bg-ink flex items-center justify-center px-6">
      <div className="text-center max-w-lg">
        <Link href="/" className="inline-block mb-12" aria-label="ZOE Star Agency">
          <Logo variant="avatar" className="h-20 mx-auto" />
        </Link>
        <p className="eyebrow mb-6">Creator-Portal</p>
        <h1 className="heading-display text-4xl md:text-5xl text-cream mb-4">
          Vorübergehend <span className="text-champagne">pausiert.</span>
        </h1>
        <p className="text-cream/60 text-base leading-relaxed mb-12 max-w-md mx-auto">
          Das Portal ist im Moment nicht erreichbar. Dein Konto und deine Daten
          bleiben bestehen.
        </p>
        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <Link href="/" className="btn-primary">Zur Startseite</Link>
          {/* Abmelden bleibt waehrend der Pause moeglich (POST /portal/logout). */}
          <form action="/portal/logout" method="post">
            <button type="submit" className="btn-outline w-full">Abmelden</button>
          </form>
        </div>
        <div className="hairline mx-auto mt-16" />
      </div>
    </main>
  );
}
