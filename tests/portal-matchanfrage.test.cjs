const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.join(__dirname, "..");
const ts = require("typescript");
const loader = require("jiti")(__filename);
const dir = path.join(root, "app/portal/services/big-match");
const fileName = path.join(dir, "actions.ts");
const { outputText } = ts.transpileModule(require("node:fs").readFileSync(fileName, "utf8"), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const modules = {
  "./open": loader(path.join(dir, "open.ts")),
  "./options": loader(path.join(dir, "options.ts")),
  "@/lib/push/time": loader(path.join(root, "lib/push/time.ts")),
};
async function fixture(count, input = {}, fail = false) {
  const calls = [], refresh = [];
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      const q = new URL(url).searchParams;
      calls.push({ q, method: init.method, body: init.body && JSON.parse(init.body) });
      if (init.method === "HEAD") return new Response(null, {
        status: count === null ? 403 : 200, headers: { "Content-Range": "*/" + count },
      });
      return fail ? Response.json({ message: "private", code:fail==="limit"?"ZMR01":"other" }, { status: 403 }) : Response.json({ id: "request" });
    } },
  });
  db.auth.getUser = async () => ({ data: { user: { id: "me" } } });
  const deps = {
    ...modules,
    "next/cache": { revalidatePath: p => refresh.push(p) },
    "@/lib/supabase/server": { createClient: async () => db },
  };
  const out = {};
  new Function("exports", "require", outputText)(out, k => { assert.ok(k in deps, k); return deps[k]; });
  assert.deepEqual(Object.keys(out), ["submitBigMatch"]);
  const result = await out.submitBigMatch({ own_level: "Newcomer", match_type: "Battle", ...input });
  assert.equal(refresh.includes("/portal"), result.ok);
  assert.doesNotMatch(result.error || "", /private/);
  return { calls, result };
}
test("Optionsdaten getrennt von Serveraktionen, gespeicherte ID nötig", async () => {
  assert.ok(modules["./options"].BIG_MATCH_OPTIONS.match_types.includes("Battle"));
  const { calls, result } = await fixture(1);
  assert.equal(result.id, "request");
  assert.equal(calls[1].body.profile_id, "me");
  assert.ok(!(await fixture(0, {}, true)).result.ok);
  assert.match((await fixture(1, {}, "limit")).result.error,/2 offene/);
});
test("Offene Anfragen vollständig prüfen und bei Lesefehler nicht einreichen", async () => {
  for (const n of [null, 2, 24]) {
    const { calls, result } = await fixture(n);
    assert.ok(!result.ok);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, "HEAD");
    assert.equal(calls[0].q.get("profile_id"), "eq.me");
    assert.equal(calls[0].q.get("status"), "in.(requested,in_review,partner_found)");
    assert.ok(!calls[0].q.has("limit"));
  }
});
test("Kein ungültiges oder vergangenes Wunschdatum", async () => {
  for (const desired_date of ["2001-01-01", "2039-02-29", "bad"]) {
    assert.equal((await fixture(0, { desired_date })).calls.length, 0);
  }
});
