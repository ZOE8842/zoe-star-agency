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
//   * Einladbarkeit: es gibt keinen Pruefdienst → checks = [] → frei = 0, jede LIVE-
//     Sichtung aus der Masterliste ist "offen". Nichts wird abgeleitet.
//   * Entscheidungen: fuer den lesenden Test leer (kein DB-Zugriff). Im echten Binding
//     kommen sie aus live_decisions (lib/scout/project-bindings.ts).
//   * Feed-Gesundheit: at = juengste Sichtung (Schreibzeit des letzten Laufs mit Daten).
//     Ein Lauf ohne Sichtung hinterlaesst keine Zeile und ist nicht erkennbar.
//   * Kaputte oder unvollstaendige Zeile → Abbruch (FeedError), wie im Paket: beim
//     naechsten vollstaendigen Stand erneut lesen. Kein halber Stand.

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createScout } from "../lib/scout/scout.mjs";

export const PATHS = Object.freeze({
  feedDir: "G:\\Meine Ablage\\TikTok Agency\\04_Assets\\feed_live_seen",
  creatorsDE: "G:\\Meine Ablage\\TikTok Agency\\04_Assets\\creators_latest.json",
  overviewDE: "G:\\Meine Ablage\\TikTok Agency\\04_Assets\\overview_latest.json",
  overviewFR: "G:\\Meine Ablage\\Agentur France\\04_Assets\\backstage_push\\overview_latest.json",
  masterExport: "C:\\Projects\\_zoe_scout_local\\master_min.json",
});

// Feed-Fenster laut Scout (Ortszeit Berlin, Stunden): 07-12, 14-16, 18-00, 02-03
export const WINDOWS = Object.freeze([
  [7, 12],
  [14, 16],
  [18, 24],
  [2, 3],
]);
export const PROPOSED_LIVE_MS = 360_000; // gleich lib/scout/config.ts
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

// Streng: jede kaputte, unvollstaendige oder unpassende Zeile bricht ab.
export function parseFeedText(text) {
  if (typeof text !== "string") throw new FeedError("keine Textdatei");
  const body = text.replace(/^\uFEFF/, "");
  if (body.length && !body.endsWith("\n")) throw new FeedError("letzte Zeile unvollständig (Schreibvorgang läuft?)");
  const rows = [];
  let ambiguous = 0;
  const lines = body.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, "");
    if (!line.trim()) continue;
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      throw new FeedError("Zeile kein gültiges JSON", i + 1);
    }
    if (!o || typeof o !== "object" || Array.isArray(o)) throw new FeedError("Zeile kein Objekt", i + 1);
    if (!isKey(o.sec_uid)) throw new FeedError("Feld sec_uid fehlt oder ungültig", i + 1);
    if (typeof o.room_id !== "string" || !/^\d{1,32}$/.test(o.room_id)) throw new FeedError("Feld room_id fehlt oder ungültig", i + 1);
    const handle = normHandle(o.username);
    if (!handle) throw new FeedError("Feld username fehlt oder ungültig", i + 1);
    let t;
    try {
      t = berlinToUtcMs(o.seen_at);
    } catch {
      throw new FeedError("Feld seen_at fehlt oder ungültig", i + 1);
    }
    if (t.ambiguous) ambiguous++;
    const eyes = Number.isSafeInteger(o.zuschauer) && o.zuschauer >= 0 ? o.zuschauer : undefined;
    rows.push({ sec_uid: o.sec_uid, room_id: o.room_id, handle, at: t.ms, eyes });
  }
  return { rows, ambiguous };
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
    map.set(h, { lang: typeof r[1] === "string" ? r[1].trim().toLowerCase() : "", scoring: r[2] === true, outreach: typeof r[3] === "string" ? r[3].trim() : "" });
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

// ── Snapshot ────────────────────────────────────────────────────────────────

