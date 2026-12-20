"use client";

// ZOE-UI 1.0 · Next-Client-Wrapper (aus der Designuebergabe ZOE-UI-1.0/ZoeOverlay.tsx,
// gegen Next 16 / React 19 angepasst).
// Laedt /zoe-ui/zoe.js (gebaut aus vendor/zoe-ui, siehe vendor/zoe-ui/build.cjs)
// und haengt die Oberflaeche per Shadow DOM in einen Container.
// Aenderungen gegenueber dem Original:
//   * Typen aus lib/zoe-ui/model.ts (ein Vertrag fuer Server und Browser)
//   * optionales logo (ZOE-Patch P2) wird an mount() durchgereicht
//   * Fehlertexte deutsch, kein Rueckgriff auf Demo-Daten

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import type { ZoeMarket, ZoeProfile, ZoeRequest, ZoeResponse, ZoeStatus, ZoeView } from "@/lib/zoe-ui/model";

type Player = (host: HTMLElement, profile: ZoeProfile) => () => void;

export type ZoeAdapter = {
  query(input: ZoeRequest): Promise<ZoeResponse>;
  decide(input: { id: string; state: ZoeStatus; version: number; confirm?: string }): Promise<{ revision: number; previous: ZoeStatus }>;
  // ZOE 1.4: eigene Admin-Aktion "global deaktivieren" (nur Masterliste, mit Begruendung)
  global?(input: { id: string; action: "deactivate"; version: number; confirm: string; reason: string }): Promise<{ revision: number; previous: ZoeStatus }>;
  subscribe?(invalidate: () => void): () => void;
  // ZOE-Patch P6: ab diesem Alter des letzten erfolgreichen Abrufs "Stand veraltet", LIVE "unklar"
  staleAfterMs?: number;
  // Server-authorized playback only. Never send a TikTok session or source URL to the client.
  openScoutStream?(request: {market: ZoeMarket; creator: string; room: string; signal: AbortSignal}):
    Promise<{stream: MediaStream; release: () => void} | null>;
  attachPreview?: Player;
  attachTile?: Player;
  readSlots?(id: string): Promise<string[]>;
  saveSlots?(id: string, slots: string[]): Promise<void>;
};

// ZOE 1.1: Marke kommt im Bundle aus brand.js (logo(market)), kein logo-Pfad mehr.
// links = Rueckwege (klassischer Admin, Scout), onMarket = Land speichern.
export type ZoeLink = { href: string; label: string; sub?: string; icon?: string };
type MountOptions = {
  roomTest?: boolean;
  start: ZoeView;
  market: ZoeMarket;
  links?: ZoeLink[];
  onMarket?: (market: ZoeMarket) => void;
};
type UI = { mount: (node: HTMLElement, adapter: ZoeAdapter, opts: MountOptions) => { destroy: () => void } };

// GELB 1: zoe.js und scout-1.1.js setzen beide window.ZoeUI. Beim Wechsel
// Heute/LIVE <-> Scout ohne Neuladen zeigt das globale Objekt auf das zuletzt
// geladene Bundle. Deshalb den eigenen mount direkt nach dem ersten Laden merken
// (onLoad laeuft unmittelbar nach der Ausfuehrung dieses Skripts).
let ownUI: UI | undefined;

export function ZoeOverlay({
  adapter,
  start = "live",
  market = "DE",
  links,
  onMarket,
}: {
  adapter: ZoeAdapter;
  start?: ZoeView;
  market?: ZoeMarket;
  links?: ZoeLink[];
  onMarket?: (market: ZoeMarket) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    if (status !== "ready" || !element.current) return;
    const ui = ownUI;
    // ohne eigenes Bundle lieber Fehlertext als die falsche Oberflaeche
    if (!ui) return setStatus("error");
    // Only the existing ZOE admin route has the Backstage frame policy.
    const instance = ui.mount(element.current, adapter, { start, market, links, onMarket, roomTest: /^\/portal\/admin\/zoe(?:\/|$)/.test(window.location.pathname) && (process.env.NEXT_PUBLIC_VERCEL_ENV === "preview" || window.location.origin === "https://www.zoe-star.de") });
    // ZOE 1.5: eigenes Menue steht -> natives Ersatzmenue (ZoeSwitch) ausblenden
    document.documentElement.dataset.zoeUi = "ready";
    return () => {
      delete document.documentElement.dataset.zoeUi;
      instance.destroy();
    };
  }, [status, adapter, start, market, links, onMarket]);

  return (
    <>
      <Script
        src="/zoe-ui/zoe.js?v=20-gesamt-2"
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
      <div ref={element} data-zoe-overlay="" />
    </>
  );
}
