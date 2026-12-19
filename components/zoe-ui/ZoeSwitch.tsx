"use client";

// GELB 1 · gemeinsame Leiste fuer den Adminbereich (19.12.2026).
//
// Zeigt "Admin" (klassische Adminuebersicht) und die Bereiche Heute, LIVE und
// Scout. Gerendert wird sie in app/portal/admin/layout.tsx, und zwar nur fuer
// den freigegebenen Admin (angemeldet + portal_is_allowed_admin). Die
// Zielseiten pruefen den Zugriff zusaetzlich selbst.
//
// ZOE 1.1 (19.12.2026): Heute, LIVE und Scout haben eine eigene Kopfzeile und
// Navigation mit dem Rueckweg "Klassischer Admin" (Seitenleiste und "Mehr").
// Dort erscheint diese Leiste nicht mehr (keine doppelte Leiste). Sie bleibt
// nur auf den klassischen Adminseiten als Weg zu den ZOE-Bereichen.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ZOE_AREAS, ZOE_CLASSIC_ADMIN, zoeAreaOf } from "@/lib/zoe-ui/entry";

export function ZoeSwitch() {
  const active = zoeAreaOf(usePathname() ?? "");
  if (active !== "admin") return null;
  return (
    <nav
      aria-label="ZOE Bereiche"
      className="flex items-center gap-1.5 border-b border-[#e4e6ed] bg-white px-3 py-2 text-sm font-semibold text-[#555969]"
    >
      {/* Klassische Adminuebersicht: harte Navigation, damit die Seite frisch und
          ohne Shadow-DOM-Reste der ZOE-Oberflaeche laedt */}
      <a
        href={ZOE_CLASSIC_ADMIN}
        aria-current="page"
        className="mr-auto flex h-10 items-center gap-1 rounded-[10px] bg-[#f0edff] px-2.5 text-[#6045d9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff]"
      >
        Admin
      </a>
      {ZOE_AREAS.map((a) => (
        <Link
          key={a.id}
          href={a.href}
          prefetch={false}
          className="flex h-10 min-w-[64px] items-center justify-center rounded-[10px] px-3 hover:bg-[#f7f8fb] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff]"
        >
          {a.label}
        </Link>
      ))}
    </nav>
  );
}
