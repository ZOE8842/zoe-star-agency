// Nur lokale Beispieldaten. Keine Sitzung und kein Netz.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const { outputText } = ts.transpileModule(read("app/api/zoe/leads/route.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
});
const model = require("jiti")(__filename)(path.join(root, "lib/zoe-ui/heute.ts"));
async function page({ n = 51, count = null, index = 0, run = "ok", allowed = true, missing = false, q = "", patterns = [] } = {}) {
  const stamp = "2026-12-20T08:00:00Z";
  const rows = Array.from({ length: n }, (_, i) => ({ handle: "test_" + i, last_seen_at: stamp, first_seen_at: stamp }));
  const db = {
    auth: { getUser: async () => ({ data: { user: {} } }) },
    from(table) {
      assert.ok(allowed);
      if (table === "backstage_lead_runs" && run === "throw") throw Error("offline");
      return {
        select() { return this; },
        eq(key, market) { assert.deepEqual([key, market], ["market", "FR"]); return this; },
        ilike(key, pattern) { patterns.push([key, pattern]); return this; },
        order() { return this; },
        range(a, b) { return { data: missing ? null : rows.slice(a, b + 1), count, error: null }; },
        async maybeSingle() {
          if (run === "reject") throw Error("offline");
          return { data: { full_at: "2026-12-21T08:00:00Z" }, error: run === "error" ? {} : null };
        },
      };
    },
  };
  const mod = {};
  const deps = {
    "next/server": { NextResponse: { json: (body, options) => ({ ...body, status: options.status ?? 200 }) } },
    "@/lib/supabase/server": { createClient: async () => db },
    "@/lib/live/access-once": { hasLiveAccess: async () => allowed },
    "@/lib/live/data": { isMissingRelation: () => false },
    "@/lib/zoe-ui/heute": model,
  };
  new Function("exports", "require", outputText)(mod, k => deps[k]);
  return mod.GET({ nextUrl: new URL("https://example.invalid/?market=FR&page=" + index + "&q=" + encodeURIComponent(q)) });
}
function render(data, search = "") {
  const src = read("vendor/zoe-ui/src/ui.js");
  const fragment = src.slice(src.indexOf("function leadSearchInvalid("), src.indexOf("function leadsSheet("));
  return vm.runInNewContext(fragment + "\nleadList()", {
    leadQ: { data, search }, fmt: String, esc: String, ic: () => "", berlin: String, icon: a => "[" + a + "]",
  });
}
test("Fehlende Gesamtzahl: 51 Leads bleiben auf zwei Seiten erreichbar", async () => {
  const a = await page(), b = await page({ index: 1 });
  assert.equal(a.total, null);
  assert.equal(a.items.length, 50);
  assert.equal(b.items.length, 1);
  assert.equal(b.items[0].handle, "test_50");
  assert.match(render(a), /Gesamtzahl unbekannt/);
  assert.match(render(a), /leads-next/);
  assert.doesNotMatch(render(a), /50 Leads|test_50|leads-prev/);
  assert.match(render(b), /leads-prev/);
  assert.doesNotMatch(render(b), /leads-next/);
});
test("Bei genau 50 ohne Gesamtzahl gibt es keine leere Folgeseite", async () => {
  for (const count of [null, -1, 0.1, NaN, 0]) {
    const data = await page({ n: 50, count });
    assert.equal(data.total, null);
    assert.doesNotMatch(render(data), /leads-next|0 Leads/);
  }
});
test("Bestätigte Zahlen einschließlich echter Null und letzte Seite", async () => {
  const empty = await page({ n: 0, count: 0 });
  assert.match(render(empty), /0 Leads/);
  assert.match(render(await page({ count: 51 })), /1–50 von 51.*leads-next/);
  assert.match(render(await page({ count: 51, index: 1 })), /leads-prev.*51–51 von 51/);
});
for (const run of ["error", "reject", "throw"]) test("Ausfall des Laufstands lässt Liste lesbar · " + run, async () => {
  const result = await page({ run, count: 51 });
  assert.equal(result.runKnown, false);
  assert.equal(result.fullAt, null);
  assert.equal(result.items.length, 50);
  assert.equal(result.items[0].gone, false);
  assert.match(render(result), /Abgleich nicht lesbar/);
});
test("Fehlende Listendaten sind keine leere Liste", async () => {
  assert.equal((await page({ missing: true })).status, 500);
});
test("Ohne Adminfreigabe keine Listenabfrage", async () => {
  assert.equal((await page({ allowed: false })).status, 403);
});

test("Unbrauchbare Handle-Suche öffnet nicht die ungefilterte Liste", async () => {
  for (const q of ["@@", "@", "%%", "🔥"]) {
    const reply = await page({ q });
    assert.equal(reply.status, 400);
    assert.equal(reply.items, undefined);
  }
  assert.equal((await page({ q: "   " })).status, 200);
});
test("Handle mit @, Punkt und Unterstrich bleibt gezielt gefiltert", async () => {
  const patterns = [];
  assert.equal((await page({ q: " @Anna.B_1 ", patterns })).status, 200);
  assert.deepEqual(patterns, [["handle", "%anna.b" + String.fromCharCode(92) + "_1%"]]);
});

test("Bei ungültiger Suche kein alter Treffer und keine Aufforderung zum Neuladen", async () => {
  const html = render(await page({ count: 51 }), "@");
  assert.match(html, /Teil des Handles/);
  assert.doesNotMatch(html, /test_0|leads-retry|leads-next/);
});
