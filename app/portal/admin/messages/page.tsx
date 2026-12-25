import { FILTERS, type FilterKey } from "@/lib/inbox/admin-return";
import { INBOX_WINDOW, waitingIds } from "./overview";
import Link from "next/link";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { BroadcastForm } from "./BroadcastForm";

export const dynamic = "force-dynamic";

const CATEGORY_LABEL: Record<string, string> = {
  broadcast: "Broadcast",
  direct: "Direkt",
  event: "Event",
  reminder: "Reminder",
  system: "System",
};

interface Props {
  searchParams: Promise<{ f?: string }>;
}

export default async function AdminMessagesPage({ searchParams }: Props) {
  const { supabase, profile } = await requireAdmin();
  const sp = await searchParams;
  const filterRaw = (sp.f || "all") as FilterKey;
  const filter: FilterKey = FILTERS.some((f) => f.key === filterRaw) ? filterRaw : "all";

  // Erst die Beteiligung bestimmen, damit fremde Nachrichten keinen Platz im Fenster belegen.
  const { data: recentRaw, error: messageError } = await supabase
    .from("messages")
    .select("id, subject, category, sender_id, recipient_id, recipient_group, conversation_id, requires_ack, sent_at")
    .or(`sender_id.eq.${profile.id},recipient_id.eq.${profile.id},recipient_group.eq.all_creators`)
    .order("sent_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(INBOX_WINDOW);
  const recent = (recentRaw ?? []).filter(m =>
    m.sender_id === profile.id || m.recipient_id === profile.id || m.recipient_group === "all_creators");

  // Alle Admin-IDs holen — Threads gelten als "wartet auf Antwort", wenn
  // die letzte Message von einem Nicht-Admin an einen Admin ging.
  const { data: admins, error: adminError } = await supabase
    .from("profiles")
    .select("id")
    .eq("role", "admin");
  const messagesMissing = !!messageError || !recentRaw;
  const waitingMissing = messagesMissing || !!adminError || !admins;
  const waitingSet = waitingMissing ? new Set<string>() : waitingIds(recent, admins);

  // Namen aller Sender/Recipients holen
  const ids = new Set<string>();
  for (const m of recent) {
    if (m.sender_id) ids.add(m.sender_id);
    if (m.recipient_id) ids.add(m.recipient_id);
  }
  const nameMap = new Map<string, string>();
  if (ids.size > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", Array.from(ids));
    (profiles ?? []).forEach((p) => nameMap.set(p.id, p.display_name));
  }

  // Ungelesen-Set: messages, bei denen der Admin recipient ist und kein read_at vorliegt
  const ownRecipientIds = recent.filter((m) => m.recipient_id === profile.id).map((m) => m.id);
  let readsMissing = messagesMissing;
  const unreadSet = new Set<string>();
  if (ownRecipientIds.length > 0) {
    const { data: reads, error: readError } = await supabase
      .from("message_reads")
      .select("message_id, read_at")
      .eq("reader_id", profile.id)
      .in("message_id", ownRecipientIds);
    readsMissing = !!readError || !reads;
    const readIds = new Set((reads ?? []).filter((r) => r.read_at).map((r) => r.message_id));
    for (const id of ownRecipientIds) {
      if (!readsMissing && !readIds.has(id)) unreadSet.add(id);
    }
  }

  // Filter anwenden — Broadcasts haben recipient_group!=null, Direct hat recipient_id!=null
  const isBroadcastMsg = (m: typeof recent[number]) => m.recipient_group != null;
  const isDirectMsg = (m: typeof recent[number]) => m.recipient_group == null && m.recipient_id != null;

  const unavailable = (key: FilterKey) => messagesMissing || (key === "waiting" && waitingMissing) || (key === "unread" && readsMissing);
  const filtered = unavailable(filter) ? [] : recent.filter((m) => {
    if (filter === "unread") return unreadSet.has(m.id);
    if (filter === "waiting") return waitingSet.has(m.id);
    if (filter === "broadcast") return isBroadcastMsg(m);
    if (filter === "direct") return isDirectMsg(m);
    return true;
  });

  // Counts fuer Filter-Pills
  const counts: Record<FilterKey, number> = {
    all: recent.length,
    unread: unreadSet.size,
    waiting: waitingSet.size,
    broadcast: recent.filter(isBroadcastMsg).length,
    direct: recent.filter(isDirectMsg).length,
  };

  return (
    <>
      <PortalNav userId={profile.id}
        displayName={profile.display_name} email={profile.email}
        avatarUrl={profile.avatar_url} isAdmin />
      <main className="container-luxe py-16">
        <p className="eyebrow mb-3">Admin · Messages</p>
        <h1 className="heading-display text-4xl md:text-5xl mb-12">
          Broadcast <span className="text-champagne">·</span> Direct
        </h1>

        <BroadcastForm senderId={profile.id} />

        <div className="mt-16 mb-4 flex items-baseline justify-between gap-4 flex-wrap">
          <p className="eyebrow">Letzte {INBOX_WINDOW} Nachrichten</p>
          <p className="text-cream/40 text-[10px] uppercase tracking-[0.25em]">
            {!unavailable(filter) && filtered.length + " von " + recent.length}
          </p>
        </div>

        <p className="mb-4 text-sm text-cream/70">
          Bei Direktnachrichten siehst du nur Nachrichten, die du selbst gesendet oder erhalten hast.
        </p>
        <div className="flex flex-wrap gap-2 mb-6">
          {FILTERS.map((f) => {
            const active = f.key === filter;
            const c = counts[f.key];
            return (
              <Link
                key={f.key}
                href={f.key === "all" ? "/portal/admin/messages" : `/portal/admin/messages?f=${f.key}`}
                className={`px-3 py-1.5 text-[10px] uppercase tracking-[0.25em] border transition-colors ${
                  active
                    ? "bg-champagne text-ink border-champagne"
                    : "border-champagne/20 text-cream/55 hover:border-champagne/60 hover:text-cream"
                }`}
              >
                {f.label}
                {unavailable(f.key) ? " –" : c > 0 && <span className="ml-2 opacity-65">{c}</span>}
              </Link>
            );
          })}
        </div>

        {(waitingMissing || readsMissing) && (
          <p role="status" className="mb-4 text-champagne">
            {messagesMissing ? "Nachrichten konnten nicht geladen werden." : "Einige Filter sind momentan nicht verfügbar."}
          </p>
        )}
        {!unavailable(filter) && filtered.length === 0 && (
          <div className="border border-champagne/15 p-8 text-center">
            <p className="text-cream/45 text-sm">Keine Nachrichten in diesem Filter.</p>
          </div>
        )}

        <div className="space-y-2">
          {filtered.map((m) => {
            const isBroadcast = m.recipient_group != null;
            const isOwnRecipient = m.recipient_id === profile.id;
            const unread = isOwnRecipient && unreadSet.has(m.id);
            const waiting = waitingSet.has(m.id);
            const sender = m.sender_id ? nameMap.get(m.sender_id) : null;
            const recipient = m.recipient_id ? nameMap.get(m.recipient_id) : null;
            const targetLabel = m.conversation_id ? "Gruppenchat" : isBroadcast
              ? "@all_creators"
              : recipient
              ? `@ ${recipient}`
              : "direct";

            return (
              <Link
                key={m.id}
                prefetch={false}
                href={m.conversation_id
                  ? `/portal/inbox/group/${m.conversation_id}`
                  : `/portal/inbox/${m.id}?adminFilter=${filter}`}
                className="border border-champagne/15 hover:border-champagne/50 hover:bg-champagne/5 p-5 flex items-center justify-between gap-4 transition-colors group"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-3 mb-1 flex-wrap">
                    {unread && (
                      <span className="w-1.5 h-1.5 rounded-full bg-champagne" aria-label="ungelesen" />
                    )}
                    <span className="eyebrow">{CATEGORY_LABEL[m.category] || m.category}</span>
                    {m.requires_ack && (
                      <span className="text-[10px] uppercase tracking-[0.2em] text-champagne">Ack</span>
                    )}
                    {waiting && (
                      <span className="text-[10px] uppercase tracking-[0.25em] px-1.5 py-0.5 bg-champagne text-ink">
                        Wartet
                      </span>
                    )}
                    <span className="text-cream/40 text-[10px] uppercase tracking-[0.2em]">
                      {targetLabel}
                    </span>
                    {sender && (
                      <span className="text-cream/40 text-[10px] uppercase tracking-[0.2em]">
                        von {sender}
                      </span>
                    )}
                  </div>
                  <h3 className="font-display italic text-lg text-cream group-hover:text-champagne transition-colors truncate">
                    {m.subject || "(ohne Betreff)"}
                  </h3>
                </div>
                <span className="text-cream/40 text-[10px] shrink-0">
                  {new Date(m.sent_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })}
                </span>
              </Link>
            );
          })}
        </div>
      </main>
    </>
  );
}
