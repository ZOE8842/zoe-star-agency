const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.join(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const { dashboardEvents } = load(path.join(root, "lib/dashboard/events.ts"));
const now = new Date("2026-12-25T13:00:00Z");
const profile = { id: "me", role: "creator", language: "de", creator_category: "live" };
function event(id, extra = {}) {
  return { id, title: id, category: "live", start_at: "2026-12-25T16:00:00Z",
    visibility_mode: "all", target_categories: [], target_languages: null,
    event_allowed_profiles: [], event_signups: [{ creator_id: "me", status: "confirmed" }], ...extra };
}
async function run(events, viewer = profile, fail = false) {
  const calls = [];
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      const u = new URL(url), q = u.searchParams;
      calls.push({ q, url: u.pathname, method: init.method });
      const first = Number(q.get("offset"));
      return new Response(JSON.stringify(events.slice(first, first + Number(q.get("limit")))),
        { status: fail ? 403 : 200, headers: { "Content-Range": "*/" + events.length } });
    } },
  });
  const result = await dashboardEvents(db, viewer, now);
  for (const { q, url, method } of calls) {
    assert.equal(method, "GET");
    assert.ok(url.endsWith("/events"));
    assert.equal(q.get("event_signups.creator_id"), "eq.me");
    assert.equal(q.get("event_allowed_profiles.profile_id"), "eq.me");
    assert.equal(q.get("status"), "eq.open");
    assert.equal(q.get("start_at"), "gte." + now.toISOString());
    assert.equal(q.get("order"), "start_at.asc,id.asc");
    assert.doesNotMatch(q.get("select"), /created_at/);
  }
  return result;
}
test("Keine Vorschau oder Anzahl für fremde Einladungen und Zielgruppen", async () => {
  const hidden = [event("inv", { visibility_mode: "selected", event_allowed_profiles: [{ profile_id: "other" }] }),
    event("lang", { target_languages: ["tr"] }), event("cat", { target_categories: ["shop"] })];
  const visible = event("own", { visibility_mode: "selected", event_allowed_profiles: [{ profile_id: "me" }] });
  const out = await run([...hidden, visible]);
  assert.equal(out.count, 1);
  assert.equal(out.next.id, "own");
  assert.equal(out.near.id, "own");
  assert.equal((await run(hidden, { ...profile, role: "manager" })).count, 3);
});
test("Nur eigene aktive Anmeldung bis einschließlich 48 Stunden, auch nach Seite 1", async () => {
  const rows = Array.from({ length: 501 }, (_, i) => event(String(i), { event_signups: [] }));
  rows[0].event_signups = [{ creator_id: "other", status: "signed" }];
  rows[1].event_signups = [{ creator_id: "me", status: "rejected" }];
  rows[2].event_signups = [{ creator_id: "me", status: "no_show" }];
  rows[500].event_signups = [{ creator_id: "me", status: "signed" }];
  rows[500].start_at = "2026-12-27T14:00:00+01:00";
  const out = await run(rows);
  assert.equal(out.count, 501);
  assert.equal(out.near.id, "500");
  rows[500].start_at = "2026-12-27T14:00:01+01:00";
  assert.equal((await run(rows)).near, null);
});
test("Keine falsche Null bei Lesefehler oder fehlender Relation", async () => {
  assert.deepEqual(await run([]), { count: 0, near: null, next: null });
  assert.equal(await run([], profile, true), null);
  assert.equal(await run([event("broken", { event_allowed_profiles: null })]), null);
});
