// Tests der Projekt-Anbindung ZOE Scout 1.1 (lib/scout/project-bindings.ts,
// lib/scout/db-snapshot.ts, app/portal/admin/scout/actions.ts).
// Laedt die ECHTEN .ts-Dateien (Node 24 Type-Stripping). Ersetzt wird nur
// @/lib/supabase/auth-helpers (requireAdmin liefert eine Fake-Sitzung).
// Kein Netz, keine Datenbank. Aufruf: node --test tests/scout-bindings.test.mjs

import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { resolve as pathResolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = pathResolve(dirname(fileURLToPath(import.meta.url)), "..");
const STUBS = {
  "@/lib/supabase/auth-helpers":
    "export async function requireAdmin(){ globalThis.__auth.calls++; const a=globalThis.__auth; if(a.redirect) throw new Error('NEXT_REDIRECT'); return { supabase: a.sb, user: a.user, profile: { id: a.user?.id, role: 'admin' } }; }",
};
function file(base) {
  if (/\.[cm]?[jt]sx?$/.test(base)) return existsSync(base) ? base : null;
  for (const ext of [".ts", ".tsx", "/index.ts"]) if (existsSync(base + ext)) return base + ext;
  return null;
}
registerHooks({
  resolve(specifier, context, next) {
    if (STUBS[specifier]) return { url: "stub:" + specifier, shortCircuit: true };
    let base = null;
    if (specifier.startsWith("@/")) base = pathResolve(root, specifier.slice(2));
    else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      base = pathResolve(dirname(fileURLToPath(context.parentURL)), specifier);
    }
    const f = base && file(base);
    if (f) return { url: pathToFileURL(f).href, shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith("stub:")) return { format: "module", source: STUBS[url.slice(5)], shortCircuit: true };
    return next(url, context);
  },
});

const { requireNesip, loadScoutSnapshot } = await import("../lib/scout/project-bindings.ts");
const { buildDbSnapshot } = await import("../lib/scout/db-snapshot.ts");
const { createScout } = await import("../lib/scout/scout.mjs");

// ── Fake-Supabase: Ergebnis je Tabelle, Aufrufe werden protokolliert ──────
// Tabelle "live_rooms#team" = Abfrage der Team-Zuordnung (select "creator_id,handle,market").
// countDelta simuliert serverseitiges Abschneiden (Gesamtzahl groesser als gelieferte Zeilen).
function fakeSb({ tables = {}, allowed = true, rpcError = false, countDelta = {} } = {}) {
  const calls = [];
  // A1: PostgREST-Nachbildung mit max-rows 1000 und range(from, to) (seitenweises Lesen)
  const MAX_ROWS = 1000;
  const chain = (name, resolve) => {
    let select = "";
    let range = null;
    let gt = null, order = null, limit = null;   // A1-Nacharbeit: Keyset (gt + order + limit)
    let team = false;
    const b = new Proxy(function () {}, {
      get(_t, p) {
        if (p === "then") return (res, rej) => Promise.resolve(resolve(select, range, { gt, order, limit, team })).then(res, rej);
        return (...args) => {
          if (p === "select") select = args[0];
          if (p === "range") range = args;
          if (p === "gt") gt = args;
          if (p === "eq" && args[0] === "is_team" && args[1] === true) team = true;
          if (p === "order") order = order ?? args[0];
          if (p === "limit") limit = args[0];
          calls.push(`${name}.${String(p)}(${args.map((a) => JSON.stringify(a)).join(",")})`);
          return b;
        };
      },
    });
    return b;
  };
  return {
    calls,
    from(name) {
      calls.push("from:" + name);
      return chain(name, (select, range, ks) => {
        const key = name === "live_rooms" && (ks.team || /^(id,)?creator_id,handle,market/.test(select)) ? "live_rooms#team" : name;
        const t = tables[key];
        if (t?.error) return { data: null, error: t.error, count: null };
        // fehlende id ergaenzen (fortlaufend, gleich lange Zeichenketten = Sortierung wie in der DB)
        let all = (t ?? []).map((r, i) => (r.id == null ? { ...r, id: "id" + String(i).padStart(8, "0") } : r));
        if (ks.order && !range) {
          const col = ks.order;
          all = [...all].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0));
          if (ks.gt) all = all.filter((r) => String(r[ks.gt[0]]) > ks.gt[1]);
          const data = all.slice(0, Math.min(ks.limit ?? MAX_ROWS, MAX_ROWS));
          return { data, error: null, count: null };
        }
        const from = range ? range[0] : 0, to = range ? range[1] : all.length - 1;
        const data = all.slice(from, Math.min(to + 1, from + MAX_ROWS));
        return { data, error: null, count: all.length + (countDelta[key] ?? 0) };
      });
    },
    rpc(name) {
      calls.push("rpc:" + name);
      if (name !== "portal_is_allowed_admin") throw new Error("unerwarteter RPC " + name);
      return chain(name, () => (rpcError ? { data: null, error: { message: "x" } } : { data: allowed, error: null }));
    },
  };
}
function session(sb, user = { id: "admin-uuid" }) {
  globalThis.__auth = { sb, user, calls: 0, redirect: false };
  return globalThis.__auth;
}

