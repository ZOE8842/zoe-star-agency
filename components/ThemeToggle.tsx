"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const [mounted, setMounted] = useState(false);
  const { theme, setTheme, resolvedTheme } = useTheme();
  // Komplettcheck 97 S1 / Codex out67: Auf Seiten, die den App-Modus übernehmen (ZoeColorScope, Markierung
  // data-zoe-color-scope), schaltet der Schalter den App-Modus (zoe.color.v1) statt der Website-Einstellung.
  // Sonst hätte der Klick dort keine sichtbare Wirkung und die Website-Einstellung würde unbemerkt geändert.
  const [appMode, setAppMode] = useState<"light" | "dark" | null>(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const read = (e?: Event) => {
      if (document.documentElement.getAttribute("data-zoe-color-scope") !== "1") { setAppMode(null); return; }
      // Modus aus dem Ereignis hat Vorrang (gesperrter Speicher), sonst aus zoe.color.v1
      const d = (e as CustomEvent<{ mode?: string }> | undefined)?.detail?.mode;
      let m: "light" | "dark" = "light";
      if (d === "light" || d === "dark") m = d;
      else { try { m = window.localStorage.getItem("zoe.color.v1") === "black" ? "dark" : "light"; } catch { m = "light"; } }
      setAppMode(m);
    };
    read();
    window.addEventListener("zoe-color", read);
    window.addEventListener("storage", read);
    return () => { window.removeEventListener("zoe-color", read); window.removeEventListener("storage", read); };
  }, []);

  // SSR-Stub damit kein Flash entsteht
  if (!mounted) {
    return <div className={`w-8 h-8 ${className}`} aria-hidden="true" />;
  }

  const current = appMode ?? ((theme === "system" ? resolvedTheme : theme) || "dark");
  const next = current === "dark" ? "light" : "dark";

  return (
    <button
      type="button"
      onClick={() => {
        if (appMode) {
          try { window.localStorage.setItem("zoe.color.v1", next === "dark" ? "black" : "white"); } catch {}
          window.dispatchEvent(new CustomEvent("zoe-color", { detail: { mode: next } }));
          return;
        }
        setTheme(next);
      }}
      aria-label={current === "dark" ? "Auf Light-Mode wechseln" : "Auf Dark-Mode wechseln"}
      title={current === "dark" ? "Light-Mode" : "Dark-Mode"}
      className={`inline-flex items-center justify-center w-9 h-9 rounded-full border border-champagne/30 hover:border-champagne text-champagne transition ${className}`}
    >
      {current === "dark" ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </button>
  );
}
