"use client";

// GELB 1 · gemeinsame Leiste fuer den Adminbereich (19.12.2026).
//
// Zeigt "Admin" (klassische Adminuebersicht) und die Bereiche Heute, LIVE,
// Scout und Planung. Gerendert wird sie in app/portal/admin/layout.tsx, und
// zwar nur fuer den freigegebenen Admin (angemeldet + portal_is_allowed_admin).
// Die Zielseiten pruefen den Zugriff zusaetzlich selbst.
//
// ZOE 1.1 (19.12.2026): Heute, LIVE und Scout haben eine eigene Kopfzeile und
// Navigation mit dem Rueckweg "Klassischer Admin" (Seitenleiste und "Mehr").
// Dort erscheint diese Leiste nicht mehr (keine doppelte Leiste).
//
// Integration 1.4 (20.12.2026): Die Planung (Paket 1.3) hat keine eigene
// ZOE-Navigation. Deshalb erscheint die Leiste auf den klassischen Adminseiten
// UND auf der Planung. Dort folgt sie dem Dunkelmodus der Planung
// (localStorage zoe.color.v1, Ereignis "zoe-color").

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ZOE_AREAS, ZOE_CLASSIC_ADMIN, zoeAreaOf } from "@/lib/zoe-ui/entry";

export function ZoeSwitch() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    // Gleicher Schluessel wie ZOE 1.1 (brand.js) und PlanungStart
    const sync = () => {
      try { setDark(window.localStorage.getItem("zoe.color.v1") === "black"); } catch {}
    };
    sync();
    window.addEventListener("zoe-color", sync);
    return () => window.removeEventListener("zoe-color", sync);
  }, []);
  const active = zoeAreaOf(usePathname() ?? "");
  // Nur klassische Adminseiten und Planung; Heute/LIVE/Scout haben eigene Navigation
  if (active !== "admin" && active !== "planung") return null;
  const selected = dark ? "bg-white text-black" : "bg-[#f0edff] text-[#6045d9]";
  const idle = dark ? "hover:bg-neutral-800" : "hover:bg-[#f7f8fb]";
  return (
    <nav
      aria-label="ZOE Bereiche"
      className={
        "flex items-center gap-1.5 border-b px-3 py-2 text-sm font-semibold " +
        (dark ? "border-neutral-700 bg-neutral-950 text-white" : "border-[#e4e6ed] bg-white text-[#555969]")
      }
    >
      {/* Klassische Adminuebersicht: harte Navigation, damit die Seite frisch und
          ohne Shadow-DOM-Reste der ZOE-Oberflaeche laedt */}
      <a
        href={ZOE_CLASSIC_ADMIN}
        aria-current={active === "admin" ? "page" : undefined}
        className={
          "mr-auto flex h-10 items-center gap-1 rounded-[10px] px-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff] " +
          (active === "admin" ? selected : idle)
        }
      >
        Admin
      </a>
      {ZOE_AREAS.map((a) => (
        <Link
          key={a.id}
          href={a.href}
          prefetch={false}
          aria-current={a.id === active ? "page" : undefined}
          className={
            "flex h-10 min-w-[64px] items-center justify-center rounded-[10px] px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff] " +
            (a.id === active ? selected : idle)
          }
        >
          {a.label}
        </Link>
      ))}
    </nav>
  );
}
