"use client";

import { useState, useTransition } from "react";
import { toggleReaction } from "@/app/portal/inbox/actions";

interface ReactionGroup {
  emoji: string;
  count: number;
  reacted_by_me: boolean;
}

interface Props {
  messageId: string;
  initialReactions: ReactionGroup[];
}

const EMOJI_PALETTE = ["👍", "❤️", "🔥", "🎉", "👀", "🙌"];

export function ReactionBar({ messageId, initialReactions }: Props) {
  const [showPalette, setShowPalette] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  // Nach erfolgreichem Speichern liefert revalidatePath den neuen Stand.
  // Auch bei einem Verbindungsabbruch bleibt nur der bestätigte Zähler sichtbar.
  const click = (emoji: string) => {
    if (pending) return;
    setShowPalette(false);
    setFailed(false);
    startTransition(async () => {
      try {
        const result = await toggleReaction(messageId, emoji);
        if (!result.ok) setFailed(true);
      } catch {
        setFailed(true);
      }
    });
  };

  return (
    <div className="flex items-center gap-1.5 flex-wrap mt-3">
      {initialReactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          disabled={pending}
          aria-pressed={r.reacted_by_me}
          onClick={() => click(r.emoji)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs border transition-colors ${
            r.reacted_by_me
              ? "border-champagne bg-champagne/10 text-champagne"
              : "border-champagne/15 hover:border-champagne/40 text-cream/70"
          }`}
        >
          <span>{r.emoji}</span>
          <span className="text-[11px]">{r.count}</span>
        </button>
      ))}
      <div className="contents">
        <button
          type="button"
          disabled={pending}
          aria-expanded={showPalette}
          onClick={() => setShowPalette((v) => !v)}
          className="inline-flex items-center justify-center w-10 h-10 border border-champagne/15 hover:border-champagne/40 text-cream/55 text-xs"
          aria-label="Reaktion hinzufuegen"
        >
          +
        </button>
        {showPalette && (
          <div className="flex basis-full flex-wrap gap-1">
            {EMOJI_PALETTE.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => click(e)}
                aria-pressed={initialReactions.some(r => r.emoji === e && r.reacted_by_me)}
                className="min-w-10 min-h-10 hover:bg-champagne/10 transition-colors"
              >
                {e}
              </button>
            ))}
          </div>
        )}
      </div>
      {pending && <p role="status" className="basis-full text-xs">Reaktion wird gespeichert…</p>}
      {failed && <p role="alert" className="basis-full text-sm text-red-300">Reaktion nicht bestätigt. Bitte neu laden.</p>}
    </div>
  );
}
