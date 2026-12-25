"use client";

import { useState } from "react";
import { acknowledgeMessage } from "./actions";

export function AcknowledgeButton({ messageId }: { messageId: string }) {
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handle() {
    if (loading || done) return;
    setLoading(true);
    setError(null);
    try {
      const result = await acknowledgeMessage(messageId);
      if ("success" in result && result.success) setDone(true);
      else setError("error" in result ? result.error : "Bestätigung nicht gespeichert.");
    } catch {
      setError("Keine Bestätigung erhalten. Bitte neu laden.");
    } finally {
      setLoading(false);
    }
  }

  if (done) return <p role="status">Bestätigt</p>;

  return (
    <div>
      <button
        type="button"
        onClick={handle}
        disabled={loading}
        className="btn-primary disabled:opacity-50"
      >
        {loading ? "Speichere…" : "Gelesen & verstanden"}
      </button>
      {error && (
        <p className="text-red-300 text-sm mt-3">{error}</p>
      )}
    </div>
  );
}
