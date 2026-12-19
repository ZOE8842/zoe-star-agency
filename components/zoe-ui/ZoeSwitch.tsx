"use client";

// GELB 1 · gemeinsame Leiste fuer den Adminbereich (19.12.2026).
//
// Zeigt "Admin" (klassische Adminuebersicht) und die Bereiche Heute, LIVE und
// Scout. Gerendert wird sie in app/portal/admin/layout.tsx, und zwar nur fuer
// den freigegebenen Admin (angemeldet + portal_is_allowed_admin). Die
// Zielseiten pruefen den Zugriff zusaetzlich selbst.
//
// Lage: im normalen Fluss oben. Auf den ZOE-Seiten liegt ab 996 px links die
// feste Seitenleiste der ZOE-Oberflaeche (bis 222 px breit, position:fixed);
// dort deshalb Innenabstand links, damit nichts verdeckt wird. Unter 996 px
// nutzt die ZOE-Oberflaeche unten eine feste Navigation, die Leiste bleibt oben.

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ZOE_AREAS, ZOE_CLASSIC_ADMIN, zoeAreaOf } from "@/lib/zoe-ui/entry";

export function ZoeSwitch() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const sync = () => {
      try { setDark(window.localStorage.getItem("zoe.color.v1") === "black"); } catch {}
    };
    sync();
    window.addEventListener("zoe-color", sync);
    return () => window.removeEventListener("zoe-color", sync);
  }, []);
  const selected = dark ? "bg-white text-black" : "bg-neutral-900 text-white";
  const idle = dark ? "hover:bg-neutral-800" : "hover:bg-neutral-100";
  const active = zoeAreaOf(usePathname() ?? "");
  // Planung hat keine feste ZOE-Seitenleiste -> kein Innenabstand links
  const onZoe = active !== "admin" && active !== "planung";
  return (
    <nav
      aria-label="ZOE Bereiche"
      className={
        "flex items-center justify-between gap-0.5 border-b px-1 py-1 text-[12px] sm:px-3 sm:text-sm font-semibold " +
        (dark ? "border-neutral-700 bg-neutral-950 text-white " : "border-neutral-300 bg-white text-neutral-700 ") +
        (onZoe ? "min-[996px]:pl-[238px]" : "")
      }
    >
      {/* Klassische Adminuebersicht: harte Navigation, damit die Seite frisch und
          ohne Shadow-DOM-Reste der ZOE-Oberflaeche laedt */}
      <a
        href={ZOE_CLASSIC_ADMIN}
        aria-current={active === "admin" ? "page" : undefined}
        className={
          "sm:mr-auto flex h-11 items-center gap-1 rounded-lg px-1 sm:px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff] " +
          (active === "admin" ? selected : idle)
        }
      >
        {onZoe && <span aria-hidden className="hidden sm:inline">←</span>} Admin
      </a>
      {ZOE_AREAS.map((a) => (
        <Link
          key={a.id}
          href={a.href}
          prefetch={false}
          aria-current={a.id === active ? "page" : undefined}
          className={
            "flex h-11 items-center justify-center rounded-lg px-1 sm:px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff] " +
            (a.id === active ? selected : idle)
          }
        >
          {a.label}
        </Link>
      ))}
    </nav>
  );
}
