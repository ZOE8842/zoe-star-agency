const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.join(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const { loadDashboardData } = load(path.join(root, "lib/dashboard/aggregator.ts"));

async function academy(age, participation) {
  const calls = new Map();
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      const u = new URL(url), table = u.pathname.split("/").pop();
      calls.set(table, u.searchParams);
      let value = [], status = 200;
      if (table === "academy_lesson_reads") {
        if (age === "error") status = 403;
        else if (age !== null) value = [{ completed_at: new Date(Date.now() - age * 86400000).toISOString() }];
      }
      if (table === "academy_challenges") value = [{ id: "c", title: "Test" }];
      if (table === "academy_challenge_submissions") {
        if (participation === "error") status = 403;
        else if (participation) value = [{ id: "s" }];
      }
      return new Response(init.method === "HEAD" ? null : JSON.stringify(value), { status });
    } },
  });
  const result = await loadDashboardData(db, { id: "me" });
  const lessons = calls.get("academy_lesson_reads");
  assert.equal(lessons.get("order"), "completed_at.desc");
  assert.equal(lessons.get("profile_id"), "eq.me");
  const challenge = calls.get("academy_challenges");
  assert.equal(challenge.get("is_active"), "eq.true");
  assert.match(challenge.get("starts_at"), /^lte\./);
  assert.equal(challenge.get("or"), "(ends_at.gt." + challenge.get("starts_at").slice(4) + ",ends_at.is.null)");
  const submissions = calls.get("academy_challenge_submissions");
  assert.equal(submissions.get("challenge_id"), "eq.c");
  assert.equal(submissions.get("profile_id"), "eq.me");
  return result.recommendations;
}
test("Lektion erst bei tatsächlicher Pause oder noch fehlendem Start empfehlen", async () => {
  assert.deepEqual(await academy(2, true), []);
  assert.match((await academy(15, true))[0].body, /14 Tage/);
  assert.match((await academy(null, true))[0].body, /erste Lektion/);
});
test("Kein falscher Hinweis bei Lesefehler, laufende Challenge mit vorhandenem Sprungziel", async () => {
  assert.deepEqual(await academy("error", "error"), []);
  const [rec] = await academy(3, false);
  assert.equal(rec.href, "/portal/academy#challenge");
  assert.match(require("node:fs").readFileSync(path.join(root, "app/portal/academy/page.tsx"), "utf8"), /id="challenge"/);
});
