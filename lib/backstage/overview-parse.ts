// Backstage-Uebersicht (Tageskarte + "Jetzt LIVE") · reine Parser- und
// Anzeige-Funktionen ohne Imports, ohne Netz, ohne Datenbank.
//
// Genutzt von:
//   - lib/sync/backstage-overview.ts   (POST /api/sync/backstage-overview)
//   - app/portal/admin/heute/page.tsx  (Admin-Ansicht "Heute")
//   - tests/backstage-overview.test.cjs (node --test, Typen per
//     stripTypeScriptTypes entfernt; deshalb hier nur loeschbare TS-Syntax:
//     keine enums, keine namespaces, keine Imports)
//
// Quelle: overview_latest.json bzw. overview_snapshots/*.json der lokalen
// Backstage-Abrufe (DE und FR). Alle Kennzahlen kommen dort als Text an.
//
// Grundregeln (00-ERST-LESEN §1, 01-CLAUDE-Quellencheck "Kontrollfall"):
//   * Feldweise parsen, keine globale Kommaregel:
//       Tageskarte  "643,03K"  -> Dezimalkomma + K   = 643.030
//       Jetzt-LIVE  "3,671"    -> Tausenderkomma     = 3.671
//       Jetzt-LIVE  "17.3k"    -> Dezimalpunkt + k   = 17.300
//   * Was nicht eindeutig passt, wird NICHT geraten, sondern "unparsed".
//   * ratio ist das Verhaeltnis zum Vortag (heute bis jetzt / gestern gesamt),
//     keine Veraenderungsrate. 11,25 % heisst rund 88,75 % weniger.
//   * Fehlend, nicht lesbar, kein Vergleich und echte Null bleiben getrennt.
//   * Zeiten in der Quelle sind lokale Uhrzeit ohne Offset. Die Zeitzone
//     kommt vom Absender (source_tz), Sommerzeit wird ueber Intl berechnet.

// ---------------------------------------------------------------------------
// Typen

export type Region = "DE" | "FR";

/** ok = Zahl gelesen (auch echte 0) · missing = Feld fehlt/leer ·
 *  no_comparison = Quelle zeigt "-" · unparsed = Text passt in kein Format */
export type FieldStatus = "ok" | "missing" | "no_comparison" | "unparsed";

export interface ParsedValue {
  value: number | null;
  raw: string | null;
  status: FieldStatus;
  /** Rundungsschritt der Anzeige. 1 = exakt, 10 bei "7,55K", 1000 bei "215K". */
  step: number;
}

export type MetricKey =
  | "diamonds"
  | "active_creators"
  | "valid_active_creators"
  | "new_creators"
  | "go_live_rate"
  | "valid_go_live_rate";

export type MetricKind = "card_number" | "count" | "percent";

export const METRIC_KINDS: Record<MetricKey, MetricKind> = {
  diamonds: "card_number",
  active_creators: "count",
  valid_active_creators: "count",
  new_creators: "count",
  go_live_rate: "percent",
  valid_go_live_rate: "percent",
};

export const METRIC_KEYS = Object.keys(METRIC_KINDS) as MetricKey[];

export interface ParsedMetric {
  current: ParsedValue;
  yesterday: ParsedValue;
  /** Verhaeltnis heute/gestern in Prozent (100 = gleich) */
  ratio: ParsedValue;
}

export type LiveStatus = "listed" | "confirmed_empty" | "unknown";

export interface LiveSession {
  room_id?: string;
  started_at?: string;
  viewers_now?: number;
  viewers_total?: number;
}

/** Nur explizite Felder derselben Backstage-Zeile. Kein Join ueber den Namen. */
export function overviewSession(v: unknown, measured: number): LiveSession {
  if (!isRecord(v) || !Number.isFinite(measured) || typeof v.room_id !== "string" ||
      !/^[1-9][0-9]{0,19}$/.test(v.room_id)) return {};
  const out: LiveSession = { room_id: v.room_id };
  for (const k of ["viewers_now","viewers_total"] as const) {
    const n = v[k];
    if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0) out[k] = n;
  }
  const raw = v.started_at;
  if (typeof raw === "string" && raw.length <= 40 &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(raw)) {
    const t = Date.parse(raw);
    const date = raw.slice(0,10);
    if (t > 0 && t <= measured && new Date(date+"T00:00:00Z").toISOString().slice(0,10) === date)
      out.started_at = new Date(t).toISOString();
  }
  return out;
}

