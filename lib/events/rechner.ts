// 16 · Events, Rechner aus Paket 1.8 (ChatGPT, events16), übernommen 20.12.2026 von Aura.
// Logik unverändert, nur TypeScript-Typen ergänzt. Mitternachtsregel der eigenen Challenge = ANNAHME nach Nesips Vorgabe.
// Keine Prämie aus unbestätigten Daten: der Rechner addiert nie eine künftige Prämie.
/** ZOE Events. Pure functions. No clock, storage, network or prize distribution. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const DAY = 86400000;
const MIN = 60000;

function dateMs(s: unknown): number | null {
  if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(s)) return null;
  const n = Date.parse(s);
  return Number.isFinite(n) && new Date(n).toISOString().slice(0,10) === s ? n : null;
}

function instant(s: unknown): number | null {
  if (typeof s !== 'string' || dateMs(s.slice(0,10)) === null ||
      !/T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(s.slice(10))) return null;
  const n = Date.parse(s);
  return Number.isFinite(n) ? n : null;
}

function present(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

// Find the first instant of each local date instead of assuming 24 elapsed hours.
function calendar(start: unknown, end: unknown, zone: unknown): { key: string; at: number }[] | null {
  const a = dateMs(start), b = dateMs(end);
  if (a === null || b === null || b < a || b - a >= 366 * DAY || !present(zone)) return null;
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone as string, year: 'numeric', month: '2-digit', day: '2-digit'
    });
  } catch { return null; }
  const days: { key: string; at: number }[] = [];
  for (let d = a; d <= b + DAY; d += DAY) {
    const key = new Date(d).toISOString().slice(0,10);
    let lo = d - DAY, hi = d + DAY;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (fmt.format(mid) < key) lo = mid + 1;
      else hi = mid;
    }
    if (fmt.format(lo) !== key) return null;
    days.push({ key, at: lo });
  }
  return days;
}

export function shortChallenge(input: any = {}) {
  const { creatorId, start, end, zone, asOf, sessions, complete } = input;
  const days = calendar(start, end, zone);
  const measured = instant(asOf);
  const base = { type: 'short', creatorId, start, end, zone, asOf,
    goal: { days: 8, hours: 20, continuousMinutes: 61 } };
  const issues: string[] = [];
  if (!days) issues.push('Zeitraum oder Zeitzone fehlt oder ist ungültig.');
  if (!present(creatorId)) issues.push('Creator-ID fehlt.');
  if (measured === null) issues.push('Messzeit fehlt oder ist ungültig.');
  if (!Array.isArray(sessions)) issues.push('Sitzungsliste fehlt.');
  if (issues.length) return { ...base, status: 'unklar', issues, result: null };

  const begin = days![0].at, finish = days!.at(-1)!.at;
  const spans = new Map<string, [number, number]>(), conflicts = new Set<string>();
  let duplicates = 0;
  if (complete !== true) issues.push('Vollständigkeit der Daten ist unbestätigt.');
  for (const row of sessions) {
    if (!present(row?.creatorId)) { issues.push('Zuordnung einer Sitzung fehlt.'); continue; }
    if (row.creatorId !== creatorId) continue;
    const a = instant(row.startedAt), b = instant(row.endedAt);
    if (a !== null && a >= finish) continue;
    if (!present(row.id) || a === null || b === null || b <= a || b > measured!) {
      issues.push('Offene oder ungültige Sitzung ausgenommen.');
      if (present(row.id)) conflicts.add(row.id);
      continue;
    }
    if (!spans.has(row.id)) spans.set(row.id, [a,b]);
    else {
      const [x,y] = spans.get(row.id)!;
      if (a === x && b === y) duplicates++;
      else { conflicts.add(row.id); issues.push('Widersprüchliche Sitzungs-ID ausgenommen.'); }
    }
  }
  for (const id of conflicts) spans.delete(id);
  const ranges = [...spans.values()].filter(([a,b]) => a < finish && b > begin)
    .sort(([x],[y]) => x-y);
  let total = 0;
  const validDates: string[] = [];
  for (let i=0; i<days!.length-1; i++) {
    const { at, key } = days![i];
    const next = days![i+1].at;
    let last = at, longest = 0;
    for (const [a,b] of ranges) {
      if (a >= next) break;
      if (b <= at) continue;
      const left = Math.max(a, at), right = Math.min(b, next);
      // A single session must meet the streak threshold. Only time totals use a union.
      longest = Math.max(longest, right - left);
      total += Math.max(0, right - Math.max(left,last));
      last = Math.max(last,right);
    }
    if (longest >= 61*MIN) validDates.push(key);
  }
  const missingDays = Math.max(0,8-validDates.length);
  const missingMs = Math.max(0,20*60*MIN-total);
  const reached = missingDays === 0 && missingMs === 0;
  const status = issues.length ? 'unklar' : measured! < begin ? 'geplant' :
    measured! < finish ? 'laufend' : reached ? 'erreicht' : 'verfehlt';
  return { ...base, status, issues: [...new Set(issues)], duplicates,
    result: { validDates, validDays: validDates.length, elapsedMs: total, missingDays, missingMs,
      reachedSoFar: reached } };
}

/** One official snapshot. Never infer the official score from component values. */
export function liveFest(input: any = {}) {
  const issues: string[] = [], conflicts: string[] = [];
  function number(value: unknown, label: string, min=0): number | null {
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= min) return value;
    issues.push(label + ' fehlt oder ist ungültig.');
    return null;
  }
  const { source, asOf, league } = input;
  if (!present(source)) issues.push('Quelle fehlt.');
  if (instant(asOf) === null) issues.push('Messzeit fehlt oder ist ungültig.');
  if (!present(league)) issues.push('Liga fehlt.');
  const rank = number(input.rank,'Platz',1);
  const total = number(input.total,'Gesamtpunktzahl');
  const diamondPoints = number(input.diamondPoints,'Diamantenpunkte');
  const milestonePoints = number(input.milestonePoints,'Meilensteinpunkte');
  if (total !== null && diamondPoints !== null && milestonePoints !== null &&
      total !== diamondPoints + milestonePoints) {
    conflicts.push('Gesamtpunktzahl weicht von Diamantenpunkten plus Meilensteinpunkten ab.');
  }
  function distance(neighbor: any, direction: 1 | -1): number | null {
    if (direction === -1 && rank === 1) return null;
    const pos = direction === -1 ? 'Vorderrang' : 'Folgerang';
    const place = number(neighbor?.rank, pos, 1);
    const points = number(neighbor?.total, 'Punkte ' + pos);
    if ([rank,total,place,points].includes(null)) return null;
    const delta = direction * (total! - points!);
    if (rank! + direction !== place || delta < 0) {
      conflicts.push(pos + ' widerspricht der Rangfolge.');
      return null;
    }
    if (neighbor.gap !== undefined && neighbor.gap !== delta) {
      conflicts.push('Gemeldeter Abstand für ' + pos + ' weicht ab.');
      return null;
    }
    return delta;
  }
  const behind = distance(input.above,-1);
  const lead = distance(input.below,1);
  const m = input.milestone;
  const current = number(m?.diamonds,'Diamantenstand');
  const target = number(m?.target,'Diamantenziel',1);
  const reward = number(m?.reward,'Meilensteinprämie');
  const remaining = current === null || target === null ? null : Math.max(0,target-current);
  if (remaining !== null && m.remaining !== undefined && remaining !== m.remaining)
    conflicts.push('Gemeldete Restdiamanten weichen ab.');
  return { type:'liveFest', source, league, asOf, rank, total, diamondPoints, milestonePoints,
    behind, lead, milestone: { current, target, remaining, reward },
    status: conflicts.length ? 'widersprüchlich' : issues.length ? 'unvollständig' : 'plausibel',
    issues, conflicts };
}
