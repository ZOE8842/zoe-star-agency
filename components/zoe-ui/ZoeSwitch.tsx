// GELB 1 · gemeinsame Leiste fuer die drei ZOE-Bereiche im Admin (19.12.2026).
//
// Zeigt "Admin" (Rueckweg zur Adminuebersicht) und die Bereiche Heute, LIVE und
// Scout. Reine Server-Komponente ohne Daten: die Zielseiten pruefen den Zugriff
// selbst (requireAdmin + portal_is_allowed_admin). Die Leiste wird nur nach
// bestandener Pruefung gerendert.
//
// Lage: im normalen Fluss ueber der ZOE-Oberflaeche. Ab 996 px liegt links die
// feste Seitenleiste der ZOE-Oberflaeche (bis 222 px breit, position:fixed);
// deshalb dort Innenabstand links, damit nichts verdeckt wird. Unter 996 px
// nutzt die ZOE-Oberflaeche unten eine feste Navigation, die Leiste bleibt oben.

import Link from "next/link";

export type ZoeArea = "today" | "live" | "scout";

const AREAS: readonly { id: ZoeArea; href: string; label: string }[] = [
  { id: "today", href: "/portal/admin/zoe/heute", label: "Heute" },
  { id: "live", href: "/portal/admin/zoe", label: "LIVE" },
  { id: "scout", href: "/portal/admin/scout", label: "Scout" },
];

export function ZoeSwitch({ active }: { active: ZoeArea }) {
  return (
    <nav
      aria-label="ZOE Bereiche"
      className="flex items-center gap-1.5 border-b border-[#e4e6ed] bg-white px-3 py-2 text-sm font-semibold text-[#555969] min-[996px]:pl-[238px]"
    >
      {/* Rueckweg: harte Navigation, damit die Adminseite frisch und ohne Shadow-DOM-Reste laedt */}
      <a
        href="/portal/admin"
        className="mr-auto flex h-10 items-center gap-1 rounded-[10px] px-2.5 text-[#6045d9] hover:bg-[#f0edff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff]"
      >
        <span aria-hidden>←</span> Admin
      </a>
      {AREAS.map((a) => (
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
