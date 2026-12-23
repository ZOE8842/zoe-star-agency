// ZOE Scout 1.1 · LOKALER Snapshot-Builder fuer den lesenden Echtdaten-Test.
//
// NICHT Teil der Web-App (liegt ausserhalb von app/, wird von keiner Seite importiert).
// Liest nur feste lokale Pfade, schreibt nichts in Drive, keine Datenbank, kein Netz,
// keine TikTok-Anfragen. Ergebnis: ein normalisierter Snapshot je Markt im Vertrag
// lib/scout/scout.d.mts.
//
// Quellen (nur lesen):
//   Feed-Mitschrift  G:\...\04_Assets\feed_live_seen\feed_live_seen_YYYY-MM-DD.jsonl
//                    Felder: seen_at (Ortszeit Berlin OHNE Zone), username, room_id,
//                    sec_uid, zuschauer, channel. KEIN Marktfeld. channel wird bewusst
//                    nicht als Markt gedeutet (Kanal und Markt getrennt).
//   Masterliste      Export aus Master Scout.xlsx (tools/scout-master-export.py, read_only)
//                    Spalten Username, Sprache, Scoring_Active, Outreach_Status.
//                    KEINE sec_uid-Spalte.
//   Eigene Creator   DE creators_latest.json (creators_normalized[].username)
//                       + overview_latest.json (live_now, scraped_at)
//                    FR Agentur France\...\overview_latest.json (live_now, scraped_at)
//
// EINSCHRAENKUNGEN (bewusst, im Bericht genannt):
//   * Abgleich Feed ↔ Masterliste ueber das Handle zum Sichtungszeitpunkt
//     (Feed-username == Master-Username, normalisiert). Die sec_uid kommt aus dem Feed.
//     Ein Handle-Wechsel zwischen Masterliste und Sichtung faellt dadurch durch
//     (kein Treffer) oder koennte im Extremfall einen fremden Account treffen, wenn ein
//     altes Handle neu vergeben wurde. Uneindeutige Faelle (ein Handle mit mehreren
//     sec_uid oder eine sec_uid mit mehreren Handles) werden ausgelassen.
//   * Markt nur aus Sprache: de → DE, fr → FR. Alles andere → kein Markt, nicht im
//     Raster, gezaehlt als "ohne Marktzuordnung".
//   * Eigene Creator haben keine sec_uid in den Backstage-Dateien. Taucht ihr Handle im
//     Feed auf, wird die Feed-sec_uid uebernommen und der Creator ist aus dem Scouting
//     ausgeschlossen (Vorrang in BEIDEN Maerkten). Sonst nicht stabile Anzeige-ID
//     "bs:<Markt>:<handle>" (wie UI 1.0).
//   * Einladbarkeit (Regel Nesip 19.12.): Pruefung JE CREATOR (scope 'creator', source
//     'master') aus (1) Backstage_Status der Masterliste (Export-Spalte 5) und (2) der
//     Statusdatei 99_Task-Queue\backstage_state.json ({username: {status, einladungsart,
//     checked_at}}, checked_at = Pruefdatum, Ortszeit Berlin ohne Zone). Zuerst der Status,
//     erst dann die Einladungsart (Parser-Fehler: Ablehnung mit gesetzter Art ist nie frei).
//     frei nur bei "berechtigt" + gueltigem Datum + Masterliste True; abgelehnt + Datum ohne
//     Master-True = nicht frei; abgelehnt + Master-True = nicht frei, wenn die Ablehnung
//     juenger ist als First_Seen (Import, Export-Spalte 7), sonst bzw. ohne First_Seen
//     Widerspruch = offen; sonst offen. Freigabe aelter als 14 Tage = eigene Stufe
//     free_old (scout.mjs, defaults.freeMs), kein Scout-Treffer. Zeitstempel <= 0 = ungueltig.
//     Ohne gueltiges Datum entsteht KEINE Pruefung (Anzeige "ohne Prüfung"). Zuordnung
//     Handle → sec_uid nur ueber die eindeutige Feed-Identitaet (wie die Profile).
//     Referenz: C:\Projects\_zoe_bsmaster12\raster_einladbarkeit.py (klasse, main).
//   * Talentsuche (Quelle 2): liefert vorerst KEINEN Freistatus, weil die Codes von
//     InviteCheck und InvitationType nicht belegt sind (Platzhalter talentsucheChecks).
//   * Der Pruefdienst (raumbezogen, live_eligibility_checks) ist nur Ergaenzung; lokal leer.
//   * Kopien statt Originale (nur lesen): Umgebungsvariablen SCOUT_MASTER_EXPORT und
//     SCOUT_BACKSTAGE_STATE (pathsFromEnv). Standard bleiben die Originalpfade.
//   * Entscheidungen: fuer den lesenden Test leer (kein DB-Zugriff). Im echten Binding
//     kommen sie aus live_decisions (lib/scout/project-bindings.ts).
//   * Feed-Gesundheit (Entscheidung Nesip 19.12., bis scout_fetch einen Herzschlag schreibt):
//     abgeleitet aus dem Scout-Log 05_Archiv\scout-logs\scout_YYYY-MM-DD.log (nur lesen;
//     Zeilen "scout_fetch.py --calls", "[feed-live] n Raeume mitgeschrieben",
//     "[SKIP] Scout inaktiv", "Exit:") und der Aenderungszeit der Feed-Tagesdatei.
//     Ergebnis feed.state: ok | outside_window (kein Ausfall) | paused | failure | unknown.
//     at = Schreibzeit der Sichtungen des letzten erfolgreichen Laufs.
//   * Kaputte Zeile (Entscheidung Nesip 19.12.): wird uebersprungen und gezaehlt
//     (feed.skipped, Anzeige "n Zeilen übersprungen"), sperrt den Stand NICHT mehr.
//     Eine unvollstaendige LETZTE Zeile (Datei wird gerade geschrieben) wird nur
//     ignoriert und beim naechsten Lesen neu versucht; sie zaehlt nicht als uebersprungen.

import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createScout, defaults as SCOUT_DEFAULTS } from "../lib/scout/scout.mjs";

