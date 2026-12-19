"use client";

// Stabile save-Funktion und stabile Optionen für ZoePlanung (sonst frischer Mount bei jedem Render).

import { useCallback, useMemo } from "react";
import ZoePlanung, { type PlanOptions } from "@/components/planung/ZoePlanung";
import type { PlanInput, SlotRow } from "@/lib/planung/core";
import { savePlanAction } from "./actions";

export function PlanungClient({ snapshot, options }: { snapshot: PlanInput; options: PlanOptions }) {
  const save = useCallback(async (key: string, times: SlotRow) => {
    const res = await savePlanAction(key, times);
    if (!res.ok) throw new Error(res.message); // Ansicht zeigt "Fehler · erneut speichern"
  }, []);
  const stableOptions = useMemo(() => options, [options]);
  return <ZoePlanung snapshot={snapshot} save={save} options={stableOptions} />;
}
