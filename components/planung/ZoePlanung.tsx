"use client";

// ZOE Planung 1.0 · Hülle für public/zoe-plan/zoe-plan.js (aus dem Übergabepaket,
// ZoePlanung.tsx). Ergänzt um "options" für die ZOE-Patches P2–P6
// (allowFR, texts, logo, savedText, note). Neue Props erzeugen einen frischen Mount.

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import type { PlanInput, SlotRow } from "@/lib/planung/core";

export type PlanSave = (key: string, times: SlotRow) => Promise<void>;
export interface PlanOptions {
  allowFR: boolean;
  logo?: string;
  savedText?: string;
  note?: string;
  locked?: boolean;      // ZOE-Patch P7: Liste fehlt/veraltet/leer -> Speichern/Export aus, keine Nullwerte
  lockedText?: string;
  texts?: Partial<Record<"DE" | "FR", { personal: string; followUp?: string; group?: string }>>;
}
type Mount = (node: HTMLDivElement, data: PlanInput & PlanOptions & { save: PlanSave }) => { destroy: () => void };

export default function ZoePlanung({ snapshot, save, options }: { snapshot: PlanInput; save: PlanSave; options: PlanOptions }) {
  const node = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  // ZOE 1.6.3: Hell/Dunkel wie in der Leiste (zoe.color.v1, Ereignis zoe-color)
  const [theme, setTheme] = useState<"white" | "black">("white");
  useEffect(() => {
    const sync = () => {
      try { setTheme(window.localStorage.getItem("zoe.color.v1") === "black" ? "black" : "white"); } catch {}
    };
    sync();
    window.addEventListener("zoe-color", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("zoe-color", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    if (!ready || !node.current) return;
    const api = (window as Window & { ZoePlan?: { mount: Mount } }).ZoePlan;
    if (!api) {
      setError(true);
      return;
    }
    const view = api.mount(node.current, { ...snapshot, ...options, plans: { ...snapshot.plans }, save });
    return () => view.destroy();
  }, [snapshot, save, options, ready]);
  return (
    <>
      <Script src="/zoe-plan/zoe-plan.js?v=163-design" onReady={() => setReady(true)} onError={() => setError(true)} />
      {error ? <p style={{ padding: 24 }}>Planung konnte nicht geladen werden.</p> : !ready ? <p style={{ padding: 24 }}>Planung wird geladen …</p> : null}
      <div ref={node} data-zoe-theme={theme} />
    </>
  );
}
