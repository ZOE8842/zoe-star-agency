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
// Codex out67 NIEDRIG: wirft getItem, gilt wie im Effekt hell.
// Codex out68 NIEDRIG: das frühe Skript setzt KEINE Markierung mehr; nur die montierte Komponente (mit Aufräumen).
export const EARLY_SCRIPT = "(function(){var r=document.documentElement;function s(m){r.classList.remove('light','dark');r.classList.add(m);r.style.colorScheme=m}"
  + "try{s(localStorage.getItem('zoe.color.v1')==='black'?'dark':'light')}catch(e){try{s('light')}catch(_){}}})()";

export function ZoeColorScope() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = (e?: Event) => {
      // Codex NIEDRIG: Modus aus dem Ereignis des Schalters (auch bei gesperrtem Speicher), sonst aus zoe.color.v1
      const d = (e as CustomEvent<{ mode?: string }> | undefined)?.detail?.mode;
      const m = d === "light" || d === "dark" ? d : appMode(() => window.localStorage.getItem(KEY));
      // Codex out68: Klasse und colorScheme immer gemeinsam setzen (keine frühe Rückkehr). Gleiche Werte
      // ändern das class-Attribut nicht, der Beobachter löst dadurch nicht erneut aus.
      root.classList.toggle("light", m === "light");
      root.classList.toggle("dark", m === "dark");
      root.style.colorScheme = m;
    };
    // Codex out67 MITTEL: Markierung fuer den Website-Schalter (ThemeToggle schaltet hier den App-Modus)
    root.setAttribute("data-zoe-color-scope", "1");
    apply();
    // next-themes setzt die Klasse bei eigenen Änderungen neu; der App-Modus bleibt auf dieser Seite maßgeblich
    let zuletzt: Event | undefined;
    const onColor = (e: Event) => { zuletzt = e; apply(e); };
    // next-themes setzt die Klasse zurück: zuletzt gewählten Modus beibehalten
    const watch = typeof MutationObserver === "function" ? new MutationObserver(() => apply(zuletzt)) : null;
    watch?.observe(root, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("zoe-color", onColor);
    // Codex out68 MITTEL: Änderung aus einem anderen Tab gilt; der zuletzt gewählte Modus dieses Tabs wird verworfen
    const onStorage = (e: StorageEvent) => { if (e.key !== null && e.key !== KEY) return; zuletzt = undefined; apply(); };
    window.addEventListener("storage", onStorage);
    return () => {
      watch?.disconnect();
      root.removeAttribute("data-zoe-color-scope");
      window.removeEventListener("zoe-color", onColor);
      window.removeEventListener("storage", onStorage);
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
