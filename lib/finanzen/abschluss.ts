// ZOE Finanzen 1.7 · Monatsabgleich und Monatsabschluss (Agent 07, 20.12.2026). Reine Funktionen
// ohne Imports (Tests und tools/finanzen-monatsabschluss.mjs laden die Datei ohne Build).
//
// Grundsätze (ChatGPT ANTWORT_DIREKT_0200, Punkt 3):
//   * Eine Differenz zwischen offiziellem Backstage-Stand und Summe je Creator ist eine
//     ABGLEICHSABWEICHUNG, kein belegter Geldverlust.
//   * Vergleichbar sind nur gleiche Märkte (DE+FR gegen DE+FR) und gleiche Stichtage.
//   * Der regionale Topf hat keine Creator-Zuordnung und wird getrennt geführt.
//   * Keine pauschale Verteilung auf Creator, keine Nachbuchung. Ein Abschluss ist ein
//     unveränderlicher Datensatz je Markt und Monat, nur aus dem endgültigen Backstage-Stand.

export type Market = "DE" | "FR";

export interface Pots { stufen: number; aktivitaet: number; inkrementell: number; regional: number }

// Ein Backstage-Monatsstand (monthly_chart_*.json, Feld backstage) eines Markts
export interface ChartPoint {
  market: Market;
  month: string; // JJJJ-MM
  updateUtc: string; // Backstage-Stand (ISO)
  bonus: number;
  pots: Pots;
  active: number | null;
}