export interface LiveEntry extends LiveSession {
  username: string;
  diamonds: number | null;
  diamonds_raw: string | null;
  diamonds_status: FieldStatus;
}

export interface OverviewRecord {
  region: Region;
  source_tz: string;
  scraped_at: string | null; // ISO UTC
  scraped_at_raw: string | null;
  logical_today_start: string | null; // ISO UTC
  logical_today_start_raw: string | null;
  logical_yesterday_start: string | null; // ISO UTC
  logical_yesterday_start_raw: string | null;
  source_url: string | null;
  metrics_status: "ok" | "partial" | "missing";
  metrics_layout: string | null;
  metrics: Record<MetricKey, ParsedMetric>;
  live_count: number | null;
  live_total: number | null;
  live_status: LiveStatus;
  /** true = Liste deckt den Zaehler ab · false = Liste kuerzer/laenger · null = unbekannt */
  live_list_complete: boolean | null;
  live_now: LiveEntry[];
  issues: string[];
}

// ---------------------------------------------------------------------------
// Einzelfelder

// \s deckt in JS auch das geschuetzte Leerzeichen U+00A0 und U+202F ab,
// das Backstage vor "%" setzt.
const DASHES = new Set(["-", "–", "—"]);

function asRaw(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return Number.isFinite(input) ? String(input) : null;
  if (typeof input !== "string") return null;
  const t = input.trim();
  return t === "" ? null : t;
}

function result(raw: string | null, status: FieldStatus, value: number | null = null, step = 1): ParsedValue {
  return { value, raw, status, step };
}

/** Kennzahlen der Karte kommen als Text. Eine nackte Zahl (11.25, 1.234) ist
 *  mehrdeutig (Punkt = Dezimal oder Tausender?) und wird nicht geraten. */
function rejectNumber(input: unknown): ParsedValue | null {
  return typeof input === "number" ? result(String(input), "unparsed") : null;
}

/** Ganzzahl mit optionalen Tausenderpunkten (deutsche Karte): "81", "1.234". */
function germanInt(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
  return null;
}

/**
 * Zahl auf der Tageskarte (deutsches Format): "643,03K", "215K", "1,2M", "850".
 * Komma = Dezimaltrenner, K = Tausend, M = Million.
 */
export function parseCardNumber(input: unknown): ParsedValue {
  const num = rejectNumber(input);
  if (num) return num;
  const raw = asRaw(input);
  if (raw === null) return result(null, "missing");
  if (DASHES.has(raw)) return result(raw, "missing");
  const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*([KkMm])?$/.exec(raw);
  if (!m) return result(raw, "unparsed");
  const int = germanInt(m[1]);
  if (int === null) return result(raw, "unparsed");
  const frac = m[2] ?? "";
  const suffix = (m[3] ?? "").toUpperCase();
  const mult = suffix === "K" ? 1_000 : suffix === "M" ? 1_000_000 : 1;
  if (mult === 1 && frac !== "") {
    // "12,5" ohne K/M ist fuer Diamanten keine sinnvolle Angabe
    return result(raw, "unparsed");
  }
  const value = Math.round((int + (frac ? Number("0." + frac) : 0)) * mult);
  const step = mult === 1 ? 1 : Math.max(1, Math.round(mult / 10 ** frac.length));
  return result(raw, "ok", value, step);
}

/** Ganze Anzahl ("43", "0"). */
export function parseCount(input: unknown): ParsedValue {
  const num = rejectNumber(input);
  if (num) return num;
  const raw = asRaw(input);
  if (raw === null) return result(null, "missing");
  if (DASHES.has(raw)) return result(raw, "missing");
  const n = germanInt(raw);
  return n === null ? result(raw, "unparsed") : result(raw, "ok", n, 1);
}

/** Prozentwert im deutschen Format: "33,43 %", "30 %", "30%". "-" = kein Vergleich. */
export function parsePercent(input: unknown): ParsedValue {
  const num = rejectNumber(input);
  if (num) return num;
  const raw = asRaw(input);
  if (raw === null) return result(null, "missing");
  if (DASHES.has(raw)) return result(raw, "no_comparison");
  const m = /^(-?\d+)(?:,(\d+))?\s*%$/.exec(raw);
  if (!m) return result(raw, "unparsed");
  const frac = m[2] ?? "";
  const value = Number(m[1] + (frac ? "." + frac : ""));
  return result(raw, "ok", value, frac ? 10 ** -frac.length : 1);
}

