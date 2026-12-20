// R2 (P0-1133 §6, Agent 07): Monat nach Berliner Kalender statt Serverzeit.
// Vercel läuft in UTC: new Date().getMonth() liefert in der ersten Stunde (Winter) bzw. den ersten
// zwei Stunden (Sommer) eines Monats noch den Vormonat. Keine Imports, damit Tests die Datei laden.

function teile(d: Date): { y: number; m: number } {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit" }).formatToParts(d);
  return { y: Number(p.find((x) => x.type === "year")?.value), m: Number(p.find((x) => x.type === "month")?.value) };
}

// "JJJJ-MM-01" des Berliner Monats zu d
export function berlinMonthStart(d: Date = new Date()): string {
  const { y, m } = teile(d);
  return `${y}-${String(m).padStart(2, "0")}-01`;
}

// "JJJJ-MM-TT" des letzten Tags des Berliner Monats zu d
export function berlinMonthEnd(d: Date = new Date()): string {
  const { y, m } = teile(d);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
}
