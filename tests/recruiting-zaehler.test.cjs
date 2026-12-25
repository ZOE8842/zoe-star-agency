// Isolierte Leseantworten. Zwischen LIVE-Abruf und Trefferliste kann sich der Stand aendern.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const { loadCentral } = load(path.join(root, "lib/recruiting/data.ts"));
const now = Date.parse("2026-12-25T10:00:00Z");
const stamp = new Date(now - 60000).toISOString();

// Echte serverseitige Darstellung mit isolierten Daten und inaktiven Client-Elementen.
function renderCentral(view) {
  const ts = require("typescript");
  const React = require("react");
  const fileName = path.join(root, "app/portal/admin/scouting/page.tsx");
  const src = require("node:fs").readFileSync(fileName, "utf8") + "\nexport { Central };";
  const { outputText } = ts.transpileModule(src, { fileName, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } });
  const modules = {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { __esModule: true, default: ({ href, children }) => React.createElement("a", { href }, children) },
    "./client": { AutoRefresh: () => null, SeenButton: () => null, WatchlistPanel: ({ items }) => "Liste " + items.length },
  };
  const mod = {};
  new Function("exports", "require", outputText)(mod, k =>
    modules[k] ?? (k.startsWith("@/lib/recruiting/") || k === "@/lib/live/view" ? load(k) : {}));
  return require("react-dom/server").renderToStaticMarkup(React.createElement(mod.Central, { view, status: null }));
}

test("Scouting gerendert: unbekannte Summen lassen Eintraege sichtbar", async () => {
  const html = renderCentral(await central({ count: null }));
  assert.match(html, /Anzahl unbekannt/);
  assert.match(html, /@test0/);
  assert.match(html, /scouting\/example/);
  assert.match(html, /Liste 1/);
  assert.match(html, /Gesamtzahl unbekannt/);
  assert.doesNotMatch(html, /Alle 0|Alle null/);
});
test("Scouting gerendert: echte Null und begrenzte Trefferliste", async () => {
  const empty = renderCentral(await central({ count: 0, rows: 0 }));
  assert.match(empty, /Bestätigte Treffer<\/p><p[^>]*>0<\/p>/);
  assert.doesNotMatch(empty, /Anzahl unbekannt|Gesamtzahl unbekannt|@test/);
  const full = renderCentral(await central({ count: 217, rows: 217 }));
  assert.match(full, /17 weitere ungesehene Treffer/);
  assert.doesNotMatch(full, /@test200/);
});

function central({ count, rows = 1, previous = 0, rejectTable, failedCount = false, overlap = false, calls = [] }) {
  const sb = { from(table) {
    let opts, seen, status, since, limit;
    const query = new Proxy({}, { get(_, key) {
      if (key === "then") return (resolve, reject) => {
        if (table === rejectTable) return reject(new Error("synthetic read failure"));
        if (failedCount && table === "recruit_profiles" && opts?.head && status === "review")
          return resolve({ data: null, count: null, error: { code: "TEST" } });
        let data = [], total = 0;
        if (table === "live_source_health")
          data = [{ market: "DE", service: "scout_feed", state: "ok", last_success_at: stamp, reported_at: stamp }];
        if (table === "live_alert_settings") data = { armed_at: stamp };
        if (table === "live_alerts") {
          calls.push({ head: !!opts?.head, seen, limit, since, count: opts?.count });
          if (opts?.head) total = previous;
          else {
            const alerts = Array.from({ length: rows }, (_, id) => ({
              id, creator_id: "creator" + id, handle: "test" + id, seen_at: null, created_at: stamp,
            }));
            alerts.push({ id: -1, seen_at: null, created_at: new Date(now - 86400001).toISOString() });
            if (overlap) for (const id of [0, 7]) alerts.push({ id, seen_at: stamp, created_at: stamp });
            data = alerts.filter(a => (a.seen_at !== null) === seen && a.created_at >= since).slice(0, limit);
            total = opts?.count === "exact" ? count : null;
          }
        }
        if (table === "recruit_profiles") {
          if (opts?.head) total = status === "review" ? count : 0;
          else if (rows) data = [{ creator_id: "example", status: "review", updated_at: stamp }];
        }
        if (table === "recruit_watchlist") {
          total = count;
          if (rows) data = [{ id: 1, supporter_id: "supporter_example", active: true, activated_at: stamp }];
        }
        resolve({ data, count: total, error: null });
      };
      return (col, arg) => {
        if (key === "select") opts = arg;
        if (key === "is" && col === "seen_at" && arg === null) seen = false;
        if (key === "not" && col === "seen_at") seen = true;
        if (key === "gte" && col === "created_at") since = arg;
        if (key === "limit") limit = col;
        if (key === "eq" && col === "status") status = arg;
        return query;
      };
    } });
    return query;
  } };
  return loadCentral(sb, now, null);
}

