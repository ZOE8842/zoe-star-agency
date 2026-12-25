"use client";

// Recruiting-Zentrale · Client-Bausteine.
// Alle Texte laufen ueber React (automatisch escaped), keine HTML-Strings.

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addWatch, markAlertSeen, setWatchActive } from "./actions";

const REFRESH_MS = 30_000;

// Neu laden alle 30 s, nur bei sichtbarem Tab und solange niemand tippt.
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const busy = () => {
      const el = document.activeElement;
      return !!el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
    };
    const tick = () => {
      if (document.visibilityState === "visible" && !busy()) router.refresh();
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router]);
  return null;
}

export function SeenButton({ id }: { id: number }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="max-w-[50%] text-right">
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            try {
              const r = await markAlertSeen({ id });
              setMsg(r.ok ? null : r.message);
            } catch {
              setMsg("Speichern nicht bestätigt. Bitte erneut versuchen.");
            }
            router.refresh();
          })
        }
        className="text-xs rounded-lg border border-champagne/30 px-2.5 py-1 text-cream/80 disabled:opacity-50"
      >
        Gesehen
      </button>
      {msg && <p role="status" className="mt-1 text-xs text-rose-300">{msg}</p>}
    </div>
  );
}

export interface WatchItem {
  id: number;
  idShort: string;
  label: string | null;
  source: string;
  active: boolean;
  activatedAt: string; // fertig formatiert (Berlin)
  deactivatedAt: string | null;
  version: number;
}

export function WatchlistPanel({ items }: { items: WatchItem[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [draft, setDraft] = useState({ secUid: "", label: "" });
  const { secUid, label } = draft;
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const run = (fn: () => Promise<{ ok: boolean; message: string }>, onOk?: () => void) =>
    start(async () => {
      try {
        const r = await fn();
        setNote({ ok: r.ok, text: r.message });
        if (r.ok && onOk) onOk();
      } catch {
        setNote({ ok: false, text: "Speichern fehlgeschlagen." });
      }
      router.refresh();
    });

  const active = items.filter((i) => i.active);
  const inactive = items.filter((i) => !i.active);

  return (
    <div>
      <form
        className="grid gap-2 sm:grid-cols-[1fr_12rem_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || !secUid.trim()) return;
          run(() => addWatch({ supporterId: secUid, label: label || null }), () => {
            // Nur den tatsächlich abgeschickten Entwurf leeren.
            setDraft(current => current === draft ? { secUid: "", label: "" } : current);
          });
        }}
      >
        <label className="sr-only" htmlFor="watch-secuid">sec_uid</label>
        <input
          id="watch-secuid"
          value={secUid}
          onChange={(e) => setDraft({ ...draft, secUid: e.target.value })}
          placeholder="sec_uid (kein Handle)"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          className="min-w-0 rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 text-base text-cream placeholder:text-cream/40"
        />
        <label className="sr-only" htmlFor="watch-label">Label (optional)</label>
        <input
          id="watch-label"
          value={label}
          onChange={(e) => setDraft({ ...draft, label: e.target.value })}
          placeholder="Label (optional)"
          maxLength={40}
          autoComplete="off"
          className="min-w-0 rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 text-base text-cream placeholder:text-cream/40"
        />
        <button
          type="submit"
          disabled={busy || secUid.trim().length === 0}
          className="rounded-xl bg-champagne text-ink font-semibold px-4 py-2.5 text-sm disabled:opacity-50"
        >
          Hinzufügen
        </button>
      </form>
      {note && (
        <p className={`mt-2 text-sm ${note.ok ? "text-emerald-300" : "text-rose-300"}`} role="status">
          {note.text}
        </p>
      )}

      <p className="mt-4 text-xs text-cream/55">
        Aktiv {active.length} · deaktiviert {inactive.length}. Es zählen nur Ereignisse ab „aktiv seit“.
      </p>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-cream/70">Die Liste ist leer.</p>
      ) : (
        <ul className="mt-2 divide-y divide-white/[0.06] rounded-xl border border-white/10">
          {[...active, ...inactive].map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <p className={`text-sm truncate ${i.active ? "text-cream" : "text-cream/45 line-through"}`}>
                  {i.label ?? `#${i.id}`} <span className="text-cream/45 font-mono text-xs">{i.idShort}</span>
                </p>
                <p className="text-xs text-cream/50">
                  {i.active ? `aktiv seit ${i.activatedAt}` : `deaktiviert ${i.deactivatedAt ?? "–"}`} · Quelle {i.source}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => setWatchActive({ id: i.id, active: !i.active, expectedVersion: i.version }))}
                className="shrink-0 text-xs rounded-lg border border-champagne/30 px-2.5 py-1.5 text-cream/80 disabled:opacity-50"
              >
                {i.active ? "Deaktivieren" : "Reaktivieren"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
