export const INBOX_WINDOW = 150;

type DirectMessage = {
  id: string;
  sender_id: string | null;
  recipient_id: string | null;
  recipient_group: string | null;
  subject: string | null;
};

// Beide Seiten lesen dieselbe Reihenfolge, neueste Nachricht zuerst.
export function waitingIds(messages: DirectMessage[], admins: { id: string }[]) {
  const adminIds = new Set(admins.map(a => a.id));
  const seen = new Set<string>();
  const waiting = new Set<string>();
  for (const m of messages) {
    const { sender_id: a, recipient_id: b } = m;
    if (m.recipient_group != null || !a || !b) continue;
    const subject = (m.subject ?? "").trim().replace(/^(re:\s*)+/i, "").trim().toLowerCase();
    const key = JSON.stringify([a < b ? a : b, a < b ? b : a, subject]);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!adminIds.has(a) && adminIds.has(b)) waiting.add(m.id);
  }
  return waiting;
}

export function knownCount(result: { count: number | null; error: unknown }) {
  const n = result.count;
  return !result.error && n != null && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

export function operationTotal(counts: (number | null)[]) {
  if (counts.includes(null)) return null;
  return counts.reduce<number>((sum, n) => sum + (n ?? 0), 0);
}
