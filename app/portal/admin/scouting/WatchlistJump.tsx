"use client";

import { useEffect } from "react";

// Der Link aus ZOE kann vor dem gestreamten Seiteninhalt eintreffen.
// Nur diesen Anker nachführen, bis jemand selbst die Seite bedient.
export function WatchlistJump() {
  useEffect(() => {
    const target = document.getElementById("supporter-watchlist");
    if (!target) return;
    const header = document.querySelector<HTMLElement>("header.sticky");
    let frame = 0;
    let active = false;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);

    function schedule() {
      if (!active || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!target?.isConnected || location.hash !== "#" + target.id) return;
        // PortalNav ist sticky bei top:0. Seine Höhe enthält bereits die Safe Area.
        const height = header?.getBoundingClientRect().height;
        if (height) target.style.scrollMarginTop = Math.ceil(height + 12) + "px";
        target.scrollIntoView({ block: "start", behavior: "instant" });
      });
    }

    function stop() {
      active = false;
      cancelAnimationFrame(frame);
      frame = 0;
      observer?.disconnect();
    }

    function start() {
      stop();
      if (!target || location.hash !== "#" + target.id) return;
      active = true;
      if (header) observer?.observe(header, { box: "border-box" });
      observer?.observe(target.closest("main") ?? target);
      schedule();
    }

    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"];
    for (const event of inputs) window.addEventListener(event, stop, { passive: true, capture: true });
    window.addEventListener("hashchange", start);
    window.addEventListener("load", schedule);
    window.addEventListener("resize", schedule);
    start();
    return () => {
      stop();
      for (const event of inputs) window.removeEventListener(event, stop, true);
      window.removeEventListener("hashchange", start);
      window.removeEventListener("load", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
  return null;
}
