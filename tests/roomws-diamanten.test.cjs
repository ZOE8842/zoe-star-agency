// Alte hochgerechnete Diamanten aus room_ws (02 / Oberchat 25.12.2026).
// diamonds_session war bei source = room_ws Geschenke × Katalogpreis, kein Messwert. Jeder Lesepfad,
// der den Wert in Anzeige, Sortierung, Summe oder Bewertung bringt, muss ihn als unbekannt (null bzw.
// im Scout-Snapshot "kein Wert") fuehren, ohne Teilwert-Kennzeichen. Andere Quellen bleiben gleich.
// Nur synthetische Daten, kein Netz, keine Datenbank. Aufruf: node --test tests/roomws-diamanten.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
// jiti uebersetzt TypeScript samt "@/"-Pfaden, damit die echten Module laufen
const jiti = require("jiti")(__filename, { alias: { "@": root }, interopDefault: true });
const L = jiti(path.join(root, "lib/live/data.ts"));
const S = jiti(path.join(root, "lib/scout/db-snapshot.ts"));
const R = jiti(path.join(root, "lib/recruiting/data.ts"));

const now = Date.now();
const iso = (t) => new Date(t).toISOString();
const start = now - 40 * 60_000;

// Raumzeile wie aus live_rooms; Beobachtung begann 20 min nach Sitzungsbeginn (sonst Teilwert-Fall)
function row(source, extra = {}) {
  return {
    market: "DE", room_id: "90001", handle: "host_a", creator_id: "sec_a", started_at: iso(start),
    first_seen_at: iso(start), status: "live", status_at: iso(now - 30_000), in_master: true, is_team: true,
    viewers_now: 12, viewers_total: 300, likes_total: 40, diamonds_session: 5000, gifters_count: 3,
    followers_new: 1, comments_count: 2, follower_count: 900, guest_count: 0,
    observed_since: iso(start + 20 * 60_000), measured_at: iso(now - 60_000), source, labels: null,
    check_requested_at: null, ...extra,
  };
}

function liveData(rows) {
  const rooms = rows.map((r) => L.toRoom(r));
  return {
    connected: true, problem: null, rooms, checks: [], master: new Set(), decided: new Set(),
    blocked: new Set(), decisions: [], health: [], healthNotes: [], events: [], armedAt: null, alertsOpen: 0,
    teamBackstage: [], roster: new Map(rooms.map((r) => [r.id, r.market])),
  };
}

test("Raster-Karte: room_ws-Diamanten sind unbekannt, ohne Teilwert", () => {
  const board = L.buildBoard(liveData([row("room_ws")]), now);
  const c = board.team.find((x) => x.roomId === "90001");
  assert.ok(c, "Teamkarte vorhanden");
  assert.equal(c.diamonds, null);
  assert.equal(c.diamondsPartial, false);
});

test("Raster-Karte: scout_feed unveraendert (Wert und Teilwert bleiben)", () => {
  const board = L.buildBoard(liveData([row("scout_feed")]), now);
  const c = board.team.find((x) => x.roomId === "90001");
  assert.equal(c.diamonds, 5000);
  assert.equal(c.diamondsPartial, true);
});

test("Raster-Sortierung: room_ws-Wert hebt die Karte nicht nach vorn", () => {
  const a = row("room_ws", { diamonds_session: 99999 });
  const b = row("scout_feed", { room_id: "90002", handle: "host_b", creator_id: "sec_b", diamonds_session: 10 });
  const board = L.buildBoard(liveData([a, b]), now);
  assert.deepEqual(board.team.map((x) => x.roomId), ["90002", "90001"]);
});

// Teilwert-Merker der ZOE-Ansicht (candRooms in lib/zoe-ui/server.ts, nicht exportiert): Funktion
// aus dem Quelltext loesen und ohne Typen ausfuehren
function candRooms() {
  const src = readFileSync(path.join(root, "lib/zoe-ui/server.ts"), "utf8").replace(/\r\n/g, "\n");
  const m = src.match(/\nfunction candRooms\([\s\S]*?\n}\n/);
  assert.ok(m, "candRooms gefunden");
  // raumKennung (lib/zoe-ui/model.ts, seit ANZEIGE-0632) ist eine Abhaengigkeit von candRooms: echte Funktion mitgeben
  const ms = readFileSync(path.join(root, "lib/zoe-ui/model.ts"), "utf8").replace(/\r\n/g, "\n");
  const rk = ms.match(/\nexport function raumKennung\([\s\S]*?\n}\n/);
  assert.ok(rk, "raumKennung gefunden");
  const hilfe = stripTypeScriptTypes(rk[0].replace("export function", "function"));
  return new Function(hilfe + stripTypeScriptTypes(m[0]) + "\nreturn candRooms;")();
}

