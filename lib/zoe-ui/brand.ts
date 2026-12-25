// ZOE 1.1 · Marke und Darstellung fuer normale React-Seiten (19.12.2026, Aura).
//
// Gleiche Zuordnung wie vendor/zoe-ui/src/brand.js (aus brand.mjs der Uebergabe):
// Keine Imports, damit Tests die Datei ohne Build laden koennen.
// Originale (bytegleich, z. B. fuer App-Icons): ORIGINAL_SRC.

export type BrandMarket = "DE" | "FR";
export type BrandMode = "white" | "black";

const MAP: Readonly<Record<BrandMarket, { src: string; alt: string }>> = Object.freeze({
  // Webversionen aus den beiden Original-PNGs von Nesip.
  DE: { src: "/brand/zoe-de-161.webp", alt: "ZOE★ Star Agency" },
  FR: { src: "/brand/zoe-fr-161.webp", alt: "ZOE★ Star France" },
});

// Wirft bei unbekanntem Markt: nie eine fremde oder Ersatzmarke anzeigen.
export function brandFor(market: string): { src: string; alt: string } {
  if (!Object.prototype.hasOwnProperty.call(MAP, market)) throw new Error("ZOE market required");
  return { ...MAP[market as BrandMarket] };
}

// Gleicher Schluessel wie brand.mjs
export const COLOR_KEY = "zoe.color.v1";

export function parseMode(v: unknown): BrandMode {
  return v === "black" ? "black" : "white";
}

// Land wird getrennt vom Modus gespeichert (Cookie wie RegionMemory, Pfad /portal/admin).
export function regionCookie(market: BrandMarket, secure: boolean): string {
  return `zoe_admin_region=${market}; path=/portal/admin; max-age=31536000; samesite=lax${secure ? "; secure" : ""}`;
}

// ZOE 1.4 (Design 20): zuletzt gewaehltes Land auch VOR der Anmeldung kennen.
// Das Cookie gilt nur unter /portal/admin; die Login-Seite liegt unter /portal/login.
// Deshalb zusaetzlich im localStorage (nur "DE"/"FR", keine geschuetzten Daten).
export const REGION_KEY = "zoe.region.v1";

export function parseRegion(v: unknown): BrandMarket {
  return v === "FR" ? "FR" : "DE";
}

// Einige Browser sperren schon den Zugriff auf window.localStorage, noch vor getItem/setItem.
function regionStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function rememberRegion(market: BrandMarket, storage: Pick<Storage, "setItem"> | null = regionStorage()): void {
  try {
    storage?.setItem(REGION_KEY, market);
  } catch {
    // privater Modus o. Ae.: Land bleibt beim Vorschlag DE
  }
}

export function readRegion(storage: Pick<Storage, "getItem"> | null = regionStorage()): BrandMarket {
  try {
    return parseRegion(storage?.getItem(REGION_KEY));
  } catch {
    return "DE";
  }
}

// Originalbilder aus Update 1.1 (bytegleich). Die Anzeige nutzt die Motive ohne Rahmen.
export const ORIGINAL_SRC: Readonly<Record<BrandMarket, string>> = Object.freeze({
  DE: "/brand/zoe-de.webp",
  FR: "/brand/zoe-fr.webp",
});
