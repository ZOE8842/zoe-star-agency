// A1 Ende-zu-Ende (Kopie des Harness aus scout-bindings): Projekt-Anbindung ZOE Scout 1.1 (lib/scout/project-bindings.ts,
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


import { readFileSync } from "node:fs";
import vm from "node:vm";

// Realistische Menge wie Produktion 25.12. (nur gelesen): 3.395 Raeume in 6 h, 3.641 Messwerte in 2 h,
// dazu neue Kandidaten, Backstage-Vorschlaege, Raumverbindung ohne Diamanten, eigene Creator.
function grosseTabellen() {
  const rooms = Array.from({ length: 3395 }, (_, i) => room({
    market: i % 7 ? "DE" : "FR", room_id: String(7400000000000000000n + BigInt(i)), handle: "h" + i, creator_id: "sid_" + i,
    in_master: i % 5 === 0, is_team: i % 97 === 0, status_at: iso(30_000 + (i % 300) * 1000),
    source: i % 11 === 0 ? "room_ws" : "scout_feed", diamonds_session: i % 11 === 0 ? undefined : 10,
    labels: i % 5 === 0 ? [] : i % 3 ? ["neu"] : ["backstage"],
  }));
  const metrics = Array.from({ length: 3641 }, (_, i) => ({ market: "DE", room_id: String(7400000000000000000n + BigInt(i % 3000)),
    measured_at: iso(10_000 + i * 1000), source: i % 2 ? "scout_feed" : "room_ws", viewers_now: i % 50, viewers_total: null, likes_total: null, diamonds_session: null }));
  const checks = Array.from({ length: 255 }, (_, i) => ({ market: "DE", creator_id: "sid_" + (i * 7), room_id: String(7400000000000000000n + BigInt(i * 7)),
    result: i % 2 ? "eligible" : "not_eligible", checked_at: iso(20_000 + i * 1000), source: "backstage_pruefdienst" }));
  return { ...goodTables(), live_rooms: rooms, "live_rooms#team": rooms.filter((r) => r.is_team).map((r) => ({ creator_id: r.creator_id, handle: r.handle, market: r.market, room_id: r.room_id })),
    live_room_metrics: metrics, live_eligibility_checks: checks };
}

test("A1: 3.395 Raeume / 3.641 Messwerte bei max-rows 1000 werden vollstaendig gelesen und angezeigt", async () => {
  session(fakeSb({ tables: grosseTabellen() }));
  const s = await loadScoutSnapshot({ actor: "admin-uuid", market: "DE" });
  assert.equal(s.complete, true);
  const svc = createScout({ requireAdmin: requireNesip, load: loadScoutSnapshot });
  for (const view of ["live", "master", "mine", "off", "own"]) {
    session(fakeSb({ tables: grosseTabellen() }));
    const r = await svc.query({ market: "DE", view });
    assert.equal(r.sourceOK, true, view);
  }
  // Anzeige im ausgelieferten Bundle (wie im Browser, Breite spielt fuer den Code keine Rolle):
  // die Antwort darf das Zeichnen nicht abbrechen (sonst catch -> "Daten konnten nicht geladen werden")
  session(fakeSb({ tables: grosseTabellen() }));
  const res = await svc.query({ market: "DE", view: "live" });
  const nodes = {}, loads = [];
  const store = new Map();
  const localStorage = { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) };
  const win = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, scrollTo() {}, sessionStorage: localStorage, location: { assign() {}, pathname: "/portal/admin/scout", hash: "" } };
  function node() { return { after() {}, classList: { toggle() {}, remove() {} }, dataset: {}, events: {}, querySelector: (k) => nodes[k] ??= node(), querySelectorAll: () => [], contains: () => true, addEventListener(k, f) { this.events[k] = f }, removeEventListener() {}, setAttribute(k, v) { this[k] = v }, showModal() { this.open = true }, close() { this.open = false } } }
  const root = node();
  const ctx = { window: win, localStorage, AbortController, Event, setInterval: () => 1, setTimeout: () => 1, clearInterval() {}, clearTimeout() {}, console };
  vm.runInNewContext(readFileSync(new URL("../public/zoe-ui/scout-1.1.js", import.meta.url), "utf8"), ctx);
  const app = win.ZoeUI.mount({ shadowRoot: root }, { query: (q) => new Promise((resolve) => loads.push({ ...q, resolve })), decide() { throw Error("test") } }, { start: "live", market: "DE" });
  loads.at(-1).resolve(res);
  await new Promise((r) => setImmediate(r));
  assert.doesNotMatch(nodes["#body"].innerHTML, /Daten konnten nicht geladen werden/);
  app.destroy();
});

test("A1 Gegenprobe: Einzelanfrage (alter Weg) bricht bei derselben Menge mit unvollstaendig ab", async () => {
  const sb = fakeSb({ tables: grosseTabellen() });
  // ohne range: der Fake liefert wie PostgREST hoechstens 1000 Zeilen bei voller Gesamtzahl
  const r = await sb.from("live_rooms").select("market,room_id", { count: "exact" });
  assert.equal(r.data.length, 1000);
  assert.equal(r.count, 3395);
});
