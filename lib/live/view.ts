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

export function tiktokLiveUrl(handle: string | null | undefined, allowLeadingDot = false): string | null {
  const h = normalizeLiveHandle(handle);
  if (!HANDLE_RE.test(h) || (!allowLeadingDot && h.startsWith(".")) || h.endsWith(".")) return null;
  return `https://www.tiktok.com/@${h}/live`;
}

// ── Team laut Backstage-Uebersicht ─────────────────────────────────────────
// Entscheidung Nesip 19.12.2026: Stand aelter als 75 Minuten = "Stand
// veraltet", nie "jetzt LIVE" (stuendlicher Lauf plus Laufzeit; vorher 45).
// Kein Stand = nicht verbunden.
export const TEAM_STALE_MS = 75 * 60_000;

// Hotfix start-1 (20.12.2026): Die Teamliste aus dem Jetzt-LIVE-Leser kommt alle 10 min.
// Nach 10 min Takt plus 5 min Puffer gilt sie als veraltet (statt 75 min wie die Uebersicht).
// Update 7 (Nesip 22.12.): Jetzt LIVE wieder alle 10 Min. am Haupt-PC -> 10 Min. + 5 Min. Puffer.
// Beim Oeffnen der App holt der Knopf ohnehin sofort einen frischen Stand.
export const TEAM_LIVE_STALE_MS = 15 * 60_000;

export function teamFreshness(scrapedAt: number | null, now: number, staleMs: number = TEAM_STALE_MS): "live" | "stale" | "none" {
  if (scrapedAt === null || !Number.isFinite(scrapedAt)) return "none";
  if (scrapedAt > now + 2 * 60_000) return "stale"; // Zeit in der Zukunft: nicht vertrauen
  return now - scrapedAt > staleMs ? "stale" : "live";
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
  /** Zeit des letzten Berichts (reported_at). state gehoert immer zu diesem Bericht. */
  reportedAt?: number | null;
}

export type SourceState = "not_connected" | "blocked" | "unreachable" | "stale" | "outside_window" | "ok";

// ── Scout-Fenster ──────────────────────────────────────────────────────────
// Gleiche Liste wie 03_Skripte/_schedule.py SCOUT_WINDOWS (Berliner Zeit,
// von-Stunde inklusive, bis-Stunde exklusiv, 24 = Mitternacht).
// Hotfix 7.1.10 (Entscheidung Nesip 23.12.2026, 02:55): 24 Stunden Betrieb ohne
// Nachtpause, C8 entfaellt. Es gibt damit KEINE planmaessige Ruhe mehr: fehlt der
// Feed, ist das zu jeder Uhrzeit ein Ausfall (veraltet / nicht erreichbar).
export const SCOUT_WINDOWS: ReadonlyArray<readonly [number, number]> = [[0, 24]];
// Dauerbetrieb, wenn die Fenster jede Stunde des Tages abdecken.
export const SCOUT_DAUERBETRIEB: boolean = Array.from({ length: 24 }, (_, h) => h).every((h) =>
  SCOUT_WINDOWS.some(([a, b]) => a <= h && h < b),
);
// Anlaufzeit nach Fensterbeginn (wie FEED_STALE_MIN im Dienst): bis der erste
// Feed-Lauf durch ist, gilt fehlender Feed ebenfalls nicht als Ausfall.
export const FEED_WINDOW_GRACE_MS = 12 * 60_000;
const HOUR_MS = 3_600_000;
const BERLIN_HM = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function berlinHour(t: number): number {
  const h = BERLIN_HM.formatToParts(new Date(t)).find((p) => p.type === "hour");
  return h ? Number(h.value) : NaN;
}

export function berlinClock(t: number): string {
  return BERLIN_HM.format(new Date(t));
}

export function inScoutWindow(t: number): boolean {
  if (SCOUT_DAUERBETRIEB) return Number.isFinite(t);
  const h = berlinHour(t);
  return SCOUT_WINDOWS.some(([a, b]) => a <= h && h < b);
}

// Berlin hat ganzzahlige Stunden-Offsets: Stundengrenzen in Berlin = volle UTC-Stunden.
function floorHour(t: number): number {
  return Math.floor(t / HOUR_MS) * HOUR_MS;
}

/** Beginn des laufenden Fensters (oder null, wenn ausserhalb). Im Dauerbetrieb
 *  gibt es keinen Fensterbeginn und damit keine Anlaufzeit: immer null. */
export function scoutWindowStart(t: number): number | null {
  if (SCOUT_DAUERBETRIEB) return null;
  if (!inScoutWindow(t)) return null;
  let s = floorHour(t);
  for (let i = 0; i < 24 && inScoutWindow(s - HOUR_MS); i++) s -= HOUR_MS;
  return s;
}

/** Naechster Fensterbeginn nach t (innerhalb von 48 Stunden, sonst null). Im
 *  Dauerbetrieb gibt es keinen naechsten Beginn: immer null. */
