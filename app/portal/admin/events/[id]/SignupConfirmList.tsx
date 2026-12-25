"use client";

// A2: Teilnehmerliste mit ausdrücklicher Bestätigung je Anmeldung (nur Admins).
// Keine Sammelbestätigung, kein Chatbeitritt: Den Chat ergänzt weiterhin nur der eigene Abgleich-Klick.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmEventSignup } from "./signup-actions";

export interface SignupRow {
  id: string;
  name: string;
  status: "signed" | "confirmed";
  signedAt: string | null;
}

export function SignupConfirmList({ eventId, rows }: { eventId: string; rows: SignupRow[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [aktiv, setAktiv] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<{ id: string; ok: boolean; text: string } | null>(null);

  function bestaetigen(row: SignupRow) {
    setMeldung(null);
    setAktiv(row.id);
    startTransition(async () => {
      try {
        const r = await confirmEventSignup(eventId, row.id);
        setMeldung({
          id: row.id, ok: r.ok,
          text: r.ok ? (r.bereits ? `${row.name} war bereits bestätigt.` : `${row.name} ist bestätigt.`)
            : (r.error ?? "Bestätigung nicht gespeichert. Bitte neu laden."),
        });
        router.refresh();
      } catch {
        setMeldung({ id: row.id, ok: false, text: "Keine Bestätigung erhalten. Bitte vor einem neuen Versuch neu laden." });
      } finally {
        setAktiv(null);
      }
    });
  }

  if (rows.length === 0) return <p className="text-cream/55 text-sm">Noch keine Anmeldungen.</p>;

  return (
    <ul className="divide-y divide-champagne/10" aria-label="Anmeldungen zu diesem Event">
      {rows.map((row) => {
        const statusId = `anmeldung-${row.id}-status`;
        return (
          <li key={row.id} className="flex items-center justify-between gap-3 py-3 flex-wrap">
            <div className="min-w-0">
              <p className="text-cream/85 text-sm truncate">{row.name}</p>
              <p id={statusId} className="text-cream/45 text-[11px]">
                {row.status === "confirmed" ? "Bestätigt" : "Angemeldet · noch nicht bestätigt"}
              </p>
            </div>
            {row.status === "signed" ? (
              <button
                type="button"
                onClick={() => bestaetigen(row)}
                disabled={isPending}
                aria-describedby={statusId}
                aria-label={`Teilnahme von ${row.name} bestätigen`}
                className="min-h-[44px] px-4 text-[10px] uppercase tracking-[0.25em] border border-champagne/30 text-cream/75 hover:border-champagne/70 hover:text-cream disabled:opacity-50"
              >
                {isPending && aktiv === row.id ? "Bestätige…" : "Teilnahme bestätigen"}
              </button>
            ) : (
              <span className="text-green-300/80 text-[10px] uppercase tracking-[0.25em]">Bestätigt</span>
            )}
            {meldung?.id === row.id && (
              <p role="status" className={`w-full text-xs ${meldung.ok ? "text-green-300/85" : "text-red-300/85"}`}>
                {meldung.text}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