export const PATHS = Object.freeze({
  feedDir: "G:\\Meine Ablage\\TikTok Agency\\04_Assets\\feed_live_seen",
  creatorsDE: "G:\\Meine Ablage\\TikTok Agency\\04_Assets\\creators_latest.json",
  overviewDE: "G:\\Meine Ablage\\TikTok Agency\\04_Assets\\overview_latest.json",
  overviewFR: "G:\\Meine Ablage\\Agentur France\\04_Assets\\backstage_push\\overview_latest.json",
  masterExport: "C:\\Projects\\_zoe_scout_local\\master_min.json",
  backstageState: "G:\\Meine Ablage\\99_Task-Queue\\backstage_state.json",
  scoutLogDir: "G:\\Meine Ablage\\TikTok Agency\\05_Archiv\\scout-logs",
});

// Feed-Fenster laut Scout (Ortszeit Berlin, Stunden). Hotfix 7.1.10 (Entscheidung Nesip
// 23.12.2026): 24 Std. Betrieb ohne Nachtpause, gleich lib/live/view.ts SCOUT_WINDOWS.
export const WINDOWS = Object.freeze([[0, 24]]);
export const LIVE_MS = 360_000; // gleich lib/scout/config.ts (Entscheidung Nesip 19.12.)
export const FEED_MS = 360_000; // gleich defaults.feedMs in lib/scout/scout.mjs
export const SCOPE_LABEL = "im Feed gesichtet (heute/gestern)";
export const TEAM_MS = 75 * 60_000; // gleich lib/live/view.ts TEAM_STALE_MS

const HANDLE = /^[\w.]{1,64}$/;
const MARKET_BY_LANG = Object.freeze({ de: "DE", fr: "FR" });

export class FeedError extends Error {
  constructor(reason, line) {
    // Meldung ohne Rohdaten: nur Grund, Feldname und Zeilennummer
    super(`Feed-Mitschrift: ${reason}${line ? ` (Zeile ${line})` : ""}`);
    this.reason = reason;
    this.line = line;
  }
}

// ── Zeit ────────────────────────────────────────────────────────────────────

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?$/;
const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const berlinFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
function berlinWall(ms) {
  const p = Object.fromEntries(berlinFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

// Ortszeit Berlin ohne Zone → UTC-Millisekunden. Sommer-/Winterzeit ueber Intl.
// Nicht existierende Uhrzeit (Umstellung im Maerz) → Fehler. Doppelte Uhrzeit
// (Umstellung im Oktober) → frueherer Zeitpunkt (Sommerzeit), ambiguous = true.
export function berlinToUtcMs(s) {
  if (typeof s !== "string") throw new FeedError("Zeit fehlt");
  if (ZONED.test(s)) {
    // Kalender pruefen: Date.parse macht aus "2026-02-30T12:00:00Z" den 2. Maerz (Codex-Befund 19.12.)
    const [Y, M, D, h, mi, se] = s.slice(0, 19).split(/[-T:]/).map(Number);
    if (new Date(Date.UTC(Y, M - 1, D, h, mi, se)).toISOString().slice(0, 19) !== s.slice(0, 19)) throw new FeedError("Datum ungültig");
    const t = Date.parse(s);
    if (!Number.isSafeInteger(t)) throw new FeedError("Zeit ungültig");
    return { ms: t, ambiguous: false };
  }
  const m = LOCAL.exec(s);
  if (!m) throw new FeedError("Zeitformat unbekannt");
  const [, Y, M, D, h, mi, se, frac] = m;
  const want = `${Y}-${M}-${D}T${h}:${mi}:${se}`;
  const naive = Date.UTC(+Y, +M - 1, +D, +h, +mi, +se);
  if (!Number.isFinite(naive) || new Date(naive).toISOString().slice(0, 19) !== want) {
    throw new FeedError("Datum ungültig");
  }
  const extra = frac ? Math.floor(Number(frac.padEnd(6, "0")) / 1000) : 0;
  // Kandidaten: MESZ (+2 h) zuerst, dann MEZ (+1 h)
  const hits = [120, 60].map((o) => naive - o * 60_000).filter((t) => berlinWall(t) === want);
  if (!hits.length) throw new FeedError("Uhrzeit existiert in Berlin nicht");
  return { ms: hits[0] + extra, ambiguous: hits.length > 1 };
}

export function berlinDate(ms) {
  return berlinWall(ms).slice(0, 10);
}

// Feed-Fenster, in dem `now` liegt (oder null ausserhalb)
// Fenstergrenze als Zeitpunkt. Faellt die volle Stunde in die Luecke der Sommerzeit-
// Umstellung (02:00 im Maerz), gilt die naechste gueltige Stunde (Codex-Befund 19.12.).
function boundary(day, hour) {
  for (let h = hour; h <= hour + 1; h++) {
    try {
      return berlinToUtcMs(`${day}T${String(h).padStart(2, "0")}:00:00`).ms;
    } catch (e) {
      if (!(e instanceof FeedError) || h === hour + 1) throw e;
    }
  }
}

export function currentWindow(now) {
  const day = berlinDate(now);
  const [Y, M, D] = day.split("-").map(Number);
  const next = new Date(Date.UTC(Y, M - 1, D + 1)).toISOString().slice(0, 10);
  for (const [a, b] of WINDOWS) {
    const from = boundary(day, a);
    const to = b === 24 ? boundary(next, 0) : boundary(day, b);
    if (now >= from && now < to) return { from, to, label: `${a}-${b === 24 ? "00" : b}` };
  }
  return null;
}

// ── Normalisierung ──────────────────────────────────────────────────────────

export function normHandle(raw) {
  if (typeof raw !== "string") return null;
  const h = raw.replace(/\s+/g, "").toLowerCase().replace(/^@+/, "");
  return HANDLE.test(h) ? h : null;
}

const isKey = (s) => typeof s === "string" && s.length > 0 && s.length <= 256 && !/\s/.test(s);

// Diamanten aus Backstage-Text: "1234" oder "1,234" (Tausender). Gerundete Angaben
// ("1,2K") bleiben unbekannt, damit nichts erfunden wird.
export function liveDiamonds(v) {
  if (typeof v === "number") return Number.isSafeInteger(v) && v >= 0 ? v : undefined;
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{1,3}(,\d{3})+$/.test(s)) return Number(s.replace(/,/g, ""));
  return undefined;
}

// ── Feed-Mitschrift ─────────────────────────────────────────────────────────

// Eine Zeile pruefen; wirft FeedError mit Grund (ohne Rohdaten)
function parseFeedLine(line, n) {
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    throw new FeedError("Zeile kein gültiges JSON", n);
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) throw new FeedError("Zeile kein Objekt", n);
  if (!isKey(o.sec_uid)) throw new FeedError("Feld sec_uid fehlt oder ungültig", n);
  if (typeof o.room_id !== "string" || !/^\d{1,32}$/.test(o.room_id)) throw new FeedError("Feld room_id fehlt oder ungültig", n);
  const handle = normHandle(o.username);
  if (!handle) throw new FeedError("Feld username fehlt oder ungültig", n);
  let t;
  try {
    // seen_at_utc (ab Herzschlag-Patch, mit Z) hat Vorrang vor seen_at (Ortszeit ohne Zone)
    t = typeof o.seen_at_utc === "string" && ZONED.test(o.seen_at_utc) ? berlinToUtcMs(o.seen_at_utc) : berlinToUtcMs(o.seen_at);
  } catch {
    throw new FeedError("Feld seen_at fehlt oder ungültig", n);
  }
  const eyes = Number.isSafeInteger(o.zuschauer) && o.zuschauer >= 0 ? o.zuschauer : undefined;
  return { row: { sec_uid: o.sec_uid, room_id: o.room_id, handle, at: t.ms, eyes }, ambiguous: t.ambiguous };
}