/**
 * Diamanten in der "Jetzt LIVE"-Liste (englisches Format):
 *   "168", "3,671" (Komma = Tausender), "17.3k", "1,095.6k", "1,151k".
 * Alles andere (z. B. "22.04.2026" oder "3,67") bleibt unparsed.
 */
export function parseLiveDiamonds(input: unknown): ParsedValue {
  if (typeof input === "number") {
    return Number.isInteger(input) && input >= 0
      ? result(String(input), "ok", input, 1)
      : result(String(input), "unparsed");
  }
  const raw = asRaw(input);
  if (raw === null) return result(null, "missing");
  if (/^\d+$/.test(raw)) return result(raw, "ok", Number(raw), 1);
  if (/^\d{1,3}(,\d{3})+$/.test(raw)) return result(raw, "ok", Number(raw.replace(/,/g, "")), 1);
  const m = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([kKmM])$/.exec(raw);
  if (!m) return result(raw, "unparsed");
  const int = Number(m[1].replace(/,/g, ""));
  const frac = m[2] ?? "";
  const mult = m[3].toLowerCase() === "k" ? 1_000 : 1_000_000;
  const value = Math.round((int + (frac ? Number("0." + frac) : 0)) * mult);
  const step = Math.max(1, Math.round(mult / 10 ** frac.length));
  return result(raw, "ok", value, step);
}

// ---------------------------------------------------------------------------
// Zeit

function tzOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

export function isValidTimeZone(tz: unknown): boolean {
  if (typeof tz !== "string" || tz === "") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export interface LocalTimeResult {
  /** Alle UTC-Zeitpunkte, die zu dieser Ortszeit passen, aufsteigend.
   *  1 = eindeutig · 2 = Zeitumstellung Herbst (Stunde doppelt) ·
   *  0 = Zeitumstellung Fruehjahr (Uhrzeit existiert nicht) */
  candidates: string[];
  /** true, wenn der Text selbst schon einen Offset (Z, +01:00) traegt */
  hasOffset: boolean;
}

/**
 * Ortszeit der Quelle in alle passenden UTC-Zeitpunkte umrechnen.
 * "2026-12-19T13:59:01.139525" + "Europe/Berlin" -> ["2026-12-19T12:59:01.139Z"].
 * Gibt null zurueck, wenn der Text kein lesbares Datum ist.
 */
export function localTimeCandidates(input: unknown, timeZone: string): LocalTimeResult | null {
  if (typeof input !== "string") return null;
  const s = input.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  const sec = Number(m[6] ?? 0);
  const ms = Number(((m[7] ?? "") + "000").slice(0, 3));
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) return null;
  if (m[8]) {
    const t = Date.parse(s.replace(" ", "T"));
    return Number.isFinite(t) ? { candidates: [new Date(t).toISOString()], hasOffset: true } : null;
  }
  if (!isValidTimeZone(timeZone)) return null;
  const wall = Date.UTC(y, mo - 1, d, h, mi, sec, ms);
  // Offsets rund um den Zeitpunkt sammeln (deckt jede Umstellung ab) und
  // nur die behalten, bei denen die Ortszeit wirklich wieder herauskommt.
  const offsets = new Set([-14, -2, 0, 2, 14].map((hh) => tzOffsetMs(wall + hh * 3_600_000, timeZone)));
  const found = new Set<number>();
  for (const off of offsets) {
    const ts = wall - off;
    if (tzOffsetMs(ts, timeZone) === off) found.add(ts);
  }
  return {
    candidates: [...found].sort((a, b) => a - b).map((t) => new Date(t).toISOString()),
    hasOffset: false,
  };
}

/**
 * Ortszeit in einen UTC-Zeitpunkt umrechnen (fuer Tagesgrenzen und Chart).
 * Bei doppelter Stunde (Herbst) wird der FRUEHERE Zeitpunkt genommen, damit
 * alle Staende eines Tages dieselbe Tagesgrenze tragen. Nicht existierende
 * Uhrzeit (Fruehjahr) -> null. Fuer die Messzeit resolveMeasuredAt nutzen.
 */