for (const [rejectTable, affected] of [
  ["recruit_profiles", ["profiles"]],
  ["recruit_watchlist", ["watchlist"]],
  ["live_rooms", ["alerts", "openChecks"]],
  ["live_alerts", ["alerts"]],
]) test("Scouting: Teilabruf abgebrochen bei " + rejectTable, async () => {
  const view = await central({ count: 1, rejectTable });
  for (const name of ["profiles", "watchlist", "alerts", "openChecks"])
    assert.equal(view[name].state, affected.includes(name) ? "error" : "ok", name);
});
test("Scouting: lesbare Akte trotz ausgefallenem Statuszaehler", async () => {
  const v = await central({ count: 1, failedCount: true });
  assert.equal(v.profiles.state, "ok");
  assert.equal(v.profiles.data.list.length, 1);
  assert.equal(v.profiles.data.counts.review, null);
  assert.equal(v.profiles.data.total, null);
});
test("Scouting: beim Wechsel nach gesehen erscheint jeder Alarm nur einmal", async () => {
  const v = await central({ count: 1, overlap: true });
  assert.deepEqual(v.alerts.data.map(a => a.id), [0, 7]);
  assert.equal(v.alertsUnseen, 1);
});

test("Scouting: neue Treffer zwischen den Abrufen und mehr als 200 Treffer", async () => {
  const calls = [];
  const v = await central({ count: 217, rows: 217, calls });
  const since = new Date(now - 86400000).toISOString();
  assert.deepEqual(calls, [
    { head: false, seen: false, limit: 200, since, count: "exact" },
    { head: false, seen: true, limit: 20, since, count: undefined },
  ]);
  assert.equal(v.alerts.state, "ok");
  assert.equal(v.alerts.data.length, 200);
  assert.equal(v.alertsUnseen, 217);
  assert.equal(v.profiles.data.total, 217);
  assert.equal(v.watchlist.data.total, 217);
});
test("Scouting: bestaetigte Null ersetzt den alten Stand", async () => {
  const v = await central({ count: 0, rows: 0, previous: 2 });
  assert.equal(v.alertsUnseen, 0);
  assert.equal(v.profiles.data.total, 0);
  assert.equal(v.watchlist.data.total, 0);
});
for (const count of [null, 0, -1, 1.5]) {
  test("Scouting: fehlender oder unplausibler Zaehler bei vorhandener Zeile: " + count, async () => {
    const v = await central({ count });
    assert.equal(v.alerts.data.length, 1);
    assert.equal(v.alertsUnseen, null);
    assert.equal(v.profiles.data.list.length, 1);
    assert.equal(v.profiles.data.counts.review, null);
    assert.equal(v.profiles.data.counts.archived, 0);
    assert.equal(v.profiles.data.total, null);
    assert.equal(v.watchlist.data.list.length, 1);
    assert.equal(v.watchlist.data.total, null);
  });
}
