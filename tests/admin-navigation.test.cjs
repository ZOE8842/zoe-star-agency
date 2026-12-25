const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup: render } = require("react-dom/server");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const admin = path.join(root, "app/portal/admin");
function page(name, modules = {}) {
  const fileName = path.join(admin, name);
  const src = fs.readFileSync(fileName, "utf8");
  const { outputText } = ts.transpileModule(src, { fileName, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } });
  const result = {};
  const imports = {
    "next/link": { __esModule: true, default: ({prefetch, ...props}) => React.createElement("a", props) },
    "react/jsx-runtime": require("react/jsx-runtime"),
    ...modules,
  };
  new Function("exports", "require", outputText)(result, k => {
    assert.ok(k in imports, k);
    return imports[k];
  });
  return result;
}

for (const kind of ["empty", "failed", "not_connected", "ok"]) {
  test("Heute: LIVE hat ein Ziel oder ist deaktiviert bei " + kind, () => {
    const { HeuteView } = page("heute/HeuteView.tsx", {
      "@/lib/backstage/overview-parse": load(path.join(root, "lib/backstage/overview-parse.ts")),
    });
    const stamp = "2026-12-25T10:00:00Z";
    const state = { kind, message: "Test", rows: [{
      scraped_at: stamp, imported_at: stamp, metrics_status: "missing", live_status: "unknown", live_now: [],
    }] };
    const html = render(React.createElement(HeuteView, {
      region: "FR", states: { FR: state, DE: { kind: "empty" } }, nowMs: Date.parse(stamp),
    }));
    assert.equal(html.includes('href="#live"'), kind === "ok");
    assert.equal(html.includes('id="live"'), kind === "ok");
    if (kind !== "ok") assert.match(html, /aria-disabled="true"[^>]*>LIVE/);
  });
}

test("Ticketkachel und Alle verweisen auf die passende Adminliste", () => {
  const src = fs.readFileSync(path.join(admin, "page.tsx"), "utf8");
  assert.ok(/admin\.stat_tickets_open[^\n]*href="\/portal\/admin\/tickets\?status=offen"/.test(src));
  assert.ok(/admin\.recent_tickets[\s\S]{0,180}href="\/portal\/admin\/tickets"/.test(src));
});

async function tickets(params, { denied, failure, size = 1 } = {}) {
  const calls = [];
  const db = {
    from(table) { assert.equal(table, "support_tickets"); return this; },
    select(fields) { assert.doesNotMatch(fields, /body|\*/); return this; },
    in(key, values) { calls.push([key, values]); return this; },
    order() { return this; },
    async range(lo, hi) {
      calls.push([lo, hi]);
      if (failure) return { error: { message: "internal" }, data: null };
      return { data: Array.from({ length: size }, (_, i) => ({
        id: String(i), subject: "Beispiel " + i, status: "open", created_at: "2026-12-25T10:00:00Z",
      })), error: null };
    },
  };
  const { default: Tickets } = page("tickets/page.tsx", {
    "@/lib/supabase/auth-helpers": { requireAdmin: async () => {
      if (denied) throw Error("redirect");
      return { supabase: db };
    } },
  });
  return { html: render(await Tickets({ searchParams: Promise.resolve(params) })), calls };
}
test("Tickets: nur Admins, offene und laufende Anfragen, Filter bleibt beim Blaettern", async () => {
  await assert.rejects(tickets({}, { denied: true }), /redirect/);
  const { html, calls } = await tickets({ status: "offen", seite: "2" }, { size: 26 });
  assert.deepEqual(calls, [["status", ["open", "in_progress"]], [25, 50]]);
  assert.ok(html.includes("Beispiel 24") && !html.includes("Beispiel 25"));
  assert.ok(html.includes("status=offen&amp;seite=3"));
});
test("Tickets: alle Status, ungueltige Seite und Fehler getrennt von leer", async () => {
  const { html, calls } = await tickets({ seite: "-3" }, { failure: true });
  assert.deepEqual(calls, [[0, 25]]);
  assert.match(html, /nicht geladen/);
  assert.doesNotMatch(html, /internal|Keine Anfragen/);
  assert.match((await tickets({}, { size: 0 })).html, /Keine Anfragen/);
});
