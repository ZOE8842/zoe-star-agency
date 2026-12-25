const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const ts = require("typescript");
const source = require("node:fs").readFileSync(require.resolve("../app/portal/inbox/compose/actions.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const load = new Function("exports", "require", "process", outputText);
const me = randomUUID(), creator = randomUUID(), manager = randomUUID(), admin = randomUUID();
const direct = { recipientId: manager };
const broadcast = { recipientGroup: "all_creators" };

function fixture(changes = {}, fault = "") {
  const profile = { id: me, role: "creator", status: "active", onboarding_completed: true, manager_id: manager, ...changes };
  const writes = [], notices = [], cache = [];
  const session = {};
  const privileged = {
    from(table) {
      assert.equal(table, "messages");
      return {
        insert(row) { writes.push(row); return this; },
        select() { return this; },
        async single() { return { data: { id: "saved" } }; },
      };
    },
  };
  const modules = {
    "@/lib/supabase/auth-helpers": { getAuthedProfile: async () => {
      if (fault === "pause") throw Error("redirect");
      return { user: { id: me }, profile, supabase: session };
    } },
    "@supabase/supabase-js": { createClient: () => privileged },
    "@/lib/inbox/attachment-path": {},
    "@/lib/notifications/center": { createNotification: async n => notices.push(n) },
    "next/cache": { revalidatePath: path => cache.push(path) },
  };
  const api = {};
  load(api, name => { assert.ok(name in modules, name); return modules[name]; }, { env: {} });
  return { writes, notices, cache, send: options => api.sendMessage({ subject: "", body: "Test", ...options }) };
}
async function denied(f, options = direct) {
  const result = await f.send(options);
  assert.ok(result.error);
  assert.equal(result.success, undefined);
  assert.deepEqual([f.writes, f.notices, f.cache], [[], [], []]);
}
test("Portalpause beendet den Versand vor jeder Nebenwirkung", async () => {
  const f = fixture({}, "pause");
  await assert.rejects(f.send(direct), /redirect/);
  assert.deepEqual([f.writes, f.notices, f.cache], [[], [], []]);
});
test("Nur eigenes, aktives Profil mit erlaubter Rolle und abgeschlossenem Creator-Onboarding", async () => {
  for (const change of [{ id: creator }, { status: "pending" }, { status: "inactive" }, { status: null },
    { role: "other" }, { onboarding_completed: false }, { onboarding_completed: null }]) {
    await denied(fixture(change));
  }
  await denied(fixture({ role: "manager", status: "inactive" }), broadcast);
});
test("Keine uneindeutige Auswahl, Selbstnachricht oder Rundnachricht von Creatorn", async () => {
  await denied(fixture(), broadcast);
  for (const options of [{}, { recipientId: me }, { recipientId: ["id"] }, { recipientId: " " },
    { recipientGroup: "unknown" }, { ...direct, ...broadcast }]) await denied(fixture({ role: "admin" }), options);
});
test("Aktiver Creator erreicht seine zugewiesene Betreuung genau einmal", async () => {
  const f = fixture();
  assert.equal((await f.send(direct)).success, true);
  assert.deepEqual(f.writes.map(row => [row.sender_id, row.recipient_id]), [[me, manager]]);
  assert.deepEqual(f.notices.map(n => n.user_id), [manager]);
});
