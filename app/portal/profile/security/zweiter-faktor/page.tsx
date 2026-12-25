// ENTWURF (SCOUTRECHTE-0538, Vorgabe 9): Seite zum Einrichten bzw. Bestaetigen des zweiten Faktors.
// Erreichbar fuer jedes angemeldete Konto (getAuthedProfile, inkl. Portalpause). Keine Projekt-
// Einstellung wird geaendert. Ziel nach Erfolg nur aus einer festen Liste (kein offener Weiterleiter).

import Link from "next/link";
import { getAuthedProfile } from "@/lib/supabase/auth-helpers";
import { ZweiterFaktorForm } from "./ZweiterFaktorForm";

export default async function ZweiterFaktorPage({ searchParams }: { searchParams: Promise<{ zweiter_faktor?: string }> }) {
  await getAuthedProfile();
  const sp = await searchParams;
  const ziel = sp.zweiter_faktor === "scout" ? "scout" : null;
  return (
    <main className="container-luxe py-12 md:py-16 max-w-xl mx-auto">
      <Link href="/portal/profile/security" className="text-cream/50 hover:text-champagne text-[10px] uppercase tracking-[0.3em] inline-flex items-center gap-2 mb-8 transition">
        <span>←</span> Sicherheit
      </Link>
      <p className="eyebrow mb-3">Sicherheit</p>
      <h1 className="heading-display text-3xl md:text-4xl mb-3">Zweiter Faktor</h1>
      <p className="text-cream/60 text-sm leading-relaxed mb-8">
        Für den Scout-Bereich ist ein zweiter Faktor Pflicht. Du brauchst eine Authenticator-App auf dem Handy.
      </p>
      <ZweiterFaktorForm ziel={ziel} />
    </main>
  );
}
