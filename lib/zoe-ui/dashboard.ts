// ZOE 1.4 · Dashboard "Heute" (Tag und Monat) aus backstage_overview_snapshots (0067).
// Agent 01 Dashboard, 20.12.2026.
//
// Reine Funktion ohne Imports, damit Tests die Datei ohne Build laden koennen.
// Der Server (lib/zoe-ui/server.ts) liest die Zeilen mit der Admin-Sitzung (RLS,
// nur lesen) und reicht bereits geparste Kartenwerte (ParsedValue) herein.
//
// Regeln (Update 1.1, Abschnitt 2):
//   * Jede Zahl traegt Art (Ist, Schaetzung, Prognose, Bezug), Zustand
//     (exakt, gerundet, echte Null, fehlt), Rohanzeige, Quelle und Messzeit.
//   * "–" mit Grund statt 0, wenn der Wert fehlt. 0 nur bei bestaetigter Null.
//   * Tageswerte gelten nur fuer den Backstage-Tag (Grenze aus der Quelle,
//     logical_today_start). Ein Stand von gestern ist kein Wert fuer heute.
//   * Monatswerte nur aus dem Monatsabruf (chart.backstage) desselben
//     Backstage-Monats (UTC). Keine Hochrechnung durch uns, keine Telegram-Werte.
//   * Differenzen nur fuer denselben Markt, denselben Tag und vergleichbare Messpunkte.

export type DashMarket = "DE" | "FR";

/** Gleiche Form wie ParsedValue aus lib/backstage/overview-parse.ts */
export interface CardValue {
  value: number | null;
  raw: string | null;
  status: "ok" | "missing" | "no_comparison" | "unparsed";
  step: number;
}

/** Art der Zahl: was sie bedeutet */
export type MetricKind = "ist" | "schaetzung" | "prognose" | "bezug";
/** Zustand der Zahl: wie genau sie ist */
export type MetricState = "exact" | "rounded" | "zero" | "missing";
export type MetricUnit = "diamonds" | "count" | "percent" | "usd" | "pp";

export interface DashMetric {
  key: string;
  label: string;
  value: number | null;
  /** Rohanzeige der Quelle, z. B. "483,53K" (nie als exakte Stueckzahl ausgeben) */
  raw: string | null;
  unit: MetricUnit;
  kind: MetricKind;
  state: MetricState;
  /** Rundungsschritt bei state "rounded" (z. B. 10 bei "483,53K") */
  step?: number;
  /** Grund bei "–" oder Hinweis zur Genauigkeit */
  note?: string;
  /** Messzeit in Millisekunden, wenn die Team-Liste die LIVE-Kachel liefert. */
  teamMeasuredAt?: number;
  /** Bezugszeitraum in Worten, z. B. "gestern, ganzer Tag" */
  period: string;
  source: string;
}

export interface DashSection {
  /** false = Werte dieses Abschnitts gelten nicht (Grund in reason) */
  valid: boolean;
  reason: string | null;
  /** Messzeit der Quelle (ISO UTC) */
  measuredAt: string | null;
  /** Hotfix U6: Messzeit des exakten Tageswerts (Jetzt-LIVE-Leser), wenn er die Kachel ersetzt */
  diamondsAt?: string | null;
  /** veraltet = aelter als die Frist, letzter verlaesslicher Stand */
  stale: boolean;
  metrics: DashMetric[];
}

export interface DashBoard {
  market: DashMarket;
  day: DashSection;
  month: DashSection & { monthLabel: string | null; bonus: DashMetric[]; forecast: DashMetric[] };
}

export interface DashSnapshot {
  scraped_at: string;
  logical_today_start: string | null;
  live_status: "listed" | "confirmed_empty" | "unknown";
  live_count: number | null;
  live_total: number | null;
  /** false = Liste deckt den Zaehler nicht ab (DE zeigt oft nur Seite 1) */
  live_list_complete?: boolean | null;
  /** Anzahl tatsaechlich gelieferter Eintraege in live_now */
  live_listed?: number;
  chart: unknown;
  chart_month: string | null;
}

export interface DashParsed {
  diamonds: CardValue;
  diamondsYesterday: CardValue;
  active: CardValue;
  activeYesterday: CardValue;
  validActive: CardValue;
  newCreators: CardValue;
  goLive: CardValue;
  validGoLive: CardValue;
}

