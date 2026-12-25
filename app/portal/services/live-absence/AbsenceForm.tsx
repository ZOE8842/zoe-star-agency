"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { berlinDate } from "@/lib/push/time";
import { submitAbsence } from "./actions";
import {
  absenceDate,
  validateAbsence,
  ABSENCE_REASONS,
  ABSENCE_REASON_LABEL,
  ABSENCE_STATUS_LABEL,
  ABSENCE_STATUS_TONE,
  type AbsenceReason,
} from "@/lib/services/absence";

interface HistoryRow {
  id: string;
  reason: string;
  period_start: string;
  period_end: string;
  status: string;
  note: string | null;
  created_at: string;
}

interface Props {
  history: HistoryRow[];
}

export function AbsenceForm({ history }: Props) {
  const router = useRouter();
  const [reason, setReason] = useState<AbsenceReason | "">("");
  const [start, setStart] = useState(() => berlinDate(new Date()));
  const [end, setEnd] = useState(() => berlinDate(new Date()));
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const hint = reason
    ? validateAbsence({ reason, period_start: start, period_end: end, note }).error
    : "Bitte wähle einen Grund für die Abmeldung.";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !reason || hint) return;
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const r = await submitAbsence({
        reason,
        period_start: start,
        period_end: end,
        note: note || undefined,
      });
      if (!r.ok) {
        setError(r.error || "Konnte nicht speichern.");
        return;
      }
      setInfo("Bescheid gegeben. Wir haben dich vermerkt.");
      setNote("");
      setReason("");
      router.refresh();
    } catch {
      setError("Speicherstand unklar. Bitte vor einem neuen Versuch den Verlauf prüfen.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section className="border border-champagne/15 p-5 md:p-7 mb-10">
        <p className="eyebrow mb-5">Sag uns kurz Bescheid</p>

        <form className="[&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-4 [&_:focus-visible]:outline-champagne" onSubmit={submit} onChange={() => setInfo(null)}>
          <fieldset disabled={submitting} className="space-y-7 min-w-0">
          <fieldset>
            <legend className="eyebrow text-cream/65 mb-2.5 block">Grund (Pflicht)</legend>
            <div className="flex flex-wrap gap-2">
              {ABSENCE_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={reason === r}
                  onClick={() => { setReason(r); setInfo(null); setError(null); }}
                  className={`px-4 py-2.5 text-sm border transition-all ${
                    reason === r
                      ? "border-champagne bg-champagne/10 text-champagne"
                      : "border-champagne/20 text-cream/70 hover:border-champagne/50 hover:text-cream"
                  }`}
                >
                  {reason === r && <span aria-hidden="true" className="mr-1.5">✓</span>}
                  {ABSENCE_REASON_LABEL[r]}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="absence-start" className="eyebrow text-cream/65 mb-2.5 block">Von</label>
              <input
                type="date"
                id="absence-start"
                required
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="w-full bg-transparent border-b border-champagne/20 focus:border-champagne text-cream py-2.5"
              />
            </div>
            <div>
              <label htmlFor="absence-end" className="eyebrow text-cream/65 mb-2.5 block">Bis</label>
              <input
                type="date"
                id="absence-end"
                required
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="w-full bg-transparent border-b border-champagne/20 focus:border-champagne text-cream py-2.5"
              />
            </div>
          </div>

          <div>
            <label htmlFor="absence-note" className="eyebrow text-cream/65 mb-2.5 block">
              Nachricht {reason === "sonstiges" ? "(Pflicht)" : "(optional)"}
            </label>
            <textarea
              id="absence-note"
              required={reason === "sonstiges"}
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 240))}
              rows={3}
              maxLength={240}
              placeholder="Was wir wissen sollten."
              className="w-full bg-transparent border-b border-champagne/20 focus:border-champagne text-cream py-2.5 placeholder-cream/25 resize-none"
            />
          </div>

          {error && <p role="alert" className="text-champagne text-sm">{error}</p>}
          <p role="status" id="absence-status" className="text-cream/80 text-sm">
            {submitting ? "Abmeldung wird gespeichert…" : info || hint}
          </p>

          <button
            type="submit"
            aria-describedby="absence-status"
            disabled={!!hint || submitting}
            className="btn-cta btn-shimmer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {submitting ? "Sende…" : "Abmelden"}
            {!submitting && <span className="btn-cta-arrow" aria-hidden>→</span>}
          </button>
          </fieldset>
        </form>
      </section>

      {history.length > 0 && (
        <section>
          <p className="eyebrow mb-4">Deine Meldungen</p>
          <ul className="space-y-2">
            {history.map((h) => (
              <li key={h.id} className="border-t border-champagne/10 last:border-b py-3 flex items-baseline justify-between gap-3 flex-wrap">
                <div>
                  <p className="text-cream text-sm md:text-base">
                    {ABSENCE_REASON_LABEL[h.reason as AbsenceReason] ?? h.reason}
                  </p>
                  <p className="text-cream/45 text-xs">
                    {absenceDate(h.period_start)}
                    {" – "}
                    {absenceDate(h.period_end)}
                  </p>
                  {h.note && <p className="text-cream/55 text-xs italic mt-1">„{h.note}"</p>}
                </div>
                <span className={`shrink-0 px-2.5 py-0.5 text-[10px] uppercase tracking-[0.25em] ${ABSENCE_STATUS_TONE[h.status] ?? ""}`}>
                  {ABSENCE_STATUS_LABEL[h.status] ?? h.status}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
