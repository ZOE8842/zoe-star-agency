// ZOE Planung 1.0 · reine Logik für Server und Tests (lokaler Einbau 19.12.2026).
//
// Gleiche Regeln wie public/zoe-plan/zoe-plan.js (vendor/zoe-planung-1.0/src/logic.js):
//   * Planungswoche beginnt am Samstag, die fünf Zeitfelder laufen Mi–So
//   * Schlüssel JSON.stringify([Markt, Mittwoch ISO, stabile ID]), nie der Name
//   * Zeit leer oder HH:mm
// Nesip 19.12.2026: FR bekommt keine Pushes (Agentur France nicht Elite) -> FR_ENABLED = false.

export type Market = "DE" | "FR";
export type SlotRow = [string, string, string, string, string];

export interface PlanPerson {
  market: Market;
  id: string;
  handle: string;
  active: boolean;
  extra?: boolean;
  blocked?: boolean;
  tier: string;
  days: number | null;
  minutes: number | null;
  diamonds: number | null;
  agency: number | null;
  sent: string[] | null;
  language?: "DE" | "FR" | "TR" | "EN";
}

export interface PlanInput {
  today: string;
  asOf: string;
  market: Market;
  groups: { market: Market; label: string; current: boolean; ids: string[] }[];
  people: PlanPerson[];
  lessons: { id: string; title: string }[];
  plans: Record<string, SlotRow>;
}

export const FR_ENABLED = false;
export const HANDLE_RE = /^[a-zA-Z0-9._]{1,24}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

// echtes Kalenderdatum (Codex P2: 2026-99-99 oder 2026-02-31 abweisen)
export function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !ISO_RE.test(v)) return false;
  const t = Date.parse(v + "T12:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(date + "T12:00Z") + 86400000 * n).toISOString().slice(0, 10);
}

// Mittwoch der Push-Woche zu einem Kalendertag (Sa..Fr -> folgender bzw. laufender Mi)
export function pushWeek(day: string): string {
  const dow = new Date(day + "T12:00Z").getUTCDay();
  return addDays(day, 3 - dow + (dow === 0 || dow >= 6 ? (dow === 0 ? 0 : 7) : 0));
}

export function planKey(market: Market, start: string, id: string): string {
  return JSON.stringify([market, start, id]);
}

export function isSlotRow(v: unknown): v is SlotRow {
  return Array.isArray(v) && v.length === 5 && v.every((t) => typeof t === "string" && (t === "" || TIME_RE.test(t)));
}

// Wer steht in der Liste des Markts: aktuelle Gruppe oder bestätigte Direktliste, aktiv, nicht gesperrt.
// Gleiche Regeln wie Plan.roster im Bundle (Codex P2): eine ID mit inaktivem, gesperrtem
// oder abweichendem Eintrag fällt ganz heraus; gleicher Handle mit anderer ID -> Fehler.
export function roster(data: Pick<PlanInput, "groups" | "people">, market: Market): PlanPerson[] {
  const groups = data.groups.filter((g) => g.market === market && g.current === true);
  const map = new Map<string, PlanPerson>(), conflicts = new Set<string>(), names = new Map<string, string>();
  for (const p of data.people) {
    if (p.market !== market) continue;
    if (typeof p.id !== "string" || !p.id.trim() || !HANDLE_RE.test(p.handle)) throw new Error("Profil prüfen");
    if (p.active !== true || p.blocked === true) conflicts.add(p.id);
    if (map.has(p.id) && map.get(p.id)!.handle !== p.handle) conflicts.add(p.id);
    const h = p.handle.toLowerCase();
    if (names.has(h) && names.get(h) !== p.id) throw new Error("Doppelter Name. Zuordnung prüfen.");
    names.set(h, p.id);
    if (p.extra === true || groups.some((g) => g.ids.includes(p.id))) map.set(p.id, p);
  }
  return [...map.values()].filter((p) => !conflicts.has(p.id));
}

export type SaveCheck =
  | { ok: true; market: Market; start: string; id: string; times: SlotRow }
  | { ok: false; reason: string };