// Kaputte Zeilen werden uebersprungen und gezaehlt (skipped, reasons nach Grund).
// Unvollstaendige letzte Zeile (kein Zeilenende) = Schreibvorgang laeuft: ignorieren,
// tailPending = true, beim naechsten Lesen erneut versuchen. Zaehlt NICHT als uebersprungen.
export function parseFeedText(text) {
  if (typeof text !== "string") throw new FeedError("keine Textdatei");
  const lines = text.replace(/^\uFEFF/, "").split("\n");
  const last = lines.pop(); // nach dem letzten Zeilenende: leer oder unvollstaendige Zeile
  const tailPending = typeof last === "string" && last.trim() !== "";
  const rows = [];
  const reasons = {};
  let ambiguous = 0;
  let skipped = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, "");
    if (!line.trim()) continue;
    try {
      const out = parseFeedLine(line, i + 1);
      rows.push(out.row);
      if (out.ambiguous) ambiguous++;
    } catch (e) {
      if (!(e instanceof FeedError)) throw e;
      skipped++;
      reasons[e.reason] = (reasons[e.reason] ?? 0) + 1;
    }
  }
  return { rows, ambiguous, skipped, reasons, tailPending };
}

export function feedFiles(now, dir = PATHS.feedDir) {
  // heute und gestern (Fenster 18-00 und 02-03 liegen an der Tagesgrenze)
  const today = berlinDate(now);
  const yesterday = berlinDate(now - 86_400_000);
  return [yesterday, today]
    .map((d) => `${dir}\\feed_live_seen_${d}.jsonl`)
    .filter((p, i, all) => all.indexOf(p) === i);
}

// ── Masterliste und eigene Creator ──────────────────────────────────────────

function importTime(v) {
  if (typeof v !== "string" || !v.trim()) return null;
  try {
    const ms = berlinToUtcMs(v.trim()).ms;
    return Number.isSafeInteger(ms) && ms > 0 ? ms : null;
  } catch {
    return null;
  }
}

export function indexMaster(exp) {
  if (!exp || !Array.isArray(exp.rows)) throw new Error("Masterliste: Export ungültig");
  const map = new Map();
  const dup = new Set();
  let invalid = 0;
  for (const r of exp.rows) {
    const h = normHandle(r?.[0]);
    if (!h) {
      invalid++;
      continue;
    }
    if (map.has(h)) dup.add(h);
    map.set(h, {
      lang: typeof r[1] === "string" ? r[1].trim().toLowerCase() : "",
      scoring: r[2] === true,
      outreach: typeof r[3] === "string" ? r[3].trim() : "",
      // Spalten 5/6 erst ab Export mit Backstage_Status/Creator_Type; fehlt = nicht True
      backstage: r[4] === true,
      creatorType: typeof r[5] === "string" ? r[5].trim() : "",
      // Spalte 7 First_Seen = Import in die Masterliste (Ortszeit Berlin); fehlt/ungueltig = null
      firstSeen: importTime(r[6]),
    });
  }
  for (const h of dup) map.delete(h); // doppeltes Handle = unklare Identitaet
  return { map, dup: dup.size, invalid, rows: exp.rows.length };
}

export function parseCreators(json) {
  const list = Array.isArray(json?.creators_normalized) ? json.creators_normalized : null;
  if (!list) throw new Error("creators_latest: creators_normalized fehlt");
  const out = new Set();
  for (const c of list) {
    const h = normHandle(c?.username);
    if (h) out.add(h);
  }
  return out;
}

export function parseOverview(json) {
  let at = null;
  try {
    at = berlinToUtcMs(json?.scraped_at).ms;
  } catch {
    at = null;
  }
  const live = [];
  const ok = Array.isArray(json?.live_now);
  for (const e of ok ? json.live_now : []) {
    const h = normHandle(e?.username ?? e?.handle);
    if (h) live.push({ handle: h, diamonds: liveDiamonds(e?.diamonds) });
  }
  const liveCount = Number.isSafeInteger(json?.live_count) ? json.live_count : null;
  return { at: ok ? at : null, live, liveCount, listComplete: liveCount === null ? null : liveCount === live.length };
}

// ── Einladbarkeit je Creator (Masterliste + Statusdatei) ────────────────────

