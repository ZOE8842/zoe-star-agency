// 06 · Yang-Export (Push 1.2). Nur aktuell bestätigte Antworten aus 0070, je stabiler ID und Version.
// Push-Zeit, nie die LIVE-Startempfehlung. Verzicht, gelöschte Zeiten, Ausgetretene und offene Antworten fallen weg.
// Kopieren ist kein Versand: Diese Funktion setzt keinen Status. "An Yang gesendet" bestätigt Nesip separat
// (push_admin_mark_sent mit genau der exportierten Version).

import { TIME_RE, addDays, yangText } from "./rules";

export interface OverviewRow {
  creator_id: string;
  handle: string;
  eligible: boolean;
  status: string;                // offen / gemeldet / verzichtet / verspaetet
  decision: string | null;       // times / no_push
  slots: string[] | null;
  version: number;
  sent_to_yang_at?: string | null;
  sent_version?: number | null;
}

export interface YangExport {
  text: string;
  lines: string[];
  items: { creatorId: string; handle: string; version: number; slots: number; alreadySent: boolean }[];
  skipped: { offen: number; verzichtet: number; nichtBerechtigt: number };
}

export function buildYang(rows: OverviewRow[], weekStart: string, opts: { onlyUnsent?: boolean } = {}): YangExport {
  const seen = new Set<string>();
  const entries: { key: string; line: string }[] = [];
  const items: YangExport["items"] = [];
  const skipped = { offen: 0, verzichtet: 0, nichtBerechtigt: 0 };
  const byId = new Map<string, OverviewRow>();
  for (const r of rows) {
    // je stabiler ID nur die aktuelle Zeile (höchste Version)
    const prev = byId.get(r.creator_id);
    if (!prev || r.version > prev.version) byId.set(r.creator_id, r);
  }
  for (const r of byId.values()) {
    if (!r.eligible) { skipped.nichtBerechtigt++; continue; }
    if (r.decision === "no_push") { skipped.verzichtet++; continue; }
    if (r.decision !== "times" || !Array.isArray(r.slots)) { skipped.offen++; continue; }
    const alreadySent = !!r.sent_to_yang_at && r.sent_version === r.version;
    if (opts.onlyUnsent && alreadySent) continue;
    let n = 0;
    r.slots.forEach((t, i) => {
      if (!t || !TIME_RE.test(t)) return;          // gelöschte/leere Tage
      const d = addDays(weekStart, i);
      const line = `${r.handle}+${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}+${t}`;
      if (seen.has(line)) return;                  // Dublette
      seen.add(line);
      entries.push({ key: d + t + r.handle, line });
      n++;
    });
    if (n) items.push({ creatorId: r.creator_id, handle: r.handle, version: r.version, slots: n, alreadySent });
  }
  entries.sort((a, b) => a.key.localeCompare(b.key));
  const lines = entries.map((e) => e.line);
  return { text: yangText(lines, weekStart), lines, items, skipped };
}
