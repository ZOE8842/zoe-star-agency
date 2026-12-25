export const FILTERS = [
  { key: "all", label: "Alle" },
  { key: "unread", label: "Ungelesen" },
  { key: "waiting", label: "Wartet" },
  { key: "broadcast", label: "Broadcast" },
  { key: "direct", label: "Direkt" },
] as const;
export type FilterKey = (typeof FILTERS)[number]["key"];

export function inboxReturn(role: string, filter: unknown) {
  if (role !== "admin" || !FILTERS.some(f => f.key === filter)) return "/portal/inbox";
  return filter === "all" ? "/portal/admin/messages" : "/portal/admin/messages?f=" + filter;
}