export interface HourDelta {
  ok: boolean;
  reason: string | null;
  minutes: number | null;
  diamonds: number | null;
  approx: boolean;
  previousAt: string | null;
  /** Rundungsschritt des Vergleichsstands (1 = exakt) */
  previousStep?: number;
  /** Veraenderung zur Vorstunde, nur bei ok (Prozentpunkte bzw. Anzahl) */
  goLivePp?: number | null;
  validGoLivePp?: number | null;
  activeDelta?: number | null;
}

const DAY_MS = 86_400_000;
/** stuendlicher Abruf: ab 90 Minuten veraltet (wie overview-parse STALE_AFTER_MINUTES) */
export const DASH_STALE_MIN = 90;

const SRC_DAY = "Backstage Übersicht (Tageskarte)";
const SRC_LIVE = "Backstage Übersicht (Jetzt LIVE)";
const SRC_MONTH = "Backstage Monatsabruf (Agentur-Übersicht)";
const SRC_INCENTIVE = "Backstage Monatsabruf (Anreize)";

function stateOf(v: CardValue): MetricState {
  if (v.status !== "ok" || v.value === null) return "missing";
  // Codex P1: gerundete Null ("0,00K") ist keine bestaetigte Null
  if (v.step > 1) return "rounded";
  return v.value === 0 ? "zero" : "exact";
}

function missingNote(v: CardValue): string {
  if (v.status === "no_comparison") return "Quelle zeigt „-“ (kein Vergleich)";
  if (v.status === "unparsed") return `Rohanzeige „${v.raw ?? ""}“ nicht lesbar`;
  return "Feld fehlte im Abruf";
}

function card(
  key: string,
  label: string,
  v: CardValue,
  unit: MetricUnit,
  period: string,
  source = SRC_DAY,
): DashMetric {
  const state = stateOf(v);
  const m: DashMetric = { key, label, value: state === "missing" ? null : v.value, raw: v.raw, unit, kind: "ist", state, period, source };
  if (state === "missing") m.note = missingNote(v);
  if (state === "rounded") {
    m.step = v.step;
    m.note = `laut Karte gerundet („${v.raw}“, ±${v.step / 2})`;
  }
  return m;
}

function missing(key: string, label: string, unit: MetricUnit, kind: MetricKind, period: string, source: string, note: string): DashMetric {
  return { key, label, value: null, raw: null, unit, kind, state: "missing", note, period, source };
}

/** Exakte Zahl aus dem Monatsabruf (JSON), sonst null */
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function exact(
  key: string,
  label: string,
  v: unknown,
  unit: MetricUnit,
  kind: MetricKind,
  period: string,
  source: string,
  whenMissing: string,
): DashMetric {
  const n = num(v);
  if (n === null) return missing(key, label, unit, kind, period, source, whenMissing);
  return { key, label, value: n, raw: null, unit, kind, state: n === 0 ? "zero" : "exact", period, source };
}

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Codex R2 P2: auf 2 Nachkommastellen gerundete Prozentwerte als "gerundet" kennzeichnen */
function pctState(v: number): { state: MetricState; step?: number } {
  return Math.abs(Math.round(v * 100) / 100 - v) > 1e-9 ? { state: "rounded", step: 0.01 } : { state: "exact" };
}

/** Backstage-Monat laeuft in UTC (Monatsende 23:59:59 UTC) */
export function utcMonth(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7);
}

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

function monthLabel(m: string | null): string | null {
  if (!m || !/^\d{4}-\d{2}$/.test(m)) return null;
  const idx = Number(m.slice(5, 7)) - 1;
  return MONTHS[idx] ? `${MONTHS[idx]} ${m.slice(0, 4)}` : null;
}

// ── Tag ────────────────────────────────────────────────────────────────────

// Uhrzeit Berlin fuer Hinweise (fehlende Zeit ausdruecklich "unbekannt")
const hmBerlin = (iso: string | null | undefined): string =>
  iso && Number.isFinite(Date.parse(iso))
    ? new Date(iso).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })
    : "unbekannt";

