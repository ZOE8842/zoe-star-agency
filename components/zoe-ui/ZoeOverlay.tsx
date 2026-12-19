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
  decide(input: { id: string; state: ZoeStatus; version: number }): Promise<{ revision: number; previous: ZoeStatus }>;
  subscribe?(invalidate: () => void): () => void;
  // ZOE-Patch P6: ab diesem Alter des letzten erfolgreichen Abrufs "Stand veraltet", LIVE "unklar"
  staleAfterMs?: number;
  attachPreview?: Player;
  attachTile?: Player;
  readSlots?(id: string): Promise<string[]>;
  saveSlots?(id: string, slots: string[]): Promise<void>;
};

type MountOptions = { start: ZoeView; market: ZoeMarket; logo?: string };
type UI = { mount: (node: HTMLElement, adapter: ZoeAdapter, opts: MountOptions) => { destroy: () => void } };

export function ZoeOverlay({
  adapter,
  start = "live",
  market = "DE",
  logo,
}: {
  adapter: ZoeAdapter;
  start?: ZoeView;
  market?: ZoeMarket;
  logo?: string;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const ui = (window as Window & { ZoeUI?: UI }).ZoeUI;
    if (status !== "ready" || !element.current || !ui) return;
    const instance = ui.mount(element.current, adapter, { start, market, logo });
    return () => instance.destroy();
  }, [status, adapter, start, market, logo]);

  return (
    <>
      <Script
        src="/zoe-ui/zoe.js"
        strategy="afterInteractive"
        onReady={() => setStatus("ready")}
        onError={() => setStatus("error")}
      />
      {status === "error" && (
        <p role="alert" style={{ padding: 16 }}>
          Die ZOE-Oberfläche konnte nicht geladen werden.
        </p>
      )}
      <div ref={element} />
    </>
  );
}