// Ablehnung und Verfuegbar wie raster_einladbarkeit.py. Zeichensalat-Varianten
// ("Verf\uFFFDgbar", "Region nicht unterst\uFFFDtzt", "Regul\uFFFDr", "RegulÃ¤r") sind abgedeckt.
const REFUSED = /region|unzul|ineligible|blocked|creator network|nicht unterst/i;
// Nur bekannte Schreibweisen von "Verf\u00FCgbar" (ganzer Text), nicht jedes Wort mit "Verf..."
// (Codex-Befund 19.12.: "Verfahren l\u00e4uft" waere sonst verfuegbar)
const AVAILABLE = /^(verf(\u00FC|\uFFFD|\u00C3\u00BC|ue|u)gbar|available)$/i;
const INVITE_TYPES = new Set(["regular", "regul\u00e4r", "regulaer", "regul\uFFFDr", "regul\u00e3\u00a4r", "premium", "elite"]);

// Klasse einer Statuszeile. ZUERST der Status, erst dann die Einladungsart
// (Parser-Fehler: "Region nicht unterstützt" mit Einladungsart "Elite" ist abgelehnt).
export function inviteClass(status, art) {
  const s = typeof status === "string" ? status.trim() : "";
  if (REFUSED.test(s)) return "abgelehnt";
  const a = typeof art === "string" ? art.trim().toLowerCase() : "";
  if (AVAILABLE.test(s) && INVITE_TYPES.has(a)) return "berechtigt";
  return "unklar";
}

// Gleicher Zeitstempelvertrag wie im Paket (scout.mjs validTime): ganze Millisekunden > 0.
// Sonst (z. B. 1970-01-01T00:00:00Z = 0) keine Pruefung, damit die Abfrage nie abbricht
// (Codex-Gate P1 19.12.).
export const validCheckTime = (n) => Number.isSafeInteger(n) && n > 0;

// Pruefdatum aus der Statusdatei → ms oder null
function checkTime(v) {
  try {
    const ms = berlinToUtcMs(typeof v === "string" ? v.trim() : v).ms;
    return validCheckTime(ms) ? ms : null;
  } catch {
    return null;
  }
}

// Statusdatei → Map(handle → {cls, at}). Doppelte Handles (nach Normalisierung): die
// neueste gueltige Pruefung gewinnt mit ihrem Datum; ein datierter Eintrag schlaegt einen
// undatierten. Nur bei gleichem Zeitpunkt und anderem Ergebnis gilt "unklar" (mit diesem
// Zeitpunkt). (Codex-Gate P2 19.12.)
export function parseBackstageState(json) {
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("Statusdatei ungültig");
  const map = new Map();
  const dup = new Set();
  let invalid = 0;
  let undated = 0;
  for (const [raw, v] of Object.entries(json)) {
    const h = normHandle(raw);
    if (!h || !v || typeof v !== "object" || Array.isArray(v)) {
      invalid++;
      continue;
    }
    const at = checkTime(v.checked_at);
    if (at === null) undated++;
    const entry = { cls: inviteClass(v.status, v.einladungsart), at };
    const prev = map.get(h);
    if (!prev) {
      map.set(h, entry);
      continue;
    }
    dup.add(h);
    if (prev.at === entry.at) {
      if (prev.cls !== entry.cls) map.set(h, { cls: "unklar", at: entry.at });
    } else if (prev.at === null || (entry.at !== null && entry.at > prev.at)) {
      map.set(h, entry);
    }
  }
  return { map, rows: Object.keys(json).length, invalid, undated, dup: dup.size };
}

// Regel Nesip 19.12. (Fallunterscheidung wie raster_einladbarkeit.py main), ergaenzt um die
// Entscheidung 19.12.: eine datierte Ablehnung bei Masterliste True ist "nicht frei", wenn sie
// JUENGER ist als der Import in die Masterliste (First_Seen). Aelter als der Import oder ohne
// First_Seen = Widerspruch = offen. (Die Statusdatei fuehrt je Handle nur den letzten Status,
// eine fruehere positive Pruefung ist dort nicht erhalten; Bezug ist deshalb der Import.)
// Das Alter einer Freigabe (14 Tage) bewertet scout.mjs (freeMs), hier nur das Datum.
// liefert { free: true|false|null, at: ms|null, reason }
export function creatorInvite(entry, masterTrue, firstSeen = null) {
  if (!entry) return { free: null, at: null, reason: "keine Pruefung" };
  const { cls, at } = entry;
  if (cls === "berechtigt" && at !== null && masterTrue) return { free: true, at, reason: "frei" };
  if (cls === "abgelehnt" && masterTrue && at !== null && firstSeen !== null && at > firstSeen) return { free: false, at, reason: "abgelehnt nach Import" };
  if (cls === "abgelehnt" && masterTrue) return { free: null, at, reason: firstSeen === null ? "Widerspruch ohne Importdatum" : "Widerspruch Masterliste/Pruefung" };
  // Gewollt (Entscheidung 19.12., wie Referenzskript): ohne positive Masterzeile (Backstage_Status
  // nicht True) ist eine datierte Ablehnung "nicht frei"; die First_Seen-Regel gilt nur bei Master True.
  if (cls === "abgelehnt" && at !== null) return { free: false, at, reason: "abgelehnt" };
  if (at === null) return { free: null, at: null, reason: "ohne Pruefdatum" };
  if (cls === "unklar") return { free: null, at, reason: "Status unklar" };
  return { free: null, at, reason: "berechtigt ohne Masterliste" };
}

// Platzhalter Quelle 2 (Backstage-Talentsuche): KEIN Freistatus, solange die Codes von
// InviteCheck und InvitationType nicht belegt sind. Liefert bewusst keine Pruefungen.
export function talentsucheChecks() {
  return [];
}

// Zaehlung ueber die ganze Masterliste je Markt (unabhaengig vom Feed), wie das Referenzskript
export function inviteSummary(master, state, now, freeMs = SCOUT_DEFAULTS.freeMs) {
  const out = {};
  for (const [h, row] of master.map) {
    const m = MARKET_BY_LANG[row.lang];
    if (!m) continue;
    const s = (out[m] ??= { gesamt: 0, frei: 0, freiAlt: 0, offen: 0, nichtFrei: 0, alterFreigabe: { "<=14 T": 0, "15-60 T": 0, ">60 T": 0 }, offenGruende: {} });
    s.gesamt++;
    const r = creatorInvite(state?.map.get(h), row.backstage, row.firstSeen);
    // Zukunftsdatum nimmt scout.mjs nicht an → hier ebenfalls offen
    const usable = r.at !== null && r.at <= now;
    if (r.free === true && usable) {
      // gleiche Grenze wie scout.mjs: hoechstens freeMs alt = frei, sonst "frei, Pruefung alt"
      if (now - r.at > freeMs) s.freiAlt++;
      else s.frei++;
      // Stufen in ganzen Millisekunden, damit "<=14 T" genau der Zahl "frei" entspricht
      const age = now - r.at;
      s.alterFreigabe[age <= 14 * 86_400_000 ? "<=14 T" : age <= 60 * 86_400_000 ? "15-60 T" : ">60 T"]++;
    } else if (r.free === false && usable) s.nichtFrei++;
    else {
      s.offen++;
      const why = r.at !== null && !usable ? "Pruefdatum in der Zukunft" : r.reason;
      s.offenGruende[why] = (s.offenGruende[why] ?? 0) + 1;
    }
  }
  return out;
}

