const berlin = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function berlinInput(instant: string) {
  const d = new Date(instant);
  if (!Number.isFinite(d.getTime())) return "";
  const p = Object.fromEntries(berlin.formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// Mögliche Offsets vor und nach einem Zeitwechsel ermitteln. Eine lokale
// Minute kommt am Wechseltag nullmal oder zweimal vor.
export function berlinInstants(value: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return [];
  const nominal = Date.parse(value + ":00Z");
  if (!Number.isFinite(nominal)) return [];
  const times = new Set<string>();
  for (const delta of [-86400000, 86400000]) {
    const sample = nominal + delta;
    const wall = Date.parse(berlinInput(new Date(sample).toISOString()) + ":00Z");
    if (!Number.isFinite(wall)) continue;
    const candidate = new Date(nominal + sample - wall).toISOString();
    if (berlinInput(candidate) === value) times.add(candidate);
  }
  return [...times].sort();
}