export function localToUtcIso(input: unknown, timeZone: string): string | null {
  const r = localTimeCandidates(input, timeZone);
  return r && r.candidates.length ? r.candidates[0] : null;
}

/**
 * Messzeit eindeutig bestimmen. utcHint ist der vom Absender beim Lesen
 * ermittelte UTC-Zeitpunkt (Push-Skript). Er muss zu einer der moeglichen
 * Deutungen der Ortszeit passen. Ohne Hinweis wird eine mehrdeutige
 * Ortszeit (Zeitumstellung) zurueckgewiesen statt geraten, damit zwei
 * verschiedene Messungen nicht auf denselben Zeitpunkt fallen.
 */
export function resolveMeasuredAt(
  input: unknown,
  timeZone: string,
  utcHint?: string | null,
): { iso: string | null; issue: string | null } {
  const r = localTimeCandidates(input, timeZone);
  if (!r) return { iso: null, issue: "scraped_at fehlt oder ist nicht lesbar" };
  if (r.candidates.length === 0) return { iso: null, issue: "scraped_at liegt in der Zeitumstellungs-Luecke" };
  if (utcHint !== undefined && utcHint !== null) {
    const t = Date.parse(utcHint);
    if (!Number.isFinite(t) || !/(Z|[+-]\d{2}:?\d{2})$/.test(utcHint.trim())) {
      return { iso: null, issue: "scraped_at_utc nicht lesbar" };
    }
    // Toleranz 1 s: Python schneidet Mikrosekunden anders als JS
    const match = r.candidates.find((c) => Math.abs(Date.parse(c) - t) < 1000);
    if (!match) return { iso: null, issue: "scraped_at_utc passt nicht zur Ortszeit" };
    return { iso: match, issue: null };
  }
  if (r.candidates.length > 1) {
    return { iso: null, issue: "scraped_at mehrdeutig (Zeitumstellung), scraped_at_utc fehlt" };
  }
  return { iso: r.candidates[0], issue: null };
}

// ---------------------------------------------------------------------------
// Ganzes Dokument

