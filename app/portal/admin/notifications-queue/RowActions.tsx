"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { retryPlatformNotification, cancelPlatformNotification, skipLiveShowcase } from "./actions";

export function RowActions({ id, status, showcase, profileId }: {
  id: string;
  status: string;
  showcase?: "live" | "inactive" | "unknown";
  profileId: string;
}) {
  const skipLive = showcase === "live" && status === "queued";
  const router = useRouter();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run(action: "retry" | "cancel") {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMsg(null);
    try {
      const r = action === "retry"
        ? await retryPlatformNotification(id, status)
        : skipLive ? await skipLiveShowcase(id, profileId)
        : await cancelPlatformNotification(id, status);
      if (!r.ok) return setMsg(r.error || "Änderung nicht bestätigt.");
      setMsg(action === "retry" ? "Erneut eingereiht." : "Überspringen bestätigt.");
      try {
        router.refresh();
      } catch {
        setMsg("Änderung bestätigt. Bitte die Liste neu laden.");
      }
    } catch {
      setMsg("Änderung nicht bestätigt. Bitte die Liste neu laden.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 text-[10px] uppercase tracking-[0.25em]">
      {showcase !== "live" && showcase !== "unknown" && ["failed", "skipped"].includes(status) && (
        <button
          type="button"
          onClick={() => run("retry")}
          disabled={busy}
          className="text-champagne hover:text-champagne-300 border border-champagne/40 px-2.5 py-1 disabled:opacity-50"
        >
          {busy ? "…" : "Erneut einreihen"}
        </button>
      )}
      {["queued", "failed"].includes(status) && (
        <button
          type="button"
          onClick={() => run("cancel")}
          disabled={busy}
          className="text-cream/50 hover:text-red-300/80 border border-cream/20 px-2.5 py-1 disabled:opacity-50"
        >
          {busy ? "…" : skipLive ? "DM überspringen · Showcase bereits live" : "DM überspringen"}
        </button>
      )}
      {msg && <span role="status" className="text-cream/85 text-sm normal-case tracking-normal">{msg}</span>}
    </div>
  );
}
