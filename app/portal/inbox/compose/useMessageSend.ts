"use client";

import { useRef, useState } from "react";
import { sendMessage } from "./actions";

const unknown = "Versand nicht bestätigt. Bitte vor einem neuen Versuch den Verlauf prüfen.";

export function useMessageSend() {
  const [loading, setLoading] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const attachmentPending = useRef(false);

  function onAttachmentBlocked(value: boolean) {
    attachmentPending.current = value;
    setBlocked(value);
  }

  async function send(input: Parameters<typeof sendMessage>[0]): Promise<string | null> {
    if (sending.current || attachmentPending.current) return null;
    sending.current = true;
    setLoading(true);
    setError(null);
    try {
      const result = await sendMessage(input);
      // Ergebnis ist entweder { success, id } oder { error } (seit A9 ohne gemeinsame Felder)
      if (result && "success" in result && result.success && result.id) return result.id;
      setError((result && "error" in result ? result.error : null) || unknown);
    } catch {
      setError(unknown);
    }
    // Nach Erfolg bleibt das Formular bis zur Bestätigung bzw. Navigation gesperrt.
    sending.current = false;
    setLoading(false);
    return null;
  }

  return { send, loading, blocked, error, setError, onAttachmentBlocked };
}
