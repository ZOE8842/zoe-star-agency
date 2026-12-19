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

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ZOE_AREAS, ZOE_CLASSIC_ADMIN, zoeAreaOf } from "@/lib/zoe-ui/entry";

export function ZoeSwitch() {
  const active = zoeAreaOf(usePathname() ?? "");
  // Planung hat keine feste ZOE-Seitenleiste -> kein Innenabstand links
  const onZoe = active !== "admin" && active !== "planung";
  return (
    <nav
      aria-label="ZOE Bereiche"
      className={
        "flex items-center gap-1.5 border-b border-[#e4e6ed] bg-white px-3 py-2 text-sm font-semibold text-[#555969] " +
        (onZoe ? "min-[996px]:pl-[238px]" : "")
      }
    >
      {/* Klassische Adminuebersicht: harte Navigation, damit die Seite frisch und
          ohne Shadow-DOM-Reste der ZOE-Oberflaeche laedt */}
      <a
        href={ZOE_CLASSIC_ADMIN}
        aria-current={active === "admin" ? "page" : undefined}
        className={
          "mr-auto flex h-10 items-center gap-1 rounded-[10px] px-2.5 text-[#6045d9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff] " +
          (active === "admin" ? "bg-[#f0edff]" : "hover:bg-[#f0edff]")
        }
      >
        {onZoe && <span aria-hidden>←</span>} Admin
      </a>
      {ZOE_AREAS.map((a) => (
        <Link
          key={a.id}
          href={a.href}
          prefetch={false}
          aria-current={a.id === active ? "page" : undefined}
          className={
            "flex h-10 min-w-[64px] items-center justify-center rounded-[10px] px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff] " +
            (a.id === active ? "bg-[#f0edff] text-[#6045d9]" : "hover:bg-[#f7f8fb]")
          }
        >
          {a.label}
        </Link>
      ))}
    </nav>
  );
}
