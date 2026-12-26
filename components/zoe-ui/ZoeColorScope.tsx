"use client";

// Komplettcheck 97 S1: Die ZOE-App merkt sich Hell/Dunkel unter zoe.color.v1 (ohne Eintrag: hell, brand.js).
// Die Website nutzt next-themes mit eigenem Schlüssel (Standard: dunkel). Seiten, die aus der App heraus
// geöffnet werden (Scouting, Supporter-Liste), sprangen deshalb in die dunkle Optik.
// Diese Komponente übernimmt auf solchen Seiten den App-Modus für die Dauer des Besuchs. Die gespeicherte
// Website-Einstellung (next-themes) wird NICHT geändert, die öffentliche Website und andere Seiten bleiben, wie sie sind.

import { useLayoutEffect } from "react";

const KEY = "zoe.color.v1";

export function appMode(read: () => string | null): "light" | "dark" {
  try { return read() === "black" ? "dark" : "light"; } catch { return "light"; }
}

// Website-Modus wie next-themes ihn gerade sieht (Speicher "theme", nur lesen; system = Gerätevorgabe, sonst dunkel)
export function siteMode(read: () => string | null, prefersDark: () => boolean): "light" | "dark" {
  let t: string | null = null;
  try { t = read(); } catch { t = null; }
  if (t === "light" || t === "dark") return t;
  if (t === "system") { try { return prefersDark() ? "dark" : "light"; } catch { return "dark"; } }
  return "dark";
}

// Codex-P3: frühes Setzen beim Laden der Seite (vor React), damit kein heller/dunkler Blitz entsteht
export const EARLY_SCRIPT = "(function(){try{var m=localStorage.getItem('zoe.color.v1')==='black'?'dark':'light';"
  + "var r=document.documentElement;r.classList.remove('light','dark');r.classList.add(m);r.style.colorScheme=m}catch(e){}})()";

export function ZoeColorScope() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const m = appMode(() => window.localStorage.getItem(KEY));
      if (root.classList.contains(m) && !root.classList.contains(m === "light" ? "dark" : "light")) return;
      root.classList.toggle("light", m === "light");
      root.classList.toggle("dark", m === "dark");
      root.style.colorScheme = m;
    };
    apply();
    // next-themes setzt die Klasse bei eigenen Änderungen neu; der App-Modus bleibt auf dieser Seite maßgeblich
    const watch = typeof MutationObserver === "function" ? new MutationObserver(apply) : null;
    watch?.observe(root, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("zoe-color", apply);
    window.addEventListener("storage", apply);
    return () => {
      watch?.disconnect();
      window.removeEventListener("zoe-color", apply);
      window.removeEventListener("storage", apply);
      // Codex-P2: den aktuellen Website-Modus herstellen, nicht den Zustand vom Seitenaufruf
      const m = siteMode(() => window.localStorage.getItem("theme"),
        () => !!window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
      root.classList.toggle("light", m === "light");
      root.classList.toggle("dark", m === "dark");
      root.style.colorScheme = m;
    };
  }, []);
  return null;
}