// Serverseitige Prüfung vor jedem Speichern: Markt, Zugehörigkeit, Woche und Zeitwerte.
// Erlaubt ist nur die aktuelle Planungswoche (keine veralteten oder fremden Wochen).
export function checkSave(data: PlanInput, key: unknown, times: unknown): SaveCheck {
  if (typeof key !== "string" || key.length > 200) return { ok: false, reason: "Schlüssel ungültig." };
  let parts: unknown;
  try {
    parts = JSON.parse(key);
  } catch {
    return { ok: false, reason: "Schlüssel ungültig." };
  }
  if (!Array.isArray(parts) || parts.length !== 3 || !parts.every((x) => typeof x === "string")) {
    return { ok: false, reason: "Schlüssel ungültig." };
  }
  const [market, start, id] = parts as [string, string, string];
  if (market !== "DE" && market !== "FR") return { ok: false, reason: "Markt ungültig." };
  if (market === "FR" && !FR_ENABLED) return { ok: false, reason: "FR ist für Pushes gesperrt (nicht Elite)." };
  if (!ISO_RE.test(start) || start !== pushWeek(data.today)) return { ok: false, reason: "Woche nicht freigegeben." };
  let list: PlanPerson[];
  try {
    list = roster(data, market);
  } catch {
    return { ok: false, reason: "Datenstand unvollständig. Gruppen und Profile prüfen." };
  }
  if (!list.some((p) => p.id === id)) return { ok: false, reason: "Person nicht in der aktuellen Liste." };
  if (!isSlotRow(times)) return { ok: false, reason: "Zeit prüfen (leer oder HH:mm, fünf Tage)." };
  return { ok: true, market, start, id, times };
}

const short = (d: string) => d.slice(8) + "." + d.slice(5, 7) + ".";
const full = (d: string) => short(d) + d.slice(0, 4);

// Textvorlagen DE für die Woche (Push 1.2, AN_CLAUDE_PUSH_1.2.md): Frist Sonntag um Mitternacht = Montag 00:00 Berlin.
// {{link}} = persönlicher Wochenlink, wird erst bei echter Linkerstellung eingesetzt.
export function textsDE(start: string) {
  const sonntag = short(addDays(start, -3));
  const montag = short(addDays(start, -2));
  const von = short(start);
  const bis = full(addDays(start, 4));
  return {
    personal:
      "Hey, wann möchtest du nächste Woche einen Platinum Push? Wir melden deine festen Zeiten an TikTok, damit mehr Menschen dein LIVE auf der „Für dich“-Seite entdecken können.\n\n" +
      "Wähle von Mittwoch bis Sonntag bis zu fünf verbindliche Push-Zeiten, maximal eine pro Tag. Geh jeweils 10–15 Minuten vorher LIVE. Für einen Push um 20:30 Uhr startest du also zwischen 20:15 und 20:20 Uhr.\n\n" +
      `Trag deine Zeiten bitte bis Sonntag, ${sonntag}, um Mitternacht ein (Montag, ${montag}, 00:00 Uhr Berliner Zeit). Prüf sie vor dem Absenden genau: Danach ist deine Antwort endgültig. Du kannst auch „Diese Woche kein Push“ wählen.\n\nWichtig: Einen Push gibt es nur, wenn du deine Zeiten über diesen Link einträgst. Ohne Eintrag über den Link gibt es in dieser Woche keinen Push, eine Nachricht im Chat reicht nicht. Hier ist dein persönlicher Link mit allen Tipps zur Vorbereitung.\n\n{{link}}`,
    followUp:
      `Hey, für Mittwoch ${von} bis Sonntag ${bis} fehlen uns noch deine Push-Zeiten. Die Frist ist abgelaufen. Wenn eine Nachfrist geöffnet ist, kannst du sie noch über deinen persönlichen Link eintragen oder „Diese Woche kein Push“ wählen.\n\n{{link}}`,
    group:
      `Bitte tragt eure Push-Zeiten für Mittwoch ${von} bis Sonntag ${bis} über euren persönlichen Link im Einzelchat ein, bis Sonntag, ${sonntag}, um Mitternacht (Montag, ${montag}, 00:00 Uhr Berliner Zeit). Wer aussetzt, wählt „Diese Woche kein Push“. Wenn euch der Link fehlt, meldet euch direkt bei mir.`,
  };
}

export function berlinDate(now: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin",
    year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

// Die Frist gilt für die reguläre Abgabe. Nachfristen prüft der Server pro Person.
export function campaign(now: Date) {
  const today = berlinDate(now);
  const start = pushWeek(today);
  const deadline = addDays(start, -2);
  return { start, deadline, closed: today >= deadline,
    dates: Array.from({length: 5}, (_, i) => addDays(start, i)),
    sunday: addDays(start, -3) };
}

export function startWindow(i: number, time: string, days: readonly string[]) {
  if (days.length !== 7 || !Number.isInteger(i) || i < 0 || i > 4 ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return "";
  const n = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const point = (minutes: number) => {
    const clock = (minutes + 1440) % 1440;
    return days[i + (minutes < 0 ? 1 : 2)] + " " +
      String(Math.floor(clock / 60)).padStart(2, "0") + ":" + String(clock % 60).padStart(2, "0");
  };
  return point(n - 15) + " – " + point(n - 10);
}
