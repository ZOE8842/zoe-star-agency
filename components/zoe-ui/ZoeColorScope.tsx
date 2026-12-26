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

export function ZoeColorScope() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const vorher = { light: root.classList.contains("light"), dark: root.classList.contains("dark"), scheme: root.style.colorScheme };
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
      root.classList.toggle("light", vorher.light);
      root.classList.toggle("dark", vorher.dark);
      root.style.colorScheme = vorher.scheme;
    };
  }, []);
  return null;
}
