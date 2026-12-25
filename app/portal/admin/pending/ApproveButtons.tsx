"use client";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { approvePendingCreator, rejectPendingCreator } from "./actions";

// Der bearbeitete Listeneintrag entfällt nach der Freigabe. Der Hinweis bleibt darüber erhalten.
const Report = createContext<(notice: string) => void>(() => {});

export function ApprovalFeedback({ children }: { children: ReactNode }) {
  const [warnings, setWarnings] = useState<string[]>([]);
  return (
    <Report.Provider value={notice => setWarnings(previous => [...previous, notice])}>
      <div role="status" aria-live="polite">
        {warnings.length > 0 && (
          <div className="mb-5 border border-champagne/40 p-4 text-cream">
            {warnings.map((warning, index) => <p key={index}>{warning}</p>)}
            <button type="button" className="mt-2 text-champagne" onClick={() => setWarnings([])}>Schließen</button>
          </div>
        )}
      </div>
      {children}
    </Report.Provider>
  );
}

export function ApproveButtons({ profileId }: { profileId: string }) {
  const router = useRouter();
  const report = useContext(Report);
  const running = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function run(kind: "approve" | "reject") {
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    setMsg(null);
    try {
      const r = kind === "approve"
        ? await approvePendingCreator(profileId)
        : await rejectPendingCreator(profileId);
      if (!r.ok) return setMsg(r.error || "Entscheidung nicht bestätigt.");
      if (r.warning) report(r.warning);
      router.refresh();
    } catch {
      setMsg("Antwort fehlt. Bitte vor einer weiteren Entscheidung die Liste neu laden.");
    } finally {
      running.current = false;
      setBusy(null);
    }
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <button
        onClick={() => run("approve")}
        disabled={!!busy}
        className="text-ink bg-champagne hover:bg-champagne-300 px-3 py-1.5 text-[10px] uppercase tracking-[0.25em] disabled:opacity-50"
      >
        {busy === "approve" ? "…" : "✓ Approve"}
      </button>
      <button
        onClick={() => run("reject")}
        disabled={!!busy}
        className="text-red-300/85 hover:text-red-300 border border-red-400/30 px-3 py-1.5 text-[10px] uppercase tracking-[0.25em] disabled:opacity-50"
      >
        {busy === "reject" ? "…" : "✕ Reject"}
      </button>
      {msg && <span role="status" className="text-red-300/85 text-xs">{msg}</span>}
    </div>
  );
}
