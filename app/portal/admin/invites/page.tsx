import { inviteExpired, inviteWindow } from "@/lib/invite-status";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { InviteGenerator } from "./InviteGenerator";

export default async function AdminInvitesPage({ searchParams }: {
  searchParams: Promise<{ status?: string | string[]; seite?: string | string[] }>;
}) {
  const { supabase, profile } = await requireAdmin();

  const { status, seite } = await searchParams;
  const open = status === "offen";
  const size = 100;
  const page = typeof seite === "string" && /^[1-9]\d{0,6}$/.test(seite) ? Number(seite) : 1;
  const start = (page - 1) * size;
  const href = (n: number) => `/portal/admin/invites?${open ? "status=offen&" : ""}seite=${n}`;
  const now = new Date();
  const query = supabase.from("invites")
    .select("id, code, intended_role, created_at, expires_at, used_at", { count: "exact" });
  const filtered = open ? query.is("used_at", null).or(inviteWindow(now)) : query;
  const { data: invites, error, count, status: httpStatus } = await filtered
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .range(start, start + size - 1);
  // Beim Blättern kann die letzte Seite z.B. durch abgelaufene Einladungen entfallen.
  const pastEnd = page > 1 && httpStatus === 416 && error?.code === "PGRST103";
  const failed = !!error || !invites || count == null ||
    invites.length !== Math.max(0, Math.min(size, count - start));

  return (
    <>
      <PortalNav userId={profile.id}
        displayName={profile.display_name} email={profile.email}
        avatarUrl={profile.avatar_url} isAdmin />
      <main className="container-luxe py-12 md:py-20">
        <section className="mb-14 md:mb-16">
          <p className="eyebrow mb-5">Admin · Invites</p>
          <h1 className="heading-display text-4xl md:text-6xl leading-[1.05]">
            Invite <span className="text-champagne">codes.</span>
          </h1>
          <p className="text-cream/55 text-sm md:text-base mt-3 italic font-display max-w-2xl">
            Eine Einladung ist kein Formular. Sie ist eine Geste.
          </p>
          <div className="hero-mark" />
        </section>

        <InviteGenerator adminId={profile.id} />

        <nav aria-label="Einladungen" className="mt-20 mb-6 flex flex-wrap gap-5 text-champagne">
          <a href="/portal/admin/invites" aria-current={!open ? "page" : undefined} className="aria-[current=page]:underline">Alle</a>
          <a href="/portal/admin/invites?status=offen" aria-current={open ? "page" : undefined} className="aria-[current=page]:underline">Offen</a>
          {!failed && <span>{count} insgesamt</span>}
        </nav>
        {pastEnd || (!failed && !invites.length) ? (
          <p role="status">Keine Einladungen auf dieser Seite.{" "}
            {page > 1 && <a className="text-champagne" href={href(1)}>Zur ersten Seite</a>}
          </p>
        ) : failed ? <p role="status">Die Einladungen konnten nicht vollständig geladen werden.</p>
          : <div className="border border-champagne/15 overflow-x-auto">
          <table className="w-full">
            <thead className="bg-champagne/5">
              <tr className="text-left">
                <Th>Code</Th>
                <Th>Rolle</Th>
                <Th>Erstellt</Th>
                <Th>Ablauf</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {invites.map((inv) => (
                <tr key={inv.id} className="border-t border-champagne/10">
                  <td className="px-4 py-3 font-mono text-sm text-champagne">{inv.code}</td>
                  <td className="px-4 py-3 text-cream/70 text-xs uppercase tracking-[0.2em]">{inv.intended_role}</td>
                  <td className="px-4 py-3 text-cream/40 text-xs">{new Date(inv.created_at).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })}</td>
                  <td className="px-4 py-3 text-cream/40 text-xs">
                    {inv.expires_at ? new Date(inv.expires_at).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }) : "—"}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {inv.used_at
                      ? <span className="text-cream/40">Verwendet am {new Date(inv.used_at).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })}</span>
                      : inviteExpired(inv.expires_at, now)
                        ? <span className="text-red-300">Abgelaufen</span>
                        : <span className="text-champagne">Offen</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
        <nav aria-label="Einladungsseiten" className="mt-6 flex flex-wrap justify-between gap-5 text-champagne">
          {page > 1 && <a href={href(page - 1)}>Zurück</a>}
          <span>Seite {page}</span>
          {!failed && start + size < count && <a href={href(page + 1)}>Weiter</a>}
        </nav>
      </main>
    </>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th className="px-4 py-3 text-[10px] uppercase tracking-[0.25em] text-champagne font-medium">
      {children}
    </th>
  );
}
