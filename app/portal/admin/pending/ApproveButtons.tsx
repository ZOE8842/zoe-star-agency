"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { approvePendingCreator, rejectPendingCreator } from "./actions";

export function ApproveButtons({ profileId }: { profileId: string }) {
  const router = useRouter();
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