function daySection(snap: DashSnapshot, p: DashParsed, delta: HourDelta, now: number): DashSection {
  const t = Date.parse(snap.scraped_at);
  const age = Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 60_000)) : null;
  // Messzeit in der Zukunft (Uhr/Import fehlerhaft) gilt als nicht verlaesslich
  const future = Number.isFinite(t) && t > now + 5 * 60_000;
  const stale = age === null || age > DASH_STALE_MIN || future;
  const start = snap.logical_today_start ? Date.parse(snap.logical_today_start) : NaN;

  // Gilt der Stand noch fuer den aktuellen Backstage-Tag?
  let valid = true;
  let reason: string | null = null;
  if (future) {
    valid = false;
    reason = "Messzeit liegt in der Zukunft, Stand nicht verlässlich";
  } else if (!Number.isFinite(start)) {
    valid = false;
    reason = "Tagesgrenze der Quelle fehlt, Tageswerte nicht zuordenbar";
  } else if (now >= start + DAY_MS) {
    valid = false;
    reason = "Letzter Stand gehört zum vorigen Backstage-Tag. Für heute liegt noch kein Stand vor.";
  }

  const today = "heute bis zur Messzeit";
  const yest = "gestern, ganzer Backstage-Tag";
  const metrics: DashMetric[] = [];
  if (!valid) {
    const why = reason ?? "kein gültiger Stand";
    for (const [k, l, u] of [
      ["diamonds", "Diamanten heute", "diamonds"],
      ["hour", "Letzte Stunde", "diamonds"],
      ["active", "Aktive Creator", "count"],
      ["newCreators", "Neue Creator", "count"],
      ["goLive", "Go-LIVE-Rate", "percent"],
      ["validGoLive", "Gültige LIVE-Rate", "percent"],
      ["validActive", "Gültig aktive Creator", "count"],
    ] as const) {
      metrics.push(missing(k, l, u, "ist", today, SRC_DAY, why));
    }
  } else {
    metrics.push(card("diamonds", "Diamanten heute", p.diamonds, "diamonds", today));
    // Veraenderung letzte Stunde: Differenz zweier Messpunkte desselben Tages
    if (delta.ok && delta.diamonds !== null) {
      const approx = delta.approx || p.diamonds.step > 1 || (delta.previousStep ?? 1) > 1;
      // Codex P2: Fehlergrenze = halber Schritt je Stand, beide Staende zaehlen
      const err = (p.diamonds.step + (delta.previousStep ?? 1)) / 2;
      metrics.push({
        key: "hour",
        label: "Letzte Stunde",
        value: delta.diamonds,
        raw: null,
        unit: "diamonds",
        kind: "ist",
        // Codex P1: gleiche gerundete Werte beweisen keinen Nullzuwachs
        state: approx ? "rounded" : delta.diamonds === 0 ? "zero" : "exact",
        ...(approx ? { step: err * 2 } : {}),
        // Pruefauftrag Handy-Fotos 26.12.: beide Messzeiten und Quelle nennen (Wert unveraendert)
        note: `laut Backstage · Übersicht ${hmBerlin(snap.scraped_at)} minus ${hmBerlin(delta.previousAt)} (${delta.minutes} Min.)` + (approx ? `, aus gerundeten Karten (±${err.toLocaleString("de-DE")})` : ""),
        period: "seit dem Stand davor",
        source: SRC_DAY,
      });
    } else {
      metrics.push(missing("hour", "Letzte Stunde", "diamonds", "ist", "seit dem Stand davor", SRC_DAY, delta.reason ?? "kein Vergleichsstand"));
    }
    // Vorstunde je Kennzahl nur als Hinweis, gleicher Tag und gleiche Quelle
    const hourNote = (m: DashMetric, d: number | null | undefined, pp: boolean) => {
      if (!delta.ok || d === null || d === undefined || m.state === "missing") return m;
      const t = (d > 0 ? "+" : "") + d.toLocaleString("de-DE", { maximumFractionDigits: 2 }) + (pp ? " Pp." : "");
      return { ...m, note: `Vorstunde ${t}` };
    };
    metrics.push(hourNote(card("active", "Aktive Creator", p.active, "count", today), delta.activeDelta, false));
    metrics.push(card("newCreators", "Neue Creator", p.newCreators, "count", today));
    metrics.push(hourNote(card("goLive", "Go-LIVE-Rate", p.goLive, "percent", today), delta.goLivePp, true));
    metrics.push(hourNote(card("validGoLive", "Gültige LIVE-Rate", p.validGoLive, "percent", today), delta.validGoLivePp, true));
    metrics.push(card("validActive", "Gültig aktive Creator", p.validActive, "count", today));
  }
  // Vergleich gestern: anderer Bezugszeitraum (ganzer Vortag), deshalb eigene Zeile
  // und keine Differenz zu "heute bis zur Messzeit".
  metrics.push(card("diamondsYesterday", "Diamanten gestern", valid ? p.diamondsYesterday : { ...p.diamondsYesterday, status: "missing", value: null }, "diamonds", yest));
  if (!valid) metrics[metrics.length - 1].note = reason ?? undefined;
  metrics.push(card("activeYesterday", "Aktive Creator gestern", valid ? p.activeYesterday : { ...p.activeYesterday, status: "missing", value: null }, "count", yest));
  if (!valid) metrics[metrics.length - 1].note = reason ?? undefined;

  // LIVE jetzt: nur aus frischem Stand, sonst unklar (kein "niemand LIVE")
  if (stale) {
    metrics.push(missing("liveNow", "Jetzt LIVE", "count", "ist", "zum Messzeitpunkt", SRC_LIVE, "Stand veraltet, LIVE-Angabe unklar"));
  } else if (snap.live_status === "confirmed_empty") {
    metrics.push({ key: "liveNow", label: "Jetzt LIVE", value: 0, raw: null, unit: "count", kind: "ist", state: "zero", period: "zum Messzeitpunkt", source: SRC_LIVE, note: "Backstage bestätigt: niemand LIVE" });
  } else if (snap.live_status === "listed" && num(snap.live_count) !== null) {
    const partial = snap.live_list_complete === false;
    metrics.push({
      key: "liveNow", label: "Jetzt LIVE", value: snap.live_count, raw: null, unit: "count", kind: "ist",
      state: snap.live_count === 0 ? "zero" : "exact", period: "zum Messzeitpunkt", source: SRC_LIVE,
      // Zaehler kommt von Backstage, die Liste kann kuerzer sein: ehrlich anzeigen
      ...(partial ? { note: `Liste unvollständig: ${snap.live_listed ?? "?"} von ${snap.live_count} geladen` } : {}),
    });
  } else {
    metrics.push(missing("liveNow", "Jetzt LIVE", "count", "ist", "zum Messzeitpunkt", SRC_LIVE, "LIVE-Liste nicht lesbar"));
  }
  metrics.push(exact("total", "Creator gesamt", snap.live_total, "count", "ist", "Bestand laut Backstage", SRC_LIVE, "Gesamtbestand fehlte im Abruf"));

  return { valid, reason, measuredAt: snap.scraped_at, stale, metrics };
}