function parseByKind(kind: MetricKind, v: unknown): ParsedValue {
  if (kind === "card_number") return parseCardNumber(v);
  if (kind === "count") return parseCount(v);
  return parsePercent(v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function nonNegInt(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

/**
 * Ein overview-Dokument (overview_latest.json oder Snapshot) normalisieren.
 * Wirft nie; Probleme landen in record.issues.
 */
export function parseOverviewDocument(
  doc: unknown,
  region: Region,
  sourceTz: string,
  scrapedAtUtc?: string | null,
): OverviewRecord {
  const d = isRecord(doc) ? doc : {};
  const issues: string[] = [];
  const anchor = isRecord(d.day_anchor) ? d.day_anchor : {};
  const metricsIn = isRecord(d.metrics) ? d.metrics : {};

  const scrapedRaw = typeof d.scraped_at === "string" ? d.scraped_at : null;
  const measured = resolveMeasuredAt(scrapedRaw, sourceTz, scrapedAtUtc);
  const scrapedAt = measured.iso;
  if (measured.issue) issues.push(measured.issue);

  const todayRaw = typeof anchor.logical_today_start === "string" ? anchor.logical_today_start : null;
  const yestRaw = typeof anchor.logical_yesterday_start === "string" ? anchor.logical_yesterday_start : null;
  const todayStart = localToUtcIso(todayRaw, sourceTz);
  if (!todayStart) issues.push("day_anchor.logical_today_start fehlt");
  else if ((localTimeCandidates(todayRaw, sourceTz)?.candidates.length ?? 0) > 1) {
    issues.push("Tagesgrenze faellt in die doppelte Stunde der Zeitumstellung, frueherer Zeitpunkt genommen");
  }

  const metrics = {} as Record<MetricKey, ParsedMetric>;
  let okCount = 0;
  let layout: string | null = null;
  for (const key of METRIC_KEYS) {
    const kind = METRIC_KINDS[key];
    const m = isRecord(metricsIn[key]) ? (metricsIn[key] as Record<string, unknown>) : {};
    if (typeof m.layout === "string" && !layout) layout = m.layout;
    const pm: ParsedMetric = {
      current: parseByKind(kind, m.current),
      yesterday: parseByKind(kind, m.yesterday),
      ratio: parsePercent(m.ratio),
    };
    // Optional precision from this same authenticated Backstage observation.
    // Never use a room total, an older measurement, a different day or market.
    const point = d.diamonds_today;
    if (key === "diamonds" && isRecord(point)) {
      const n = point.value;
      const card = pm.current;
      const matches = measured.iso !== null && todayStart !== null &&
        point.region === region && point.scraped_at_utc === measured.iso &&
        point.logical_today_start_utc === todayStart && Date.parse(todayStart) <= Date.parse(measured.iso);
      if (matches && typeof n === "number" && Number.isSafeInteger(n) && n >= 0 &&
          (card.status === "missing" || (card.status === "ok" && card.value !== null &&
            (card.step === 1 ? card.value === n : Math.abs(card.value - n) <= card.step / 2)))) {
        pm.current = parseCardNumber(String(n));
      } else {
        issues.push("diamonds_today passt nicht zur Tageskarte oder Messzeit");
      }
    }
    for (const f of ["current", "yesterday", "ratio"] as const) {
      if (pm[f].status === "unparsed") issues.push(`${key}.${f} nicht lesbar`);
    }
    if (pm.current.status === "ok") okCount++;
    metrics[key] = pm;
  }
  const metricsStatus = okCount === METRIC_KEYS.length ? "ok" : okCount === 0 ? "missing" : "partial";

  const liveCount = nonNegInt(d.live_count);
  const liveTotal = nonNegInt(d.live_total);
  const liveIn = Array.isArray(d.live_now) ? d.live_now : null;
  const liveNow: LiveEntry[] = [];
  let unparsedLive = 0;
  for (const e of liveIn ?? []) {
    if (!isRecord(e)) continue;
    const username = typeof e.username === "string" ? e.username.trim() : "";
    if (!username) continue;
    const p = parseLiveDiamonds(e.diamonds);
    if (p.status === "unparsed") unparsedLive++;
    liveNow.push({ username, diamonds: p.value, diamonds_raw: p.raw, diamonds_status: p.status,
      ...overviewSession(e, scrapedAt ? Date.parse(scrapedAt) : NaN) });
  }
  if (unparsedLive > 0) issues.push(`${unparsedLive} LIVE-Diamantenwerte nicht lesbar`);

  // "Niemand LIVE" nur, wenn die Seite geladen war (Kennzahlen gelesen),
  // der Zaehler 0 sagt UND die Liste leer ist.
  let liveStatus: LiveStatus = "unknown";
  let complete: boolean | null = null;
  if (liveCount === null || liveIn === null) {
    issues.push("LIVE-Zaehler oder -Liste fehlt");
  } else if (metricsStatus === "missing") {
    issues.push("Kennzahlen fehlen, LIVE-Stand nicht bestaetigt");
  } else if (liveCount === 0) {
    if (liveNow.length === 0) {
      liveStatus = "confirmed_empty";
      complete = true;
    } else {
      issues.push("LIVE-Zaehler 0, Liste nicht leer");
    }
  } else {
    liveStatus = "listed";
    complete = liveNow.length === liveCount;
    if (liveNow.length < liveCount) issues.push(`LIVE-Liste unvollstaendig (${liveNow.length} von ${liveCount})`);
    if (liveNow.length > liveCount) issues.push(`LIVE-Liste laenger als Zaehler (${liveNow.length} > ${liveCount})`);
  }

  return {
    region,
    source_tz: sourceTz,
    scraped_at: scrapedAt,
    scraped_at_raw: scrapedRaw,
    logical_today_start: todayStart,
    logical_today_start_raw: todayRaw,
    logical_yesterday_start: localToUtcIso(yestRaw, sourceTz),
    logical_yesterday_start_raw: yestRaw,
    source_url: typeof d.url === "string" ? d.url : null,
    metrics_status: metricsStatus,
    metrics_layout: layout,
    metrics,
    live_count: liveCount,
    live_total: liveTotal,
    live_status: liveStatus,
    live_list_complete: complete,
    live_now: liveNow,
    issues,
  };
}

// ---------------------------------------------------------------------------
// Anzeige-Hilfen (rein, testbar)

const NBSP = " ";

export function formatInt(n: number): string {
  return Math.round(n).toLocaleString("de-DE");
}

/** Hoechstens zwei Nachkommastellen, deutsches Komma, ohne Nullen am Ende. */
export function formatDecimal(n: number, maxFrac = 2): string {
  return n.toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: maxFrac });
}

/** Diamanten mit Hinweis, wenn die Quelle gerundet ist ("rund 7.550"). */
export function formatDiamonds(p: ParsedValue): string {
  if (p.status !== "ok" || p.value === null) return "–";
  return (p.step > 1 ? "rund " : "") + formatInt(p.value);
}

export interface RatioView {
  /** ok = Verhaeltnis lesbar, none = Quelle zeigt "-", missing/unparsed = Fehler */
  kind: "ok" | "none" | "missing" | "unparsed";
  ratioPct: number | null;
  /** Abweichung zu 100 % in Prozent (negativ = weniger) */
  changePct: number | null;
  text: string;
}

/**
 * ratio der Quelle korrekt benennen: Verhaeltnis zum Vortag, keine Wachstumsrate.
 * 11,25 -> "11,25 % des Vortags · rund 88,75 % weniger"
 */
export function describeRatio(p: ParsedValue, basis = "des Vortags"): RatioView {
  if (p.status === "no_comparison") return { kind: "none", ratioPct: null, changePct: null, text: "kein Vergleich" };
  if (p.status !== "ok" || p.value === null) {
    return { kind: p.status === "unparsed" ? "unparsed" : "missing", ratioPct: null, changePct: null, text: "Verhältnis nicht verfügbar" };
  }
  const ratio = p.value;
  const change = Math.round((ratio - 100) * 100) / 100;
  let tail: string;
  if (change < 0) tail = `rund ${formatDecimal(-change)}${NBSP}% weniger`;
  else if (change > 0) tail = `rund ${formatDecimal(change)}${NBSP}% mehr`;
  else tail = "gleich viel";
  return {
    kind: "ok",
    ratioPct: ratio,
    changePct: change,
    text: `${formatDecimal(ratio)}${NBSP}% ${basis} · ${tail}`,
  };
}

/** Differenz zweier Quoten in Prozentpunkten (nicht Prozent). */
export function percentagePointDiff(a: ParsedValue, b: ParsedValue): number | null {
  if (a.status !== "ok" || b.status !== "ok" || a.value === null || b.value === null) return null;
  return Math.round((a.value - b.value) * 100) / 100;
}

export function formatPp(pp: number): string {
  const sign = pp > 0 ? "+" : pp < 0 ? "−" : "±";
  return `${sign}${formatDecimal(Math.abs(pp))}${NBSP}Pp.`;
}

export function formatSignedInt(n: number): string {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "±";
  return sign + formatInt(Math.abs(n));
}

/** Minimale Sicht auf einen gespeicherten Stand fuer Vergleiche. */
export interface SnapshotLite {
  scraped_at: string; // ISO UTC
  logical_today_start: string | null;
  diamonds: ParsedValue;
  go_live_rate: ParsedValue;
  valid_go_live_rate: ParsedValue;
}

export interface DeltaView {
  ok: boolean;
  reason: string | null;
  minutes: number | null;
  diamonds: number | null;
  /** true, wenn mindestens einer der beiden Werte gerundet ist */
  approx: boolean;
  goLivePp: number | null;
  validGoLivePp: number | null;
  previousAt: string | null;
}

/**
 * Vergleichsstand "vor etwa einer Stunde" waehlen: gleicher logischer Tag,
 * Abstand 40 bis 100 Minuten, am naechsten an 60 Minuten.
 */
export function pickPreviousHour(current: SnapshotLite, candidates: SnapshotLite[]): SnapshotLite | null {
  const cur = Date.parse(current.scraped_at);
  let best: SnapshotLite | null = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    const t = Date.parse(c.scraped_at);
    const mins = (cur - t) / 60000;
    if (!(mins >= 40 && mins <= 100)) continue;
    const dist = Math.abs(mins - 60);
    if (dist < bestDist) {
      best = c;
      bestDist = dist;
    }
  }
  return best;
}

