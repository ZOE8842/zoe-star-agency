const { test, assert, localModule, fakeDb } = require("./content-fixtures.cjs");
async function run(mode) {
  const calls = [];
  const db = fakeDb(async (url, init) => {
    const u = new URL(url), table = u.pathname.split("/").pop();
    calls.push({ table, method: init.method, q: u.searchParams, body: JSON.parse(init.body),
      prefer: new Headers(init.headers).get("prefer") });
    if (table === "data_source_health") return Response.json({});
    if (table === "live_performance_reports" && mode === "error") return Response.json({ message: "private" }, { status: 403 });
    return new Response(null, { status: 204, headers: { "Content-Range": "*/" + (table === "live_performance_reports" ? 4 : 1) } });
  });
  const route = localModule("app/api/cron/analyse-watchdog/route.ts", {
    "@supabase/supabase-js": { createClient: () => db },
    "next/server": { NextResponse: Response },
    "@/lib/security/cron-auth": { checkCronAuth: () => mode === "deny" ? Response.json({}, { status: 401 }) : null },
  });
  const res = await route.GET({});
  return { calls, status: res.status, data: await res.json() };
}
test("Drei Prüfbereiche mit identischer Frist, nur überfällige laufende Datensätze", async () => {
  const { calls, data } = await run();
  assert.equal(data.ok, true);
  assert.equal(data.live_performance_reports_failed, 4);
  const changes = calls.filter(c => c.method === "PATCH");
  assert.equal(changes.length, 3);
  assert.equal(new Set(changes.map(c => c.q.get("processing_started_at"))).size, 1);
  for (const c of changes) {
    assert.equal(c.prefer, "count=exact");
    assert.equal(c.q.get("status"), "eq.processing");
    const time = c.table === "content_reviews" ? c.body.reviewed_at : c.body.completed_at;
    assert.equal(Date.parse(time) - Date.parse(c.q.get("processing_started_at").slice(3)), 300000);
  }
  assert.equal(calls.find(c => c.method === "POST").body.count_items, 6);
});
test("Teilausfall beim LIVE-Bericht bleibt sichtbar, ohne Freigabe kein Zugriff", async () => {
  const { data, status } = await run("error");
  assert.equal(status, 500);
  assert.equal(data.ok, false);
  assert.equal(data.account_analyses_failed, 1);
  assert.equal(data.content_reviews_failed, 1);
  assert.equal(data.error, "live_performance_reports");
  assert.equal((await run("deny")).calls.length, 0);
});
