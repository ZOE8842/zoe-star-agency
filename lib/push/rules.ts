// Push 1.2 · reine Regeln für Wochenlink, Admin und Yang (ohne Abhängigkeiten, auch in Tests nutzbar).
//
// * Eingabe = PUSH-ZEIT (Berliner Zeit). Der LIVE-Start ist nur ein Hinweis für den Creator:
//   15 bis 10 Minuten vorher, auch über Mitternacht (Push Mi 00:00 -> Di 23:45–23:50).
// * Yang bekommt immer die Push-Zeit: handle+TT.MM.JJJJ+HH:MM (Format aus Yang-DM 12.10.2026).
// * Frist: Montag 00:00 Europe/Berlin nach dem Anfrage-Wochenende. Serverseitig entscheidet die
//   Datenbank (push_deadline). Hier nur die Anzeige, ohne feste UTC-Offsets.

export type Decision = "times" | "no_push";
export type Slots = [string, string, string, string, string];

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(date + "T12:00Z") + 86400000 * n).toISOString().slice(0, 10);
}

export function isSlots(v: unknown): v is Slots {
  return Array.isArray(v) && v.length === 5 && v.every((t) => typeof t === "string" && (t === "" || TIME_RE.test(t)));
}

// gleiche Regel wie push_slots_ok() in Migration 0070
export function slotsOk(decision: unknown, slots: unknown): boolean {
  if (!isSlots(slots)) return false;
  const n = slots.filter(Boolean).length;
  if (decision === "no_push") return n === 0;
  if (decision === "times") return n >= 1 && n <= 5;
  return false;
}

const p2 = (n: number) => String(n).padStart(2, "0");
const hm = (m: number) => p2(Math.floor((((m % 1440) + 1440) % 1440) / 60)) + ":" + p2((((m % 1440) + 1440) % 1440) % 60);

// LIVE-Startfenster zu einer Push-Zeit am Tag i (0 = Mittwoch). dayShift -1 = Vortag.
export function liveWindow(push: string, dayIndex: number) {
  const [h, m] = push.split(":").map(Number);
  const n = h * 60 + m;
  const from = n - 15, to = n - 10;
  return {
    from: hm(from), fromDay: dayIndex + (from < 0 ? -1 : 0),
    to: hm(to), toDay: dayIndex + (to < 0 ? -1 : 0),
  };
}

// Yang-Zeilen, sortiert nach Datum, Uhrzeit, Handle
export function yangLines(rows: { handle: string; slots: string[] | null }[], weekStart: string): string[] {
  const out: { d: string; t: string; h: string }[] = [];
  for (const r of rows) {
    (r.slots ?? []).forEach((t, i) => {
      if (t && TIME_RE.test(t)) out.push({ d: addDays(weekStart, i), t, h: r.handle });
    });
  }
  out.sort((a, b) => (a.d + a.t + a.h).localeCompare(b.d + b.t + b.h));
  return out.map((x) => `${x.h}+${x.d.slice(8)}.${x.d.slice(5, 7)}.${x.d.slice(0, 4)}+${x.t}`);
}

export function yangText(lines: string[], weekStart: string): string {
  if (!lines.length) return "";
  const end = addDays(weekStart, 4);
  const von = weekStart.slice(8) + "." + weekStart.slice(5, 7) + ".";
  const bis = end.slice(8) + "." + end.slice(5, 7) + "." + end.slice(0, 4);
  return [`Hallo Yang, hier sind die TikTok-Push-Zeiten für diese Woche, Mittwoch bis Sonntag (${von}–${bis}, Ortszeit Berlin). Vielen Dank für deine Unterstützung! ⭐`, "", ...lines].join("\n");
}

// Anzeige eines Zeitpunkts in Berliner Zeit
export function berlin(iso: string, opts: Intl.DateTimeFormatOptions, locale = "de-DE"): string {
  return new Intl.DateTimeFormat(locale, { timeZone: "Europe/Berlin", ...opts }).format(new Date(iso));
}