/** Veraenderung zwischen zwei Staenden desselben logischen Tages. */
export function computeDelta(current: SnapshotLite, previous: SnapshotLite | null): DeltaView {
  const empty: DeltaView = {
    ok: false, reason: null, minutes: null, diamonds: null, approx: false,
    goLivePp: null, validGoLivePp: null, previousAt: null,
  };
  if (!previous) return { ...empty, reason: "kein Vergleichsstand" };
  const minutes = Math.round((Date.parse(current.scraped_at) - Date.parse(previous.scraped_at)) / 60000);
  const base = { ...empty, minutes, previousAt: previous.scraped_at };
  if (!current.logical_today_start || current.logical_today_start !== previous.logical_today_start) {
    return { ...base, reason: "Tageswechsel, Vergleich beginnt neu" };
  }
  if (minutes <= 0) return { ...base, reason: "Vergleichsstand nicht älter" };
  const a = current.diamonds;
  const b = previous.diamonds;
  if (a.status !== "ok" || b.status !== "ok" || a.value === null || b.value === null) {
    return { ...base, reason: "Diamanten in einem der Stände nicht verfügbar" };
  }
  return {
    ...base,
    ok: true,
    diamonds: a.value - b.value,
    approx: a.step > 1 || b.step > 1,
    goLivePp: percentagePointDiff(current.go_live_rate, previous.go_live_rate),
    validGoLivePp: percentagePointDiff(current.valid_go_live_rate, previous.valid_go_live_rate),
  };
}

