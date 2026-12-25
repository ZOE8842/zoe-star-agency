"use client";

// Scout-Bereich (SCOUTRECHTE-0538, Vorgabe 9): gemeinsame Oberflaeche (ZoeOverlay) im Scout-Modus.
// query / decide rufen nur app/portal/scout/actions.ts auf (dort requireScout + 0089-Funktionen).
// Keine Links in den Admin, keine Supporter-, Lead- oder Push-Funktionen, kein globales Deaktivieren.

import { useMemo } from "react";
import { scoutDecide, scoutQuery } from "@/app/portal/scout/actions";
import type { ZoeMarket } from "@/lib/zoe-ui/model";
import { ZoeOverlay, type ZoeAdapter } from "./ZoeOverlay";

const REFRESH_MS = 60_000;
const STALE_AFTER_MS = 3 * 60_000;
const fail = (message: string) => Object.assign(new Error(message), { zoe: message });

export function ZoeScout({ market }: { market: ZoeMarket }) {
  const adapter = useMemo<ZoeAdapter>(() => {
    let currentMarket: ZoeMarket = market;
    return {
      staleAfterMs: STALE_AFTER_MS,
      async query(input) {
        currentMarket = input.market;
        const res = await scoutQuery(input);
        if (!res.ok) throw fail(res.message);
        return res.data;
      },
      async decide({ id, state, version }) {
        const res = await scoutDecide({ id, state, version, market: currentMarket });
        if (!res.ok) throw fail(res.message);
        return { revision: res.revision, previous: res.previous };
      },
      subscribe(invalidate) {
        const tick = () => { if (document.visibilityState === "visible") invalidate(); };
        const timer = window.setInterval(tick, REFRESH_MS);
        document.addEventListener("visibilitychange", tick);
        return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
      },
    };
  }, [market]);
  return <ZoeOverlay adapter={adapter} start="live" market={market} scout />;
}
