"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createEventChat, syncEventChatMembers } from "../chat-actions";

interface Props {
  eventId: string;
  chatConversationId: string | null;
}

export function EventChatActions({ eventId, chatConversationId }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const errRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (err) errRef.current?.focus();
  }, [err]);

  function run(action: "create" | "sync") {
    setMsg(null);
    setErr(null);
    startTransition(async () => {
      try {
        if (action === "create") {
          const r = await createEventChat(eventId);
          if (!r.ok) setErr(r.error ?? "Anlegen nicht bestätigt.");
          else setMsg("Chat angelegt.");
        } else {
          if (!chatConversationId) return setErr("Chat nicht verfügbar. Bitte neu laden.");
          const r = await syncEventChatMembers(eventId, chatConversationId);
          if (!r.ok) setErr(r.error ?? "Abgleich nicht bestätigt.");
          else setMsg(`Abgleich abgeschlossen. Neue Mitglieder: ${r.added ?? 0}.`);
        }
        router.refresh();
      } catch {
        setErr("Keine Bestätigung erhalten. Bitte vor einem neuen Versuch den Stand prüfen.");
      }
    });
  }

  return (
    <div className="space-y-3">
      {chatConversationId ? (
        <div className="flex items-center gap-3 flex-wrap">
          <Link
            href={`/portal/inbox/group/${chatConversationId}`}
            className="btn-cta btn-shimmer"
          >
            Chat öffnen
            <span className="btn-cta-arrow" aria-hidden>→</span>
          </Link>
          <button
            type="button"
            onClick={() => run("sync")}
            disabled={isPending}
            className="min-h-[44px] text-cream/70 hover:text-champagne text-xs uppercase tracking-[0.2em] px-3 py-2 border border-champagne/25 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-champagne"
          >
            {isPending ? "Abgleich läuft…" : "Fehlende Mitglieder ergänzen"}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => run("create")}
          disabled={isPending}
          className="btn-primary text-xs py-3 px-7 disabled:opacity-50"
        >
          {isPending ? "Erstelle…" : "Event-Chat erstellen"}
        </button>
      )}
      {/* B11: Ergebnis und Fehler werden angesagt; der Fehler bekommt den Fokus */}
      <p role="status" className={msg ? "text-green-300/90 text-sm" : "sr-only"}>{msg ?? ""}</p>
      {err && <p ref={errRef} tabIndex={-1} role="alert" className="text-red-300 text-sm focus:outline-none">{err}</p>}
    </div>
  );
}
