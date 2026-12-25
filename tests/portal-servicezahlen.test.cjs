const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.join(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const { loadDashboardData } = load(path.join(root, "lib/dashboard/aggregator.ts"));

const { nextMonday, weekKey } = load(path.join(root, "lib/services/week.ts"));
async function services(status, count = 8) {
  const calls = new Map();
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      const u = new URL(url), table = u.pathname.split("/").pop();
      calls.set(table, { q: u.searchParams, method: init.method, prefer: new Headers(init.headers).get("prefer") });
      if (table === "tiktok_push_requests") return new Response(JSON.stringify(status ? [{ status }] : []),
        { status: status === undefined ? 403 : 200 });
      const service = ["content_reviews", "match_requests", "phone_call_requests"].includes(table);
      return new Response(init.method === "HEAD" ? null : JSON.stringify(service ? [{ id: "x", status: "in_review" }] : []),
        { headers: { "Content-Range": "*/" + (service ? count : 0) } });
    } },
  });
  const result = await loadDashboardData(db, { id: "me" });
  assert.equal(result.pushStatus, status);
  const push = calls.get("tiktok_push_requests").q;
  assert.equal(push.get("week_start_monday"), "eq." + weekKey(nextMonday()));
  for (const table of ["content_reviews", "match_requests", "phone_call_requests"]) {
    const { q, prefer } = calls.get(table);
    assert.equal(q.get("profile_id"), "eq.me");
    assert.equal(prefer, "count=exact");
  }
  assert.equal(calls.get("phone_call_requests").method, "HEAD");
  assert.equal(calls.get("match_requests").q.get("status"), "in.(requested,in_review,partner_found,scheduled)");
  return Object.fromEntries(result.queue.map(i => [i.id, i.headline]));
}
test("Drei Servicezähler über die alte Grenze hinaus, Match nach Migration 0019", async () => {
  const queue = await services("selected");
  assert.equal(queue["content-done"], "8 Reviews fertig");
  assert.equal(queue["phone-open"], "8 Rueckruf-Anfragen offen");
  assert.equal(queue["match-open"], "8 Match-Anfragen offen");
  assert.equal((await services("submitted", 1))["match-open"], "Match · In Pruefung");
});
test("Nur fehlende oder stornierte Push-Anfrage führt zur Aufforderung", async () => {
  for (const status of [null, "cancelled", "selected", "submitted", "not_selected", undefined]) {
    const queue = await services(status);
    assert.equal("push-missing" in queue, status === null || status === "cancelled");
  }
});
