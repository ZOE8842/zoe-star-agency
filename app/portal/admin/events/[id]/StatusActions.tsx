"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminSetEventStatus } from "../actions";

const STATUSES = ["draft", "open", "closed", "archived"] as const;
const STATUS_LABEL: Record<string, string> = {
  draft: "Entwurf",
  open: "Offen",
  closed: "Geschlossen",
  archived: "Beendet",
};

export function StatusActions({
  eventId,
  current,
  title,
}: {
  eventId: string;
  current: string;
  // B2: benennt die Gruppe nach dem Event, damit die Auswahl dem Eintrag zugeordnet ist
  title?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function switchTo(status: string) {
    setError(null);
    startTransition(async () => {
      try {
        const r = await adminSetEventStatus(eventId, status, current);
        if (!r.ok) setError(r.error ?? "Fehler.");
        router.refresh();
      } catch {
        setError("Statusänderung nicht bestätigt. Bitte neu laden.");
      }
    });
  }

  return (
    <div className="space-y-2">
      <div role="group" aria-label={title ? `Status von „${title}“` : "Eventstatus"} className="flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === current}
            disabled={isPending || s === current}
            onClick={() => switchTo(s)}
            className={`px-3 py-1.5 text-[10px] uppercase tracking-[0.25em] border transition-colors ${
              s === current
                ? "bg-champagne text-ink border-champagne"
                : "border-champagne/20 text-cream/55 hover:border-champagne/60 hover:text-cream disabled:opacity-40"
            }`}
          >
            {STATUS_LABEL[s]}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-red-300/85 text-xs">{error}</p>}
    </div>
  );
}
