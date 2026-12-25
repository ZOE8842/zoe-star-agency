"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMessageSend } from "./useMessageSend";
import { AttachmentField, type UploadedAttachment } from "@/components/AttachmentField";

export interface RecipientOption {
  id: string;
  label: string;
  hint?: string;
}

type Target = "single" | "broadcast" | null;
const resultStep = 12;

export function ComposeForm({
  recipientId,
  recipientName: _recipientName,
  recipientOptions,
  allowBroadcast,
}: {
  recipientId: string;
  recipientName: string;
  recipientOptions?: RecipientOption[];
  allowBroadcast?: boolean;
}) {
  const router = useRouter();
  const hasPicker = (recipientOptions?.length ?? 0) > 0;
  const [target, setTarget] = useState<Target>(allowBroadcast && !hasPicker ? null : "single");
  const [selectedRecipient, setSelectedRecipient] = useState("");
  const [visible, setVisible] = useState(resultStep);
  const [recipientQuery, setRecipientQuery] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const { send, loading, blocked, error, setError, onAttachmentBlocked } = useMessageSend();

  const filteredRecipients = useMemo(() => {
    if (!recipientOptions) return [];
    const q = recipientQuery.trim().toLowerCase();
    if (!q) return recipientOptions;
    return recipientOptions
      .filter((r) =>
        r.label.toLowerCase().includes(q) ||
        (r.hint?.toLowerCase().includes(q) ?? false),
      );
  }, [recipientOptions, recipientQuery]);

  const selected = recipientOptions?.find((r) => r.id === selectedRecipient);
  const isBroadcast = target === "broadcast" && allowBroadcast === true;
  // Nach einer Aktualisierung kann die bisherige Auswahl entfallen sein.
  // Nur aktuelle Optionen zulassen und nie auf ein anderes Ziel wechseln.
  const targetId = target !== "single" ? "" :
    allowBroadcast || recipientOptions !== undefined ? selected?.id ?? "" : recipientId;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!isBroadcast && !targetId) {
      setError("Bitte einen Empfaenger auswaehlen.");
      return;
    }
    if (body.trim().length < 2) {
      setError("Die Nachricht ist zu kurz.");
      return;
    }

    const newId = await send({
      ...(isBroadcast
        ? { recipientGroup: "all_creators" as const }
        : { recipientId: targetId }),
      subject: subject.trim(),
      body: body.trim(),
      attachments: attachments.map((a) => a.path),
    });

    if (!newId) return;
    router.push(`/portal/inbox/${newId}?sent=1`);
    router.refresh();
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={loading} className="min-w-0 space-y-12">
      {/* Target-Switch — nur fuer Admin/Manager mit Broadcast-Recht */}
      {allowBroadcast && (
        <div>
          <p className="block text-[10px] uppercase tracking-[0.3em] text-cream/35 mb-4">Ziel</p>
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              disabled={!hasPicker}
              aria-pressed={hasPicker && target === "single"}
              onClick={() => setTarget("single")}
              className={`disabled:opacity-40 disabled:cursor-not-allowed px-3 py-1.5 text-[10px] uppercase tracking-[0.25em] border transition-colors ${
                hasPicker && target === "single"
                  ? "bg-champagne text-ink border-champagne"
                  : "border-champagne/30 text-cream/55 hover:border-champagne/60 hover:text-cream"
              }`}
            >
              Einzelner Creator
            </button>
            <button
              type="button"
              aria-pressed={isBroadcast}
              onClick={() => setTarget(isBroadcast ? (hasPicker ? "single" : null) : "broadcast")}
              className={`px-3 py-1.5 text-[10px] uppercase tracking-[0.25em] border transition-colors ${
                target === "broadcast"
                  ? "bg-champagne text-ink border-champagne"
                  : "border-champagne/30 text-cream/55 hover:border-champagne/60 hover:text-cream"
              }`}
            >
              Broadcast an alle Creator
            </button>
          </div>
          {target === "broadcast" && (
            <p className="text-cream/55 text-xs mt-3">
              Erscheint bei allen Creatorn im Postfach. Antworten kommen
              als Direct-Message zurueck.
            </p>
          )}
        </div>
      )}

      {/* Recipient-Picker — nur fuer Admin/Manager mit Optionen + single-Mode */}
      {hasPicker && target === "single" && (
        <div>
          <label htmlFor="recipient-search" className="block text-[10px] uppercase tracking-[0.3em] text-cream/35 mb-4">
            Empfaenger
          </label>
          {selected ? (
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <span className="break-all border border-champagne/40 text-champagne px-3 py-1.5 text-sm">
                {selected.label} {selected.hint}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedRecipient("");
                  setVisible(resultStep);
                  setRecipientQuery("");
                }}
                className="text-cream/45 hover:text-champagne text-[10px] uppercase tracking-[0.25em]"
              >
                aendern
              </button>
            </div>
          ) : (
            <>
              <input
                id="recipient-search"
                type="search"
                value={recipientQuery}
                onChange={(e) => { setRecipientQuery(e.target.value); setVisible(resultStep); }}
                placeholder="Creator suchen…"
                className="w-full bg-transparent border-b border-cream/[0.08] focus:border-champagne/60 px-0 py-3 text-cream/85 text-base focus:outline-none placeholder-cream/30 transition-colors mb-3"
              />
              <ul className="space-y-1 max-h-64 overflow-y-auto">
                {filteredRecipients.slice(0, visible).map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRecipient(r.id);
                        setRecipientQuery("");
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-champagne/5 border border-transparent hover:border-champagne/30 transition-colors flex items-baseline justify-between gap-3"
                    >
                      <span className="text-cream text-sm">{r.label}</span>
                      {r.hint && (
                        <span className="text-cream/35 text-[10px] uppercase tracking-[0.25em] shrink-0">
                          {r.hint}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
                {filteredRecipients.length === 0 && (
                  <li className="text-cream/35 text-sm px-3 py-2">Keine Treffer.</li>
                )}
              </ul>
              {filteredRecipients.length > visible && (
                <button type="button" className="text-champagne text-sm py-2"
                  onClick={() => setVisible(visible + resultStep)}>
                  Weitere anzeigen ({visible} von {filteredRecipients.length})
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Body — zuerst, weil Pflicht. Subject ist optional. */}
      <div>
        <label htmlFor="body" className="block text-[10px] uppercase tracking-[0.3em] text-cream/35 mb-4">
          Nachricht
        </label>
        <textarea
          id="body"
          required
          rows={8}
          maxLength={5000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Schreib in Ruhe."
          className="w-full bg-transparent border-b border-cream/[0.08] focus:border-champagne/60 px-0 py-3 text-cream/85 text-base md:text-lg leading-[1.75] font-light focus:outline-none placeholder-cream/20 resize-none transition-colors"
        />
        <p className="text-cream/25 text-[10px] uppercase tracking-[0.3em] mt-3 text-right">
          {body.length} / 5000
        </p>
      </div>

      {/* Subject — optional, kleiner */}
      <div>
        <label htmlFor="subject" className="block text-[10px] uppercase tracking-[0.3em] text-cream/35 mb-3">
          Betreff · optional
        </label>
        <input
          id="subject"
          type="text"
          maxLength={200}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Optional, z. B. Rueckfrage zum Push"
          className="w-full bg-transparent border-b border-cream/[0.08] focus:border-champagne/60 px-0 py-2 text-cream text-base focus:outline-none placeholder-cream/20 transition-colors"
        />
      </div>

      {/* Anlagen */}
      <div>
        <p className="text-[10px] uppercase tracking-[0.3em] text-cream/35 mb-4">
          Anlagen
        </p>
        <AttachmentField attachments={attachments} onChange={setAttachments} onBlockedChange={onAttachmentBlocked} />
      </div>

      {error && (
        <div role="alert" className="border-l-2 border-red-500/40 pl-4 text-red-300/80 text-sm">
          {error}
        </div>
      )}

      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-4">
        <button
          type="button"
          onClick={() => router.push("/portal/inbox")}
          className="text-cream/45 hover:text-cream text-[11px] uppercase tracking-[0.3em] transition-colors px-4 py-3"
        >
          Abbrechen
        </button>
        <button
          type="submit"
          disabled={loading || blocked || (!isBroadcast && !targetId)}
          className="btn-primary disabled:opacity-50"
        >
          {loading ? "Sende…" : isBroadcast ? "An alle Creator senden" : "Nachricht senden"}
        </button>
      </div>
      </fieldset>
    </form>
  );
}
