// Recruiting · Zeitformate in Berliner Zeit (reine Helfer, ohne Imports).
// Fehlender Wert wird "–".

const TZ = "Europe/Berlin";

export function fmtTime(t: number | null | undefined): string {
  if (t === null || t === undefined || !Number.isFinite(t)) return "–";
  return new Date(t).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
}

export function fmtDate(t: number | null | undefined): string {
  if (t === null || t === undefined || !Number.isFinite(t)) return "–";
  return new Date(t).toLocaleDateString("de-DE", { timeZone: TZ, day: "2-digit", month: "2-digit" });
}

export function fmtDateTime(t: number | null | undefined): string {
  if (t === null || t === undefined || !Number.isFinite(t)) return "–";
  return new Date(t).toLocaleString("de-DE", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtAgo(t: number | null | undefined, now: number): string {
  if (t === null || t === undefined || !Number.isFinite(t)) return "–";
  const min = Math.max(0, Math.round((now - t) / 60_000));
  if (min < 1) return "gerade eben";
  if (min < 120) return `vor ${min} Min.`;
  const h = Math.round(min / 60);
  return h < 48 ? `vor ${h} Std.` : `vor ${Math.round(h / 24)} Tagen`;
}
