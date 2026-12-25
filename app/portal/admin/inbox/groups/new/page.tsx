import { allRows } from "@/lib/inbox/rows";
import Link from "next/link";
import { requireManagerOrAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { CreateGroupForm } from "./CreateGroupForm";

export const dynamic = "force-dynamic";

export default async function NewGroupPage() {
  const { supabase, profile } = await requireManagerOrAdmin();

  const profiles = await allRows((a, b) => supabase
    .from("profiles")
    .select("id, display_name, tiktok_username, role", { count: "exact" })
    .in("role", ["creator", "manager", "admin"])
    .eq("status", "active")
    .order("display_name", { ascending: true }).order("id").range(a, b), p => p.id);

  const members = (profiles ?? [])
    .filter((p) => p.id !== profile.id)
    .map((p) => ({
      id: p.id,
      label: p.display_name?.trim() || p.tiktok_username || "Profil ohne Namen",
      hint: p.tiktok_username ? `@${p.tiktok_username}` : undefined,
      role: p.role,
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
      <main className="container-luxe py-12 md:py-16 max-w-2xl">
        <div className="mb-8">
          <Link
            href="/portal/admin/inbox/groups"
            className="text-cream/45 hover:text-champagne text-[11px] uppercase tracking-[0.25em]"
          >
            ← Gruppen
          </Link>
        </div>
        <p className="eyebrow mb-3">Neue Gruppe</p>
        <h1 className="font-display italic text-cream text-3xl md:text-4xl mb-8">
          Gruppe anlegen.
        </h1>
        {profiles ? <CreateGroupForm members={members} />
          : <p role="alert">Die Profilliste konnte nicht vollständig geladen werden. Bitte neu laden.</p>}
      </main>
    </>
  );
}
