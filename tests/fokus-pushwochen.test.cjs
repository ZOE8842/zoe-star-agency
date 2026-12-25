// Dashboard · DE nutzt für Zeiten und Rücklauf am Wochenende unterschiedliche Wochen.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const { loadHeute } = load(path.join(root, "lib/zoe-ui/heute-load.ts"));
const current = "2026-12-23", next = "2026-12-30";
async function run(iso, market = "DE", offline = null) {
  const calls = [];
  const sb = {
    from() { throw Error("Andere Quellen inaktiv"); },
    async rpc(name, args) {
      if (name !== "push_admin_week") throw Error("Andere Quellen inaktiv");
      const week = args.p_week_start;
      calls.push([args.p_market, week]);
      if (week === offline) throw Error("getrennter Lesefehler");
      const rows = Array.from({ length: week === current ? 1 : 3 }, (_, i) => ({
        creator_id: "person" + i, handle: "beispiel" + i, eligible: true,
        status: "offen", slots: ["12:00", "12:15", "12:30", "12:45", "13:00"],
      }));
      return { data: { ok: true, rows, campaign_id: "test",
        campaign: { roster_synced_at: new Date().toISOString(), roster_complete: true } } };
    },
  };
  const h = await loadHeute(sb, market, Date.parse(iso), "test", { scoutLive: null, supporter: null });
  return { calls, get: k => h.focus.find(t => t.key === k) };
}
test("Di keine Wochenabfrage, Mi bis Fr jeweils nur die heutige Runde", async () => {
  for (const d of [22, 23, 24, 25]) {
    const { calls, get } = await run("2026-12-" + d + "T12:00Z");
    assert.deepEqual(calls, d === 22 ? [] : [["DE", current]]);
    if (d !== 22) assert.equal(get("pushes").actionLabel, "Zur Planung");
  }
});
test("Sa ab Berliner Mitternacht: heutige Zahl, Link zur nächsten Planungsrunde", async () => {
  const { calls, get } = await run("2026-12-25T23:00Z");
  assert.deepEqual(calls, [["DE", current]]);
  assert.equal(get("pushes").value, 1);
  assert.match(get("pushes").actionLabel, /nächsten Runde/);
  assert.equal(get("push-anfragen").action, "/portal/admin/planung");
});
test("So: heutige Zeiten und Rückmeldungen der nächsten Runde auseinanderhalten", async () => {
  const { calls, get } = await run("2026-12-27T22:59Z");
  assert.deepEqual(calls, [["DE", current], ["DE", next]]);
  assert.equal(get("pushes").value, 1);
  assert.match(get("pushes").actionLabel, /nächsten Runde/);
  assert.equal(get("push-ruecklauf").value, 3);
});
test("Mo ab Berliner Mitternacht nur die neue Runde, FR liest keine DE-Daten", async () => {
  const { calls, get } = await run("2026-12-27T23:00Z");
  assert.deepEqual(calls, [["DE", next]]);
  assert.equal(get("push-fehlend").value, 3);
  assert.equal(get("pushes"), undefined);
  assert.deepEqual((await run("2026-12-27T10:00Z", "FR")).calls, []);
});
test("So: Fehler einer Runde lässt die andere intakt", async () => {
  const stamp = "2026-12-27T10:00Z";
  const a = await run(stamp, "DE", current), b = await run(stamp, "DE", next);
  assert.equal(a.get("pushes"), undefined);
  assert.equal(a.get("push-ruecklauf").value, 3);
  assert.equal(b.get("pushes").value, 1);
  assert.equal(b.get("push-ruecklauf").value, null);
});