// ── Snapshot ────────────────────────────────────────────────────────────────

// feedRows: Ergebnis von parseFeedText (alle gelesenen Dateien zusammen)
// master: indexMaster(...); own: { DE: {handles:Set, overview}, FR: {handles:Set, overview} }
// inviteState: parseBackstageState(...) oder null (dann keine Pruefungen je Creator)
export function buildSnapshots({ feedRows, master, own, feedHealth = null, feedSkipped = 0, inviteState = null }) {
  const markets = ["DE", "FR"];
  const handlesBySid = new Map();
  const sidsByHandle = new Map();
  const latestBySid = new Map();
  for (const r of feedRows) {
    (handlesBySid.get(r.sec_uid) ?? handlesBySid.set(r.sec_uid, new Set()).get(r.sec_uid)).add(r.handle);
    (sidsByHandle.get(r.handle) ?? sidsByHandle.set(r.handle, new Set()).get(r.handle)).add(r.sec_uid);
    const prev = latestBySid.get(r.sec_uid);
    if (!prev || prev[0].at < r.at) latestBySid.set(r.sec_uid, [r]);
    else if (prev[0].at === r.at) prev.push(r); // gleiche Zeit, ggf. anderer Raum → Konflikt in scout.mjs
  }

  const ownSets = Object.fromEntries(
    markets.map((m) => [m, new Set([...(own[m]?.handles ?? []), ...(own[m]?.overview?.live ?? []).map((e) => e.handle)])]),
  );
  const allOwn = new Set([...ownSets.DE, ...ownSets.FR]);

  const snap = Object.fromEntries(
    markets.map((m) => [
      m,
      { market: m, complete: true, feed: { ok: false, at: 0 }, team: { ok: false, at: 0 }, profiles: [], rooms: [], checks: [], decisions: [] },
    ]),
  );
  const stats = {
    feedRows: feedRows.length,
    secUids: latestBySid.size,
    identityUnclear: 0,
    notInMaster: 0,
    noMarket: 0,
    ownExcluded: 0,
    masterDupHandles: master.dup,
    masterInvalidHandles: master.invalid,
    markets: Object.fromEntries(markets.map((m) => [m, { master: 0, masterInactive: 0, checks: 0, own: 0, ownWithFeedId: 0, ownLiveBackstage: 0, backstageListComplete: null }])),
  };
  const ownFeedId = { DE: new Map(), FR: new Map() };

  for (const [sid, latest] of latestBySid) {
    const handles = handlesBySid.get(sid);
    const h = latest[0].handle;
    if (handles.size > 1 || sidsByHandle.get(h).size > 1) {
      stats.identityUnclear++;
      continue;
    }
    if (allOwn.has(h)) {
      // eigener Creator: sec_uid uebernehmen, nie ins Scouting (beide Maerkte)
      for (const m of markets) if (ownSets[m].has(h)) ownFeedId[m].set(h, sid);
      stats.ownExcluded++;
      continue;
    }
    const row = master.map.get(h);
    if (!row) {
      stats.notInMaster++;
      continue;
    }
    const market = MARKET_BY_LANG[row.lang];
    if (!market) {
      stats.noMarket++;
      continue;
    }
    // aktiv wie _discovery_lists.hard_filter: Scoring_Active und kein Outreach_Status
    const active = row.scoring === true && row.outreach === "";
    const s = stats.markets[market];
    s.master++;
    if (!active) s.masterInactive++;
    snap[market].profiles.push({ sec_uid: sid, market, handle: h, active, own: false });
    // Pruefung je Creator nur mit gueltigem Datum (ohne Datum: keine Pruefung = "ohne Prüfung")
    const inv = creatorInvite(inviteState?.map.get(h), row.backstage, row.firstSeen);
    // nur gueltige Zeitstempel (validTime wie in scout.mjs), sonst "ohne Prüfung" statt Abbruch
    if (validCheckTime(inv.at)) {
      snap[market].checks.push({ sec_uid: sid, market, at: inv.at, free: inv.free, scope: "creator", source: "master" });
      s.checks++;
    }
    for (const r of latest) {
      snap[market].rooms.push({ sec_uid: sid, market, source: "feed", live: true, at: r.at, room_id: r.room_id, ...(r.eyes !== undefined ? { eyes: r.eyes } : {}) });
    }
  }

  for (const m of markets) {
    const ov = own[m]?.overview ?? null;
    const liveBy = new Map((ov?.live ?? []).map((e) => [e.handle, e]));
    const s = stats.markets[m];
    s.backstageListComplete = ov?.listComplete ?? null;
    for (const h of ownSets[m]) {
      const fid = ownFeedId[m].get(h);
      const id = fid ?? `bs:${m}:${h}`; // bs: = NICHT stabil, nur Anzeige
      snap[m].profiles.push({ sec_uid: id, market: m, handle: h, active: true, own: true });
      s.own++;
      if (fid) s.ownWithFeedId++;
      const e = liveBy.get(h);
      if (e && ov?.at) {
        snap[m].rooms.push({ sec_uid: id, market: m, source: "backstage", live: true, at: ov.at, ...(e.diamonds !== undefined ? { diamonds: e.diamonds } : {}) });
        s.ownLiveBackstage++;
      }
    }
    snap[m].team = ov?.at ? { ok: true, at: ov.at } : { ok: false, at: 0 };
  }

  // Feed-Gesundheit (marktunabhaengig, ein Scout-Lauf fuer alle): aus dem Scout-Log abgeleitet
  // (deriveFeedHealth); ohne Log nur juengste Sichtung mit Zustand "unknown".
  const last = feedRows.reduce((a, r) => Math.max(a, r.at), 0);
  const fh = feedHealth ?? (last > 0 ? { ok: true, at: last, state: "unknown" } : { ok: false, at: 0, state: "unknown" });
  for (const m of markets) {
    snap[m].feed = { ok: fh.ok, at: fh.at, state: fh.state, skipped: feedSkipped };
    snap[m].scope = SCOPE_LABEL; // Profile nur aus gelesenen Feed-Dateien, keine ganze Masterliste
  }
  return { DE: snap.DE, FR: snap.FR, stats };
}

