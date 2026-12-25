import { berlinDate } from "../push/time";
import { berlinInstants } from "./berlin-slot";

// Wochen-Helper fuer TikTok Push.
// Wir nehmen IMMER die naechste komplette Woche
// (Mo 00:00 - So 23:59), Slot-Range Mo 00:00 - So 18:00.

export function nextMonday(now: Date = new Date()): Date {
  // Kalenderdaten ohne Uhrzeit durchgängig mit UTC-Methoden rechnen.
  const d = new Date(berlinDate(now) + "T00:00:00Z");
  // 0=So, 1=Mo, ... 6=Sa
  const dow = d.getUTCDay();
  // Tage bis zum naechsten Montag (immer >0, keine "diese Woche")
  const daysToNextMon = ((8 - dow) % 7) || 7;
  d.setUTCDate(d.getUTCDate() + daysToNextMon);
  return d;
}

export function weekKey(monday: Date): string {
  // YYYY-MM-DD
  const y = monday.getUTCFullYear();
  const m = String(monday.getUTCMonth() + 1).padStart(2, "0");
  const d = String(monday.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function weekRangeLabel(monday: Date): string {
  const sun = new Date(monday);
  sun.setUTCDate(sun.getUTCDate() + 6);
  const fmt = (d: Date) =>
    d.toLocaleDateString("de-DE", { timeZone: "UTC", day: "2-digit", month: "2-digit" });
  return `${fmt(monday)} – ${fmt(sun)}`;
}

export function dayLabel(monday: Date, offset: number): string {
  const d = new Date(monday);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toLocaleDateString("de-DE", { timeZone: "UTC",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
  });
}

// Slot-Validation: Mo 00:00 - So 18:00 erlaubt.
export interface SlotInput {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  duration_min: number;
}

export function validateSlots(
  slots: SlotInput[],
  weekMonday: Date,
): { ok: boolean; error?: string } {
  if (!Array.isArray(slots) || slots.length === 0) {
    return { ok: false, error: "Mindestens eine Wunschzeit angeben." };
  }
  if (slots.length > 3) {
    return { ok: false, error: "Maximal drei Wunschzeiten." };
  }
  const sun = new Date(weekMonday);
  sun.setUTCDate(sun.getUTCDate() + 6);
  for (const s of slots) {
    if (!s || typeof s.date !== "string" || typeof s.time !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s.date)) {
      return { ok: false, error: "Datum ungueltig." };
    }
    if (!/^\d{2}:\d{2}$/.test(s.time)) {
      return { ok: false, error: "Uhrzeit ungueltig." };
    }
    if (
      !Number.isInteger(s.duration_min) ||
      s.duration_min < 30 ||
      s.duration_min > 240
    ) {
      return { ok: false, error: "Dauer 30-240 Minuten." };
    }
    const times = berlinInstants(`${s.date}T${s.time}`);
    if (times.length !== 1) {
      return { ok: false, error: "Bitte eine gültige und eindeutige Berliner Uhrzeit wählen." };
    }
    if (s.date < weekKey(weekMonday)) {
      return { ok: false, error: "Wunschzeit muss in der nächsten Woche liegen." };
    }
    if (s.date > weekKey(sun) || (s.date === weekKey(sun) && s.time > "18:00")) {
      return { ok: false, error: "Wunschzeit nur bis Sonntag 18:00 erlaubt." };
    }
  }
  return { ok: true };
}

export const PUSH_STATUS_LABEL: Record<string, string> = {
  submitted: "Eingereicht",
  reviewed: "Geprueft",
  selected: "Ausgewählt",
  not_selected: "Nicht ausgewaehlt",
  cancelled: "Storniert",
};

export const PUSH_STATUS_TONE: Record<string, string> = {
  submitted: "border border-champagne/40 text-champagne",
  reviewed: "border border-cream/30 text-cream/80",
  selected: "bg-champagne text-ink",
  not_selected: "border border-cream/15 text-cream/45",
  cancelled: "border border-cream/15 text-cream/45 line-through",
};
