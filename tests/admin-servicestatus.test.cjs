const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ts = require("typescript");
const root = path.join(__dirname, "..");
const slots = [{ date: "2026-12-29", time: "15:00", duration_min: 90 }];
for (const [area, table, which, before, after] of [
  ["phone-requests", "phone_call_requests", "Phone", "open", "planned"],
  ["live-absences", "live_absences", "Absence", "submitted", "seen"],
  ["tiktok-push", "tiktok_push_requests", "Push", "submitted", "selected"],
]) {
  const fileName = path.join(root, "app/portal/admin/services", area, "actions.ts");
  const { outputText } = ts.transpileModule(require("node:fs").readFileSync(fileName, "utf8"), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  async function run(mode) {
    const calls = [], refresh = [];
    const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: async (url, init) => {
        const u = new URL(url);
        if (u.pathname.endsWith("/profiles")) return Response.json({ role: mode === "role" ? "creator" : "admin" });
        calls.push({ table: u.pathname.split("/").pop(), q: u.searchParams, method: init.method });
        if (mode === "error") return Response.json({ message: "private" }, { status: 403 });
        return Response.json(mode === "stale" ? [] : [{ id: "request", status: mode === "wrong" ? before : after }]);
      } },
    });
    db.auth.getUser = async () => ({ data: { user: { id: "me" } } });
    const modules = {
      "next/cache": { revalidatePath: p => refresh.push(p) },
      "@/lib/supabase/server": { createClient: async () => db },
    };
    const out = {};
    new Function("exports", "require", outputText)(out, k => { assert.ok(k in modules, k); return modules[k]; });
    const result = await out["adminUpdate" + which + "Status"]("request", after, before, slots);
    assert.equal(calls.length, mode === "role" ? 0 : 1);
    if (calls.length) {
      assert.equal(calls[0].method, "PATCH");
      assert.equal(calls[0].table, table);
      assert.equal(calls[0].q.get("status"), "eq." + before);
      assert.equal(calls[0].q.get("id"), "eq.request");
      if (which === "Push") assert.equal(calls[0].q.get("requested_slots"), "eq." + JSON.stringify(slots));
    }
    assert.equal(result.ok, mode === "ok");
    assert.doesNotMatch(result.error || "", /private/);
    assert.equal(refresh.includes("/portal/admin/services/" + area), result.ok);
  }
  test(area + " bestätigt nur den tatsächlich gespeicherten Übergang", async () => {
    for (const mode of ["role", "stale", "error", "wrong", "ok"]) await run(mode);
  });
}