test("ZOE-Ansicht: room_ws ohne Diamanten und ohne Teilwert-Kennzeichen", () => {
  const f = candRooms();
  const [ws] = f(liveData([row("room_ws")]));
  assert.equal(ws.diamonds, null);
  assert.equal(ws.diamondsPartial, false);
  const [feed] = f(liveData([row("scout_feed")]));
  assert.equal(feed.diamonds, 5000);
  assert.equal(feed.diamondsPartial, true);
});

function dbRows(rooms, metrics = []) {
  return { rooms, metrics, checks: [], decisions: [], team: [], health: [], teamIds: [], profiles: [] };
}

test("Scout-Snapshot: Raumzeile room_ws liefert keinen Diamantenwert, scout_feed schon", () => {
  const opts = { now, liveMs: 6 * 60_000 };
  const ws = S.buildDbSnapshot("DE", dbRows([row("room_ws", { is_team: false })]), opts).rooms.find((r) => r.room_id === "90001");
  assert.ok(ws, "Feed-Raum vorhanden");
  assert.equal(ws.diamonds, undefined);
  assert.equal(ws.eyes, 12); // andere Felder unveraendert
  const feed = S.buildDbSnapshot("DE", dbRows([row("scout_feed", { is_team: false })]), opts).rooms.find((r) => r.room_id === "90001");
  assert.equal(feed.diamonds, 5000);
});

test("Scout-Snapshot: juengere room_ws-Messzeile liefert keinen Diamantenwert", () => {
  const opts = { now, liveMs: 6 * 60_000 };
  const metric = { market: "DE", room_id: "90001", source: "room_ws", measured_at: iso(now - 10_000),
    viewers_now: 20, viewers_total: 310, likes_total: 41, diamonds_session: 7000 };
  const r = S.buildDbSnapshot("DE", dbRows([row("scout_feed", { is_team: false })], [metric]), opts).rooms.find((x) => x.room_id === "90001");
  assert.equal(r.diamonds, undefined);
  assert.equal(r.eyes, 20);
  const feedMetric = { ...metric, source: "scout_feed" };
  const r2 = S.buildDbSnapshot("DE", dbRows([row("room_ws", { is_team: false })], [feedMetric]), opts).rooms.find((x) => x.room_id === "90001");
  assert.equal(r2.diamonds, 7000); // Wert aus scout_feed bleibt
});

// Supabase-Attrappe: jede Abfragekette endet in {data, error}; live_rooms mit creator_id liefert die Zeilen
function fakeSb(roomRows) {
  const result = (table, filters) => {
    if (table === "live_rooms" && filters.includes("creator_id")) return { data: roomRows, error: null, count: roomRows.length };
    if (table === "live_rooms") return { data: [{ first_seen_at: iso(start - 86400_000) }], error: null };
    return { data: [], error: null, count: 0 };
  };
  const chain = (table, filters = []) => new Proxy({}, {
    get(_, k) {
      if (k === "then") return (res, rej) => Promise.resolve(result(table, filters)).then(res, rej);
      if (k === "maybeSingle" || k === "single") return () => Promise.resolve({ data: null, error: null });
      return (...args) => chain(table, k === "eq" ? [...filters, args[0]] : filters);
    },
  });
  return { from: (t) => chain(t), rpc: () => Promise.resolve({ data: null, error: null }) };
}

test("Creator-Profil: room_ws-Sitzung zeigt Diamanten als unbekannt, scout_feed unveraendert", async () => {
  const ws = await R.loadCreatorProfile(fakeSb([row("room_ws")]), "sec_a", now);
  assert.equal(ws.live.state, "ok");
  assert.equal(ws.live.data.sessions[0].diamonds, null);
  assert.equal(ws.live.data.sessions[0].diamondsPartial, false);
  const feed = await R.loadCreatorProfile(fakeSb([row("scout_feed")]), "sec_a", now);
  assert.equal(feed.live.data.sessions[0].diamonds, 5000);
  assert.equal(feed.live.data.sessions[0].diamondsPartial, true);
});

test("Creator-Profil liest die Quelle der Raumzeile mit", () => {
  const src = readFileSync(path.join(root, "lib/recruiting/data.ts"), "utf8");
  assert.ok(/const ROOM_COLS =[^;]*\bsource\b/.test(src), "source fehlt in ROOM_COLS");
});

test("Feldwerte (field-metrics): room_ws-Diamanten bleiben ausgeschlossen", () => {
  const src = readFileSync(path.join(root, "lib/zoe-ui/field-metrics.ts"), "utf8");
  assert.match(src, /if \(k === "diamonds" && r\.source === "room_ws"\) continue;/);
});