// ── Messung Feed-Takt ───────────────────────────────────────────────────────

const quant = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null);
const median = (sorted) => (sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null);

export function measureCadence(feedRows) {
  // Laeufe: Sichtungen mit weniger als 60 s Abstand gehoeren zu einem Lauf
  const times = [...new Set(feedRows.map((r) => r.at))].sort((a, b) => a - b);
  const runs = [];
  for (const t of times) if (!runs.length || t - runs[runs.length - 1].end > 60_000) runs.push({ start: t, end: t });
  else runs[runs.length - 1].end = t;
  const runGaps = runs.slice(1).map((r, i) => (r.start - runs[i].start) / 1000).sort((a, b) => a - b);
  const runOf = (t) => runs.findIndex((r) => t >= r.start && t <= r.end);
  const byRoom = new Map();
  for (const r of feedRows) (byRoom.get(r.room_id) ?? byRoom.set(r.room_id, new Set()).get(r.room_id)).add(runOf(r.at));
  const diffs = [];
  let single = 0;
  let nextRun = 0;
  let nextBase = 0;
  for (const set of byRoom.values()) {
    const idx = [...set].sort((a, b) => a - b);
    if (idx.length === 1) single++;
    for (let i = 1; i < idx.length; i++) diffs.push((runs[idx[i]].start - runs[idx[i - 1]].start) / 1000);
    for (const k of idx) if (k < runs.length - 1) {
      nextBase++;
      if (set.has(k + 1)) nextRun++;
    }
  }
  diffs.sort((a, b) => a - b);
  const cadence = median(runGaps);
  return {
    runs: runs.length,
    runGapMedianS: cadence,
    runGapMinS: runGaps[0] ?? null,
    runGapMaxS: runGaps[runGaps.length - 1] ?? null,
    runSpreadMaxS: runs.reduce((a, r) => Math.max(a, (r.end - r.start) / 1000), 0),
    rooms: byRoom.size,
    roomsSingle: single,
    pairs: diffs.length,
    followMedianS: median(diffs),
    followP90S: quant(diffs, 0.9),
    followMaxS: diffs[diffs.length - 1] ?? null,
    // Luecke = Folgesichtung erst nach mehr als 1,5 Feed-Takten (mindestens ein Lauf ohne den Raum)
    gaps: cadence ? diffs.filter((d) => d > 1.5 * cadence).length : null,
    reseenNextRun: nextRun,
    reseenNextRunBase: nextBase,
  };
}

// ── Herzschlag aus dem Scout-Log (bis scout_fetch selbst einen schreibt) ──────

const LOG_TS = /^\[(\d{2})\.(\d{2})\.(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2}),(\d{2})\]\s*(.*)$/;

function logTime(m) {
  const [, D, M, Y, h, mi, s, cs] = m;
  return berlinToUtcMs(`${Y}-${M}-${D}T${h.padStart(2, "0")}:${mi}:${s}`).ms + Number(cs) * 10;
}

// Laeufe aus dem Log: Start "scout_fetch.py --calls", Ende "Exit: n".
// state: ok (Feed geschrieben) | outside_window | paused | failure | running (noch ohne Ergebnis)
export function parseScoutLog(text) {
  const runs = [];
  let cur = null;
  const close = () => {
    if (!cur) return;
    if (cur.skip) cur.state = cur.skip === "window" ? "outside_window" : "paused";
    // ok nur mit geschriebenen Sichtungen. "0 Raeume" kommt auch nach status_code != 0 im
    // ersten Call (Exit 0) und ist deshalb kein Erfolg (Codex-Befund 19.12.).
    else if (cur.rooms > 0 && !cur.writeError && !cur.apiError) cur.state = "ok";
    else if (cur.exit !== null || cur.writeError || cur.rooms !== null) cur.state = "failure";
    else cur.state = "running";
  };
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.replace(/^\uFEFF/, "");
    const m = LOG_TS.exec(line);
    let t = null;
    if (m) {
      try {
        t = logTime(m);
      } catch {
        t = null; // ungueltige Zeitangabe: Zeile nicht auswerten
      }
    }
    const body = m ? m[8] : line.trim();
    if (t !== null && /scout_fetch\.py\b/.test(body)) {
      close();
      cur = { start: t, end: null, exit: null, rooms: null, skip: null, writeError: false, apiError: false, state: "running" };
      runs.push(cur);
      continue;
    }
    if (!cur) continue;
    let k;
    if (/^\[SKIP\] Scout inaktiv/.test(body)) cur.skip = /Scout-Fenster/.test(body) ? "window" : "pause";
    else if ((k = /^\[feed-live\] (\d+) Raeume mitgeschrieben/.exec(body))) cur.rooms = Number(k[1]);
    else if (/^\[feed-live\] nicht geschrieben/.test(body)) cur.writeError = true;
    else if (/^Call 1(: status_code=| FAIL)/.test(body)) cur.apiError = true;
    else if (t !== null && (k = /^Exit:\s*(-?\d+)/.exec(body))) {
      cur.exit = Number(k[1]);
      cur.end = t;
      close();
    }
  }
  close();
  return runs;
}

