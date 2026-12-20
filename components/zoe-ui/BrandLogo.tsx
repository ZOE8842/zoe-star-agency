"use client";

// ZOE 1.4 · Design 20 · EINE Markenstelle fuer normale React-Seiten (Login, 404 usw.).
// Gleiche Zuordnung wie im ZOE-Bundle (brandFor): DE = /brand/zoe-de.webp,
// FR = /brand/zoe-fr.webp, beide bytegleich zum Original.
//
// Regeln aus Update 1.1:
//   * Vor der Anmeldung das zuletzt gewaehlte Land, sonst DE (nur localStorage, keine Daten).
//   * Bis das Land feststeht, bleibt der Platz leer: nie kurz die falsche Marke zeigen.
//   * Kein Filter, keine Umfaerbung, kein Beschnitt (object-fit: contain, quadratisch).
//   * Ladefehler: Platz leer halten und in der Konsole melden, keine Ersatzmarke.

import { useEffect, useState } from "react";
import { brandFor, readRegion, type BrandMarket } from "@/lib/zoe-ui/brand";

interface Props {
  /** feste Marke (z. B. bei Kampagnen-Links); ohne Angabe: zuletzt gewaehltes Land */
  market?: BrandMarket;
  /** Kantenlaenge in px (quadratisch) */
  size?: number;
  className?: string;
}

export function BrandLogo({ market, size = 96, className = "" }: Props) {
  const [chosen, setChosen] = useState<BrandMarket | null>(market ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (market) {
      setChosen(market);
      return;
    }
    setChosen(readRegion(typeof window === "undefined" ? null : window.localStorage));
  }, [market]);

  const box = { width: size, height: size };
  if (!chosen || failed) {
    return <span aria-hidden className={`inline-block ${className}`} style={box} data-zoe-brand="leer" />;
  }
  const { src, alt } = brandFor(chosen);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      className={className}
      style={{ ...box, objectFit: "contain" }}
      data-zoe-market={chosen}
      onError={() => {
        console.error("ZOE-Logo konnte nicht geladen werden:", src);
        setFailed(true);
      }}
    />
  );
}
