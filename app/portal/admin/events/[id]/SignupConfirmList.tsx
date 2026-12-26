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
              <p id={statusId} className="text-cream/60 text-xs">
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
                className="min-h-[44px] px-4 text-xs uppercase tracking-[0.2em] border border-champagne/30 text-cream/75 hover:border-champagne/70 hover:text-cream disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-champagne"
              >
                {isPending && aktiv === row.id ? "Bestätige…" : "Teilnahme bestätigen"}
              </button>
            ) : (
              <span className="text-green-300/90 text-xs uppercase tracking-[0.2em]">Bestätigt</span>
            )}
            {meldung?.id === row.id && (
              // Aura P3: Fehler als Alarm ansagen, Erfolg als Statusmeldung
              <p role={meldung.ok ? "status" : "alert"} className={`w-full text-sm ${meldung.ok ? "text-green-300/90" : "text-red-300"}`}>
                {meldung.text}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