const NOW = Date.now();
const OPTS = { now: NOW, liveMs: 360_000 };
const iso = (dt) => new Date(NOW - dt).toISOString();
const room = (patch = {}) => ({
  market: "DE", room_id: "7400000000000000001", handle: "anna.live", handle_seen_at: iso(60_000), creator_id: "sid_anna",
  started_at: iso(600_000), status: "live", status_at: iso(30_000), in_master: true, is_team: false,
  viewers_now: 40, viewers_total: 300, likes_total: "120", diamonds_session: 50, measured_at: iso(30_000), source: "scout_feed", ...patch,
});
const goodTables = () => ({
  live_rooms: [room()],
  live_room_metrics: [],
  live_eligibility_checks: [],
  live_decisions: [],
  live_team_backstage: [{ market: "DE", scraped_at: iso(600_000), live_now: [] }],
  live_source_health: [{ service: "scout_feed", market: "ALL", state: "ok", last_success_at: iso(20_000) }],
});

// ── requireNesip ────────────────────────────────────────────────────────────

test("requireNesip: jede Anfrage neu geprueft, kein Cache, keine feste ID", async () => {
  const sb = fakeSb();
  const a = session(sb, { id: "uuid-1" });
  assert.deepEqual(await requireNesip(), { id: "uuid-1", isAllowedAdmin: true });
  assert.deepEqual(await requireNesip(), { id: "uuid-1", isAllowedAdmin: true });
  assert.equal(a.calls, 2);
  assert.equal(sb.calls.filter((c) => c === "rpc:portal_is_allowed_admin").length, 2);
  session(fakeSb({ allowed: false }));
  assert.equal(await requireNesip(), null);
  session(fakeSb({ rpcError: true }));
  assert.equal(await requireNesip(), null);
  session(fakeSb(), null);
  assert.equal(await requireNesip(), null);
  globalThis.__auth.redirect = true;
  await assert.rejects(requireNesip()); // Nicht-Admin: requireAdmin leitet um
});

test("Ohne Freigabe kein Datenzugriff (Abfrage ueber createScout wie actions.ts)", async () => {
  const sb = fakeSb({ allowed: false, tables: goodTables() });
  session(sb);
  const svc = createScout({ requireAdmin: requireNesip, load: loadScoutSnapshot });
  await assert.rejects(svc.query({ market: "DE", view: "live" }), /Kein Zugriff/);
  assert.equal(sb.calls.some((c) => c.startsWith("from:")), false);
  await assert.rejects(svc.decide({ id: "sid_anna", state: "off", version: 0, market: "DE" }));
});

// ── loadScoutSnapshot ───────────────────────────────────────────────────────