// ── Monat ──────────────────────────────────────────────────────────────────

const POTS: readonly (readonly [string, string])[] = [
  ["stufen", "Stufen-Anreiz"],
  ["aktivitaet", "Aktivitäts-Anreiz"],
  ["inkrementell", "Inkrementeller Anreiz"],
  ["regional", "Regional / Star-Creator"],
];

function monthSection(snap: DashSnapshot, now: number): DashBoard["month"] {
  const chart = obj(snap.chart);
  const bs = obj(chart?.backstage);
  const cm = (typeof chart?.month === "string" ? chart.month : null) ?? snap.chart_month;
  const label = monthLabel(cm);
  const upd = typeof bs?.update_utc === "string" ? bs.update_utc : null;
  const updMs = upd ? Date.parse(upd) : NaN;
  const measuredAt = Number.isFinite(updMs) ? new Date(updMs).toISOString() : null;
  // Monatsabruf laeuft stuendlich mit; Backstage aktualisiert die Anreize seltener
  // veraltet auch, wenn der ganze Import steht (Snapshot aelter als die Tagesfrist)
  const snapMs = Date.parse(snap.scraped_at);
  const importStale = !Number.isFinite(snapMs) || now - snapMs > DASH_STALE_MIN * 60_000;
  const stale = measuredAt === null || now - updMs > 3 * 3_600_000 || importStale;
  const empty = { valid: false, measuredAt, stale: true, monthLabel: label, metrics: [], bonus: [], forecast: [] };

  if (!chart || !bs) return { ...empty, reason: "Monatsabruf fehlt in diesem Stand" };
  // Codex R2 P2: Backstage-Zeit in der Zukunft = Stand nicht verlaesslich (wie beim Tag)
  if (Number.isFinite(updMs) && updMs > now + 5 * 60_000) {
    return { ...empty, reason: "Zeit des Monatsabrufs liegt in der Zukunft, Stand nicht verlässlich" };
  }
  if (cm !== utcMonth(now)) {
    return { ...empty, reason: `Monatsabruf gehört zu ${label ?? "einem anderen Monat"}, nicht zum laufenden Backstage-Monat` };
  }

  const period = `${label}, bis Stand Backstage`;
  const jetzt = obj(bs.jetzt);
  const vm = obj(bs.vormonat);
  const pv = "Vormonat, gleicher Zeitraum";
  const metrics: DashMetric[] = [
    exact("monthDiamonds", "Diamanten im Monat", jetzt?.diamonds, "diamonds", "ist", period, SRC_MONTH, "Monatsdiamanten fehlten"),
    exact("monthPrev", "Diamanten Vormonat", vm?.diamonds, "diamonds", "bezug", pv, SRC_MONTH, "Vormonatswert fehlte"),
  ];
  // Stand zum Vormonat in Prozent: gleicher Zeitraum, gleiche Quelle, gleicher Markt
  const cur = num(jetzt?.diamonds);
  const prev = num(vm?.diamonds);
  if (cur !== null && prev !== null && prev > 0) {
    const pct = (cur / prev) * 100;
    metrics.push({
      key: "monthVsPrev",
      label: "Stand zum Vormonat",
      value: Math.round(pct * 100) / 100,
      raw: null,
      unit: "percent",
      kind: "bezug",
      ...pctState(pct),
      note: cur >= prev ? `${(cur - prev).toLocaleString("de-DE")} Diamanten über dem Vormonat` : `noch ${(prev - cur).toLocaleString("de-DE")} Diamanten bis zum Vormonat`,
      period: pv,
      source: SRC_MONTH,
    });
  } else {
    metrics.push(missing("monthVsPrev", "Stand zum Vormonat", "percent", "bezug", pv, SRC_MONTH, "Ist oder Vormonat fehlt"));
  }
  metrics.push(exact("monthActive", "Aktive Creator im Monat", jetzt?.active, "count", "ist", period, SRC_MONTH, "Anzahl fehlte"));
  const rate = num(jetzt?.valid_live_rate);
  metrics.push(
    rate === null
      ? missing("monthRate", "Gültige LIVE-Rate im Monat", "percent", "ist", period, SRC_MONTH, "Rate fehlte")
      : { key: "monthRate", label: "Gültige LIVE-Rate im Monat", value: Math.round(rate * 10_000) / 100, raw: null, unit: "percent", kind: "ist", ...(rate === 0 ? { state: "zero" as const } : pctState(rate * 100)), period, source: SRC_MONTH },
  );

  // Bonusarten: Ist laut Backstage, je Topf
  const tj = obj(bs.toepfe_jetzt);
  const tp = obj(bs.toepfe_prognose);
  const bonus: DashMetric[] = [
    exact("bonusIst", "Bonus bisher", bs.bonus_usd, "usd", "ist", period, SRC_INCENTIVE, "Bonus fehlte im Abruf"),
    ...POTS.map(([k, l]) =>
      tj ? exact(`pot_${k}`, l, tj[k], "usd", "ist", period, SRC_INCENTIVE, "Topf fehlte") : missing(`pot_${k}`, l, "usd", "ist", period, SRC_INCENTIVE, "Aufteilung fehlte im Abruf"),
    ),
  ];
  // Prognose: die eigene Prognose von Backstage (ForecastContributionBonusUSD),
  // keine Hochrechnung von uns. Monatsende-Diamanten nur nach Plausibilitaetspruefung
  // im Abruf (forecast_end null = unplausibel oder fehlt).
  const pe = "Monatsende (Prognose Backstage)";
  const forecast: DashMetric[] = [
    exact("bonusPrognose", "Bonus Prognose", bs.bonus_prognose_usd, "usd", "prognose", pe, SRC_INCENTIVE, "Backstage liefert keine Prognose"),
    exact("diamondsPrognose", "Diamanten Prognose", chart.forecast_end, "diamonds", "prognose", pe, SRC_MONTH, "Prognose fehlt oder im Abruf als unplausibel verworfen"),
    ...POTS.map(([k, l]) =>
      tp ? exact(`fpot_${k}`, l, tp[k], "usd", "prognose", pe, SRC_INCENTIVE, "Topf fehlte") : missing(`fpot_${k}`, l, "usd", "prognose", pe, SRC_INCENTIVE, "Aufteilung fehlte im Abruf"),
    ),
  ];
  return { valid: true, reason: null, measuredAt, stale, monthLabel: label, metrics, bonus, forecast };
}

export function buildDashboard(
  market: DashMarket,
  snap: DashSnapshot,
  parsed: DashParsed,
  delta: HourDelta,
  now: number,
): DashBoard {
  return { market, day: daySection(snap, parsed, delta, now), month: monthSection(snap, now) };
}