// Summe der Creator-Zeilen (v_creator_incentive_summary) für den Monat, alle Märkte zusammen
export interface CreatorSum {
  month: string;
  rows: number;
  bonus: number; // Summe ist_estimated_bonus_usd
  pots: { stufen: number; aktivitaet: number; inkrementell: number };
  cutUtc: string; // jüngster Sync-Zeitpunkt der Zeilen
  staleRows: number; // Zeilen mit älterem Sync als der Stichtag des Hauptlaufs (anderer Tag)
  staleBonus: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// Letzte Sekunde des Monats in UTC als ISO-Text, z. B. 2026-11-30T23:59:59+00:00
export function monthEndUtc(month: string): string {
  if (!MONTH_RE.test(month)) throw new Error("Monat ungültig");
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, "0")}T23:59:59+00:00`;
}

// Endgültig = Backstage meldet als Stand die letzte Sekunde des Monats (so am 01.12. für November beobachtet)
export function isFinal(p: ChartPoint): boolean {
  return p.month && MONTH_RE.test(p.month) ? Date.parse(p.updateUtc) === Date.parse(monthEndUtc(p.month)) : false;
}

// Stand eines Markts, der dem Zeitpunkt t am nächsten liegt, aber nicht später als t + toleranz
export function pointAt(points: ChartPoint[], market: Market, month: string, tUtc: string, toleranceMin = 90): ChartPoint | null {
  const t = Date.parse(tUtc);
  const c = points.filter((p) => p.market === market && p.month === month && Number.isFinite(Date.parse(p.updateUtc)));
  let best: ChartPoint | null = null, bestD = Infinity;
  for (const p of c) {
    const d = Math.abs(Date.parse(p.updateUtc) - t);
    if (d <= toleranceMin * 60000 && d < bestD) { best = p; bestD = d; }
  }
  return best;
}

export function finalPoint(points: ChartPoint[], market: Market, month: string): ChartPoint | null {
  return points.find((p) => p.market === market && p.month === month && isFinal(p)) ?? null;
}

export interface BridgeLine { label: string; usd: number | null; why?: string }

export interface Reconciliation {
  month: string;
  kind: "Abgleichsabweichung"; // nie "Verlust"
  markets: Market[];
  officialFinal: number | null; // DE+FR endgültig
  regionalFinal: number | null;
  creatorSum: number;
  deviation: number | null; // officialFinal − creatorSum
  naiveDeOnly: number | null; // nur zur Erklärung: DE endgültig − Creator-Summe (DE+FR), nicht vergleichbar
  bridge: BridgeLine[]; // Summe der Zeilen = deviation
  notes: string[];
}

// Brücke: offiziell endgültig (DE+FR) -> Creator-Summe
//   1. Stichtag: endgültig minus offiziell zum Sync-Zeitpunkt der Creator-Zeilen
//   2. Regional zum Stichtag: ohne Creator-Zuordnung
//   3. Rest zum Stichtag: nicht erklärt (Vergleichbarkeit je Creator offen)
export function reconcile(points: ChartPoint[], creators: CreatorSum): Reconciliation {
  const month = creators.month;
  const notes: string[] = [];
  const fin = (["DE", "FR"] as const).map((m) => finalPoint(points, m, month));
  const cut = (["DE", "FR"] as const).map((m) => pointAt(points, m, month, creators.cutUtc));
  const missingFinal = (["DE", "FR"] as const).filter((_, i) => !fin[i]);
  const missingCut = (["DE", "FR"] as const).filter((_, i) => !cut[i]);
  const officialFinal = missingFinal.length ? null : r2(fin[0]!.bonus + fin[1]!.bonus);
  const regionalFinal = missingFinal.length ? null : r2(fin[0]!.pots.regional + fin[1]!.pots.regional);
  if (missingFinal.length) notes.push(`Endgültiger Backstage-Stand fehlt: ${missingFinal.join(", ")}`);
  if (missingCut.length) notes.push(`Kein Backstage-Stand nahe am Stichtag ${creators.cutUtc}: ${missingCut.join(", ")}`);
  if (creators.staleRows) notes.push(`${creators.staleRows} Creator-Zeilen mit älterem Sync (zusammen ${r2(creators.staleBonus)} $), nicht auf dem Stichtag`);

  const deviation = officialFinal === null ? null : r2(officialFinal - creators.bonus);
  const bridge: BridgeLine[] = [];
  if (officialFinal !== null && !missingCut.length) {
    const cutTotal = r2(cut[0]!.bonus + cut[1]!.bonus);
    const cutRegional = r2(cut[0]!.pots.regional + cut[1]!.pots.regional);
    bridge.push({ label: "Stichtag: Zuwachs nach dem letzten Creator-Sync bis zum endgültigen Stand", usd: r2(officialFinal - cutTotal) });
    bridge.push({ label: "Regionaler Topf zum Stichtag (keine Creator-Zuordnung)", usd: cutRegional });
    bridge.push({ label: "Rest zum Stichtag, nicht erklärt (Vergleichbarkeit je Creator offen)", usd: r2(cutTotal - cutRegional - creators.bonus) });
  } else {
    bridge.push({ label: "Brücke nicht berechenbar", usd: null, why: notes.join("; ") || "Stände fehlen" });
  }
  const naiveDeOnly = fin[0] ? r2(fin[0].bonus - creators.bonus) : null;
  if (naiveDeOnly !== null) notes.push(`Vergleich nur DE gegen DE+FR (${naiveDeOnly} $) ist nicht vergleichbar und nur zur Erklärung genannt`);
  return { month, kind: "Abgleichsabweichung", markets: ["DE", "FR"], officialFinal, regionalFinal, creatorSum: r2(creators.bonus), deviation, naiveDeOnly, bridge, notes };
}

// ---- Monatsabschluss: einmalig je Markt und Monat, nur aus endgültigem Stand ----
export interface Closing {
  key: string; // "DE:2026-11"
  market: Market;
  month: string;
  backstageUpdateUtc: string;
  bonus: number;
  pots: Pots;
  active: number | null;
  source: string; // Datei oder Tabelle, aus der der Stand stammt
}

export type CloseResult =
  | { ok: true; created: boolean; closing: Closing } // created=false: identischer Abschluss existiert schon
  | { ok: false; reason: string };

export function closingKey(market: Market, month: string): string {
  return `${market}:${month}`;
}

export function closeMonth(points: ChartPoint[], market: Market, month: string, existing: Closing[], source: string, nowUtc: string): CloseResult {
  if (!MONTH_RE.test(month)) return { ok: false, reason: "Monat ungültig" };
  if (Date.parse(nowUtc) <= Date.parse(monthEndUtc(month))) return { ok: false, reason: "Monat läuft noch" };
  const p = finalPoint(points, market, month);
  if (!p) return { ok: false, reason: "Endgültiger Backstage-Stand liegt noch nicht vor" };
  const closing: Closing = {
    key: closingKey(market, month), market, month, backstageUpdateUtc: p.updateUtc,
    bonus: r2(p.bonus), pots: { stufen: r2(p.pots.stufen), aktivitaet: r2(p.pots.aktivitaet), inkrementell: r2(p.pots.inkrementell), regional: r2(p.pots.regional) },
    active: p.active, source,
  };
  const same = existing.filter((c) => c.key === closing.key);
  if (same.length > 1) return { ok: false, reason: "Mehrere Abschlüsse für denselben Markt und Monat, prüfen" };
  if (same.length === 1) {
    const a = same[0];
    // Codex P2: Zeitpunkte numerisch vergleichen (Z und +00:00 sind derselbe Stand)
    const equal = a.bonus === closing.bonus && Date.parse(a.backstageUpdateUtc) === Date.parse(closing.backstageUpdateUtc) &&
      (Object.keys(closing.pots) as (keyof Pots)[]).every((k) => a.pots[k] === closing.pots[k]);
    return equal ? { ok: true, created: false, closing: a } : { ok: false, reason: "Abschluss existiert schon mit anderen Werten, nicht überschreiben" };
  }
  return { ok: true, created: true, closing };
}

// Einlesen eines monthly_chart-Dokuments; ungültig -> null (nie raten)
export function parseChart(doc: unknown, market: Market): ChartPoint | null {
  if (!doc || typeof doc !== "object") return null;
  const d = doc as Record<string, unknown>;
  const b = d.backstage as Record<string, unknown> | undefined;
  const t = (b?.toepfe_jetzt ?? null) as Record<string, unknown> | null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  if (typeof d.month !== "string" || !MONTH_RE.test(d.month) || !b || !t || typeof b.update_utc !== "string") return null;
  const bonus = n(b.bonus_usd), s = n(t.stufen), a = n(t.aktivitaet), i = n(t.inkrementell), g = n(t.regional);
  if (bonus === null || s === null || a === null || i === null || g === null) return null;
  const jetzt = b.jetzt as Record<string, unknown> | undefined;
  return { market, month: d.month, updateUtc: b.update_utc, bonus, pots: { stufen: s, aktivitaet: a, inkrementell: i, regional: g }, active: n(jetzt?.active) };
}
