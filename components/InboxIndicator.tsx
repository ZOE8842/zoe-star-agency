import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { cache } from "react";
import { inboxGroups } from "./inbox/GroupConversationList";
import { unreadMessages, unreadSystem } from "@/lib/inbox/counts";

interface Props {
  userId: string;
  variant?: "dot" | "bell";
}

// PortalNav zeigt dieselbe Anzahl an drei Stellen innerhalb eines Requests.
const counts = cache(async (userId: string) => {
  const db = await createClient();
  const [messages, system, memberships] = await Promise.all([
    unreadMessages(db, userId),
    unreadSystem(db, userId),
    inboxGroups(userId),
  ]);
  const groups = memberships?.filter(m => m.unread).length ?? null;
  const total = messages === null || system === null || groups === null
    ? null : messages + system + groups;
  const target = (groups ?? 0) > Math.max(messages ?? 0, system ?? 0)
    ? "/portal/inbox?tab=groups"
    : (system ?? 0) > (messages ?? 0) ? "/portal/inbox?tab=system" : "/portal/inbox";
  return { total, target };
});

export async function InboxIndicator({ userId, variant = "dot" }: Props) {
  const { total, target } = await counts(userId);
  const label = total === null ? "Inbox · Anzahl nicht verfügbar"
    : total === 0 ? "Inbox" : `Inbox · ${total} ungelesen`;
  if (variant === "dot") {
    if (total === null) return <span aria-label={label}> –</span>;
    if (total === 0) return null;
    return (
      <span
        aria-label={label}
        className="inline-block w-1 h-1 rounded-full bg-champagne ml-1.5 align-middle"
      />
    );
  }

  const display = total === null ? "–" : total > 99 ? "99+" : String(total);
  return (
    <Link
      href={target}
      prefetch={false}
      aria-label={label}
      className="relative inline-flex items-center justify-center w-9 h-9 text-cream/65 hover:text-champagne transition-colors"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {total !== 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-champagne text-ink text-[9px] font-medium leading-[16px] text-center">
          {display}
        </span>
      )}
    </Link>
  );
}
