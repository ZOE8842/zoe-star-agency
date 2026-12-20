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
// Mobil (unter sm) als natives Bereichsmenü, auch ohne geladenes JavaScript.
// Integration 1.4: Akademie (07) hat ebenfalls keine eigene ZOE-Navigation.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ZOE_AREAS, ZOE_CLASSIC_ADMIN, ZOE_START, zoeAreaOf, type ZoeArea } from "@/lib/zoe-ui/entry";
import styles from "./ZoeSwitch.module.css";

export function ZoeSwitch() {
  const menu = useRef<HTMLDetailsElement>(null);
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
  useEffect(() => {
    if (menu.current) menu.current.open = false;
    try { setDark(window.localStorage.getItem("zoe.color.v1") === "black"); } catch {}
  }, [active]);
  // ZOE 1.5 (Mobil zuerst): Heute/LIVE/Scout bekommen ein natives Menue aus der
  // Serverausgabe. Es ist ohne JavaScript bedienbar (details/summary, echte Links)
  // und verschwindet erst, wenn die ZOE-Oberflaeche gemountet ist und ihr eigenes
  // Menue zeigt (html[data-zoe-ui="ready"], gesetzt in ZoeOverlay). Haengt der
  // Datenabruf oder ist das Skript blockiert, bleibt dieses Menue stehen.
  if (active !== "admin" && active !== "planung" && active !== "akademie" && active !== "finanzen") return <ZoeNativeMenu active={active} />;
  const selected = dark ? "bg-white text-black" : "bg-[#f0edff] text-[#6045d9]";
  const idle = dark ? "hover:bg-neutral-800" : "hover:bg-[#f7f8fb]";
  return (
    <>
    <details ref={menu} className={"sm:hidden " + (dark ? "bg-neutral-950 text-white" : "bg-white text-neutral-900")}
      style={{paddingTop:"env(safe-area-inset-top, 0px)",paddingInline:"12px"}}
      onKeyDown={(e) => {if (e.key === "Escape") {e.currentTarget.open=false;e.currentTarget.querySelector("summary")?.focus();}}}>
      <summary className="flex min-h-12 cursor-pointer items-center gap-3 font-semibold" aria-label="Bereichsmenü">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18"/></svg>
        Menü · {ZOE_AREAS.find(a=>a.id===active)?.label ?? "Admin"}
      </summary>
      <nav aria-label="ZOE Bereiche mobil" onClick={()=>{if(menu.current)menu.current.open=false;}}>
        {[{id:"admin",label:"Klassischer Admin",href:ZOE_CLASSIC_ADMIN}, ...ZOE_AREAS].map(a=>(
          <a key={a.id} href={a.href} aria-current={a.id===active?"page":undefined}
            className={"flex min-h-12 items-center rounded-lg px-3 text-base " + (a.id===active ? selected : idle)}>{a.label}</a>
        ))}
      </nav>
    </details>
    <nav
      aria-label="ZOE Bereiche"
      className={
        "hidden sm:flex flex-wrap items-center gap-0.5 border-b px-1 py-1 text-[12px] font-semibold sm:gap-1.5 sm:px-3 sm:py-2 sm:text-sm " +
        (dark ? "border-neutral-700 bg-neutral-950 text-white" : "border-[#e4e6ed] bg-white text-[#555969]")
      }
    >
      {/* Klassische Adminuebersicht: harte Navigation, damit die Seite frisch und
          ohne Shadow-DOM-Reste der ZOE-Oberflaeche laedt */}
      <a
        href={ZOE_CLASSIC_ADMIN}
        aria-current={active === "admin" ? "page" : undefined}
        className={
          "sm:mr-auto flex h-11 items-center gap-1 rounded-[10px] px-1 sm:h-10 sm:px-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff] " +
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
            "flex h-11 items-center justify-center rounded-[10px] px-1 sm:h-10 sm:min-w-[64px] sm:px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8681ff] " +
            (a.id === active ? selected : idle)
          }
        >
          {a.label}
        </Link>
      ))}
    </nav>
    </>
  );
}

// Bezeichnungen wie in der ZOE-Oberflaeche (Dashboard statt "Heute", 1.5)
const NATIVE_LABEL: Partial<Record<ZoeArea, string>> = {
  today: "Dashboard",
  live: "Meine Creator · LIVE",
  scout: "Scout · Einladbarkeit",
  planung: "Push-Planung",
};

function ZoeNativeMenu({ active }: { active: ZoeArea }) {
  return (
    <div className={styles.bar} data-zoe-native="">
      <details className={styles.menu}>
        {/* Burger links oben, 44 px, ohne JavaScript bedienbar */}
        <summary aria-label="Menü öffnen" className={styles.burger}>
          <span aria-hidden className={styles.lines}>
            <i />
            <i />
            <i />
          </span>
          Menü
        </summary>
        <nav aria-label="ZOE★ Bereiche" className={styles.list}>
          {ZOE_AREAS.map((a) => (
            <a key={a.id} href={a.href} aria-current={a.id === active ? "page" : undefined}>
              {NATIVE_LABEL[a.id] ?? a.label}
            </a>
          ))}
          <a href={ZOE_CLASSIC_ADMIN}>Klassischer Admin</a>
        </nav>
      </details>
      {/* Logo-Text fuehrt immer zurueck zum Dashboard */}
      <a href={ZOE_START} className={styles.home}>
        ZOE★ Dashboard
      </a>
    </div>
  );
}
