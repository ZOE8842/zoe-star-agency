import Link from "next/link";
import { requireAdmin } from "@/lib/supabase/auth-helpers";

export const dynamic = "force-dynamic";
const statuses: Record<string, string> = {
  open: "Offen", in_progress: "In Bearbeitung", resolved: "Gelöst", closed: "Geschlossen",
};
const categories: Record<string, string> = {
  payout: "Auszahlung", contract: "Vertrag", event: "Veranstaltung",
  tech: "Technik", traffic: "Reichweite", general: "Allgemein",
};

export default async function TicketDetail({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; seite?: string; von?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const { id } = await params;
  const query = await searchParams;
  const n = Number(query.seite);
  const page = Number.isSafeInteger(n * 25) && Number.isInteger(n) && n > 0 ? n : 1;
  const overview = query.von === "uebersicht";
  const back = overview ? "/portal/admin?ansicht=klassisch"
    : `/portal/admin/tickets?${query.status === "offen" ? "status=offen&" : ""}seite=${page}`;

  async function readTicket() {
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return null;
    try {
      const { data, error } = await supabase.from("support_tickets")
        .select("subject, body, category, status, created_at").eq("id", id).maybeSingle();
      return error ? undefined : data;
    } catch {
      return undefined;
    }
  }
  const ticket = await readTicket();
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 text-cream">
      <Link prefetch={false} className="inline-block py-3 text-sm text-champagne" href={back}>
        {overview ? "← Zur Adminübersicht" : "← Zu den Support-Anfragen"}
      </Link>
      <p className="eyebrow mt-6">Support-Anfrage</p>
      {ticket == null ? (
        <p role="status" className="mt-4">{ticket === null
          ? "Diese Anfrage ist nicht verfügbar." : "Die Anfrage konnte nicht geladen werden."}</p>
      ) : (
        <article>
          <h1 className="heading-display my-5 break-words text-3xl">{ticket.subject.trim() || "Anfrage ohne Betreff"}</h1>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-champagne">
            <span>{statuses[ticket.status] ?? "Status unbekannt"}</span>
            <span>{categories[ticket.category] ?? "Kategorie unbekannt"}</span>
            <time dateTime={ticket.created_at} className="text-cream/65">
              {new Date(ticket.created_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })}
            </time>
          </div>
          <p className="mt-6 whitespace-pre-wrap break-words border-t border-champagne/20 pt-6 leading-relaxed">
            {ticket.body.trim() ? ticket.body : "Kein Nachrichtentext vorhanden."}
          </p>
        </article>
      )}
    </main>
  );
}
