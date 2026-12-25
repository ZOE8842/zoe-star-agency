// ZOE Heute 1.6 · Karten "Offene Aufgaben" (Agent 07, 20.12.2026). Reine Funktionen ohne Imports,
// damit Tests die Datei ohne Build laden. Jede Karte hat eine direkte Aktion (Link auf die Seite,
// auf der die Aufgabe erledigt wird). Fehlt eine Quelle: Wert null und Grund, nie 0.
// Hier wird nichts gesendet und nichts geschrieben.

export interface TaskCard {
  key: "push" | "schulung" | "supporter" | "event";
  title: string;
  value: number | null; // Anzahl offener Punkte; null = nicht belegt
  why?: string; // Grund, wenn value null ist
  detail: string; // Bezugszeitraum und Stand in Worten
  href: string;
  action: string;
}

const dt = (ms: number) =>
  new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });

// ---- 1. Offene Push-Antworten der Woche (Status aus push_admin_week, Migration 0070) ----
export function pushTask(
  input: { statuses: Record<string, string>; state: string } | null,
  weekLabel: string,
  deadlineMs: number,
  now: number,
): TaskCard {
  const base = { key: "push" as const, title: "Push-Antworten offen", href: "/portal/admin/planung", action: "Zur Planung" };
  // loadWeekOverview liefert sowohl bei fehlender Runde als auch bei Lesefehlern null.
  if (!input) return { ...base, value: null, why: "Push-Daten für diese Woche nicht verfügbar", detail: `Woche ${weekLabel}` };
  // Codex P2: ohne Empfängerabgleich ist "0 offen" keine belegte Null
  if (input.state === "fehlt") return { ...base, value: null, why: "Empfängerabgleich fehlt", detail: `Woche ${weekLabel}` };
  const st = Object.values(input.statuses);
  const open = st.filter((s) => s === "offen").length;
  const late = st.filter((s) => s === "verspaetet").length;
  const frist = now < deadlineMs ? `Frist ${dt(deadlineMs)}` : "Frist abgelaufen";
  const stale = input.state === "veraltet" ? " · Empfängerliste veraltet" : "";
  return {
    ...base,
    value: open,
    detail: `Woche ${weekLabel} · ${st.length} Empfänger · ${late ? late + " verspätet · " : ""}${frist}${stale}`,
  };
}

// ---- 2. Fällige Schulungen (Akademie, lib/akademie: academyPreview + buildFoldOrder) ----
export function trainingTask(
  input:
    | { kind: "ok"; stale: boolean; dueToday: number; held: number; rosterAt: string | null; blockedDE?: string; notes?: string[] }
    | { kind: "not_connected" | "failed"; message: string },
): TaskCard {
  const base = { key: "schulung" as const, title: "Schulungen fällig", href: "/portal/admin/akademie", action: "Zur Akademie" };
  if (input.kind !== "ok") return { ...base, value: null, why: input.message, detail: "Z Fold gesperrt, kein Versand" };
  const roster = input.rosterAt ? `Gruppen ${dt(Date.parse(input.rosterAt))}` : "Gruppen –";
  if (input.stale) return { ...base, value: null, why: "Gruppenabgleich älter als 48 Std., unvollständig oder mit ungültiger Zeitangabe", detail: roster };
  // Codex P2: scheitert die DE-Vorschau (z. B. kein Lehrplan), ist die Zahl nicht belegt
  if (input.blockedDE) return { ...base, value: null, why: input.blockedDE, detail: roster };
  const notes = input.notes?.length ? " · " + input.notes.join(" · ") : "";
  return { ...base, value: input.dueToday, detail: `heute fällig · ${input.held} zurückgestellt · ${roster}${notes}` };
}

// ---- 3. Supporter-Hinweise (Zuordnung aus 04, lib/supporter/events.ts) ----
export function supporterTask(
  input: { gifts: number; unassigned: number; windowHours: number } | null,
  why = "LIVE-Daten nicht lesbar",
): TaskCard {
  const base = { key: "supporter" as const, title: "Supporter-Hinweise", href: "/portal/admin/zoe/scouting", action: "Zum Scouting" };
  if (!input) return { ...base, value: null, why, detail: "Raumverbindung Haupt-PC" };
  return {
    ...base,
    value: input.gifts,
    // Codex P2: Zuordnung aus 04 gilt für alle beobachteten Räume mit stabiler Host-ID (eigene und Scout-Räume)
    detail: `markierte Geschenke an Hosts mit stabiler ID (eigene und Scout-Räume), letzte ${input.windowHours} Std.` + (input.unassigned ? ` · ${input.unassigned} nicht zugeordnet (Gast/unbekannt)` : ""),
  };
}

// ---- 4. Eventbeginn (events enthält start_at, keinen Anmeldeschluss) ----
export function eventTask(next: { title: string; startAt: string | null } | null, readable: boolean): TaskCard {
  const base = { key: "event" as const, title: "Nächstes offenes Event · alle Märkte", href: "/portal/admin/events", action: "Zu den Events" };
  const start = next?.startAt ? Date.parse(next.startAt) : NaN;
  let detail = "Events konnten nicht geladen werden.";
  if (readable) {
    detail = next
      ? `${next.title.slice(0, 60)}, ${Number.isFinite(start) ? "Start " + dt(start) + " (Berliner Zeit)" : "Startzeit unbekannt"}`
      : "Kein bevorstehendes offenes Event.";
  }
  return { ...base, value: null, why: "Keine Angabe zum Anmeldeschluss", detail };
}

// Zählung der Supporter-Zuordnung (Attribution aus lib/supporter/events.ts) für eine Region
export function countSupport(
  att: { gifts: { market?: string }[]; unassignedByRoom: Map<string, { guest: number; unknown: number; hostWithoutId: number }> } | null,
  market: string,
  windowHours: number,
): { gifts: number; unassigned: number; windowHours: number } | null {
  if (!att) return null;
  let unassigned = 0;
  for (const [room, u] of att.unassignedByRoom) {
    if (room.startsWith(market + ":")) unassigned += u.guest + u.unknown + u.hostWithoutId; // Schlüssel wie roomKey()
  }
  return { gifts: att.gifts.filter((g) => g.market === market).length, unassigned, windowHours };
}
