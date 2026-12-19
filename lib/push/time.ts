// Push 1.2 · Kalendergrenzen in Europe/Berlin ohne feste UTC-Offsets.
// Die verbindliche Prüfung macht die Datenbank (push_deadline). Diese Funktionen dienen Anzeige und Testmodus.

import { addDays } from "./rules";

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function wall(d: Date) {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}

// Zeitpunkt, an dem in Berlin "date 00:00:00" ist (Mitternacht existiert in Berlin immer)
export function berlinMidnight(date: string): Date {
  const target = Date.parse(date + "T00:00:00Z");
  let t = target;
  for (let i = 0; i < 3; i++) t += target - wall(new Date(t));
  return new Date(t);
}

// Kalendertag in Berlin (YYYY-MM-DD)
export function berlinDate(d: Date): string {
  return new Date(wall(d)).toISOString().slice(0, 10);
}

// Frist der Runde: Montag 00:00 Berlin vor dem Push-Mittwoch
export function pushDeadline(weekStart: string): Date {
  return berlinMidnight(addDays(weekStart, -2));
}

// Planungswoche (Mittwoch) zum Berliner Kalendertag: Sa..Fr -> folgender bzw. laufender Mittwoch
export function testWeek(now: Date): string {
  const day = berlinDate(now);
  const dow = new Date(day + "T12:00Z").getUTCDay();
  return addDays(day, 3 - dow + (dow === 0 || dow >= 6 ? (dow === 0 ? 0 : 7) : 0));
}
