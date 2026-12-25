const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ts = require("typescript");
const root = path.join(__dirname, "..");
const week = require("jiti")(__filename)(path.join(root, "lib/services/week.ts"));
const { nextMonday, weekKey, validateSlots } = week;
const slots = [{ date: "2026-12-28", time: "15:00", duration_min: 90 }];
const previous = { id: "request", status: "reviewed", requested_slots: slots };
const fileName = path.join(root, "app/portal/services/tiktok-push/actions.ts");
const { outputText } = ts.transpileModule(require("node:fs").readFileSync(fileName, "utf8"), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
test("Nächste volle Woche nach Berliner Datum statt Serverzeit", () => {
  for (const [time, monday] of [
    ["2026-12-27T22:59Z", "2026-12-28"], ["2026-12-27T23:00Z", "2027-01-04"],
    ["2026-06-07T21:59Z", "2026-06-08"], ["2026-06-07T22:00Z", "2026-06-15"],
  ]) assert.equal(weekKey(nextMonday(new Date(time))), monday);
});
test("Keine normalisierten Fehleingaben oder mehrdeutigen Uhrzeiten, Sonntag bis 18 Uhr", () => {
  const valid = (date, time, duration_min = 90) => validateSlots([{ date, time, duration_min }], new Date("2026-03-23T00:00Z")).ok;
  assert.ok(valid("2026-03-29", "18:00"));
  assert.ok(!valid("2026-03-29", "18:01"));
  assert.ok(!valid("2026-03-29", "02:30"));
  assert.ok(!valid("2026-03-26", "24:00"));
  assert.ok(!valid("2026-03-26", "17:00", NaN));
  assert.ok(!valid("2026-03-26", "17:00", 30.5));
  assert.ok(!validateSlots([{ ...slots[0], date: "2026-10-25", time: "02:10" }], new Date("2026-10-19T00:00Z")).ok);
});
async function run(cancel, old, fault = "", key = "2026-12-28") {
  const calls = [], refresh = [];
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      const q = new URL(url).searchParams;
      calls.push({ q, method: init.method, body: JSON.parse(init.body), prefer: new Headers(init.headers).get("prefer") });
      if (fault === "duplicate") return Response.json({ message: "private" }, { status: 409 });
      if (fault === "stale") return Response.json([]);
      return Response.json([{ id: "request", status: cancel ? "cancelled" : "submitted" }]);
    } },
  });
  db.auth.getUser = async () => ({ data: { user: { id: "me" } } });
  const modules = {
    "next/cache": { revalidatePath: p => refresh.push(p) },
    "@/lib/supabase/server": { createClient: async () => db },
    "@/lib/services/week": { ...week, nextMonday: () => new Date("2026-12-28T00:00Z") },
  };
  const out = {};
  new Function("exports", "require", outputText)(out, k => { assert.ok(k in modules, k); return modules[k]; });
  const result = cancel ? await out.cancelPushRequest(old, key)
    : await out.submitPushRequest({ week: key, previous: old, slots });
  assert.equal(refresh.includes("/portal"), result.ok);
  assert.doesNotMatch(result.error || "", /private/);
  return { calls, result };
}
test("Neue Anfrage überschreibt keine fremde Entscheidung oder zweite Einreichung", async () => {
  const [call] = (await run(false, null)).calls;
  assert.equal(call.method, "POST");
  assert.doesNotMatch(call.prefer, /merge-duplicates/);
  assert.equal(call.body.profile_id, "me");
  assert.equal((await run(false, null, "duplicate")).result.ok, false);
});
test("Änderung und Storno nur bei gleicher Woche, eigener Anfrage und passendem Bearbeitungsstand", async () => {
  for (const cancel of [true, false]) {
    const { calls, result } = await run(cancel, previous);
    assert.ok(result.ok);
    assert.equal(calls[0].method, "PATCH");
    const q = calls[0].q;
    assert.equal(q.get("profile_id"), "eq.me");
    assert.equal(q.get("week_start_monday"), "eq.2026-12-28");
    assert.equal(q.get("requested_slots"), "eq." + JSON.stringify(slots));
    assert.equal(q.get("status"), "eq.reviewed");
    assert.equal((await run(cancel, previous, "stale")).result.ok, false);
    for (const status of ["selected", "not_selected", "cancelled"]) {
      assert.equal((await run(cancel, { ...previous, status })).calls.length, 0);
    }
    assert.equal((await run(cancel, previous, "", "2026-12-21")).calls.length, 0);
  }
});