// Feed-Gesundheit aus Log-Laeufen, Sichtungen und Aenderungszeit der Feed-Tagesdatei.
// Unterscheidet "ausserhalb Scout-Fenster" / "pausiert" (kein Ausfall) von "Ausfall".
export function deriveFeedHealth({ runs, feedRows, now, feedMtime = null }) {
  const lastSeen = feedRows.reduce((a, r) => (r.at <= now + 60_000 ? Math.max(a, r.at) : a), 0);
  if (!runs || !runs.length) {
    // kein Log: nur Sichtungen; Datei muss mindestens so neu sein wie die letzte Sichtung
    const consistent = lastSeen > 0 && (feedMtime === null || feedMtime >= lastSeen - 60_000);
    return { ok: consistent, at: lastSeen, state: "unknown", lastRunAt: null, lastOkAt: lastSeen || null };
  }
  // Ein Lauf ohne Ergebnis 3 min nach dem Start (Feed-Zeilen kommen sonst nach ~20 s) gilt
  // als gescheitert. Sonst wuerden haengende Starts einen Ausfall dauerhaft verdecken
  // (Codex-Befund 19.12.).
  const STUCK_MS = 180_000;
  const done = runs
    .filter((r) => r.start <= now + 60_000)
    .map((r) => (r.state === "running" && now - r.start > STUCK_MS ? { ...r, state: "failure" } : r))
    .filter((r) => r.state !== "running");
  const lastOk = [...done].reverse().find((r) => r.state === "ok") ?? null;
  // Schreibzeit der Sichtungen des letzten erfolgreichen Laufs (sonst Laufbeginn)
  let okAt = 0;
  if (lastOk) {
    const until = (lastOk.end ?? now) + 5_000;
    okAt = feedRows.reduce((a, r) => (r.at >= lastOk.start - 5_000 && r.at <= until ? Math.max(a, r.at) : a), 0) || lastOk.start;
  }
  const last = done[done.length - 1] ?? null;
  const lastAny = runs[runs.length - 1];
  let state;
  if (now - lastAny.start > FEED_MS) {
    // seit mehr als einem Takt kein Lauf im Log: Ausfall (Dauerbetrieb, keine geplante Ruhe)
    state = "failure";
  } else {
    state = last ? last.state : "unknown";
  }
  // Dauerbetrieb: ein Fenster-SKIP im Log heisst, der Scout lief nicht. Das ist ein Ausfall.
  if (state === "outside_window") state = "failure";
  // Datei aelter als der angeblich geschriebene Lauf → nicht vertrauen
  if (state === "ok" && feedMtime !== null && lastOk?.rooms > 0 && feedMtime < okAt - 60_000) state = "failure";
  return { ok: state === "ok", at: okAt, state, lastRunAt: lastAny.start, lastOkAt: okAt || null };
}

// ── Laden von Platte und Abfrage ────────────────────────────────────────────

async function readJson(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}

export async function loadFeed(now, files = feedFiles(now)) {
  const rows = [];
  const reasons = {};
  let ambiguous = 0;
  let skipped = 0;
  let tailPending = false;
  let read = 0;
  let mtime = null;
  for (const f of files) {
    if (!existsSync(f)) continue;
    const out = parseFeedText(await readFile(f, "utf8"));
    rows.push(...out.rows);
    ambiguous += out.ambiguous;
    skipped += out.skipped;
    for (const [k, v] of Object.entries(out.reasons)) reasons[k] = (reasons[k] ?? 0) + v;
    tailPending = tailPending || out.tailPending;
    mtime = Math.max(mtime ?? 0, Math.floor((await stat(f)).mtimeMs));
    read++;
  }
  return { rows, ambiguous, skipped, reasons, tailPending, files: read, mtime };
}

export function scoutLogFiles(now, dir = PATHS.scoutLogDir) {
  const today = berlinDate(now);
  const yesterday = berlinDate(now - 86_400_000);
  return [yesterday, today].map((d) => `${dir}\\scout_${d}.log`).filter((p, i, all) => all.indexOf(p) === i);
}

export async function loadScoutRuns(now, files = scoutLogFiles(now)) {
  const runs = [];
  for (const f of files) if (existsSync(f)) runs.push(...parseScoutLog(await readFile(f, "utf8")));
  return runs.sort((a, b) => a.start - b.start);
}

// Pfade fuer Kopien (nur lesen): SCOUT_MASTER_EXPORT, SCOUT_BACKSTAGE_STATE. Standard = PATHS.
export function pathsFromEnv(env = process.env, base = PATHS) {
  const pick = (k) => (typeof env[k] === "string" && env[k].trim() ? env[k].trim() : null);
  return { ...base, masterExport: pick("SCOUT_MASTER_EXPORT") ?? base.masterExport, backstageState: pick("SCOUT_BACKSTAGE_STATE") ?? base.backstageState };
}

export async function loadLocal(now, paths = PATHS) {
  const [feed, runs, masterExp, creators, ovDE, ovFR, stateJson] = await Promise.all([
    loadFeed(now, feedFiles(now, paths.feedDir)),
    loadScoutRuns(now, scoutLogFiles(now, paths.scoutLogDir)),
    readJson(paths.masterExport),
    readJson(paths.creatorsDE),
    readJson(paths.overviewDE),
    readJson(paths.overviewFR),
    // Statusdatei fehlt → keine Pruefungen je Creator (alles "ohne Prüfung"), kein Abbruch
    paths.backstageState && existsSync(paths.backstageState) ? readJson(paths.backstageState) : null,
  ]);
  const master = indexMaster(masterExp);
  const inviteState = stateJson ? parseBackstageState(stateJson) : null;
  const feedHealth = deriveFeedHealth({ runs, feedRows: feed.rows, now, feedMtime: feed.mtime });
  const built = buildSnapshots({
    feedRows: feed.rows,
    master,
    own: { DE: { handles: parseCreators(creators), overview: parseOverview(ovDE) }, FR: { handles: new Set(), overview: parseOverview(ovFR) } },
    feedHealth,
    feedSkipped: feed.skipped,
    inviteState,
  });
  built.stats.backstageState = inviteState ? { zeilen: inviteState.rows, ungueltig: inviteState.invalid, ohneDatum: inviteState.undated, doppelt: inviteState.dup } : "fehlt";
  built.stats.masterHasBackstageColumn = Array.isArray(masterExp.columns) && masterExp.columns.includes("backstage_status");
  built.inviteSummary = inviteSummary(master, inviteState, now);
  built.stats.ambiguousTimes = feed.ambiguous;
  built.stats.feedFiles = feed.files;
  built.stats.feedSkipped = feed.skipped;
  built.stats.feedSkipReasons = feed.reasons;
  built.stats.feedTailPending = feed.tailPending;
  built.stats.feedMtime = feed.mtime;
  built.stats.feedHealth = feedHealth;
  built.stats.logRuns = runs.length;
  built.stats.masterExportedAt = masterExp.exported_at ?? null;
  return { ...built, feedRows: feed.rows };
}

