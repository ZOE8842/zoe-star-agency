import { groupPage, type GroupQuery } from "../paging";
import { allRows } from "@/lib/inbox/rows";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { requireManagerOrAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { AddMemberButton, RemoveMemberButton } from "./MemberActions";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<GroupQuery>;
}

// Service-Role-Client fuer RLS-Bypass nach erfolgreichem requireAdmin().
// Grund: Conversations werden in createGroupConversation via Service-Role
// inserted; die zugehoerigen SELECT-RLS-Policies (cm_member_select)
// liefern fuer den Admin-Cookie erst nach Membership-Join Rows zurueck.
// Direkt nach Insert sieht der User-Cookie die frische Zeile nicht →
// notFound() fuer den Creator. Nach Admin-Check ist Service-Role sicher.
function srClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

export default async function AdminGroupDetailPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { profile } = await requireManagerOrAdmin();
  const sr = srClient();
  const { page, href } = groupPage(await searchParams);

  const { data: conv, error: loadError } = await sr
    .from("conversations")
    .select("id, type, title, created_by, created_at, last_message_at")
    .eq("id", id)
    .maybeSingle();
  if (loadError) return (
    <main className="container-luxe py-12">
      <p role="alert">Gruppe konnte nicht geladen werden. Bitte neu laden.</p>
      <Link href={href(page)}>Zur Gruppenliste</Link>
    </main>
  );
  if (!conv || !["group", "channel", "event"].includes(conv.type)) notFound();

  const [members, allProfiles] = await Promise.all([
    allRows((a, b) => sr.from("conversation_members")
      .select("id, profile_id, role", { count: "exact" })
      .eq("conversation_id", id).order("profile_id").range(a, b), row => row.profile_id),
    allRows((a, b) => sr.from("profiles")
      .select("id, display_name, tiktok_username, role", { count: "exact" })
      .in("role", ["creator", "manager", "admin"]).eq("status", "active")
      .order("display_name", { ascending: true }).order("id").range(a, b), row => row.id),
  ]);
  const memberIds = new Set((members ?? []).map(m => m.profile_id));
  const memberMap = new Map((allProfiles ?? []).map(p => [p.id, p]));
  // Inaktive bestehende Mitglieder bleiben erkennbar. Anfragen kurz halten.
  const remaining = [...memberIds].filter(pid => !memberMap.has(pid));
  for (let i = 0; i < remaining.length; i += 60) {
    const result = await sr.from("profiles").select("id, display_name, tiktok_username, role")
      .in("id", remaining.slice(i, i + 60));
    if (result.error || !result.data) break;
    for (const p of result.data) memberMap.set(p.id, p);
  }
  const incomplete = !members || remaining.some(pid => !memberMap.has(pid));
  const candidates = (allProfiles ?? [])
    .filter(p => !memberIds.has(p.id))
    .map((p) => ({
      id: p.id,
      label: p.display_name?.trim() || p.tiktok_username || "Profil ohne Namen",
      hint: p.tiktok_username ? `@${p.tiktok_username}` : undefined,
    }));

  return (
    <>
      <PortalNav
        userId={profile.id}
        displayName={profile.display_name}
        tiktokUsername={profile.tiktok_username}
        avatarUrl={profile.avatar_url}
        isAdmin={profile.role === "admin"}
        isManager={profile.role === "manager"}
      />
      <main className="container-luxe py-12 md:py-16 max-w-3xl">
        <div className="flex items-baseline justify-between gap-3 mb-8 flex-wrap">
          <Link
            href={href(page)}
            className="text-cream/45 hover:text-champagne text-[11px] uppercase tracking-[0.25em]"
          >
            ← Gruppen
          </Link>
          <Link
            href={`/portal/inbox/group/${conv.id}`}
            className="text-champagne hover:text-champagne-300 text-[10px] uppercase tracking-[0.25em]"
          >
            Chat oeffnen →
          </Link>
        </div>

        <p className="eyebrow mb-3">Admin · {conv.type === "channel" ? "Channel" : "Gruppe"}</p>
        <h1 className="font-display italic text-cream text-3xl md:text-5xl mb-2">
          {conv.title}
        </h1>
        <p className="text-cream/35 text-[10px] uppercase tracking-[0.25em] mb-12">
          Erstellt {new Date(conv.created_at).toLocaleDateString("de-DE")} ·
          {conv.last_message_at
            ? ` Letzte Nachricht ${new Date(conv.last_message_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}`
            : " Noch keine Nachricht"}
        </p>

        <section className="mb-10">
          {incomplete ? <p role="alert">Mitgliederliste nicht vollständig geladen. Bitte neu laden.</p> : (
            <>
              <div className="flex items-baseline justify-between mb-4">
                <p className="eyebrow">Mitglieder · {members?.length ?? 0}</p>
                {allProfiles ? <AddMemberButton conversationId={conv.id} candidates={candidates} />
                  : <p role="status">Die Profilauswahl konnte nicht geladen werden.</p>}
              </div>
              <ul className="space-y-2">
                {(members ?? []).map((m) => {
                  const p = memberMap.get(m.profile_id);
                  return (
                    <li key={m.id} className="flex items-center justify-between gap-3 border border-champagne/15 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-cream text-sm">{p?.display_name ?? "—"}</p>
                        <p className="text-cream/40 text-[10px] uppercase tracking-[0.22em]">
                          {p?.tiktok_username ? `@${p.tiktok_username} · ` : ""}{p?.role ?? "—"} · {m.role}
                        </p>
                      </div>
                      {m.role !== "owner" && (
                        <RemoveMemberButton conversationId={conv.id} profileId={m.profile_id} />
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      </main>
    </>
  );
}