// feedRows: Ergebnis von parseFeedText (alle gelesenen Dateien zusammen)
// master: indexMaster(...); own: { DE: {handles:Set, overview}, FR: {handles:Set, overview} }
export function buildSnapshots({ feedRows, master, own }) {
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
    markets: Object.fromEntries(markets.map((m) => [m, { master: 0, masterInactive: 0, own: 0, ownWithFeedId: 0, ownLiveBackstage: 0, backstageListComplete: null }])),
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

  // Feed-Gesundheit: juengste Sichtung (marktunabhaengig, ein Scout-Lauf fuer alle)
  const last = feedRows.reduce((a, r) => Math.max(a, r.at), 0);
  for (const m of markets) snap[m].feed = last > 0 ? { ok: true, at: last } : { ok: false, at: 0 };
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

// ── Laden von Platte und Abfrage ────────────────────────────────────────────

async function readJson(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}

export async function loadFeed(now, files = feedFiles(now)) {
  const rows = [];
  let ambiguous = 0;
  let read = 0;
  for (const f of files) {
    if (!existsSync(f)) continue;
    const out = parseFeedText(await readFile(f, "utf8"));
    rows.push(...out.rows);
    ambiguous += out.ambiguous;
    read++;
  }
  return { rows, ambiguous, files: read };
}

export async function loadLocal(now, paths = PATHS) {
  const [feed, masterExp, creators, ovDE, ovFR] = await Promise.all([
    loadFeed(now, feedFiles(now, paths.feedDir)),
    readJson(paths.masterExport),
    readJson(paths.creatorsDE),
    readJson(paths.overviewDE),
    readJson(paths.overviewFR),
  ]);
  const master = indexMaster(masterExp);
  const built = buildSnapshots({
    feedRows: feed.rows,
    master,
    own: { DE: { handles: parseCreators(creators), overview: parseOverview(ovDE) }, FR: { handles: new Set(), overview: parseOverview(ovFR) } },
  });
  built.stats.ambiguousTimes = feed.ambiguous;
  built.stats.feedFiles = feed.files;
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
    teamOK: live.teamOK,
    master: live.counts.master,
    pending: live.counts.pending,
    free: live.counts.live,
    ownLive: live.counts.own,
    off: live.counts.off,
    mine: live.counts.mine,
    // Kacheln wie in ui.js: Raster nur in live/own, nur LIVE-Eintraege der ersten Seite
    tilesLive: live.items.filter((p) => p.live).length,
    tilesOwn: own.items.filter((p) => p.live).length,
    masterTotal: master.total,
  };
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

async function main() {
  const now = Date.now();
  const local = await loadLocal(now);
  const win = currentWindow(now);
  const inWin = (r) => win && r.at >= win.from && r.at <= now;
  const winRows = local.feedRows.filter(inWin);
  const out = {
    stand: new Date(now).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
    fenster: win?.label ?? "ausserhalb",
    letzteSichtung: local.DE.feed.at ? new Date(local.DE.feed.at).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin" }) : null,
    feed: { zeilenGelesen: local.stats.feedRows, zeilenImFenster: winRows.length, raeumeImFenster: new Set(winRows.map((r) => r.room_id)).size },
    abgleich: { ...local.stats, markets: undefined },
    takt: measureCadence(local.feedRows),
    maerkte: {},
  };
  for (const m of ["DE", "FR"]) {
    const sids = new Set(local[m].profiles.filter((p) => !p.sec_uid.startsWith("bs:")).map((p) => p.sec_uid));
    out.maerkte[m] = {
      ...local.stats.markets[m],
      sichtungenImFenster: winRows.filter((r) => sids.has(r.sec_uid)).length,
      ttl90: { raeumeAktuell: currentRooms(local.feedRows, now, 90_000, sids), ...(await countMarket(local, m, { now, liveMs: 90_000 })) },
      ttlVorschlag: { raeumeAktuell: currentRooms(local.feedRows, now, PROPOSED_LIVE_MS, sids), ...(await countMarket(local, m, { now, liveMs: PROPOSED_LIVE_MS })) },
    };
  }
  out.feed.raeumeAktuell90 = currentRooms(local.feedRows, now, 90_000);
  out.feed.raeumeAktuellVorschlag = currentRooms(local.feedRows, now, PROPOSED_LIVE_MS);
  console.log(JSON.stringify(out, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    // nur Fehlerart, nie Fehlertext mit moeglichen Dateiinhalten
    console.error(e instanceof FeedError ? e.message : "Lokaler Lesetest fehlgeschlagen: " + (e?.name ?? "Fehler"));
    process.exitCode = 1;
  });
}