export function nextScoutWindowStart(t: number): number | null {
  if (SCOUT_DAUERBETRIEB) return null;
  let n = floorHour(t) + HOUR_MS;
  for (let i = 0; i < 48; i++, n += HOUR_MS) {
    if (inScoutWindow(n) && !inScoutWindow(n - HOUR_MS)) return n;
  }
  return null;
}

/** Feed planmaessig still: ausserhalb des Fensters oder in der Anlaufzeit. */
export function feedPlannedQuiet(t: number): boolean {
  // Dauerbetrieb: nie planmaessig still, ein fehlender Feed ist immer ein Ausfall
  if (SCOUT_DAUERBETRIEB) return false;
  if (!Number.isFinite(t)) return false;
  const start = scoutWindowStart(t);
  return start === null || t - start < FEED_WINDOW_GRACE_MS;
}

/** Kurztext mit der naechsten Fensterzeit, z. B. "Außerhalb Scout-Fenster · nächstes ab 02:00". */
export function feedWindowText(t: number): string {
  if (SCOUT_DAUERBETRIEB) return "Scout läuft durchgehend (24 Std.)";
  const start = scoutWindowStart(t);
  if (start !== null) return `Scout-Fenster seit ${berlinClock(start)}, erster Lauf folgt`;
  const next = nextScoutWindowStart(t);
  return next !== null ? `Außerhalb Scout-Fenster · nächstes ab ${berlinClock(next)}` : "Außerhalb Scout-Fenster";
}

// Zeitpunkt des letzten fehlerfreien Berichts. Die Tabelle speichert keinen
// eigenen last_ok_at; state gehoert aber immer zum neuesten Bericht
// (reported_at). Ist dieser ok oder degraded, gilt reported_at als last_ok_at.
// Ein Bericht, der selbst einen Fehler traegt, setzt last_error_at auf seine
// eigene Zeit und zaehlt damit nicht als Erholung (last_ok_at > last_error_at
// ist dann falsch).
export function lastOkAt(r: HealthRow): number | null {
  if (r.state !== "ok" && r.state !== "degraded") return null;
  return typeof r.reportedAt === "number" && Number.isFinite(r.reportedAt) ? r.reportedAt : null;
}

// Fehler, der nach der letzten fehlerfreien Meldung liegt. Ein spaeterer
// ok-Bericht (last_ok_at > last_error_at) hebt einen alten Fehler auf
// (GELB 2, 19.12.2026: Anzeige blieb nach Erholung "nicht erreichbar",
// weil last_success_at die Datenzeit ist und vor dem Fehlerbericht liegen kann).
function activeErrorAt(r: HealthRow): number {
  if (r.lastErrorAt === null || !Number.isFinite(r.lastErrorAt)) return -Infinity;
  const ok = lastOkAt(r);
  return ok !== null && ok > r.lastErrorAt ? -Infinity : r.lastErrorAt;
}

// staleMs: ab wann ein alter Erfolg nicht mehr als aktuell gilt
// (Scout-Feed liefert etwa alle 5 Minuten).
export function sourceState(
  rows: HealthRow[],
  service: string,
  market: string,
  now: number,
  staleMs = 12 * 60_000,
): SourceState {
  let own = rows.filter((r) => r.service === service && (r.market === market || r.market === "ALL"));
  if (own.length === 0) return "not_connected";
  // Ein neuer erfolgreicher Raum im Markt widerlegt die frühere globale
  // Sperranzeige nur dort. Weder Zeitablauf noch ein neuer Bericht allein
  // sind ein Erfolg. Verbindungssteuerung und Euler bleiben unabhängig.
  if (service === "room_ws" && market !== "ALL") {
    const success = own.find((r) => r.market === market && r.state === "ok");
    const at = success?.lastSuccessAt;
    const report = success?.reportedAt;
    if (at != null && report != null && at <= now && report <= now) {
      own = own.filter((r) => {
        if (r.market !== "ALL" || r.state !== "blocked") return true;
        const blockedAt = Math.max(r.lastErrorAt ?? -Infinity, r.reportedAt ?? -Infinity);
        return !(Number.isFinite(blockedAt) && at > blockedAt && report > blockedAt);
      });
    }
  }
  if (own.some((r) => r.state === "blocked")) return "blocked";
  const base = healthBase(own, now, staleMs);
  // Scout-Feed ausserhalb des Fensters (oder in der Anlaufzeit): planmaessig
  // still, kein Ausfall. Codex-Gate P1 (20.12.): Fehler zuerst auswerten. Die Uhr
  // darf einen ungeloesten echten Ausfall nie als Pause verdecken; bis zu einem
  // bestaetigten Erfolg bleibt er "nicht erreichbar".
  if (base !== "ok" && service === "scout_feed" && feedPlannedQuiet(now) && !hasOpenRealError(own)) {
    return "outside_window";
  }
  return base;
}

/** Kennungen, mit denen der Dienst eine planmaessige Pause meldet (kein Fehler). */
export const QUIET_KINDS: ReadonlySet<string> = new Set(["outside_window", "window_starting"]);

