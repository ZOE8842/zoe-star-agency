// ZOE Heute 1.6 · Karten "Offene Aufgaben" (Server-Komponente, nur Anzeige).
// Jede Karte: Anzahl oder "–" mit Grund, Bezugszeitraum, ein Knopf zur Seite mit der Aufgabe.
// Kein Versand, keine Schreibaktion: die Knöpfe sind normale Links.

import Link from "next/link";
import type { TaskCard } from "@/lib/heute/aufgaben";

export function OffeneAufgaben({ cards }: { cards: TaskCard[] }) {
  return (
    <section className="mt-3" aria-label="Offene Aufgaben">
      <h2 className="mb-2 text-sm font-semibold text-champagne">Offene Aufgaben</h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {cards.map((c) => (
          <article key={c.key} className="flex flex-col rounded-xl border border-cream/10 bg-ink-100/60 p-3">
            <p className="text-[11px] leading-tight text-cream/65">{c.title}</p>
            <p className={`mt-1 font-semibold tabular-nums ${c.value === null ? "text-base text-amber-300" : "text-2xl"}`}>
              {c.value === null ? `– ${c.why ?? ""}` : c.value}
            </p>
            <p className="mt-0.5 break-words text-[11px] text-cream/50">{c.detail}</p>
            <Link
              href={c.href}
              className="mt-2 inline-flex min-h-[40px] items-center self-start rounded-lg border border-champagne/40 px-3 text-sm text-champagne"
            >
              {c.action}
            </Link>
          </article>
        ))}
      </div>
    </section>
  );
}
