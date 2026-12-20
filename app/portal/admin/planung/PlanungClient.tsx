"use client";

// Stabile save-Funktion und Optionen für ZoePlanung (sonst frischer Mount bei jedem Render),
// dazu der Kopf der Push-Runde (Antwort 23:30): Zustand der Creator-Liste, KW, Frist,
// persönliche Nachricht und Formularvorschau. Im gesperrten Zustand: "Erneut laden".

import { useCallback, useMemo, useState } from "react";
import ZoePlanung, { type PlanOptions } from "@/components/planung/ZoePlanung";
import type { PlanInput, SlotRow } from "@/lib/planung/core";
import { savePlanAction } from "./actions";

export interface PlanStatus {
  state: "fehlt" | "veraltet" | "leer" | "vollstaendig";
  title: string;
  source: string;
  week: string;
  weekLabel: string;
  kw: number;
  deadline: string;
  deadlinePassed: boolean;
  message: string;
}

const COLOR: Record<PlanStatus["state"], string> = { fehlt: "#9a3412", veraltet: "#9a3412", leer: "#555969", vollstaendig: "#087257" };

export function PlanungClient({ snapshot, options, status }: { snapshot: PlanInput; options: PlanOptions & { locked?: boolean; lockedText?: string }; status: PlanStatus }) {
  const save = useCallback(async (key: string, times: SlotRow) => {
    const res = await savePlanAction(key, times);
    if (!res.ok) throw new Error(res.message); // Ansicht zeigt "Fehler · erneut speichern"
  }, []);
  const stableOptions = useMemo(() => options, [options]);
  const [showMsg, setShowMsg] = useState(false);
  const [copied, setCopied] = useState(false);
  const locked = status.state !== "vollstaendig";
  return (
    <>
      <section
        aria-label="Push-Runde"
        style={{ fontFamily: "DM, system-ui, sans-serif", padding: "14px", borderBottom: "1px solid var(--zoe-line, #e4e6ed)", background: "var(--zoe-surface, #fff)", color: "var(--zoe-ink, #151619)" }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: 13, color: "var(--zoe-sub, #565b68)" }}>Push-Runde DE · KW {status.kw} · {status.weekLabel}</div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Frist: {status.deadline}{status.deadlinePassed ? " · abgelaufen" : ""}</div>
          </div>
          <div role="status" style={{ fontWeight: 700, fontSize: 14, color: COLOR[status.state] }}>
            {status.title}
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
          {locked && (
            <button type="button" onClick={() => location.reload()} style={btn}>Erneut laden</button>
          )}
          <button type="button" onClick={() => setShowMsg((v) => !v)} style={btn}>{showMsg ? "Nachricht ausblenden" : "Persönliche Nachricht"}</button>
          <a href="/push#vorschau" target="_blank" rel="noopener noreferrer" style={{ ...btn, textDecoration: "none" }}>Formularvorschau</a>
          <a href="#push-runde" style={{ ...btn, textDecoration: "none" }}>Zu den Wochenlinks und zum Yang-Export</a>
        </div>
        {showMsg && (
          <div style={{ marginTop: 10 }}>
            <p style={{ fontSize: 13, color: "var(--zoe-sub, #565b68)", margin: "0 0 6px" }}>Vorlage · {"{{link}}"} wird erst bei der Linkerstellung ersetzt · kein Versand</p>
            <textarea readOnly value={status.message} rows={9} style={{ width: "100%", font: "inherit", fontSize: 14, padding: 10, borderRadius: 12, border: "1px solid #d8dce4" }} />
            <button type="button" style={btn} onClick={async () => { try { await navigator.clipboard.writeText(status.message); setCopied(true); } catch { setCopied(false); } }}>
              {copied ? "Kopiert (kein Versand)" : "Text kopieren"}
            </button>
          </div>
        )}
      </section>
      <ZoePlanung snapshot={snapshot} save={save} options={stableOptions} />
    </>
  );
}

const btn: React.CSSProperties = {
  minHeight: 44, padding: "0 14px", borderRadius: 12, border: "1px solid #d8dce4", background: "var(--zoe-soft, #f7f8fb)",
  fontWeight: 700, fontSize: 14, cursor: "pointer", display: "inline-flex", alignItems: "center", color: "var(--zoe-ink, #151619)",
};
