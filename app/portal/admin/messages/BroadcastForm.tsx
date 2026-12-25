"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { sendAdminNotice } from "../../inbox/compose/actions";

const categories = ["event", "traffic", "contract", "payout", "rule", "support", "general"] as const;

export function BroadcastForm() {
  const router = useRouter();
  const [target, setTarget] = useState<"all_creators" | "single">("single");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [category, setCategory] = useState<typeof categories[number]>("general");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [requiresAck, setRequiresAck] = useState(false);
  const pending = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending.current) return;
    if (target === "all_creators" && !window.confirm("Diese Nachricht an alle Creator senden?")) return;
    pending.current = true;
    setLoading(true);
    setError(null);
    setSuccess(false);
    try {
      const result = await sendAdminNotice({
        target, email: target === "single" ? recipientEmail : "",
        subject, body, category, requiresAck, confirmed: target === "all_creators",
      });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setSubject("");
      setBody("");
      setRecipientEmail("");
      setRequiresAck(false);
      setTarget("single");
      setSuccess(true);
    } catch {
      setError("Versand unklar. Bitte vor einem neuen Versuch den Verlauf prüfen.");
      return;
    } finally {
      pending.current = false;
      setLoading(false);
    }
    router.refresh();
  }

  return (
    <form onSubmit={submit} onChange={() => { setSuccess(false); setError(null); }}
      className="border border-champagne/15 p-4 sm:p-8">
      <fieldset disabled={loading} className="space-y-5 min-w-0">
        <legend className="eyebrow mb-2">Nachricht senden</legend>

        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="notice-target" className="text-cream/60 text-[10px] uppercase tracking-[0.2em] block mb-2">Empfänger</label>
            <select id="notice-target"
              value={target} onChange={(e) => setTarget(e.target.value === "all_creators" ? "all_creators" : "single")}
              className="w-full bg-ink border border-champagne/30 px-3 py-2 text-cream focus:border-champagne focus:outline-none text-base"
            >
              <option value="all_creators">Alle Creator (Rundschreiben)</option>
              <option value="single">Einzelne Person</option>
            </select>
          </div>
          <div>
            <label htmlFor="notice-category" className="text-cream/60 text-[10px] uppercase tracking-[0.2em] block mb-2">Kategorie</label>
            <select id="notice-category"
              value={category} onChange={(e) => setCategory(e.target.value as typeof category)}
              className="w-full bg-ink border border-champagne/30 px-3 py-2 text-cream focus:border-champagne focus:outline-none text-base"
            >
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        {target === "single" && (
          <div>
            <label htmlFor="notice-email" className="text-cream/60 text-[10px] uppercase tracking-[0.2em] block mb-2">E-Mail des Creators</label>
            <input id="notice-email"
              type="email" maxLength={254} required value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              className="w-full bg-transparent border border-champagne/30 px-3 py-2 text-cream focus:border-champagne focus:outline-none text-base"
            />
          </div>
        )}

        <div>
          <label htmlFor="notice-subject" className="text-cream/60 text-[10px] uppercase tracking-[0.2em] block mb-2">Betreff</label>
          <input id="notice-subject"
            type="text" required value={subject} maxLength={200}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full bg-transparent border border-champagne/30 px-3 py-2 text-cream focus:border-champagne focus:outline-none text-base"
          />
        </div>

        <div>
          <label htmlFor="notice-message" className="text-cream/60 text-[10px] uppercase tracking-[0.2em] block mb-2">Nachricht</label>
          <textarea id="notice-message"
            required minLength={2} maxLength={5000} rows={6} value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full bg-transparent border border-champagne/30 px-3 py-2 text-cream focus:border-champagne focus:outline-none resize-none text-base"
          />
        </div>

        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox" checked={requiresAck}
            onChange={(e) => setRequiresAck(e.target.checked)}
            className="w-4 h-4 accent-champagne"
          />
          <span className="text-cream/70 text-sm">Lesebestätigung anfordern</span>
        </label>

        {error && <div role="alert" className="border border-red-500/40 bg-red-500/10 px-4 py-2 text-red-300 text-sm">{error}</div>}
        {success && <div role="status" className="border border-green-500/40 bg-green-500/10 px-4 py-2 text-green-300 text-sm">Nachricht gesendet.</div>}

        <button type="submit" disabled={loading} className="btn-primary text-[10px] py-3 px-7 disabled:opacity-50">
          {loading ? "Wird gesendet …" : target === "all_creators" ? "An alle Creator senden" : "Senden"}
        </button>
      </fieldset>
    </form>
  );
}
