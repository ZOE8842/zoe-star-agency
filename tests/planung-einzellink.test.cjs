// Simulierte Planung ohne Netzwerk, Datenbank, echte Links oder Versand.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const { outputText } = ts.transpileModule(read("app/portal/admin/planung/push-actions.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
});
const week = "2026-12-23";
const a = "10001", b = "10002", c = "10003";
const row = (creator_id, link, fields = {}) => ({
  creator_id, handle: "test_" + creator_id, link, language: "DE", link_revision: link === "keiner" ? 0 : 3,
  eligible: true, status: "offen", ...fields,
});
const rows = [row(a, "aktiv"), row(b, "keiner"), row(c, "widerrufen")];
function fixture({ recipients = rows, current = week, access = true, reject = false } = {}) {
  const calls = [], writes = [], mod = {};
  const sb = { async rpc(name, data) {
    calls.push(name);
    if (name === "push_admin_week") return { data: { ok: true, campaign_id: "runde", campaign: {roster_complete:true,roster_synced_at:new Date().toISOString()}, rows: recipients } };
    if (name === "push_admin_link" || name === "push_admin_revoke") {
      writes.push([data.p_creator_id, data.p_expected_revision]);
      return { data: reject ? {ok:false,reason:"stale_revision"} : {ok:true,revision:4} };
    }
    throw Error("Unerwartete Aktion");
  }};
  const deps = {
    "@/lib/push/admin": require("jiti")(__filename,{alias:{"@":root}})(path.join(root,"lib/push/admin.ts")),
    "node:crypto": { randomBytes: () => ({ toString: () => "synthetisch" }) },
    "@/lib/supabase/auth-helpers": { requireAdmin: async () => ({ supabase: sb }) },
    "@/lib/live/access-once": { hasLiveAccess: async () => access },
    "@/lib/push/time": { testWeek: () => current },
    "@/lib/push/store": { hashToken: () => "synthetisch" },
    "@/lib/push/dates": { personalMessage: () => "Beispiel" },
  };
  new Function("exports", "require", "process", outputText)(mod, k => deps[k] ?? {}, {env:{ZOE_PUSH_ORIGIN:"https://example.invalid"}});
  return { mod, writes, calls };
}
test("Neu ausstellen betrifft ausschließlich den gewünschten Eintrag", async () => {
  const f = fixture();
  const r = await f.mod.createLinksAction([a], week);
  assert.equal(r.ok, true);
  assert.deepEqual(f.writes, [[a,3]]);
  assert.deepEqual(r.links.map(l => l.creatorId), [a]);
});
test("Kein Ersatz für nicht mehr berechtigte oder bereits erledigte Auswahl", async () => {
  for (const patch of [{eligible:false},{status:"gemeldet"}]) {
    const f = fixture({recipients:[row(a,"aktiv",patch),row(b,"keiner")]});
    const r = await f.mod.createLinksAction([a], week);
    assert.deepEqual(f.writes, []);
    assert.equal(r.ok, false);
  }
});
test("Ungültige Einzelauswahl fällt nicht auf die Sammelaktion zurück", async () => {
  for (const bad of [null, a, {}, [null], [""], [a, false], ["12345"]]) {
    const f = fixture();
    const r = await f.mod.createLinksAction(bad, week);
    assert.deepEqual(f.writes, []);
    assert.equal(r.ok, false);
  }
});
test("Abgelehnter Ersatz liefert eine Fehlermeldung statt leerem Erfolg", async () => {
  const f = fixture({reject:true});
  const r = await f.mod.createLinksAction([a], week);
  assert.equal(r.ok, false);
  assert.ok(r.message);
  assert.deepEqual(f.writes, [[a,3]]);
});
test("Die explizite Sammelaktion lässt aktive Links unverändert", async () => {
  const f = fixture();
  const r = await f.mod.createLinksAction([], week);
  assert.equal(r.ok, true);
  assert.deepEqual(f.writes, [[b,null],[c,3]]);
});
test("Ohne Adminzugriff keine Abfrage", async () => {
  const f = fixture({ access: false });
  assert.equal((await f.mod.createLinksAction([a], week)).ok, false);
  assert.deepEqual(f.calls, []);
});
test("Alte oder fehlende Woche kann keine Links der neuen Runde ändern", async () => {
  for (const displayed of [week, undefined, null]) {
    const f = fixture({ current: "2026-12-30" });
    for (const result of [
      await f.mod.createLinksAction([a], displayed),
      await f.mod.createLinksAction([], displayed),
      await f.mod.revokeLinkAction(a, displayed)
    ]) {
      assert.equal(result.ok, false);
      assert.match(result.message, /neu laden/i);
    }
    assert.deepEqual(f.calls, []);
  }
});
test("Widerruf der angezeigten aktuellen Woche bleibt möglich", async () => {
  const f = fixture();
  assert.equal((await f.mod.revokeLinkAction(a, week)).ok, true);
  assert.deepEqual(f.calls, ["push_admin_week", "push_admin_revoke"]);
  assert.deepEqual(f.writes, [[a, undefined]]);
});
test("Alle drei Schaltflächen übergeben die angezeigte Woche", () => {
  const ui = read("app/portal/admin/planung/PushRunde.tsx");
  assert.ok(read("app/portal/admin/planung/page.tsx").includes("<PushRunde key={week} week={week}"));
  for (const call of ["createLinksAction([], week)", "createLinksAction([l.creatorId], week)", "revokeLinkAction(l.creatorId, week)"]) {
    assert.ok(ui.includes(call), call);
  }
});
