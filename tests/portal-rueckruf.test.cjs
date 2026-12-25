const area = "phone-request", helper = "phone", action = "submitPhoneRequest", table = "phone_call_requests";
const input = { channel: "telegram", contact_value: "fixture", earliest_at: "2035-01-03T08:00:00.000Z", latest_at: "2035-01-03T13:00:00.000Z" };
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

test("Winter, Sommer, Mindestdauer und Nachtgrenze gelten in Berlin", async () => {
  const check = (day, first, last) => rule.validatePhoneRequest({
    ...input, earliest_at: day + "T" + first + ":00.000Z", latest_at: day + "T" + last + ":00.000Z",
  }, new Date("2034-01-01")).ok;
  assert.ok(check("2035-07-12", "07:00", "12:00"));
  assert.ok(!check("2035-01-03", "07:59", "13:59"));
  assert.ok(!check("2035-07-12", "07:00", "11:59"));
  assert.ok(!check("2035-07-12", "14:00", "20:00"));
  assert.ok(check("2035-01-03", "15:00", "20:59"));
  const late = await submit({ ...input, latest_at: "2035-01-04T13:00:00.000Z" });
  assert.equal(late.calls.length, 0);
  assert.equal(late.result.ok, false);
});
