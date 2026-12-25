"use client";

import { useLayoutEffect, useRef, useState } from "react";

interface Props {
  src: string;
  alt?: string;
}

/**
 * Event-Cover · klickbar mit Lightbox.
 * - Thumb: object-contain auf dunklem Background (kein Cropping)
 * - Click → Fullscreen-Overlay, dort overflow-auto · zoom via pinch/scroll
 * - Close: X, ESC, Klick außerhalb des Bildes
 */
export function EventCoverLightbox({ src, alt = "" }: Props) {
  const [open, setOpen] = useState(false);

  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!open || !modal) return;
    const opener = trigger.current;
    const prev = document.body.style.overflow;
    modal.showModal();
    closeButton.current?.focus({ preventScroll: true });
    document.body.style.overflow = "hidden";
    return () => {
      modal.close();
      document.body.style.overflow = prev;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <>
      <button
        ref={trigger}
        aria-haspopup="dialog"
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Bild groß öffnen"
        className="block w-full border border-champagne/15 mb-8 bg-black/40 active:opacity-80 hover:border-champagne/40 transition-all cursor-pointer relative group"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          className="w-full h-auto max-h-[70vh] object-contain mx-auto"
        />
        {/* Click-Hint Badge · zeigt Tappability */}
        <span className="absolute top-2 right-2 text-[10px] uppercase tracking-[0.2em] px-2 py-1 bg-black/70 border border-champagne/40 text-champagne/85 group-hover:bg-black/90">
          🔍 Vollbild
        </span>
      </button>

      {open && (
        <dialog
          ref={dialog}
          aria-label={alt.trim() ? "Eventbild – " + alt.trim() : "Eventbild in Vollansicht"}
          aria-modal="true"
          className="fixed inset-0 m-0 h-full w-full max-h-none max-w-none border-0 p-0 bg-black/95 open:flex items-start justify-center overflow-auto"
          onClick={() => setOpen(false)}
          onCancel={(event) => { event.preventDefault(); setOpen(false); }}
          onKeyDown={(event) => {
            // Der Schließen-Knopf ist das einzige Bedienelement im Bilddialog.
            if (event.key === "Tab") {
              event.preventDefault();
              closeButton.current?.focus({ preventScroll: true });
            }
          }}
        >
          <button
            ref={closeButton}
            type="button"
            onClick={(e) => { e.stopPropagation(); setOpen(false); }}
            aria-label="Schließen"
            className="fixed top-4 right-4 z-[10000] w-11 h-11 inline-flex items-center justify-center text-champagne text-3xl leading-none bg-black/60 border border-champagne/40 rounded-full active:opacity-70"
          >
            ×
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt}
            onClick={(e) => e.stopPropagation()}
            className="max-w-none w-auto h-auto md:max-w-[95vw] md:max-h-[95vh] m-auto"
            style={{ touchAction: "pinch-zoom" }}
          />
        </dialog>
      )}
    </>
  );
}
