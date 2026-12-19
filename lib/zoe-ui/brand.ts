// ZOE 1.1 · Marke und Darstellung fuer normale React-Seiten (19.12.2026, Aura).
//
// Gleiche Zuordnung wie vendor/zoe-ui/src/brand.js (aus brand.mjs der Uebergabe):
// DE = /brand/zoe-de.webp (Gold), FR = /brand/zoe-fr.webp (Blau-Weiss-Rot).
// Beide Dateien liegen bytegleich zum ZIP unter public/brand/.
// Keine Imports, damit Tests die Datei ohne Build laden koennen.

export type BrandMarket = "DE" | "FR";
export type BrandMode = "white" | "black";

const MAP: Readonly<Record<BrandMarket, { src: string; alt: string }>> = Object.freeze({
  DE: { src: "/brand/zoe-de.webp", alt: "ZOE Star Agency" },
  FR: { src: "/brand/zoe-fr.webp", alt: "ZOE Star France" },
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
