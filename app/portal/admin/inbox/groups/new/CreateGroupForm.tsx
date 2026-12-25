"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createGroupConversation } from "@/lib/inbox/conversations";

interface MemberOption {
  id: string;
  label: string;
  hint?: string;
  role: string;
}

export function CreateGroupForm({ members }: { members: MemberOption[] }) {
  // B2: feste IDs für Label-Zuordnung (Titel, Typ, Mitgliedersuche); das Formular steht genau einmal auf /new
  const fid = "neue-gruppe";
  const router = useRouter();
  const [title, setTitle] = useState("");
  // V1.7: Events sind ein eigenes System unter /portal/admin/events — kein
  // Inbox-Conversation-Type mehr. Nur Gruppe + Channel.
  const [type, setType] = useState<"group" | "channel">("group");
  const [query, setQuery] = useState("");
  // Array statt Set — Set in useState laeuft in React 19 / Next 16
  // gelegentlich in StrictMode-Reconciliation-Pitfalls. Array ist explizit
  // immutable + JSON-serialisierbar fuer Server-Action-Payload.
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [limit, setLimit] = useState(40);
  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter(m => m.label.toLowerCase().includes(q) || (m.hint ?? "").toLowerCase().includes(q));
  }, [query, members]);
  const filtered = hits.slice(0, limit);

  function toggleMember(id: string) {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function submit() {
    setError(null);
    if (title.trim().length < 2) {
      setError("Titel zu kurz.");
      return;
    }
    if (selected.length === 0) {
      setError("Mindestens ein Mitglied auswaehlen.");
      return;
    }
    startTransition(async () => {
      try {
        const r = await createGroupConversation({
          title: title.trim(),
          type,
          memberIds: [...selected],
        });
        if (!r.ok) {
          setError(r.error ?? "Fehler.");
          return;
        }
        router.push(r.id ? `/portal/admin/inbox/groups/${r.id}` : "/portal/admin/inbox/groups");
        router.refresh();
      } catch {
        setError("Keine Bestätigung erhalten. Bitte vor einem neuen Versuch die Gruppe prüfen.");
      }
    });
  }

  return (
    <div className="border border-champagne/15 p-6 md:p-8 space-y-6">
      <div>
        <label htmlFor={`${fid}-title`} className="block text-[10px] uppercase tracking-[0.3em] text-cream/35 mb-2">Titel</label>
        <input
          id={`${fid}-title`}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="z.B. Creator Community, Match Masters Juni"
          maxLength={120}
          className="w-full bg-transparent border border-champagne/30 px-3 py-2 text-cream focus:border-champagne focus:outline-none text-base"
        />
      </div>

      <div>
        <label id={`${fid}-type`} className="block text-[10px] uppercase tracking-[0.3em] text-cream/35 mb-3">Typ</label>
        <div role="group" aria-labelledby={`${fid}-type`} className="flex flex-wrap gap-2">
          {(["group", "channel"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={type === t}
              onClick={() => setType(t)}
              className={`px-3 py-1.5 text-[10px] uppercase tracking-[0.25em] border transition-colors ${
                type === t
                  ? "bg-champagne text-ink border-champagne"
                  : "border-champagne/30 text-cream/55 hover:border-champagne/60 hover:text-cream"
              }`}
            >
              {t === "group" ? "Gruppe" : "Channel"}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor={`${fid}-search`} className="block text-[10px] uppercase tracking-[0.3em] text-cream/35 mb-3">
          Mitglieder ({selected.length} ausgewählt)
        </label>
        <input
          id={`${fid}-search`}
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setLimit(40); }}
          placeholder="Suchen…"
          className="w-full bg-transparent border-b border-cream/[0.08] focus:border-champagne/60 px-0 py-2 text-cream text-base focus:outline-none placeholder-cream/30 mb-3"
        />
        <ul aria-label="Mitglieder zur Auswahl" className="max-h-72 overflow-y-auto space-y-1">
          {filtered.map((m) => {
            const on = selected.includes(m.id);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleMember(m.id)}
                  className={`w-full text-left px-3 py-2 border transition-colors flex items-center justify-between gap-3 ${
                    on
                      ? "border-champagne bg-champagne/10"
                      : "border-transparent hover:border-champagne/30 hover:bg-champagne/5"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${on ? "text-cream" : "text-cream/85"}`}>{m.label}</p>
                    {m.hint && (
                      <p className="text-cream/40 text-[10px] uppercase tracking-[0.22em]">
                        {m.hint} · {m.role}
                      </p>
                    )}
                  </div>
                  <span aria-hidden className={`text-[10px] uppercase tracking-[0.25em] shrink-0 ${on ? "text-champagne" : "text-cream/35"}`}>
                    {on ? "Drin" : "+"}
                  </span>
                </button>
              </li>
            );
          })}
          {filtered.length === 0 && (
            <li className="text-cream/35 text-sm px-3 py-2">Keine Treffer.</li>
          )}
        </ul>
        {hits.length > limit && (
          <button type="button" className="text-sm text-champagne underline" onClick={() => setLimit(n => n + 40)}>
            Mehr anzeigen ({limit} von {hits.length})
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="border border-red-500/40 bg-red-500/10 px-4 py-2 text-red-300 text-sm">{error}</div>
      )}

      <button
        type="button"
        onClick={submit}
        disabled={isPending}
        className="btn-cta btn-shimmer disabled:opacity-50"
      >
        {isPending ? "Lege an…" : "Gruppe anlegen"}
        {!isPending && <span className="btn-cta-arrow" aria-hidden>→</span>}
      </button>
    </div>
  );
}
