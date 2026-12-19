// LIVE-Raster · reine Anzeige-Helfer (ohne Imports, in Client und Server nutzbar,
// von tests/live-selection.test.cjs direkt geladen).

// Echte Null bleibt "0", fehlender Wert wird "–".
export function formatCount(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  if (Math.abs(n) >= 1_000_000) return trimZero((n / 1_000_000).toFixed(1)) + " Mio.";
  if (Math.abs(n) >= 10_000) return trimZero((n / 1000).toFixed(1)) + "k";
  return Math.round(n).toLocaleString("de-DE");
}

function trimZero(s: string): string {
  return s.replace(/\.0$/, "").replace(".", ",");
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "–";
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  return `${h}h ${String(min % 60).padStart(2, "0")}m`;
}

// TikTok-Handles: Buchstaben, Ziffern, Punkt, Unterstrich, 2–24 Zeichen.
// Alles andere bekommt keinen Link (kein Einschleusen fremder Adressen).
const HANDLE_RE = /^[a-z0-9._]{2,24}$/;

export function normalizeLiveHandle(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/\s+/g, "").toLowerCase().replace(/^@+/, "");
}

export function tiktokLiveUrl(handle: string | null | undefined): string | null {
  const h = normalizeLiveHandle(handle);
  if (!HANDLE_RE.test(h) || h.startsWith(".") || h.endsWith(".")) return null;
  return `https://www.tiktok.com/@${h}/live`;
}

// ── Team laut Backstage-Uebersicht ─────────────────────────────────────────
// Entscheidung Nesip 19.12.2026: Stand aelter als 75 Minuten = "Stand
// veraltet", nie "jetzt LIVE" (stuendlicher Lauf plus Laufzeit; vorher 45).
// Kein Stand = nicht verbunden.
export const TEAM_STALE_MS = 75 * 60_000;

export function teamFreshness(scrapedAt: number | null, now: number): "live" | "stale" | "none" {
  if (scrapedAt === null || !Number.isFinite(scrapedAt)) return "none";
  if (scrapedAt > now + 2 * 60_000) return "stale"; // Zeit in der Zukunft: nicht vertrauen
  return now - scrapedAt > TEAM_STALE_MS ? "stale" : "live";
}

// ── Quellen-Zustand ────────────────────────────────────────────────────────
// Unterscheidet "niemand LIVE" von "Quelle nicht erreichbar".

export interface HealthRow {
  service: string;
  market: string; // DE | FR | ALL
  state: string; // ok | degraded | blocked | error | unknown
  lastSuccessAt: number | null;
  lastErrorAt: number | null;
  lastErrorKind: string | null;
}

export type SourceState = "not_connected" | "blocked" | "unreachable" | "stale" | "ok";

// staleMs: ab wann ein alter Erfolg nicht mehr als aktuell gilt
// (Scout-Feed liefert etwa alle 5 Minuten).
export function sourceState(
  rows: HealthRow[],
  service: string,
  market: string,
  now: number,
  staleMs = 12 * 60_000,
): SourceState {
  const own = rows.filter((r) => r.service === service && (r.market === market || r.market === "ALL"));
  if (own.length === 0) return "not_connected";
  if (own.some((r) => r.state === "blocked")) return "blocked";
  const success = Math.max(...own.map((r) => r.lastSuccessAt ?? -Infinity));
  const error = Math.max(...own.map((r) => r.lastErrorAt ?? -Infinity));
  if (!Number.isFinite(success)) return "unreachable";
  if (error > success) return "unreachable";
  if (own.some((r) => r.state === "error")) return "unreachable";
  if (now - success > staleMs) return "stale";
  return "ok";
}

export function emptyText(state: SourceState, tab: "scout" | "team"): string {
  switch (state) {
    case "not_connected":
      return "Noch nicht verbunden. Der Dienst auf dem Haupt-PC hat noch keine Daten geliefert.";
    case "blocked":
      return "Quelle gesperrt. Der Dienst hat nach einer Sperre (403/Captcha) abgebrochen.";
    case "unreachable":
      return "Quelle nicht erreichbar. Das heißt nicht, dass niemand LIVE ist.";
    case "stale":
      return "Datenstand veraltet. Der letzte erfolgreiche Abgleich ist zu alt.";
    default:
      return tab === "team"
        ? "Niemand aus dem eigenen Team LIVE laut Backstage (aktueller Stand)."
        : "Niemand aus der Masterliste frisch geprüft LIVE erfasst.";
  }
}

export function sourceLabel(state: SourceState): string {
  return {
    not_connected: "Noch nicht verbunden",
    blocked: "Quelle gesperrt",
    unreachable: "Quelle nicht erreichbar",
    stale: "Datenstand veraltet",
    ok: "Quelle aktiv",
  }[state];
}
