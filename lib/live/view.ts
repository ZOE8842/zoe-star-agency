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

/**
 * ENTWURF Euler (Codex EULER-WERT-0901 Punkt 4): Zustand der Supporter-Erfassung je Markt.
 * Meldet der Euler-Adapter eigene Zeilen (service "room_euler"), bestimmt DIESE die Anzeige: so ueberlagert
 * eine alte Sperre des alten Lesers (room_ws, auch ALL) keinen neuen Euler-Stand. Eigene Euler-Sperren,
 * Fehler und veraltete Meldungen bleiben sichtbar (sourceState: blocked vor allem anderen, dann Alter).
 * Ohne Euler-Zeile gilt unveraendert room_ws (heutiges Verhalten).
 */
export const EULER_ABANDON_MS = 60 * 60_000; // Euler meldet so lange nichts mehr -> gilt als abgeschaltet (Rueckweg)
export const WS_BLOCK_FRESH_MS = 30 * 60_000; // frische Sperre des alten Lesers bleibt immer sichtbar
// Pruefer A P3 (Folge-Update): Euler-Zeit mehr als so weit in der Zukunft = Uhr des Adapters geht vor -> nie "ok"
export const EULER_FUTURE_TOLERANCE_MS = 60_000;

export function captureState(rows: HealthRow[], market: string, now: number): SourceState {
  const ws = sourceState(rows, "room_ws", market, now);
  // Pruefer-B P3: eine ALL-Zeile darf nur sperren, nie "ok" fuer alle Maerkte behaupten
  // Pruefer-B P3 / Codex-P2 (759afdf): eine ALL-Zeile zaehlt NUR als Sperre, nie als ok oder degraded-Erfolg
  // Folgecommit 5bb924f (Pruefer B P2): gibt es eine eigene Markt-Zeile, zaehlt auch eine ALL-Zeile mit error
  // (globaler Ausfall) mit und verhindert Markt-ok. ALL degraded (Teilabdeckung anderer Maerkte) bleibt wie bisher
  // ohne Wirkung; ohne Markt-Zeile zaehlt ALL weiterhin nur als Sperre (sonst wie room_ws).
  const mkt = rows.filter((r) => r.service === "room_euler" && r.market === market);
  const allRows = rows.filter((r) => r.service === "room_euler" && r.market === "ALL"
    && (r.state === "blocked" || (mkt.length > 0 && r.state === "error")));
  const own = [...mkt, ...allRows];
  const lastReport = Math.max(...own.map((r) => r.reportedAt ?? r.lastSuccessAt ?? r.lastErrorAt ?? -Infinity));
  const eulerBlocked = own.some((r) => r.state === "blocked");
  // Pruefer-2 P2 (Rueckweg): Euler-Zeilen werden nie geloescht; meldet Euler 60 Min. nichts, gilt wieder room_ws
  // Codex-P2 (d65b94d): eine Euler-Sperre (auch ALL) verschwindet NICHT durch Alter; nur ohne Sperre gilt der
  // 60-Minuten-Rueckweg. Aufheben: Mensch setzt den Halt zurueck, Euler meldet dann lokale_startsperre/lokal.
  // Folgecommit 5bb924f (Pruefer A/B P3): eine Sperre ohne Zeitstempel bleibt Sperre (kein Rueckweg).
  // Aura 26.12. (nur Euler): ohne jede Euler-Meldung ist ein nur veralteter room_ws-Stand kein Datenstand der
  // neuen Quelle. Statt "Datenstand veraltet" heißt das: Raumdaten über Euler, noch nicht verbunden.
  // Sperren, Fehler und ein aktiver room_ws-Stand bleiben unverändert sichtbar.
  if (!own.length) return ws === "stale" ? "not_connected" : ws;
  // Oberchat 24.12. (Uhr-Fix a): dieser Rueckweg steht VOR der Zukunftspruefung (bewusst aus = room_ws,
  // auch bei vorgehender Uhr). Bedingungen unveraendert.
  // Pruefer-B P2 (Rueckweg): meldet Euler zuletzt die eigene lokale Sperre, ist Euler bewusst aus -> room_ws
  // Pruefer-B P2/P3: nur eine echte lokale Sperre (degraded + fester Grund) ist der Rueckweg, und nur wenn keine
  // Euler-Zeile (auch ALL) blocked ist. Gleichstand der Zeiten -> keine Rueckweg-Annahme (fail-closed).
  const t = (r: HealthRow) => r.reportedAt ?? r.lastSuccessAt ?? r.lastErrorAt ?? -Infinity;
  const newestAt = Math.max(...own.map(t));
  const newest = own.filter((r) => t(r) === newestAt);
  if (!own.some((r) => r.state === "blocked")
      && newest.every((r) => r.state === "degraded" && r.lastErrorKind === "lokale_startsperre")) return ws;
  // Pruefer A P3 (Folge-Update): geht die Adapter-Uhr vor, waere "ok" bis zur Zukunftszeit sichtbar und
  // live_ingest (0068) ueberschreibt spaetere echte Fehler erst danach. Fail-closed: nicht erreichbar;
  // eine Sperre (Euler oder frische/alte room_ws-Sperre) bleibt Sperre.
  const future = own.some((r) => [r.reportedAt, r.lastSuccessAt, r.lastErrorAt]
    .some((x) => x != null && x > now + EULER_FUTURE_TOLERANCE_MS));
  if (future && !eulerBlocked) return ws === "blocked" ? "blocked" : "unreachable";
  if (!eulerBlocked && (!Number.isFinite(lastReport) || now - lastReport > EULER_ABANDON_MS)) return ws;
  const euler = sourceState(rows.filter((r) => r.service !== "room_euler" || own.includes(r)), "room_euler", market, now);
  if (ws === "blocked") {
    // Pruefer-2 P2: eine FRISCHE Sperre des alten Lesers bleibt sichtbar. Massgeblich ist der Zeitpunkt der Sperre
    // (last_error_at), nicht reported_at: der Raster meldet die alte Sperre von 04:56 bei jedem Lauf erneut.
    const blockAt = Math.max(...rows
      .filter((r) => r.service === "room_ws" && r.state === "blocked" && (r.market === market || r.market === "ALL"))
      .map((r) => r.lastErrorAt ?? r.reportedAt ?? -Infinity));
    // Codex-P2 (7b31b43): letzter Euler-Erfolg zaehlt unabhaengig vom aktuellen Zustand
    // Folgecommit 5bb924f (Pruefer B P3): ein Erfolg in der Zukunft (Uhr des Adapters) zaehlt nicht
    // Folgecommit 17630bc (Codex P2): nur marktbezogene Erfolge heben eine Sperre auf, nie ein Erfolg aus ALL
    const eulerOk = Math.max(...mkt.map((r) => (r.lastSuccessAt != null && r.lastSuccessAt <= now ? r.lastSuccessAt : -Infinity)));
    if (!Number.isFinite(blockAt) || now - blockAt <= WS_BLOCK_FRESH_MS || blockAt >= eulerOk) return "blocked";
  }
  // EULER-ABDECKUNG-1000: live_ingest behaelt bei gleicher Zeit den alten Erfolg (last_success_at = last_error_at),
  // dann sieht healthBase "ok". Teilabdeckung/kein Import ist trotzdem kein Erfolg: jede eigene Zeile, die nicht
  // "ok" meldet (Markt; ALL zaehlt hier nur als Sperre und ist oben schon blocked), verhindert Markt-ok.
  // Pruefer-B P3 (b8de801): auch eine aeltere Nicht-ok-Zeile ist "nicht erreichbar", nicht nur "veraltet"
  if ((euler === "ok" || euler === "stale") && own.some((r) => r.state !== "ok")) return "unreachable";
  return euler;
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
