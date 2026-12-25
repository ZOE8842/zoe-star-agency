const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.join(__dirname, "..");
const ts = require("typescript");
const { berlinInput, berlinInstants } = require("jiti")(__filename)(path.join(root, "lib/services/berlin-slot.ts"));
const fileName = path.join(root, "app/portal/admin/services/big-match/actions.ts");
const { outputText } = ts.transpileModule(require("node:fs").readFileSync(fileName, "utf8"), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
test("Berlin bleibt unabhängig von der Gerätezeit korrekt, einschließlich Zeitwechsel", () => {
  assert.equal(berlinInput("2026-07-12T22:30:42Z"), "2026-07-13T00:30");
  assert.deepEqual(berlinInstants("2026-12-25T18:30"), ["2026-12-25T17:30:00.000Z"]);
  assert.deepEqual(berlinInstants("2026-03-29T02:30"), []);
  assert.deepEqual(berlinInstants("2026-02-29T02:30"), []);
  assert.deepEqual(berlinInstants("2026-10-25T02:30"), ["2026-10-25T00:30:00.000Z", "2026-10-25T01:30:00.000Z"]);
});
const version = "2026-11-02T10:00:00.000Z";
const when = "2026-12-25T17:30:00.000Z";
async function fixture(changes, fault) {
  const calls = [], effects = [];
  const prev = { id: "x", profile_id: "creator", updated_at: version, status: "requested", scheduled_for: null };
  if (fault === "note") Object.assign(prev, { status: "scheduled", scheduled_for: "2026-10-25T01:30:42.123Z" });
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      const q = new URL(url).searchParams;
      const body = init.body && JSON.parse(init.body);
      calls.push({ method: init.method, q, body });
      if (init.method === "GET") return Response.json(prev);
      if (fault === "limit") return Response.json({message:"private",code:"ZMR01"},{status:400});
      if (fault === "error") return Response.json({ message: "private" }, { status: 403 });
      if (fault === "race") return Response.json([]);
      return Response.json([{ ...prev, ...body, ...(fault === "wrong" ? { scheduled_for: null } : {}) }]);
    } },
  });
  const modules = {
    "next/cache": { revalidatePath: () => {} },
    "@/lib/supabase/auth-helpers": { requireAdmin: async () => ({ supabase: db, profile: { id: "staff" } }) },
    "@/lib/notifications/platform": { queuePlatformNotification: async () => effects.push("mock-platform") },
    "@/lib/notifications/admin-inbox": {
      adminInbox: actor => async notice => {
        assert.equal(actor.id,"staff");assert.equal(notice.user_id,"creator");
        effects.push("mock-inbox");return {ok:fault!=="inbox"};
      },
      inboxWarning:"Postfach offen",
    },
    "@/lib/notifications/inbox": {
      pushActivityFeed: async (db, data) => effects.push(data.extra.scheduled_for),
    },
  };
  const out = {};
  new Function("exports", "require", outputText)(out, k => { assert.ok(k in modules, k); return modules[k]; });
  const result = await out.updateBigMatch({ id: "x", expectedUpdatedAt: version, status: "scheduled", ...changes });
  return { calls, effects, result };
}
test("Kein Geplant ohne gültigen Termin oder bei veraltetem Formular", async () => {
  for (const change of [{}, { scheduled_for: null }, { scheduled_for: "bad" }, { scheduled_for: when, expectedUpdatedAt: "old" }]) {
    const { result, effects, calls } = await fixture(change);
    assert.equal(result.ok, false);
    assert.equal(calls.length, 1);
    assert.deepEqual(effects, []);
  }
});
test("Paralleländerung, Fehler oder fehlender Termin lösen keinen Folgeauftrag aus", async () => {
  const limit=await fixture({status:"partner_found"},"limit");
  assert.match(limit.result.error,/zwei Anfragen/);
  assert.deepEqual(limit.effects,[]);
  for (const fault of ["race", "error", "wrong"]) {
    const { result, effects, calls } = await fixture({ scheduled_for: when }, fault);
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.error, /private/);
    assert.equal(calls[1].q.get("updated_at"), "eq." + version);
    assert.deepEqual(effects, []);
  }
});
test("Notiz verändert bestehenden Zeitpunkt nicht, nur bestätigter Übergang erreicht die Attrappen", async () => {
  const note = await fixture({ admin_note: "test" }, "note");
  assert.ok(note.result.ok);
  assert.ok(!("scheduled_for" in note.calls[1].body));
  assert.deepEqual(note.effects, []);
  const saved = await fixture({ scheduled_for: when });
  assert.equal(saved.result.ok, true);
  assert.deepEqual(saved.effects, ["mock-inbox", when, "mock-platform"]);
  const partial = await fixture({ scheduled_for: when }, "inbox");
  assert.equal(partial.result.ok,true);
  assert.equal(partial.result.warning,"Postfach offen");
});