// Ungeloester echter Fehler: Zustand error, oder ein noch aktiver Fehler
// (nicht durch spaeteren fehlerfreien Bericht aufgehoben), dessen Kennung keine
// Pausenmeldung ist. Fehler ohne Kennung zaehlen als echt.
function hasOpenRealError(own: HealthRow[]): boolean {
  return own.some(
    (r) =>
      r.state === "error" ||
      (activeErrorAt(r) !== -Infinity && !(r.lastErrorKind !== null && QUIET_KINDS.has(r.lastErrorKind))),
  );
}

export const EULER_FUTURE_TOLERANCE_MS = 60_000;

/** Im Scouting belegt nur der Euler-Dienst die Erfassung des jeweiligen Markts.
 * room_ws bleibt als Speicherformat für Messwerte erhalten, ist aber keine Statusquelle.
 */
export function captureState(rows: HealthRow[], market: string, now: number): SourceState {
  // Globale Fehler und Sperren betreffen beide Märkte. Ein globaler Erfolg
  // oder die Teilabdeckung eines anderen Markts sagt dagegen nichts über diesen Markt.
  const own = rows.filter((r) => r.service === "room_euler" && (
    r.market === market || (r.market === "ALL" && (r.state === "blocked" || r.state === "error"))
  ));
  if (own.some((r) => r.state === "blocked")) return "blocked";
  // Auch bei Zeitgleichheit mit einem Erfolg kann der Import ausgefallen sein.
  if (own.some((r) => r.state !== "ok")) return "unreachable";
  if (own.some((r) => [r.reportedAt, r.lastSuccessAt, r.lastErrorAt]
    .some((x) => x != null && x > now + EULER_FUTURE_TOLERANCE_MS))) return "unreachable";
  return sourceState(own, "room_euler", market, now);
}

/** Nur Zeitpunkte und feste Kategorien an die Anzeige geben. Ein globaler
 * Erfolg ersetzt keinen Marktnachweis. Alte Fehler belegen keinen aktiven Halt. */
export function eulerOverview(rows: HealthRow[], now: number) {
  const valid = (t: number | null | undefined) =>
    typeof t === "number" && Number.isSafeInteger(t) && t > 0 && t <= now ? t : null;
  const global = rows.some(r => r.service === "room_euler" && r.market === "ALL" &&
    (r.state === "blocked" || r.state === "error"));
  const markets = (["DE", "FR"] as const).map(market => {
    const own = rows.filter(r => r.service === "room_euler" && r.market === market);
    const row = own.length === 1 ? own[0] : undefined;
    const state = captureState(rows, market, now);
    const success = valid(row?.lastSuccessAt);
    const error = valid(row?.lastErrorAt);
    const report = valid(row?.reportedAt);
    const recovered = state === "ok" && error !== null && success !== null &&
      report !== null && success > error && report > error && now - error <= 3600_000;
    const kind = row?.lastErrorKind;
    const roomOnly = kind === "kein_raumbeleg" || kind === "raum_gewechselt";
    const halted = state === "blocked" && row?.state === "blocked";
    const local = !global && (halted || (state === "unreachable" && row?.state === "degraded")) &&
      error !== null && report !== null && report === error && (success === null || success <= error);
    // Ein Halt belegt keine Kontosperre. Der zweite Markt kann ungeprüft geblieben sein.
    const issue = halted ? "halt" : kind === "euler_ungeprueft" ? "unconfirmed" : roomOnly ? "room" : "other";
    return {
      market, state, success,
      issueAt: recovered || local ? error : null,
      issue: recovered || local ? issue : null,
      recovered,
    };
  });
  return { asOf: now, global, markets };
}

function healthBase(own: HealthRow[], now: number, staleMs: number): SourceState {
  const success = Math.max(...own.map((r) => r.lastSuccessAt ?? -Infinity));
  const error = Math.max(...own.map(activeErrorAt));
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
    case "outside_window":
      return SCOUT_DAUERBETRIEB
        ? "Quelle nicht erreichbar. Das heißt nicht, dass niemand LIVE ist."
        : "Außerhalb des Scout-Fensters. Kein Ausfall, der Feed läuft im nächsten Fenster wieder. Das heißt nicht, dass niemand LIVE ist.";
    case "ok":
      return tab === "team"
        ? "Niemand aus dem eigenen Team LIVE laut Backstage (aktueller Stand)."
        : "Niemand aus der Masterliste frisch geprüft LIVE erfasst.";
    default:
      // unbekannter Zustand: nie "niemand LIVE"
      return "Quelle nicht erreichbar. Das heißt nicht, dass niemand LIVE ist.";
  }
}

export function sourceLabel(state: SourceState, now?: number): string {
  // Dauerbetrieb: ein (alter) Ruhe-Zustand wird nie als Pause beschriftet
  if (state === "outside_window" && SCOUT_DAUERBETRIEB) return "Quelle nicht erreichbar";
  if (state === "outside_window") return typeof now === "number" ? feedWindowText(now) : "Außerhalb Scout-Fenster";
  return {
    not_connected: "Noch nicht verbunden",
    blocked: "Quelle gesperrt",
    unreachable: "Quelle nicht erreichbar",
    stale: "Datenstand veraltet",
    ok: "Quelle aktiv",
  }[state];
}
