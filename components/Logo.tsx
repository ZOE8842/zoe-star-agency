// ZOE Star Agency — Logo-Komponente
//
// ZOE 1.4 (Design 20, 20.12.2026): Nur noch die Originalbilder aus Update 1.1.
//   DE = /brand/zoe-de.webp (Gold), FR = /brand/zoe-fr.webp (Blau-Weiss-Rot),
//   beide bytegleich zum Original. Zuordnung ueber brandFor() (eine Quelle).
//   Die alten Lockup-/Monogramm-SVGs und das kursive Z-Icon werden nicht mehr genutzt.
//   Das Original ist quadratisch. Alle Varianten zeigen es unbeschnitten
//   (object-fit: contain), ohne Filter oder Umfaerbung. Die Hoehe kommt weiter
//   aus className (z. B. "h-8"), die Breite folgt dem Seitenverhaeltnis 1:1.
//   Die Varianten bleiben als Parameter erhalten, damit bestehende Aufrufe gueltig bleiben.
//
// Oeffentliche Seite und Portal ohne Landauswahl: DE (Agentur Deutschland).
// Seiten mit Land vor der Anmeldung nutzen components/zoe-ui/BrandLogo.tsx.

import { brandFor, type BrandMarket } from "@/lib/zoe-ui/brand";

interface LogoProps {
  variant?: "avatar" | "avatar-mini" | "horizontal" | "horizontal-cream" | "monogram";
  className?: string;
  alt?: string;
  market?: BrandMarket;
}

export function Logo({ className = "h-8", alt, market = "DE" }: LogoProps) {
  const brand = brandFor(market);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={brand.src}
      alt={alt ?? brand.alt}
      className={`${className} w-auto aspect-square object-contain`}
      width={1254}
      height={1254}
    />
  );
}
