"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminDeleteEvent } from "../actions";

// B11: Löschen braucht eine eigene, getrennte Bestätigung. Der erste Klick öffnet nur die Rückfrage.
// An der Stelle des ersten Knopfs steht dann der Fragetext, darunter zuerst „Abbrechen“ (bekommt den Fokus) und
// danach „Endgültig löschen“. Dieser Knopf ist für eine kurze Sperrzeit sichtbar gesperrt (aria-disabled);
// ein Doppeltipp oder gehaltenes Enter löscht also nie.
export const SPERRZEIT_MS = 700;

export function DeleteEventButton({ eventId, title, returnTo }: { eventId: string; title: string; returnTo: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [openedAt, setOpenedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abbrechenRef = useRef<HTMLButtonElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const fehlerRef = useRef<HTMLParagraphElement>(null);
  const [fokusZurueck, setFokusZurueck] = useState(false);

  const [bereit, setBereit] = useState(false);

  // Fokus beim Öffnen auf den sicheren Knopf, beim Schließen zurück auf „Event löschen“, bei Fehler auf die Meldung
  useEffect(() => {
    if (confirming) abbrechenRef.current?.focus();
  }, [confirming]);
  // Sichtbare Sperrzeit nach dem Öffnen der Rückfrage
  useEffect(() => {
    if (!confirming) { setBereit(false); return; }
    const t = setTimeout(() => setBereit(true), SPERRZEIT_MS);
    return () => clearTimeout(t);
  }, [confirming]);
  useEffect(() => {
    if (error) fehlerRef.current?.focus();
    else if (fokusZurueck) startRef.current?.focus();
  }, [error, fokusZurueck]);

  function openConfirm() {
    setError(null);
    setFokusZurueck(false);
    setOpenedAt(Date.now());
    setConfirming(true);
  }

  function abbrechen() {
    setConfirming(false);
    setFokusZurueck(true);
  }

  function doDelete() {
    // Doppeltipp: Vor Ablauf der Sperrzeit zählt der Klick nicht (Zeitvergleich als zweite Sicherung zur Anzeige)
    if (isPending || !bereit || Date.now() - openedAt < SPERRZEIT_MS) return;
    setError(null);
    startTransition(async () => {
      try {
        const r = await adminDeleteEvent(eventId);
        if (!r.ok) {
          setConfirming(false);
          setError(r.error ?? "Löschen nicht bestätigt. Bitte zuerst die Eventliste prüfen.");
          return;
        }
        router.push(returnTo);
        router.refresh();
      } catch {
        setConfirming(false);
        setError("Löschen nicht bestätigt. Bitte zuerst die Eventliste prüfen.");
      }
    });
  }

  const kurz = `${title.slice(0, 40)}${title.length > 40 ? "…" : ""}`;
  const knopf = "min-h-[44px] px-4 py-2 text-xs uppercase tracking-[0.2em] border transition-colors disabled:opacity-50 " +
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300";

  return (
    <div className="space-y-3">
      {!confirming ? (
        <button
          ref={startRef}
          type="button"
          onClick={openConfirm}
          disabled={isPending}
          className={`${knopf} border-red-500/40 text-red-300 hover:border-red-500/70 hover:bg-red-500/10`}
        >
          Event löschen
        </button>
      ) : (
        <div role="group" aria-labelledby="loeschen-frage" className="border border-red-500/50 bg-red-500/10 p-4 space-y-3">
          <p id="loeschen-frage" className="text-cream/85 text-sm">
            „{kurz}“ endgültig löschen? Das lässt sich nicht rückgängig machen.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              ref={abbrechenRef}
              type="button"
              onClick={abbrechen}
              disabled={isPending}
              className={`${knopf} border-cream/30 text-cream/85 hover:border-cream/60`}
            >
              Abbrechen
            </button>
            <button
              type="button"
              onClick={doDelete}
              disabled={isPending}
              aria-disabled={!bereit}
              className={`${knopf} bg-red-500/20 border-red-500/70 text-red-100 hover:bg-red-500/30 aria-disabled:opacity-50 aria-disabled:cursor-not-allowed`}
            >
              {isPending ? "Lösche…" : "Endgültig löschen"}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p ref={fehlerRef} tabIndex={-1} role="alert" className="text-red-300 text-sm focus:outline-none">{error}</p>
      )}
    </div>
  );
}
