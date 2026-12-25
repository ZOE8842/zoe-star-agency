import Link from "next/link";
import { requireAdmin } from "@/lib/supabase/auth-helpers";

const pageSize = 25;
const labels: Record<string, string> = {
  open: "Offen", in_progress: "In Bearbeitung", resolved: "Gelöst", closed: "Geschlossen",
};

export default async function TicketsPage({ searchParams }: {
  searchParams: Promise<{ status?: string; seite?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const open = params.status === "offen";
  const n = Number(params.seite);
  const page = Number.isSafeInteger(n * pageSize) && Number.isInteger(n) && n > 0 ? n : 1;
  const start = (page - 1) * pageSize;
  const href = (target: number) => `/portal/admin/tickets?${open ? "status=offen&" : ""}seite=${target}`;

  // Eine zusätzliche Zeile belegt, ob es eine Folgeseite gibt.
  // Rueckgabewert zuweisen: nicht auf das Selbstveraendern des Builders verlassen (Oberchat, 25.12.)
  let query = supabase.from("support_tickets").select("id, subject, status, created_at");
  if (open) query = query.in("status", ["open", "in_progress"]);
  const { data, error } = await query.order("created_at", { ascending: false })
    .order("id").range(start, start + pageSize);

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 text-cream">
      <Link href="/portal/admin?ansicht=klassisch" className="text-sm text-champagne">← Zur Adminübersicht</Link>
      <h1 className="heading-display my-6 text-3xl">Support-Anfragen</h1>
      <nav aria-label="Ticketstatus" className="mb-5 flex flex-wrap gap-2 text-sm">
        <Link href="/portal/admin/tickets?status=offen" aria-current={open ? "page" : undefined}
          className="rounded-full border border-champagne/30 px-4 py-3 aria-[current=page]:bg-champagne/15">Offen und in Bearbeitung</Link>
        <Link href="/portal/admin/tickets" aria-current={!open ? "page" : undefined}
          className="rounded-full border border-champagne/30 px-4 py-3 aria-[current=page]:bg-champagne/15">Alle</Link>
      </nav>
      {error || !data ? (
        <p role="status">Die Anfragen konnten nicht geladen werden.</p>
      ) : data.length === 0 ? (
        <p>Keine Anfragen auf dieser Seite.</p>
      ) : (
        <ul className="divide-y divide-champagne/15">
          {data.slice(0, pageSize).map(ticket => (
            <li key={ticket.id} className="py-4">
              <div className="flex flex-wrap justify-between gap-2 text-sm text-champagne">
                <span>{labels[ticket.status] ?? "Status unbekannt"}</span>
                <time dateTime={ticket.created_at} className="text-cream/65">
                  {new Date(ticket.created_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })}
                </time>
              </div>
              <Link prefetch={false}
                href={`/portal/admin/tickets/${encodeURIComponent(ticket.id)}?${open ? "status=offen&" : ""}seite=${page}`}
                className="mt-1 block min-h-11 break-words py-2 underline underline-offset-4 hover:text-champagne">
                {ticket.subject.trim() || "Anfrage ohne Betreff"}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <nav aria-label="Ticketseiten" className="mt-6 flex items-center justify-between gap-2 text-sm">
        {page > 1 && <Link className="py-3 text-champagne" href={href(page - 1)}>Zurück</Link>}
        <span>Seite {page}</span>
        {!error && data && data.length > pageSize && <Link className="py-3 text-champagne" href={href(page + 1)}>Weiter</Link>}
      </nav>
    </main>
  );
}
