const { test, assert, localModule, fakeDb } = require("./content-fixtures.cjs");
async function run(mode, params = "") {
  const calls = [];
  const db = fakeDb(async (url, init) => {
    const u = new URL(url);
    calls.push({ q: u.searchParams, method: init.method });
    if (mode === "load" && u.pathname.endsWith("/live_performance_reports")) return Response.json({ message: "private" }, { status: 403 });
    return Response.json(mode === "taken" && init.method === "GET" && u.pathname.endsWith("/content_reviews") ? [{ id: "job" }] : []);
  });
  const worker = localModule("lib/analyse/worker.ts", {
    "./claude": {}, "@/lib/security/safe-fetch": {}, "./prompts": {}, "./content-prompts": {},
    "./parsers": {}, "./data-sources": {}, "./tiktok-public": {},
    "@/lib/notifications/platform": {}, "@/lib/notifications/inbox": {}, "@/lib/notifications/center": {},
  });
  const route = localModule("app/api/cron/analyse-worker/route.ts", {
    "@supabase/supabase-js": { createClient: () => db },
    "next/server": { NextResponse: Response },
    "@/lib/analyse/worker": worker, "@/lib/security/cron-auth": { checkCronAuth: () => null },
  });
  const res = await route.GET({ url: "https://local.invalid/" + params });
  return { status: res.status, data: await res.json(), calls };
}
test("Ladefehler ist von tatsächlich leeren Warteschlangen unterscheidbar", async () => {
  const empty = await run("empty");
  assert.equal(empty.data.success, true);
  assert.equal(empty.calls.length, 3);
  assert.ok(empty.calls.every(c => c.q.get("limit") === "3" && c.method === "GET"));
  const failure = await run("load");
  assert.equal(failure.status, 503);
  assert.deepEqual(failure.data.unavailable, ["live"]);
  assert.equal(failure.data.success, false);
  assert.doesNotMatch(JSON.stringify(failure.data), /private/);
});
test("Nicht übernommene Prüfung gilt nicht als voller Erfolg", async () => {
  const taken = await run("taken");
  assert.equal(taken.data.failed.content, 1);
  assert.equal(taken.data.success, false);
});
test("Nur gültige Mengen lösen Abfragen aus", async () => {
  for (const n of ["bad","1.5","0","11"]) {
    const result = await run("empty", "?maxLive=" + n);
    assert.equal(result.status, 400);
    assert.equal(result.calls.length, 0);
  }
});
