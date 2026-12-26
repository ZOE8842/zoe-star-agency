"use client";

// ZOE Scout 1.1 · Next-Client-Wrapper (aus der Uebergabe ZOE-Scout-1.1/ZoeOverlay.tsx).
// Laedt /zoe-ui/scout-1.1.js (gebaut aus vendor/scout-1.1, siehe vendor/scout-1.1/build.cjs)
// und haengt die Oberflaeche per Shadow DOM in einen Container.
// Einbau-Anpassungen gegenueber dem Original:
//   * Typen aus lib/scout/types.ts (ein Vertrag fuer Server und Browser)
//   * doppelter React-Import zusammengefasst, Fehlertext mit Abstand
// Kein Demo-Rueckgriff, kein Browser-Speicher, keine Player-Hooks gesetzt.
//
// Videofrage (Stand 19.12.2026, nur dokumentiert): Es gibt keinen offiziellen,
// freigegebenen LIVE-Player. Der dokumentierte TikTok-Embed-Player
// (developers.tiktok.com/docs/en/embed-player) zeigt Beitraege und Playlists, keine
// LIVE-Raeume. Deshalb: Kachel "Vorschau fehlt", Profilbild nur aus freigegebener
// HTTPS-Quelle (derzeit keine → Initialen), im Profil "In TikTok öffnen"
// (https://www.tiktok.com/@<handle>/live). Keine Stream-URLs uebernehmen, kein
// Weiterleiten ueber die Browser-Sitzung des Haupt-PCs. attachTile/attachPreview erst
// mit ausdruecklich freigegebener Quelle setzen (max. 4 sichtbare Kacheln).

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import type { ScoutMarket, ScoutView, ZoeAdapter } from "@/lib/scout/types";

export type { Request, Response, ZoeAdapter } from "@/lib/scout/types";

// ZOE 1.1: links = Rueckwege (ersetzt die zweite Leiste), onMarket = Land speichern.
// Einzige Browser-Ablage ist der Darstellungsmodus zoe.color.v1 (Vorgabe brand.mjs).
export type ScoutLink = { href: string; label: string; sub?: string; icon?: string };
type MountOpts = { roomTest?: boolean; start: ScoutView; market: ScoutMarket; links?: ScoutLink[]; onMarket?: (m: ScoutMarket) => void };
type UI = {
  mount: (node: HTMLElement, adapter: ZoeAdapter, opts: MountOpts) => { destroy: () => void };
};

// GELB 1: zoe.js (UI 1.0) und scout-1.1.js setzen beide window.ZoeUI. Beim
// Wechsel Scout <-> Heute/LIVE ohne Neuladen zeigt das globale Objekt auf das
// zuletzt geladene Bundle. Deshalb den eigenen mount direkt nach dem ersten
// Laden merken (onLoad laeuft unmittelbar nach der Ausfuehrung dieses Skripts).
let ownUI: UI | undefined;

export function ZoeOverlay({
  adapter,
  start = "live",
  market = "DE",
  links,
  onMarket,
}: {
  adapter: ZoeAdapter;
  start?: ScoutView;
  market?: ScoutMarket;
  links?: ScoutLink[];
  onMarket?: (m: ScoutMarket) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    if (status !== "ready" || !element.current) return;
    const ui = ownUI;
    // ohne eigenes Bundle lieber Fehlertext als die falsche Oberflaeche
    if (!ui) return setStatus("error");
    // ZOE 1.7: Einbettungstest nur in der Vercel-Vorschau (roomTest)
    const instance = ui.mount(element.current, adapter, { start, market, links, onMarket, roomTest: process.env.NEXT_PUBLIC_VERCEL_ENV === "preview" });
    // ZOE 1.5: eigenes Menue steht -> natives Ersatzmenue (ZoeSwitch) ausblenden
    document.documentElement.dataset.zoeUi = "ready";
    window.dispatchEvent(new Event("zoe:refresh-market"));
    return () => {
      delete document.documentElement.dataset.zoeUi;
      instance.destroy();
    };
  }, [status, adapter, start, market, links, onMarket]);

  return (
    <>
      <Script
        src="/zoe-ui/scout-1.1.js?v=23-komplettcheck"
        strategy="afterInteractive"
        onLoad={() => {
          ownUI = (window as Window & { ZoeUI?: UI }).ZoeUI;
        }}
        onReady={() => setStatus("ready")}
        onError={() => setStatus("error")}
      />
      {status === "error" && (
        <p role="alert" style={{ padding: 16 }}>
          Die ZOE-Oberfläche konnte nicht geladen werden.
        </p>
      )}
      <div ref={element} data-zoe-scout-overlay="" />
    </>
  );
}
