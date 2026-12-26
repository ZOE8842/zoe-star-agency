"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signupForEvent, cancelEventSignup } from "./actions";

export function SignupButtons({
  eventId,
  signedUp,
  confirmed = false,
  disabled,
  disabledReason,
}: {
  eventId: string;
  signedUp: boolean;
  // A14: bestätigte Teilnahme wie in der Liste als „Bestätigt“ zeigen
  confirmed?: boolean;
  disabled: boolean;
  disabledReason?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);

  // B11: Nach einem Fehler den Fokus auf die Meldung setzen, damit sie gelesen und angesagt wird.
  // Nach Erfolg verschwindet der geklickte Knopf (Neuladen); der Fokus geht dann auf die Erfolgsmeldung.
  useEffect(() => {
    if (error) errorRef.current?.focus();
    else if (done) doneRef.current?.focus();
  }, [error, done]);

  function run(was: "anmelden" | "stornieren") {
    setError(null);
    setDone(null);
    startTransition(async () => {
      try {
        const r = was === "anmelden" ? await signupForEvent(eventId) : await cancelEventSignup(eventId);
        if (!r.ok) setError(r.error ?? "Keine Bestätigung erhalten. Bitte den aktuellen Stand prüfen.");
        else if (was === "anmelden") setDone(r.bereits ? "Du warst bereits angemeldet." : "Du bist angemeldet.");
        else setDone(r.bereits ? "Es besteht keine aktive Anmeldung." : "Anmeldung storniert.");
      } catch {
        // A14: technische Ausnahme (z. B. Verbindung weg) – keine Erfolgsmeldung, Stand prüfen lassen
        setError("Keine Bestätigung erhalten. Bitte die Seite neu laden und den Stand prüfen.");
      } finally {
        router.refresh();
      }
    });
  }

  const meldungen = (
    <>
      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="text-red-300 text-sm focus:outline-none">
          {error}
        </p>
      )}
      {/* Statusbereich bleibt im Dokument, nur der Text wechselt (zuverlässige Ansage) */}
      <p ref={doneRef} tabIndex={-1} role="status" className={done ? "text-green-300/90 text-sm focus:outline-none" : "sr-only"}>
        {done ?? ""}
      </p>
    </>
  );

  if (disabled && !signedUp) {
    return (
      <div className="space-y-2">
        <p className="text-cream/60 text-sm">{disabledReason ?? "Anmeldung aktuell nicht möglich."}</p>
        {meldungen}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {signedUp ? (
        <div className="flex items-center gap-4 flex-wrap">
          <span className="px-3 py-1.5 bg-champagne text-ink text-xs uppercase tracking-[0.2em]">
            {confirmed ? "Bestätigt" : "Angemeldet"}
          </span>
          <button
            type="button"
            onClick={() => run("stornieren")}
            disabled={isPending}
            className="min-h-[44px] px-2 text-cream/70 hover:text-red-300 text-xs uppercase tracking-[0.2em] disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-champagne"
          >
            {isPending ? "Storniere…" : "Anmeldung stornieren"}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => run("anmelden")}
          disabled={isPending}
          className="btn-cta btn-shimmer disabled:opacity-50"
        >
          {isPending ? "Sende…" : "Im Portal anmelden"}
          {!isPending && <span className="btn-cta-arrow" aria-hidden>→</span>}
        </button>
      )}
      {meldungen}
    </div>
  );
}