test("loadScoutSnapshot: liest nur 0068-Tabellen mit Sitzung, Markt gefiltert, Grenzen gesetzt", async () => {
  const sb = fakeSb({ tables: goodTables() });
  session(sb);
  const s = await loadScoutSnapshot({ actor: "admin-uuid", market: "DE" });
  assert.equal(s.complete, true);
  assert.equal(s.profiles.length, 1);
  assert.equal(s.rooms[0].likes, 120); // bigint als String
  // A1-Nacharbeit: Keyset liest je Tabelle bis zur ersten leeren Seite (mehrere from-Aufrufe)
  const tables = [...new Set(sb.calls.filter((c) => c.startsWith("from:")).map((c) => c.slice(5)))].sort();
  assert.deepEqual(tables, ["live_decisions", "live_eligibility_checks", "live_room_metrics", "live_rooms", "live_source_health", "live_team_backstage"]);
  assert(sb.calls.some((c) => c === 'live_rooms.eq("is_team",true)'));
  // exakte Gesamtzahl nur noch fuer die kleinen Einzelabfragen; Keyset prueft Schluessel statt Zahl
  assert.equal(sb.calls.filter((c) => /\.select\(.*\{"count":"exact"\}\)$/.test(c)).length, 2);
  for (const t of ["live_rooms", "live_room_metrics", "live_eligibility_checks"]) assert(sb.calls.some((c) => c === `${t}.order("id")`), t);
  assert(sb.calls.some((c) => c === 'live_room_metrics.eq("market","DE")'));
  // A1-Nacharbeit: Keyset nach dem Primaerschluessel statt Offset-Seiten
  assert(sb.calls.some((c) => c === 'live_decisions.order("creator_id")'));
  assert(sb.calls.some((c) => c === 'live_decisions.limit(1000)'));
  // nur Lesen: keine insert/update/upsert/delete/rpc ausser Admin-Pruefung
  assert.equal(sb.calls.some((c) => /\.(insert|update|upsert|delete)\(/.test(c)), false);
  assert.deepEqual(sb.calls.filter((c) => c.startsWith("rpc:")), ["rpc:portal_is_allowed_admin"]);
  // Ende-zu-Ende: offen, nicht frei (keine Pruefung)
  const svc = createScout({ requireAdmin: requireNesip, load: loadScoutSnapshot });
  const r = await svc.query({ market: "DE", view: "live" });
  assert.deepEqual([r.sourceOK, r.counts.master, r.counts.pending, r.counts.live, r.readOnly], [true, 1, 1, 0, true]);
});

test("loadScoutSnapshot: Fehler, fehlende Tabelle, abgeschnittener Stand, fremde Sitzung → Abbruch", async () => {
  for (const [name, patch] of [
    ["live_decisions", { error: { code: "42P01", message: "relation does not exist" } }],
    ["live_rooms", { error: { message: "timeout" } }],
    ["live_eligibility_checks", { error: { code: "PGRST205", message: "x" } }],
  ]) {
    session(fakeSb({ tables: { ...goodTables(), [name]: patch } }));
    await assert.rejects(loadScoutSnapshot({ actor: "admin-uuid", market: "DE" }), /Lesen fehlgeschlagen/);
  }
  session(fakeSb({ tables: { ...goodTables(), live_decisions: Array.from({ length: 5001 }, (_, i) => ({ creator_id: "c" + i, state: "red", version: 1 })) } }));
  await assert.rejects(loadScoutSnapshot({ actor: "admin-uuid", market: "DE" }), /unvollständig/);
  // A1-Nacharbeit (Keyset): doppelter oder fehlender Schluessel -> kein Stand (statt Zaehlvergleich)
  session(fakeSb({ tables: { ...goodTables(), live_decisions: [{ creator_id: "c1", state: "red", version: 1 }, { creator_id: "c1", state: "red", version: 1 }] } }));
  await assert.rejects(loadScoutSnapshot({ actor: "admin-uuid", market: "DE" }), /unvollständig/);
  session(fakeSb({ tables: { ...goodTables(), "live_rooms#team": [{ id: "x1", creator_id: "a", handle: "a", market: "DE", room_id: "1" }, { id: "x1", creator_id: "b", handle: "b", market: "DE", room_id: "2" }] } }));
  await assert.rejects(loadScoutSnapshot({ actor: "admin-uuid", market: "DE" }), /unvollständig/);
  session(fakeSb({ tables: goodTables() }), { id: "jemand-anders" });
  await assert.rejects(loadScoutSnapshot({ actor: "admin-uuid", market: "DE" }), /Kein Zugriff/);
  session(fakeSb({ tables: goodTables(), allowed: false }));
  await assert.rejects(loadScoutSnapshot({ actor: "admin-uuid", market: "DE" }), /Kein Zugriff/);
  session(fakeSb({ tables: goodTables() }));
  await assert.rejects(loadScoutSnapshot({ actor: "admin-uuid", market: "GB" }));
});

// ── Abbildung buildDbSnapshot ───────────────────────────────────────────────

test("Abbildung: Entscheidungen, Pruefung, Quellen, eigene Creator mit Vorrang", () => {
  const rows = {
    ...goodTables(),
    live_rooms: undefined,
    rooms: [
      room(),
      room({ creator_id: "sid_test", handle: "tester", room_id: "2", source: "test" }),
      room({ creator_id: "sid_end", handle: "ended", room_id: "3", status: "ended" }),
      room({ creator_id: "sid_team", handle: "team.de", room_id: "4", is_team: true, in_master: false }),
      room({ creator_id: "sid_team", handle: "team.de", room_id: "5", market: "FR" }), // Team in DE, im FR-Feed
      room({ creator_id: "sid_fr", handle: "fr.one", room_id: "6", market: "FR" }),
      room({ creator_id: "sid_h", handle: "team.fr", room_id: "7" }), // Handle eines FR-Teammitglieds
      room({ creator_id: "sid_old_team", handle: "old.team", room_id: "8" }), // altes Teammitglied, frische Masterzeile
    ],
    metrics: [{ market: "DE", room_id: "7400000000000000001", measured_at: iso(5_000), source: "room_ws", viewers_now: 77, viewers_total: null, likes_total: null, diamonds_session: 99 }],
    checks: [
      { market: "DE", creator_id: "sid_anna", room_id: "7400000000000000001", result: "eligible", checked_at: iso(10_000) },
      { market: "DE", creator_id: "sid_end", room_id: null, result: "eligible", checked_at: iso(10_000) },
    ],
    // Team-Zuordnung ausserhalb des Raumfensters (nur hier bekannt)
    teamIds: [{ creator_id: "sid_old_team", handle: "old.team", market: "FR" }],
    decisions: [{ creator_id: "sid_end", state: "red", version: 3 }, { creator_id: "sid_x", state: "green", version: 1 }, { creator_id: "sid_y", state: "withdrawn", version: 2 }],
    team: [
      { market: "DE", scraped_at: iso(600_000), live_now: [{ handle: "team.de", diamonds: 10 }, { handle: "solo", diamonds: null }] },
      { market: "FR", scraped_at: iso(600_000), live_now: [{ handle: "team.fr", diamonds: 1 }] },
    ],
    health: [{ service: "scout_feed", market: "DE", state: "degraded", last_success_at: iso(20_000) }],
  };
  const de = buildDbSnapshot("DE", rows, OPTS);
  const ids = (list) => list.map((p) => p.sec_uid).sort();
  assert.deepEqual(ids(de.profiles.filter((p) => p.own)), ["bs:DE:solo", "sid_team"]);
  assert.deepEqual(ids(de.profiles.filter((p) => !p.own)), ["sid_anna", "sid_end"]); // test-Quelle und Team-Handle FR raus
  assert.deepEqual(de.decisions, [{ sec_uid: "sid_end", version: 3, state: "off" }, { sec_uid: "sid_x", version: 1, state: "mine" }, { sec_uid: "sid_y", version: 2, state: "active" }]);
  // ohne Raum-ID: Pruefung bleibt (entkraeftet aeltere), passt aber zu keinem Raum
  assert.deepEqual(de.checks.map((c) => [c.free, c.room_id]), [[true, "7400000000000000001"], [true, ""]]);
  assert.equal(de.profiles.some((p) => p.sec_uid === "sid_old_team"), false);
  const anna = de.rooms.find((r) => r.sec_uid === "sid_anna");
  // juengere Messung ersetzt den ganzen Satz; dort fehlende Kennzahlen bleiben leer (kein Mischen von Zeitpunkten)
  // 7.1.9 (25.12.): room_ws-Diamanten sind hochgerechnet, daher unbekannt statt 99
  assert.deepEqual([anna.eyes, anna.diamonds, anna.views], [77, undefined, undefined]);
  assert.equal(de.rooms.find((r) => r.sec_uid === "sid_end").live, false);
  assert.equal(de.rooms.some((r) => r.source === "feed" && r.sec_uid === "sid_team"), false);
  assert.deepEqual(de.feed.ok, false); // degraded ist kein ok
  const fr = buildDbSnapshot("FR", rows, OPTS);
  assert.deepEqual(ids(fr.profiles.filter((p) => !p.own)), ["sid_fr"]); // sid_team (Team DE) nicht im FR-Scouting
  assert.equal(fr.feed.ok, false); // keine FR- oder ALL-Zeile
  assert.throws(() => buildDbSnapshot("DE", { ...rows, decisions: [{ creator_id: "a", state: "maybe", version: 1 }] }, OPTS), /Entscheidung/);
  assert.throws(() => buildDbSnapshot("DE", rows), /Zeitgrenze/);
});

// ── Codex-Gate P2 (19.12.): Entscheidungen vollstaendig, Messwerte mit Altersgrenze ──

test("Entscheidungen ausserhalb des Raumfensters bleiben in Auswahl/Deaktiviert, Umfang beschriftet", async () => {
  const tables = {
    ...goodTables(),
    live_decisions: [
      { creator_id: "sid_mine", state: "green", version: 2, handle: "mine.one", market: "DE" },
      { creator_id: "sid_off", state: "red", version: 5, handle: "off.one", market: "DE" },
      { creator_id: "sid_fr_off", state: "red", version: 1, handle: "fr.off", market: "FR" },
      { creator_id: "sid_back", state: "withdrawn", version: 3, handle: "back.one", market: "DE" },
    ],
  };
  session(fakeSb({ tables }));
  const svc = createScout({ requireAdmin: requireNesip, load: loadScoutSnapshot });
  const q = (view) => svc.query({ market: "DE", view });
  const [mine, off, master] = [await q("mine"), await q("off"), await q("master")];
  assert.deepEqual(mine.items.map((p) => [p.id, p.version]), [["sid_mine", 2]]);
  assert.deepEqual(off.items.map((p) => p.id), ["sid_off"]);
  assert.equal(mine.counts.mine, 1);
  assert.equal(mine.counts.off, 1); // FR-Entscheidung zaehlt nur im FR-Markt
  assert.deepEqual(master.items.map((p) => p.id), ["sid_anna"]); // zurueckgenommen + nicht gesichtet: kein Profil
  assert.equal(master.scope, "gesichtet in den letzten 6 h");
  // ausserdem: ausgeschlossene bleiben auch bei frischer Sichtung aus dem Scouting
  session(fakeSb({ tables: { ...tables, live_rooms: [room(), room({ creator_id: "sid_off", handle: "off.one", room_id: "9" })] } }));
  const live = await createScout({ requireAdmin: requireNesip, load: loadScoutSnapshot }).query({ market: "DE", view: "live" });
  assert.deepEqual([live.counts.pending, live.counts.off], [1, 1]);
});

test("Messwerte nur, wenn hoechstens liveMs alt und vom selben Raum", () => {
  const rows = (roomPatch, metrics) => ({ rooms: [room(roomPatch)], metrics, checks: [], decisions: [], team: [], health: [] });
  const metric = (patch) => ({ market: "DE", room_id: "7400000000000000001", measured_at: iso(10_000), source: "room_ws", viewers_now: 70, viewers_total: 700, likes_total: 7, diamonds_session: 77, ...patch });
  const eyes = (r) => buildDbSnapshot("DE", r, OPTS).rooms[0].eyes;
  assert.equal(eyes(rows({ measured_at: iso(30_000) }, [])), 40); // Raumzeile frisch
  assert.equal(eyes(rows({ measured_at: iso(400_000) }, [])), undefined); // Raumzeile zu alt, Status trotzdem frisch
  assert.equal(eyes(rows({ measured_at: iso(400_000) }, [metric()])), 70); // juengere Messung desselben Raums
  assert.equal(eyes(rows({ measured_at: iso(400_000) }, [metric({ measured_at: iso(380_000) })])), undefined); // beide zu alt
  assert.equal(eyes(rows({ measured_at: iso(400_000) }, [metric({ room_id: "999" })])), undefined); // anderer Raum
  assert.equal(eyes(rows({ measured_at: null }, [])), undefined); // ohne Zeitstempel unbekannt
  assert.equal(eyes(rows({ measured_at: new Date(NOW + 3_600_000).toISOString() }, [])), undefined); // Zukunft
  const d = buildDbSnapshot("DE", rows({ measured_at: iso(400_000) }, []), OPTS).rooms[0];
  assert.deepEqual([d.diamonds, d.likes, d.views], [undefined, undefined, undefined]);
});

test("LIVE-Frist 360 s ist Standard im Binding (Entscheidung Nesip)", async () => {
  const { SCOUT_TTL, LIVE_MS } = await import("../lib/scout/config.ts");
  assert.equal(LIVE_MS, 360_000);
  assert.equal(SCOUT_TTL.liveMs, 360_000);
  assert.equal(SCOUT_TTL.teamMs, 75 * 60_000);
  // Raum 5 min nach der Sichtung: mit dem Binding-Wert noch offen, mit dem Paketwert 90 s nicht mehr
  const tables = { ...goodTables(), live_rooms: [room({ status_at: iso(300_000), measured_at: iso(300_000) })] };
  session(fakeSb({ tables }));
  const withBinding = await createScout({ requireAdmin: requireNesip, load: loadScoutSnapshot, ttl: SCOUT_TTL }).query({ market: "DE", view: "live" });
  session(fakeSb({ tables }));
  const withPackage = await createScout({ requireAdmin: requireNesip, load: loadScoutSnapshot }).query({ market: "DE", view: "live" });
  assert.deepEqual([withBinding.counts.pending, withPackage.counts.pending], [1, 0]);
});

// ── Scout-Fenster (feat/feed-fenster, 20.12.2026) ──
test("Scout aus Datenbank: ausserhalb des Fensters meldet der Feed outside_window, sonst wie bisher", () => {
  const rows = { rooms: [], metrics: [], checks: [], decisions: [], team: [],
    health: [{ service: "scout_feed", market: "DE", state: "unknown", last_success_at: iso(20_000) }] };
  const quiet = buildDbSnapshot("DE", rows, { ...OPTS, feedQuiet: true });
  assert.equal(quiet.feed.state, "outside_window");
  assert.equal(quiet.feed.ok, false); // bleibt "nicht ok", nur die Begruendung aendert sich
  const normal = buildDbSnapshot("DE", rows, OPTS);
  assert.equal(normal.feed.state, undefined); // im Fenster: Ausfall wie bisher ("Stand fehlt")
});

test("Scout aus Datenbank, Codex P2: Anlaufzeit getrennt von der naechsten Fensterzeit", () => {
  const rows = { rooms: [], metrics: [], checks: [], decisions: [], team: [],
    health: [{ service: "scout_feed", market: "DE", state: "unknown", last_success_at: iso(20_000) }] };
  const anlauf = buildDbSnapshot("DE", rows, { ...OPTS, feedQuiet: true, feedSinceAt: 1_700_000_000_000, feedNextAt: 1_700_000_900_000 });
  assert.equal(anlauf.feed.since, 1_700_000_000_000);
  assert.equal(anlauf.feed.next, undefined); // im laufenden Fenster keine naechste Zeit
  const aussen = buildDbSnapshot("DE", rows, { ...OPTS, feedQuiet: true, feedNextAt: 1_700_000_900_000 });
  assert.equal(aussen.feed.next, 1_700_000_900_000);
  assert.equal(aussen.feed.since, undefined);
});