// Abfrage wie im Portal, aber mit lokalem Pruefzugang (nur fuer dieses Werkzeug)
export function localService(snapshots, { now, liveMs }) {
  return createScout({
    requireAdmin: async () => ({ id: "lokaler-lesetest", isAllowedAdmin: true }),
    load: async ({ market }) => snapshots[market],
    clock: () => now,
    ttl: { liveMs, teamMs: TEAM_MS },
  });
}

export async function countMarket(snapshots, market, { now, liveMs }) {
  const svc = localService(snapshots, { now, liveMs });
  const q = (view) => svc.query({ market, view, search: "", only: false, order: "diamonds", offset: 0, limit: 24 });
  const [live, own, master] = await Promise.all([q("live"), q("own"), q("master")]);
  return {
    sourceOK: live.sourceOK,
    feedOK: live.feedOK,
    feedState: live.feedState,
    feedSkipped: live.feedSkipped,
    teamOK: live.teamOK,
    master: live.counts.master,
    pending: live.counts.pending,
    free: live.counts.live,
    freeOld: live.counts.freeOld,
    ownLive: live.counts.own,
    off: live.counts.off,
    mine: live.counts.mine,
    // Kacheln wie in ui.js: Raster nur in live/own, nur LIVE-Eintraege der ersten Seite
    tilesLive: live.items.filter((p) => p.live).length,
    tilesOwn: own.items.filter((p) => p.live).length,
    masterTotal: master.total,
  };
}

// Einladbarkeit im Raster: alle aktiven Masterlisten-Profile seitenweise ueber die echte
// Abfrage (scout.mjs), getrennt nach gesamt und aktuell LIVE. Nur Zahlen.
export async function inviteCounts(snapshots, market, { now, liveMs }) {
  const svc = localService(snapshots, { now, liveMs });
  const zero = () => ({ frei: 0, freiAlt: 0, offen: 0, nichtFrei: 0, ohnePruefung: 0 });
  const out = { gesamt: zero(), live: zero() };
  for (let offset = 0; ; offset += 24) {
    const page = await svc.query({ market, view: "master", search: "", only: false, order: "name", offset, limit: 24 });
    for (const p of page.items) {
      for (const k of p.live ? ["gesamt", "live"] : ["gesamt"]) {
        const c = out[k];
        if (p.eligible === "free") c.frei++;
        else if (p.eligible === "free_old") c.freiAlt++;
        else if (p.eligible === "bound") c.nichtFrei++;
        else c.offen++;
        if (p.checkedAt === null) c.ohnePruefung++;
      }
    }
    if (offset + 24 >= page.total) break;
  }
  return out;
}

// Raeume, deren letzte Sichtung juenger als liveMs ist (Feed-Sicht, ohne Masterliste)
export function currentRooms(feedRows, now, liveMs, sids = null) {
  const last = new Map();
  for (const r of feedRows) {
    if (sids && !sids.has(r.sec_uid)) continue;
    if (r.at <= now && (last.get(r.room_id) ?? 0) < r.at) last.set(r.room_id, r.at);
  }
  let n = 0;
  for (const t of last.values()) if (now - t < liveMs) n++;
  return n;
}

// ── Kommandozeile: nur Zahlen ausgeben ──────────────────────────────────────

const hhmmss = (t) => (t ? new Date(t).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin" }) : null);

async function main() {
  const now = Date.now();
  const local = await loadLocal(now, pathsFromEnv());
  const win = currentWindow(now);
  const inWin = (r) => win && r.at >= win.from && r.at <= now;
  const winRows = local.feedRows.filter(inWin);
  const fh = local.stats.feedHealth;
  const out = {
    stand: new Date(now).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
    fenster: win?.label ?? "ausserhalb",
    quelle: { zustand: fh.state, ok: fh.ok, letzterLauf: hhmmss(fh.lastRunAt), letzterErfolg: hhmmss(fh.lastOkAt), dateiGeaendert: hhmmss(local.stats.feedMtime), logLaeufe: local.stats.logRuns },
    feed: {
      zeilenGelesen: local.stats.feedRows,
      zeilenUebersprungen: local.stats.feedSkipped,
      gruende: local.stats.feedSkipReasons,
      letzteZeileUnvollstaendig: local.stats.feedTailPending,
      zeilenImFenster: winRows.length,
      raeumeImFenster: new Set(winRows.map((r) => r.room_id)).size,
    },
    abgleich: { ...local.stats, markets: undefined, feedHealth: undefined, feedSkipReasons: undefined },
    takt: measureCadence(local.feedRows),
    maerkte: {},
  };
  for (const m of ["DE", "FR"]) {
    const sids = new Set(local[m].profiles.filter((p) => !p.sec_uid.startsWith("bs:")).map((p) => p.sec_uid));
    out.maerkte[m] = {
      ...local.stats.markets[m],
      sichtungenImFenster: winRows.filter((r) => sids.has(r.sec_uid)).length,
      ttl360: { raeumeAktuell: currentRooms(local.feedRows, now, LIVE_MS, sids), ...(await countMarket(local, m, { now, liveMs: LIVE_MS })) },
      einladbarkeitRaster: await inviteCounts(local, m, { now, liveMs: LIVE_MS }),
      einladbarkeitMasterliste: local.inviteSummary[m] ?? null,
    };
  }
  out.feed.raeumeAktuell360 = currentRooms(local.feedRows, now, LIVE_MS);
  console.log(JSON.stringify(out, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    // nur Fehlerart, nie Fehlertext mit moeglichen Dateiinhalten
    console.error(e instanceof FeedError ? e.message : "Lokaler Lesetest fehlgeschlagen: " + (e?.name ?? "Fehler"));
    process.exitCode = 1;
  });
}
