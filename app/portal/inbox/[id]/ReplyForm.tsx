"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMessageSend } from "../compose/useMessageSend";
import { AttachmentField, type UploadedAttachment } from "@/components/AttachmentField";

export function ReplyForm({
  recipientId,
  defaultSubject,
}: {
  recipientId: string;
  defaultSubject: string;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const { send, loading, blocked, error, setError, onAttachmentBlocked } = useMessageSend();
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (body.trim().length < 5) {
      setError("Antwort zu kurz.");
      return;
    }

    const newId = await send({
      recipientId,
      subject: defaultSubject,
      body: body.trim(),
      attachments: attachments.map((a) => a.path),
    });

    if (!newId) return;

    setSent(true);
    setBody("");
    router.refresh();
  }

  if (sent) {
    return (
      <p className="text-champagne text-[11px] uppercase tracking-[0.3em]">
        ✓ Antwort gesendet
      </p>
    );
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={loading} className="min-w-0">
      <textarea
        rows={6}
        maxLength={5000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="In Ruhe antworten."
        className="w-full bg-transparent border-b border-cream/[0.08] focus:border-champagne/60 px-0 py-3 text-cream/85 text-base md:text-lg leading-[1.75] font-light focus:outline-none placeholder-cream/20 resize-none transition-colors"
      />

      <div className="mt-6">
        <AttachmentField attachments={attachments} onChange={setAttachments} onBlockedChange={onAttachmentBlocked} />
      </div>

      {error && (
        <div role="alert" className="border-l-2 border-red-500/40 pl-4 text-red-300/80 text-sm mt-4">
          {error}
        </div>
      )}

      <div className="flex justify-end mt-6">
        <button
          type="submit"
          disabled={loading || blocked || body.trim().length < 5}
          className="text-champagne hover:text-champagne-300 text-[11px] uppercase tracking-[0.3em] inline-flex items-center min-h-[40px] px-3 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          {loading ? "Sende…" : "Antwort senden"}
        </button>
      </div>
      </fieldset>
    </form>
  );
}
