const area = "live-absence", helper = "absence", action = "submitAbsence", table = "live_absences";
const input = { reason: "technik", period_start: "2028-02-29", period_end: "2028-02-29" };
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.join(__dirname, "..");
const ts = require("typescript");
const loader = require("jiti")(__filename);
const rule = loader(path.join(root, "lib/services", helper + ".ts"));
const fileName = path.join(root, "app/portal/services", area, "actions.ts");
const { outputText } = ts.transpileModule(require("node:fs").readFileSync(fileName, "utf8"), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
async function submit(input, fault = "") {
  const calls = [], refresh = [];
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      calls.push({ method: init.method, table: new URL(url).pathname.split("/").pop(), body: JSON.parse(init.body) });
      if (fault === "error") return Response.json({ message: "private" }, { status: 403 });
      return Response.json(fault === "empty" ? [] : [{ id: "request" }]);
    } },
  });
  db.auth.getUser = async () => ({ data: { user: { id: "me" } } });
  const modules = {
    "next/cache": { revalidatePath: p => refresh.push(p) },
    "@/lib/supabase/server": { createClient: async () => db },
    ["@/lib/services/" + helper]: rule,
  };
  const out = {};
  new Function("exports", "require", outputText)(out, k => { assert.ok(k in modules, k); return modules[k]; });
  const result = await out[action](input);
  assert.equal(refresh.includes("/portal"), result.ok);
  assert.doesNotMatch(result.error || "", /private/);
  if (calls.length) {
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].table, table);
    assert.equal(calls[0].body.profile_id, "me");
  }
  return { calls, result };
}
test("Bestätigung erst mit zurückgelieferter ID", async () => {
  for (const fault of ["error", "empty", ""]) {
    const { result, calls } = await submit(input, fault);
    assert.equal(calls.length, 1);
    assert.equal(result.ok, !fault);
  }
});

test("Schaltjahr, Monatsende, Reihenfolge und Pflichtangaben", async () => {
  for (const change of [{ period_start: "2027-02-29" }, { period_end: "2028-04-31" },
    { period_end: "2028-02-28" }, { period_start: "bad" }, { reason: "sonstiges" }, { note: 123 }]) {
    const { result, calls } = await submit({ ...input, ...change });
    assert.equal(result.ok, false);
    assert.deepEqual(calls, []);
  }
});
test("Reiner Kalendertag bleibt auf Geräten westlich von UTC derselbe", () => {
  assert.equal(rule.absenceDate("2028-02-29"), "29.2.2028");
  assert.equal(rule.absenceDate("2027-02-29"), "–");
});