/** Stuendlicher Abruf: ab 90 Minuten gilt der Stand als veraltet. */
export const STALE_AFTER_MINUTES = 90;

export interface FreshnessView {
  ageMinutes: number | null;
  stale: boolean;
  text: string;
}

export function freshness(scrapedAtIso: string | null, nowMs: number, staleAfter = STALE_AFTER_MINUTES): FreshnessView {
  if (!scrapedAtIso) return { ageMinutes: null, stale: true, text: "Messzeit unbekannt" };
  const t = Date.parse(scrapedAtIso);
  if (!Number.isFinite(t)) return { ageMinutes: null, stale: true, text: "Messzeit unbekannt" };
  const age = Math.max(0, Math.floor((nowMs - t) / 60000));
  return { ageMinutes: age, stale: age > staleAfter, text: formatAge(age) };
}

export function formatAge(minutes: number): string {
  if (minutes < 1) return "gerade eben";
  if (minutes < 60) return `vor ${minutes} Min.`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h < 48) return m ? `vor ${h} Std. ${m} Min.` : `vor ${h} Std.`;
  return `vor ${Math.floor(h / 24)} Tagen`;
}

/** Datum/Uhrzeit fuer die Anzeige, immer mit Zeitzone der Quelle. */
export function formatLocal(iso: string | null, timeZone: string, withDate = true): string {
  if (!iso) return "–";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "–";
  const opts: Intl.DateTimeFormatOptions = withDate
    ? { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
    : { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
  return new Intl.DateTimeFormat("de-DE", opts).format(new Date(t));
}

/** Staerkste Sitzungen nach Diamanten; nicht lesbare Werte ans Ende. */
export function topLive(list: LiveEntry[], n = 3): LiveEntry[] {
  return list
    .map((e, i) => ({ e, i }))
    .sort((x, y) => {
      const a = x.e.diamonds;
      const b = y.e.diamonds;
      if (a === null && b === null) return x.i - y.i;
      if (a === null) return 1;
      if (b === null) return -1;
      return b - a || x.i - y.i;
    })
    .slice(0, n)
    .map((x) => x.e);
}

/** Ueberschrift des LIVE-Blocks je nach Zustand und Alter. */
export function liveHeadline(
  status: LiveStatus,
  liveCount: number | null,
  liveTotal: number | null,
  stale: boolean,
  measuredLabel: string,
): string {
  if (status === "unknown") return "LIVE-Stand nicht bestätigt";
  const of = liveTotal !== null ? ` von ${formatInt(liveTotal)}` : "";
  if (status === "confirmed_empty") {
    return stale ? `Um ${measuredLabel} war niemand LIVE${of ? ` (0${of})` : ""}` : `Niemand LIVE (0${of})`;
  }
  const n = liveCount !== null ? formatInt(liveCount) : "?";
  return stale ? `Zuletzt LIVE um ${measuredLabel}: ${n}${of}` : `Jetzt LIVE: ${n}${of}`;
}
