import { rosterParams, rosterSearch, type RosterParams } from "./roster";
import { requireManagerOrAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { UserRow } from "./UserRow";

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<RosterParams> }) {
  const { supabase, profile } = await requireManagerOrAdmin();

  const isAdmin = profile.role === "admin";

  const { active, page } = rosterParams(await searchParams);
  const size = 50;
  const start = (page - 1) * size;
  const href = (n: number) => "/portal/admin/users" + rosterSearch(active, n);
  let query = supabase.from("profiles")
    .select("id, email, tiktok_username, display_name, role, status, joined_at", { count: "exact" });
  if (!isAdmin) query = query.eq("manager_id", profile.id);
  if (active || !isAdmin) query = query.eq("role", "creator");
  if (active) query = query.eq("status", "active");

  const { data: users, count, error, status: httpStatus } = await query
    .order("joined_at", { ascending: false }).order("id", { ascending: true })
    .range(start, start + size - 1);
  const pastEnd = page > 1 && httpStatus === 416 && error?.code === "PGRST103";
  const failed = !!error || !users || count == null ||
    users.length !== Math.max(0, Math.min(size, count - start));

  return (
    <>
      <PortalNav userId={profile.id}
        displayName={profile.display_name} email={profile.email}
        avatarUrl={profile.avatar_url}
        isAdmin={isAdmin}
        isManager={profile.role === "manager"} />
      <main className="container-luxe py-16">
        <p className="eyebrow mb-3">{isAdmin ? "Roster" : "Mein Roster"}</p>
        <h1 className="heading-display text-4xl md:text-5xl mb-12">
          {isAdmin ? (
            <>User <span className="text-champagne">management.</span></>
          ) : (
            <>Meine <span className="text-champagne">Creator.</span></>
          )}
        </h1>

        <nav aria-label="Roster-Filter" className="mb-5 flex flex-wrap gap-5 text-champagne">
          <a href="/portal/admin/users" aria-current={!active ? "page" : undefined} className="aria-[current=page]:underline">Alle</a>
          <a href="/portal/admin/users?status=aktiv" aria-current={active ? "page" : undefined} className="aria-[current=page]:underline">Aktive Creator</a>
          {!failed && <span>{count} insgesamt</span>}
        </nav>
        {pastEnd || (!failed && !users.length) ? (
          <p role="status">Keine Profile auf dieser Seite.{" "}
            {page > 1 && <a className="text-champagne" href={href(1)}>Zur ersten Seite</a>}
          </p>
        ) : failed ? <p role="status">Die Profile konnten nicht vollständig geladen werden.</p>
          : <div className="border border-champagne/15 overflow-x-auto">
          <table className="w-full">
            <thead className="bg-champagne/5">
              <tr className="text-left">
                <Th>Display</Th>
                <Th>TikTok</Th>
                <Th>Email</Th>
                <Th>Role</Th>
                <Th>Status</Th>
                <Th>Joined</Th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => <UserRow key={`${u.id}:${u.role}:${u.status}`} user={u} isAdmin={isAdmin} search={rosterSearch(active, page)} />)}
            </tbody>
          </table>
        </div>}
        <nav aria-label="Roster-Seiten" className="mt-6 flex flex-wrap justify-between gap-5 text-champagne">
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
