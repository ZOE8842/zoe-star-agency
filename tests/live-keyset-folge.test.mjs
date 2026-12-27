// A1-Folge (Bauleitung): stabile Abrufe in lib/live/data.ts (loadLiveData, readMarkedEvents),
// lib/zoe-ui/history.ts (Kartenraeume, Beobachtung) und lib/zoe-ui/server.ts (persoenliche Ausblendungen).
// Isoliert gegen Verschiebungen (status_at aendert sich waehrend des Lesens), Gleichstaende, Luecken
// (Wegfall + Zugang bei gleicher Summe), Lesefehler auf einer mittleren Seite, Reihenfolge und Grenzen.
// PostgREST-Nachbildung im Speicher, max-rows 1000, jede Anfrage ein eigener Stand. Kein Netz.
// Aufruf: node --test tests/live-keyset-folge.test.mjs
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { resolve as pathResolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const root = pathResolve(dirname(fileURLToPath(import.meta.url)), "..");
const file = (b) => { if (/\.[cm]?[jt]sx?$/.test(b)) return existsSync(b) ? b : null; for (const e of [".ts", ".tsx", "/index.ts"]) if (existsSync(b + e)) return b + e; return null };
registerHooks({
  resolve(spec, ctx, next) {
    let base = null;
    if (spec.startsWith("@/")) base = pathResolve(root, spec.slice(2));
    else if ((spec.startsWith("./") || spec.startsWith("../")) && ctx.parentURL?.startsWith("file:")) base = pathResolve(dirname(fileURLToPath(ctx.parentURL)), spec);
    const f = base && file(base);
    if (f) return { url: pathToFileURL(f).href, shortCircuit: true };
    return next(spec, ctx);
  },
});
const D = await import("../lib/live/data.ts");
const H = await import("../lib/zoe-ui/history.ts");

const MAX_ROWS = 1000;
// Fake-Supabase mit Filtern (eq, neq, in, gte, lte, lt, gt), order(nach Schluessel), limit, range.
// hooks.vorher(tabelle, seite, db): Mutation vor jeder Seite; fehler: {tabelle, seite}
function fakeDb(tables, hooks = {}) {
  const seiten = {};
  const calls = [];
  const from = (name) => {
    const f = { filters: [], order: null, limit: null, range: null, cols: "" };
    const b = {
      select(c) { f.cols = c; return b }, eq(c, v) { f.filters.push((r) => r[c] === v); return b },
      neq(c, v) { f.filters.push((r) => r[c] !== v); return b }, in(c, v) { f.filters.push((r) => v.includes(r[c])); return b },
      gte(c, v) { f.filters.push((r) => r[c] != null && String(r[c]) >= v); return b }, lte(c, v) { f.filters.push((r) => r[c] != null && String(r[c]) <= v); return b },
      lt(c, v) { f.filters.push((r) => r[c] != null && String(r[c]) < v); return b },
      gt(c, v) { f.filters.push((r) => String(r[c]) > v); return b }, is(c, v) { f.filters.push((r) => (r[c] ?? null) === v); return b },
      order(c) { f.order ??= c; return b }, limit(n) { f.limit = n; return b }, range(a, z) { f.range = [a, z]; return b },
      maybeSingle() { f.single = true; return b },
      then(res, rej) {
        const n = (seiten[name] = (seiten[name] ?? 0) + 1) - 1;
        calls.push(name);
        hooks.vorher?.(name, n, tables);
        if (hooks.fehler && hooks.fehler.tabelle === name && hooks.fehler.seite === n) return Promise.resolve({ data: null, error: { message: "timeout" } }).then(res, rej);
        let rows = (tables[name] ?? []).filter((r) => f.filters.every((p) => p(r)));
        if (f.order) rows = [...rows].sort((a, z) => (String(a[f.order]) < String(z[f.order]) ? -1 : String(a[f.order]) > String(z[f.order]) ? 1 : 0));
        const total = rows.length;   // exakte Gesamtzahl vor dem Seitenschnitt (wie PostgREST count=exact)
        if (f.range) rows = rows.slice(f.range[0], Math.min(f.range[1] + 1, f.range[0] + MAX_ROWS));
        else rows = rows.slice(0, Math.min(f.limit ?? MAX_ROWS, MAX_ROWS));
        const out = f.single ? { data: rows[0] ?? null, error: null } : { data: rows.map((r) => ({ ...r })), error: null, count: total };
        return Promise.resolve(out).then(res, rej);
      },
    };
    return b;
  };
  return { from, calls, seiten, rpc: () => Promise.resolve({ data: true, error: null }) };
}

const NOW = Date.parse("2026-12-25T21:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const uid = (i) => "u" + String(i).padStart(7, "0");
const raum = (i, over = {}) => ({ id: uid(i), market: i % 7 ? "DE" : "FR", room_id: String(7_400_000_000 + i), handle: "h" + i, creator_id: "sid_" + i,
  started_at: iso(NOW - 3_600_000), first_seen_at: iso(NOW - 3_600_000), status: "live", status_at: iso(NOW - 60_000 - (i % 600) * 1000),
  in_master: i % 3 === 0, is_team: i % 97 === 0, viewers_now: 5, viewers_total: null, likes_total: null, diamonds_session: null, gifters_count: null,
  followers_new: null, comments_count: null, follower_count: null, guest_count: null, observed_since: null, measured_at: iso(NOW - 60_000),
  source: "scout_feed", labels: [], check_requested_at: null, ...over });
const tabellen = (n = 3395) => ({
  live_rooms: Array.from({ length: n }, (_, i) => raum(i)),
  live_eligibility_checks: Array.from({ length: 255 }, (_, i) => ({ id: 1000 + i, market: "DE", creator_id: "sid_" + i * 3, room_id: String(7_400_000_000 + i * 3), result: "eligible", checked_at: iso(NOW - 60_000 - i * 1000), source: "backstage_pruefdienst", reason: null })),
  live_decisions: [], live_source_health: [], live_alert_settings: [], live_alerts: [], live_room_events: [], live_team_backstage: [],
  live_watchlist: [],
});

test("loadLiveData: 3.395 Raeume, noch nicht gelesene Raeume springen waehrend des Lesens nach vorn (status_at) -> keine Luecke, keine Dublette", async () => {
  const t = tabellen();
  const alle = new Set(t.live_rooms.map((r) => r.room_id));
  // nach jeder Seite springen zehn noch NICHT gelesene Raeume (aelteste status_at) nach vorn (neueste Meldung):
  // beim Offset-Weg rutscht dadurch alles nach hinten, Raeume werden doppelt gelesen und andere fehlen
  const db = fakeDb(t, { vorher: (name, n, tb) => { if (name === "live_rooms" && n > 0) {
    const alt = [...tb.live_rooms].sort((a, b) => (a.status_at < b.status_at ? -1 : 1)).slice(0, 10);
    for (const r of alt) r.status_at = iso(NOW - 1000 + n) } } });
  const d = await D.loadLiveData(db, NOW, undefined, "zoe-display");
  assert.equal(d.problem, null);
  const ids = d.rooms.map((r) => r.room);
  assert.equal(new Set(ids).size, ids.length);
  for (const r of alle) assert.ok(ids.includes(r), r);
})

test("loadLiveData: Wegfall + Zugang bei gleicher Summe waehrend des Lesens -> neu gelesen, aktueller Bestand vollstaendig", async () => {
  const t = tabellen();
  let einmal = true;
  // vor Seite 2: ein schon gelesener Raum (neueste Meldung) faellt weg, ein neuer Raum mit aeltester Meldung
  // (hinter dem Cursor) kommt dazu -> Summe gleich; beim Offset-Weg fehlt dadurch still ein Raum
  const db = fakeDb(t, { vorher: (name, n, tb) => { if (einmal && name === "live_rooms" && n === 1) {
    const neuest = [...tb.live_rooms].sort((a, b) => (a.status_at > b.status_at ? -1 : 1))[0];
    tb.live_rooms.splice(tb.live_rooms.indexOf(neuest), 1);
    tb.live_rooms.push(raum(990001, { id: "u0000000a", status_at: iso(NOW - 5 * 3600_000) })); einmal = false } } });
  const d = await D.loadLiveData(db, NOW, undefined, "zoe-display");
  assert.equal(d.problem, null);
  assert.deepEqual(new Set(d.rooms.map((r) => r.room)), new Set(t.live_rooms.map((r) => r.room_id)));
})

test("loadLiveData: Reihenfolge wie bisher (status_at absteigend, dann Markt, Raum) und Gleichstaende deterministisch", async () => {
  const t = tabellen(2500);
  for (const r of t.live_rooms.slice(0, 50)) r.status_at = iso(NOW - 30_000);   // Gleichstand
  const d = await D.loadLiveData(fakeDb(t), NOW, undefined, "zoe-display");
  const at = d.rooms.map((r) => r.at);
  for (let i = 1; i < at.length; i++) assert.ok(at[i - 1] >= at[i], "status_at absteigend");
  const gleich = d.rooms.filter((r) => r.at === NOW - 30_000).map((r) => r.market + ":" + r.room);
  assert.deepEqual(gleich, [...gleich].sort());
})

test("loadLiveData: Lesefehler auf einer mittleren Raumseite -> kein Stand (read_failed), keine Teilmenge", async () => {
  const d = await D.loadLiveData(fakeDb(tabellen(), { fehler: { tabelle: "live_rooms", seite: 2 } }), NOW, undefined, "zoe-display");
  assert.equal(d.problem, "read_failed");
  assert.equal(d.rooms.length, 0);
})

test("loadLiveData: Pruefungen per Keyset, Reihenfolge wie bisher; Leistungsgrenze ergibt kein Stand", async () => {
  const d = await D.loadLiveData(fakeDb(tabellen(1500)), NOW, undefined, "zoe-display");
  assert.equal(d.checks.length, 255);
  const t = tabellen(10);
  t.live_rooms = Array.from({ length: D.LIVE_ROOM_MAX + 5 }, (_, i) => raum(i));
  const zuViel = await D.loadLiveData(fakeDb(t), NOW, undefined, "zoe-display");
  assert.equal(zuViel.problem, "read_failed");
})

test("readMarkedEvents: Ereignisse per Keyset, Grenzen (maxTotal, maxReads) und Reihenfolge wie bisher", async () => {
  const t = tabellen(10);
  t.live_room_events = Array.from({ length: 2300 }, (_, i) => ({ id: 1 + i, market: "DE", room_id: "1", event_id: "e" + String(i).padStart(5, "0"), kind: "gift",
    occurred_at: iso(NOW - 1000 * (i % 900)), recipient_role: "host", gift_name: "Rose", gift_count: 1, diamonds: 1, final: true, realtime: true, supporter_ref: "wl:7", supporter_marked: true }));
  // Pruefer P2-1: echte Watchlist-Tabelle und Schluesselform "wl:<id>", sonst bleibt die Liste leer
  t.recruit_watchlist = [{ id: "7", active: true, activated_at: iso(NOW - 86_400_000) }];
  const r = await D.readMarkedEvents(fakeDb(t), iso(NOW - 3_600_000), iso(NOW), "DE", "empty");
  assert.equal(r.error, null);
  // erwartete Reihenfolge unabhaengig berechnet: occurred_at absteigend, bei Gleichstand event_id
  const erwartet = t.live_room_events.filter((e) => e.occurred_at >= iso(NOW - 3_600_000))
    .sort((a, z) => (a.occurred_at !== z.occurred_at ? (a.occurred_at < z.occurred_at ? 1 : -1) : a.event_id < z.event_id ? -1 : 1))
    .map((e) => e.event_id);
  assert.ok(erwartet.length > 2000);
  assert.deepEqual(r.data.map((e) => e.event_id), erwartet);
  const gross = await D.readMarkedEvents(fakeDb(t), iso(NOW - 3_600_000), iso(NOW), "DE", "empty", "inclusive", undefined, { maxTotal: 1000 });
  assert.equal(gross.error?.code, "history_too_large");
  const lesungen = await D.readMarkedEvents(fakeDb(t), iso(NOW - 3_600_000), iso(NOW), "DE", "empty", "inclusive", undefined, { maxReads: 2 });
  assert.equal(lesungen.error?.code, "history_read_limit");
})

test("history pageRooms: Kartenraeume mit wechselndem status_at vollstaendig, Lesefehler -> Abbruch", async () => {
  const t = tabellen(10);
  t.live_rooms = Array.from({ length: 2600 }, (_, i) => raum(i, { market: "DE", creator_id: "sid_x", is_team: false }));
  const profile = [{ id: "sid_x", market: "DE", own: false, handle: "x" }];
  const db = fakeDb(t, { vorher: (name, n, tb) => { if (name === "live_rooms") for (const r of tb.live_rooms) r.status_at = iso(Date.parse(r.status_at) + (n % 2 ? 5000 : -5000)) } });
  const rooms = await H.pageRooms(db, "DE", profile, NOW);
  assert.equal(new Set(rooms.map((r) => r.room)).size, 2600);
  await assert.rejects(H.pageRooms(fakeDb(t, { fehler: { tabelle: "live_rooms", seite: 1 } }), "DE", profile, NOW));
})

test("sortiere: PostgREST-Zeitstempel mit und ohne Bruchteil, Gleichstand, null", async () => {
  const P = await import("../lib/live/paged.ts");
  const rows = [
    { at: "2026-12-25T21:00:00.5+00:00", k: "b" }, { at: "2026-12-25T21:00:00+00:00", k: "a" },
    { at: "2026-12-25T21:00:01+00:00", k: "c" }, { at: "2026-12-25T21:00:00.5+00:00", k: "a" }, { at: null, k: "z" },
  ];
  const s = P.sortiere(rows, [{ col: "at", desc: true }, { col: "k" }]).map((r) => r.at + "|" + r.k);
  assert.deepEqual(s, ["2026-12-25T21:00:01+00:00|c", "2026-12-25T21:00:00.5+00:00|a", "2026-12-25T21:00:00.5+00:00|b",
    "2026-12-25T21:00:00+00:00|a", "null|z"]);
});

test("readKeyset: Seitenobergrenze greift bei winzigen Seiten (kein Endlosabruf)", async () => {
  const P = await import("../lib/live/paged.ts");
  let n = 0;
  // liefert immer genau eine neue Zeile: 1 Zeile je Seite -> nach ceil((max+1)/100)+5 Seiten kein Stand
  const r = await P.readKeyset(async () => { n++; return { data: [{ id: "k" + String(n).padStart(6, "0") }], error: null }; }, "id", { max: 1000 });
  assert.equal(r.error?.code, "incomplete_read");
  assert.equal(n, Math.ceil(1001 / 100) + 5);
});

test("Nur derselbe Prüfdienst, Markt, Raum, Creator und Handle belegen die Wartefrist", async () => {
  for (const index of [1,7]) {
    const t=tabellen(8),r=t.live_rooms[index]
    const variants=[{}, {market:r.market==='DE'?'FR':'DE'}, {room_id:'1'}, {creator_id:'other'},
      {handle:'anderer'}, {handle:null}, {source:'andere_quelle'}]
    t.live_eligibility_checks=variants.map((v,i)=>({id:900+i,market:r.market,creator_id:r.creator_id,
      room_id:r.room_id,result:'eligible',checked_at:iso(NOW-(i+1)*60000),
      source:'backstage_pruefdienst',handle:r.handle,...v}))
    const d=await D.loadLiveData(fakeDb(t),NOW,undefined,'zoe-display')
    assert.equal(d.problem,null)
    assert.equal(d.checks.length,7)
    assert.deepEqual(d.dienstZeiten.map(c=>c.at),[NOW-60000])
    assert.ok([...d.checks,...d.dienstZeiten].every(c=>!Object.hasOwn(c,'handle')))
  }
})

test('Gleichzeitige Prüfungen: nur fachliche Unterschiede ändern die Auswahl, kein Planungsmerkmal', async()=>{
  const {select}=await import('../lib/live/selection.ts')
  for(const index of [3,21]) for(const result of ['eligible','not_eligible']) for(const conflict of [false,true]){
    const t=tabellen(0),r=raum(index)
    t.live_rooms=[r]
    t.live_eligibility_checks=['manual','backstage_pruefdienst'].map((source,i)=>({
      id:900+i,market:r.market,creator_id:r.creator_id,room_id:r.room_id,checked_at:iso(NOW-60000),
      source,handle:r.handle,result:conflict&&i===0?(result==='eligible'?'not_eligible':'eligible'):result}))
    const d=await D.loadLiveData(fakeDb(t),NOW,undefined,'zoe-display')
    assert.equal(d.problem,null)
    const s=select(D.selectInput(d,r.market,NOW))
    assert.deepEqual([s.scout.length,s.pending.length],conflict?[0,1]:[result==='eligible'?1:0,0])
  }
})
