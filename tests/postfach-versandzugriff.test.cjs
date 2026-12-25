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
const secondAdmin = randomUUID();
const direct = { recipientId: manager };
const broadcast = { recipientGroup: "all_creators" };

function fixture(changes = {}, fault = "", inbox = []) {
  const profile = { id: me, role: "creator", status: "active", onboarding_completed: true, manager_id: manager, ...changes };
  const writes = [], notices = [], cache = [];
  const profiles = [
    { id: creator, role: "creator" }, { id: manager, role: "manager" }, { id: admin, role: "admin" },
    { id: secondAdmin, role: "admin" },
  ].map(p => ({ ...p, status: fault === "inactive" ? "inactive" : "active" }));
  function query(rows) {
    return {
      select() { return this; },
      eq(key, value) { rows = rows.filter(row => row[key] === value); return this; },
      is(key, value) { return this.eq(key, value); },
      order(key) { assert.equal(key, "joined_at"); return this; },
      limit(size) { rows = rows.slice(0, size); return this; },
      or(expr) {
        assert.equal(expr, "recipient_id.eq." + me + ",recipient_group.eq.all_creators");
        rows = rows.filter(row => row.recipient_id === me || row.recipient_group === "all_creators");
        return this;
      },
      async maybeSingle() {
        if (fault === "offline") throw Error("offline");
        return { data: rows[0], error: fault === "read" ? { message: "private" } : null };
      },
      then(resolve) { resolve({ data: rows }); },
    };
  }
  const session = { from(table) { assert.equal(table, "messages"); return query(inbox); } };
  const privileged = {
    from(table) {
      if (table === "profiles") return query(profiles);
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

test("Admin und Manager erreichen aktive Creator, Rundnachrichten bleiben möglich", async () => {
  for (const role of ["manager", "admin"]) {
    const staff = { role, onboarding_completed: false };
    const f = fixture(staff);
    assert.ok((await f.send({ recipientId: creator })).success);
    assert.equal(f.writes[0].recipient_id, creator);
    const all = fixture(staff);
    assert.ok((await all.send(broadcast)).success);
    assert.equal(all.writes[0].recipient_group, "all_creators");
    await denied(fixture(staff, "inactive"), { recipientId: creator });
    await denied(fixture(staff), direct);
  }
});
test("Keine freie Empfängerwahl, kein Schreiben nach unsicherer Abfrage", async () => {
  for (const fault of ["read", "inactive", "offline"]) await denied(fixture({}, fault));
  for (const recipientId of [creator, admin, randomUUID()]) await denied(fixture(), { recipientId });
  const unassigned = { manager_id: null };
  assert.ok((await fixture(unassigned).send({ recipientId: admin })).success);
  await denied(fixture(unassigned), { recipientId: secondAdmin });
  await denied(fixture(unassigned), direct);
});
test("Nur tatsächlich empfangene Direkt- oder Rundnachrichten erlauben weitere Team-Antworten", async () => {
  const message = { sender_id: admin, conversation_id: null, id: "received" };
  const target = { recipientId: admin };
  for (const entry of [{ recipient_id: me }, { recipient_group: "all_creators" }]) {
    const f = fixture({}, "", [{ ...message, ...entry }]);
    assert.ok((await f.send(target)).success);
    assert.deepEqual(f.notices.map(n => n.user_id), [admin]);
  }
  for (const entry of [{ recipient_id: creator }, { recipient_id: me, conversation_id: "group" },
    { recipient_id: me, sender_id: manager }]) {
    await denied(fixture({}, "", [{ ...message, ...entry }]), target);
  }
});
